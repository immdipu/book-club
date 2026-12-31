import { closeBook } from '../book/currentBook.ts';
import { cancelOpening } from '../book/openBook.ts';
import { get, set, showNotice, type State, undoTime } from '../state.ts';
import { newerTable, type SharedBook, type Table } from './messages.ts';
import {
  acceptedOffers,
  followRoomBook,
  hasJustOpenedBook,
  isChoosingBook,
  joinTable,
  joinWith,
} from './opening.ts';
import {
  canChangeBook,
  canTakeTurn,
  deciderOf,
  hostOf,
  isBlocked,
  isHost,
  isMyTurn,
  isOffering,
  isSelfBlocked,
  otherReaders,
  ownerOf,
  readerOf,
} from './permissions.ts';
import { stopSending } from './sharedPages.ts';
import {
  broadcast,
  getBlocked,
  getLastTurn,
  maxRealTurn,
  myId,
  sendPresence,
  sendTableOnce,
  setTable,
  startTurn,
} from './table.ts';
import { keepUp, moveRoom } from './turns.ts';

export function receiveTable(from: string, arrived: Table) {
  const { table } = get();
  const host = hostOf(get());
  const isUserHost = isHost(get());
  // Turns are never this far apart in a real room. Someone made up a number, so the host's table counts.
  const isAbsurd = table !== null && Math.abs(arrived.turn - table.turn) > 1e6;
  if (isAbsurd && host !== null && from !== host) {
    if (isUserHost) sendTableOnce(from);
    return;
  }
  // A changed app can send everyone a different table with the same turn. Then the host's counts.
  const isHostsVersion =
    from === host && arrived.turn === table?.turn && arrived.book?.id === table.book?.id;
  if (table && !isAbsurd && !isHostsVersion) {
    if (newerTable(table, arrived, ownerOf(get())) === table) return;
  }
  if (table && !isAllowed(from, arrived, table)) return;

  // Only the host decides who is blocked, and only the host's word about it counts.
  let { blocked } = arrived;
  if (isUserHost) blocked = getBlocked(table);
  else if (table && from !== host) blocked = table.blocked;
  // A book never changes while it is on the table.
  const isSameBook = table !== null && table.book !== null && table.book.id === arrived.book?.id;
  let book = isSameBook ? table.book : arrived.book;
  // Someone who is blocked cannot bring a book to a person who has just come back.
  if (isBlocked({ ...get(), table: { ...arrived, blocked } }, arrived.holder)) book = null;
  takeTable(from, { ...arrived, book, blocked });

  // The host corrects a wrong list of blocked people or a spoiled turn for everyone.
  const isCorrect =
    JSON.stringify(blocked) === JSON.stringify(arrived.blocked) && arrived.turn < maxRealTurn;
  if (!isUserHost || isCorrect) return;
  setTable({});
  sendPresence();
}

/**
 * Anyone can run a changed app, so the rules are checked here too. A table that was only passed on by `from`
 * comes again from the person who made the change, once they see that it is not known here.
 */
function isAllowed(from: string, arrived: Table, table: Table): boolean {
  const isSameBook = arrived.book?.id === table.book?.id && arrived.holder === table.holder;
  return isSameBook ? isTurnAllowed(from, arrived) : isBookAllowed(from, arrived, table);
}

/**
 * Did they make their change before they knew the newest turn? Passing the turn adds 1 to the number and
 * a book adds 2. With a higher number they already knew it.
 */
function isSameMoment(arrived: Table, step: 1 | 2): boolean {
  const { stateBefore, startedAt } = getLastTurn();
  const turnBefore = stateBefore.table?.turn ?? 0;
  return performance.now() - startedAt < 5000 && arrived.turn <= turnBefore + step;
}

function isTurnAllowed(from: string, arrived: Table): boolean {
  const { stateBefore, startedAt, by } = getLastTurn();
  const canPass = (state: State) => from === readerOf(state) || canTakeTurn(state, from);
  if (canPass(get())) return true;
  if (isSameMoment(arrived, 1) && canPass(stateBefore)) return true;
  if (arrived.reader !== from) return false;
  // They have just passed the turn to someone and pressed "Undo".
  const isInUndoTime = performance.now() - startedAt < undoTime + 5000;
  if (by === from && isInUndoTime && readerOf(stateBefore) === from) return true;
  overrule(from, arrived.turn, true);
  return false;
}

