import { sendToRoom } from './free4talk.ts';
import {
  type Blocked,
  type Presence,
  maxTitleLength,
  type Message,
  type QuizNews,
  type Table,
  type Voice,
} from './messages.ts';
import { isSelfBlocked, isHandUp, isOffering } from './permissions.ts';
import { get, set, type State } from '../state.ts';

/** Whom I had stopped before my app started again. */
export let stopped: Blocked = {};

export function restoreBlocked(blocked: Blocked) {
  stopped = blocked;
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Stands for me until Free4Talk has said who I am. */
export const noName = 'me';

export const myId = () => get().me?.id ?? noName;

export const otherIds = () => {
  const { me, people } = get();
  return people.map((person) => person.id).filter((id) => id !== me?.id);
};

// ---- Telling others ----

export const broadcast = (message: Message, protocol: 'TCP' | 'UDP' = 'TCP') =>
  sendToRoom(otherIds(), message, protocol);

export function getPresence(): Presence {
  const state = get();
  const { together, table, page, following, minimized, ink } = state;
  const book = together ? (table?.book?.id ?? null) : null;
  const offer = isOffering(state) ? state.book!.title.slice(0, maxTitleLength) : null;
  const known = { turn: table?.turn ?? 0, reader: table?.reader ?? null };
  return { book, page, following, handUp: isHandUp(state), offer, away: minimized, ink, ...known };
}

let lastTold = '';

export function sendPresence() {
  const here = getPresence();
  const words = JSON.stringify(here);
  if (words === lastTold) return;
  lastTold = words;
  broadcast({ type: 'here', here });
}

export const spoiledTurn = 1e14;

/**
 * What I knew before the newest turn, when that turn began, and who told me of it. Somebody else may be making a change
 * at the same moment.
 */
export let stateBefore: State | null = null;

export let turnedAt = 0;

export let turnedBy: string | null = null;

export function startTurn(by: string) {
  stateBefore = get();
  turnedAt = performance.now();
  turnedBy = by;
}

export function setTable(change: Partial<Table>) {
  if (isSelfBlocked(get())) return;
  startTurn(myId());
  const { table, page } = get();
  const start = { book: null, holder: myId(), reader: myId(), page, blocked: stopped };
  // Opening or closing a book counts more than passing the turn in the same moment.
  const step = change.book === undefined ? 1 : 2;
  const turn = (table?.turn ?? 0) + step;
  // Somebody has sent a number close to the highest there is. The count goes on far away from it, so the others notice.
  const isSpoiled = turn > spoiledTurn;
  const next: Table = {
    ...start,
    ...table,
    ...change,
    turn: isSpoiled ? Math.floor(Math.random() * 1e13) : turn,
  };
  set({ table: next });
  broadcast({ type: 'table', table: next });
}

/** Which table each person got from me last, and when. */
const sentTables = new Map<string, { turn: number; at: number }>();

export function sendTable(to: string) {
  const { table } = get();
  if (!table) return;
  sentTables.set(to, { turn: table.turn, at: performance.now() });
  sendToRoom([to], { type: 'table', table });
}

/** A newcomer says where they are several times in a row. With many chapters a table is heavy, so one has to do. */
export function sendTableOnce(to: string) {
  const sent = sentTables.get(to);
  const hasJustGotIt =
    sent !== undefined && sent.turn === get().table?.turn && performance.now() - sent.at < 1000;
  if (!hasJustGotIt) sendTable(to);
}

/** Everyone hears the same sentence. It counts only from whoever has the turn. */
export function sendVoice(voice: Voice | null) {
  const { together, table } = get();
  if (together && table?.book) broadcast({ type: 'voice', book: table.book.id, voice });
}

export function sendQuiz(news: QuizNews, to = otherIds()) {
  const { together, table } = get();
  if (together && table?.book && !isSelfBlocked(get()))
    sendToRoom(to, { ...news, book: table.book.id });
}
