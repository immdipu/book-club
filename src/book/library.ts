// Your books, kept in this browser on this device. Nothing here is ever sent anywhere.
//
// They live in the browser's Cache Storage. Inside another site's page, as on Free4Talk, Safari empties
// IndexedDB and localStorage every time it quits, but it keeps this one (checked on iOS 18.2 and 26.0).

import type { Mark } from '../room/messages.ts';

export type SavedMark = Omit<Mark, 'by'> & { by?: string | null };
/** `at` is the number of the word on its page. Words from before the quiz don't have it. */
export type SavedWord = { word: string; page: number; sentence: string; at?: number };

export type SavedBook = {
  /** The PDF's own fingerprint and size, or "free:alice" for the free books. */
  key: string;
  title: string;
  pageCount: number;
  page: number;
  openedAt: number;
  cover: string;
  bookmarks: number[];
  marks: SavedMark[];
  /** In which visit to which room I kept them. After that the names beside them mean nothing any more. */
  visit?: string;
  words: SavedWord[];
  zoom?: number;
  /** Taken off the shelf. The files go a little later, so there is time to undo. */
  isRemoved?: boolean;
};

const openStore = () => caches.open('book-club');
const bookAddress = (key: string) => `./kept/books/${encodeURIComponent(key)}`;
const fileAddress = (key: string) => `./kept/files/${encodeURIComponent(key)}`;
const settingsAddress = './kept/settings';
const asResponse = (value: unknown) => new Response(JSON.stringify(value));

export async function listBooks(): Promise<SavedBook[]> {
  const store = await openStore();
  const requests = (await store.keys()).filter((request) => request.url.includes('/kept/books/'));
  const saved = await Promise.all(
    requests.map(async (request) => (await store.match(request))?.json()),
  );
  const books = saved.filter((book): book is SavedBook => Boolean(book));
  // The app was closed before these were really deleted.
  for (const book of books.filter((one) => one.isRemoved)) void removeBook(book.key);
  return newestFirst(books.filter((book) => !book.isRemoved));
}

export const newestFirst = (books: SavedBook[]) =>
  [...books].sort((one, two) => two.openedAt - one.openedAt);

export async function readBook(key: string): Promise<SavedBook | null> {
  const store = await openStore();
  return (await store.match(bookAddress(key)))?.json() ?? null;
}

export async function saveBook(book: SavedBook): Promise<void> {
  const store = await openStore();
  await store.put(bookAddress(book.key), asResponse(book));
}

export async function saveFile(key: string, file: Blob): Promise<void> {
  const store = await openStore();
  await store.put(fileAddress(key), new Response(file));
}

export async function readFile(key: string): Promise<Blob | null> {
  const store = await openStore();
  const response = await store.match(fileAddress(key));
  return response ? response.blob() : null;
}

export async function removeBook(key: string): Promise<void> {
  const store = await openStore();
  await store.delete(bookAddress(key));
  await store.delete(fileAddress(key));
}

/** Asks the browser not to clear the books when space runs low. */
export async function askToKeepBooks(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

// ---- Small choices: colours, text size, language ----

const settingNames = ['look', 'my-language', 'hints-seen', 'large-text-offered'];

export function readSetting(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

let copyTimer: ReturnType<typeof setTimeout>;

export function saveSetting(name: string, value: string) {
  try {
    localStorage.setItem(name, value);
  } catch {
    // The choice still applies until the app closes.
    return;
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(async () => {
    const all = settingNames
      .map((one) => [one, readSetting(one)])
      .filter(([, saved]) => saved !== null);
    const store = await openStore();
    await store.put(settingsAddress, asResponse(Object.fromEntries(all)));
  }, 400);
}

/** Brings the choices back after Safari has emptied localStorage. Returns true when there was something to restore. */
export async function restoreSettings(): Promise<boolean> {
  if (settingNames.some((name) => readSetting(name) !== null)) return false;
  const store = await openStore();
  const saved = await (await store.match(settingsAddress))?.json();
  if (!saved) return false;
  for (const name of settingNames)
    if (typeof saved[name] === 'string') saveSetting(name, saved[name]);
  return true;
}
