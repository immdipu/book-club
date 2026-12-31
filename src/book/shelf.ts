import { toBase64 } from './base64.ts';
import { freeBookCover } from './freeBooks.ts';
import {
  requestPersistentStorage,
  listBooks,
  newestFirst,
  readBook,
  removeBook,
  saveBook,
  type SavedBook,
  saveFile,
} from './storage.ts';
import { restoreSettings } from '../settings.ts';
import { get, type OpenBook, readLook, set, showNotice, undoTime } from '../state.ts';

// ---- The shelf ----

let shelf: Promise<void> | null = null;

/** Reads the shelf once. Whatever opens a book waits for this, or it would write over saved highlights. */
export function readShelf(): Promise<void> {
  shelf ??= (async () => {
    try {
      if (await restoreSettings()) set({ look: readLook() });
      set({ library: await listBooks(), canKeepBooks: true });
    } catch {
      set({ canKeepBooks: false });
    }
  })();
  return shelf;
}

export const booksWithout = (key: string) => get().library.filter((one) => one.key !== key);

/** The app may be open in another tab too. Gives what that one saved of this book since. */
async function savedElsewhere(key: string, knownSince: number): Promise<SavedBook | null> {
  const saved = await readBook(key).catch(() => null);
  return saved && !saved.isRemoved && saved.openedAt > knownSince ? saved : null;
}

export async function refreshFromShelf(key: string) {
  await readShelf();
  const known = get().library.find((one) => one.key === key);
  const newer = await savedElsewhere(key, known?.openedAt ?? 0);
  if (newer) set({ library: newestFirst([...booksWithout(key), newer]) });
}

/** Takes a book off the shelf. It is really deleted a little later, so there is time to undo. */
export function forgetBook(book: SavedBook) {
  set({ library: booksWithout(book.key) });
  // Written down at once, so it stays away even if the app closes before then.
  saveBook({ ...book, isRemoved: true }).catch(() => {});
  const timer = setTimeout(() => {
    const isBack = get().library.some((one) => one.key === book.key);
    if (!isBack) removeBook(book.key).catch(() => {});
  }, undoTime);
  showNotice(`“${book.title}” was removed.`, undefined, () => {
    clearTimeout(timer);
    set({ library: newestFirst([...booksWithout(book.key), book]) });
    saveBook(book).catch(() => {});
  });
}

// ---- Keeping ----

export async function keep(book: OpenBook, file: Blob) {
  try {
    await saveFile(book.key, file);
    await rememberBook(book, { isNew: true });
    void requestPersistentStorage();
  } catch (error) {
    console.warn('Could not keep this book', error);
    set({ canKeepBooks: false });
    showNotice('This browser can’t keep the PDF. You will need to pick it again next time.');
    return;
  }
  await addCover(book);
}

/** The first page as a small picture. The shelf shows the title until it is there. */
export async function addCover(book: OpenBook) {
  if (book.pages.kind !== 'here') return;
  try {
    const picture = await book.pages.pdf.picture(0, 360, 0.75);
    await rememberBook(book, { cover: `data:${picture.type};base64,${await toBase64(picture)}` });
  } catch {
    // The book was closed first. The cover is made the next time it opens.
  }
}

/** Writes down the current place, highlights and words of a book. */
async function rememberBook(book: OpenBook, { isNew = false, cover = '' } = {}) {
  const state = get();
  if (book.pages.kind !== 'here') return;
  const saved = state.library.find((one) => one.key === book.key);
  // A picked PDF is listed only once its file is stored.
  if (!saved && !book.free && !isNew) return;
  const record: SavedBook = {
    key: book.key,
    title: book.title,
    pageCount: book.pageCount,
    page: saved?.page ?? 0,
    openedAt: Date.now(),
    cover: cover || saved?.cover || (book.free ? freeBookCover(book.free) : ''),
    bookmarks: saved?.bookmarks ?? [],
    marks: saved?.marks ?? [],
    visit: saved?.visit,
    words: saved?.words ?? [],
    zoom: saved?.zoom,
  };
  if (state.book?.key === book.key) {
    record.page = Math.max(state.ownPlace, state.page);
    record.bookmarks = state.bookmarks;
    record.marks = state.marks;
    record.visit = state.visit;
    record.words = state.words;
    record.zoom = state.look.zoom;
  }
  set({ library: [record, ...booksWithout(book.key)] });
  const newer = await savedElsewhere(book.key, saved?.openedAt ?? 0);
  if (newer) addFrom(newer, record, book);
  await saveBook(record);
}

/** Keeps the highlights, bookmarks and words that were made in another tab. */
function addFrom(newer: SavedBook, record: SavedBook, book: OpenBook) {
  const isNew = (mark: { id: string }) => !record.marks.some((one) => one.id === mark.id);
  const addedMarks = newer.marks.filter(isNew);
  const addedWords = newer.words.filter(
    (word) => !record.words.some((one) => one.word === word.word),
  );
  record.marks = [...record.marks, ...addedMarks];
  record.words = [...record.words, ...addedWords];
  record.bookmarks = [...new Set([...record.bookmarks, ...newer.bookmarks])].sort((a, b) => a - b);
  if (get().book !== book) return;
  const marks = [...get().marks, ...addedMarks.map((mark) => ({ ...mark, by: null }))];
  set({ marks, bookmarks: record.bookmarks, words: record.words });
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

let savedAt = 0;

/** Saves almost at once, but not again and again while someone flips through the pages. */
export function saveSoon() {
  clearTimeout(saveTimer);
  const sinceLast = performance.now() - savedAt;
  saveTimer = setTimeout(saveNow, Math.max(50, 400 - sinceLast));
}

export function saveNow() {
  // Without a change there is nothing to write, and another tab may have saved more since.
  if (saveTimer === undefined) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  savedAt = performance.now();
  const { book } = get();
  if (book) rememberBook(book).catch(() => set({ canKeepBooks: false }));
}
