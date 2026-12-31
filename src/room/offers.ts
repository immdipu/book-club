import { get, set, showNotice } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import { acceptedOffers, putOnTable } from './opening.ts';
import { deciderOf, isInCharge, isOffering } from './permissions.ts';
import { sendPresence } from './table.ts';

/** Shares the offered book, once someone in charge agreed or nobody has to be asked any more. */
export function openOfferedBook() {
  const { book } = get();
  if (!book || !isOffering(get())) return;
  putOnTable(book);
  sendPresence();
}

export function cancelOffer() {
  set({ offer: null });
  sendPresence();
}

export function answerOffer(id: string, yes: boolean) {
  const { others } = get();
  acceptedOffers.delete(id);
  if (yes) {
    acceptedOffers.set(id, performance.now() + 30_000);
    // Someone who says yes from the start screen goes along to the new book.
    set({ leftBook: null });
  }
  set({ others: { ...others, [id]: { ...others[id], offer: null } } });
  sendToRoom([id], { type: 'answer', yes });
}

export function receiveAnswer(from: string, yes: boolean) {
  const state = get();
  if (!isOffering(state)) return;
  if (!isInCharge(state, from) && deciderOf(state) !== from) return;
  if (yes) {
    openOfferedBook();
    return;
  }
  cancelOffer();
  showNotice('wants to keep the book the room is reading.', from);
}
