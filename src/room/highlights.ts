import { setMarks } from '../book/currentBook.ts';
import { get, set } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import { type Finger, type Mark, markKey, type Mood } from './messages.ts';
import { hasControl, ownerOf } from './permissions.ts';
import { broadcast, newId } from './table.ts';

const maxMarks = 1000;

/** Adds a highlight, or a reaction when there is a mood. */
export function addMark(page: number, from: number, to: number, text: string, mood?: Mood) {
  const { me, marks, table } = get();
  // Without control the mark is private. It has no name and stays private, also when they get control later.
  const by = hasControl(get()) ? (me?.id ?? null) : null;
  const ownDuplicates = marks.filter(
    (mark) =>
      mark.page === page &&
      mark.from === from &&
      mark.to === to &&
      mark.mood === mood &&
      (mark.by === null || mark.by === me?.id),
  );
  if (ownDuplicates.some((mark) => by === null || mark.by === by)) return;

  const newMark: Mark = {
    id: newId(),
    page,
    from,
    to,
    by,
    // readMessage.ts refuses marks with more than 2000 characters.
    text: text.slice(0, 1900),
    ...(mood && { mood }),
  };
  // A private mark on the same words is replaced by the shared one.
  setMarks([...marks.filter((mark) => !ownDuplicates.includes(mark)), newMark]);
  if (by !== null && table?.book) {
    broadcast({ type: 'marks', book: table.book.id, marks: [newMark] });
  }
}

export function removeMark({ id, by }: Mark) {
  const { marks, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (by !== null && table?.book) broadcast({ type: 'unmark', book: table.book.id, id });
}

/** Everyone can take away their own highlights, and the owner can take away all of them. */
export function receiveUnmark(from: string, id: string) {
  const isFromOwner = from === ownerOf(get());
  const isRemoved = (mark: Mark) =>
    mark.id === id && mark.by !== null && (mark.by === from || isFromOwner);
  setMarks(get().marks.filter((mark) => !isRemoved(mark)));
}

/** The owner gives a newcomer the highlights that were made for everyone. */
export function giveMarks(to: string, book: string) {
  const shared = get().marks.filter((mark) => mark.by !== null);
  if (shared.length > 0) sendToRoom([to], { type: 'marks', book, marks: shared });
}

export function receiveMarks(from: string, received: Mark[]) {
  const { marks, book } = get();
  const isFromOwner = from === ownerOf(get());
  const known = new Set(marks.map(markKey));
  const added: Mark[] = [];
  for (const receivedMark of received) {
    // Only the owner passes on the highlights of others.
    const mark = { ...receivedMark, by: (isFromOwner && receivedMark.by) || from };
    // Marks from an earlier visit have lost their name here, but the owner still has it.
    if (known.has(markKey(mark)) || known.has(markKey({ ...mark, by: null }))) continue;
    if (mark.page >= (book?.pageCount ?? 0)) continue;
    known.add(markKey(mark));
    added.push(mark);
  }
  setMarks([...marks, ...added].slice(0, maxMarks));
}

let lastFingerAt = 0;

/** Shows the others which words someone with control is holding. */
export function showFinger(finger: Finger | null) {
  const { table } = get();
  if (!table?.book || !hasControl(get())) return;
  const isMoving = finger !== null && !finger.done;
  const now = performance.now();
  if (isMoving && now - lastFingerAt < 70) return;
  lastFingerAt = now;
  broadcast({ type: 'finger', book: table.book.id, finger }, isMoving ? 'UDP' : 'TCP');
}

const fingerTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function receiveFinger(from: string, finger: Finger | null) {
  clearTimeout(fingerTimers.get(from));
  const fingers = { ...get().fingers };
  delete fingers[from];
  if (finger) fingers[from] = finger;
  set({ fingers });
  if (!finger) return;
  // Fingers disappear by themselves, because the message that ends one can get lost.
  const timer = setTimeout(() => receiveFinger(from, null), finger.done ? 9000 : 4000);
  fingerTimers.set(from, timer);
}
