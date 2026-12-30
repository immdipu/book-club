import { get, useApp } from '../state.ts';

export const canSpeak = () => 'speechSynthesis' in window;

/** Says something aloud. Free4Talk asks apps to stay silent while minimized. */
export function speak(text: string, language = 'en') {
  if (!canSpeak() || get().minimized || !text) return;
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = language === 'en' ? 'en-US' : language;
  speech.rate = 0.9;
  speechSynthesis.speak(speech);
}

useApp.subscribe((state, before) => {
  const isNowMinimized = state.minimized && !before.minimized;
  const wasClosed = before.book !== null && state.book === null;
  if (canSpeak() && (isNowMinimized || wasClosed)) speechSynthesis.cancel();
});
