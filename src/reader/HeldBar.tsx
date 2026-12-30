import { Highlighter, Volume2, X } from 'lucide-react';
import { useEffect } from 'react';
import { textBetween } from '../book/pageText.ts';
import { pageText } from '../reading.ts';
import { addMark, showFinger } from '../room/together.ts';
import { get, set, useApp } from '../state.ts';
import { languageOf } from '../words/languages.ts';
import { canSpeak, speak } from '../words/speech.ts';

/** What to do with the words I just highlighted. Without a choice the colour fades after a while. */
export function HeldBar() {
  const held = useApp((state) => state.held);
  const isDone = held?.done ?? false;

  useEffect(() => {
    if (!isDone) return;
    const timer = setTimeout(() => set({ held: null }), 9000);
    return () => clearTimeout(timer);
  }, [held, isDone]);

  if (!held || !isDone) return null;
  const useWords = async (use: (words: string, language: string) => void) => {
    const { book } = get();
    if (!book) return;
    const { words } = await pageText(book, held.page);
    const heldWords = textBetween(words, held.from, held.to);
    use(heldWords, languageOf(heldWords, words.map((one) => one.text)));
  };
  return (
    <div className="held-bar" role="toolbar" aria-label="Highlighted words">
      <button
        onClick={() =>
          useWords((words) => {
            addMark(held.page, held.from, held.to, words);
            set({ held: null });
          })
        }
      >
        <Highlighter size={18} aria-hidden="true" />
        Keep highlight
      </button>
      {canSpeak() && (
        <button onClick={() => useWords(speak)}>
          <Volume2 size={18} aria-hidden="true" />
          Hear it
        </button>
      )}
      <button
        aria-label="Remove"
        onClick={() => {
          set({ held: null });
          showFinger(null);
        }}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
