// Opening books, moving through pages, and remembering where you were.
import { toBase64 } from './book/base64.ts';
import { freeBookCover, freeBookFile, freeBooks } from './book/freeBooks.ts';
import {
  askToKeepBooks,
  listBooks,
  newestFirst,
  readBook,
  readFile,
  removeBook,
  restoreSettings,
  saveBook,
  saveFile,
  type SavedBook,
} from './book/library.ts';
import { Pdf, PdfError } from './book/pdf.ts';
import { textBetween } from './book/pageText.ts';
import type { Mark } from './room/messages.ts';
import { get, noticeTime, readLook, set, showNotice, type OpenBook } from './state.ts';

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

const booksWithout = (key: string) => get().library.filter((one) => one.key !== key);

/** The app may be open in another tab too, and that one may have saved this book since. */
async function refreshFromShelf(key: string) {
  await readShelf();
  const saved = await readBook(key).catch(() => null);
  const known = get().library.find((one) => one.key === key);
  if (!saved || saved.isRemoved || saved.openedAt <= (known?.openedAt ?? 0)) return;
  set({ library: newestFirst([...booksWithout(key), saved]) });
}

/** Takes a book off the shelf. It is really deleted a little later, so there is time to undo. */
export function forgetBook(book: SavedBook) {
  set({ library: booksWithout(book.key) });
  // Written down at once, so it stays away even if the app closes before then.
  saveBook({ ...book, isRemoved: true }).catch(() => {});
  const timer = setTimeout(() => {
    const isBack = get().library.some((one) => one.key === book.key);
    if (!isBack) removeBook(book.key).catch(() => {});
  }, noticeTime);
  showNotice(`“${book.title}” was removed.`, undefined, () => {
    clearTimeout(timer);
    set({ library: newestFirst([...booksWithout(book.key), book]) });
    saveBook(book).catch(() => {});
  });
}

// ---- Opening ----

let attempt = new AbortController();

/** Only one book opens at a time. Picking another one drops the one before. */
export function newAttempt(): AbortSignal {
  cancelOpening();
  attempt = new AbortController();
  return attempt.signal;
}

export function cancelOpening() {
  attempt.abort();
  const { passwordQuestion, swapQuestion } = get();
  passwordQuestion?.answer(null);
  swapQuestion?.answer(null);
  set({ opening: null });
}

/** Says "Opening…" while a book loads. Gives null when it fails, or when the person did not want to wait. */
async function load(
  title: string,
  signal: AbortSignal,
  open: () => Promise<OpenBook | null>,
  problemWith: (error: unknown) => string,
): Promise<OpenBook | null> {
  if (signal.aborted) return null;
  set({ opening: title });
  const opened = open();
  const dropped = new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null)));
  try {
    const book = await Promise.race([opened, dropped]);
    if (book) await refreshFromShelf(book.key);
    if (!signal.aborted) return book;
  } catch (error) {
    if (!signal.aborted) showNotice(problemWith(error));
  } finally {
    if (!signal.aborted) set({ opening: null });
  }
  // A book that comes too late is not needed any more.
  if (signal.aborted) opened.then((late) => late && closePages(late)).catch(() => {});
  return null;
}

function askPassword(title: string, wrong: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    set({
      passwordQuestion: {
        title,
        wrong,
        answer: (password) => {
          set({ passwordQuestion: null });
          resolve(password);
        },
      },
    });
  });
}

async function openPdf(url: string, title: string, signal: AbortSignal): Promise<Pdf | null> {
  let password: string | undefined;
  for (;;) {
    try {
      return await Pdf.open(url, password);
    } catch (error) {
      if (!(error instanceof PdfError) || error.problem !== 'password') throw error;
      const answer = signal.aborted ? null : await askPassword(title, password !== undefined);
      if (answer === null) return null;
      password = answer;
    }
  }
}

const titleFromFile = (name: string) =>
  name
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled';

