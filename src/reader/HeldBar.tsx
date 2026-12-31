import { Highlighter, Square, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { pageText } from '../book/currentBook.ts';
import { textBetween } from '../pdf/pageText.ts';
import { moods } from './moods.ts';
import { addMark, showFinger } from '../room/highlights.ts';
import type { Mood } from '../room/messages.ts';
import { get, set, useApp } from '../state.ts';
import { canSpeak, speak, stopSpeaking } from '../voice/speech.ts';
import { languageOf } from '../words/languages.ts';

/** What to do with the words I just highlighted. Without a choice the colour fades after a while. */
export function HeldBar() {
  const held = useApp((state) => state.held);
  const isDone = held?.done ?? false;
  const [isSpeaking, setSpeaking] = useState(false);
  const isLow = useMemo(() => held !== null && isDone && isLowOnScreen(held.to), [held, isDone]);

  useEffect(() => {
    if (!isDone || isSpeaking) return;
    const timer = setTimeout(() => set({ held: null }), 9000);
    return () => clearTimeout(timer);
  }, [held, isDone, isSpeaking]);
  const stop = () => {
    stopSpeaking();
    setSpeaking(false);
  };
  // The voice belongs to these words. It stops when they are let go, and when the page turns.
  useEffect(() => (isDone ? stop : undefined), [held, isDone]);

  if (!held || !isDone) return null;
  const useWords = async (use: (words: string, language: string) => void) => {
    const { book } = get();
    if (!book) return;
    const { words } = await pageText(book, held.page);
    const heldWords = textBetween(words, held.from, held.to);
    use(
      heldWords,
      languageOf(
        heldWords,
        words.map((one) => one.text),
      ),
    );
  };
  const keep = (mood?: Mood) =>
    useWords((words) => {
      addMark(held.page, held.from, held.to, words, mood);
      set({ held: null });
    });
  const hear = () => useWords((words, language) => speak(words, language, setSpeaking));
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
      {canSpeak() && (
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
      {moods.map(({ mood, emoji, name }) => (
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

/** Low on the page, the bar at the bottom would hide the words it is about. */
function isLowOnScreen(lastWord: number): boolean {
  const words = document.querySelectorAll(
    `.panel:not([inert]) :is(.stroke.live, [data-word="${lastWord}"])`,
  );
  const last = words[words.length - 1];
  if (!last) return false;
  const barsBelow = parseFloat(getComputedStyle(last).getPropertyValue('--bottom'));
  return last.getBoundingClientRect().bottom > innerHeight - barsBelow - 70;
}
