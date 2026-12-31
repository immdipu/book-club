import { Highlighter, Square, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { pageText } from '../book/currentBook.ts';
import { textBetween } from '../pdf/pageText.ts';
import { addMark, showFinger } from '../room/highlights.ts';
import type { Mood } from '../room/messages.ts';
import { hasControl } from '../room/permissions.ts';
import { get, set, useApp } from '../state.ts';
import { canSpeak, speak, stopSpeaking } from '../voice/speech.ts';
import { languageOf } from '../words/languages.ts';
import { moods } from './moods.ts';

/** The buttons for the words that were just highlighted. Without a choice the highlight goes away. */
export function HeldBar() {
  const held = useApp((state) => state.held);
  const isDone = held?.done ?? false;
  // Reactions are for the others to see, and a second voice would talk over the one of the room.
  const isForEveryone = useApp(hasControl);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const isLow = useMemo(() => held !== null && isDone && isLowOnScreen(held.to), [held, isDone]);

  useEffect(() => {
    if (!isDone || isSpeaking) return;
    const timer = setTimeout(() => set({ held: null }), 9000);
    return () => clearTimeout(timer);
  }, [held, isDone, isSpeaking]);

  const stop = () => {
    stopSpeaking();
    setIsSpeaking(false);
  };
  // Stop the voice when the words are let go or the page turns.
  useEffect(() => {
    if (!isDone) return;
    return stop;
  }, [held, isDone]);

  if (!held || !isDone) return null;

  const withHeldWords = async (action: (text: string, language: string) => void) => {
    const { book } = get();
    if (!book) return;
    const { words } = await pageText(book, held.page);
    const text = textBetween(words, held.from, held.to);
    const pageWords = words.map((word) => word.text);
    action(text, languageOf(text, pageWords));
  };
  const keep = (mood?: Mood) =>
    withHeldWords((text) => {
      addMark(held.page, held.from, held.to, text, mood);
      set({ held: null });
    });
  const hear = () => withHeldWords((text, language) => speak(text, language, setIsSpeaking));

  return (
    <div
      className={isLow ? 'held-bar at-top' : 'held-bar'}
      role="toolbar"
      aria-label="Highlighted words"
    >
      <button aria-label="Keep highlight" onClick={() => keep()}>
        <Highlighter size={16} aria-hidden="true" />
        <span>
          Keep<span className="held-more"> highlight</span>
        </span>
      </button>
      {isForEveryone && canSpeak() && (
        <button
          aria-label={isSpeaking ? 'Stop' : 'Hear it'}
          aria-pressed={isSpeaking}
          onClick={isSpeaking ? stop : hear}
        >
          {isSpeaking ? (
            <Square size={16} aria-hidden="true" />
          ) : (
            <Volume2 size={16} aria-hidden="true" />
          )}
          <span className="held-more">{isSpeaking ? 'Stop' : 'Hear it'}</span>
        </button>
      )}
      {isForEveryone &&
        moods.map(({ mood, emoji, name }) => (
          <button
            key={mood}
            className="held-mood"
            aria-label={name}
            title={name}
            onClick={() => keep(mood)}
          >
            {emoji}
          </button>
        ))}
      <button
        aria-label="Remove"
        onClick={() => {
          set({ held: null });
          showFinger(null);
        }}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** True when the bar at the bottom would cover the highlighted words. */
function isLowOnScreen(lastWord: number): boolean {
  const words = document.querySelectorAll(
    `.panel:not([inert]) :is(.stroke.live, [data-word="${lastWord}"])`,
  );
  const last = words[words.length - 1];
  if (!last) return false;
  const barsBelow = parseFloat(getComputedStyle(last).getPropertyValue('--bottom'));
  return last.getBoundingClientRect().bottom > innerHeight - barsBelow - 70;
}
