// Carries single pages between people. The person who opened a PDF sends a picture and the text of the
// pages others are looking at. The file itself never leaves their device, and nobody stores the pages.
import { toBase64 } from '../book/base64.ts';
import { packPageText } from '../pdf/packPageText.ts';
import type { PageText } from '../pdf/pageText.ts';
import type { Message, Want } from './messages.ts';

type Send = (to: string[], message: unknown) => void;

type PageMaker = {
  text: (page: number) => Promise<PageText>;
  picture: (page: number, width: number, quality: number) => Promise<Blob>;
};

const pictureWidth = 1200;
const pictureQuality = 0.3;
const partLength = 14_000;
const mostAtOnce = 8;
/** Pieces for one person in 20 seconds, about 25 full pages. Someone who asks without end would fill the line for everybody. */
const mostPieces = 400;

type Picture = { format: 'webp' | 'jpeg'; parts: string[] };

async function toParts(blob: Blob): Promise<Picture> {
  const text = await toBase64(blob);
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += partLength)
    parts.push(text.slice(start, start + partLength));
  return { format: blob.type === 'image/webp' ? 'webp' : 'jpeg', parts };
}

/** Someone who reads along, and what their line can take. */
type Follower = {
  want: Want;
  /** How many pieces of the pages they need went out already. */
  sent: Map<number, number>;
  /** The number of the last piece that went out. */
  count: number;
  /** The pieces they have not confirmed yet. */
  onTheWay: { number: number; sentAt: number }[];
  /** How many pieces may be on the way at once. */
  atOnce: number;
  quickestTrip: number;
  /** When they started over lately. */
  starts: number[];
  /** When the pieces of the last 20 seconds went out. */
  pieces: number[];
  isBusy: boolean;
};

/**
 * Runs on the device of whoever opened the PDF. Nobody can see from here how full a line is, so people confirm
 * every piece, and only a few are ever on the way. Whoever turns the page gets the new one next, and voice has room.
 */
export class PageSender {
  private followers = new Map<string, Follower>();
  private pictures = new Map<number, Promise<Picture>>();
  private closed = false;
  private book: string;
  private pages: PageMaker;
  private send: Send;

  constructor(book: string, pages: PageMaker, send: Send) {
    this.book = book;
    this.pages = pages;
    this.send = send;
  }

  asked(from: string, want: Want) {
    let follower = this.followers.get(from);
    const now = performance.now();
    const starts = (follower?.starts ?? []).filter((at) => now - at < 20_000);
    // Coming back a few times is normal. Someone who starts over all the time would fill the line for everybody.
    if (!follower || (want.again && starts.length < 4)) {
      const { count = 0, pieces = [] } = follower ?? {};
      starts.push(now);
      const pace = { onTheWay: [], atOnce: 3, quickestTrip: Infinity };
      follower = { want, sent: new Map(), count, pieces, starts, ...pace, isBusy: false };
      this.followers.set(from, follower);
    }
    // Nobody can have a piece that never went out.
    const arrived = want.arrived > follower.count ? 0 : want.arrived;
    const confirmed = follower.onTheWay.find((piece) => piece.number === arrived);
    if (confirmed) learnPace(follower, now - confirmed.sentAt);
    follower.onTheWay = follower.onTheWay.filter((piece) => piece.number > arrived);

    const before = follower.sent;
    follower.want = want;
    follower.sent = new Map();
    for (const { page, have } of want.pages)
      follower.sent.set(page, Math.max(have, before.get(page) ?? 0));
    void this.serve(from, follower);
  }

