// Listening together: every device reads the page aloud with its own voice, and whoever started it sets the pace, one
// sentence at a time. Only the position of the sentence is sent, so nobody can make the others hear anything that is
// not in the book.
import { pageText } from '../book/currentBook.ts';
import { isReadable, type PageText, textBetween } from '../pdf/pageText.ts';
import { type Sentence, sentencesOf } from '../pdf/sentences.ts';
import type { Speaker, Voice } from '../room/messages.ts';
import { hasControl, isInRoom } from '../room/permissions.ts';
import { turnTo } from '../room/roomPage.ts';
import { sendVoice } from '../room/table.ts';
import { get, type OpenBook, set, showNotice, type State, useApp } from '../state.ts';
import { isEnglish, languageOf } from '../words/languages.ts';
import { findChatterbox, loadChatterbox, unloadChatterbox } from './chatterbox.ts';
import {
  canUseHumanVoice,
  findHumanVoice,
  getSound,
  loadHumanVoice,
  prepareSound,
  unloadHumanVoice,
} from './humanVoice.ts';
import {
  canSpeak,
  isAppleTouch,
  say,
  stopSound,
  unlockDeviceVoice,
  unlockPlayer,
} from './speech.ts';

export const canStartVoice = (state: State) => state.book !== null && hasControl(state);

export const isPaused = ({ voice }: State) => voice?.isPaused === true;

/** Also while the first sentence is on its way, and in a pause. */
export const isVoiceOn = (state: State) => state.voice !== null || state.isLeadingVoice;

/** The person picked the simple voice, or the human one cannot run on this device. */
const isSimple = ({ look, humanVoice }: State) =>
  look.voice === 'simple' || humanVoice === 'slow' || !canUseHumanVoice();

/** The human voice would work on this device, but it is not downloaded yet. */
export const needsHumanVoice = (state: State) =>
  !isSimple(state) && (state.humanVoice === 'no' || state.humanVoice === 'loading');

/** From the cache this takes about a second, and a few more for Chatterbox. */
async function loadCachedVoice(speaker: Speaker | 'simple') {
  if (get().look.voice === 'simple') return;
  if (get().humanVoice === 'kept') await loadHumanVoice();
  if (speaker === 'chatterbox' && get().chatterbox === 'kept') await loadChatterbox();
}

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

const loadText = (book: OpenBook, page: number) => pageText(book, page).catch(() => null);

const wordsOf = (text: PageText, { from, to }: Sentence) => textBetween(text.words, from, to);

function isEnglishSentence(text: PageText, sentence: Sentence): boolean {
  const pageWords = text.words.map((word) => word.text);
  return isEnglish(pageWords) && languageOf(wordsOf(text, sentence), pageWords) === 'en';
}

/** The human speaker for a sentence, or null for the simple voice. `speaker` is the choice of whoever started the voice. */
function speakerOf(text: PageText, sentence: Sentence, speaker?: Speaker): Speaker | null {
  const { humanVoice, look } = get();
  if (humanVoice !== 'ready' || look.voice === 'simple') return null;
  return isEnglishSentence(text, sentence) ? (speaker ?? look.voice) : null;
}

/** The speaker for the room. When only this device cannot use the human voice, the others still hear it. */
function speakerForAll(text: PageText, sentence: Sentence): Speaker | undefined {
  const { humanVoice, look } = get();
  const canOthersUseIt = humanVoice === 'ready' || humanVoice === 'slow' || !canUseHumanVoice();
  if (look.voice === 'simple' || !canOthersUseIt) return undefined;
  return isEnglishSentence(text, sentence) ? look.voice : undefined;
}

function saySentence(text: PageText, voice: Voice) {
  const words = wordsOf(text, voice);
  const pageWords = text.words.map((word) => word.text);
  const language = languageOf(words, pageWords);
  return say(words, language, voice.speed, speakerOf(text, voice, voice.speaker));
}

function sayAndPrepareNext(book: OpenBook, text: PageText, voice: Voice) {
  // Speak first: saying a sentence cancels every other sound that is still being made.
  const speech = saySentence(text, voice);
  void prepareNext(book, text, voice);
  return speech;
}

