import { readSetting, saveSetting } from '../settings.ts';
import { get, type OpenBook } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import type { SharedBook, Want } from './messages.ts';
import { PageSender, RemotePages } from './pageSharing.ts';
import { myId } from './table.ts';

let sender: PageSender | null = null;

/** People get a new id in every room, so a saved name never counts in another room. */
const shareName = (shared: SharedBook) => `${shared.id} ${myId()}`;

export const isMyShare = (shared: SharedBook) => readSetting('shared') === shareName(shared);

export const isSending = () => sender !== null;

export function startSending(shared: SharedBook, book: OpenBook) {
  stopSending();
  if (book.free || book.pages.kind !== 'here') return;
  saveSetting('shared', shareName(shared));
  sender = new PageSender(shared.id, book.pages.pdf, sendToRoom);
}

export function stopSending() {
  if (sender) saveSetting('shared', '');
  sender?.close();
  sender = null;
}

export function receiveWant(from: string, want: Want) {
  sender?.receiveWant(from, want);
}

/** Makes a book out of the pages that the holder sends. */
export function createSentBook(shared: SharedBook): OpenBook {
  const remote = new RemotePages(shared.id, (message) => {
    const holder = get().table?.holder;
    if (holder) sendToRoom([holder], message);
  });
  return { ...shared, pages: { kind: 'sent', remote } };
}

/** Asks for the page on the screen and for the one after it, or the one with the quiz question. */
export function watchPages() {
  const { book, page, quiz } = get();
  if (book?.pages.kind !== 'sent') return;
  const next = quiz ? quiz.question.page : page + 1;
  const hasNext = next !== page && next < book.pageCount;
  book.pages.remote.watch(...(hasNext ? [page, next] : [page]));
}

export function askForPagesNow() {
  const { book, together } = get();
  if (together && book?.pages.kind === 'sent') book.pages.remote.askNow();
}
