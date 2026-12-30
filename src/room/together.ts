// Reading together: one book on the table, one person whose turn it is, and everyone else following.
import {
  cancelOpening,
  closeBook,
  closePages,
  newAttempt,
  openFree,
  openSaved,
  readShelf,
  setMarks,
  setPage,
  showBook,
} from '../reading.ts';
import { get, set, showNotice, type OpenBook } from '../state.ts';
import { connectToRoom, sendToRoom, type Person } from './free4talk.ts';
import {
  firstInk,
  longestTitle,
  mainChapters,
  newerTable,
  pickInk,
  readMessage,
  type Finger,
  type Here,
  type Mark,
  type Message,
  type SharedBook,
  type Table,
} from './messages.ts';
import { PageSender, RemotePages } from './pageSharing.ts';
import { canJoin, companions, isMyTurn, mayChangeBook, othersNeedMyPages, readerOf } from './who.ts';

let sender: PageSender | null = null;

/** Set while this person opens a book of their own. Until that is done, the room's book waits. */
let choosing: AbortSignal | null = null;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Stands for me until Free4Talk has said who I am. */
const noName = 'me';
const myId = () => get().me?.id ?? noName;

const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

const isPresent = (id: string) => get().people.some((person) => person.id === id);

// ---- Telling others ----

const tell = (message: Message, protocol: 'TCP' | 'UDP' = 'TCP') => sendToRoom(otherIds(), message, protocol);

function whereIAm(): Here {
  const { together, table, page, following, handUp, ink } = get();
  return { book: together ? (table?.book?.id ?? null) : null, page, following, handUp, ink, turn: table?.turn ?? 0 };
}

let lastTold = '';

function tellWhereIAm() {
  const here = whereIAm();
  const words = JSON.stringify(here);
  if (words === lastTold) return;
  lastTold = words;
  tell({ type: 'here', here });
}

function setTable(change: Partial<Table>) {
  const { table, page } = get();
  const next: Table = { book: null, holder: myId(), reader: myId(), page, ...table, ...change, turn: (table?.turn ?? 0) + 1 };
  set({ table: next });
  tell({ type: 'table', table: next });
}

// ---- Sending the pages of my PDF ----

function startSending(shared: SharedBook, book: OpenBook) {
  stopSending();
  if (book.free || book.pages.kind !== 'here') return;
  const { pdf } = book.pages;
  sender = new PageSender(
    shared.id,
    { text: (page) => pdf.text(page), picture: (page, width, quality) => pdf.picture(page, width, quality) },
    (to, message) => sendToRoom(to, message),
    isPresent,
  );
}

function stopSending() {
  sender?.close();
  sender = null;
}

/** When the person who sent the pages is gone, a device with the same PDF goes on. */
function offerPages(book: OpenBook) {
  const { table, me } = get();
  if (!table?.book || book.free || book.pages.kind !== 'here') return;
  if (table.holder !== me?.id) {
    if (isPresent(table.holder)) return;
    setTable({ holder: myId() });
  }
  if (!sender) startSending(table.book, book);
}

// ---- Opening a book ----

function shareable(book: OpenBook): SharedBook {
  return {
    id: newId(),
    key: book.key,
    title: book.title.slice(0, longestTitle),
    pageCount: book.pageCount,
    width: book.width,
    height: book.height,
    free: book.free,
    chapters: book.free ? [] : mainChapters(book.chapters),
  };
}

/** Opens a book this person picked. When the room already reads another one, asks what to do. */
export async function startReading(open: (signal: AbortSignal) => Promise<OpenBook | null>) {
  const signal = newAttempt();
  choosing = signal;
  const book = await open(signal);
  const plan = book && (await planFor(book));
  if (choosing === signal) choosing = null;

  if (!book || !plan) {
    if (book) closePages(book);
    goAlong();
    return;
  }
  if (plan === 'alone') leaveTable();
  stopSending();
  showBook(book);
  if (plan === 'join') joinWith(book);
  if (plan === 'share') putOnTable(book);
  tellWhereIAm();
}

/** What opening this book does to the room. Null means that it should not open after all. */
async function planFor(book: OpenBook): Promise<'join' | 'share' | 'alone' | null> {
  const state = get();
  const current = state.table?.book;
  if (!current || companions(state).length === 0) return 'share';
  if (current.key === book.key) return 'join';
  return new Promise((resolve) => {
    set({
      swapQuestion: {
        title: book.title,
        current: current.title,
        canShare: mayChangeBook(state),
        canReadAlone: !othersNeedMyPages(state),
        answer: (choice) => {
          set({ swapQuestion: null });
          resolve(choice);
        },
      },
    });
  });
}

