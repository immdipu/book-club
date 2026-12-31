import { get, set } from '../state.ts';
import { connectToRoom, type Person, sendToRoom } from './free4talk.ts';
import { initialInk } from './ink.ts';
import { receive } from './receive.ts';
import { askForPagesNow } from './sharedPages.ts';
import { broadcast, getPresence, newId, sendPresence, sendTable, setTable } from './table.ts';

export function startRoom() {
  connectToRoom({
    onMe: receiveMe,
    onPeople: receivePeople,
    onMinimized: (minimized) => {
      set({ minimized });
      sendPresence();
    },
    onReady: () => {
      // Messages sent before this may not have reached anyone.
      broadcast({ type: 'here', here: getPresence() });
      broadcast({ type: 'hello' });
      // If the owner's app has started again, this closes the old book for the others.
      if (get().me?.role === 'OWNER') setTable({});
    },
    onMessage: receive,
  });
}

/** Free4Talk's list leaves out the person who receives it. */
const withMe = (people: Person[], me: Person | null) =>
  me ? [...people.filter(({ id }) => id !== me.id), me] : people;

function receiveMe(me: Person) {
  const { me: before, people } = get();
  const others = people.filter((person) => person.id !== before?.id);
  set({ me, people: withMe(others, me) });
  if (!before) set({ visit: findVisit(me), ink: initialInk(me.id) });
}

/** Free4Talk restarts a guest's app whenever they look at someone's camera. For them it is still the same visit. */
function findVisit(me: Person): string {
  const name = `visit ${me.id}`;
  let visit = newId();
  try {
    visit = sessionStorage.getItem(name) ?? visit;
    sessionStorage.setItem(name, visit);
  } catch {
    // Without storage, their highlights from before the restart are private.
  }
  return visit;
}

function receivePeople(list: Person[]) {
  const { me, people: before, others, fingers } = get();
  const people = withMe(list, me);
  const present = new Set(people.map((person) => person.id));
  const onlyPresent = <Value>(byId: Record<string, Value>) =>
    Object.fromEntries(Object.entries(byId).filter(([id]) => present.has(id)));
  set({ people, others: onlyPresent(others), fingers: onlyPresent(fingers) });

  const known = new Set(before.map((person) => person.id));
  const newcomers = people.filter(({ id }) => id !== me?.id && !known.has(id));
  if (newcomers.length > 0) {
    const ids = newcomers.map(({ id }) => id);
    sendToRoom(ids, { type: 'here', here: getPresence() });
    if (me?.role === 'OWNER') ids.forEach(sendTable);
  }
  // The owner's connection is back. This person may be waiting for a page.
  if (newcomers.some(({ role }) => role === 'OWNER')) askForPagesNow();
}
