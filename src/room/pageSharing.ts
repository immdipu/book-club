// Sends single pages of a private PDF to the people who read along. The person who opened it sends a picture
// and the text of the pages the others look at. The file never leaves their device, and nobody stores the pages.
import { toBase64 } from '../book/base64.ts';
import { packPageText } from '../pdf/packPageText.ts';
import type { PageText } from '../pdf/pageText.ts';
import type { Message, Want } from './messages.ts';

type PageSource = {
  text: (page: number) => Promise<PageText>;
  picture: (page: number, width: number, quality: number) => Promise<Blob>;
};

type Send = (to: string[], message: unknown) => void;

type Picture = { format: 'webp' | 'jpeg'; parts: string[] };

type Piece = Extract<Message, { type: 'text' | 'picture' }>;

const pictureWidth = 1200;
const pictureQuality = 0.3;
const partLength = 14_000;
const maxOnTheWay = 8;
const maxCachedPictures = 20;

/** For one person in 20 seconds, about 25 full pages. Without a limit one person could fill the line. */
const maxPieces = 400;

/** Someone who reads along, and how much their line can take. */
type Follower = {
  want: Want;
  /** How many pieces of each page they need were sent already. */
  sent: Map<number, number>;
  /** The number of the last piece that was sent. */
  count: number;
  /** Pieces they have not confirmed yet. */
  onTheWay: { number: number; sentAt: number }[];
  /** How many pieces may be on the way at once. */
  limit: number;
  fastestTrip: number;
  /** When they started over in the last 20 seconds. */
  starts: number[];
  /** When the pieces of the last 20 seconds were sent. */
  pieces: number[];
  isBusy: boolean;
};

/**
 * Runs on the device that has the PDF. The app cannot see how full a line is, so every piece is confirmed
 * and only a few are on the way at once. That leaves room for the voice chat, and a new page comes soon
 * after a page turn.
 */
export class PageSender {
  private followers = new Map<string, Follower>();
  private pictures = new Map<number, Promise<Picture>>();
  private isClosed = false;
  private book: string;
  private pages: PageSource;
  private send: Send;

  constructor(book: string, pages: PageSource, send: Send) {
    this.book = book;
    this.pages = pages;
    this.send = send;
  }

  asked(from: string, want: Want) {
    const now = performance.now();
    let follower = this.followers.get(from);
    const starts = (follower?.starts ?? []).filter((at) => now - at < 20_000);
    // Coming back a few times is normal. Starting over all the time would fill the line for everybody.
    if (!follower || (want.again && starts.length < 4)) {
      follower = {
        want,
        sent: new Map(),
        count: follower?.count ?? 0,
        onTheWay: [],
        limit: 3,
        fastestTrip: Infinity,
        starts: [...starts, now],
        pieces: follower?.pieces ?? [],
        isBusy: false,
      };
      this.followers.set(from, follower);
    }

    // Ignore a confirmation of a piece that was never sent.
    const arrived = want.arrived > follower.count ? 0 : want.arrived;
    const confirmed = follower.onTheWay.find((piece) => piece.number === arrived);
    if (confirmed) adjustLimit(follower, now - confirmed.sentAt);
    follower.onTheWay = follower.onTheWay.filter((piece) => piece.number > arrived);

    const sentBefore = follower.sent;
    follower.want = want;
    follower.sent = new Map();
    for (const { page, have } of want.pages) {
      follower.sent.set(page, Math.max(have, sentBefore.get(page) ?? 0));
    }
    void this.serve(from, follower);
  }

  /** Sends pieces until enough are on the way. It goes on when some of them are confirmed. */
  private async serve(id: string, follower: Follower) {
    if (follower.isBusy) return;
    follower.isBusy = true;
    try {
      while (true) {
        const { want } = follower;
        const piece = await this.nextPiece(follower);
        // Making a picture takes a moment, and they may be on another page by now.
        if (follower.want !== want) continue;
        if (!piece || this.isClosed || this.followers.get(id) !== follower) break;
        const now = performance.now();
        follower.pieces = follower.pieces.filter((at) => now - at < 20_000);
        // Someone who really reads this fast asks again a moment later.
        if (follower.pieces.length >= maxPieces) break;
        follower.pieces.push(now);
        follower.count += 1;
        follower.sent.set(piece.page, (follower.sent.get(piece.page) ?? 0) + 1);
        follower.onTheWay.push({ number: follower.count, sentAt: now });
        this.send([id], { ...piece, book: this.book, number: follower.count });
      }
    } catch (error) {
      console.warn('Could not share a page', error);
    }
    follower.isBusy = false;
  }

