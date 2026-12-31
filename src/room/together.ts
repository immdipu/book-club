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
import { readSetting, saveSetting } from '../book/library.ts';
import { get, set, showNotice, undoTime, useApp, type OpenBook, type State } from '../state.ts';
import { connectToRoom, sendToRoom, type Person } from './free4talk.ts';
import {
  firstInk,
  longestTitle,
  mainChapters,
  nameOfMark,
  newerTable,
  pickInk,
  readMessage,
  type Blocked,
  type Finger,
  type Here,
  type Mark,
  type Message,
  type Mood,
  type QuizNews,
  type SharedBook,
  type Table,
  type Voice,
} from './messages.ts';
import { PageSender, RemotePages } from './pageSharing.ts';
import {
  amBlocked,
  canJoin,
  companions,
  deciderOf,
  hostOf,
  isBlocked,
  isHandUp,
  isHost,
  isInCharge,
  isMyTurn,
  isOffering,
  mayChangeBook,
  mayTakeTurn,
  othersNeedMyPages,
  ownerOf,
  readerOf,
} from './who.ts';

let sender: PageSender | null = null;

/** Set while this person opens a book of their own. Until that is done, the room's book waits. */
let choosing: AbortSignal | null = null;

/** Whom I had stopped before my app started again. */
let stopped: Blocked = {};

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Stands for me until Free4Talk has said who I am. */
const noName = 'me';
const myId = () => get().me?.id ?? noName;

const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

// ---- Telling others ----

const tell = (message: Message, protocol: 'TCP' | 'UDP' = 'TCP') =>
  sendToRoom(otherIds(), message, protocol);

function whereIAm(): Here {
  const state = get();
  const { together, table, page, following, minimized, ink } = state;
  const book = together ? (table?.book?.id ?? null) : null;
  const offer = isOffering(state) ? state.book!.title.slice(0, longestTitle) : null;
  const known = { turn: table?.turn ?? 0, reader: table?.reader ?? null };
  return { book, page, following, handUp: isHandUp(state), offer, away: minimized, ink, ...known };
}

let lastTold = '';

function tellWhereIAm() {
  const here = whereIAm();
  const words = JSON.stringify(here);
  if (words === lastTold) return;
  lastTold = words;
  tell({ type: 'here', here });
}

const spoiledTurn = 1e14;

/**
 * What I knew before the newest turn, when that turn began, and who told me of it. Somebody else may be making a change
 * at the same moment.
 */
let stateBefore: State | null = null;
let turnedAt = 0;
let turnedBy: string | null = null;

function startTurn(by: string) {
  stateBefore = get();
  turnedAt = performance.now();
  turnedBy = by;
}

function setTable(change: Partial<Table>) {
  if (amBlocked(get())) return;
  startTurn(myId());
  const { table, page } = get();
  const start = { book: null, holder: myId(), reader: myId(), page, blocked: stopped };
  // Opening or closing a book counts more than passing the turn in the same moment.
  const step = change.book === undefined ? 1 : 2;
  const turn = (table?.turn ?? 0) + step;
  // Somebody has sent a number close to the highest there is. The count goes on far away from it, so the others notice.
  const isSpoiled = turn > spoiledTurn;
  const next: Table = {
    ...start,
    ...table,
    ...change,
    turn: isSpoiled ? Math.floor(Math.random() * 1e13) : turn,
  };
  set({ table: next });
  tell({ type: 'table', table: next });
}

/** Which table each person got from me last, and when. */
const sentTables = new Map<string, { turn: number; at: number }>();

function sendTable(to: string) {
  const { table } = get();
  if (!table) return;
  sentTables.set(to, { turn: table.turn, at: performance.now() });
  sendToRoom([to], { type: 'table', table });
}

/** A newcomer says where they are several times in a row. With many chapters a table is heavy, so one has to do. */
function sendTableOnce(to: string) {
  const sent = sentTables.get(to);
  const hasJustGotIt =
    sent !== undefined && sent.turn === get().table?.turn && performance.now() - sent.at < 1000;
  if (!hasJustGotIt) sendTable(to);
}

// ---- Sending the pages of my PDF ----

