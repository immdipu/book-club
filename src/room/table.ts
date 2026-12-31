import { get, set, type State } from '../state.ts';
import { sendToRoom } from './free4talk.ts';
import {
  type Blocked,
  maxTitleLength,
  type Message,
  type Presence,
  type QuizNews,
  type Table,
  type Voice,
} from './messages.ts';
import { isHandUp, isOffering, isSelfBlocked } from './permissions.ts';

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Used until Free4Talk has sent the real id. */
export const temporaryId = 'me';

export const myId = () => get().me?.id ?? temporaryId;

export const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

export const broadcast = (message: Message, protocol: 'TCP' | 'UDP' = 'TCP') =>
  sendToRoom(otherIds(), message, protocol);

export function getPresence(): Presence {
  const state = get();
  const { together, table, page, following, minimized, ink } = state;
  return {
    book: together ? (table?.book?.id ?? null) : null,
    page,
    following,
    handUp: isHandUp(state),
    offer: isOffering(state) ? state.book!.title.slice(0, maxTitleLength) : null,
    away: minimized,
    ink,
    turn: table?.turn ?? 0,
    reader: table?.reader ?? null,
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

/** Who was blocked before Free4Talk restarted the app. Used until a table arrives. */
let restoredBlocked: Blocked = {};

export function restoreBlocked(blocked: Blocked) {
  restoredBlocked = blocked;
}

export const getBlocked = (table: Table | null): Blocked => table?.blocked ?? restoredBlocked;

type LastTurn = {
  /** Two people can make a change at the same moment, so some rules need the state before the turn. */
  stateBefore: State;
  startedAt: number;
  by: string | null;
};

let lastTurn: LastTurn = { stateBefore: get(), startedAt: 0, by: null };

export const getLastTurn = () => lastTurn;

export function startTurn(by: string) {
  lastTurn = { stateBefore: get(), startedAt: performance.now(), by };
}

/** No real room gets this far. A higher number comes from someone who wants to block all further turns. */
export const maxRealTurn = 1e14;

export function setTable(change: Partial<Table>) {
  if (isSelfBlocked(get())) return;
  startTurn(myId());
  const { table, page } = get();
  const current: Table = table ?? {
    turn: 0,
    book: null,
    holder: myId(),
    reader: myId(),
    page,
    blocked: getBlocked(null),
  };
  // Opening or closing a book beats passing the turn at the same moment.
  const step = change.book === undefined ? 1 : 2;
  let turn = current.turn + step;
  // Continue far away from a spoiled number. The others see the big jump and take the host's table.
  if (turn > maxRealTurn) turn = Math.floor(Math.random() * 1e13);
  const next: Table = { ...current, ...change, turn };
  set({ table: next });
  broadcast({ type: 'table', table: next });
}

const sentTables = new Map<string, { turn: number; at: number }>();

export function sendTable(to: string) {
  const { table } = get();
  if (!table) return;
  sentTables.set(to, { turn: table.turn, at: performance.now() });
  sendToRoom([to], { type: 'table', table });
}

/** A newcomer sends several messages in a row, and a table with many chapters is big. */
export function sendTableOnce(to: string) {
  const sent = sentTables.get(to);
  const wasJustSent =
    sent !== undefined && sent.turn === get().table?.turn && performance.now() - sent.at < 1000;
  if (!wasJustSent) sendTable(to);
}

/** The others accept this only from the person who has the turn. */
export function sendVoice(voice: Voice | null) {
  const { together, table } = get();
  if (together && table?.book) broadcast({ type: 'voice', book: table.book.id, voice });
}

export function sendQuiz(news: QuizNews, to = otherIds()) {
  const { together, table } = get();
  if (!together || !table?.book || isSelfBlocked(get())) return;
  sendToRoom(to, { ...news, book: table.book.id });
}
