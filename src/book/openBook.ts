import type { FoundBook } from '../find/bookList.ts';
import { getBook } from '../find/getBook.ts';
import { bookFont, Pdf, PdfError } from '../pdf/pdf.ts';
import { get, type OpenBook, set, showNotice } from '../state.ts';
import { freeBookFile, freeBooks } from './freeBooks.ts';
import { addCover, keepBook, libraryWithout, refreshFromShelf } from './shelf.ts';
import { readFile, removeBook } from './storage.ts';

let attempt = new AbortController();

/** Only one book opens at a time, so this cancels the one before. */
export function newAttempt(): AbortSignal {
  cancelOpening();
  attempt = new AbortController();
  return attempt.signal;
}

export function cancelOpening() {
  attempt.abort();
  get().passwordQuestion?.answer(null);
  set({ opening: null });
}

/** Shows "Opening…" while a book loads. Returns null when it fails or is cancelled. */
async function load(
  title: string,
  signal: AbortSignal,
  open: () => Promise<OpenBook | null>,
  errorMessage: (error: unknown) => string,
): Promise<OpenBook | null> {
  if (signal.aborted) return null;
  set({ opening: title, download: null });
  const opened = open();
  const cancelled = new Promise<null>((resolve) =>
    signal.addEventListener('abort', () => resolve(null)),
  );
  try {
    const book = await Promise.race([opened, cancelled]);
    if (book) await refreshFromShelf(book.key);
    if (!signal.aborted) return book;
  } catch (error) {
    if (!signal.aborted) showNotice(errorMessage(error));
  } finally {
    if (!signal.aborted) set({ opening: null });
  }
  // It was cancelled, but the book may still finish loading. Close it then.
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
  while (true) {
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
    .replace(/[\s_]+/g, ' ')
    .trim() || 'Untitled';

/** Many PDFs carry a useless title such as "Microsoft Word - draft2.doc". */
function bestTitle(pdfTitle: string, fileName: string): string {
  const isPlaceholder =
    /^(untitled|about:|https?:|file:|microsoft|slide 1|document\d*|layout \d|blank page)|powerpoint/i.test(
      pdfTitle,
    );
  const isFileName = /\.(docx?|pptx?|ind[db]|pdf|tex|qx[dp]|dvi)$/i.test(pdfTitle);
  if (pdfTitle.length < 3 || isPlaceholder || isFileName) return titleFromFile(fileName);
  return pdfTitle;
}

function fileErrorMessage(error: unknown): string {
  if (!(error instanceof PdfError)) return 'This PDF couldn’t be opened. Try again.';
  if (error.problem === 'too long') return 'This PDF has too many pages for this app.';
  return 'This file can’t be opened. It may be damaged or not a PDF.';
}

/** Opens a PDF that the person picked, and keeps a copy on this device. */
export async function openFile(file: File, signal: AbortSignal): Promise<OpenBook | null> {
  const name = titleFromFile(file.name);
  const url = URL.createObjectURL(file);
  const open = async () => {
    const pdf = await openPdf(url, name, signal);
    if (!pdf) return null;
    // An edited copy of a PDF can have the same fingerprint, but hardly ever the same size.
    const key = `${pdf.fingerprint.slice(0, 64)}-${file.size}`;
    return toOpenBook(pdf, key, bestTitle(await pdf.title(), file.name), null);
  };
  const book = await load(name, signal, open, fileErrorMessage);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (book) void keepBook(book, file);
  return book;
}

export async function openFree(id: string, signal: AbortSignal): Promise<OpenBook | null> {
  const freeBook = freeBooks.find((book) => book.id === id);
  if (!freeBook) {
    // Someone in the room has a newer version of the app.
    showNotice('This book is newer than your app. Close Book Club and open it again.');
    return null;
  }
  const open = async () => {
    const pdf = await Pdf.open(freeBookFile(id), undefined, bookFont);
    return toOpenBook(pdf, `free:${id}`, freeBook.title, id);
  };
  return load(
    freeBook.title,
    signal,
    open,
    () => 'The book couldn’t load. Check your connection and try again.',
  );
}

/** Downloads a book that was found with the search, or opens the copy from the last time. */
export async function openFound(found: FoundBook, signal: AbortSignal): Promise<OpenBook | null> {
  const key = `found:${found.id}`;
  const isSaved = get().library.some((book) => book.key === key);
  if (isSaved && (await readFile(key).catch(() => null))) return openSaved(key, signal);

  let file: Blob | null = null;
  let url = '';
  const showProgress = (done: number, total: number) => {
    if (signal.aborted) return;
    // A very small book is there before anyone could read the numbers.
    const isShown = total > 200_000 && done < total;
    set({ download: isShown ? { done, total } : null });
  };
  const open = async () => {
    file = await getBook(found, signal, showProgress);
    url = URL.createObjectURL(file);
    return toOpenBook(await Pdf.open(url), key, found.title, null);
  };
  const book = await load(
    found.title,
    signal,
    open,
    () => 'This book couldn’t be downloaded. Check your connection, or try another one.',
  );
  if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (book && file) void keepBook(book, file);
  return book;
}

export async function openSaved(key: string, signal: AbortSignal): Promise<OpenBook | null> {
  if (key.startsWith('free:')) return openFree(key.slice(5), signal);
  const saved = get().library.find((book) => book.key === key);
  const title = saved?.title ?? 'Your book';
  let url = '';
  const open = async () => {
    const file = await readFile(key);
    if (!file) {
      const nextStep = key.startsWith('found:') ? 'search for it' : 'open the PDF';
      showNotice(`Your browser has cleared this book. Please ${nextStep} again.`);
      set({ library: libraryWithout(key) });
      await removeBook(key);
      return null;
    }
    url = URL.createObjectURL(file);
    const pdf = await openPdf(url, title, signal);
    return pdf && toOpenBook(pdf, key, title, null);
  };
  const book = await load(
    title,
    signal,
    open,
    () => 'This book couldn’t be opened. Please open the PDF again.',
  );
  if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (book && !saved?.cover) void addCover(book);
  return book;
}

async function toOpenBook(
  pdf: Pdf,
  key: string,
  title: string,
  free: string | null,
): Promise<OpenBook> {
  // The second page is more typical than the cover. If it is damaged, assume A4.
  const { width, height } = await pdf
    .size(Math.min(1, pdf.pageCount - 1))
    .catch(() => ({ width: 595, height: 842 }));
  const chapters = await pdf.chapters();
  return {
    key,
    title,
    pageCount: pdf.pageCount,
    width,
    height,
    chapters,
    free,
    pages: { kind: 'here', pdf },
  };
}

export function closePages(book: OpenBook) {
  if (book.pages.kind === 'here') book.pages.pdf.close();
  else book.pages.remote.close();
}