  /** First the words of the page on the screen, then its picture, then the same for the next page. */
  private async nextPiece({ want, sent, onTheWay, limit }: Follower) {
    for (const { page } of want.pages) {
      const count = sent.get(page) ?? 0;
      if (count === 0) {
        // The words are small, so one more than the limit is fine.
        if (onTheWay.length >= limit + 1) return null;
        return { type: 'text', page, text: packPageText(await this.pages.text(page)) };
      }
      if (want.isFlipping || onTheWay.length >= limit) return null;
      const { format, parts } = await this.picture(page);
      const part = count - 1;
      if (part < parts.length) {
        return { type: 'picture', page, format, part, parts: parts.length, data: parts[part] };
      }
    }
    return null;
  }

  private picture(page: number): Promise<Picture> {
    let picture = this.pictures.get(page);
    if (!picture) {
      picture = this.pages.picture(page, pictureWidth, pictureQuality).then(splitPicture);
      this.pictures.set(page, picture);
      picture.catch(() => this.pictures.delete(page));
      const oldest = this.pictures.keys().next().value;
      if (this.pictures.size > maxCachedPictures && oldest !== undefined) {
        this.pictures.delete(oldest);
      }
    }
    return picture;
  }

  close() {
    this.isClosed = true;
    this.followers.clear();
    this.pictures.clear();
  }
}

async function splitPicture(blob: Blob): Promise<Picture> {
  const text = await toBase64(blob);
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += partLength) {
    parts.push(text.slice(start, start + partLength));
  }
  return { format: blob.type === 'image/webp' ? 'webp' : 'jpeg', parts };
}

/** Raises the limit slowly while pieces arrive quickly, and halves it when they start to queue. */
function adjustLimit(follower: Follower, trip: number) {
  // A single piece cannot queue. If trips stay long even then, the line itself has become slower.
  const allowance = follower.limit === 1 ? 100 : 0;
  follower.fastestTrip = Math.min(follower.fastestTrip + allowance, trip);
  const isQueueing = trip > follower.fastestTrip + 300;
  if (isQueueing) follower.limit = Math.max(1, Math.floor(follower.limit / 2));
  else follower.limit = Math.min(maxOnTheWay, follower.limit + 1 / follower.limit);
}

/** A promise that is resolved from outside, and that can say whether it is done. */
type Deferred<Value> = {
  promise: Promise<Value>;
  resolve: (value: Value) => void;
  isSettled: boolean;
};

function defer<Value>(): Deferred<Value> {
  let resolvePromise!: (value: Value) => void;
  const promise = new Promise<Value>((resolve) => {
    resolvePromise = resolve;
  });
  const deferred: Deferred<Value> = {
    promise,
    isSettled: false,
    resolve: (value) => {
      deferred.isSettled = true;
      resolvePromise(value);
    },
  };
  return deferred;
}

type RemotePage = {
  text: Deferred<PageText>;
  picture: Deferred<string>;
  /** The parts of the picture. An empty string is a part that is still missing. */
  parts: string[];
  url: string;
};

const maxKeptPages = 40;

/** Pictures wait this long after a page turn, so pages that are only flipped past are not sent. */
const flipPause = 300;

/** Asks again when nothing has arrived for this long. */
const answerTimeout = 20_000;

/** Runs on the devices of the others. Pages are kept in memory only. */
export class RemotePages {
  private pages = new Map<number, RemotePage>();
  /** The page on the screen, and the one to prepare after it. */
  private watched: number[] = [];
  private isFlipping = false;
  /** The number of the last piece. It tells the sender how many are still on the way. */
  private arrived = 0;
  private lastReportAt = 0;
  private flipTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setInterval>;
  private book: string;
  private ask: (message: Want & { type: 'want' }) => void;

