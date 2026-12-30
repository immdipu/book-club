// Reading together: one book on the table, one person whose turn it is, and everyone else following.
import { closeBook, openFree, openSaved, setMarks, setPage, showBook } from '../reading.ts';
import { get, set, showNotice, type OpenBook, type State } from '../state.ts';
import { connectToRoom, sendToRoom, type Person } from './free4talk.ts';
import {
  currentReader,
  firstInk,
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

let sender: PageSender | null = null;

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// ---- Questions about the room ----

export const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

const isPresent = (id: string) => get().people.some((person) => person.id === id);

export function readerNow(): string | null {
  const { table, people } = get();
  return currentReader(
    table,
    people.map((person) => person.id),
  );
}

export const isMyTurn = () => get().together && readerNow() === get().me?.id;

/** Everybody else who has the room's book open. */
export function companions({ table, people, others, me }: State): string[] {
  const bookId = table?.book?.id;
  if (!bookId) return [];
  return people.map((person) => person.id).filter((id) => id !== me?.id && others[id]?.book === bookId);
}

/** Whoever is on the reader's page follows the reader, however they got there. */
function isWithReader(): boolean {
  const reader = readerNow();
  return reader === null || reader === get().me?.id || get().others[reader]?.page === get().page;
}

function mayChangeBook(): boolean {
  const { me, table } = get();
  if (!table?.book || !me) return true;
  const reader = readerNow();
  return reader === null || reader === me.id || table.holder === me.id || me.role === 'OWNER';
}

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
  const { table, me } = get();
  const id = me?.id ?? 'me';
  const next: Table = { book: null, holder: id, reader: id, ...table, ...change, turn: (table?.turn ?? 0) + 1 };
  set({ table: next });
  tell({ type: 'table', table: next });
}

// ---- Opening and closing ----

function shareable(book: OpenBook): SharedBook {
  return {
    id: newId(),
    key: book.key,
    title: book.title,
    author: book.author,
    pageCount: book.pageCount,
    width: book.width,
    height: book.height,
    free: book.free,
    chapters: book.free ? [] : book.chapters.slice(0, 400),
  };
}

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

/** Opens a book. When the room already reads another one, asks what to do. */
export async function startReading(open: () => Promise<OpenBook | null>) {
  const book = await open();
  if (!book) return;
  const { table, me } = get();
  const current = table?.book;
  const othersAreReading = current && Object.values(get().others).some((here) => here.book === current.id);

  if (current && current.key === book.key && othersAreReading) {
    showBook(book);
    joinWith(book);
    return;
  }
  if (current && othersAreReading) {
    const choice = await askAboutSwap(book.title, current.title);
    if (choice === null) {
      if (book.pages.kind === 'here') book.pages.pdf.close();
      return;
    }
    if (choice === 'me') {
      stopSending();
      set({ together: false, leftBook: current.id });
      showBook(book);
      tellWhereIAm();
      return;
    }
  }
  const shared = shareable(book);
  startSending(shared, book);
  showBook(book);
  set({ together: true, following: true, handUp: false, leftBook: null });
  setTable({ book: shared, holder: me?.id ?? 'me', reader: me?.id ?? 'me' });
  const { marks } = get();
  if (marks.length > 0) tell({ type: 'marks', book: shared.id, marks });
  tellWhereIAm();
}

function askAboutSwap(title: string, current: string): Promise<'everyone' | 'me' | null> {
  return new Promise((resolve) => {
    set({
      swapQuestion: {
        title,
        current,
        canSwap: mayChangeBook(),
        answer: (choice) => {
          set({ swapQuestion: null });
          resolve(choice);
        },
      },
    });
  });
}

/** Sits down at the table with a book this device already has open. */
function joinWith(book: OpenBook) {
  const { table, others, me } = get();
  if (!table?.book) return;
  const reader = readerNow();
  const readerPage = reader && reader !== me?.id ? others[reader]?.page : undefined;
  set({ together: true, following: true, handUp: false, leftBook: null });
  if (readerPage !== undefined) setPage(readerPage);
  const holderIsGone = !isPresent(table.holder) || table.holder === me?.id;
  if (book.pages.kind === 'here' && holderIsGone) {
    // This device has the same PDF, so it can take over sending the pages.
    if (table.holder !== me?.id) setTable({ holder: me?.id ?? 'me' });
    startSending(table.book, book);
  }
  tellWhereIAm();
  // The answers bring the room's highlights.
  tell({ type: 'hello' });
}

let joining = false;

/** A private PDF can only be read while its owner is here, unless this device has the same file. */
export function canJoin(state: State): boolean {
  const { table, people, library } = state;
  if (!table?.book) return false;
  const holderIsHere = people.some((person) => person.id === table.holder);
  return holderIsHere || table.book.free !== null || library.some((one) => one.key === table.book?.key);
}