  /** Sends pieces until enough are on the way. More go out as soon as some are confirmed. */
  private async serve(id: string, follower: Follower) {
    if (follower.isBusy) return;
    follower.isBusy = true;
    try {
      while (true) {
        const { want } = follower;
        const piece = await this.nextPiece(follower);
        // Making a picture takes a moment. They may be on another page by now.
        if (follower.want !== want) continue;
        if (!piece || this.closed || this.followers.get(id) !== follower) break;
        const now = performance.now();
        follower.pieces = follower.pieces.filter((at) => now - at < 20_000);
        // Someone who really reads this fast asks again a moment later.
        if (follower.pieces.length >= mostPieces) break;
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

  /** What they need most: the words on screen, the picture of that page, then the same for the next page. */
  private async nextPiece({ want, sent, onTheWay, atOnce }: Follower) {
    for (const { page } of want.pages) {
      const count = sent.get(page) ?? 0;
      if (count === 0) {
        // The words are small, so they may go out behind pictures that fill the line.
        if (onTheWay.length >= atOnce + 1) return null;
        return { type: 'text', page, text: packPageText(await this.pages.text(page)) };
      }
      if (want.isFlipping || onTheWay.length >= atOnce) return null;
      const { format, parts } = await this.picture(page);
      const part = count - 1;
      if (part < parts.length)
        return { type: 'picture', page, format, part, parts: parts.length, data: parts[part] };
    }
    return null;
  }

  private picture(page: number): Promise<Picture> {
    let picture = this.pictures.get(page);
    if (!picture) {
      picture = this.pages.picture(page, pictureWidth, pictureQuality).then(toParts);
      this.pictures.set(page, picture);
      picture.catch(() => this.pictures.delete(page));
      const oldest = this.pictures.keys().next().value;
      if (this.pictures.size > 20 && oldest !== undefined) this.pictures.delete(oldest);
    }
    return picture;
  }

  close() {
    this.closed = true;
    this.followers.clear();
    this.pictures.clear();
  }
}

/** Slowly more at once while pieces arrive quickly, half as many as soon as they queue up on the line. */
function learnPace(follower: Follower, trip: number) {
  // One piece at a time can't queue up. Trips that stay long even then mean that the line has become longer.
  const growth = follower.atOnce === 1 ? 100 : 0;
  follower.quickestTrip = Math.min(follower.quickestTrip + growth, trip);
  const isQueueing = trip > follower.quickestTrip + 300;
  if (isQueueing) follower.atOnce = Math.max(1, Math.floor(follower.atOnce / 2));
  else follower.atOnce = Math.min(mostAtOnce, follower.atOnce + 1 / follower.atOnce);
}

type Waiting<Value> = {
  promise: Promise<Value>;
  resolve: (value: Value) => void;
  settled: boolean;
};

function waiting<Value>(): Waiting<Value> {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((done) => {
    resolve = done;
  });
  const entry: Waiting<Value> = {
    promise,
    settled: false,
    resolve: (value) => {
      entry.settled = true;
      resolve(value);
    },
  };
  return entry;
}

type Piece = Extract<Message, { type: 'text' | 'picture' }>;
type RemotePage = {
  text: Waiting<PageText>;
  picture: Waiting<string>;
  parts: string[];
  address: string;
};

const mostKept = 40;
/** Pictures wait this long after a page turn. Someone who flips through the book is on another page by then. */
const calmTime = 300;
const patience = 20_000;

/** Runs on everyone else's device. Pages live in memory only and disappear with the app. */
export class RemotePages {
  private pages = new Map<number, RemotePage>();
  /** The page on screen, and the one to prepare after it. */
  private watched: number[] = [];
  private isFlipping = false;
  /** The number of the last piece that came. The sender knows from this how many are still on the way. */
  private arrived = 0;
  /** When something last arrived or was asked for. */
  private lastSign = 0;
  private calm: ReturnType<typeof setTimeout> | undefined;
  private timer: ReturnType<typeof setInterval>;
  private book: string;
  private ask: (message: Want & { type: 'want' }) => void;

  constructor(book: string, ask: (message: Want & { type: 'want' }) => void) {
    this.book = book;
    this.ask = ask;
    this.timer = setInterval(() => {
      const isMissing = this.watched.some((page) => !this.has(page));
      if (isMissing && performance.now() - this.lastSign > patience) this.report(true);
    }, 2000);
  }

  private entry(page: number): RemotePage {
    let entry = this.pages.get(page);
    if (!entry) {
      entry = { text: waiting(), picture: waiting(), parts: [], address: '' };
      this.pages.set(page, entry);
      this.forgetOldPages();
    }
    return entry;
  }

  /** Tells the sender which page is on screen, and which one to prepare after it. */
  watch(...pages: number[]) {
    if (String(pages) === String(this.watched)) return;
    const isFirst = this.watched.length === 0;
    this.watched = pages;
    for (const page of pages) this.entry(page);
    this.isFlipping = !isFirst;
    this.report(isFirst);
    clearTimeout(this.calm);
    if (isFirst) return;
    this.calm = setTimeout(() => {
      this.isFlipping = false;
      this.report();
    }, calmTime);
  }

  /** Says what is here already. With `again`, the sender forgets what it thinks is still on the way. */
  private report(again = false) {
    const pages = this.watched.map((page) => ({ page, have: this.countPieces(page) }));
    this.lastSign = performance.now();
    this.ask({
      type: 'want',
      book: this.book,
      pages,
      arrived: this.arrived,
      isFlipping: this.isFlipping,
      again,
    });
  }

  /** Counts from the start: the words are the first piece, then come the parts of the picture. */
  private countPieces(page: number): number {
    const { text, parts } = this.entry(page);
    if (!text.settled) return 0;
    const hole = parts.indexOf('');
    return 1 + (hole === -1 ? parts.length : hole);
  }

  /** Starts over with whoever has the PDF now, because they just came back. */
  askNow() {
    for (const page of this.watched) {
      if (!this.has(page)) this.entry(page).parts = [];
    }
    if (this.watched.length > 0) this.report(true);
  }

  receive(message: Piece) {
    if (message.book !== this.book) return;
    this.arrived = message.number;
    // Only pages this app asked for are accepted.
    const entry = this.pages.get(message.page);
    if (entry && message.type === 'text') entry.text.resolve(message.text);
    if (entry && message.type === 'picture' && !entry.picture.settled) addPart(entry, message);
    this.report();
  }

  text(page: number): Promise<PageText> {
    return this.entry(page).text.promise;
  }

  picture(page: number): Promise<string> {
    return this.entry(page).picture.promise;
  }

  /** The words of this page are here. */
  knows(page: number): boolean {
    return this.pages.get(page)?.text.settled ?? false;
  }

  has(page: number): boolean {
    return this.pages.get(page)?.picture.settled ?? false;
  }

  private forgetOldPages() {
    for (const [page, entry] of this.pages) {
      if (this.pages.size <= mostKept) return;
      if (this.watched.includes(page)) continue;
      if (entry.address) URL.revokeObjectURL(entry.address);
      this.pages.delete(page);
    }
  }

  close() {
    clearInterval(this.timer);
    clearTimeout(this.calm);
    for (const entry of this.pages.values()) {
      if (entry.address) URL.revokeObjectURL(entry.address);
    }
    this.pages.clear();
  }
}

function addPart(
  entry: RemotePage,
  { part, parts, data, format }: Extract<Piece, { type: 'picture' }>,
) {
  if (entry.parts.length !== parts) entry.parts = Array.from({ length: parts }, () => '');
  entry.parts[part] = data;
  if (entry.parts.includes('')) return;
  entry.address = toAddress(entry.parts, format);
  // The picture is complete. From here on only the number of parts matters.
  entry.parts.fill('done');
  if (entry.address) entry.picture.resolve(entry.address);
}

function toAddress(parts: string[], format: 'webp' | 'jpeg'): string {
  try {
    const text = atob(parts.join(''));
    const bytes = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: `image/${format}` }));
  } catch {
    return '';
  }
}
