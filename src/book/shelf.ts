import { restoreSettings } from '../settings.ts';
import { get, type OpenBook, readLook, set, showNotice, undoTime } from '../state.ts';
import { toBase64 } from './base64.ts';
import { freeBookCover } from './freeBooks.ts';
import {
  listBooks,
  newestFirst,
  putAway,
  readBook,
  removeBook,
  requestPersistentStorage,
  saveBook,
  type SavedBook,
  saveFile,
} from './storage.ts';

let shelf: Promise<void> | null = null;

/** Reads the shelf once. Wait for this before opening a book, or saved highlights would be overwritten. */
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

export const libraryWithout = (key: string) => get().library.filter((book) => book.key !== key);

/** The app may also be open in another tab. Returns the book if that tab saved it after `knownSince`. */
async function savedElsewhere(key: string, knownSince: number): Promise<SavedBook | null> {
  const saved = await readBook(key).catch(() => null);
  return saved && !saved.isRemoved && saved.openedAt > knownSince ? saved : null;
}

export async function refreshFromShelf(key: string) {
  await readShelf();
  const known = get().library.find((book) => book.key === key);
  const newer = await savedElsewhere(key, known?.openedAt ?? 0);
  if (newer) set({ library: newestFirst([...libraryWithout(key), newer]) });
}

/** Takes a book off the shelf and deletes it once the time to undo is over. */
export function removeFromShelf(book: SavedBook) {
  set({ library: libraryWithout(book.key) });
  // Saved at once, so the book stays away even if the app closes before it is deleted.
  saveBook({ ...book, isRemoved: true }).catch(() => {});
  const timer = setTimeout(() => {
    // The same PDF may have been picked again in the meantime.
    const isBack = get().library.some((saved) => saved.key === book.key);
    if (!isBack) removeBook(book.key).catch(() => {});
  }, undoTime);
  showNotice(`“${book.title}” was removed.`, undefined, () => {
    clearTimeout(timer);
    set({ library: newestFirst([...libraryWithout(book.key), book]) });
    saveBook(book).catch(() => {});
  });
}

export function toggleFavorite(book: SavedBook) {
  // With the time of now, the book is the first one on its new shelf, and other tabs take over the star.
  const changes = { isFavorite: !book.isFavorite, isAway: false, openedAt: Date.now() };
  set({ library: newestFirst([...libraryWithout(book.key), { ...book, ...changes }]) });
  // Another tab may have saved newer highlights.
  readBook(book.key)
    .then((saved) => saveBook({ ...(saved ?? book), ...changes }))
    .catch(() => set({ canKeepBooks: false }));
}

/** Only this many books without a star stay on the shelf. */
export const shelfLimit = 20;

async function putOldBooksAway() {
  const withoutStar = newestFirst(get().library.filter((book) => !book.isFavorite));
  for (const { key, openedAt } of withoutStar.slice(shelfLimit)) {
    // In another tab it may have got a star, or someone is reading it there.
    const newer = await savedElsewhere(key, openedAt);
    const rest = libraryWithout(key);
    if (newer) {
      set({ library: newestFirst([...rest, newer]) });
    } else {
      set({ library: rest });
      await putAway(key);
    }
  }
}

export async function keepBook(book: OpenBook, file: Blob) {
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

export async function addCover(book: OpenBook) {
  if (book.pages.kind !== 'here') return;
  try {
    const picture = await book.pages.pdf.picture(0, 360, 0.75);
    await rememberBook(book, { cover: `data:${picture.type};base64,${await toBase64(picture)}` });
  } catch {
    // The book was closed too early. The cover is made the next time it opens.
  }
}

async function rememberBook(book: OpenBook, { isNew = false, cover = '' } = {}) {
  const state = get();
  if (book.pages.kind !== 'here') return;
  const saved = state.library.find((savedBook) => savedBook.key === book.key);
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
    isFavorite: saved?.isFavorite,
  };
  if (state.book?.key === book.key) {
    record.page = Math.max(state.ownPlace, state.page);
    record.bookmarks = state.bookmarks;
    record.marks = state.marks;
    record.visit = state.visit;
    record.words = state.words;
    record.zoom = state.look.zoom;
  }
  set({ library: [record, ...libraryWithout(book.key)] });
  const newer = await savedElsewhere(book.key, saved?.openedAt ?? 0);
  if (newer) mergeInto(record, newer, book);
  await saveBook(record);
  await putOldBooksAway();
}

/** Adds the highlights, bookmarks and words that were made in another tab, and takes over the star. */
function mergeInto(record: SavedBook, newer: SavedBook, book: OpenBook) {
  const addedMarks = newer.marks.filter(
    (newMark) => !record.marks.some((mark) => mark.id === newMark.id),
  );
  const addedWords = newer.words.filter(
    (newWord) => !record.words.some((saved) => saved.word === newWord.word),
  );
  record.isFavorite = newer.isFavorite;
  record.marks = [...record.marks, ...addedMarks];
  record.words = [...record.words, ...addedWords];
  record.bookmarks = [...new Set([...record.bookmarks, ...newer.bookmarks])].sort((a, b) => a - b);
  if (get().book !== book) return;
  const marks = [...get().marks, ...addedMarks.map((mark) => ({ ...mark, by: null }))];
  set({ marks, bookmarks: record.bookmarks, words: record.words });
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let savedAt = 0;

/** Saves after 50 ms, but at most once every 400 ms while someone flips through the pages. */
export function saveSoon() {
  clearTimeout(saveTimer);
  const sinceLast = performance.now() - savedAt;
  saveTimer = setTimeout(saveNow, Math.max(50, 400 - sinceLast));
}

export function saveNow() {
  // Without a change there is nothing to save, and another tab may have saved something newer.
  if (saveTimer === undefined) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  savedAt = performance.now();
  const { book } = get();
  if (book?.pages.kind === 'sent') saveNotes(book);
  else if (book) rememberBook(book).catch(() => set({ canKeepBooks: false }));
}

type Notes = Pick<SavedBook, 'marks' | 'bookmarks' | 'words'> &
  Partial<Pick<SavedBook, 'page' | 'visit' | 'zoom'>>;

const notesName = (book: OpenBook) => `notes ${book.key}`;

/**
 * Somebody else's PDF is never on the shelf. What this person marked in it stays until they close the tab, because
 * Free4Talk restarts the app of a guest now and then.
 */
function saveNotes(book: OpenBook) {
  const { marks, bookmarks, words } = get();
  // The owner sends the shared highlights again.
  const notes: Notes = { marks: marks.filter((mark) => mark.by === null), bookmarks, words };
  try {
    sessionStorage.setItem(notesName(book), JSON.stringify(notes));
  } catch {
    // The notes last until the app closes.
  }
}

export function readNotes(book: OpenBook): Notes | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(notesName(book)) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