/** Puts the book on my screen on the table, so the room reads it from the page I am on. */
function putOnTable(book: OpenBook) {
  const shared = shareable(book);
  startSending(shared, book);
  set({ together: true, following: true, handUp: false, leftBook: null });
  setTable({ book: shared, holder: myId(), reader: myId(), page: get().page });
}

// ---- Joining the room's book ----

/** Sits down at the table with a book that is already on my screen. */
function joinWith(book: OpenBook) {
  const { table, me } = get();
  if (!table?.book) return;
  set({ together: true, following: true, handUp: false, leftBook: null, isGuest: table.holder !== me?.id });
  setPage(table.page);
  offerPages(book);
  tellWhereIAm();
  // The answers bring the room's highlights.
  tell({ type: 'hello' });
}

/** Goes to the book the room is reading. */
export async function joinTable(): Promise<void> {
  const signal = newAttempt();
  await readShelf();
  const { table, library, me } = get();
  if (!table?.book || signal.aborted || !canJoin(get())) return;
  const shared = table.book;

  let book: OpenBook | null = null;
  const isSaved = library.some((one) => one.key === shared.key);
  if (shared.free) book = await openFree(shared.free, signal);
  else if (isSaved) book = await openSaved(shared.key, signal);
  if (signal.aborted) return;

  if (get().table?.book?.id !== shared.id) {
    // The room went on to another book while this one was loading.
    if (book) closePages(book);
    return joinTable();
  }
  if (!book && shared.free) {
    closeEndedBook();
    return;
  }
  if (!book && table.holder === me?.id) {
    // I had this PDF open before, but this browser did not keep the file.
    setTable({ book: null });
    return;
  }
  book ??= sentBook(shared);
  showBook(book, get().table?.page);
  joinWith(book);
}

function sentBook(shared: SharedBook): OpenBook {
  const remote = new RemotePages(shared.id, (message) => {
    const holder = get().table?.holder;
    if (holder) sendToRoom([holder], message);
  });
  return { ...shared, pages: { kind: 'sent', remote } };
}

/** Goes along when the room opens a book, unless this person chose to do something else. */
function goAlong() {
  const { table, book, leftBook } = get();
  if (choosing || book || !table?.book || table.book.id === leftBook) return;
  void joinTable();
}

/** Pages that others sent me end when the room goes on to its next book. */
function closeEndedBook() {
  const { book, together } = get();
  if (book?.pages.kind === 'sent' && !together) closeBook();
}

/** This person does not want to wait for a book to open. */
export function stopOpening() {
  cancelOpening();
  if (choosing) return;
  // It was the room's book. They can still join it later, from the shelf.
  set({ leftBook: get().table?.book?.id ?? null });
  closeEndedBook();
}

// ---- Leaving ----

function askBeforeStopping(stop: () => void) {
  if (othersNeedMyPages(get())) set({ stopQuestion: stop, sheet: null });
  else stop();
}

/** I get up from the table. The others keep reading if they can. */
function leaveTable() {
  const state = get();
  const { table, me, others } = state;
  const hadTurn = isMyTurn(state);
  set({ together: false, handUp: false, fingers: {}, leftBook: table?.book?.id ?? null });
  if (!state.together || !table?.book) return;

  const readers = companions(state);
  const isMyPdf = table.holder === me?.id && table.book.free === null;
  // Someone I have not heard from yet may be reading.
  const isEmpty = readers.length === 0 && otherIds().every((id) => others[id]);
  if (isMyPdf || isEmpty) {
    stopSending();
    setTable({ book: null });
  } else if (hadTurn && readers.length > 0) {
    const opener = readers.includes(table.holder) ? table.holder : readers[0];
    setTable({ reader: readers.find((id) => others[id].handUp) ?? opener });
  }
}

/** Back to the books. */
export function leaveBook() {
  askBeforeStopping(() => {
    leaveTable();
    closeBook();
    tellWhereIAm();
  });
}

/** Keep reading this book, but only on my own screen. */
export function readAlone() {
  askBeforeStopping(() => {
    leaveTable();
    tellWhereIAm();
  });
}

/** Back from reading alone: to the room's book, or with my book when nobody else is reading. */
export function readTogether() {
  const state = get();
  const { book, table } = state;
  if (book?.pages.kind !== 'here') return;
  if (companions(state).length === 0) putOnTable(book);
  else if (table?.book?.key === book.key) joinWith(book);
  else void joinTable();
  tellWhereIAm();
}

// ---- Turning pages and taking turns ----

/** On the room's page means with the room, however this person got there. */
function isWithRoom(): boolean {
  const state = get();
  return readerOf(state) === null || isMyTurn(state) || state.table?.page === state.page;
}

function moveRoom(page: number) {
  const { table } = get();
  if (table && table.page !== page) set({ table: { ...table, page } });
}