/** Which PDF I share now. My id is another one in every room, so this never counts anywhere else. */
const shareName = (shared: SharedBook) => `${shared.id} ${myId()}`;
const isMyShare = (shared: SharedBook) => readSetting('shared') === shareName(shared);

function startSending(shared: SharedBook, book: OpenBook) {
  stopSending();
  if (book.free || book.pages.kind !== 'here') return;
  saveSetting('shared', shareName(shared));
  const { pdf } = book.pages;
  sender = new PageSender(
    shared.id,
    {
      text: (page) => pdf.text(page),
      picture: (page, width, quality) => pdf.picture(page, width, quality),
    },
    (to, message) => sendToRoom(to, message),
  );
}

function stopSending() {
  if (sender) saveSetting('shared', '');
  sender?.close();
  sender = null;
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
  // What went wrong with the file before says nothing about this one.
  set({ notice: null });
  const book = await open(signal);
  if (book) await hearFromRoom(book.title, signal);
  let plan = book && !signal.aborted ? await planFor(book) : null;
  // Someone in charge may have come back while the question was open.
  if (plan === 'share' && !mayChangeBook(get())) plan = amBlocked(get()) ? 'alone' : 'ask';
  if (choosing === signal) choosing = null;

  if (!book || !plan) {
    if (book) closePages(book);
    goAlong();
    return;
  }
  if (plan === 'alone' || plan === 'ask') leaveTable();
  stopSending();
  showBook(book);
  // They can read it by themselves until someone answers.
  set({ offer: plan === 'ask' ? book.key : null });
  if (plan === 'join') joinWith(book);
  if (plan === 'share') putOnTable(book);
  tellWhereIAm();
}

/** Whoever has just arrived can be faster than the news of what the others are reading. */
async function hearFromRoom(title: string, signal: AbortSignal) {
  const isWaiting = () => {
    const { table, others } = get();
    return !table && !signal.aborted && otherIds().some((id) => !others[id] || others[id].turn > 0);
  };
  if (!isWaiting()) return;
  set({ opening: title });
  const end = performance.now() + 2000;
  while (isWaiting() && performance.now() < end)
    await new Promise((resolve) => setTimeout(resolve, 50));
  if (!signal.aborted) set({ opening: null });
}

/** What opening this book does to the room. Null means that it should not open after all. */
async function planFor(book: OpenBook): Promise<'join' | 'share' | 'ask' | 'alone' | null> {
  const state = get();
  const current = state.table?.book;
  if (!current || companions(state).length === 0) return amBlocked(state) ? 'alone' : 'share';
  if (current.key === book.key) {
    const someoneElseSharesIt = state.table!.holder !== myId() && canJoin(state);
    return book.free || someoneElseSharesIt ? 'join' : 'share';
  }
  return new Promise((resolve) => {
    set({
      swapQuestion: {
        title: book.title,
        current: current.title,
        canShare: mayChangeBook(state),
        canAsk: !mayChangeBook(state) && !amBlocked(state),
        canReadAlone: !othersNeedMyPages(state),
        answer: (choice) => {
          set({ swapQuestion: null });
          resolve(choice);
        },
      },
    });
  });
}

/** When I put my last book on the table. */
let openedAt = -Infinity;

/** Puts the book on my screen on the table, so the room reads it from the page I am on. */
function putOnTable(book: OpenBook) {
  const shared = shareable(book);
  startSending(shared, book);
  set({ together: true, following: true, leftBook: null, offer: null });
  invited.clear();
  openedAt = performance.now();
  setTable({ book: shared, holder: myId(), reader: myId(), page: get().page });
}

/** The room is free, or someone in charge said yes: my book goes on the table. */
export function openMyOffer() {
  const { book } = get();
  if (!book || !isOffering(get())) return;
  putOnTable(book);
  tellWhereIAm();
}

export function takeBackOffer() {
  set({ offer: null });
  tellWhereIAm();
}

/** Whom I told to open their book for everyone, and until when that counts. */
const invited = new Map<string, number>();

