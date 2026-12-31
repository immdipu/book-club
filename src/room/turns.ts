import { setPage } from '../book/currentBook.ts';
import { get, set, showNotice } from '../state.ts';
import type { Table } from './messages.ts';
import { isBlocked, isHandUp, isMyTurn, otherReaders, readerOf } from './permissions.ts';
import { myId, sendPresence, setTable } from './table.ts';

/** Being on the room's page counts as following, however this person got there. */
function isWithRoom(): boolean {
  const state = get();
  return readerOf(state) === null || isMyTurn(state) || state.table?.page === state.page;
}

export function moveRoom(page: number) {
  const { table } = get();
  if (table && table.page !== page) set({ table: { ...table, page } });
}

/** Goes to a page that this person chose. */
export function turnTo(page: number) {
  if (page === get().page) return;
  setPage(page);
  // Someone alone in the book moves the room too, so a newcomer starts on their page.
  const isAlone = get().together && otherReaders(get()).length === 0;
  if (isMyTurn(get()) || isAlone) moveRoom(get().page);
  if (get().together) set({ following: isWithRoom() });
  sendPresence();
}

/** Back to the page the room is on. */
export function goToRoom() {
  const { table, page } = get();
  set({ following: true });
  setPage(table?.page ?? page);
  sendPresence();
}

export function passTo(id: string) {
  set({ sheet: null, notice: null });
  setTable({ reader: id });
  goToRoom();
}

export function takeTurn() {
  set({ following: true, handUp: null });
  setTable({ reader: myId(), page: get().page });
  sendPresence();
}

export function toggleHand() {
  const state = get();
  set({ handUp: isHandUp(state) ? null : (state.table?.book?.id ?? null) });
  sendPresence();
}

/** Runs after any news from the room: updates the room's page, and this screen if it follows. */
export function keepUp(readerBefore: string | null) {
  const { table, others, me, together } = get();
  const reader = readerOf(get());
  if (!table?.book) return;
  if (reader === null) {
    // Nobody has the turn. If only one person is left in the book, the room is where they are.
    const readers = otherReaders(get());
    if (!together && readers.length === 1 && !isBlocked(get(), readers[0])) {
      moveRoom(others[readers[0]].page);
    }
    return;
  }
  if (reader === me?.id) {
    if (readerBefore !== me.id) startMyTurn(table);
    return;
  }
  if (readerBefore === me?.id) showNotice('reads now.', reader);
  const presence = others[reader];
  // A new reader may still be on another page. Their page counts once they know they have the turn.
  if (presence?.book === table.book.id && presence.turn === table.turn) moveRoom(presence.page);
  if (!together) return;
  if (get().following) setPage(get().table!.page, true);
  else set({ following: isWithRoom() });
}

/** The new reader continues from the page the room is on. */
function startMyTurn(table: Table) {
  const hasReaderLeft = table.reader !== myId();
  set({ handUp: null, following: true, areBarsShown: true });
  setPage(table.page);
  // The turn fell back to the holder. Tell the others.
  if (hasReaderLeft) setTable({ reader: myId() });
  showNotice(
    hasReaderLeft ? 'The reader left. It’s your turn to read.' : 'It’s your turn to read.',
  );
}
