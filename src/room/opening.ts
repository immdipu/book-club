import { closeBook, setPage, showBook } from '../book/currentBook.ts';
import { closePages, newAttempt, openFree, openSaved } from '../book/openBook.ts';
import { readShelf } from '../book/shelf.ts';
import { get, type OpenBook, set, showNotice } from '../state.ts';
import { mainChapters, maxTitleLength, type SharedBook } from './messages.ts';
import { hasControl, isOwner } from './permissions.ts';
import { createSentBook, startSending, stopSending } from './sharedPages.ts';
import { broadcast, newId, sendPresence, setTable } from './table.ts';

/** Opens a book for everyone. Only the owner can do this. */
export async function startReading(open: (signal: AbortSignal) => Promise<OpenBook | null>) {
  if (!isOwner(get())) return;
  const signal = newAttempt();
  // A notice about the previous file does not belong to this one.
  set({ notice: null });
  const book = await open(signal);
  if (!book) return;
  stopSending();
  showBook(book);
  putOnTable(book);
}

function putOnTable(book: OpenBook) {
  const shared: SharedBook = {
    id: newId(),
    key: book.key,
    title: book.title.slice(0, maxTitleLength),
    pageCount: book.pageCount,
    width: book.width,
    height: book.height,
    free: book.free,
    chapters: book.free ? [] : mainChapters(book.chapters),
  };
  startSending(shared, book);
  const { table, page } = get();
  set({ following: true });
  setTable({ book: shared, place: { page, number: (table?.place.number ?? 0) + 1 } });
  sendPresence();
}

/** Closes the book for everyone. */
export function leaveBook() {
  stopSending();
  closeBook();
  setTable({ book: null });
  sendPresence();
}

/** Opens the owner's book on the screen of somebody else. */
export async function joinTable(): Promise<void> {
  const signal = newAttempt();
  await readShelf();
  const { table, library } = get();
  const shared = table?.book;
  if (!shared || signal.aborted) return;

  let book: OpenBook | null = null;
  // The same downloaded book may have been set on other pages by another version of the app.
  const isSaved = library.some(
    ({ key, pageCount }) => key === shared.key && pageCount === shared.pageCount,
  );
  if (shared.free) book = await openFree(shared.free, signal);
  else if (isSaved) book = await openSaved(shared.key, signal);
  if (signal.aborted) {
    if (book) closePages(book);
    return;
  }
  // A free book that couldn't load can be tried again from the start screen.
  if (!book && shared.free) return;
  book ??= createSentBook(shared);

  const page = get().table!.place.page;
  showBook(book, page);
  const savedPage = get().library.find(({ key }) => key === book.key)?.page;
  set({ following: true, ownPlace: savedPage ?? 0 });
  setPage(page);
  sendPresence();
  if (hasControl(get())) showNotice('You have control. Everyone sees what you do.');
  // The others answer with the highlights and the quiz.
  broadcast({ type: 'hello' });
}