/** Somebody asked to open another book for everyone. */
export function answerOffer(id: string, yes: boolean) {
  const { others } = get();
  invited.delete(id);
  if (yes) {
    invited.set(id, performance.now() + 30_000);
    // From the shelf I go along to the book that I said yes to.
    set({ leftBook: null });
  }
  set({ others: { ...others, [id]: { ...others[id], offer: null } } });
  sendToRoom([id], { type: 'answer', yes });
}

function receiveAnswer(from: string, yes: boolean) {
  const state = get();
  if (!isOffering(state) || (!isInCharge(state, from) && deciderOf(state) !== from)) return;
  if (yes) {
    openMyOffer();
    return;
  }
  takeBackOffer();
  showNotice('wants to keep the book the room is reading.', from);
}

// ---- Joining the room's book ----

/** Sits down at the table with a book that is already on my screen. */
function joinWith(book: OpenBook) {
  const { table, me, library } = get();
  if (!table?.book) return;
  const saved = table.holder === me?.id ? undefined : library.find((one) => one.key === book.key);
  set({ together: true, following: true, leftBook: null, offer: null, ownPlace: saved?.page ?? 0 });
  setPage(table.page);
  // I closed the app and came back to the PDF that I share. No message can make my app send any other.
  if (!sender && isMyShare(table.book)) startSending(table.book, book);
  tellWhereIAm();
  // The answers bring the room's highlights.
  askedAt = performance.now();
  tell({ type: 'hello' });
}

/** Goes to the book the room is reading. */
export async function joinTable(): Promise<void> {
  const signal = newAttempt();
  await readShelf();
  const { table, library, me } = get();
  if (!table?.book || signal.aborted) return;
  if (!canJoin(get())) return closeEndedBook();
  const shared = table.book;

  let book: OpenBook | null = null;
  const isSaved =
    library.some((one) => one.key === shared.key) && (table.holder !== me?.id || isMyShare(shared));
  if (shared.free) book = await openFree(shared.free, signal);
  else if (isSaved) book = await openSaved(shared.key, signal);
  if (signal.aborted) return;

  if (get().table?.book?.id !== shared.id) {
    // The room went on to another book while this one was loading.
    if (book) closePages(book);
    return joinTable();
  }
  if (!book && (shared.free || table.holder === me?.id)) {
    // The room waits for a PDF that I don't share any more, or that this browser did not keep.
    if (!shared.free) setTable({ book: null });
    closeEndedBook();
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
  const { table, me, others, hands } = state;
  const hadTurn = isMyTurn(state);
  set({ together: false, handUp: null, fingers: {}, leftBook: table?.book?.id ?? null });
  if (!state.together || !table?.book) return;

  const readers = companions(state);
  const isMyPdf = table.holder === me?.id && table.book.free === null;
  // Someone I have not heard from yet may be reading.
  const isEmpty = readers.length === 0 && otherIds().every((id) => others[id]);
  if (isMyPdf || isEmpty) {
    stopSending();
    setTable({ book: null, holder: myId() });
  } else if (hadTurn && readers.length > 0) {
    const opener = readers.includes(table.holder)
      ? table.holder
      : readers.find((id) => !isBlocked(state, id));
    const next = hands.find((id) => readers.includes(id)) ?? opener;
    if (next) setTable({ reader: next });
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
    const hadTurn = isMyTurn(get());
    leaveTable();
    tellWhereIAm();
    const turn = get().table?.turn;
    showNotice('You read alone now.', undefined, () => {
      readTogether();
      // Unless somebody has given the turn to another person since.
      if (hadTurn && get().together && get().table?.turn === turn) takeTurn();
    });
  });
}

/** The owner of the room ends a book that somebody else opened. */
export function closeForEveryone() {
  const { together } = get();
  // The table keeps the holder's name. From this their app knows that it means their book.
  setTable({ book: null });
  if (together) closeBook();
  tellWhereIAm();
}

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
  tellWhereIAm();
  // The highlights of someone who has left cannot come back.
  if (!people.some((person) => person.id === id)) showNotice('is blocked.', id);
  // In the open list their row says it, and has the button that takes it back. A message would only cover other rows.
  else if (get().sheet !== 'people') showNotice('can only read along now.', id, () => unblock(id));
}

