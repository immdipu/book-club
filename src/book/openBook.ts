import { freeBookFile, freeBooks } from './freeBooks.ts';
import { addCover, booksWithout, keep, refreshFromShelf } from './shelf.ts';
import { readFile, removeBook } from './storage.ts';
import { Pdf, PdfError } from '../pdf/pdf.ts';
import { get, type OpenBook, set, showNotice } from '../state.ts';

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
  const dropped = new Promise<null>((resolve) =>
    signal.addEventListener('abort', () => resolve(null)),
  );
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
  const startsWrong =
    /^(untitled|about:|https?:|file:|microsoft|slide 1|document\d*|layout \d|blank page)|powerpoint/i.test(
      inside,
    );
  const isFileName = /\.(docx?|pptx?|ind[db]|pdf|tex|qx[dp]|dvi)$/i.test(inside);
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
  if (!free) {
    showNotice('This book is newer than your app. Close Book Club and open it again.');
    return null;
  }
  // The free books are printed in this font. Measured with it, every word is found exactly where it stands.
  const font = "300 50px 'Literata Variable'";
  const open = async () =>
    describe(await Pdf.open(freeBookFile(id), undefined, font), `free:${id}`, free.title, id);
  return load(
    free.title,
    signal,
    open,
    () => 'The book couldn’t load. Check your connection and try again.',
  );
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
  const book = await load(
    title,
    signal,
    open,
    () => 'This book couldn’t be opened. Please open the PDF again.',
  );
  if (address) setTimeout(() => URL.revokeObjectURL(address), 60_000);
  if (book && !saved?.cover) void addCover(book);
  return book;
}

async function describe(
  pdf: Pdf,
  key: string,
  title: string,
  free: string | null,
): Promise<OpenBook> {
  // The second page is more typical than a cover. Where a damaged PDF has a hole, A4 is a good guess.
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
