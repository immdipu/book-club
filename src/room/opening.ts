import { closeBook, setPage, showBook } from '../book/currentBook.ts';
import { cancelOpening, closePages, newAttempt, openFree, openSaved } from '../book/openBook.ts';
import { readShelf } from '../book/shelf.ts';
import { get, type OpenBook, set } from '../state.ts';
import { askForMarks } from './highlights.ts';
import { mainChapters, maxTitleLength, type SharedBook } from './messages.ts';
import {
  canChangeBook,
  canJoin,
  isBlocked,
  isMyTurn,
  isSelfBlocked,
  otherReaders,
  othersNeedMyPages,
} from './permissions.ts';
import { createSentBook, isMyShare, isSending, startSending, stopSending } from './sharedPages.ts';
import { myId, newId, otherIds, sendPresence, setTable } from './table.ts';

/** Set while this person opens a book of their own. The room's book waits until that is done. */
let choosing: AbortSignal | null = null;

export const isChoosingBook = () => choosing !== null;

/** Opens a book this person picked. When the room already reads another one, asks what to do. */
export async function startReading(open: (signal: AbortSignal) => Promise<OpenBook | null>) {
  const signal = newAttempt();
  choosing = signal;
  // A notice about the previous file does not belong to this one.
  set({ notice: null });
  const book = await open(signal);
  if (book) await waitForTable(book.title, signal);
  let plan = book && !signal.aborted ? await planFor(book) : null;
  // Someone in charge may have come back while the question was open.
  if (plan === 'share' && !canChangeBook(get())) plan = isSelfBlocked(get()) ? 'alone' : 'ask';
  if (choosing === signal) choosing = null;

  if (!book || !plan) {
    if (book) closePages(book);
    followRoomBook();
    return;
  }
  if (plan === 'alone' || plan === 'ask') leaveTable();
  stopSending();
  showBook(book);
  set({ offer: plan === 'ask' ? book.key : null });
  if (plan === 'join') joinWith(book);
  if (plan === 'share') putOnTable(book);
  sendPresence();
}

/** Right after the start, a book can open before the others have said what they are reading. */
async function waitForTable(title: string, signal: AbortSignal) {
  const isWaiting = () => {
    const { table, others } = get();
    if (table || signal.aborted) return false;
    return otherIds().some((id) => !others[id] || others[id].turn > 0);
  };
  if (!isWaiting()) return;
  set({ opening: title });
  const end = performance.now() + 2000;
  while (isWaiting() && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!signal.aborted) set({ opening: null });
}

/** What opening this book does to the room. Null means that it should not open after all. */
async function planFor(book: OpenBook): Promise<'join' | 'share' | 'ask' | 'alone' | null> {
  const state = get();
  const { table } = state;
  if (!table?.book || otherReaders(state).length === 0) {
    return isSelfBlocked(state) ? 'alone' : 'share';
  }
  if (table.book.key === book.key) {
    const isSharedByOther = table.holder !== myId() && canJoin(state);
    return book.free || isSharedByOther ? 'join' : 'share';
  }
  const current = table.book.title;
  return new Promise((resolve) => {
    set({
      swapQuestion: {
        title: book.title,
        current,
        canShare: canChangeBook(state),
        canAsk: !canChangeBook(state) && !isSelfBlocked(state),
        canReadAlone: !othersNeedMyPages(state),
        answer: (choice) => {
          set({ swapQuestion: null });
          resolve(choice);
        },
      },
    });
  });
}

/** People who got a yes to their offer, and until when they may open their book. */
export const acceptedOffers = new Map<string, number>();

let openedAt = -Infinity;

export const hasJustOpenedBook = () => performance.now() - openedAt < 10_000;

/** Opens the book for the room, at the page that is on this screen. */
export function putOnTable(book: OpenBook) {
  const shared = toSharedBook(book);
  startSending(shared, book);
  set({ together: true, following: true, leftBook: null, offer: null });
  acceptedOffers.clear();
  openedAt = performance.now();
  setTable({ book: shared, holder: myId(), reader: myId(), page: get().page });
}

