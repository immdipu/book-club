// Who may do what. The owner opened the app, so the book is theirs. They always have control and can give it to others.
// What someone with control does is for everyone. The others can view: what they do stays on their own screen.
// The same rules decide which messages are accepted.
import type { State } from '../state.ts';
import type { Mark } from './messages.ts';

export const ownerOf = ({ people }: State) => people.find((person) => person.role === 'OWNER')?.id;

/** Outside a room there is nobody else, so the book belongs to this person. */
export const isOwner = ({ me }: State) => me === null || me.role === 'OWNER';

export function hasControl(state: State, id = state.me?.id): boolean {
  if (id === undefined || id === ownerOf(state)) return true;
  return state.table?.control.includes(id) ?? false;
}

/** A shared highlight belongs to the room, so it takes control to remove it. A private one is only here. */
export const canRemove = (state: State, mark: Mark) => mark.by === null || hasControl(state);

export const isInRoom = ({ people }: State, id: string) =>
  people.some((person) => person.id === id);

/** Everybody else who has the book open. */
export function otherReaders({ table, people, others, me }: State): string[] {
  const bookId = table?.book?.id;
  if (!bookId) return [];
  return people
    .map((person) => person.id)
    .filter((id) => id !== me?.id && others[id]?.book === bookId);
}

/** The people who asked the owner for control. Nobody else has to answer them. */
export function askersOf(state: State): string[] {
  if (!isOwner(state)) return [];
  return otherReaders(state).filter(
    (id) => state.others[id].wantsControl && !hasControl(state, id),
  );
}
