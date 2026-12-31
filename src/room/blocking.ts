import { closeBook, setMarks } from '../book/currentBook.ts';
import { isSelfBlocked, isBlocked } from './permissions.ts';
import { myId, setTable, broadcast, sendPresence } from './table.ts';
import { get, set, showNotice, type State } from '../state.ts';

/** The host stops someone who disturbs. What they drew goes from every screen, and so does a book of theirs. */
export function block(id: string) {
  const { table, together, me, people } = get();
  const blocked = { ...table?.blocked, [id]: me?.role === 'OWNER' ? null : myId() };
  if (table?.book && table.holder === id && table.book.free === null) {
    // The table keeps the holder's name. From this their app knows that it means their book.
    setTable({ blocked, book: null });
    if (together) closeBook();
  } else {
    const holder = table?.holder === id ? myId() : table?.holder;
    const reader = table?.reader === id ? myId() : table?.reader;
    // They may be opening a book at this very moment. With the book in it, this counts as much as that.
    setTable({
      blocked,
      book: table?.book ?? null,
      holder: holder ?? myId(),
      reader: reader ?? myId(),
    });
  }
  sendPresence();
  // The highlights of someone who has left cannot come back.
  if (!people.some((person) => person.id === id)) showNotice('is blocked.', id);
  // In the open list their row says it, and has the button that takes it back. A message would only cover other rows.
  else if (get().sheet !== 'people') showNotice('can only read along now.', id, () => unblock(id));
}

export function unblock(id: string) {
  set({ notice: null });
  const { [id]: _by, ...blocked } = get().table?.blocked ?? {};
  setTable({ blocked });
  sendPresence();
}

/** Nothing from people who are blocked stays on my screen. */
function clearBlocked(state: State) {
  const { table, me, marks, fingers, hands } = state;
  const isGone = (id: string | null) => id !== null && id !== me?.id && isBlocked(state, id);
  if (Object.keys(table?.blocked ?? {}).length === 0) return;
  if (marks.some((mark) => isGone(mark.by))) setMarks(marks.filter((mark) => !isGone(mark.by)));
  if (Object.keys(fingers).some(isGone)) {
    set({ fingers: Object.fromEntries(Object.entries(fingers).filter(([id]) => !isGone(id))) });
  }
  if (hands.some(isGone)) set({ hands: hands.filter((id) => !isGone(id)) });
}

/** Someone was blocked or came back, or a highlight arrived that a blocked person made. */
export function noticeBlocks(state: State, before: State) {
  if (
    state.table === before.table &&
    state.people === before.people &&
    state.marks === before.marks
  )
    return;
  clearBlocked(state);
  if (isSelfBlocked(state) === isSelfBlocked(before)) return;
  if (isSelfBlocked(state)) {
    set({ handUp: null, offer: null });
    showNotice('You can only read along now.');
    return;
  }
  showNotice('You can take part again.');
  const mine = state.marks.filter((mark) => mark.by !== null && mark.by === state.me?.id);
  if (state.together && state.table?.book && mine.length > 0) {
    broadcast({ type: 'marks', book: state.table.book.id, marks: mine });
  }
}
