import { setPage } from '../book/currentBook.ts';
import type { Table } from './messages.ts';
import { companions, isBlocked, isHandUp, isMyTurn, readerOf } from './permissions.ts';
import { myId, setTable, sendPresence } from './table.ts';
import { get, set, showNotice } from '../state.ts';

// ---- Turning pages and taking turns ----

/** On the room's page means with the room, however this person got there. */
function isWithRoom(): boolean {
  const state = get();
  return readerOf(state) === null || isMyTurn(state) || state.table?.page === state.page;
}

export function moveRoom(page: number) {
  const { table } = get();
  if (table && table.page !== page) set({ table: { ...table, page } });
}

/** This person moved to a page themselves. */
export function turnTo(page: number) {
  if (page === get().page) return;
  setPage(page);
  // Whoever is alone in the book takes the room along, so anyone who comes finds them there.
  const isAlone = get().together && companions(get()).length === 0;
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

/** The turn has come to me. I go on from the page the room is on. */
function startMyTurn(table: Table) {
  const hasReaderLeft = table.reader !== myId();
  set({ handUp: null, following: true, barsShown: true });
  setPage(table.page);
  // The turn falls to me because I opened the book. Telling the others makes that official.
  if (hasReaderLeft) setTable({ reader: myId() });
  showNotice(
    hasReaderLeft ? 'The reader left. It’s your turn to read.' : 'It’s your turn to read.',
  );
}

/** After any news: the room is where its reader is, and I am there too when I follow. */
export function keepUp(readerBefore: string | null) {
  const { table, others, me, together } = get();
  const reader = readerOf(get());
  if (!table?.book) return;
  if (reader === null) {
    // Whoever reads on alone, without anybody's turn, is where the room is. I start from there when I come in.
    const [first, ...more] = companions(get());
    if (!together && first !== undefined && more.length === 0 && !isBlocked(get(), first))
      moveRoom(others[first].page);
    return;
  }
  if (reader === me?.id) {
    if (readerBefore !== me.id) startMyTurn(table);
    return;
  }
  if (readerBefore === me?.id) showNotice('reads now.', reader);
  const here = others[reader];
  // Whoever just got the turn may have been on another page. That page counts only once they know about it.
  if (here?.book === table.book.id && here.turn === table.turn) moveRoom(here.page);
  if (!together) return;
  if (get().following) setPage(get().table!.page, true);
  else set({ following: isWithRoom() });
}
