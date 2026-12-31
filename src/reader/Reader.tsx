import { useEffect, useState } from 'react';
import { QuizCard } from '../quiz/QuizCard.tsx';
import { closeQuiz, isQuizOpen } from '../quiz/quiz.ts';
import { ContentsSheet } from './ContentsSheet.tsx';
import { HeldBar } from './HeldBar.tsx';
import { Hint } from './Hint.tsx';
import { LookSheet } from './LookSheet.tsx';
import { PeopleSheet } from './PeopleSheet.tsx';
import { Rail } from './Rail.tsx';
import { SizeControl } from './SizeControl.tsx';
import { TopBar } from './TopBar.tsx';
import { hasTurnBar, SmallTurnBar, TurnBar } from './TurnBar.tsx';
import { Pages, scrollPage, turnBack } from './page/Pages.tsx';
import { watchPages } from '../room/sharedPages.ts';
import { turnTo } from '../room/turns.ts';
import { get, set, type Sheet, useApp } from '../state.ts';
import { lowFrame, oneRowFrame, useMedia } from '../ui/useMedia.ts';
import { TapToHear, VoiceOffer, VoiceQuestion } from '../voice/VoiceButton.tsx';
import { WordCard } from '../words/WordCard.tsx';

export function Reader() {
  const bars = useApp((state) => state.barsShown);
  const sheet = useApp((state) => state.sheet);
  const minimized = useApp((state) => state.minimized);
  const view = useApp((state) => state.look.view);
  const book = useApp((state) => state.book);
  const page = useApp((state) => state.page);
  const quizPage = useApp((state) => state.quiz?.question.page);
  const hasTurns = useApp(hasTurnBar);
  useKeys();
  useEffect(watchPages, [book, page, quizPage]);

  return (
    <div
      className={`reader ${bars && !minimized ? 'bars-on' : 'bars-off'} view-${view} ${hasTurns ? 'with-turns' : ''}`}
    >
      <Pages />
      <p className="for-screen-readers" role="status">
        Page {page + 1} of {book?.pageCount}
      </p>
      {minimized ? <SmallTurnBar /> : <Tools sheet={sheet} />}
    </div>
  );
}

/** A sheet that was closed stays for a moment, so it can leave as softly as it came. */
function useSoftEnd(sheet: Sheet): Sheet {
  const [last, setLast] = useState(sheet);
  useEffect(() => {
    const timer = setTimeout(() => setLast(sheet), sheet ? 0 : 180);
    return () => clearTimeout(timer);
  }, [sheet]);
  return sheet ?? last;
}

function Tools({ sheet }: { sheet: Sheet }) {
  const shown = useSoftEnd(sheet);
  const isLow = useMedia(lowFrame);
  const hasOneRow = useMedia(oneRowFrame);
  return (
    <>
      <TopBar>
        {hasOneRow && <TurnBar />}
        {isLow && <Rail />}
      </TopBar>
      {!hasOneRow && (
        <div className="bottom">
          <TurnBar />
          {!isLow && <Rail />}
        </div>
      )}
      <SizeControl className="size size-corner" />
      <Hint />
      <HeldBar />
      <TapToHear />
      <VoiceOffer />
      <WordCard />
      {/* Keys and taps in that moment belong to the page. */}
      <div className={sheet ? undefined : 'leaving'} inert={!sheet}>
        {shown === 'contents' && <ContentsSheet />}
        {shown === 'look' && <LookSheet />}
        {shown === 'people' && <PeopleSheet />}
      </div>
      <QuizCard />
      <VoiceQuestion />
    </>
  );
}

function useKeys() {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const { page, book, sheet, asked, held } = get();
      if (!book || event.metaKey || event.ctrlKey || event.altKey) return;
      // The page behind a quiz stays where it is.
      if (isQuizOpen(get())) {
        if (event.key === 'Escape') closeQuiz();
        return;
      }
      if (event.key === 'Escape') {
        if (sheet || asked || held) set({ sheet: null, asked: null, held: null });
        return;
      }
      // While someone types or chooses from a list, the other keys belong to that.
      if (sheet || target.closest('input, textarea, select')) return;
      const isButton = target.closest('button') !== null;
      // Less than what fits between the bars, so no line is skipped in a low window.
      const step = Math.min(400, innerHeight - 190);
      switch (event.key) {
        case 'ArrowRight':
          turnTo(Math.min(page + 1, book.pageCount - 1));
          break;
        case 'ArrowLeft':
          turnTo(Math.max(page - 1, 0));
          break;
        case 'PageDown':
          if (!scrollPage(step)) turnTo(Math.min(page + 1, book.pageCount - 1));
          break;
        case 'PageUp':
          if (!scrollPage(-step) && page > 0) turnBack();
          break;
        case 'ArrowDown':
          scrollPage(90);
          break;
        case 'ArrowUp':
          scrollPage(-90);
          break;
        case ' ':
          if (isButton) return;
          if (!scrollPage(event.shiftKey ? -step : step) && !event.shiftKey)
            turnTo(Math.min(page + 1, book.pageCount - 1));
          break;
        case 'Home':
          turnTo(0);
          break;
        case 'End':
          turnTo(book.pageCount - 1);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
}
