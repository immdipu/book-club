// Carries single pages between people. The person who opened a PDF sends a picture and the text of the
// pages others are looking at. The file itself never leaves their device, and nobody stores the pages.
import { toBase64 } from '../book/base64.ts';
import { packPageText, type PageText } from '../book/pageText.ts';
import type { Message } from './messages.ts';

type Send = (to: string[], message: unknown) => void;

type PageMaker = {
  text: (page: number) => Promise<PageText>;
  picture: (page: number, width: number, quality: number) => Promise<Blob>;
};

const pictureWidth = 1200;
const pictureQuality = 0.3;
const partLength = 14_000;
/** Voice comes first: pages never use more upload than this, counted over all receivers. */
const bytesPerSecond = 300_000;
/** Pictures wait this long. Someone who flips through the book is on another page by then, and the line stays free. */
const calmTime = 200;

type Job = { page: number; to: Set<string>; soon: boolean; askedAt: number };
type Picture = { format: 'webp' | 'jpeg'; parts: string[] };

async function toParts(blob: Blob): Promise<Picture> {
  const text = await toBase64(blob);
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += partLength) parts.push(text.slice(start, start + partLength));
  return { format: blob.type === 'image/webp' ? 'webp' : 'jpeg', parts };
}

/** Runs on the device of whoever opened the PDF. */
export class PageSender {
  private jobs: Job[] = [];
  /** The page being sent right now. */
  private current: Job | null = null;
  private pictures = new Map<number, Promise<Picture>>();
  private working = false;
  private closed = false;
  private book: string;
  private pages: PageMaker;
  private send: Send;
  private isPresent: (id: string) => boolean;

  constructor(book: string, pages: PageMaker, send: Send, isPresent: (id: string) => boolean) {
    this.book = book;
    this.pages = pages;
    this.send = send;
    this.isPresent = isPresent;
  }

  asked(from: string, page: number, soon: boolean) {
    if (!soon) this.forgetOtherPages(from, page);
    if (this.current?.page === page && this.current.to.has(from)) return;
    const askedAt = performance.now();
    // A page someone is looking at goes before pages others only prepare.
    const waiting = this.jobs.find((job) => job.page === page);
    if (waiting) {
      waiting.to.add(from);
      waiting.soon &&= soon;
      waiting.askedAt = askedAt;
    } else {
      this.jobs.push({ page, to: new Set([from]), soon, askedAt });
    }
    if (!this.working) void this.work();
  }

  /** This person looks at another page now, so the ones they passed on the way are not needed any more. */
  private forgetOtherPages(from: string, page: number) {
    for (const job of this.jobs) {
      if (job.page !== page) job.to.delete(from);
    }
    if (this.current && this.current.page !== page) this.current.to.delete(from);
    this.jobs = this.jobs.filter((job) => job.to.size > 0);
  }

  private async work() {
    this.working = true;
    // When a reader turns the page everyone asks at once. Waiting a moment lets one answer serve all.
    await wait(60);
    while (this.jobs.length > 0 && !this.closed) {
      const urgent = this.jobs.findIndex((job) => !job.soon);
      const [job] = this.jobs.splice(Math.max(0, urgent), 1);
      this.current = job;
      try {
        await this.deliver(job);
      } catch (error) {
        console.warn('Could not share page', job.page + 1, error);
      }
      this.current = null;
    }
    this.working = false;
  }

  private async deliver(job: Job) {
    const receivers = () => [...job.to].filter(this.isPresent);
    const { book } = this;
    const { page } = job;
    // The text is tiny and arrives at once, so people can start before the picture is there.
    this.send(receivers(), { type: 'text', book, page, text: packPageText(await this.pages.text(page)) });
    const calmLeft = calmTime - (performance.now() - job.askedAt);
    if (calmLeft > 0) await wait(calmLeft);
    if (receivers().length === 0) return;
    const { format, parts } = await this.picture(page);
    let allowance = partLength * 4;
    let before = performance.now();
    for (let part = 0; part < parts.length; part += 1) {
      const to = receivers();
      if (this.closed || to.length === 0) return;
      // With a big crowd, one part alone is more than a second's share.
      const cost = Math.min(parts[part].length * to.length, bytesPerSecond);
      while (allowance < cost) {
        await wait(30);
        const now = performance.now();
        // Browsers slow timers in background tabs, so the allowance grows with real time.
        allowance = Math.min(allowance + ((now - before) / 1000) * bytesPerSecond, bytesPerSecond);
        before = now;
      }
      allowance -= cost;
      this.send(to, { type: 'picture', book, page, format, part, parts: parts.length, data: parts[part] });
    }
  }