/** Many PDFs carry a useless title such as "Microsoft Word - draft2.doc". */
function bestTitle(inside: string, fileName: string): string {
  const startsWrong = /^(untitled|about:|https?:|file:|microsoft|slide 1|document\d*)/i.test(inside);
  const isFileName = /\.(docx?|indd|pdf|tex|qxd|dvi)$/i.test(inside);
  return inside.length < 3 || startsWrong || isFileName ? titleFromFile(fileName) : inside;
}

function problemWithFile(error: unknown): string {
  if (!(error instanceof PdfError)) return 'This PDF couldn’t be opened. Try again.';
  if (error.problem === 'too long') return 'This PDF has too many pages for this app.';
  return 'This file can’t be opened. It may be damaged or not a PDF.';
}

/** Opens a PDF the person picked, and keeps a copy on this device. */
export async function openFile(file: File, signal: AbortSignal): Promise<OpenBook | null> {
  const name = titleFromFile(file.name);
  const address = URL.createObjectURL(file);
  const open = async () => {
    const pdf = await openPdf(address, name, signal);
    if (!pdf) return null;
    // A corrected copy of a PDF can carry the same fingerprint, but hardly ever the same size.
    const key = `${pdf.fingerprint.slice(0, 64)}-${file.size}`;
    return describe(pdf, key, bestTitle(await pdf.title(), file.name), null);
  };
  const book = await load(name, signal, open, problemWithFile);
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
  if (book) void keep(book, file);
  return book;
}

export async function openFree(id: string, signal: AbortSignal): Promise<OpenBook | null> {
  const free = freeBooks.find((one) => one.id === id);
  if (!free) return null;
  const open = async () => {
    // The free books are printed in this font. Measured with it, every word is found exactly where it stands.
    const font = "'Literata Variable'";
    const loadingFont = document.fonts.load(`50px ${font}`).catch(() => {});
    const pdf = await Pdf.open(freeBookFile(id), undefined, font);
    await loadingFont;
    return describe(pdf, `free:${id}`, free.title, id);
  };
  return load(free.title, signal, open, () => 'The book couldn’t load. Check your connection and try again.');
}

/** Opens a book from this device again. Free books load from the app itself. */
export async function openSaved(key: string, signal: AbortSignal): Promise<OpenBook | null> {
  if (key.startsWith('free:')) return openFree(key.slice(5), signal);
  const saved = get().library.find((one) => one.key === key);
  const title = saved?.title ?? 'Your book';
  let address = '';
  const open = async () => {
    const file = await readFile(key);
    if (!file) {
      showNotice('Your browser has cleared this book. Please open the PDF again.');
      set({ library: booksWithout(key) });
      await removeBook(key);
      return null;
    }
    address = URL.createObjectURL(file);
    const pdf = await openPdf(address, title, signal);
    return pdf && describe(pdf, key, title, null);
  };
  const book = await load(title, signal, open, () => 'This book couldn’t be opened. Please open the PDF again.');
  if (address) setTimeout(() => URL.revokeObjectURL(address), 60_000);
  if (book && !saved?.cover) void addCover(book);
  return book;
}

async function describe(pdf: Pdf, key: string, title: string, free: string | null): Promise<OpenBook> {
  // The second page is more typical than a cover. Where a damaged PDF has a hole, A4 is a good guess.
  const { width, height } = await pdf.size(Math.min(1, pdf.pageCount - 1)).catch(() => ({ width: 595, height: 842 }));
  const chapters = await pdf.chapters();
  return { key, title, pageCount: pdf.pageCount, width, height, chapters, free, pages: { kind: 'here', pdf } };
}

// ---- Keeping ----

async function keep(book: OpenBook, file: Blob) {
  try {
    await saveFile(book.key, file);
    await rememberBook(book, { isNew: true });
    void askToKeepBooks();
  } catch (error) {
    console.warn('Could not keep this book', error);
    set({ canKeepBooks: false });
    showNotice('This browser can’t keep the PDF. You will need to pick it again next time.');
    return;
  }
  await addCover(book);
}

