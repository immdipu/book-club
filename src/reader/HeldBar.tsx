import { Highlighter, Volume2, X } from 'lucide-react';
import { useEffect } from 'react';
import { textBetween } from '../book/pageText.ts';
import { pageText } from '../reading.ts';
import { addMark, showFinger } from '../room/together.ts';
import { get, set, useApp } from '../state.ts';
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
  const words = async () => {
    const { book } = get();
    if (!book) return '';
    const text = await pageText(book, held.page);
    return textBetween(text.words, held.from, held.to);
  };
  return (
    <div className="held-bar" role="toolbar" aria-label="Highlighted words">
      <button
        onClick={async () => {
          const text = await words();
          addMark(held.page, held.from, held.to, text);
          set({ held: null });
          showFinger(null);
        }}
      >
        <Highlighter size={18} aria-hidden="true" />
        Keep highlight
      </button>
      {canSpeak() && (
        <button onClick={async () => speak(await words())}>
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
