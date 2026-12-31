import { get, set, showNotice } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import { ownerOf } from './permissions.ts';
import { sendPresence, setTable } from './table.ts';

/** The owner decides who has control and who can only view. */
export function setControl(id: string, canControl: boolean) {
  const others = (get().table?.control ?? []).filter((other) => other !== id);
  setTable({ control: canControl ? [...others, id] : others });
}

export function toggleAsking() {
  set({ wantsControl: !get().wantsControl });
  sendPresence();
}

export function decline(id: string) {
  const { others } = get();
  set({ others: { ...others, [id]: { ...others[id], wantsControl: false } } });
  sendToRoom([id], { type: 'declined' });
}

export function receiveDeclined(from: string) {
  if (from !== ownerOf(get()) || !get().wantsControl) return;
  set({ wantsControl: false });
  sendPresence();
  showNotice('said “not now”.', from);
}
