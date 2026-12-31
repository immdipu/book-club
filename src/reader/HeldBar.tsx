import { Highlighter, Square, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { textBetween } from '../book/pageText.ts';
import { pageText } from '../reading.ts';
import { addMark, showFinger } from '../room/together.ts';
import { get, set, useApp } from '../state.ts';
import { languageOf } from '../words/languages.ts';
import { canSpeak, speak, stopSpeaking } from '../words/speech.ts';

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
    use(heldWords, languageOf(heldWords, words.map((one) => one.text)));
  };
  const hear = () => useWords((words, language) => speak(words, language, setSpeaking));
  return (
    <div className={isLow ? 'held-bar at-top' : 'held-bar'} role="toolbar" aria-label="Highlighted words">
      <button
        onClick={() =>
          useWords((words) => {
            addMark(held.page, held.from, held.to, words);
            set({ held: null });
          })
        }
      >
        <Highlighter size={16} aria-hidden="true" />
        Keep highlight
      </button>
      {canSpeak() && (
        <button aria-pressed={isSpeaking} onClick={isSpeaking ? stop : hear}>
          {isSpeaking ? <Square size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          {isSpeaking ? 'Stop' : 'Hear it'}
        </button>
      )}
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
  const words = document.querySelectorAll(`.panel:not([inert]) :is(.stroke.live, [data-word="${lastWord}"])`);
  const last = words[words.length - 1];
  if (!last) return false;
  const barsBelow = parseFloat(getComputedStyle(last).getPropertyValue('--bottom'));
  return last.getBoundingClientRect().bottom > innerHeight - barsBelow - 70;
}
