import { textBetween } from '../pdf/pageText.ts';
import type { Mark } from '../room/messages.ts';
import { changeLook, get, type OpenBook, set } from '../state.ts';
import { closePages } from './openBook.ts';
import { readNotes, saveNow, saveSoon } from './shelf.ts';

/** Shows a book at `startPage`, or else at the page where this person stopped last time. */
export function showBook(book: OpenBook, startPage?: number) {
  const before = get().book;
  if (before) {
    saveNow();
    closePages(before);
  }
  const { library, look, visit } = get();
  const saved = library.find((savedBook) => savedBook.key === book.key) ?? readNotes(book);
  // Marks from an earlier visit lose their author. `by: null` means private to this person.
  const isSameVisit = saved?.visit === visit;
  const page = Math.min(startPage ?? saved?.page ?? 0, book.pageCount - 1);
  set({
    book,
    page,
    ownPlace: 0,
    bookmarks: saved?.bookmarks ?? [],
    marks: (saved?.marks ?? []).map((mark) => ({
      ...mark,
      by: isSameVisit ? (mark.by ?? null) : null,
    })),
    words: saved?.words ?? [],
    fingers: {},
    held: null,
    found: null,
    openWord: null,
    sheet: null,
    areBarsShown: true,
    look: { ...look, zoom: saved?.zoom ?? 1 },
  });
  saveSoon();
}

export function closeBook() {
  saveNow();
  const { book } = get();
  if (book) closePages(book);
  // The notice goes too: "You have control now" makes no sense without a book.
  set({
    book: null,
    notice: null,
    held: null,
    openWord: null,
    sheet: null,
    fingers: {},
    marks: [],
    bookmarks: [],
    words: [],
  });
}

/** `isLed` is true when someone else turns the page. An open word card then stays open. */
export function setPage(page: number, isLed = false) {
  const { book, openWord } = get();
  if (!book) return;
  const next = Math.max(0, Math.min(page, book.pageCount - 1));
  if (next === get().page) return;
  set({ page: next, held: null, found: null, openWord: isLed ? openWord : null });
  saveSoon();
}

export function setZoom(zoom: number) {
  changeLook({ zoom });
  saveSoon();
}

export function toggleBookmark(page: number) {
  const { bookmarks } = get();
  const next = bookmarks.includes(page)
    ? bookmarks.filter((bookmark) => bookmark !== page)
    : [...bookmarks, page].sort((a, b) => a - b);
  set({ bookmarks: next });
  saveSoon();
}

export function setMarks(marks: Mark[]) {
  set({ marks });
  saveSoon();
}

export async function rememberWord(word: string, page: number, index: number) {
  const { book, words } = get();
  if (!book || words.some((saved) => saved.word === word)) return;
  const text = await pageText(book, page).catch(() => null);
  if (!text || get().book !== book) return;
  const paragraph = text.paragraphs.find(({ from, to }) => index >= from && index <= to);
  const from = Math.max(paragraph?.from ?? 0, index - 8);
  const to = Math.min(paragraph?.to ?? index, index + 8);
  set({
    words: [
      { word, page, sentence: textBetween(text.words, from, to), at: index },
      ...get().words,
    ].slice(0, 500),
  });
  saveSoon();
}

export function pageText(book: OpenBook, page: number) {
  return book.pages.kind === 'here' ? book.pages.pdf.text(page) : book.pages.remote.text(page);
}