/** The first page as a small picture. The shelf shows the title until it is there. */
async function addCover(book: OpenBook) {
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
    words: saved?.words ?? [],
  };
  if (state.book?.key === book.key) {
    record.page = state.isGuest ? Math.max(record.page, state.page) : state.page;
    record.bookmarks = state.bookmarks;
    record.marks = state.marks.map(({ by: _by, ...mark }) => mark);
    record.words = state.words;
  }
  set({ library: [record, ...booksWithout(book.key)] });
  await saveBook(record);
}

let saveTimer: ReturnType<typeof setTimeout>;
let savedAt = 0;

/** Saves almost at once, but not again and again while someone flips through the pages. */
function saveSoon() {
  clearTimeout(saveTimer);
  const sinceLast = performance.now() - savedAt;
  saveTimer = setTimeout(saveNow, Math.max(50, 400 - sinceLast));
}

export function saveNow() {
  clearTimeout(saveTimer);
  savedAt = performance.now();
  const { book } = get();
  if (book) rememberBook(book).catch(() => set({ canKeepBooks: false }));
}

// ---- Reading ----

/** Puts a book on the screen, at the page where this person stopped last time unless told otherwise. */
export function showBook(book: OpenBook, startPage?: number) {
  const before = get().book;
  if (before) {
    saveNow();
    closePages(before);
  }
  const { library, look } = get();
  const saved = library.find((one) => one.key === book.key);
  const page = Math.min(startPage ?? saved?.page ?? 0, book.pageCount - 1);
  set({
    book,
    page,
    isGuest: false,
    bookmarks: saved?.bookmarks ?? [],
    marks: (saved?.marks ?? []).map((mark) => ({ ...mark, by: null })),
    words: saved?.words ?? [],
    fingers: {},
    held: null,
    found: null,
    asked: null,
    sheet: null,
    barsShown: true,
    look: { ...look, zoom: 1 },
  });
  saveSoon();
}

export function closeBook() {
  saveNow();
  const { book } = get();
  if (book) closePages(book);
  // "It's your turn to read" means nothing at the shelf.
  set({ book: null, together: false, notice: null, held: null, asked: null, sheet: null, fingers: {}, marks: [], bookmarks: [], words: [] });
}

export function closePages(book: OpenBook) {
  if (book.pages.kind === 'here') book.pages.pdf.close();
  else book.pages.remote.close();
}

export function setPage(page: number) {
  const { book } = get();
  if (!book) return;
  const next = Math.max(0, Math.min(page, book.pageCount - 1));
  if (next === get().page) return;
  set({ page: next, held: null, found: null, asked: null });
  saveSoon();
}

export function toggleBookmark(page: number) {
  const { bookmarks } = get();
  const next = bookmarks.includes(page) ? bookmarks.filter((one) => one !== page) : [...bookmarks, page].sort((a, b) => a - b);
  set({ bookmarks: next });
  saveSoon();
}

export function setMarks(marks: Mark[]) {
  set({ marks });
  saveSoon();
}

export async function rememberWord(word: string, page: number, index: number) {
  const { book, words } = get();
  if (!book || words.some((one) => one.word === word)) return;
  const text = await pageText(book, page).catch(() => null);
  if (!text || get().book !== book) return;
  const paragraph = text.paragraphs.find((one) => index >= one.from && index <= one.to);
  const from = Math.max(paragraph?.from ?? 0, index - 8);
  const to = Math.min(paragraph?.to ?? index, index + 8);
  set({ words: [{ word, page, sentence: textBetween(text.words, from, to) }, ...get().words].slice(0, 500) });
  saveSoon();
}

export function pageText(book: OpenBook, page: number) {
  return book.pages.kind === 'here' ? book.pages.pdf.text(page) : book.pages.remote.text(page);
}
