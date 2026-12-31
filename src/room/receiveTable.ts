import { closeBook } from '../book/currentBook.ts';
import { cancelOpening } from '../book/openBook.ts';
import { newerTable, type Table } from './messages.ts';
import { choosing, followRoomBook, invited, joinTable, joinWith, openedAt } from './opening.ts';
import {
  isSelfBlocked,
  companions,
  deciderOf,
  hostOf,
  isBlocked,
  isHost,
  isMyTurn,
  isOffering,
  canChangeBook,
  canTakeTurn,
  ownerOf,
  readerOf,
} from './permissions.ts';
import { stopSending } from './sharedPages.ts';
import {
  myId,
  sendTableOnce,
  setTable,
  spoiledTurn,
  startTurn,
  stateBefore,
  stopped,
  broadcast,
  sendPresence,
  turnedAt,
  turnedBy,
} from './table.ts';
import { keepUp, moveRoom } from './turns.ts';
import { get, set, showNotice, type State, undoTime } from '../state.ts';

/** Whom I brought back to the room's book, and when. */
const overruled = new Map<string, number>();

/** They have a book or the turn, but nobody else accepts it. The host's next turn brings them back to the others. */
function overrule(from: string, turn: number, mayBeOnItsWay: boolean) {
  const { table } = get();
  if (!table || (ownerOf(get()) ?? deciderOf(get())) !== myId()) return;
  // Once is enough for an app that nobody has changed. Every time means a new turn, and turns that others make are lost.
  const isTooSoon = () => performance.now() - (overruled.get(from) ?? -Infinity) < 30_000;
  const speak = () => {
    const now = get().table;
    if (now?.turn !== table.turn || isTooSoon()) return;
    overruled.set(from, performance.now());
    set({ table: { ...now, turn } });
    setTable({});
  };
  // Perhaps somebody else has said yes, and I will hear of it in a moment.
  if (!mayBeOnItsWay && deciderOf(get()) === myId()) speak();
  else if (!isTooSoon()) setTimeout(speak, 2000);
}

export function receiveTable(from: string, arrived: Table) {
  const { table } = get();
  // No real room is ever a million turns ahead of mine or behind. Someone has played with the numbers, so the host's counts.
  const isAbsurd = table !== null && Math.abs(arrived.turn - table.turn) > 1e6;
  const host = hostOf(get());
  const iAmHost = isHost(get());
  if (isAbsurd && host !== null && from !== host) {
    if (iAmHost) sendTableOnce(from);
    return;
  }
  // Somebody can tell each of us something else under one number. About the same book, the host's word counts then.
  const isHostsWord =
    from === host && arrived.turn === table?.turn && arrived.book?.id === table.book?.id;
  if (table && !isAbsurd && !isHostsWord && newerTable(table, arrived, ownerOf(get())) === table)
    return;
  if (table && !isAllowed(from, arrived, table)) return;
  // Only the host decides who is blocked. Others can neither add someone nor bring news of it.
  let { blocked } = arrived;
  if (iAmHost) blocked = table?.blocked ?? stopped;
  else if (table && from !== host) blocked = table.blocked;
  // A book never changes while it is on the table. Someone blocked cannot bring one to a person who has just come back.
  const isTheirs = isBlocked({ ...get(), table: { ...arrived, blocked } }, arrived.holder);
  const isSameBook = table !== null && table.book !== null && table.book.id === arrived.book?.id;
  let book = isSameBook ? table.book : arrived.book;
  if (isTheirs) book = null;
  takeTable(from, { ...arrived, book, blocked });
  const isRight =
    JSON.stringify(blocked) === JSON.stringify(arrived.blocked) && arrived.turn < spoiledTurn;
  if (!iAmHost || isRight) return;
  setTable({});
  sendPresence();
}

/**
 * Anyone can change the app on their own device, so the rules count here too. When this was only news from somebody
 * else, it comes again from the person who made the change, as soon as they hear that I don't know it.
 */
