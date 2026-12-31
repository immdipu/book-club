import { showNotice } from '../state.ts';

// ---- Hearing from others ----

const toldReader = new Map<string, number>();

/** Nobody can fill the screen of whoever is reading. Each kind of news from one person comes up at most twice a minute. */
export function notifyReader(kind: 'lost' | 'hand' | 'offer', from: string, news: string) {
  const name = `${kind} ${from}`;
  if (performance.now() - (toldReader.get(name) ?? -Infinity) < 30_000) return;
  toldReader.set(name, performance.now());
  showNotice(news, from);
}
