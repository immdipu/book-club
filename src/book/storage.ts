// Books are kept on this device, in Cache Storage. In an iframe, as on Free4Talk, Safari empties
// IndexedDB and localStorage every time it quits, but not this one (checked on iOS 18.2 and 26.0).
import type { Mark } from '../room/messages.ts';

export type SavedMark = Omit<Mark, 'by'> & { by?: string | null };

/** `at` is the index of the word on its page. Words saved before the quiz existed don't have it. */
export type SavedWord = { word: string; page: number; sentence: string; at?: number };

export type SavedBook = {
  /** The PDF's fingerprint and file size, or "free:alice" for a free book. */
  key: string;
  title: string;
  pageCount: number;
  page: number;
  openedAt: number;
  cover: string;
  bookmarks: number[];
  marks: SavedMark[];
  /** The visit in which this was saved. The names on the marks only mean something during that visit. */
  visit?: string;
  words: SavedWord[];
  zoom?: number;
  /** Has a star. It stays on the shelf until the person removes it. */
  isFavorite?: boolean;
  /** No longer on the shelf, and without its file. The page and the highlights are still known. */
  isAway?: boolean;
  /** Removed from the shelf. The files are deleted a little later, so there is time to undo. */
  isRemoved?: boolean;
};

export const openStore = () => caches.open('book-club');

const bookAddress = (key: string) => `./kept/books/${encodeURIComponent(key)}`;
const fileAddress = (key: string) => `./kept/files/${encodeURIComponent(key)}`;

export const asResponse = (value: unknown) => new Response(JSON.stringify(value));

export const newestFirst = (books: SavedBook[]) =>
  [...books].sort((a, b) => b.openedAt - a.openedAt);

export async function listBooks(): Promise<SavedBook[]> {
  const store = await openStore();
  const requests = (await store.keys()).filter((request) => request.url.includes('/kept/books/'));
  const saved = await Promise.all(
    requests.map(async (request) => (await store.match(request))?.json()),
  );
  const books = saved.filter((book): book is SavedBook => Boolean(book));
  // These were removed, but the app closed before their files were deleted.
  for (const book of books) {
    if (book.isRemoved) void removeBook(book.key);
  }
  return newestFirst(books.filter((book) => !book.isRemoved && !book.isAway));
}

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

/** Deletes the large part of a book. When it is opened again, it goes on at the same page, with its highlights. */
export async function putAway(key: string): Promise<void> {
  const book = await readBook(key);
  if (book) await saveBook({ ...book, isAway: true, cover: '' });
  const store = await openStore();
  await store.delete(fileAddress(key));
}

/** Asks the browser not to clear the books when space runs low. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // The books are still kept, but the browser may clear them.
  }
}
