import { closeBook, setMarks } from '../book/currentBook.ts';
import { get, set, showNotice, type State } from '../state.ts';
import { isBlocked, isSelfBlocked } from './permissions.ts';
import { broadcast, myId, sendPresence, setTable } from './table.ts';

/** Someone who is blocked can only read along. Their highlights disappear, and so does a PDF they opened. */
export function block(id: string) {
  const { table, together, me, people } = get();
  const blocked = { ...table?.blocked, [id]: me?.role === 'OWNER' ? null : myId() };
  if (table?.book && table.holder === id && table.book.free === null) {
    // The holder stays the same, so their app knows that its own book was closed.
    setTable({ blocked, book: null });
    if (together) closeBook();
  } else {
    setTable({
      blocked,
      // With a book the change counts as much as one they may be opening right now.
      book: table?.book ?? null,
      holder: !table || table.holder === id ? myId() : table.holder,
      reader: !table || table.reader === id ? myId() : table.reader,
    });
  }
  sendPresence();

  if (!people.some((person) => person.id === id)) {
    // No undo here: the highlights of someone who has left cannot come back.
    showNotice('is blocked.', id);
  } else if (get().sheet !== 'people') {
    // The open list of people already shows it, with a button to undo it.
    showNotice('can only read along now.', id, () => unblock(id));
  }
}

export function unblock(id: string) {
  set({ notice: null });
  const { [id]: _removed, ...blocked } = get().table?.blocked ?? {};
  setTable({ blocked });
  sendPresence();
}

/** Runs on every state change: someone was blocked or unblocked, or a blocked person's highlight came in. */
export function noticeBlocks(state: State, before: State) {
  if (
    state.table === before.table &&
    state.people === before.people &&
    state.marks === before.marks
  ) {
    return;
  }
  clearBlocked(state);
  if (isSelfBlocked(state) === isSelfBlocked(before)) return;
  if (isSelfBlocked(state)) {
    set({ handUp: null, offer: null });
    showNotice('You can only read along now.');
    return;
  }
  showNotice('You can take part again.');
  // The others removed these highlights during the block.
  const ownMarks = state.marks.filter((mark) => mark.by !== null && mark.by === state.me?.id);
  if (state.together && state.table?.book && ownMarks.length > 0) {
    broadcast({ type: 'marks', book: state.table.book.id, marks: ownMarks });
  }
}

/** Removes the highlights, fingers and raised hands of blocked people from this screen. */
function clearBlocked(state: State) {
  const { table, me, marks, fingers, hands } = state;
  if (Object.keys(table?.blocked ?? {}).length === 0) return;
  const isHidden = (id: string | null) => id !== null && id !== me?.id && isBlocked(state, id);
  if (marks.some((mark) => isHidden(mark.by))) {
    setMarks(marks.filter((mark) => !isHidden(mark.by)));
  }
  if (Object.keys(fingers).some(isHidden)) {
    set({ fingers: Object.fromEntries(Object.entries(fingers).filter(([id]) => !isHidden(id))) });
  }
  if (hands.some(isHidden)) set({ hands: hands.filter((id) => !isHidden(id)) });
}
