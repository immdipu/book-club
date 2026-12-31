import { get, set } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import { giveMarks, receiveFinger, receiveMarks, receiveUnmark } from './highlights.ts';
import { pickInk } from './ink.ts';
import type { Presence, QuizNews } from './messages.ts';
import { notifyReader } from './notifyReader.ts';
import { receiveAnswer } from './offers.ts';
import { deciderOf, hostOf, isBlocked, isMyTurn, readerOf } from './permissions.ts';
import { readMessage } from './readMessage.ts';
import { receiveTable } from './receiveTable.ts';
import { askForPagesNow, receiveWant } from './sharedPages.ts';
import {
  getBlocked,
  getPresence,
  myId,
  otherIds,
  sendPresence,
  sendTable,
  sendTableOnce,
} from './table.ts';
import { keepUp } from './turns.ts';

// Both are set by src/quiz/quiz.ts.
let receiveQuizNews: (from: string, news: QuizNews) => void = () => {};
let welcomeToQuiz: (id: string) => void = () => {};

export function setQuizReceiver(receiver: typeof receiveQuizNews, welcome: typeof welcomeToQuiz) {
  receiveQuizNews = receiver;
  welcomeToQuiz = welcome;
}

export function receive(from: string, data: unknown) {
  const { me, table, together, book } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') return receiveHello(from);
  if (message.type === 'here') return receivePresence(from, message.here);
  // Someone who is blocked still gets the pages, but nothing else they send counts.
  if (isBlocked(get(), from) && message.type !== 'want') return;
  // After a restart, don't take the table from someone who was blocked before, unless everyone here was.
  const blocked = getBlocked(table);
  if (!table && from in blocked && otherIds().some((id) => !(id in blocked))) return;
  if (message.type === 'table') return receiveTable(from, message.table);
  if (message.type === 'answer') return receiveAnswer(from, message.yes);

  // All other messages are about the book on the table.
  if (!together || message.book !== table?.book?.id) return;
  switch (message.type) {
    case 'want':
      receiveWant(from, message);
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
    case 'unmark':
      receiveUnmark(from, message.id);
      break;
  }
}

/** An app says hello when it starts and when it joins a book. */
function receiveHello(from: string) {
  if (hasTooManyHellos(from)) return;
  const { others, table, together } = get();
  sendToRoom([from], { type: 'here', here: getPresence() });
  // Someone who has just joined the book already knows the table.
  if (others[from]?.book !== table?.book?.id) sendTable(from);
  if (together && table?.book) {
    giveMarks(from, table.book.id);
    welcomeToQuiz(from);
  }
}

const helloTimes = new Map<string, number[]>();

/** The answers are long, so the number of hellos is limited. */
function hasTooManyHellos(from: string): boolean {
  const now = performance.now();
  const recent = (helloTimes.get(from) ?? []).filter((at) => now - at < 20_000);
  if (recent.length >= 6) return true;
  helloTimes.set(from, [...recent, now]);
  return false;
}

function receivePresence(from: string, received: Presence) {
  const { others, table, together, hands, me } = get();
  const presence = isBlocked(get(), from) ? { ...received, handUp: false, offer: null } : received;
  const before = others[from];
  const readerBefore = readerOf(get());
  set({ others: { ...others, [from]: presence } });
  // Someone without the book open may only be gone for a moment, so they keep their place in the queue.
  if (presence.book !== null && presence.handUp !== hands.includes(from)) {
    set({ hands: presence.handUp ? [...hands, from] : hands.filter((id) => id !== from) });
  }

  const hasOtherReader =
    presence.turn === table?.turn && presence.reader !== null && presence.reader !== table.reader;
  if (table && (presence.turn < table.turn || hasOtherReader)) sendTableOnce(from);
  if (knowsNewerTable(presence)) askForTableLater(from, presence);

  const ink = pickInk(myId(), get().ink, get().others);
  if (ink !== get().ink) set({ ink });

  keepUp(readerBefore);
  const isBarHidden = !get().areBarsShown;
  if (together && presence.book === table?.book?.id) {
    // The owner of the PDF has opened it again. Requests sent before that were lost.
    if (from === table?.holder && before?.turn === presence.turn && before.book !== presence.book) {
      askForPagesNow();
    }
    // The bars show raised hands and offers. Without them a notice is needed.
    if (presence.handUp && !before?.handUp && isMyTurn(get()) && isBarHidden) {
      notifyReader('hand', from, 'wants to read next.');
    }
  }
  const isNewOffer = presence.offer !== null && presence.offer !== before?.offer;
  if (isNewOffer && deciderOf(get()) === me?.id && get().book !== null && isBarHidden) {
    notifyReader('offer', from, 'wants to open another book.');
  }
  sendPresence();
}

const knowsNewerTable = (presence: Presence) => presence.turn > (get().table?.turn ?? 0);

/** The newer table is usually on its way. If it got lost, they send it again when they see this presence. */
function askForTableLater(from: string, presence: Presence) {
  setTimeout(() => {
    if (!knowsNewerTable(presence)) return;
    // Their table may be refused here. The host's never is.
    const host = hostOf(get());
    const receivers = host === null || host === myId() ? [from] : [...new Set([from, host])];
    sendToRoom(receivers, { type: 'here', here: getPresence() });
  }, 2000);
}
