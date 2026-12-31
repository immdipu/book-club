import { closeBook, setPage, showBook } from '../book/currentBook.ts';
import { cancelOpening, closePages, newAttempt, openFree, openSaved } from '../book/openBook.ts';
import { readShelf } from '../book/shelf.ts';
import { askForMarks } from './highlights.ts';
import { maxTitleLength, mainChapters, type SharedBook } from './messages.ts';
import {
  isSelfBlocked,
  canJoin,
  companions,
  isBlocked,
  isMyTurn,
  canChangeBook,
  othersNeedMyPages,
} from './permissions.ts';
import { isMyShare, sender, sentBook, startSending, stopSending } from './sharedPages.ts';
import { myId, newId, otherIds, setTable, sendPresence } from './table.ts';
import { get, type OpenBook, set } from '../state.ts';

/** Set while this person opens a book of their own. Until that is done, the room's book waits. */
export let choosing: AbortSignal | null = null;

// ---- Opening a book ----

function shareable(book: OpenBook): SharedBook {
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

/** Opens a book this person picked. When the room already reads another one, asks what to do. */
export async function startReading(open: (signal: AbortSignal) => Promise<OpenBook | null>) {
  const signal = newAttempt();
  choosing = signal;
  // What went wrong with the file before says nothing about this one.
  set({ notice: null });
  const book = await open(signal);
  if (book) await hearFromRoom(book.title, signal);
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
  // They can read it by themselves until someone answers.
  set({ offer: plan === 'ask' ? book.key : null });
  if (plan === 'join') joinWith(book);
  if (plan === 'share') putOnTable(book);
  sendPresence();
}

/** Whoever has just arrived can be faster than the news of what the others are reading. */
async function hearFromRoom(title: string, signal: AbortSignal) {
  const isWaiting = () => {
    const { table, others } = get();
    return !table && !signal.aborted && otherIds().some((id) => !others[id] || others[id].turn > 0);
  };
  if (!isWaiting()) return;
  set({ opening: title });
  const end = performance.now() + 2000;
  while (isWaiting() && performance.now() < end)
    await new Promise((resolve) => setTimeout(resolve, 50));
  if (!signal.aborted) set({ opening: null });
}

/** What opening this book does to the room. Null means that it should not open after all. */
async function planFor(book: OpenBook): Promise<'join' | 'share' | 'ask' | 'alone' | null> {
  const state = get();
  const current = state.table?.book;
  if (!current || companions(state).length === 0) return isSelfBlocked(state) ? 'alone' : 'share';
  if (current.key === book.key) {
    const someoneElseSharesIt = state.table!.holder !== myId() && canJoin(state);
    return book.free || someoneElseSharesIt ? 'join' : 'share';
  }
  return new Promise((resolve) => {
    set({
      swapQuestion: {
        title: book.title,
        current: current.title,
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

/** When I put my last book on the table. */
export let openedAt = -Infinity;

/** Puts the book on my screen on the table, so the room reads it from the page I am on. */
export function putOnTable(book: OpenBook) {
  const shared = shareable(book);
  startSending(shared, book);
  set({ together: true, following: true, leftBook: null, offer: null });
  invited.clear();
  openedAt = performance.now();
  setTable({ book: shared, holder: myId(), reader: myId(), page: get().page });
}

/** Whom I told to open their book for everyone, and until when that counts. */
export const invited = new Map<string, number>();

// ---- Joining the room's book ----

/** Sits down at the table with a book that is already on my screen. */
export function joinWith(book: OpenBook) {
  const { table, me, library } = get();
  if (!table?.book) return;
  const saved = table.holder === me?.id ? undefined : library.find((one) => one.key === book.key);
  set({ together: true, following: true, leftBook: null, offer: null, ownPlace: saved?.page ?? 0 });
  setPage(table.page);
  // I closed the app and came back to the PDF that I share. No message can make my app send any other.
  if (!sender && isMyShare(table.book)) startSending(table.book, book);
  sendPresence();
  askForMarks();
}

/** Goes to the book the room is reading. */
export async function joinTable(): Promise<void> {
  const signal = newAttempt();
  await readShelf();
  const { table, library, me } = get();
  if (!table?.book || signal.aborted) return;
  if (!canJoin(get())) return closeEndedBook();
  const shared = table.book;

  let book: OpenBook | null = null;
  const isSaved =
    library.some((one) => one.key === shared.key) && (table.holder !== me?.id || isMyShare(shared));
  if (shared.free) book = await openFree(shared.free, signal);
  else if (isSaved) book = await openSaved(shared.key, signal);
  if (signal.aborted) return;

  if (get().table?.book?.id !== shared.id) {
    // The room went on to another book while this one was loading.
    if (book) closePages(book);
    return joinTable();
  }
  if (!book && (shared.free || table.holder === me?.id)) {
    // The room waits for a PDF that I don't share any more, or that this browser did not keep.
    if (!shared.free) setTable({ book: null });
    closeEndedBook();
    return;
  }
  book ??= sentBook(shared);
  showBook(book, get().table?.page);
  joinWith(book);
}

/** Goes along when the room opens a book, unless this person chose to do something else. */
export function followRoomBook() {
  const { table, book, leftBook } = get();
  if (choosing || book || !table?.book || table.book.id === leftBook) return;
  void joinTable();
}

/** Pages that others sent me end when the room goes on to its next book. */
function closeEndedBook() {
  const { book, together } = get();
  if (book?.pages.kind === 'sent' && !together) closeBook();
}

/** This person does not want to wait for a book to open. */
export function stopOpening() {
  cancelOpening();
  if (choosing) return;
  // It was the room's book. They can still join it later, from the shelf.
  set({ leftBook: get().table?.book?.id ?? null });
  closeEndedBook();
}

/** I get up from the table. The others keep reading if they can. */
export function leaveTable() {
  const state = get();
  const { table, me, others, hands } = state;
  const hadTurn = isMyTurn(state);
  set({ together: false, handUp: null, fingers: {}, leftBook: table?.book?.id ?? null });
  if (!state.together || !table?.book) return;

  const readers = companions(state);
  const isMyPdf = table.holder === me?.id && table.book.free === null;
  // Someone I have not heard from yet may be reading.
  const isEmpty = readers.length === 0 && otherIds().every((id) => others[id]);
  if (isMyPdf || isEmpty) {
    stopSending();
    setTable({ book: null, holder: myId() });
  } else if (hadTurn && readers.length > 0) {
    const opener = readers.includes(table.holder)
      ? table.holder
      : readers.find((id) => !isBlocked(state, id));
    const next = hands.find((id) => readers.includes(id)) ?? opener;
    if (next) setTable({ reader: next });
  }
}