/** The pages came from someone who is no longer here. */
export function isBookGone(state: State): boolean {
  const { table, people, book, together } = state;
  if (!together || book?.pages.kind !== 'sent' || !table) return false;
  return !people.some((person) => person.id === table.holder);
}

/** Goes to the book the room is reading. */
export async function joinTable() {
  const { table, library } = get();
  const shared = table?.book;
  if (!shared || joining || !canJoin(get())) return;
  joining = true;
  try {
    let book: OpenBook | null;
    const isSaved = library.some((one) => one.key === shared.key);
    if (shared.free) book = await openFree(shared.free);
    else if (isSaved) book = await openSaved(shared.key);
    else book = null;

    if (!book) {
      if (shared.free) return;
      if (shared.key && table.holder === get().me?.id) {
        // I had this book open before, but this browser did not keep the file.
        setTable({ book: null });
        return;
      }
      const remote = new RemotePages(shared.id, (message) => {
        const holder = get().table?.holder;
        if (holder) sendToRoom([holder], message);
      });
      book = { ...shared, pages: { kind: 'sent', remote } };
    }
    if (get().table?.book?.id !== shared.id) return;
    const reader = readerNow();
    const startPage = reader ? get().others[reader]?.page : undefined;
    const marks = get().marks;
    const wasTogether = get().together;
    showBook(book, startPage);
    if (wasTogether) set({ marks });
    joinWith(book);
  } finally {
    joining = false;
  }
}

/** The others read pages that come from this device, so without me their book closes too. */
function othersNeedMyPages(): boolean {
  const { table, me, together } = get();
  return together && table?.holder === me?.id && table?.book?.free === null && companions(get()).length > 0;
}

function askBeforeStopping(stop: () => void) {
  if (othersNeedMyPages()) set({ stopQuestion: stop, sheet: null });
  else stop();
}

/** I get up from the table. The others keep reading if they can. */
function leaveTable() {
  const { table, me, others } = get();
  const readers = companions(get());
  const isMyPdf = table?.holder === me?.id && table?.book?.free === null;
  // Someone I have not heard from yet may be reading.
  const isEmpty = readers.length === 0 && otherIds().every((id) => others[id]);
  if (isMyPdf || isEmpty) {
    stopSending();
    setTable({ book: null });
  } else if (readerNow() === me?.id) {
    setTable({ reader: readers[0] });
  }
}

/** Back to the books. */
export function leaveBook() {
  askBeforeStopping(() => {
    const { table, together } = get();
    closeBook();
    set({ leftBook: table?.book?.id ?? null, handUp: false });
    if (together) leaveTable();
    tellWhereIAm();
  });
}

/** Keep reading this book, but only on my own screen. */
export function readAlone() {
  askBeforeStopping(() => {
    set({ together: false, leftBook: get().table?.book?.id ?? null, handUp: false, fingers: {} });
    leaveTable();
    tellWhereIAm();
  });
}

/** Back from reading alone: to the room's book, or with my book when the room has none. */
export function readTogether() {
  const { book, table, me } = get();
  if (!book || book.pages.kind !== 'here') return;
  if (table?.book) {
    if (table.book.key === book.key) joinWith(book);
    else void joinTable();
    return;
  }
  const shared = shareable(book);
  startSending(shared, book);
  set({ together: true, following: true, leftBook: null });
  setTable({ book: shared, holder: me?.id ?? 'me', reader: me?.id ?? 'me' });
  tellWhereIAm();
}

// ---- Turning pages and taking turns ----

/** This person moved to a page themselves. */
export function turnTo(page: number) {
  if (page === get().page) return;
  setPage(page);
  if (get().together) set({ following: isWithReader() });
  watchPages();
  tellWhereIAm();
}

export function followReader() {
  const reader = readerNow();
  const readerPage = reader ? get().others[reader]?.page : undefined;
  set({ following: true });
  if (readerPage !== undefined) setPage(readerPage);
  watchPages();
  tellWhereIAm();
}

export function passTo(id: string) {
  setTable({ reader: id });
  set({ following: true, sheet: null });
  tellWhereIAm();
}

export function takeTurn() {
  const { me } = get();
  if (!me) return;
  set({ following: true, handUp: false });
  setTable({ reader: me.id });
  tellWhereIAm();
}

export function mayTakeTurn(): boolean {
  const { me, table } = get();
  return readerNow() === null || table?.holder === me?.id || me?.role === 'OWNER';
}

export function toggleHand() {
  set({ handUp: !get().handUp });
  tellWhereIAm();
}

/** For a book sent by someone else: ask for the page on screen, then prepare the next one. */
export function watchPages() {
  const { book, page } = get();
  if (book?.pages.kind !== 'sent') return;
  book.pages.remote.watch(page, page + 1 < book.pageCount ? page + 1 : null);
}

// ---- Highlighting ----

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

