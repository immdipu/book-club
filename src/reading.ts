// Opening books, moving through pages, and remembering where you were.
import { freeBookCover, freeBookFile, freeBooks } from './book/freeBooks.ts';
import {
  askToKeepBooks,
  listBooks,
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

export async function loadLibrary() {
  try {
    if (await restoreSettings()) set({ look: readLook() });
    set({ library: await listBooks(), canKeepBooks: true });
  } catch {
    set({ canKeepBooks: false });
  }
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

async function openPdf(url: string, title: string): Promise<Pdf | null> {
  let password: string | undefined;
  for (;;) {
    try {
      return await Pdf.open(url, password);
    } catch (error) {
      if (!(error instanceof PdfError) || error.problem !== 'password') throw error;
      const answer = await askPassword(title, password !== undefined);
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
  const looksWrong = inside.length < 3 || /^(untitled|about:|https?:|file:|microsoft|slide 1|document\d*)|\.(docx?|indd|pdf|tex|qxd|dvi)$/i.test(inside);
  return looksWrong ? titleFromFile(fileName) : inside;
}

/** Opens a PDF the person picked, and keeps a copy on this device. */
export async function openFile(file: File): Promise<OpenBook | null> {
  const name = titleFromFile(file.name);
  set({ opening: name });
  const address = URL.createObjectURL(file);
  try {
    const pdf = await openPdf(address, name);
    if (!pdf) return null;
    const about = await pdf.titleAndAuthor();
    const book = await describe(pdf, pdf.fingerprint, bestTitle(about.title, file.name), about.author, null);
    void keep(book, file);
    return book;
  } catch (error) {
    const isDamaged = error instanceof PdfError;
    showNotice(isDamaged ? 'This file can’t be opened. It may be damaged or not a PDF.' : 'This PDF couldn’t be opened. Try again.');
    return null;
  } finally {
    set({ opening: null });
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
  }
}

export async function openFree(id: string): Promise<OpenBook | null> {
  const free = freeBooks.find((one) => one.id === id);
  if (!free) return null;
  set({ opening: free.title });
  try {
    const pdf = await Pdf.open(freeBookFile(id));
    return await describe(pdf, `free:${id}`, free.title, free.author, id);
  } catch {
    showNotice('The book couldn’t load. Check your connection and try again.');
    return null;
  } finally {
    set({ opening: null });
  }
}

/** Opens a book from this device again. Free books load from the app itself. */
export async function openSaved(key: string): Promise<OpenBook | null> {
  if (key.startsWith('free:')) return openFree(key.slice(5));
  const saved = get().library.find((one) => one.key === key);
  const title = saved?.title ?? 'Your book';
  set({ opening: title });
  let address = '';
  try {
    const file = await readFile(key);
    if (!file) {
      showNotice('Your browser has cleared this book. Please open the PDF again.');
      set({ library: get().library.filter((one) => one.key !== key) });
      await removeBook(key);
      return null;
    }
    address = URL.createObjectURL(file);
    const pdf = await openPdf(address, title);
    if (!pdf) return null;
    return await describe(pdf, key, title, saved?.author ?? '', null);
  } catch {
    showNotice('This book couldn’t be opened. Please open the PDF again.');
    return null;
  } finally {
    set({ opening: null });
    if (address) setTimeout(() => URL.revokeObjectURL(address), 60_000);
  }
}

async function describe(pdf: Pdf, key: string, title: string, author: string, free: string | null): Promise<OpenBook> {
  // The second page is more typical than a cover.
  const { width, height } = await pdf.size(Math.min(1, pdf.pageCount - 1));
  const chapters = await pdf.chapters();
  return { key, title, author, pageCount: pdf.pageCount, width, height, chapters, free, pages: { kind: 'here', pdf } };
}

async function keep(book: OpenBook, file: Blob) {
  if (book.pages.kind !== 'here') return;
  try {
    const cover = await book.pages.pdf.picture(0, 360, 0.75).then(toAddress);
    await saveFile(book.key, file);
    await rememberBook(book, { cover });
    void askToKeepBooks();
  } catch (error) {
    console.warn('Could not keep this book', error);
    set({ canKeepBooks: false });
    showNotice('This browser can’t keep the PDF. You will need to pick it again next time.');
  }
}

function toAddress(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Writes down the current place, highlights and words of the open book. */
async function rememberBook(book: OpenBook, change: Partial<SavedBook> = {}) {
  const state = get();
  if (book.pages.kind !== 'here') return;
  const saved = state.library.find((one) => one.key === book.key);
  const isOpen = state.book?.key === book.key;
  // A picked PDF is listed only once its file is stored.
  if (!saved && !book.free && !change.cover) return;
  const record: SavedBook = {
    key: book.key,
    title: book.title,
    author: book.author,
    pageCount: book.pageCount,
    page: isOpen ? state.page : (saved?.page ?? 0),
    openedAt: Date.now(),
    cover: saved?.cover || (book.free ? freeBookCover(book.free) : ''),
    bookmarks: isOpen ? state.bookmarks : (saved?.bookmarks ?? []),
    marks: isOpen ? state.marks.map(({ by: _by, ...mark }) => mark) : (saved?.marks ?? []),
    words: isOpen ? state.words : (saved?.words ?? []),
    ...change,
  };
  set({ library: [record, ...get().library.filter((one) => one.key !== book.key)] });
  await saveBook(record);
}

let saveTimer: ReturnType<typeof setTimeout>;

function saveSoon() {
  const { book } = get();
  if (!book) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(), 400);
}

export function saveNow() {
  clearTimeout(saveTimer);
  const { book } = get();
  if (book) rememberBook(book).catch(() => set({ canKeepBooks: false }));
}

/** Puts a book on the screen at the page where this person stopped last time. */
export function showBook(book: OpenBook, startPage?: number) {
  const state = get();
  if (state.book && state.book.pages !== book.pages) closePages(state.book);
  const saved = state.library.find((one) => one.key === book.key);
  const page = Math.min(startPage ?? saved?.page ?? 0, book.pageCount - 1);
  set({
    book,
    page,
    bookmarks: saved?.bookmarks ?? [],
    marks: (saved?.marks ?? []).map((mark) => ({ ...mark, by: null })),
    words: saved?.words ?? [],
    fingers: {},
    held: null,
    found: null,
    asked: null,
    sheet: null,
    barsShown: true,
    look: { ...state.look, zoom: 1 },
  });
  saveSoon();
}

export function closeBook() {
  saveNow();
  const { book } = get();
  if (book) closePages(book);
  set({ book: null, together: false, held: null, asked: null, sheet: null, fingers: {}, marks: [], bookmarks: [], words: [] });
}

function closePages(book: OpenBook) {
  if (book.pages.kind === 'here') book.pages.pdf.close();
  else book.pages.remote.close();
}

/** Takes a book off the shelf. It is really deleted a little later, so there is time to undo. */
export function forgetBook(book: SavedBook) {
  const without = () => get().library.filter((one) => one.key !== book.key);
  set({ library: without() });
  const timer = setTimeout(() => {
    const isBack = get().library.some((one) => one.key === book.key);
    if (!isBack) removeBook(book.key).catch(() => {});
  }, noticeTime);
  showNotice(`“${book.title}” was removed.`, undefined, () => {
    clearTimeout(timer);
    set({ library: [...without(), book].sort((one, two) => two.openedAt - one.openedAt) });
  });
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
  const text = await pageText(book, page);
  const paragraph = text.paragraphs.find((one) => index >= one.from && index <= one.to);
  const from = Math.max(paragraph?.from ?? 0, index - 8);
  const to = Math.min(paragraph?.to ?? index, index + 8);
  set({ words: [{ word, page, sentence: textBetween(text.words, from, to) }, ...get().words].slice(0, 500) });
  saveSoon();
}

export function pageText(book: OpenBook, page: number) {
  return book.pages.kind === 'here' ? book.pages.pdf.text(page) : book.pages.remote.text(page);
}
