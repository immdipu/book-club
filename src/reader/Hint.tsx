import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readSetting, saveSetting } from '../book/library.ts';
import { isReadable, letterSize, type PageText } from '../book/pageText.ts';
import { isMyTurn } from '../room/together.ts';
import { changeLook, useApp } from '../state.ts';
import { usePageText } from './usePageText.ts';

const seenKey = 'hints-seen';
const offeredKey = 'large-text-offered';
const readSeen = () => Number(readSetting(seenKey) ?? 0);

/** Letters under this many pixels are hard to read. */
const smallLetters = 10;

/** Short tips, one at a time, only the first time. */
export function Hint() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const asked = useApp((state) => state.asked !== null);
  const held = useApp((state) => state.held !== null);
  const isBusy = useApp((state) => state.sheet !== null || state.notice !== null);
  const together = useApp((state) => state.together && state.people.length > 1);
  const isLed = useApp((state) => state.together && state.following && !isMyTurn());
  const text = usePageText(book, page);
  const isSmall = useSmallLetters(text);
  const [seen, setSeen] = useState(readSeen);
  const [firstPage] = useState(page);
  const [wasOffered, setOffered] = useState(() => readSetting(offeredKey) !== null);

  const isTouch = matchMedia('(pointer: coarse)').matches;
  // With a mouse there are arrows beside the page, so turning it needs no tip.
  const step = seen === 0 && !isTouch ? 1 : seen;
  const finish = (one: number) => {
    setSeen(one + 1);
    saveSetting(seenKey, String(one + 1));
  };
  useEffect(() => {
    if (step === 0 && page !== firstPage && !isLed) finish(0);
    if (step === 1 && asked) finish(1);
    if (step <= 2 && held) finish(2);
  }, [page, isLed, asked, held, step]);

  if (asked || held || isBusy) return null;
  if (isSmall && !wasOffered) {
    const answer = () => {
      setOffered(true);
      saveSetting(offeredKey, '1');
    };
    return (
      <div className="hint">
        Too small to read?
        <button
          onClick={() => {
            answer();
            changeLook({ view: 'text' });
          }}
        >
          Large text
        </button>
        <button className="hint-close" aria-label="Close" onClick={answer}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const hasWords = text !== null && text.words.length > 20;
  if (step > 2 || (step > 0 && !hasWords)) return null;
  const tips = [
    'Swipe to turn the page',
    'Tap any word to see what it means',
    `${isTouch ? 'Hold a word and slide' : 'Drag over words'} to highlight${together ? '. Everyone sees it' : ''}`,
  ];
  return (
    <div className="hint" key={step}>
      {tips[step]}
      <button onClick={() => finish(step)}>OK</button>
    </div>
  );
}

function useSmallLetters(text: PageText | null): boolean {
  const view = useApp((state) => state.look.view);
  const zoom = useApp((state) => state.look.zoom);
  const [isSmall, setSmall] = useState(false);
  useEffect(() => {
    const paper = document.querySelector('.panel:not([inert]) .paper');
    const canGrow = view === 'page' && paper !== null && text !== null && isReadable(text);
    setSmall(canGrow && letterSize(text) * paper.clientHeight < smallLetters);
  }, [text, view, zoom]);
  return isSmall;
}