function toSharedBook(book: OpenBook): SharedBook {
  return {
    id: newId(),
    key: book.key,
    title: book.title.slice(0, maxTitleLength),
    pageCount: book.pageCount,
    width: book.width,
    height: book.height,
    free: book.free,
    chapters: book.free ? [] : mainChapters(book.chapters),
  };
}

/** Joins the others with a book that is already on the screen. */
export function joinWith(book: OpenBook) {
  const { table, me, library } = get();
  if (!table?.book) return;
  const saved = table.holder === me?.id ? undefined : library.find(({ key }) => key === book.key);
  set({ together: true, following: true, leftBook: null, offer: null, ownPlace: saved?.page ?? 0 });
  setPage(table.page);
  // The app was closed and is back with the PDF it shares. A message can never make it send another PDF.
  if (!isSending() && isMyShare(table.book)) startSending(table.book, book);
  sendPresence();
  askForMarks();
}

/** Opens the book the room is reading. */
export async function joinTable(): Promise<void> {
  const signal = newAttempt();
  await readShelf();
  const { table, library, me } = get();
  if (!table?.book || signal.aborted) return;
  if (!canJoin(get())) return closeEndedBook();
  const shared = table.book;
  const isHolder = table.holder === me?.id;
  const isSaved = library.some(({ key }) => key === shared.key);

  let book: OpenBook | null = null;
  if (shared.free) book = await openFree(shared.free, signal);
  else if (isSaved && (!isHolder || isMyShare(shared))) book = await openSaved(shared.key, signal);
  if (signal.aborted) return;

  if (get().table?.book?.id !== shared.id) {
    // The room went on to another book while this one was loading.
    if (book) closePages(book);
    return joinTable();
  }
  if (!book && (shared.free || isHolder)) {
    // The room waits for a PDF that this device no longer shares, or that the browser did not keep.
    if (!shared.free) setTable({ book: null });
    closeEndedBook();
    return;
  }
  book ??= createSentBook(shared);
  showBook(book, get().table?.page);
  joinWith(book);
}

/** Joins when the room opens a book, unless this person chose to do something else. */
export function followRoomBook() {
  const { table, book, leftBook } = get();
  if (choosing || book || !table?.book || table.book.id === leftBook) return;
  void joinTable();
}

/** Closes a book sent by someone else that the room no longer reads. */
function closeEndedBook() {
  const { book, together } = get();
  if (book?.pages.kind === 'sent' && !together) closeBook();
}

/** This person does not want to wait for a book to open. */
export function stopOpening() {
  cancelOpening();
  if (choosing) return;
  // It was the room's book. They can still join it from the start screen.
  set({ leftBook: get().table?.book?.id ?? null });
  closeEndedBook();
}

/** Stops reading together. The others go on if they can. */
export function leaveTable() {
  const state = get();
  const { table, me, others, hands } = state;
  const hadTurn = isMyTurn(state);
  set({ together: false, handUp: null, fingers: {}, leftBook: table?.book?.id ?? null });
  if (!state.together || !table?.book) return;

  const readers = otherReaders(state);
  const isOwnPdf = table.holder === me?.id && table.book.free === null;
  // Someone who has not sent anything yet may be reading.
  const isEmpty = readers.length === 0 && otherIds().every((id) => others[id]);
  if (isOwnPdf || isEmpty) {
    stopSending();
    setTable({ book: null, holder: myId() });
    return;
  }
  if (!hadTurn || readers.length === 0) return;
  const holder = readers.includes(table.holder) ? table.holder : undefined;
  const next =
    hands.find((id) => readers.includes(id)) ??
    holder ??
    readers.find((id) => !isBlocked(state, id));
  if (next) setTable({ reader: next });
}