/** This person moved to a page themselves. */
export function turnTo(page: number) {
  if (page === get().page) return;
  setPage(page);
  if (isMyTurn(get())) moveRoom(get().page);
  if (get().together) set({ following: isWithRoom() });
  tellWhereIAm();
}

/** Back to the page the room is on. */
export function goToRoom() {
  const { table, page } = get();
  set({ following: true });
  setPage(table?.page ?? page);
  tellWhereIAm();
}

export function passTo(id: string) {
  set({ sheet: null });
  setTable({ reader: id });
  goToRoom();
}

export function takeTurn() {
  set({ following: true, handUp: false });
  setTable({ reader: myId(), page: get().page });
  tellWhereIAm();
}

export function toggleHand() {
  set({ handUp: !get().handUp });
  tellWhereIAm();
}

/** The turn has come to me. I go on from the page the room is on. */
function startMyTurn(table: Table) {
  const hasReaderLeft = table.reader !== myId();
  set({ handUp: false, following: true, barsShown: true });
  setPage(table.page);
  // The turn falls to me because I opened the book. Telling the others makes that official.
  if (hasReaderLeft) setTable({ reader: myId() });
  showNotice(hasReaderLeft ? 'The reader left. It’s your turn to read.' : 'It’s your turn to read.');
}

/** After any news: the room is where its reader is, and I am there too when I follow. */
function keepUp(readerBefore: string | null) {
  const { table, others, me, together } = get();
  const reader = readerOf(get());
  if (!table?.book || reader === null) return;
  if (reader === me?.id) {
    if (readerBefore !== me.id) startMyTurn(table);
    return;
  }
  const here = others[reader];
  // Whoever just got the turn may have been on another page. That page counts only once they know about it.
  if (here?.book === table.book.id && here.turn === table.turn) moveRoom(here.page);
  if (!together) return;
  if (get().following) setPage(get().table!.page);
  set({ following: isWithRoom() });
}

/** For a book sent by someone else: ask for the page on screen, then prepare the next one. */
export function watchPages() {
  const { book, page } = get();
  if (book?.pages.kind !== 'sent') return;
  const isLast = page + 1 === book.pageCount;
  book.pages.remote.watch(...(isLast ? [page] : [page, page + 1]));
}

function askForPagesNow() {
  const { book, together } = get();
  if (together && book?.pages.kind === 'sent') book.pages.remote.askNow();
}

// ---- Highlighting ----

const mostMarks = 1000;
let lastFingerAt = 0;

/** Shows everyone the words under my finger while I hold them. */
export function showFinger(finger: Finger | null) {
  const { together, table } = get();
  if (!together || !table?.book) return;
  const now = performance.now();
  if (finger && !finger.done && now - lastFingerAt < 70) return;
  lastFingerAt = now;
  const protocol = finger && !finger.done ? 'UDP' : 'TCP';
  tell({ type: 'finger', book: table.book.id, finger }, protocol);
}

export function addMark(page: number, from: number, to: number, text: string) {
  const { me, ink, marks, together, table } = get();
  const mark: Mark = { id: newId(), page, from, to, ink, by: me?.id ?? null, text: text.slice(0, 1900) };
  setMarks([...marks, mark]);
  if (together && table?.book) tell({ type: 'marks', book: table.book.id, marks: [mark] });
}

