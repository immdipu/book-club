// Carries single pages between people. The person who opened a PDF sends a picture and the text of the
// pages others are looking at. The file itself never leaves their device, and nobody stores the pages.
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

type Job = { page: number; to: Set<string>; soon: boolean };
type Picture = { format: 'webp' | 'jpeg'; parts: string[] };

async function toParts(blob: Blob): Promise<Picture> {
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const text = address.slice(address.indexOf(',') + 1);
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += partLength) parts.push(text.slice(start, start + partLength));
  return { format: blob.type === 'image/webp' ? 'webp' : 'jpeg', parts };
}

/** Runs on the device of whoever opened the PDF. */
export class PageSender {
  private jobs: Job[] = [];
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
    // A page someone is looking at goes before pages others only prepare.
    const waiting = this.jobs.find((job) => job.page === page);
    if (waiting) {
      waiting.to.add(from);
      waiting.soon &&= soon;
    } else {
      this.jobs.push({ page, to: new Set([from]), soon });
    }
    if (!this.working) void this.work();
  }

  private async work() {
    this.working = true;
    // When a reader turns the page everyone asks at once. Waiting a moment lets one answer serve all.
    await wait(60);
    while (this.jobs.length > 0 && !this.closed) {
      const urgent = this.jobs.findIndex((job) => !job.soon);
      const [job] = this.jobs.splice(Math.max(0, urgent), 1);
      try {
        await this.deliver(job);
      } catch (error) {
        console.warn('Could not share page', job.page + 1, error);
      }
    }
    this.working = false;
  }

  private async deliver(job: Job) {
    const receivers = () => [...job.to].filter(this.isPresent);
    const { book } = this;
    const { page } = job;
    // The text is tiny and arrives at once, so people can start before the picture is there.
    this.send(receivers(), { type: 'text', book, page, text: packPageText(await this.pages.text(page)) });
    const { format, parts } = await this.picture(page);
    let allowance = partLength * 4;
    let before = performance.now();
    for (let part = 0; part < parts.length; part += 1) {
      const to = receivers();
      if (this.closed || to.length === 0) return;
      const cost = parts[part].length * to.length;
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
  private watched = new Set<number>();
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
    this.watched = new Set(next === null ? [page] : [page, next]);
    this.request(page, false);
    if (next !== null) this.request(next, true);
  }

  private request(page: number, soon: boolean) {
    const entry = this.entry(page);
    const isWaiting = performance.now() - entry.askedAt < 8000;
    if (entry.picture.settled || (entry.askedAt > 0 && isWaiting)) return;
    entry.askedAt = performance.now();
    this.ask({ type: 'want', book: this.book, page, soon });
  }

  private askAgain() {
    for (const page of this.watched) this.request(page, false);
  }

  /** The person with the book is back, so ask at once instead of waiting. */
  askNow() {
    for (const page of this.watched) {
      this.entry(page).askedAt = 0;
      this.request(page, false);
    }
  }

  receive(message: Extract<Message, { type: 'text' | 'picture' }>) {
    const entry = this.pages.get(message.page);
    // Only pages this app asked for are accepted.
    if (!entry || message.book !== this.book) return;
    entry.askedAt = performance.now();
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
      if (this.watched.has(page)) continue;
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
