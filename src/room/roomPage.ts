import { setPage } from '../book/currentBook.ts';
import { get, set } from '../state.ts';
import { newerPage, type RoomPage } from './messages.ts';
import { hasControl } from './permissions.ts';
import { broadcast, sendPresence } from './table.ts';

const isOnRoomPage = () => get().page === get().table?.place.page;

/** Goes to a page that this person chose. Someone with control takes everyone along. */
export function turnTo(page: number) {
  if (page === get().page) return;
  setPage(page);
  if (hasControl(get())) moveRoom(get().page);
  // Being on the room's page counts as following, however this person got there.
  set({ following: isOnRoomPage() });
  sendPresence();
}

function moveRoom(page: number) {
  const { table } = get();
  if (!table?.book) return;
  const place = { page, number: table.place.number + 1 };
  set({ table: { ...table, place } });
  broadcast({ type: 'page', book: table.book.id, place });
}

export function receivePage(place: RoomPage) {
  const { table } = get();
  if (!table || newerPage(table.place, place) === table.place) return;
  set({ table: { ...table, place } });
  followRoom();
}

/** Back to the page the room is on. */
export function goToRoom() {
  set({ following: true });
  followRoom();
}

/** Runs after news about the room's page or about control. People with control are always on the room's page. */
export function followRoom() {
  const { book, table, following } = get();
  if (!book || !table) return;
  if (following || hasControl(get())) setPage(table.place.page, true);
  set({ following: isOnRoomPage() });
  sendPresence();
}
