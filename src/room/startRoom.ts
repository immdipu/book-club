import { get, set, type State, useApp } from '../state.ts';
import { handleBlockChanges } from './blocking.ts';
import { connectToRoom, type Person, sendToRoom } from './free4talk.ts';
import { initialInk } from './ink.ts';
import type { Blocked } from './messages.ts';
import { followRoomBook } from './opening.ts';
import { readerOf } from './permissions.ts';
import { receive } from './receive.ts';
import { askForPagesNow } from './sharedPages.ts';
import {
  broadcast,
  getBlocked,
  getPresence,
  newId,
  restoreBlocked,
  sendPresence,
  sendTable,
  setTable,
  temporaryId,
} from './table.ts';
import { keepUp } from './turns.ts';

export function startRoom() {
  useApp.subscribe(rememberSeat);
  useApp.subscribe(handleBlockChanges);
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
  if (before) {
    set({ me, people: withMe(others, me) });
    return;
  }
  const { blocked = {}, visit = newId(), ...seat } = findSeat(me);
  restoreBlocked(blocked);
  set({ me, people: withMe(others, me), visit, ...seat });
  set({ ink: initialInk(me.id) });
  // A book opened before this moment does not have the real id yet.
  if (get().table?.holder === temporaryId) setTable({ holder: me.id, reader: me.id });
}

function receivePeople(list: Person[]) {
  const before = get();
  const people = withMe(list, before.me);
  const known = new Set(before.people.map((person) => person.id));
  const present = new Set(people.map((person) => person.id));
  const onlyPresent = <Value>(byId: Record<string, Value>) =>
    Object.fromEntries(Object.entries(byId).filter(([id]) => present.has(id)));
  set({ people, others: onlyPresent(before.others), fingers: onlyPresent(before.fingers) });

  const { me, table } = get();
  const newcomers = [...present].filter((id) => id !== me?.id && !known.has(id));
  if (newcomers.length > 0) {
    sendToRoom(newcomers, { type: 'here', here: getPresence() });
    for (const id of newcomers) sendTable(id);
  }
  // The owner of the PDF is back. This person may be waiting for the book or for a page of it.
  if (table && newcomers.includes(table.holder)) {
    followRoomBook();
    askForPagesNow();
  }
  keepUp(readerOf(before));
  sendPresence();
}

type Seat = Pick<State, 'leftBook' | 'handUp' | 'visit'> & { blocked: Blocked };

const seatName = (me: Person) => `seat ${me.id}`;

/** Free4Talk restarts a guest's app whenever they look at someone's camera, so the tab keeps what is needed. */
function rememberSeat({ me, book, opening, together, table, leftBook, handUp, visit }: State) {
  if (!me) return;
  const isReadingAlone = book !== null && opening === null && !together;
  const seat: Seat = {
    leftBook: isReadingAlone ? (table?.book?.id ?? null) : leftBook,
    handUp,
    visit,
    blocked: getBlocked(table),
  };
  try {
    sessionStorage.setItem(seatName(me), JSON.stringify(seat));
  } catch {
    // Without storage they come back to the room's book.
  }
}

function findSeat(me: Person): Partial<Seat> {
  try {
    return JSON.parse(sessionStorage.getItem(seatName(me)) ?? '{}');
  } catch {
    return {};
  }
}