export function removeMark(id: string) {
  const { marks, together, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (together && table?.book) tell({ type: 'unmark', book: table.book.id, id });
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
  const { table, me, together, leftBook, book } = get();
  const next = newerTable(table, arrived);
  if (next === table) return;
  const reader = readerNow();
  set({ table: next });
  const isNewBook = next.book?.id !== table?.book?.id;

  if (isNewBook) {
    stopSending();
    if (!next.book) {
      if (!together) return;
      if (book?.pages.kind === 'sent') {
        closeBook();
        showNotice('closed the book.', from);
      } else {
        set({ together: false, handUp: false, fingers: {} });
        showNotice('stopped reading together. You can go on alone.', from);
      }
      tellWhereIAm();
      return;
    }
    const isReadingAlone = book !== null && !together;
    if (isReadingAlone || next.book.id === leftBook) return;
    if (together) set({ together: false });
    void joinTable();
    return;
  }
  const readerAfter = readerNow();
  if (together && readerAfter !== reader) {
    if (readerAfter === me?.id) {
      set({ handUp: false, following: true, barsShown: true });
      showNotice('It’s your turn to read.');
    }
    if (get().following) followReader();
  }
  if (together && table && next.holder !== table.holder && book?.pages.kind === 'sent') book.pages.remote.askNow();
  tellWhereIAm();
}

function receiveHere(from: string, here: Here) {
  const { others, table, together, following } = get();
  const before = others[from];
  set({ others: { ...others, [from]: here } });
  if (here.turn < (table?.turn ?? 0) && table) sendToRoom([from], { type: 'table', table });

  const ink = pickInk(get().me?.id ?? '', get().ink, get().others);
  if (ink !== get().ink) set({ ink });

  const isInMyBook = together && here.book === table?.book?.id;
  if (isInMyBook && readerNow() === from && here.page !== get().page) {
    if (following) {
      setPage(here.page);
      watchPages();
    }
  }
  if (isInMyBook && isWithReader()) set({ following: true });
  // Without the bars I would not see the raised hand.
  if (isInMyBook && here.handUp && !before?.handUp && isMyTurn() && !get().barsShown) {
    showNotice('wants to read next.', from);
  }
  tellWhereIAm();
}

function receive(from: string, data: unknown) {
  const { me, table, together } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') {
    sendToRoom([from], { type: 'here', here: whereIAm() });
    if (table) sendToRoom([from], { type: 'table', table });
    const keeper = table && isPresent(table.holder) ? table.holder : [...otherIds(), me?.id ?? ''].sort()[0];
    if (table?.book && together && keeper === me?.id && get().marks.length > 0) {
      sendToRoom([from], { type: 'marks', book: table.book.id, marks: get().marks });
    }
    return;
  }
  if (message.type === 'here') return receiveHere(from, message.here);
  if (message.type === 'table') return receiveTable(from, message.table);

  // Everything else is about the book on the table.
  if (!together || message.book !== table?.book?.id) return;
  const { book, marks } = get();
  switch (message.type) {
    case 'want':
      sender?.asked(from, message.page, message.soon);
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
      const fresh = message.marks.filter((mark) => !known.has(mark.id));
      if (fresh.length > 0) setMarks([...marks, ...fresh].slice(-1000));
      break;
    }
    case 'unmark':
      setMarks(marks.filter((mark) => mark.id !== message.id));
      break;
  }
}

function receivePeople(people: Person[]) {
  const before = get().people.map((person) => person.id);
  const readerBefore = readerNow();
  const present = new Set(people.map((person) => person.id));
  const others = Object.fromEntries(Object.entries(get().others).filter(([id]) => present.has(id)));
  const fingers = Object.fromEntries(Object.entries(get().fingers).filter(([id]) => present.has(id)));
  set({ people, others, fingers });

  const { me, table, together, book } = get();
  const arrived = people.map((person) => person.id).filter((id) => id !== me?.id && !before.includes(id));
  if (arrived.length > 0) {
    sendToRoom(arrived, { type: 'here', here: whereIAm() });
    if (table) sendToRoom(arrived, { type: 'table', table });
  }
  if (!table?.book) return;
  if (!together) {
    // The owner of the book came back while I was waiting at the shelf.
    if (!book && arrived.includes(table.holder) && table.book.id !== get().leftBook) void joinTable();
    return;
  }
  if (arrived.includes(table.holder) && book?.pages.kind === 'sent') book.pages.remote.askNow();

  const readerAfter = readerNow();
  if (readerBefore && readerBefore !== readerAfter && readerAfter === me?.id) {
    showNotice('The reader left. It’s your turn to read.');
  }
  // The person who opened the PDF left, and this device has the same file: keep the pages coming.
  if (!present.has(table.holder) && book?.pages.kind === 'here' && !book.free) joinWith(book);
}

export function startRoom() {
  connectToRoom({
    onMe: (me) => {
      const isFirst = get().me === null;
      set({ me });
      if (isFirst) set({ ink: firstInk(me.id) });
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
