import { setMarks } from '../book/currentBook.ts';
import { sendToRoom } from './free4talk.ts';
import { type Finger, type Mark, type Mood, markKey } from './messages.ts';
import { notifyReader } from './notifyReader.ts';
import { isSelfBlocked, companions, isBlocked, isMyTurn } from './permissions.ts';
import { myId, newId, broadcast } from './table.ts';
import { get, set } from '../state.ts';

// ---- Highlighting ----

const maxMarks = 1000;

/** From one person, so nobody can fill the list and keep everybody else's highlights out. */
const maxMarksPerPerson = 150;

let lastFingerAt = 0;

/** Shows everyone the words under my finger while I hold them. */
export function showFinger(finger: Finger | null) {
  const { together, table } = get();
  if (!together || !table?.book || isSelfBlocked(get())) return;
  const now = performance.now();
  if (finger && !finger.done && now - lastFingerAt < 70) return;
  lastFingerAt = now;
  const protocol = finger && !finger.done ? 'UDP' : 'TCP';
  broadcast({ type: 'finger', book: table.book.id, finger }, protocol);
}

/** Keeps a highlight, or with a mood what I feel about these words. */
export function addMark(page: number, from: number, to: number, text: string, mood?: Mood) {
  const { me, marks, together, table } = get();
  // What I mark while I read alone or am blocked gets no name. It stays with me.
  const by = together && !isSelfBlocked(get()) ? (me?.id ?? null) : null;
  const isSame = (one: Mark) =>
    one.page === page && one.from === from && one.to === to && one.mood === mood;
  const mine = marks.filter((one) => isSame(one) && (one.by === null || one.by === me?.id));
  if (mine.some((one) => by === null || one.by === by)) return;
  const mark: Mark = {
    id: newId(),
    page,
    from,
    to,
    by,
    text: text.slice(0, 1900),
    ...(mood && { mood }),
  };
  // One from when I read alone gives way to the one that everybody sees.
  setMarks([...marks.filter((one) => !mine.includes(one)), mark]);
  if (by === null) return;
  if (together && table?.book) broadcast({ type: 'marks', book: table.book.id, marks: [mark] });
}

/** Takes a highlight off my screen. When it was mine, it goes from the others' screens too. */
export function removeMark(id: string) {
  const { marks, together, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (together && table?.book) broadcast({ type: 'unmark', book: table.book.id, id });
}

/** One person speaks for those who left: whoever opened the book, or else the first name. */
function speakerFor(asker: string): string | undefined {
  const state = get();
  const readers = [myId(), ...companions(state)]
    .filter((id) => id !== asker && !isBlocked(state, id))
    .sort();
  const holder = state.table?.holder ?? '';
  return readers.includes(holder) ? holder : readers[0];
}

/** Whoever is reading speaks for their own highlights. Nobody can put one in somebody else's name. */
const canSendMark = (person: string, { by }: Mark) =>
  by === person || !companions(get()).includes(by ?? '');

/** Gives a newcomer the highlights that were made while reading together. */
export function giveMarks(to: string, book: string) {
  const { marks, me } = get();
  const addsOthers = speakerFor(to) === myId();
  const given = marks.filter((mark) => {
    // From an earlier day, or made while I read alone. Those are private.
    if (mark.by === null) return false;
    return mark.by === me?.id || (addsOthers && canSendMark(to, mark));
  });
  if (given.length > 0) sendToRoom([to], { type: 'marks', book, marks: given });
}

/** When I sat down in the room's book and asked for its highlights. */
let askedAt = -Infinity;

export function askForMarks() {
  askedAt = performance.now();
  broadcast({ type: 'hello' });
}

export function receiveMarks(from: string, arrived: Mark[]) {
  const { marks, book } = get();
  // What other people marked before I came is only the answer to my question, and only from the one who speaks for them.
  const isAnswer = performance.now() - askedAt < 20_000 && from === speakerFor(myId());
  const known = new Set(marks.map(markKey));
  const counts = new Map<string | null, number>();
  for (const { by } of marks) counts.set(by, (counts.get(by) ?? 0) + 1);
  const fresh: Mark[] = [];
  for (const told of arrived) {
    if (told.by !== null && told.by !== from && !(isAnswer && canSendMark(from, told))) continue;
    const mark = { ...told, by: told.by ?? from };
    // My own from an earlier visit have no name here any more, but the others still know them by my name.
    const isKnown = known.has(markKey(mark)) || known.has(markKey({ ...mark, by: null }));
    const count = counts.get(mark.by) ?? 0;
    if (isKnown || count >= maxMarksPerPerson || mark.page >= (book?.pageCount ?? 0)) continue;
    known.add(markKey(mark));
    counts.set(mark.by, count + 1);
    fresh.push(mark);
  }
  // The ones I have already stay, however many arrive.
  setMarks([...marks, ...fresh.slice(0, Math.max(0, maxMarks - marks.length))]);
  // The reader looks at the words and not at the margin. Someone who is lost should not have to interrupt.
  const lost = fresh.length === 1 && fresh[0].mood === 'lost' && isMyTurn(get()) ? fresh[0] : null;
  if (lost)
    notifyReader(
      'lost',
      from,
      `doesn’t understand a line${lost.page === get().page ? '' : ` on page ${lost.page + 1}`}.`,
    );
}

const fingerTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function receiveFinger(from: string, finger: Finger | null) {
  clearTimeout(fingerTimers.get(from));
  const fingers = { ...get().fingers };
  delete fingers[from];
  if (finger) fingers[from] = finger;
  set({ fingers });
  if (!finger) return;
  fingerTimers.set(
    from,
    setTimeout(() => receiveFinger(from, null), finger.done ? 9000 : 4000),
  );
}
