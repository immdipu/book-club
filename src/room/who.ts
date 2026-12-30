// Who is reading, whose turn it is, and who may do what. All of it follows from what this device knows.
import type { State } from '../state.ts';
import { currentReader } from './messages.ts';

/** Everybody else who has the room's book open. */
export function companions({ table, people, others, me }: State): string[] {
  const bookId = table?.book?.id;
  if (!bookId) return [];
  return people.map((person) => person.id).filter((id) => id !== me?.id && others[id]?.book === bookId);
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

export const isMyTurn = (state: State) => state.together && state.me !== null && readerOf(state) === state.me.id;

export function mayTakeTurn(state: State): boolean {
  const { me, table } = state;
  return readerOf(state) === null || table?.holder === me?.id || me?.role === 'OWNER';
}

export function mayChangeBook(state: State): boolean {
  return !state.table?.book || !state.me || isMyTurn(state) || mayTakeTurn(state);
}

/** The pages came from someone who is no longer reading. */
export function isBookGone(state: State): boolean {
  const { table, people, book, together } = state;
  if (!together || book?.pages.kind !== 'sent' || !table) return false;
  const isHere = people.some((person) => person.id === table.holder);
  return !isHere || !isProbablyReading(state, table.holder);
}

/** A private PDF can only be read while its owner is here, unless this device has the same file. */
export function canJoin({ table, people, library }: State): boolean {
  if (!table?.book) return false;
  const holderIsHere = people.some((person) => person.id === table.holder);
  return holderIsHere || table.book.free !== null || library.some((one) => one.key === table.book?.key);
}

/** The others read pages that come from this device, so without me their book closes too. */
export function othersNeedMyPages(state: State): boolean {
  const { table, me, together } = state;
  return together && table?.holder === me?.id && table?.book?.free === null && companions(state).length > 0;
}
