// Listening together: the app reads the page aloud. Every device speaks with a voice of its own, and whoever has the turn
// sets the pace, one sentence at a time. Only the place of the sentence is sent, so nobody can make the others hear
// anything that is not in the book.
import { pageText } from '../book/currentBook.ts';
import { isReadable, type PageText, textBetween } from '../pdf/pageText.ts';
import { type Sentence, sentencesOf } from '../pdf/sentences.ts';
import type { Speaker, Voice } from '../room/messages.ts';
import { companions, isMyTurn, readerOf } from '../room/permissions.ts';
import { sendVoice } from '../room/table.ts';
import { turnTo } from '../room/turns.ts';
import { get, type OpenBook, set, showNotice, type State, useApp } from '../state.ts';
import {
  canUseHumanVoice,
  unloadHumanVoice,
  loadHumanVoice,
  findHumanVoice,
  prepareSound,
  getSound,
} from './humanVoice.ts';
import { stopSound, say, unlockSound } from './speech.ts';
import { isEnglish, languageOf } from '../words/languages.ts';

/** Whoever turns the pages for the room starts the voice for everyone. Someone who reads alone has it for themselves. */
export const canStartVoice = (state: State) =>
  state.book !== null && (!state.together || isMyTurn(state) || companions(state).length === 0);

/** There is a better voice for this device, but it is not here yet. */
export const needsHumanVoice = ({ look, humanVoice }: State) =>
  look.voice !== 'simple' &&
  (humanVoice === 'no' || humanVoice === 'loading') &&
  canUseHumanVoice();

/** Loaded on an earlier visit, it is ready within a second. */
async function startHumanVoice() {
  if (get().humanVoice === 'kept' && get().look.voice !== 'simple') await loadHumanVoice();
}

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

const loadText = (book: OpenBook, page: number) => pageText(book, page).catch(() => null);

const wordsOf = (text: PageText, { from, to }: Sentence) => textBetween(text.words, from, to);

/** Who says this on my device, or null for the simple voice. Everybody hears the speaker of whoever has the turn. */
function speakerOf(text: PageText, sentence: Sentence, speaker?: Speaker): Speaker | null {
  const { humanVoice, look } = get();
  if (humanVoice !== 'ready' || look.voice === 'simple') return null;
  const all = text.words.map((word) => word.text);
  if (!isEnglish(all) || languageOf(wordsOf(text, sentence), all) !== 'en') return null;
  return speaker ?? look.voice;
}

function sayPart(text: PageText, voice: Voice) {
  const words = wordsOf(text, voice);
  const language = languageOf(
    words,
    text.words.map((word) => word.text),
  );
  return say(words, language, voice.speed, speakerOf(text, voice, voice.speaker));
}

function sayAndPrepare(book: OpenBook, text: PageText, voice: Voice) {
  // In this order, because what is said now stops everything else that is still being made.
  const said = sayPart(text, voice);
  void prepareNext(book, text, voice);
  return said;
}

/** The human voice needs a moment to make a sentence. */
async function soundIsReady(text: PageText, voice: Voice) {
  const speaker = speakerOf(text, voice, voice.speaker);
  if (speaker) await getSound(wordsOf(text, voice), speaker).catch(() => null);
}