export function unblock(id: string) {
  set({ notice: null });
  const { [id]: _by, ...blocked } = get().table?.blocked ?? {};
  setTable({ blocked });
  tellWhereIAm();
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
function noticeBlocks(state: State, before: State) {
  if (
    state.table === before.table &&
    state.people === before.people &&
    state.marks === before.marks
  )
    return;
  clearBlocked(state);
  if (amBlocked(state) === amBlocked(before)) return;
  if (amBlocked(state)) {
    set({ handUp: null, offer: null });
    showNotice('You can only read along now.');
    return;
  }
  showNotice('You can take part again.');
  const mine = state.marks.filter((mark) => mark.by !== null && mark.by === state.me?.id);
  if (state.together && state.table?.book && mine.length > 0) {
    tell({ type: 'marks', book: state.table.book.id, marks: mine });
  }
}

/** Back from reading alone: to the room's book, or with my book when nobody else is reading. */
export function readTogether() {
  const state = get();
  const { book, table } = state;
  if (book?.pages.kind !== 'here') return;
  set({ notice: null });
  if (companions(state).length === 0 || !canJoin(state)) {
    if (mayChangeBook(state)) putOnTable(book);
    else if (!amBlocked(state)) set({ offer: book.key });
  } else if (table?.book?.key === book.key) joinWith(book);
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
  // Whoever is alone in the book takes the room along, so anyone who comes finds them there.
  const isAlone = get().together && companions(get()).length === 0;
  if (isMyTurn(get()) || isAlone) moveRoom(get().page);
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
  set({ sheet: null, notice: null });
  setTable({ reader: id });
  goToRoom();
}

export function takeTurn() {
  set({ following: true, handUp: null });
  setTable({ reader: myId(), page: get().page });
  tellWhereIAm();
}

export function toggleHand() {
  const state = get();
  set({ handUp: isHandUp(state) ? null : (state.table?.book?.id ?? null) });
  tellWhereIAm();
}

/** The turn has come to me. I go on from the page the room is on. */
function startMyTurn(table: Table) {
  const hasReaderLeft = table.reader !== myId();
  set({ handUp: null, following: true, barsShown: true });
  setPage(table.page);
  // The turn falls to me because I opened the book. Telling the others makes that official.
  if (hasReaderLeft) setTable({ reader: myId() });
  showNotice(
    hasReaderLeft ? 'The reader left. It’s your turn to read.' : 'It’s your turn to read.',
  );
}

/** After any news: the room is where its reader is, and I am there too when I follow. */
function keepUp(readerBefore: string | null) {
  const { table, others, me, together } = get();
  const reader = readerOf(get());
  if (!table?.book) return;
  if (reader === null) {
    // Whoever reads on alone, without anybody's turn, is where the room is. I start from there when I come in.
    const [first, ...more] = companions(get());
    if (!together && first !== undefined && more.length === 0 && !isBlocked(get(), first))
      moveRoom(others[first].page);
    return;
  }
  if (reader === me?.id) {
    if (readerBefore !== me.id) startMyTurn(table);
    return;
  }
  if (readerBefore === me?.id) showNotice('reads now.', reader);
  const here = others[reader];
  // Whoever just got the turn may have been on another page. That page counts only once they know about it.
  if (here?.book === table.book.id && here.turn === table.turn) moveRoom(here.page);
  if (!together) return;
  if (get().following) setPage(get().table!.page, true);
  else set({ following: isWithRoom() });
}

/** For a book sent by someone else: ask for the page on screen, then prepare the next one, or the one a quiz is about. */
export function watchPages() {
  const { book, page, quiz } = get();
  if (book?.pages.kind !== 'sent') return;
  const next = quiz ? quiz.question.page : page + 1;
  book.pages.remote.watch(...(next === page || next >= book.pageCount ? [page] : [page, next]));
}

function askForPagesNow() {
  const { book, together } = get();
  if (together && book?.pages.kind === 'sent') book.pages.remote.askNow();
}

// ---- Highlighting ----

const mostMarks = 1000;
/** From one person, so nobody can fill the list and keep everybody else's highlights out. */
const mostMarksEach = 150;
let lastFingerAt = 0;

/** Shows everyone the words under my finger while I hold them. */
export function showFinger(finger: Finger | null) {
  const { together, table } = get();
  if (!together || !table?.book || amBlocked(get())) return;
  const now = performance.now();
  if (finger && !finger.done && now - lastFingerAt < 70) return;
  lastFingerAt = now;
  const protocol = finger && !finger.done ? 'UDP' : 'TCP';
  tell({ type: 'finger', book: table.book.id, finger }, protocol);
}

/** Everyone hears the same sentence. It counts only from whoever has the turn. */
export function tellVoice(voice: Voice | null) {
  const { together, table } = get();
  if (together && table?.book) tell({ type: 'voice', book: table.book.id, voice });
}

// ---- The word quiz. How it goes is in src/reader/quizzing.ts. ----

let receiveQuizNews: (from: string, news: QuizNews) => void = () => {};
let welcomeToQuiz: (id: string) => void = () => {};

export function setQuizReceiver(receiver: typeof receiveQuizNews, welcome: typeof welcomeToQuiz) {
  receiveQuizNews = receiver;
  welcomeToQuiz = welcome;
}

export function tellQuiz(news: QuizNews, to = otherIds()) {
  const { together, table } = get();
  if (together && table?.book && !amBlocked(get()))
    sendToRoom(to, { ...news, book: table.book.id });
}

/** Keeps a highlight, or with a mood what I feel about these words. */
export function addMark(page: number, from: number, to: number, text: string, mood?: Mood) {
  const { me, marks, together, table } = get();
  // What I mark while I read alone or am blocked gets no name. It stays with me.
  const by = together && !amBlocked(get()) ? (me?.id ?? null) : null;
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
  if (together && table?.book) tell({ type: 'marks', book: table.book.id, marks: [mark] });
}

/** Takes a highlight off my screen. When it was mine, it goes from the others' screens too. */
export function removeMark(id: string) {
  const { marks, together, table } = get();
  setMarks(marks.filter((mark) => mark.id !== id));
  if (together && table?.book) tell({ type: 'unmark', book: table.book.id, id });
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
const mayTell = (person: string, { by }: Mark) =>
  by === person || !companions(get()).includes(by ?? '');

/** Gives a newcomer the highlights that were made while reading together. */
function giveMarks(to: string, book: string) {
  const { marks, me } = get();
  const addsOthers = speakerFor(to) === myId();
  const given = marks.filter((mark) => {
    // From an earlier day, or made while I read alone. Those are private.
    if (mark.by === null) return false;
    return mark.by === me?.id || (addsOthers && mayTell(to, mark));
  });
  if (given.length > 0) sendToRoom([to], { type: 'marks', book, marks: given });
}

/** When I sat down in the room's book and asked for its highlights. */
let askedAt = -Infinity;

function receiveMarks(from: string, arrived: Mark[]) {
  const { marks, book } = get();
  // What other people marked before I came is only the answer to my question, and only from the one who speaks for them.
  const isAnswer = performance.now() - askedAt < 20_000 && from === speakerFor(myId());
  const known = new Set(marks.map(nameOfMark));
  const counts = new Map<string | null, number>();
  for (const { by } of marks) counts.set(by, (counts.get(by) ?? 0) + 1);
  const fresh: Mark[] = [];
  for (const told of arrived) {
    if (told.by !== null && told.by !== from && !(isAnswer && mayTell(from, told))) continue;
    const mark = { ...told, by: told.by ?? from };
    // My own from an earlier visit have no name here any more, but the others still know them by my name.
    const isKnown = known.has(nameOfMark(mark)) || known.has(nameOfMark({ ...mark, by: null }));
    const count = counts.get(mark.by) ?? 0;
    if (isKnown || count >= mostMarksEach || mark.page >= (book?.pageCount ?? 0)) continue;
    known.add(nameOfMark(mark));
    counts.set(mark.by, count + 1);
    fresh.push(mark);
  }
  // The ones I have already stay, however many arrive.
  setMarks([...marks, ...fresh.slice(0, Math.max(0, mostMarks - marks.length))]);
  // The reader looks at the words and not at the margin. Someone who is lost should not have to interrupt.
  const lost = fresh.length === 1 && fresh[0].mood === 'lost' && isMyTurn(get()) ? fresh[0] : null;
  if (lost)
    tellReader(
      'lost',
      from,
      `doesn’t understand a line${lost.page === get().page ? '' : ` on page ${lost.page + 1}`}.`,
    );
}

// ---- Hearing from others ----

const toldReader = new Map<string, number>();

/** Nobody can fill the screen of whoever is reading. Each kind of news from one person comes up at most twice a minute. */
function tellReader(kind: 'lost' | 'hand' | 'offer', from: string, news: string) {
  const name = `${kind} ${from}`;
  if (performance.now() - (toldReader.get(name) ?? -Infinity) < 30_000) return;
  toldReader.set(name, performance.now());
  showNotice(news, from);
}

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

/** Whom I brought back to the room's book, and when. */
const overruled = new Map<string, number>();

/** They have a book or the turn, but nobody else accepts it. The host's next turn brings them back to the others. */
function overrule(from: string, turn: number, mayBeOnItsWay: boolean) {
  const { table } = get();
  if (!table || (ownerOf(get()) ?? deciderOf(get())) !== myId()) return;
  // Once is enough for an app that nobody has changed. Every time means a new turn, and turns that others make are lost.
  const isTooSoon = () => performance.now() - (overruled.get(from) ?? -Infinity) < 30_000;
  const speak = () => {
    const now = get().table;
    if (now?.turn !== table.turn || isTooSoon()) return;
    overruled.set(from, performance.now());
    set({ table: { ...now, turn } });
    setTable({});
  };
  // Perhaps somebody else has said yes, and I will hear of it in a moment.
  if (!mayBeOnItsWay && deciderOf(get()) === myId()) speak();
  else if (!isTooSoon()) setTimeout(speak, 2000);
}

function receiveTable(from: string, arrived: Table) {
  const { table } = get();
  // No real room is ever a million turns ahead of mine or behind. Someone has played with the numbers, so the host's counts.
  const isAbsurd = table !== null && Math.abs(arrived.turn - table.turn) > 1e6;
  const host = hostOf(get());
  const iAmHost = isHost(get());
  if (isAbsurd && host !== null && from !== host) {
    if (iAmHost) sendTableOnce(from);
    return;
  }
  // Somebody can tell each of us something else under one number. About the same book, the host's word counts then.
  const isHostsWord =
    from === host && arrived.turn === table?.turn && arrived.book?.id === table.book?.id;
  if (table && !isAbsurd && !isHostsWord && newerTable(table, arrived, ownerOf(get())) === table)
    return;
  if (table && !isAllowed(from, arrived, table)) return;
  // Only the host decides who is blocked. Others can neither add someone nor bring news of it.
  let { blocked } = arrived;
  if (iAmHost) blocked = table?.blocked ?? stopped;
  else if (table && from !== host) blocked = table.blocked;
  // A book never changes while it is on the table. Someone blocked cannot bring one to a person who has just come back.
  const isTheirs = isBlocked({ ...get(), table: { ...arrived, blocked } }, arrived.holder);
  const isSameBook = table !== null && table.book !== null && table.book.id === arrived.book?.id;
  let book = isSameBook ? table.book : arrived.book;
  if (isTheirs) book = null;
  takeTable(from, { ...arrived, book, blocked });
  const isRight =
    JSON.stringify(blocked) === JSON.stringify(arrived.blocked) && arrived.turn < spoiledTurn;
  if (!iAmHost || isRight) return;
  setTable({});
  tellWhereIAm();
}

/**
 * Anyone can change the app on their own device, so the rules count here too. When this was only news from somebody
 * else, it comes again from the person who made the change, as soon as they hear that I don't know it.
 */
function isAllowed(from: string, arrived: Table, table: Table): boolean {
  // Passing the turn adds one to the number, and a book adds two. With a higher one they knew of my newest turn.
  const age = performance.now() - turnedAt;
  const isSameMoment = (step: number) =>
    age < 5000 && arrived.turn <= (stateBefore?.table?.turn ?? 0) + step;
  if (arrived.book?.id === table.book?.id && arrived.holder === table.holder) {
    const mayPass = (state: State) => from === readerOf(state) || mayTakeTurn(state, from);
    if (mayPass(get()) || (isSameMoment(1) && mayPass(stateBefore!))) return true;
    if (arrived.reader !== from) return false;
    // They have just given the turn away themselves, and pressed "Undo".
    if (turnedBy === from && age < undoTime + 5000 && readerOf(stateBefore!) === from) return true;
    overrule(from, arrived.turn, true);
    return false;
  }
  // Nobody opens a book in somebody else's name.
  const isTheirOwn = arrived.holder === from;
  const isInvited = isTheirOwn && performance.now() < (invited.get(from) ?? -Infinity);
  // I have just opened a book, and nobody came along. Then the room is somewhere else.
  const iAmLost =
    get().me?.role !== 'OWNER' &&
    companions(get()).length === 0 &&
    performance.now() - openedAt < 10_000;
  if (
    !isInvited &&
    !iAmLost &&
    !mayChangeBook(isTheirOwn && isSameMoment(2) ? stateBefore! : get(), from)
  ) {
    if (isTheirOwn) overrule(from, arrived.turn, false);
    return false;
  }
  // The others trust my word, not theirs.
  if (isInvited) tell({ type: 'table', table: { ...arrived, blocked: table.blocked } });
  // The room goes on, so a yes that somebody else has not used does not count any more.
  if (!invited.delete(from)) invited.clear();
  return true;
}

function takeTable(from: string, arrived: Table) {
  const state = get();
  if (arrived.turn !== state.table?.turn) startTurn(from);
  const { table, page } = state;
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
  tellWhereIAm();
}

/** Someone closed the room's book or put another one on the table. */
function receiveBook(from: string, arrived: Table) {
  const { me, table, together, book, people, leftBook } = get();
  const isFromOwner = people.some((person) => person.id === from && person.role === 'OWNER');
  const meansMyBook = isFromOwner && arrived.holder === myId();
  if (!arrived.book && together && table && table.holder === myId() && !meansMyBook) {
    // They closed an older book before they heard of mine.
    set({ table: { ...table, turn: arrived.turn } });
    setTable({});
    return;
  }
  stopSending();
  set({ table: arrived, stopQuestion: null });
  // That question is about the book that is gone now. What I picked waits on my shelf.
  get().swapQuestion?.answer(null);
  if (book && book.key === arrived.book?.key && isOffering(get())) {
    // It is the very book I asked for.
    joinWith(book);
    return;
  }
  if (arrived.book) {
    const isAnother = arrived.book.key !== table?.book?.key;
    if (together && choosing) closeBook();
    // Whoever has just been blocked is told that, and sees the book.
    if (together && isAnother && !amBlocked(get()))
      showNotice('opened another book.', arrived.holder);
    if (together && !choosing) {
      // My old book stays on the screen until the new one is there.
      set({ together: false });
      void joinTable();
      return;
    }
    // The host is looking for a book on the shelf. Nobody pulls them away from there.
    const isLooking =
      me?.role === 'OWNER' && !together && table?.book && leftBook === table.book.id;
    if (isLooking) set({ leftBook: arrived.book.id });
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
    set({ together: false, fingers: {} });
    if (!amBlocked(get())) showNotice('stopped reading together. You can go on alone.', from);
  }
}

const isAheadOfMe = (here: Here) => here.turn > (get().table?.turn ?? 0);

function receiveHere(from: string, told: Here) {
  const { others, table, together, hands, me } = get();
  const here = isBlocked(get(), from) ? { ...told, handUp: false, offer: null } : told;
  const before = others[from];
  const readerBefore = readerOf(get());
  set({ others: { ...others, [from]: here } });
  // Someone who drops out for a moment keeps their place in the line.
  if (here.book !== null && here.handUp !== hands.includes(from)) {
    set({ hands: here.handUp ? [...hands, from] : hands.filter((id) => id !== from) });
  }
  const hasOtherReader =
    here.turn === table?.turn && here.reader !== null && here.reader !== table.reader;
  if (table && (here.turn < table.turn || hasOtherReader)) sendTableOnce(from);
  // They know a newer table. Usually it is on its way to me too. If it got lost, they send it when they hear where I am.
  if (isAheadOfMe(here)) {
    setTimeout(() => {
      if (!isAheadOfMe(here)) return;
      // I may not be able to take their word for it, but I can always take the host's.
      const host = hostOf(get());
      const asked = host === null || host === myId() ? [from] : [...new Set([from, host])];
      sendToRoom(asked, { type: 'here', here: whereIAm() });
    }, 2000);
  }

  const ink = pickInk(myId(), get().ink, get().others);
  if (ink !== get().ink) set({ ink });

  keepUp(readerBefore);
  if (together && here.book === table?.book?.id) {
    // The owner of the PDF knew this table, but opens the PDF again only now. Until then nobody heard what I asked for.
    if (from === table?.holder && before?.turn === here.turn && before.book !== here.book)
      askForPagesNow();
    // Without the bars I would not see the raised hand.
    if (here.handUp && !before?.handUp && isMyTurn(get()) && !get().barsShown)
      tellReader('hand', from, 'wants to read next.');
  }
  const isNewOffer = here.offer !== null && here.offer !== before?.offer;
  const isBarHidden = get().book !== null && !get().barsShown;
  if (isNewOffer && deciderOf(get()) === me?.id && isBarHidden)
    tellReader('offer', from, 'wants to open another book.');
  tellWhereIAm();
}

const hellos = new Map<string, number[]>();

/** An app says hello when it starts and when it joins a book. The answers are long, so nobody gets them without end. */
function isTooManyHellos(from: string): boolean {
  const lately = (hellos.get(from) ?? []).filter((at) => performance.now() - at < 20_000);
  if (lately.length >= 6) return true;
  hellos.set(from, [...lately, performance.now()]);
  return false;
}

function receive(from: string, data: unknown) {
  const { me, others, table, together, book, marks } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') {
    if (isTooManyHellos(from)) return;
    sendToRoom([from], { type: 'here', here: whereIAm() });
    // Whoever has just joined the book says hello again, but knows the table.
    if (others[from]?.book !== table?.book?.id) sendTable(from);
    if (together && table?.book) {
      giveMarks(from, table.book.id);
      welcomeToQuiz(from);
    }
    return;
  }
  if (message.type === 'here') return receiveHere(from, message.here);
  // Someone who is blocked still gets the pages. Whatever else their app says, however it says it, changes nothing.
  if (isBlocked(get(), from) && message.type !== 'want') return;
  // My app has just started again. Someone I had stopped is not the one to tell me what the room reads.
  if (!table && from in stopped && otherIds().some((id) => !(id in stopped))) return;
  if (message.type === 'table') return receiveTable(from, message.table);
  if (message.type === 'answer') return receiveAnswer(from, message.yes);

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
    case 'voice':
      if (from === readerOf(get())) set({ voice: message.voice });
      break;
    case 'quiz':
    case 'choice':
    case 'lookedUp':
      receiveQuizNews(from, message);
      break;
    case 'marks':
      receiveMarks(from, message.marks);
      break;
    case 'unmark': {
      // Only the host and whoever made a highlight can take it from my screen. My own notes from before stay.
      const isHostsWish = from === hostOf(get());
      setMarks(
        marks.filter(
          ({ id, by }) => id !== message.id || by === null || (by !== from && !isHostsWish),
        ),
      );
      break;
    }
  }
}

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
    sendToRoom(arrived, { type: 'here', here: whereIAm() });
    arrived.forEach(sendTable);
  }
  // The owner of the PDF is back, and I was waiting at the shelf or for the rest of a page.
  if (table && arrived.includes(table.holder)) {
    goAlong();
    askForPagesNow();
  }
  keepUp(readerOf(before));
  tellWhereIAm();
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
      stopped = blocked;
      set({ me, people: withMe(others, me), visit, ...seat });
      set({ ink: firstInk(me.id) });
      // A book opened before now still carries the stand-in name.
      if (get().table?.holder === noName) setTable({ holder: me.id, reader: me.id });
    },
    onPeople: receivePeople,
    onMinimized: (minimized) => {
      set({ minimized });
      tellWhereIAm();
    },
    onReady: () => {
      // Whatever I said before now may not have reached anyone.
      tell({ type: 'here', here: whereIAm() });
      tell({ type: 'hello' });
    },
    onMessage: receive,
  });
}
