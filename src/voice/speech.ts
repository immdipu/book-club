import type { Speaker } from '../room/messages.ts';
import { get, useApp } from '../state.ts';
import { getSound } from './humanVoice.ts';

export const canSpeak = () => 'speechSynthesis' in window;

/** The words this person chose to hear, and not the page that is read to everyone. */
let ownWords: Promise<void> | null = null;

/** Says something aloud. Free4Talk asks apps to stay silent while minimized. */
export function speak(text: string, language = 'en', tellSpeaking?: (isSpeaking: boolean) => void) {
  const { minimized, humanVoice, look } = get();
  if (!canSpeak() || minimized || !text) return;
  stopSound();
  // The human voice is good at sentences. One word alone is clearer in the simple voice.
  const isNatural =
    humanVoice === 'ready' && look.voice !== 'simple' && language === 'en' && text.includes(' ');
  tellSpeaking?.(true);
  const words = say(text, language, look.speed, isNatural ? (look.voice as Speaker) : null).then(
    () => {
      if (ownWords === words) ownWords = null;
      tellSpeaking?.(false);
    },
  );
  ownWords = words;
}

/** Stops the words this person chose to hear. */
export function stopSpeaking() {
  if (ownWords) stopSound();
}

let endSentence: (() => void) | null = null;

/** Says one sentence and waits until it is over. Without a speaker it uses the voice of the device. */
export function say(
  text: string,
  language: string,
  speed: number,
  speaker: Speaker | null,
): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    const end = () => {
      clearTimeout(timer);
      isOver = true;
      if (endSentence === end) endSentence = null;
      resolve();
    };
    const endAfter = (time: number) => {
      clearTimeout(timer);
      timer = setTimeout(end, time);
    };
    const useDevice = () => {
      if (isOver) return;
      const speech = speechOf(text, language, speed);
      // A device without a voice waits about as long as the others need.
      endAfter(3000 + (text.length * 70) / speed);
      // Some browsers never say that a voice has stopped.
      speech.onstart = () => endAfter(5000 + (text.length * 400) / speed);
      speech.onend = end;
      speech.onerror = end;
      speechSynthesis.speak(speech);
    };
    endSentence = end;
    if (!speaker) return useDevice();
    getSound(text, speaker).then((sound) => {
      if (isOver) return;
      endAfter(5000 + (text.length * 200) / speed);
      play(sound, speed, end);
    }, useDevice);
  });
}

function speechOf(text: string, language: string, speed: number) {
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = language === 'en' ? 'en-US' : language;
  speech.rate = 0.9 * speed;
  return speech;
}

// Phones let only a player that was used in a tap start by itself later, so there is one for everything.
let player: HTMLAudioElement | null = null;

function play(sound: Blob, speed: number, end: () => void) {
  player ??= new Audio();
  URL.revokeObjectURL(player.src);
  player.src = URL.createObjectURL(sound);
  // Slower than this, a recorded voice sounds sleepy.
  player.playbackRate = Math.max(0.75, speed);
  player.onended = end;
  player.onerror = end;
  player.play().catch(end);
}

export function stopSound() {
  if (canSpeak()) speechSynthesis.cancel();
  player?.pause();
  endSentence?.();
}

const shortSilence =
  'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

/** Phones let an app speak by itself only after it has spoken once during a tap. */
export function unlockSound() {
  if (!canSpeak() || get().minimized) return;
  const silence = speechOf(' ', 'en', 1);
  silence.volume = 0;
  speechSynthesis.speak(silence);
  player ??= new Audio();
  player.src = shortSilence;
  player.play().catch(() => {});
}

useApp.subscribe((state, before) => {
  const isNowMinimized = state.minimized && !before.minimized;
  const wasClosed = before.book !== null && state.book === null;
  if (isNowMinimized || wasClosed) stopSound();
});
