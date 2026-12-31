import { setMarks } from '../book/currentBook.ts';
import { get, set } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import { type Finger, type Mark, type Mood, markKey } from './messages.ts';
import { notifyReader } from './notifyReader.ts';
import { companions, hostOf, isBlocked, isMyTurn, isSelfBlocked } from './permissions.ts';
import { broadcast, myId, newId } from './table.ts';

const maxMarks = 1000;

/** So that one person cannot fill the list and keep everybody else's highlights out. */
const maxMarksPerPerson = 150;

/** Adds a highlight, or a reaction when there is a mood. */
export function addMark(page: number, from: number, to: number, text: string, mood?: Mood) {
  const { me, marks, together, table } = get();
  // Marks made while reading alone or blocked have no name and stay on this device.
  const by = together && !isSelfBlocked(get()) ? (me?.id ?? null) : null;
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
  if (by === null) return;
  if (together && table?.book) {
    broadcast({ type: 'marks', book: table.book.id, marks: [newMark] });
  }
}

/** Removes a highlight here. The others check in receiveUnmark whether it goes from their screens too. */
export function removeMark(id: string) {
  const { marks, together, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (together && table?.book) broadcast({ type: 'unmark', book: table.book.id, id });
}

export function receiveUnmark(from: string, id: string) {
  const isFromHost = from === hostOf(get());
  // Private marks have no name and always stay.
  const isRemoved = (mark: Mark) =>
    mark.id === id && mark.by !== null && (mark.by === from || isFromHost);
  setMarks(get().marks.filter((mark) => !isRemoved(mark)));
}

/** One person sends the marks of those who left: whoever opened the book, or else the first name. */
function speakerFor(newcomer: string): string | undefined {
  const state = get();
  const readers = [myId(), ...companions(state)]
    .filter((id) => id !== newcomer && !isBlocked(state, id))
    .sort();
  const holder = state.table?.holder ?? '';
  return readers.includes(holder) ? holder : readers[0];
}

/** People who are reading send their own marks, so nobody can add one under their name. */
const canSendMark = (sender: string, { by }: Mark) =>
  by === sender || !companions(get()).includes(by ?? '');

/** Gives a newcomer the highlights that were made while reading together. */
export function giveMarks(to: string, book: string) {
  const { marks, me } = get();
  const isSpeaker = speakerFor(to) === myId();
  const shared = marks.filter((mark) => {
    // Private: from an earlier day, or made while reading alone.
    if (mark.by === null) return false;
    return mark.by === me?.id || (isSpeaker && canSendMark(to, mark));
  });
  if (shared.length > 0) sendToRoom([to], { type: 'marks', book, marks: shared });
}

let askedAt = -Infinity;

export function askForMarks() {
  askedAt = performance.now();
  broadcast({ type: 'hello' });
}

export function receiveMarks(from: string, received: Mark[]) {
  const { marks, book } = get();
  // Marks by other people count only as an answer to askForMarks, and only from the speaker.
  const isAnswer = performance.now() - askedAt < 20_000 && from === speakerFor(myId());
  const known = new Set(marks.map(markKey));
  const counts = new Map<string | null, number>();
  for (const { by } of marks) counts.set(by, (counts.get(by) ?? 0) + 1);

  const added: Mark[] = [];
  for (const receivedMark of received) {
    const isTheirOwn = receivedMark.by === null || receivedMark.by === from;
    if (!isTheirOwn && !(isAnswer && canSendMark(from, receivedMark))) continue;
    const mark = { ...receivedMark, by: receivedMark.by ?? from };
    // Marks from an earlier visit have lost their name here, but the others still have it.
    if (known.has(markKey(mark)) || known.has(markKey({ ...mark, by: null }))) continue;
    const count = counts.get(mark.by) ?? 0;
    if (count >= maxMarksPerPerson || mark.page >= (book?.pageCount ?? 0)) continue;
    known.add(markKey(mark));
    counts.set(mark.by, count + 1);
    added.push(mark);
  }
  setMarks([...marks, ...added.slice(0, Math.max(0, maxMarks - marks.length))]);

  // The reader looks at the words and may miss a sign in the margin.
  if (added.length !== 1 || added[0].mood !== 'lost' || !isMyTurn(get())) return;
  const { page } = added[0];
  const where = page === get().page ? '' : ` on page ${page + 1}`;
  notifyReader('lost', from, `doesn’t understand a line${where}.`);
}

let lastFingerAt = 0;

/** Shows the others which words this person is holding. */
export function showFinger(finger: Finger | null) {
  const { together, table } = get();
  if (!together || !table?.book || isSelfBlocked(get())) return;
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