/** Takes a highlight off my screen. When it was mine, it goes from the others' screens too. */
export function removeMark(id: string) {
  const { marks, together, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (together && table?.book) tell({ type: 'unmark', book: table.book.id, id });
}

/** One person gives a newcomer the room's highlights: whoever opened the book, or else the first name. */
function answersFor(asker: string): boolean {
  const state = get();
  const readers = [myId(), ...companions(state)].filter((id) => id !== asker).sort();
  const holder = state.table?.holder ?? '';
  return state.together && (readers.includes(holder) ? holder : readers[0]) === myId();
}

// ---- Hearing from others ----

const fingerTimers = new Map<string, ReturnType<typeof setTimeout>>();

function receiveFinger(from: string, finger: Finger | null) {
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

function receiveTable(from: string, arrived: Table) {
  const state = get();
  const { table, page } = state;
  if (table && newerTable(table, arrived) === table) return;
  if (arrived.book?.id !== table?.book?.id) {
    receiveBook(from, arrived);
    tellWhereIAm();
    return;
  }
  const readerBefore = readerOf(state);
  set({ table: arrived });
  // While I read, nobody knows the room's page better than I do.
  if (isMyTurn(state) && isMyTurn(get())) moveRoom(page);
  keepUp(readerBefore);
  if (arrived.holder !== table?.holder) askForPagesNow();
  tellWhereIAm();
}

/** Someone closed the room's book or put another one on the table. */
function receiveBook(from: string, arrived: Table) {
  const { table, together, book } = get();
  if (!arrived.book && together && table && table.holder === myId()) {
    // They closed an older book before they heard of mine.
    set({ table: { ...table, turn: arrived.turn } });
    setTable({});
    return;
  }
  stopSending();
  set({ table: arrived, stopQuestion: null });
  if (arrived.book) {
    if (together && !choosing) {
      // My old book stays on the screen until the new one is there.
      set({ together: false });
      void joinTable();
      return;
    }
    if (together) closeBook();
    goAlong();
    return;
  }
  // The book that is closed now may still be opening here, with my old one behind it. Then I go to the shelf too.
  const wasOnMyWay = !choosing && get().opening !== null;
  if (!choosing) cancelOpening();
  if (!together && !(wasOnMyWay && book)) return;
  if (wasOnMyWay || book?.pages.kind === 'sent') {
    closeBook();
    showNotice('closed the book.', from);
  } else {
    set({ together: false, handUp: false, fingers: {} });
    showNotice('stopped reading together. You can go on alone.', from);
  }
}

function receiveHere(from: string, here: Here) {
  const { others, table, together } = get();
  const before = others[from];
  const readerBefore = readerOf(get());
  set({ others: { ...others, [from]: here } });
  if (table && here.turn < table.turn) sendToRoom([from], { type: 'table', table });

  const ink = pickInk(myId(), get().ink, get().others);
  if (ink !== get().ink) set({ ink });

  keepUp(readerBefore);
  if (together && here.book === table?.book?.id) {
    // The owner of the PDF is back with it.
    if (from === table?.holder && before?.book !== here.book) askForPagesNow();
    // Without the bars I would not see the raised hand.
    if (here.handUp && !before?.handUp && isMyTurn(get()) && !get().barsShown) showNotice('wants to read next.', from);
  }
  tellWhereIAm();
}

function receive(from: string, data: unknown) {
  const { me, table, together, book, marks } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') {
    sendToRoom([from], { type: 'here', here: whereIAm() });
    if (table) sendToRoom([from], { type: 'table', table });
    if (table?.book && marks.length > 0 && answersFor(from)) sendToRoom([from], { type: 'marks', book: table.book.id, marks });
    return;
  }
  if (message.type === 'here') return receiveHere(from, message.here);
  if (message.type === 'table') return receiveTable(from, message.table);

  // Everything else is about the book on the table.
  if (!together || message.book !== table?.book?.id) return;
  switch (message.type) {
    case 'want':
      sender?.asked(from, message);
      break;
    case 'text':
    case 'picture':
      if (from === table.holder && book?.pages.kind === 'sent') book.pages.remote.receive(message);
      break;
    case 'finger':
      receiveFinger(from, message.finger);
      break;
    case 'marks': {
      const known = new Set(marks.map((mark) => mark.id));
      const fresh = message.marks.filter((mark) => !known.has(mark.id)).map((mark) => ({ ...mark, by: mark.by ?? from }));
      // The ones I have already stay, however many arrive.
      if (fresh.length > 0) setMarks([...marks, ...fresh.slice(0, Math.max(0, mostMarks - marks.length))]);
      break;
    }
    case 'unmark':
      // Only whoever made a highlight can take it from my screen.
      setMarks(marks.filter((mark) => mark.id !== message.id || mark.by !== from));
      break;
  }
}

function receivePeople(people: Person[]) {
  const before = get();
  const known = new Set(before.people.map((person) => person.id));
  const present = new Set(people.map((person) => person.id));
  const stillHere = <Value>(all: Record<string, Value>) =>
    Object.fromEntries(Object.entries(all).filter(([id]) => present.has(id)));
  set({ people, others: stillHere(before.others), fingers: stillHere(before.fingers) });

  const { me, table, together, book } = get();
  const arrived = [...present].filter((id) => id !== me?.id && !known.has(id));
  if (arrived.length > 0) {
    sendToRoom(arrived, { type: 'here', here: whereIAm() });
    if (table) sendToRoom(arrived, { type: 'table', table });
  }
  // The owner of the PDF came back while I was waiting at the shelf.
  if (table && arrived.includes(table.holder)) goAlong();
  if (together && book) offerPages(book);
  keepUp(readerOf(before));
  tellWhereIAm();
}

export function startRoom() {
  connectToRoom({
    onMe: (me) => {
      const isFirst = get().me === null;
      set({ me });
      if (!isFirst) return;
      set({ ink: firstInk(me.id) });
      // A book opened before now still carries the stand-in name.
      if (get().table?.holder === noName) setTable({ holder: me.id, reader: me.id });
    },
    onPeople: receivePeople,
    onMinimized: (minimized) => set({ minimized }),
    onReady: () => {
      set({ roomReady: true });
      tell({ type: 'hello' });
    },
    onMessage: receive,
  });
}
