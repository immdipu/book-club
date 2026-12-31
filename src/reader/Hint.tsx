import { Headphones, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isReadable, letterSize, type PageText } from '../pdf/pageText.ts';
import { QuizTip } from '../quiz/QuizCard.tsx';
import { canStartQuiz } from '../quiz/quiz.ts';
import { hasControl, otherReaders } from '../room/permissions.ts';
import { readSetting, saveSetting } from '../settings.ts';
import { changeLook, useApp } from '../state.ts';
import { canStartVoice } from '../voice/listening.ts';
import { canReadAloud } from '../voice/speech.ts';
import { usePageText } from './page/usePageText.ts';

/** How many of the tips are done. */
const seenKey = 'hints-seen';
const offeredKey = 'large-text-offered';

/** Letters under this many pixels are hard to read. */
const smallLetterSize = 10;

/** Shows the tips one at a time, each only once: turn the page, look up a word, highlight, listen together. */
export function Hint() {
  const book = useApp((state) => state.book)!;
  const page = useApp((state) => state.page);
  const isWordOpen = useApp((state) => state.openWord !== null);
  const hasHeldWords = useApp((state) => state.held !== null);
  const isBusy = useApp(
    (state) =>
      state.sheet !== null || state.notice !== null || state.voice !== null || state.quiz !== null,
  );
  const isTogether = useApp((state) => otherReaders(state).length > 0);
  const isInControl = useApp(hasControl);
  const isLed = useApp((state) => state.following) && !isInControl;
  const canListen = useApp(canStartVoice) && canReadAloud();
  const isListening = useApp((state) => state.isLeadingVoice);
  const text = usePageText(book, page);
  const hasSmallLetters = useSmallLetters(text);
  const isZoomedOut = useApp((state) => state.look.zoom < 1);
  const [seen, setSeen] = useState(() => Number(readSetting(seenKey) ?? 0));
  const [firstPage] = useState(page);
  const [wasOffered, setWasOffered] = useState(() => readSetting(offeredKey) !== null);

  const wordCount = useApp((state) => state.words.length);
  const [oldWordCount, setOldWordCount] = useState(wordCount);
  const canPlay = useApp((state) => canStartQuiz(state) && state.quiz === null);

  const isTouch = matchMedia('(pointer: coarse)').matches;
  // The first tip is about swiping. With a mouse there are arrows beside the page, and people who follow
  // would only swipe away from the others.
  const step = seen === 0 && (!isTouch || isLed) ? 1 : seen;
  const finish = (tip: number) => {
    setSeen(tip + 1);
    saveSetting(seenKey, String(tip + 1));
  };
  useEffect(() => {
    if (step === 0 && page !== firstPage) finish(0);
    if (step === 1 && isWordOpen) finish(1);
    if (step <= 2 && hasHeldWords) finish(2);
    if (step === 3 && isListening) finish(3);
  }, [page, isWordOpen, hasHeldWords, isListening, step]);

  if (isWordOpen || hasHeldWords || isBusy) return null;

  if (hasSmallLetters && !isZoomedOut && !wasOffered) {
    const answer = () => {
      setWasOffered(true);
      saveSetting(offeredKey, '1');
    };
    return <LargeTextOffer onAnswer={answer} />;
  }

  const newWordCount = wordCount - oldWordCount;
  if (newWordCount >= 5 && canPlay) {
    return <QuizTip count={newWordCount} onClose={() => setOldWordCount(wordCount)} />;
  }

  const hasWords = text !== null && text.words.length > 20;
  if (step > 3 || (step === 3 && !canListen) || (step > 0 && !hasWords)) return null;
  let whoSeesIt = '';
  if (isTogether) whoSeesIt = isInControl ? 'Everyone sees it' : 'Only you see it';
  const tips = [
    'Swipe to turn the page',
    `${isTouch ? 'Tap' : 'Click'} any word to see what it means`,
    `${isTouch ? 'Hold a word and slide' : 'Drag over words'} to highlight. ${whoSeesIt}`,
    <span key="listen">
      {isTouch ? 'Tap' : 'Click'} <Headphones size={16} aria-label="Listen together" /> and the app
      reads aloud{isTogether && ' to everyone'}
    </span>,
  ];
  return (
    <div className="hint" key={step}>
      {tips[step]}
      <button onClick={() => finish(step)}>OK</button>
    </div>
  );
}

function LargeTextOffer({ onAnswer }: { onAnswer: () => void }) {
  return (
    <div className="hint">
      Too small to read?
      <button
        onClick={() => {
          onAnswer();
          changeLook({ view: 'text' });
        }}
      >
        Large text
      </button>
      <button className="hint-close" aria-label="Close" onClick={onAnswer}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function useSmallLetters(text: PageText | null): boolean {
  const view = useApp((state) => state.look.view);
  const [isSmall, setIsSmall] = useState(false);
  useEffect(() => {
    const paper = document.querySelector('.panel:not([inert]) .paper');
    if (view !== 'page' || !paper || !text || !isReadable(text)) {
      setIsSmall(false);
      return;
    }
    // The page changes its size with the zoom, and when Free4Talk minimizes the app or opens it again.
    const observer = new ResizeObserver(() =>
      setIsSmall(letterSize(text) * paper.clientHeight < smallLetterSize),
    );
    observer.observe(paper);
    return () => observer.disconnect();
  }, [text, view]);
  return isSmall;
}
