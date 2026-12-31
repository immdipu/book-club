import { setMarks } from '../book/currentBook.ts';
import { sendToRoom } from './free4talk.ts';
import { giveMarks, receiveFinger, receiveMarks } from './highlights.ts';
import { pickInk } from './ink.ts';
import type { Presence, QuizNews } from './messages.ts';
import { notifyReader } from './notifyReader.ts';
import { receiveAnswer } from './offers.ts';
import { deciderOf, hostOf, isBlocked, isMyTurn, readerOf } from './permissions.ts';
import { readMessage } from './readMessage.ts';
import { receiveTable } from './receiveTable.ts';
import { askForPagesNow, sender } from './sharedPages.ts';
import {
  myId,
  otherIds,
  sendTable,
  sendTableOnce,
  stopped,
  sendPresence,
  getPresence,
} from './table.ts';
import { keepUp } from './turns.ts';
import { get, set } from '../state.ts';

// ---- The word quiz. How it goes is in src/reader/quizzing.ts. ----

let receiveQuizNews: (from: string, news: QuizNews) => void = () => {};

let welcomeToQuiz: (id: string) => void = () => {};

export function setQuizReceiver(receiver: typeof receiveQuizNews, welcome: typeof welcomeToQuiz) {
  receiveQuizNews = receiver;
  welcomeToQuiz = welcome;
}

const isAheadOfMe = (here: Presence) => here.turn > (get().table?.turn ?? 0);

function receivePresence(from: string, told: Presence) {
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
      sendToRoom(asked, { type: 'here', here: getPresence() });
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
      notifyReader('hand', from, 'wants to read next.');
  }
  const isNewOffer = here.offer !== null && here.offer !== before?.offer;
  const isBarHidden = get().book !== null && !get().barsShown;
  if (isNewOffer && deciderOf(get()) === me?.id && isBarHidden)
    notifyReader('offer', from, 'wants to open another book.');
  sendPresence();
}

const hellos = new Map<string, number[]>();

/** An app says hello when it starts and when it joins a book. The answers are long, so nobody gets them without end. */
function isTooManyHellos(from: string): boolean {
  const lately = (hellos.get(from) ?? []).filter((at) => performance.now() - at < 20_000);
  if (lately.length >= 6) return true;
  hellos.set(from, [...lately, performance.now()]);
  return false;
}

export function receive(from: string, data: unknown) {
  const { me, others, table, together, book, marks } = get();
  if (from === me?.id) return;
  const message = readMessage(data);
  if (!message) return;
  if (message.type === 'hello') {
    if (isTooManyHellos(from)) return;
    sendToRoom([from], { type: 'here', here: getPresence() });
    // Whoever has just joined the book says hello again, but knows the table.
    if (others[from]?.book !== table?.book?.id) sendTable(from);
    if (together && table?.book) {
      giveMarks(from, table.book.id);
      welcomeToQuiz(from);
    }
    return;
  }
  if (message.type === 'here') return receivePresence(from, message.here);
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