/** The human voice needs a moment to make the sound of a sentence. */
async function waitForSound(text: PageText, voice: Voice) {
  const speaker = speakerOf(text, voice, voice.speaker);
  if (speaker) await getSound(wordsOf(text, voice), speaker).catch(() => null);
}

/** With only one, a phone is late for every long sentence that follows a short one. */
const sentencesAhead = 3;

/** Makes the next sentences while this one is playing, so there is no gap between them. */
async function prepareNext(book: OpenBook, text: PageText, voice: Voice) {
  if (!speakerOf(text, voice)) return;
  const prepare = (pageWords: PageText, sentences: Sentence[]) => {
    for (const sentence of sentences) {
      const speaker = speakerOf(pageWords, sentence, voice.speaker);
      if (speaker) prepareSound(wordsOf(pageWords, sentence), speaker);
    }
  };
  const onThisPage = sentencesOf(text).filter(({ from }) => from > voice.to);
  prepare(text, onThisPage.slice(0, sentencesAhead));
  const missing = sentencesAhead - onThisPage.length;
  if (missing <= 0 || voice.page + 1 >= book.pageCount) return;
  const nextText = await loadText(book, voice.page + 1);
  if (nextText) prepare(nextText, sentencesOf(nextText).slice(0, missing));
}

/** Goes up when the voice starts or stops, so a reading that is still running knows that it is over. */
let round = 0;
let stoppedAt: { book: OpenBook; voice: Voice } | null = null;
let pausedAt = 0;

function firstVisibleWord({ words }: PageText): number {
  const panel = document.querySelector('.panel:not([inert])');
  if (!panel) return 0;
  const top = panel.getBoundingClientRect().top + 50;
  const paper = panel.querySelector('.paper')?.getBoundingClientRect();
  if (paper) return words.findIndex((word) => paper.top + word.y * paper.height > top);
  const elements = [...panel.querySelectorAll<HTMLElement>('[data-word]')];
  const first = elements.find((element) => element.getBoundingClientRect().top > top);
  return Number(first?.dataset.word ?? 0);
}

/** Starts at the held words, or where the voice stopped, or at the top of the screen. */
function startWord(book: OpenBook, page: number, text: PageText): number {
  const { held } = get();
  if (held?.page === page) return held.from;
  if (stoppedAt?.book === book && stoppedAt.voice.page === page) return stoppedAt.voice.from;
  return firstVisibleWord(text);
}

function sentencesFromStart(book: OpenBook, page: number, text: PageText): Sentence[] {
  const sentences = sentencesOf(text);
  const start = startWord(book, page, text);
  const isHolding = get().held !== null;
  // Held words can be in the middle of a sentence, and then the whole sentence is read.
  const rest = sentences.filter(({ from, to }) => (isHolding ? to : from) >= start);
  return rest.length > 0 ? rest : sentences;
}

/** A cover has few words or none, so the next two pages are checked too. */
async function isEnglishBook(book: OpenBook, firstPage: number): Promise<boolean> {
  for (const page of [firstPage, firstPage + 1, firstPage + 2]) {
    if (page >= book.pageCount) return false;
    const text = await loadText(book, page);
    if (text && isReadable(text)) return isEnglish(text.words.map((word) => word.text));
  }
  return false;
}

/** Offers the human voice first, unless the person has just answered that question. */
export async function startVoice(hasAnswered = false) {
  const { book, page } = get();
  if (!book || !canStartVoice(get())) return;
  if (hasAnswered || isSimple(get())) unlockDeviceVoice();
  if (!hasAnswered && needsHumanVoice(get()) && (await isEnglishBook(book, page))) {
    set({ isAskingForHumanVoice: true });
    return;
  }
  await readAloud(book, page);
}