function isBookAllowed(from: string, arrived: Table, table: Table): boolean {
  // Nobody can open a book in somebody else's name.
  const isTheirOwn = arrived.holder === from;
  const isInvited = isTheirOwn && performance.now() < (acceptedOffers.get(from) ?? -Infinity);
  // This person has just opened a book and nobody came along, so the room must be reading something else.
  const isLeftAlone =
    get().me?.role !== 'OWNER' && otherReaders(get()).length === 0 && hasJustOpenedBook();
  const state = isTheirOwn && isSameMoment(arrived, 2) ? getLastTurn().stateBefore : get();
  if (!isInvited && !isLeftAlone && !canChangeBook(state, from)) {
    if (isTheirOwn) overrule(from, arrived.turn, false);
    return false;
  }
  // The others accept this book only from the person who agreed to it.
  if (isInvited) broadcast({ type: 'table', table: { ...arrived, blocked: table.blocked } });
  // The room goes on to another book, so a yes to anybody else no longer counts.
  if (!acceptedOffers.delete(from)) acceptedOffers.clear();
  return true;
}

/** When each person was last brought back to the room's table. */
const overruledAt = new Map<string, number>();

/**
 * Someone's app shows a book or a turn that nobody else accepts. A newer turn from the host brings them
 * back to the others.
 */
function overrule(from: string, turn: number, mayBeOnItsWay: boolean) {
  const { table } = get();
  if (!table || (ownerOf(get()) ?? deciderOf(get())) !== myId()) return;
  // Once is enough for an unchanged app. A changed one could cause new turns without end.
  const isTooSoon = () => performance.now() - (overruledAt.get(from) ?? -Infinity) < 30_000;
  const bringBack = () => {
    const current = get().table;
    if (current?.turn !== table.turn || isTooSoon()) return;
    overruledAt.set(from, performance.now());
    set({ table: { ...current, turn } });
    setTable({});
  };
  // Someone else may have allowed it, and the news of that is still on its way.
  if (!mayBeOnItsWay && deciderOf(get()) === myId()) bringBack();
  else if (!isTooSoon()) setTimeout(bringBack, 2000);
}

function takeTable(from: string, arrived: Table) {
  const before = get();
  if (arrived.turn !== before.table?.turn) startTurn(from);
  if (arrived.book?.id !== before.table?.book?.id) {
    receiveBook(from, arrived);
    sendPresence();
    return;
  }
  const readerBefore = readerOf(before);
  set({ table: arrived });
  // The reader's own page is always newer than the one in the table.
  if (isMyTurn(before) && isMyTurn(get())) moveRoom(before.page);
  keepUp(readerBefore);
  sendPresence();
}

/** Someone closed the room's book or opened another one. */
function receiveBook(from: string, arrived: Table) {
  const before = get();
  const { table, together, book, people } = before;
  const isFromOwner = people.some((person) => person.id === from && person.role === 'OWNER');
  const meansOwnBook = isFromOwner && arrived.holder === myId();
  if (!arrived.book && together && table && table.holder === myId() && !meansOwnBook) {
    // They closed an older book before they heard of the one this person opened.
    set({ table: { ...table, turn: arrived.turn } });
    setTable({});
    return;
  }
  stopSending();
  set({ table: arrived, stopQuestion: null });
  // The open question was about the book that is gone now.
  get().swapQuestion?.answer(null);
  if (book && book.key === arrived.book?.key && isOffering(get())) {
    // It is the book this person offered.
    joinWith(book);
    return;
  }
  if (arrived.book) goToNewBook(arrived.book, arrived.holder, before);
  else endBook(from, before);
}

function goToNewBook(newBook: SharedBook, holder: string, before: State) {
  const { me, table, together, leftBook } = before;
  if (together && isChoosingBook()) closeBook();
  // Someone who has just been blocked sees the notice about that instead.
  if (together && newBook.key !== table?.book?.key && !isSelfBlocked(get())) {
    showNotice('opened another book.', holder);
  }
  if (together && !isChoosingBook()) {
    // The old book stays on the screen until the new one is ready.
    set({ together: false });
    void joinTable();
    return;
  }
  // The owner is looking for a book on the start screen and should stay there.
  const isLooking = me?.role === 'OWNER' && !together && table?.book && leftBook === table.book.id;
  if (isLooking) set({ leftBook: newBook.id });
  followRoomBook();
}

function endBook(from: string, { together, book }: State) {
  // The closed book may still be opening here, with an older one on the screen. Then both go.
  const wasJoining = !isChoosingBook() && get().opening !== null;
  if (!isChoosingBook()) cancelOpening();
  if (!together && !(wasJoining && book)) return;
  if (wasJoining || book?.pages.kind === 'sent') {
    closeBook();
    showNotice('closed the book.', from);
    return;
  }
  set({ together: false, fingers: {} });
  if (!isSelfBlocked(get())) showNotice('stopped reading together. You can go on alone.', from);
}
