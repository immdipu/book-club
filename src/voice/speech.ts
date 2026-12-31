import type { Speaker } from '../room/messages.ts';
import { get, set, showNotice, useApp } from '../state.ts';
import { canUseHumanVoice, getSound } from './humanVoice.ts';

/** The device has a voice of its own. Browsers inside other Android apps do not. */
export const canSpeak = () => 'speechSynthesis' in window;
export const canReadAloud = () => canSpeak() || canUseHumanVoice();

export const isAppleTouch = () => /iP|Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1;

/** Set while speak() is talking, so stopSpeaking() leaves the voice that reads the page alone. */
let ownSpeech: Promise<void> | null = null;
let lastSample: Promise<void> | null = null;

/** Says words that this person picked. Only they hear it. */
export function speak(
  text: string,
  language = 'en',
  onSpeakingChange?: (isSpeaking: boolean) => void,
) {
  const { minimized, humanVoice, look } = get();
  // Free4Talk asks apps to stay silent while minimized.
  if (!canSpeak() || minimized || !text) return;
  stopSound();
  // The human voice is good at sentences, but a single word is clearer in the simple voice. On an iPhone that voice can
  // switch off the microphone, see unlockDeviceVoice().
  const isForHumanVoice = text.includes(' ') || isAppleTouch();
  const speaker =
    humanVoice === 'ready' && look.voice !== 'simple' && language === 'en' && isForHumanVoice
      ? look.voice
      : null;
  onSpeakingChange?.(true);
  const speech = say(text, language, look.speed, speaker).then(() => {
    if (ownSpeech === speech) ownSpeech = null;
    onSpeakingChange?.(false);
  });
  ownSpeech = speech;
}

/** Plays the sample of a voice. Only this person hears it. Call this during a tap. */
export function playSample(speaker: Speaker, onPlayingChange: (isPlaying: boolean) => void) {
  if (get().minimized) return;
  stopSound();
  onPlayingChange(true);
  const sample = new Promise<void>((finish) => {
    finishCurrent = finish;
    player ??= new Audio();
    player.src = `voices/${speaker}.mp3`;
    player.playbackRate = 1;
    player.onended = () => finish();
    player.play().catch(() => finish());
  }).then(() => {
    if (ownSpeech === sample) ownSpeech = null;
    onPlayingChange(false);
  });
  ownSpeech = sample;
  lastSample = sample;
}

export function stopSpeaking() {
  if (ownSpeech) stopSound();
}

let finishCurrent: (() => void) | null = null;

/** Says one sentence and resolves when it is over. Without a speaker it uses the voice of the device. */
export function say(
  text: string,
  language: string,
  speed: number,
  speaker: Speaker | null,
): Promise<void> {
  // The room starts to read, or goes on after a pause.
  if (ownSpeech && ownSpeech === lastSample) stopSound();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    const finish = () => {
      clearTimeout(timer);
      isOver = true;
      if (finishCurrent === finish) finishCurrent = null;
      resolve();
    };
    const finishAfter = (time: number, hasStarted = true) => {
      if (isOver) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        // A sentence that is stuck would hold up all the next ones.
        if (canSpeak()) speechSynthesis.cancel();
        if (!hasStarted) explainSilence();
        finish();
      }, time);
    };
    const useDeviceVoice = () => {
      if (isOver) return;
      // Without a voice, or after an error, wait about as long as the others need for the sentence. Whoever leads would
      // rush through the book otherwise.
      finishAfter(3000 + (text.length * 70) / speed, false);
      if (!canSpeak()) return;
      const utterance = createUtterance(text, language, speed);
      // Some browsers never fire "end".
      utterance.onstart = () => finishAfter(5000 + (text.length * 400) / speed);
      utterance.onend = finish;
      speechSynthesis.speak(utterance);
    };

    finishCurrent = finish;
    if (!speaker) {
      useDeviceVoice();
      return;
    }
    getSound(text, speaker).then((sound) => {
      if (isOver) return;
      finishAfter(5000 + (text.length * 200) / speed);
      play(sound, speed, finish, () => finishAfter((text.length * 70) / speed));
    }, useDeviceVoice);
  });
}

let hasExplained = false;

function explainSilence() {
  const hasVoice = canSpeak() && speechSynthesis.getVoices().length > 0;
  if (hasVoice || hasExplained) return;
  hasExplained = true;
  showNotice('This browser has no voice of its own. Try the room in Chrome or Safari.');
}

function createUtterance(text: string, language: string, speed: number) {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language === 'en' ? 'en-US' : language;
  utterance.rate = 0.9 * speed;
  return utterance;
}

// Phones only let a player start by itself if it was used during a tap before, so the same one is used for everything.
let player: HTMLAudioElement | null = null;

function play(sound: Blob, speed: number, onEnd: () => void, onError: () => void) {
  player ??= new Audio();
  URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(sound);
  // A recorded voice sounds sleepy when it is slower than this.
  player.playbackRate = Math.max(0.75, speed);
  player.onended = onEnd;
  player.onerror = onError;
  player.play().catch((error: Error) => {
    onError();
    // The browser wants another tap, so the app asks for one.
    if (error.name === 'NotAllowedError') set({ hasTapped: false });
  });
}

export function stopSound() {
  if (canSpeak()) speechSynthesis.cancel();
  player?.pause();
  finishCurrent?.();
}

const silentWav =
  'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

/** Call this during a tap. */
export function unlockPlayer() {
  player ??= new Audio();
  player.src = silentWav;
  player.play().catch(() => {});
}

/**
 * Call this during a tap, and only when this voice is really needed: on iOS 27 it can switch off the person's microphone
 * in the room (WebKit bug 218815).
 */
export function unlockDeviceVoice() {
  if (!get().isDeviceVoiceLocked) return;
  const utterance = createUtterance(' ', 'en', 1);
  utterance.volume = 0;
  speechSynthesis.speak(utterance);
  // Not before the click is handled, or a tap on the speaker button would turn the voice off again.
  setTimeout(() => set({ isDeviceVoiceLocked: false }));
}

useApp.subscribe((state, before) => {
  const isNowMinimized = state.minimized && !before.minimized;
  const isNowClosed = before.book !== null && state.book === null;
  if (isNowMinimized || isNowClosed) stopSound();
});
