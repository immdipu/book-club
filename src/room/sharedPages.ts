import { sendToRoom } from './free4talk.ts';
import type { SharedBook } from './messages.ts';
import { PageSender, RemotePages } from './pageSharing.ts';
import { myId } from './table.ts';
import { readSetting, saveSetting } from '../settings.ts';
import { get, type OpenBook } from '../state.ts';

export let sender: PageSender | null = null;

// ---- Sending the pages of my PDF ----

/** Which PDF I share now. My id is another one in every room, so this never counts anywhere else. */
const shareName = (shared: SharedBook) => `${shared.id} ${myId()}`;

export const isMyShare = (shared: SharedBook) => readSetting('shared') === shareName(shared);

export function startSending(shared: SharedBook, book: OpenBook) {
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

export function stopSending() {
  if (sender) saveSetting('shared', '');
  sender?.close();
  sender = null;
}

export function sentBook(shared: SharedBook): OpenBook {
  const remote = new RemotePages(shared.id, (message) => {
    const holder = get().table?.holder;
    if (holder) sendToRoom([holder], message);
  });
  return { ...shared, pages: { kind: 'sent', remote } };
}

/** For a book sent by someone else: ask for the page on screen, then prepare the next one, or the one a quiz is about. */
export function watchPages() {
  const { book, page, quiz } = get();
  if (book?.pages.kind !== 'sent') return;
  const next = quiz ? quiz.question.page : page + 1;
  book.pages.remote.watch(...(next === page || next >= book.pageCount ? [page] : [page, next]));
}

export function askForPagesNow() {
  const { book, together } = get();
  if (together && book?.pages.kind === 'sent') book.pages.remote.askNow();
}