  constructor(book: string, ask: (message: Want & { type: 'want' }) => void) {
    this.book = book;
    this.ask = ask;
    this.retryTimer = setInterval(() => {
      const isMissing = this.watched.some((page) => !this.has(page));
      if (isMissing && performance.now() - this.lastReportAt > answerTimeout) this.report(true);
    }, 2000);
  }

  watch(...pages: number[]) {
    if (String(pages) === String(this.watched)) return;
    const isFirst = this.watched.length === 0;
    this.watched = pages;
    for (const page of pages) this.entry(page);
    this.isFlipping = !isFirst;
    this.report(isFirst);
    clearTimeout(this.flipTimer);
    if (isFirst) return;
    this.flipTimer = setTimeout(() => {
      this.isFlipping = false;
      this.report();
    }, flipPause);
  }

  /** Starts over, because the person with the PDF has just come back. */
  askNow() {
    for (const page of this.watched) {
      if (!this.has(page)) this.entry(page).parts = [];
    }
    if (this.watched.length > 0) this.report(true);
  }

  receive(message: Piece) {
    if (message.book !== this.book) return;
    this.arrived = message.number;
    // Pages that this app did not ask for have no entry and are ignored.
    const entry = this.pages.get(message.page);
    if (entry && message.type === 'text') entry.text.resolve(message.text);
    if (entry && message.type === 'picture' && !entry.picture.isSettled) addPart(entry, message);
    this.report();
  }

  text(page: number): Promise<PageText> {
    return this.entry(page).text.promise;
  }

  picture(page: number): Promise<string> {
    return this.entry(page).picture.promise;
  }

  /** The words of this page have arrived. */
  knows(page: number): boolean {
    return this.pages.get(page)?.text.isSettled ?? false;
  }

  /** The picture of this page has arrived. */
  has(page: number): boolean {
    return this.pages.get(page)?.picture.isSettled ?? false;
  }

  close() {
    clearInterval(this.retryTimer);
    clearTimeout(this.flipTimer);
    for (const { url } of this.pages.values()) {
      if (url) URL.revokeObjectURL(url);
    }
    this.pages.clear();
  }

  /** Tells the sender what is here already. With `again`, it forgets what it thinks is still on the way. */
  private report(again = false) {
    const pages = this.watched.map((page) => ({ page, have: this.countPieces(page) }));
    this.lastReportAt = performance.now();
    this.ask({
      type: 'want',
      book: this.book,
      pages,
      arrived: this.arrived,
      isFlipping: this.isFlipping,
      again,
    });
  }

  /** The words are the first piece, then come the parts of the picture. Counts up to the first missing one. */
  private countPieces(page: number): number {
    const { text, parts } = this.entry(page);
    if (!text.isSettled) return 0;
    const firstMissing = parts.indexOf('');
    return 1 + (firstMissing === -1 ? parts.length : firstMissing);
  }

  private entry(page: number): RemotePage {
    let entry = this.pages.get(page);
    if (!entry) {
      entry = { text: defer(), picture: defer(), parts: [], url: '' };
      this.pages.set(page, entry);
      this.forgetOldPages();
    }
    return entry;
  }

  private forgetOldPages() {
    for (const [page, { url }] of this.pages) {
      if (this.pages.size <= maxKeptPages) return;
      if (this.watched.includes(page)) continue;
      if (url) URL.revokeObjectURL(url);
      this.pages.delete(page);
    }
  }
}

function addPart(
  entry: RemotePage,
  { part, parts, data, format }: Extract<Piece, { type: 'picture' }>,
) {
  if (entry.parts.length !== parts) entry.parts = Array.from({ length: parts }, () => '');
  entry.parts[part] = data;
  if (entry.parts.includes('')) return;
  entry.url = toPictureUrl(entry.parts, format);
  // Only the number of parts matters from here on, so the data can go.
  entry.parts.fill('done');
  if (entry.url) entry.picture.resolve(entry.url);
}

function toPictureUrl(parts: string[], format: 'webp' | 'jpeg'): string {
  try {
    const text = atob(parts.join(''));
    const bytes = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: `image/${format}` }));
  } catch {
    return '';
  }
}
