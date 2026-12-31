// Listening together: the app reads the page aloud. Every device speaks with a voice of its own, and whoever has the turn
// sets the pace, one sentence at a time. Only the place of the sentence is sent, so nobody can make the others hear
// anything that is not in the book.
import { isReadable, textBetween, type PageText } from '../book/pageText.ts';
import { sentencesOf } from '../book/sentences.ts';
import { pageText } from '../reading.ts';
import type { Voice } from '../room/messages.ts';
import { tellVoice, turnTo } from '../room/together.ts';
import { companions, isMyTurn, readerOf } from '../room/who.ts';
import { get, set, showNotice, useApp, type OpenBook, type State } from '../state.ts';
import { languageOf } from '../words/languages.ts';
import { hush, say, wakeVoice } from '../words/speech.ts';

/** Whoever turns the pages for the room starts the voice for everyone. Someone who reads alone has it for themselves. */
export const mayStartVoice = (state: State) =>
  state.book !== null && (!state.together || isMyTurn(state) || companions(state).length === 0);

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

const loadText = (book: OpenBook, page: number) => pageText(book, page).catch(() => null);

function sayPart(text: PageText, { from, to, speed }: Voice) {
  const words = textBetween(text.words, from, to);
  return say(words, languageOf(words, text.words.map((word) => word.text)), speed);
}

// ---- Setting the pace ----

/** Goes up whenever the voice starts or stops, so an older round knows that it is over. */
let round = 0;
let stoppedAt: { book: OpenBook; voice: Voice } | null = null;

/** The first word below the top bar. */
function firstInSight({ words }: PageText): number {
  const panel = document.querySelector('.panel:not([inert])');
  if (!panel) return 0;
  const top = panel.getBoundingClientRect().top + 50;
  const paper = panel.querySelector('.paper')?.getBoundingClientRect();
  if (paper) return words.findIndex((word) => paper.top + word.y * paper.height > top);
  const shown = [...panel.querySelectorAll<HTMLElement>('[data-word]')];
  return Number(shown.find((word) => word.getBoundingClientRect().top > top)?.dataset.word ?? 0);
}

/** Begins at the words that are held, or where the voice stopped, or at the top of the screen. */
function firstWord(book: OpenBook, page: number, text: PageText): number {
  const { held } = get();
  if (held?.page === page) return held.from;
  if (stoppedAt?.book === book && stoppedAt.voice.page === page) return stoppedAt.voice.from;
  return firstInSight(text);
}

export async function startVoice() {
  const { book, page: firstPage } = get();
  if (!book || !mayStartVoice(get())) return;
  round += 1;
  const mine = round;
  const isOver = () => round !== mine;
  let isFirst = true;
  // Covers and pictures between two chapters are shown for a moment. A scanned book has nothing to read.
  let picturesLeft = firstPage === 0 ? 2 : 0;
  set({ leadsVoice: true });
  while (!isOver()) {
    const { page } = get();
    const hasTurned = () => get().page !== page;
    const text = await loadText(book, page);
    if (isOver()) return;
    if (hasTurned()) continue;
    const all = text && isReadable(text) ? sentencesOf(text) : [];
    const start = isFirst && text ? firstWord(book, page, text) : 0;
    const fromHere = all.filter(({ from, to }) => (get().held ? to : from) >= start);
    const sentences = fromHere.length > 0 ? fromHere : all;
    isFirst = false;
    set({ held: null });
    for (const sentence of sentences) {
      const voice = { page, ...sentence, speed: get().look.speed };
      set({ voice });
      tellVoice(voice);
      await sayPart(text!, voice);
      if (isOver()) return;
      if (hasTurned()) break;
    }
    if (hasTurned()) continue;
    if (sentences.length > 0) picturesLeft = 2;
    else if (picturesLeft === 0) {
      stopVoice();
      showNotice('There are no words here that can be read aloud.');
      return;
    } else picturesLeft -= 1;
    // Slower voices in the room get a moment to finish.
    await wait(sentences.length > 0 ? 700 : 2500);
    if (isOver()) return;
    if (hasTurned()) continue;
    if (page + 1 === book.pageCount) {
      stopVoice();
      stoppedAt = null;
      return;
    }
    turnTo(page + 1);
  }
}

export function stopVoice() {
  const { book, voice, leadsVoice } = get();
  if (!leadsVoice) return;
  round += 1;
  stoppedAt = book && voice ? { book, voice } : null;
  set({ leadsVoice: false, voice: null });
  tellVoice(null);
}

// ---- Listening along ----

const isWithVoice = ({ voice, together, following, minimized }: State) =>
  voice !== null && together && following && !minimized;

/** The browser keeps an app silent until the person has tapped in it. */
export const needsTap = (state: State) => isWithVoice(state) && !state.leadsVoice && !state.isMuted && !state.hasTapped;

const hears = (state: State) =>
  state.leadsVoice ? !state.minimized : isWithVoice(state) && !state.isMuted && state.hasTapped;

let waiting: { voice: Voice; since: number } | null = null;
let isSaying = false;
/** This voice began so late that it stays behind the others. */
let isLate = false;

async function sayWaiting() {
  isSaying = true;
  while (waiting) {
    const { voice, since } = waiting;
    waiting = null;
    const { book } = get();
    const text = book && (await Promise.race([loadText(book, voice.page), wait(5000).then(() => null)]));
    isLate = performance.now() - since > 1500;
    if (text && hears(get())) await sayPart(text, voice);
  }
  isSaying = false;
}

let silence: ReturnType<typeof setTimeout>;

function sayAlong(voice: Voice) {
  waiting = { voice, since: performance.now() };
  if (!isSaying) void sayWaiting();
  else if (isLate) hush();
}

export function startListening() {
  const tap = () => {
    if (get().hasTapped) return;
    wakeVoice();
    // Afterwards, so a tap on the speaker turns the voice on and not off again.
    setTimeout(() => set({ hasTapped: true }));
  };
  for (const kind of ['click', 'keydown']) window.addEventListener(kind, tap, { capture: true });

  useApp.subscribe((state, before) => {
    if (state.leadsVoice) {
      if (state.minimized || state.book !== before.book || !mayStartVoice(state)) stopVoice();
      else if (state.page !== before.page) hush();
      return;
    }
    // The voice belongs to whoever has the turn.
    if (state.voice && !before.leadsVoice && (!state.together || readerOf(state) !== readerOf(before))) {
      set({ voice: null });
      return;
    }
    if (hears(before) && !hears(state)) {
      waiting = null;
      hush();
    }
    if (state.voice !== before.voice) {
      clearTimeout(silence);
      // Their app may be gone without a word.
      if (state.voice) silence = setTimeout(() => get().leadsVoice || set({ voice: null }), 60_000);
    }
    if (state.voice && hears(state) && (state.voice !== before.voice || !hears(before))) sayAlong(state.voice);
  });
}
