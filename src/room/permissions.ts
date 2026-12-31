// Who is reading, whose turn it is, and who may do what. Rooms are open to strangers, so nobody can take
// the book away from the people who opened it. The same rules decide which messages are accepted.
import type { State } from '../state.ts';
import type { Table } from './messages.ts';

const isInRoom = ({ people }: State, id: string) => people.some((person) => person.id === id);

/** Everybody else who has the room's book open. */
export function otherReaders({ table, people, others, me }: State): string[] {
  const bookId = table?.book?.id;
  if (!bookId) return [];
  return people
    .map((person) => person.id)
    .filter((id) => id !== me?.id && others[id]?.book === bookId);
}

/** Everybody who has the room's book open, this person included. */
function readersOf(state: State): string[] {
  const { table, me, together } = state;
  return table?.book && together && me ? [...otherReaders(state), me.id] : otherReaders(state);
}

/** Counts people as reading until they have answered the newest table. */
function isProbablyReading({ table, others, me, together }: State, id: string): boolean {
  if (id === me?.id) return together;
  const presence = others[id];
  if (!presence || presence.turn < (table?.turn ?? 0)) return true;
  return presence.book === table?.book?.id;
}

/** Whose turn it is to read aloud, or null when nobody has it. */
export function readerOf(state: State): string | null {
  const ids = new Set(state.people.map((person) => person.id));
  if (state.me) ids.add(state.me.id);
  return currentReader(
    state.table,
    [...ids].filter((id) => isProbablyReading(state, id)),
  );
}

/** If the reader has left, the turn goes to whoever opened the book. */
export function currentReader(table: Table | null, reading: string[]): string | null {
  if (!table?.book) return null;
  if (reading.includes(table.reader)) return table.reader;
  if (reading.includes(table.holder)) return table.holder;
  return null;
}

export const isMyTurn = (state: State) =>
  state.together && state.me !== null && readerOf(state) === state.me.id;

export const ownerOf = ({ people }: State) => people.find((person) => person.role === 'OWNER')?.id;

/** The host is the owner of the room, or else whoever opened the book, or else the reader. */
export function hostOf(state: State): string | null {
  const { table } = state;
  const owner = ownerOf(state);
  if (owner !== undefined) return owner;
  if (table?.book && isInRoom(state, table.holder)) return table.holder;
  return readerOf(state);
}

export const isHost = (state: State) => state.me !== null && hostOf(state) === state.me.id;

/** People who are blocked can read along, but nothing they do reaches the others. */
export function isBlocked(state: State, id: string): boolean {
  const by = state.table?.blocked[id];
  const owner = ownerOf(state);
  if (by === undefined || id === owner) return false;
  // A block by a stand-in host ends when they leave or the owner comes back.
  return by === null || (owner === undefined && isInRoom(state, by));
}

export const isSelfBlocked = (state: State) => state.me !== null && isBlocked(state, state.me.id);

/** The owner of the room and whoever opened the book. */
export const isInCharge = (state: State, id: string) =>
  id === ownerOf(state) || id === state.table?.holder;

const isAway = ({ me, others, minimized }: State, id: string) =>
  id === me?.id ? minimized : others[id]?.away === true;

/** Someone in charge who has the book open, or else the reader. */
function leaderOf(state: State): string | null {
  const readers = readersOf(state);
  const candidates = [ownerOf(state), state.table?.holder, readerOf(state)];
  return candidates.find((id) => id != null && readers.includes(id)) ?? null;
}

/** Whom to ask for another book. The owner can also answer from the start screen. */
export function deciderOf(state: State): string | null {
  const owner = ownerOf(state);
  if (owner !== undefined && !isAway(state, owner) && readersOf(state).length > 0) return owner;
  return leaderOf(state);
}

/** The raised hand counts only for the book in which it was raised. */
export const isHandUp = (state: State) =>
  state.together &&
  state.handUp !== null &&
  state.handUp === state.table?.book?.id &&
  !isSelfBlocked(state);

export function canTakeTurn(state: State, id = state.me?.id): boolean {
  if (id !== undefined && isBlocked(state, id)) return false;
  const reader = readerOf(state);
  if (reader === null || (id !== undefined && isInCharge(state, id))) return true;
  // When the reader is away, others may go on only if nobody in charge has the book open.
  const leader = leaderOf(state);
  return isAway(state, reader) && (leader === null || !isInCharge(state, leader));
}

/** The reader turns the pages, but does not choose the book. */
export function canChangeBook(state: State, id = state.me?.id): boolean {
  if (id === undefined) return true;
  if (isBlocked(state, id)) return false;
  if (isInCharge(state, id)) return true;
  // Nobody else loses anything.
  const othersRead = readersOf(state).some((reader) => reader !== id);
  if (!othersRead) return true;
  const decider = deciderOf(state);
  if (decider === null || decider === id) return true;
  // The owner of the PDF has left, so nobody can go on with it. Only someone in charge has to be asked.
  return !canJoin(state) && !isInCharge(state, decider);
}

/** This person asked to open their book for everyone, and reads it alone until someone answers. */
export const isOffering = ({ offer, book, together }: State) =>
  offer !== null && offer === book?.key && !together;

/** The people whose offers this person has to answer. */
export function offersToMe(state: State): string[] {
  if (!state.me || deciderOf(state) !== state.me.id) return [];
  return state.people
    .map((person) => person.id)
    .filter((id) => state.others[id]?.offer && !isBlocked(state, id));
}

/** The owner of the room can end a book that somebody else opened. */
export const canCloseForEveryone = ({ me, table }: State) =>
  me?.role === 'OWNER' && Boolean(table?.book) && table?.holder !== me.id;

/** The person who sent the pages is no longer reading. */
export function isBookGone(state: State): boolean {
  const { table, book, together } = state;
  if (!together || book?.pages.kind !== 'sent' || !table) return false;
  return !isInRoom(state, table.holder) || !isProbablyReading(state, table.holder);
}

/** A private PDF can only be read while its owner is in the room. */
export function canJoin(state: State): boolean {
  const { table } = state;
  if (!table?.book) return false;
  return table.book.free !== null || isInRoom(state, table.holder);
}

/** The others read pages from this device, so their book closes when this person leaves. */
export function othersNeedMyPages(state: State): boolean {
  const { table, me, together } = state;
  return (
    together &&
    table?.holder === me?.id &&
    table?.book?.free === null &&
    otherReaders(state).length > 0
  );
}
