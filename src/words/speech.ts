import { get, useApp } from '../state.ts';

export const canSpeak = () => 'speechSynthesis' in window;

/** Says something aloud. Free4Talk asks apps to stay silent while minimized. */
export function speak(text: string, language = 'en', tellSpeaking?: (isSpeaking: boolean) => void) {
  if (!canSpeak() || get().minimized || !text) return;
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = language === 'en' ? 'en-US' : language;
  speech.rate = 0.9;
  speech.onstart = () => tellSpeaking?.(true);
  speech.onend = () => tellSpeaking?.(false);
  speech.onerror = () => tellSpeaking?.(false);
  speechSynthesis.speak(speech);
}

export function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel();
}

useApp.subscribe((state, before) => {
  const isNowMinimized = state.minimized && !before.minimized;
  const wasClosed = before.book !== null && state.book === null;
  if (isNowMinimized || wasClosed) stopSpeaking();
});
