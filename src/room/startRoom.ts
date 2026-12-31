import { noticeBlocks } from './blocking.ts';
import { connectToRoom, type Person, sendToRoom } from './free4talk.ts';
import { initialInk } from './ink.ts';
import type { Blocked } from './messages.ts';
import { followRoomBook } from './opening.ts';
import { readerOf } from './permissions.ts';
import { receive } from './receive.ts';
import { askForPagesNow } from './sharedPages.ts';
import {
  newId,
  noName,
  sendTable,
  setTable,
  stopped,
  restoreBlocked,
  broadcast,
  sendPresence,
  getPresence,
} from './table.ts';
import { keepUp } from './turns.ts';
import { get, set, type State, useApp } from '../state.ts';

/** Free4Talk's list leaves out the person it goes to. In here I am always one of the people. */
const withMe = (people: Person[], me: Person | null) =>
  me ? [...people.filter(({ id }) => id !== me.id), me] : people;

function receivePeople(list: Person[]) {
  const before = get();
  const people = withMe(list, before.me);
  const known = new Set(before.people.map((person) => person.id));
  const present = new Set(people.map((person) => person.id));
  const stillHere = <Value>(all: Record<string, Value>) =>
    Object.fromEntries(Object.entries(all).filter(([id]) => present.has(id)));
  set({ people, others: stillHere(before.others), fingers: stillHere(before.fingers) });

  const { me, table } = get();
  const arrived = [...present].filter((id) => id !== me?.id && !known.has(id));
  if (arrived.length > 0) {
    sendToRoom(arrived, { type: 'here', here: getPresence() });
    arrived.forEach(sendTable);
  }
  // The owner of the PDF is back, and I was waiting at the shelf or for the rest of a page.
  if (table && arrived.includes(table.holder)) {
    followRoomBook();
    askForPagesNow();
  }
  keepUp(readerOf(before));
  sendPresence();
}

// ---- Coming back ----

type Seat = Pick<State, 'leftBook' | 'handUp' | 'visit'> & { blocked: Blocked };

const seatName = (me: Person) => `seat ${me.id}`;

/**
 * Free4Talk closes a guest's app and starts it again whenever they look at someone's camera. So this tab remembers
 * whether they had walked away from the room's book, whether their hand was up, and who was blocked.
 */
function rememberSeat({ me, book, opening, together, table, leftBook, handUp, visit }: State) {
  if (!me) return;
  const isReadingAlone = book !== null && opening === null && !together;
  const blocked = table?.blocked ?? stopped;
  const seat: Seat = {
    leftBook: isReadingAlone ? (table?.book?.id ?? null) : leftBook,
    handUp,
    visit,
    blocked,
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

export function startRoom() {
  useApp.subscribe(rememberSeat);
  useApp.subscribe(noticeBlocks);
  connectToRoom({
    onMe: (me) => {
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
      // A book opened before now still carries the stand-in name.
      if (get().table?.holder === noName) setTable({ holder: me.id, reader: me.id });
    },
    onPeople: receivePeople,
    onMinimized: (minimized) => {
      set({ minimized });
      sendPresence();
    },
    onReady: () => {
      // Whatever I said before now may not have reached anyone.
      broadcast({ type: 'here', here: getPresence() });
      broadcast({ type: 'hello' });
    },
    onMessage: receive,
  });
}
