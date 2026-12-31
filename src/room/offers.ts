import { sendToRoom } from './free4talk.ts';
import { invited, putOnTable } from './opening.ts';
import { deciderOf, isInCharge, isOffering } from './permissions.ts';
import { sendPresence } from './table.ts';
import { get, set, showNotice } from '../state.ts';

/** The room is free, or someone in charge said yes: my book goes on the table. */
export function openMyOffer() {
  const { book } = get();
  if (!book || !isOffering(get())) return;
  putOnTable(book);
  sendPresence();
}

export function takeBackOffer() {
  set({ offer: null });
  sendPresence();
}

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

export function receiveAnswer(from: string, yes: boolean) {
  const state = get();
  if (!isOffering(state) || (!isInCharge(state, from) && deciderOf(state) !== from)) return;
  if (yes) {
    openMyOffer();
    return;
  }
  takeBackOffer();
  showNotice('wants to keep the book the room is reading.', from);
}
