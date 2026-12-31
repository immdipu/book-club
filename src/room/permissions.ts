// Who is reading, whose turn it is, and who may do what. All of it follows from what this device knows.
import type { State } from '../state.ts';
import type { Table } from './messages.ts';

/** Everybody else who has the room's book open. */
export function companions({ table, people, others, me }: State): string[] {
  const bookId = table?.book?.id;
  if (!bookId) return [];
  return people
    .map((person) => person.id)
    .filter((id) => id !== me?.id && others[id]?.book === bookId);
}

/** Is this person in the room's book? Until they have answered the newest table, the best guess is yes. */
function isProbablyReading({ table, others, me, together }: State, id: string): boolean {
  if (id === me?.id) return together;
  const here = others[id];
  if (!here || here.turn < (table?.turn ?? 0)) return true;
  return here.book === table?.book?.id;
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

export const isMyTurn = (state: State) =>
  state.together && state.me !== null && readerOf(state) === state.me.id;

// ---- Who may do what. Rooms are open to strangers, so nobody can take the book from those who opened it. ----

export const ownerOf = ({ people }: State) => people.find((person) => person.role === 'OWNER')?.id;

/** The host looks after the room: whoever opened Book Club here, or else whoever opened the book, or else the reader. */
export function hostOf(state: State): string | null {
  const { people, table } = state;
  const owner = ownerOf(state);
  if (owner !== undefined) return owner;
  const isHolderHere =
    table !== null && table.book !== null && people.some((person) => person.id === table.holder);
  return isHolderHere ? table.holder : readerOf(state);
}

export const isHost = (state: State) => state.me !== null && hostOf(state) === state.me.id;

/** The host stopped this person. They read along, and that is all. */
export function isBlocked(state: State, id: string): boolean {
  const by = state.table?.blocked[id];
  const owner = ownerOf(state);
  if (by === undefined || id === owner) return false;
  // Whoever stands in for the owner can stop people only while they are here themselves.
  return by === null || (owner === undefined && state.people.some((person) => person.id === by));
}

export const isSelfBlocked = (state: State) => state.me !== null && isBlocked(state, state.me.id);

/** The host or whoever opened the book. */
export const isInCharge = (state: State, id: string) =>
  id === ownerOf(state) || id === state.table?.holder;

/** Everybody who has the room's book open, me too. */
function readersOf(state: State): string[] {
  const { table, me, together } = state;
  return table?.book && together && me ? [...companions(state), me.id] : companions(state);
}

/** Out of those who are in the book: someone in charge, or else the reader. */
function leaderOf(state: State): string | null {
  const reading = readersOf(state);
  return (
    [ownerOf(state), state.table?.holder, readerOf(state)].find(
      (id) => id != null && reading.includes(id),
    ) ?? null
  );
}

/** Whom to ask for another book. The owner of the room can also answer from the shelf, unless they have put the app away. */
export function deciderOf(state: State): string | null {
  const { me, others, minimized } = state;
  const owner = ownerOf(state);
  const isAway =
    owner !== undefined && (owner === me?.id ? minimized : others[owner]?.away === true);
  if (owner !== undefined && !isAway && readersOf(state).length > 0) return owner;
  return leaderOf(state);
}

/** I asked to read, and the room is still in the same book. */
export const isHandUp = (state: State) =>
  state.together &&
  state.handUp !== null &&
  state.handUp === state.table?.book?.id &&
  !isSelfBlocked(state);

export function canTakeTurn(state: State, id = state.me?.id): boolean {
  const { me, others, minimized } = state;
  if (id !== undefined && isBlocked(state, id)) return false;
  const reader = readerOf(state);
  if (reader === null || (id !== undefined && isInCharge(state, id))) return true;
  // The reader has put the app away. Others go on by themselves only when nobody in the book is there to ask.
  const isAway = reader === me?.id ? minimized : others[reader]?.away === true;
  const leader = leaderOf(state);
  return isAway && (leader === null || !isInCharge(state, leader));
}

/** Whoever has the turn turns the pages, but does not choose the book. */
export function canChangeBook(state: State, id = state.me?.id): boolean {
  if (id === undefined) return true;
  if (isBlocked(state, id)) return false;
  if (isInCharge(state, id)) return true;
  // Nobody loses a book that only this person reads.
  if (readersOf(state).every((reader) => reader === id)) return true;
  const decider = deciderOf(state);
  if (decider === null || decider === id) return true;
  // Nobody can go on with a PDF whose owner has left. Then only someone in charge has to be asked.
  return !canJoin(state) && !isInCharge(state, decider);
}

/** I asked to open the book on my screen for everyone, and still read it alone. */
export const isOffering = ({ offer, book, together }: State) =>
  offer !== null && offer === book?.key && !together;

/** People who would like to open another book, when it is up to me. */
export function offersToMe(state: State): string[] {
  if (!state.me || deciderOf(state) !== state.me.id) return [];
  return state.people
    .map((person) => person.id)
    .filter((id) => state.others[id]?.offer && !isBlocked(state, id));
}

/** The owner of the room can end a book that somebody else opened. */
export const canCloseForEveryone = ({ me, table }: State) =>
  me?.role === 'OWNER' && Boolean(table?.book) && table?.holder !== me.id;

/** The pages came from someone who is no longer reading. */
export function isBookGone(state: State): boolean {
  const { table, people, book, together } = state;
  if (!together || book?.pages.kind !== 'sent' || !table) return false;
  const isHere = people.some((person) => person.id === table.holder);
  return !isHere || !isProbablyReading(state, table.holder);
}

/** A private PDF can only be read while its owner is here. */
export function canJoin({ table, people }: State): boolean {
  if (!table?.book) return false;
  return table.book.free !== null || people.some((person) => person.id === table.holder);
}

/** The others read pages that come from this device, so without me their book closes too. */
export function othersNeedMyPages(state: State): boolean {
  const { table, me, together } = state;
  return (
    together &&
    table?.holder === me?.id &&
    table?.book?.free === null &&
    companions(state).length > 0
  );
}

/** Who has the turn, out of everyone reading the book. If the reader left, it goes to whoever opened the book. */
export function currentReader(table: Table | null, reading: string[]): string | null {
  if (!table?.book) return null;
  if (reading.includes(table.reader)) return table.reader;
  if (reading.includes(table.holder)) return table.holder;
  return null;
}
