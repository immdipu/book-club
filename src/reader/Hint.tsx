import { Headphones, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isReadable, letterSize, type PageText } from '../pdf/pageText.ts';
import { QuizTip } from '../quiz/QuizCard.tsx';
import { canStartQuiz } from '../quiz/quiz.ts';
import { usePageText } from './page/usePageText.ts';
import { companions, isMyTurn } from '../room/permissions.ts';
import { readSetting, saveSetting } from '../settings.ts';
import { changeLook, useApp } from '../state.ts';
import { canStartVoice } from '../voice/listening.ts';
import { canSpeak } from '../voice/speech.ts';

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
  const isBusy = useApp(
    (state) =>
      state.sheet !== null || state.notice !== null || state.voice !== null || state.quiz !== null,
  );
  const together = useApp((state) => state.together && companions(state).length > 0);
  const isLed = useApp((state) => state.following && !isMyTurn(state)) && together;
  const mayListen = useApp(canStartVoice) && canSpeak();
  const isListening = useApp((state) => state.leadsVoice);
  const text = usePageText(book, page);
  const isSmall = useSmallLetters(text);
  const madeSmaller = useApp((state) => state.look.zoom < 1);
  const [seen, setSeen] = useState(readSeen);
  const [firstPage] = useState(page);
  const [wasOffered, setOffered] = useState(() => readSetting(offeredKey) !== null);

  const wordCount = useApp((state) => state.words.length);
  const [oldWords, setOldWords] = useState(wordCount);
  const mayPlay = useApp((state) => canStartQuiz(state) && state.quiz === null);

  const isTouch = matchMedia('(pointer: coarse)').matches;
  // With a mouse there are arrows beside the page, so turning it needs no tip. People who follow a reader don't need it
  // either: a swipe would only take them away from the others.
  const step = seen === 0 && (!isTouch || isLed) ? 1 : seen;
  const finish = (one: number) => {
    setSeen(one + 1);
    saveSetting(seenKey, String(one + 1));
  };
  useEffect(() => {
    if (step === 0 && page !== firstPage) finish(0);
    if (step === 1 && asked) finish(1);
    if (step <= 2 && held) finish(2);
    if (step === 3 && isListening) finish(3);
  }, [page, asked, held, isListening, step]);

  if (asked || held || isBusy) return null;
  if (isSmall && !madeSmaller && !wasOffered) {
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
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const newWords = wordCount - oldWords;
  if (newWords >= 5 && mayPlay)
    return <QuizTip count={newWords} onClose={() => setOldWords(wordCount)} />;

  const hasWords = text !== null && text.words.length > 20;
  if (step > 3 || (step === 3 && !mayListen) || (step > 0 && !hasWords)) return null;
  const tips = [
    'Swipe to turn the page',
    `${isTouch ? 'Tap' : 'Click'} any word to see what it means`,
    `${isTouch ? 'Hold a word and slide' : 'Drag over words'} to highlight or react${together ? '. Everyone sees it' : ''}`,
    <span key="listen">
      {isTouch ? 'Tap' : 'Click'} <Headphones size={16} aria-label="Listen together" /> and the app
      reads aloud{together && ' to everyone'}
    </span>,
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
  const [isSmall, setSmall] = useState(false);
  useEffect(() => {
    const paper = document.querySelector('.panel:not([inert]) .paper');
    if (view !== 'page' || !paper || !text || !isReadable(text)) {
      setSmall(false);
      return;
    }
    // The page grows with zoom, and also after Free4Talk's small window.
    const watch = new ResizeObserver(() =>
      setSmall(letterSize(text) * paper.clientHeight < smallLetters),
    );
    watch.observe(paper);
    return () => watch.disconnect();
  }, [text, view]);
  return isSmall;
}