/** Makes the next sentence while this one is said, so there is no gap between them. */
async function prepareNext(book: OpenBook, text: PageText, voice: Voice) {
  if (!speakerOf(text, voice)) return;
  let page = text;
  let next = sentencesOf(text).find(({ from }) => from > voice.to);
  if (!next && voice.page + 1 < book.pageCount) {
    const nextPage = await loadText(book, voice.page + 1);
    if (!nextPage) return;
    page = nextPage;
    next = sentencesOf(nextPage)[0];
  }
  const speaker = next && speakerOf(page, next, voice.speaker);
  if (next && speaker) prepareSound(wordsOf(page, next), speaker);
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

/** The human voice speaks only English. A cover says little, so the next pages count too. */
async function isEnglishBook(book: OpenBook, page: number): Promise<boolean> {
  for (const near of [page, page + 1, page + 2]) {
    const text = near < book.pageCount ? await loadText(book, near) : null;
    if (text && isReadable(text)) return isEnglish(text.words.map((word) => word.text));
  }
  return false;
}

/** Asks first whether to load the human voice, unless this person has just answered. */
export async function startVoice(hasAnswered = false) {
  const { book, page: firstPage } = get();
  if (!book || !canStartVoice(get())) return;
  if (!hasAnswered && needsHumanVoice(get()) && (await isEnglishBook(book, firstPage))) {
    set({ asksForHumanVoice: true });
    return;
  }
  round += 1;
  const mine = round;
  const isOver = () => round !== mine;
  let isFirst = true;
  // Covers and pictures between two chapters are shown for a moment. A scanned book has nothing to read.
  let picturesLeft = firstPage === 0 ? 2 : 0;
  set({ leadsVoice: true });
  await startHumanVoice();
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
      const { speed, voice: chosen } = get().look;
      const voice: Voice = {
        page,
        ...sentence,
        speed,
        speaker: chosen === 'simple' ? undefined : chosen,
      };
      await soundIsReady(text!, voice);
      if (isOver()) return;
      if (hasTurned()) break;
      set({ voice });
      sendVoice(voice);
      await sayAndPrepare(book, text!, voice);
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
  sendVoice(null);
}

// ---- Listening along ----

const isWithVoice = ({ voice, together, following, minimized }: State) =>
  voice !== null && together && following && !minimized;

/** The browser keeps an app silent until the person has tapped in it. */
export const needsTap = (state: State) =>
  isWithVoice(state) && !state.leadsVoice && !state.isMuted && !state.hasTapped;

export const canHear = (state: State) =>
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
    const text =
      book && (await Promise.race([loadText(book, voice.page), wait(5000).then(() => null)]));
    if (canHear(get())) await startHumanVoice();
    if (text) await soundIsReady(text, voice);
    // Meanwhile the others went on.
    if (waiting) continue;
    isLate = performance.now() - since > 1500;
    if (!text || !canHear(get())) continue;
    await sayAndPrepare(book, text, voice);
  }
  isSaying = false;
}

let silence: ReturnType<typeof setTimeout>;

function sayAlong(voice: Voice) {
  waiting = { voice, since: performance.now() };
  if (!isSaying) void sayWaiting();
  else if (isLate) stopSound();
}

export function startListening() {
  void findHumanVoice();
  const tap = () => {
    if (get().hasTapped) return;
    unlockSound();
    // Afterwards, so a tap on the speaker turns the voice on and not off again.
    setTimeout(() => set({ hasTapped: true }));
  };
  for (const kind of ['click', 'keydown']) window.addEventListener(kind, tap, { capture: true });

  useApp.subscribe((state, before) => {
    if (!state.book && before.book) {
      unloadHumanVoice();
      set({ asksForHumanVoice: false });
    }
    if (state.leadsVoice) {
      if (state.minimized || state.book !== before.book || !canStartVoice(state)) stopVoice();
      else if (state.page !== before.page) stopSound();
      return;
    }
    // The voice belongs to whoever has the turn.
    if (
      state.voice &&
      !before.leadsVoice &&
      (!state.together || readerOf(state) !== readerOf(before))
    ) {
      set({ voice: null });
      return;
    }
    if (canHear(before) && !canHear(state)) {
      waiting = null;
      stopSound();
    }
    if (state.voice !== before.voice) {
      clearTimeout(silence);
      // Their app may be gone without a word.
      if (state.voice) silence = setTimeout(() => get().leadsVoice || set({ voice: null }), 60_000);
    }
    if (state.voice && canHear(state) && (state.voice !== before.voice || !canHear(before)))
      sayAlong(state.voice);
  });
}