function isAllowed(from: string, arrived: Table, table: Table): boolean {
  // Passing the turn adds one to the number, and a book adds two. With a higher one they knew of my newest turn.
  const age = performance.now() - turnedAt;
  const isSameMoment = (step: number) =>
    age < 5000 && arrived.turn <= (stateBefore?.table?.turn ?? 0) + step;
  if (arrived.book?.id === table.book?.id && arrived.holder === table.holder) {
    const mayPass = (state: State) => from === readerOf(state) || canTakeTurn(state, from);
    if (mayPass(get()) || (isSameMoment(1) && mayPass(stateBefore!))) return true;
    if (arrived.reader !== from) return false;
    // They have just given the turn away themselves, and pressed "Undo".
    if (turnedBy === from && age < undoTime + 5000 && readerOf(stateBefore!) === from) return true;
    overrule(from, arrived.turn, true);
    return false;
  }
  // Nobody opens a book in somebody else's name.
  const isTheirOwn = arrived.holder === from;
  const isInvited = isTheirOwn && performance.now() < (invited.get(from) ?? -Infinity);
  // I have just opened a book, and nobody came along. Then the room is somewhere else.
  const iAmLost =
    get().me?.role !== 'OWNER' &&
    companions(get()).length === 0 &&
    performance.now() - openedAt < 10_000;
  if (
    !isInvited &&
    !iAmLost &&
    !canChangeBook(isTheirOwn && isSameMoment(2) ? stateBefore! : get(), from)
  ) {
    if (isTheirOwn) overrule(from, arrived.turn, false);
    return false;
  }
  // The others trust my word, not theirs.
  if (isInvited) broadcast({ type: 'table', table: { ...arrived, blocked: table.blocked } });
  // The room goes on, so a yes that somebody else has not used does not count any more.
  if (!invited.delete(from)) invited.clear();
  return true;
}

function takeTable(from: string, arrived: Table) {
  const state = get();
  if (arrived.turn !== state.table?.turn) startTurn(from);
  const { table, page } = state;
  if (arrived.book?.id !== table?.book?.id) {
    receiveBook(from, arrived);
    sendPresence();
    return;
  }
  const readerBefore = readerOf(state);
  set({ table: arrived });
  // While I read, nobody knows the room's page better than I do.
  if (isMyTurn(state) && isMyTurn(get())) moveRoom(page);
  keepUp(readerBefore);
  sendPresence();
}

/** Someone closed the room's book or put another one on the table. */
function receiveBook(from: string, arrived: Table) {
  const { me, table, together, book, people, leftBook } = get();
  const isFromOwner = people.some((person) => person.id === from && person.role === 'OWNER');
  const meansMyBook = isFromOwner && arrived.holder === myId();
  if (!arrived.book && together && table && table.holder === myId() && !meansMyBook) {
    // They closed an older book before they heard of mine.
    set({ table: { ...table, turn: arrived.turn } });
    setTable({});
    return;
  }
  stopSending();
  set({ table: arrived, stopQuestion: null });
  // That question is about the book that is gone now. What I picked waits on my shelf.
  get().swapQuestion?.answer(null);
  if (book && book.key === arrived.book?.key && isOffering(get())) {
    // It is the very book I asked for.
    joinWith(book);
    return;
  }
  if (arrived.book) {
    const isAnother = arrived.book.key !== table?.book?.key;
    if (together && choosing) closeBook();
    // Whoever has just been blocked is told that, and sees the book.
    if (together && isAnother && !isSelfBlocked(get()))
      showNotice('opened another book.', arrived.holder);
    if (together && !choosing) {
      // My old book stays on the screen until the new one is there.
      set({ together: false });
      void joinTable();
      return;
    }
    // The host is looking for a book on the shelf. Nobody pulls them away from there.
    const isLooking =
      me?.role === 'OWNER' && !together && table?.book && leftBook === table.book.id;
    if (isLooking) set({ leftBook: arrived.book.id });
    followRoomBook();
    return;
  }
  // The book that is closed now may still be opening here, with my old one behind it. Then I go to the shelf too.
  const wasOnMyWay = !choosing && get().opening !== null;
  if (!choosing) cancelOpening();
  if (!together && !(wasOnMyWay && book)) return;
  if (wasOnMyWay || book?.pages.kind === 'sent') {
    closeBook();
    showNotice('closed the book.', from);
  } else {
    set({ together: false, fingers: {} });
    if (!isSelfBlocked(get())) showNotice('stopped reading together. You can go on alone.', from);
  }
}