/** Reads to the end of the book, or until the voice is stopped. */
async function readAloud(book: OpenBook, firstPage: number) {
  round += 1;
  const thisRound = round;
  const isOver = () => round !== thisRound;
  let isFirst = true;
  const { voice: lastVoice } = get();
  // After a cover or between chapters, up to two pages without words are skipped. More than that is a scanned book.
  let emptyPagesLeft = firstPage === 0 || lastVoice ? 2 : 0;
  // After a pause the button changes at once, although the sentence can need a moment.
  set({
    isLeadingVoice: true,
    voiceBy: null,
    voice: lastVoice && { ...lastVoice, isPaused: false },
  });
  await loadCachedVoice(get().look.voice);
  // The download was interrupted. Another voice reads until it is done.
  if (get().look.voice === 'chatterbox' && get().chatterbox === 'no') void loadChatterbox();

  while (!isOver()) {
    const { page } = get();
    const hasTurned = () => get().page !== page;
    const text = await loadText(book, page);
    if (isOver()) return;
    if (hasTurned()) continue;

    let sentences: Sentence[] = [];
    if (text && isReadable(text)) {
      sentences = isFirst ? sentencesFromStart(book, page, text) : sentencesOf(text);
    }
    isFirst = false;
    set({ held: null });
    for (const sentence of sentences) {
      const { speed } = get().look;
      const speaker = speakerForAll(text!, sentence);
      const voice: Voice = { page, ...sentence, speed, speaker };
      await waitForSound(text!, voice);
      if (isOver()) return;
      if (hasTurned()) break;
      set({ voice });
      sendVoice(voice);
      await sayAndPrepareNext(book, text!, voice);
      if (isOver()) return;
      if (hasTurned()) break;
    }
    if (hasTurned()) continue;

    const hasWords = sentences.length > 0;
    if (!hasWords && emptyPagesLeft === 0) {
      stopVoice();
      showNotice('There are no words here that can be read aloud.');
      return;
    }
    emptyPagesLeft = hasWords ? 2 : emptyPagesLeft - 1;
    // Slower devices need a moment to finish the page, and a picture stays long enough to look at it.
    await wait(hasWords ? 700 : 2500);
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
  const { book, voice, isLeadingVoice } = get();
  if (!voice && !isLeadingVoice) return;
  round += 1;
  stoppedAt = book && voice ? { book, voice } : null;
  set({ isLeadingVoice: false, voice: null, voiceBy: null });
  sendVoice(null);
}

/** Silent for everyone, and the sentence stays marked. Whoever pauses the voice of another person leads it from then on. */
export function pauseVoice() {
  const { voice } = get();
  if (!voice) return;
  round += 1;
  pending = null;
  pausedAt = performance.now();
  const pausedVoice = { ...voice, isPaused: true };
  set({ isLeadingVoice: true, voice: pausedVoice, voiceBy: null });
  sendVoice(pausedVoice);
  stopSound();
}

/** Goes on with the sentence of the pause, or at the top of the screen when the page was turned in the meantime. */
export function continueVoice() {
  const { book, voice } = get();
  if (book && voice) stoppedAt = { book, voice };
  // The voice would start at the held words instead.
  set({ held: null });
  void startVoice();
}

const wantsToHear = (state: State) =>
  state.voice !== null &&
  !isPaused(state) &&
  !state.isLeadingVoice &&
  state.following &&
  !state.minimized &&
  !state.isMuted;

/** The room hears the human voice, and this device has to download it first. Until then it is silent. */
export const isMissingVoice = (state: State) =>
  wantsToHear(state) && state.voice?.speaker !== undefined && needsHumanVoice(state);

const needsDeviceVoice = (state: State) =>
  state.voice !== null && (isSimple(state) || state.voice.speaker === undefined);

const isLocked = (state: State) =>
  !state.hasTapped || (state.isDeviceVoiceLocked && needsDeviceVoice(state));

/** The browser keeps an app silent until the person has tapped in it. */
export const needsTap = (state: State) => {
  const isReading = state.isLeadingVoice && state.voice !== null;
  return (isReading || wantsToHear(state)) && isLocked(state) && !isMissingVoice(state);
};

export const canHear = (state: State) => {
  if (state.isLeadingVoice) return !state.minimized;
  return wantsToHear(state) && !isLocked(state) && !isMissingVoice(state);
};

/** The newest sentence from the room that this device has not said yet. */
let pending: { voice: Voice; receivedAt: number } | null = null;
let isSaying = false;
/** The current sentence started too late, so the next one cuts it off instead of falling further behind. */
let isLate = false;

async function sayPending() {
  isSaying = true;
  while (pending) {
    const { voice, receivedAt } = pending;
    pending = null;
    const { book } = get();
    const text =
      book && (await Promise.race([loadText(book, voice.page), wait(5000).then(() => null)]));
    if (canHear(get())) await loadCachedVoice(voice.speaker ?? 'simple');
    if (text) await waitForSound(text, voice);
    // A newer sentence or a pause came in the meantime.
    if (pending || get().voice !== voice) continue;
    isLate = performance.now() - receivedAt > 1500;
    if (!text || !canHear(get())) continue;
    await sayAndPrepareNext(book, text, voice);
  }
  isSaying = false;
}

function sayAlong(voice: Voice) {
  pending = { voice, receivedAt: performance.now() };
  if (!isSaying) void sayPending();
  else if (isLate) stopSound();
}

let silenceTimer: ReturnType<typeof setTimeout>;

export function startListening() {
  void findHumanVoice();
  void findChatterbox();
  set({ isDeviceVoiceLocked: canSpeak() && isAppleTouch() });
  const handleTap = () => {
    // Free4Talk asks apps to stay silent while minimized.
    if (get().minimized) return;
    if (needsDeviceVoice(get())) unlockDeviceVoice();
    if (get().hasTapped) return;
    unlockPlayer();
    // Not before the click is handled, or a tap on the speaker button would turn the voice off again.
    setTimeout(() => set({ hasTapped: true }));
  };
  for (const type of ['click', 'keydown']) {
    window.addEventListener(type, handleTap, { capture: true });
  }

  useApp.subscribe((state, before) => {
    if (!state.book && before.book) {
      unloadHumanVoice();
      unloadChatterbox();
      set({ isAskingForHumanVoice: false });
    }
    if (state.isLeadingVoice && state.voiceBy !== null) {
      // The next sentence was already on its way when this person paused the voice.
      const isTooFast = isPaused(before) && performance.now() - pausedAt < 1000;
      if (isTooFast && state.voice && !isPaused(state)) {
        pauseVoice();
        return;
      }
      // Someone else with control stopped the voice or started their own.
      round += 1;
      stopSound();
      set({ isLeadingVoice: false });
      return;
    }
    if (state.isLeadingVoice) {
      const mustBeSilent = state.minimized && !isPaused(state);
      if (mustBeSilent || state.book !== before.book || !canStartVoice(state)) stopVoice();
      else if (state.page !== before.page) stopSound();
      return;
    }
    const { voice, voiceBy } = state;
    if (voice && voiceBy !== null) {
      const isOver = !state.book || !isInRoom(state, voiceBy) || !hasControl(state, voiceBy);
      if (isOver) {
        // Someone else with control can go on from here.
        if (state.book) stoppedAt = { book: state.book, voice };
        set({ voice: null, voiceBy: null });
        return;
      }
    }
    if (canHear(before) && !canHear(state)) {
      pending = null;
      stopSound();
    }
    // Whoever has just given up the lead has not heard the sentence of the new leader yet.
    const isNewVoice = state.voice !== before.voice || before.isLeadingVoice;
    if (isNewVoice) {
      clearTimeout(silenceTimer);
      if (state.voice && !isPaused(state)) {
        // The room goes on without waiting for this person's download.
        if (state.isAskingForHumanVoice) set({ isAskingForHumanVoice: false });
        // The app that leads can disappear without sending a stop.
        silenceTimer = setTimeout(() => {
          if (!get().isLeadingVoice) set({ voice: null, voiceBy: null });
        }, 60_000);
      }
    }
    if (state.voice && canHear(state) && (isNewVoice || !canHear(before))) sayAlong(state.voice);
  });
}
