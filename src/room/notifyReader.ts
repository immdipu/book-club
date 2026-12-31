import { showNotice } from '../state.ts';

const lastNotices = new Map<string, number>();

/** At most one notice of each kind per person in 30 seconds, so nobody can fill the reader's screen. */
export function notifyReader(kind: 'lost' | 'hand' | 'offer', from: string, text: string) {
  const key = `${kind} ${from}`;
  if (performance.now() - (lastNotices.get(key) ?? -Infinity) < 30_000) return;
  lastNotices.set(key, performance.now());
  showNotice(text, from);
}