  private picture(page: number): Promise<Picture> {
    let picture = this.pictures.get(page);
    if (!picture) {
      picture = this.pages.picture(page, pictureWidth, pictureQuality).then(toParts);
      this.pictures.set(page, picture);
      picture.catch(() => this.pictures.delete(page));
      const oldest = this.pictures.keys().next().value;
      if (this.pictures.size > 10 && oldest !== undefined) this.pictures.delete(oldest);
    }
    return picture;
  }

  close() {
    this.closed = true;
    this.jobs = [];
    this.pictures.clear();
  }
}

type Waiting<Value> = { promise: Promise<Value>; resolve: (value: Value) => void; settled: boolean };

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

type RemotePage = {
  text: Waiting<PageText>;
  picture: Waiting<string>;
  parts: string[];
  received: number;
  askedAt: number;
  address: string;
};

const mostKept = 40;

/** Runs on everyone else's device. Pages live in memory only and disappear with the app. */
export class RemotePages {
  private pages = new Map<number, RemotePage>();
  /** The page on screen, and the one to prepare after it. */
  private page = -1;
  private next: number | null = null;
  private timer: ReturnType<typeof setInterval>;
  private book: string;
  private ask: (message: { type: 'want'; book: string; page: number; soon: boolean }) => void;

  constructor(book: string, ask: (message: { type: 'want'; book: string; page: number; soon: boolean }) => void) {
    this.book = book;
    this.ask = ask;
    this.timer = setInterval(() => this.askAgain(), 2000);
  }

  private entry(page: number): RemotePage {
    let entry = this.pages.get(page);
    if (!entry) {
      entry = { text: waiting(), picture: waiting(), parts: [], received: 0, askedAt: 0, address: '' };
      this.pages.set(page, entry);
      this.forgetOldPages();
    }
    return entry;
  }

  /** Tells the sender which page is on screen, and which one to prepare after it. */
  watch(page: number, next: number | null) {
    const hasTurned = page !== this.page;
    const before = [this.page, this.next];
    this.page = page;
    this.next = next;
    for (const one of before) {
      // The sender drops pages nobody looks at any more. Coming back to one means asking again.
      const left = one !== null && !this.isWatched(one) ? this.pages.get(one) : undefined;
      if (left) left.askedAt = 0;
    }
    this.request(page, false, hasTurned);
    if (next !== null) this.request(next, true, hasTurned);
  }

  private isWatched(page: number) {
    return page === this.page || page === this.next;
  }

  private request(page: number, soon: boolean, hasTurned = false) {
    const entry = this.entry(page);
    const isExpected = entry.askedAt > 0 && performance.now() - entry.askedAt < 8000;
    const isArriving = isExpected && entry.received > 0;
    // After a page turn the sender must hear about it, unless this very page is already on its way.
    if (entry.picture.settled || isArriving || (isExpected && !hasTurned)) return;
    entry.askedAt = performance.now();
    this.ask({ type: 'want', book: this.book, page, soon });
  }

  private askAgain() {
    if (this.page >= 0) this.request(this.page, false);
    if (this.next !== null) this.request(this.next, true);
  }

  /** The person with the book is back, so ask at once instead of waiting. */
  askNow() {
    for (const page of [this.page, this.next]) {
      const entry = page === null ? undefined : this.pages.get(page);
      if (entry) entry.askedAt = 0;
    }
    this.askAgain();
  }

  receive(message: Extract<Message, { type: 'text' | 'picture' }>) {
    const entry = this.pages.get(message.page);
    // Only pages this app asked for are accepted.
    if (!entry || message.book !== this.book) return;
    if (this.isWatched(message.page)) entry.askedAt = performance.now();
    if (message.type === 'text') {
      entry.text.resolve(message.text);
      return;
    }
    if (entry.picture.settled) return;
    if (entry.parts.length !== message.parts) {
      entry.parts = Array.from({ length: message.parts }, () => '');
      entry.received = 0;
    }
    if (!entry.parts[message.part]) entry.received += 1;
    entry.parts[message.part] = message.data;
    if (entry.received < message.parts) return;
    entry.address = toAddress(entry.parts, message.format);
    entry.parts = [];
    if (entry.address) entry.picture.resolve(entry.address);
  }

  text(page: number): Promise<PageText> {
    return this.entry(page).text.promise;
  }

  picture(page: number): Promise<string> {
    return this.entry(page).picture.promise;
  }

  has(page: number): boolean {
    return this.pages.get(page)?.picture.settled ?? false;
  }

  private forgetOldPages() {
    for (const [page, entry] of this.pages) {
      if (this.pages.size <= mostKept) return;
      if (this.isWatched(page)) continue;
      if (entry.address) URL.revokeObjectURL(entry.address);
      this.pages.delete(page);
    }
  }

  close() {
    clearInterval(this.timer);
    for (const entry of this.pages.values()) {
      if (entry.address) URL.revokeObjectURL(entry.address);
    }
    this.pages.clear();
  }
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

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
