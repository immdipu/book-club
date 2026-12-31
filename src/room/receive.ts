import { closeBook } from '../book/currentBook.ts';
import { cancelOpening } from '../book/openBook.ts';
import { get, set, showNotice } from '../state.ts';
import { receiveDeclined } from './control.ts';
import { sendToRoom } from './free4talk.ts';
import { giveMarks, receiveFinger, receiveMarks, receiveUnmark } from './highlights.ts';
import { pickInk } from './ink.ts';
import { newerPage, type Presence, type QuizNews, type RoomPage, type Table } from './messages.ts';
import { joinTable } from './opening.ts';
import { hasControl, isOwner, otherReaders, ownerOf } from './permissions.ts';
import { readMessage } from './readMessage.ts';
import { followRoom, receivePage } from './roomPage.ts';
import { receiveWant } from './sharedPages.ts';
import { getPresence, sendPresence, sendTable } from './table.ts';

// Both are set by src/quiz/quiz.ts.
let receiveQuizNews: (from: string, news: QuizNews) => void = () => {};
let welcomeToQuiz: (id: string) => void = () => {};

export function setQuizReceiver(receiver: typeof receiveQuizNews, welcome: typeof welcomeToQuiz) {
  receiveQuizNews = receiver;
  welcomeToQuiz = welcome;
}

export function receive(from: string, data: unknown) {
  const { me, table, book } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') return receiveHello(from);
  if (message.type === 'here') return receivePresence(from, message.here);
  if (message.type === 'table') return receiveTable(from, message.table);
  if (message.type === 'declined') return receiveDeclined(from);

  // All other messages are about the book on the table.
  if (message.book !== table?.book?.id) return;
  // The room can turn the page while the book is still opening here.
  if (message.type === 'page') {
    if (hasControl(get(), from)) receivePage(message.place);
    else earlyTurn = { from, place: message.place, at: performance.now() };
    return;
  }
  if (!book) return;
  switch (message.type) {
    case 'want':
      return receiveWant(from, message);
    case 'text':
    case 'picture':
      if (from === ownerOf(get()) && book.pages.kind === 'sent') book.pages.remote.receive(message);
      return;
    case 'quiz':
    case 'choice':
    case 'lookedUp':
      return receiveQuizNews(from, message);
  }

  // The rest changes what everyone sees or hears.
  if (!hasControl(get(), from)) return;
  switch (message.type) {
    case 'finger':
      return receiveFinger(from, message.finger);
    case 'marks':
      return receiveMarks(from, message.marks);
    case 'unmark':
      return receiveUnmark(message.id);
    case 'voice':
      // If this device leads the voice, listening.ts sees the new name and stops.
      set({ voice: message.voice, voiceBy: from });
  }
}

/**
 * A page turn by someone without control. They may have just got it: the owner's news about that can take longer than
 * their first page turn.
 */
let earlyTurn: { from: string; place: RoomPage; at: number } | null = null;

function useEarlyTurn() {
  if (!earlyTurn || !hasControl(get(), earlyTurn.from)) return;
  if (performance.now() - earlyTurn.at < 5000) receivePage(earlyTurn.place);
  earlyTurn = null;
}

/** An app says hello when it starts and when it has opened the book. */
function receiveHello(from: string) {
  sendToRoom([from], { type: 'here', here: getPresence() });
  const { book, table } = get();
  if (!book || !table?.book) return;
  if (isOwner(get())) giveMarks(from, table.book.id);
  welcomeToQuiz(from);
}

let isOwnerTold = false;

function receivePresence(from: string, presence: Presence) {
  const { others, table, areBarsShown } = get();
  const before = others[from];
  set({ others: { ...others, [from]: presence } });
  if (isOwner(get())) {
    if (presence.version !== table?.version) sendTable(from);
    // The bar shows it too, but not while the bars are hidden.
    const hasJustAsked = presence.wantsControl && !before?.wantsControl;
    if (hasJustAsked && !areBarsShown) showNotice('asks for control.', from);
    if (!isOwnerTold && otherReaders(get()).length > 0) {
      isOwnerTold = true;
      showNotice('You have control. Tap the faces to share it.');
    }
  } else if (from === ownerOf(get()) && presence.version > (table?.version ?? 0)) {
    // The newest table got lost. The owner sends it again to anyone with an old one.
    sendToRoom([from], { type: 'here', here: getPresence() });
  }
  const { me, ink } = get();
  if (me) set({ ink: pickInk(me.id, ink, get().others) });
  sendPresence();
}

/** The owner has left, and the book is theirs. If they come back, they send their table again. */
export function closeSharedBook() {
  const hadBook = get().table?.book;
  set({ table: null, wantsControl: false });
  cancelOpening();
  closeBook();
  if (hadBook) showNotice('The person who shared the book has left.');
}

/** The owner opened or closed a book, or changed who has control. */
function receiveTable(from: string, arrived: Table) {
  const { table, book } = get();
  if (from !== ownerOf(get())) return;
  if (table && arrived.version <= table.version) return;
  if (arrived.book?.id !== table?.book?.id) {
    earlyTurn = null;
    set({ table: arrived, wantsControl: false });
    cancelOpening();
    closeBook();
    if (arrived.book) void joinTable();
    sendPresence();
    return;
  }
  const hadControl = hasControl(get());
  // A page turn can be faster than the table.
  const place = table ? newerPage(table.place, arrived.place) : arrived.place;
  set({ table: { ...arrived, place } });
  if (book && hasControl(get()) !== hadControl) {
    set({ wantsControl: false });
    showNotice(
      hadControl ? 'You can only view now.' : 'You have control now. Everyone sees what you do.',
    );
  }
  followRoom();
  useEarlyTurn();
  sendPresence();
}
