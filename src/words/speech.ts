import { get, useApp } from '../state.ts';

export const canSpeak = () => 'speechSynthesis' in window;

function speechOf(text: string, language: string, speed: number) {
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = language === 'en' ? 'en-US' : language;
  speech.rate = 0.9 * speed;
  return speech;
}

/** The words this person chose to hear, and not the page that is read to everyone. */
let ownWords: SpeechSynthesisUtterance | null = null;

/** Says something aloud. Free4Talk asks apps to stay silent while minimized. */
export function speak(text: string, language = 'en', tellSpeaking?: (isSpeaking: boolean) => void) {
  if (!canSpeak() || get().minimized || !text) return;
  hush();
  const speech = speechOf(text, language, get().look.speed);
  const end = () => {
    if (ownWords === speech) ownWords = null;
    tellSpeaking?.(false);
  };
  speech.onstart = () => tellSpeaking?.(true);
  speech.onend = end;
  speech.onerror = end;
  ownWords = speech;
  speechSynthesis.speak(speech);
}

/** Stops the words this person chose to hear. */
export function stopSpeaking() {
  if (ownWords) hush();
}

let endSentence: (() => void) | null = null;

/** Says one sentence of the page and waits until it is over. A device without a voice waits about as long. */
export function say(text: string, language: string, speed: number): Promise<void> {
  return new Promise((resolve) => {
    const speech = speechOf(text, language, speed);
    let timer = setTimeout(end, 3000 + (text.length * 70) / speed);
    function end() {
      clearTimeout(timer);
      if (endSentence === end) endSentence = null;
      resolve();
    }
    speech.onstart = () => {
      clearTimeout(timer);
      // Some browsers never say that a voice has stopped.
      timer = setTimeout(end, 5000 + (text.length * 400) / speed);
    };
    speech.onend = end;
    speech.onerror = end;
    endSentence = end;
    speechSynthesis.speak(speech);
  });
}

export function hush() {
  if (canSpeak()) speechSynthesis.cancel();
  endSentence?.();
}

/** Phones let an app speak by itself only after it has spoken once during a tap. */
export function wakeVoice() {
  if (!canSpeak() || get().minimized) return;
  const silence = speechOf(' ', 'en', 1);
  silence.volume = 0;
  speechSynthesis.speak(silence);
}

useApp.subscribe((state, before) => {
  const isNowMinimized = state.minimized && !before.minimized;
  const wasClosed = before.book !== null && state.book === null;
  if (isNowMinimized || wasClosed) hush();
});
