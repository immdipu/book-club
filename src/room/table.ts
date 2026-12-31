import { get, set } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import type { Message, Presence, QuizNews, Table, Voice } from './messages.ts';

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

export const broadcast = (message: Message, protocol: 'TCP' | 'UDP' = 'TCP') =>
  sendToRoom(otherIds(), message, protocol);

export function getPresence(): Presence {
  const { book, table, page, following, wantsControl, minimized, ink } = get();
  return {
    book: book ? (table?.book?.id ?? null) : null,
    page,
    following,
    wantsControl,
    away: minimized,
    ink,
    version: table?.version ?? 0,
  };
}

let lastSentPresence = '';

/** Tells everyone where this person is, if anything has changed. */
export function sendPresence() {
  const here = getPresence();
  const text = JSON.stringify(here);
  if (text === lastSentPresence) return;
  lastSentPresence = text;
  broadcast({ type: 'here', here });
}

/** Changes the table for everyone. Only the owner's app does this. */
export function setTable(change: Partial<Table>) {
  const { table } = get();
  const next: Table = {
    book: null,
    control: [],
    place: { page: 0, number: 0 },
    ...table,
    ...change,
    // With the time in it, the number also goes up when the owner's app has started again.
    version: Math.max(Date.now(), (table?.version ?? 0) + 1),
  };
  set({ table: next });
  broadcast({ type: 'table', table: next });
}

const sentTables = new Map<string, { version: number; at: number }>();

/** A newcomer sends several messages in a row, and a table with many chapters is big, so it goes out once. */
export function sendTable(to: string) {
  const { table } = get();
  if (!table) return;
  const sent = sentTables.get(to);
  if (sent?.version === table.version && performance.now() - sent.at < 1000) return;
  sentTables.set(to, { version: table.version, at: performance.now() });
  sendToRoom([to], { type: 'table', table });
}

export function sendVoice(voice: Voice | null) {
  const { table } = get();
  if (table?.book) broadcast({ type: 'voice', book: table.book.id, voice });
}

export function sendQuiz(news: QuizNews, to = otherIds()) {
  const { table } = get();
  if (table?.book) sendToRoom(to, { ...news, book: table.book.id });
}
