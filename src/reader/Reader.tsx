import { useEffect, useState } from 'react';
import { QuizCard } from '../quiz/QuizCard.tsx';
import { closeQuiz, isQuizOpen } from '../quiz/quiz.ts';
import { watchPages } from '../room/sharedPages.ts';
import { turnTo } from '../room/roomPage.ts';
import { get, set, type Sheet, useApp } from '../state.ts';
import { lowFrame, oneRowFrame, useMedia } from '../ui/useMedia.ts';
import { TapToHear, VoiceOffer, VoiceQuestion } from '../voice/VoiceControls.tsx';
import { VoicesSheet } from '../voice/VoicesSheet.tsx';
import { WordCard } from '../words/WordCard.tsx';
import { ContentsSheet } from './ContentsSheet.tsx';
import { HeldBar } from './HeldBar.tsx';
import { Hint } from './Hint.tsx';
import { LookSheet } from './LookSheet.tsx';
import { Pages, scrollPage, turnBack } from './page/Pages.tsx';
import { PeopleSheet } from './PeopleSheet.tsx';
import { Rail } from './Rail.tsx';
import { SizeControl } from './SizeControl.tsx';
import { TopBar } from './TopBar.tsx';
import { ControlBar, hasAsker, hasControlBar, SmallControlBar } from './ControlBar.tsx';

export function Reader() {
  const areBarsShown = useApp((state) => state.areBarsShown);
  const sheet = useApp((state) => state.sheet);
  const minimized = useApp((state) => state.minimized);
  const view = useApp((state) => state.look.view);
  const book = useApp((state) => state.book);
  const page = useApp((state) => state.page);
  const quizPage = useApp((state) => state.quiz?.question.page);
  const hasBar = useApp((state) => hasControlBar(state) || hasAsker(state));
  useKeys();
  useEffect(watchPages, [book, page, quizPage]);

  return (
    <div
      className={`reader ${areBarsShown && !minimized ? '' : 'bars-off'} view-${view} ${hasBar ? 'with-control-bar' : ''}`}
    >
      <Pages />
      <p className="for-screen-readers" role="status">
        Page {page + 1} of {book?.pageCount}
      </p>
      {minimized ? <SmallControlBar /> : <Tools sheet={sheet} />}
    </div>
  );
}

/** Keeps a closed sheet for 180 ms more, the length of its closing animation in sheets.css. */
function useDelayedClose(sheet: Sheet): Sheet {
  const [last, setLast] = useState(sheet);
  useEffect(() => {
    const timer = setTimeout(() => setLast(sheet), sheet ? 0 : 180);
    return () => clearTimeout(timer);
  }, [sheet]);
  return sheet ?? last;
}

function Tools({ sheet }: { sheet: Sheet }) {
  const shown = useDelayedClose(sheet);
  const isLow = useMedia(lowFrame);
  const hasOneRow = useMedia(oneRowFrame);
  return (
    <>
      <TopBar>
        {hasOneRow && <ControlBar />}
        {isLow && <Rail />}
      </TopBar>
      {!hasOneRow && (
        <div className="bottom">
          <ControlBar />
          {!isLow && <Rail />}
        </div>
      )}
      <SizeControl className="size size-corner" />
      <Hint />
      <HeldBar />
      <TapToHear />
      <VoiceOffer />
      <WordCard />
      {/* A sheet that is closing takes no more keys and taps. */}
      <div className={sheet ? undefined : 'leaving'} inert={!sheet}>
        {shown === 'contents' && <ContentsSheet />}
        {shown === 'look' && <LookSheet />}
        {shown === 'voices' && <VoicesSheet />}
        {shown === 'people' && <PeopleSheet />}
      </div>
      <QuizCard />
      <VoiceQuestion />
    </>
  );
}

function useKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { page, book, sheet, openWord, held } = get();
      if (!book || event.metaKey || event.ctrlKey || event.altKey) return;
      // The page behind the quiz must not move.
      if (isQuizOpen(get())) {
        if (event.key === 'Escape') closeQuiz();
        return;
      }
      if (event.key === 'Escape') {
        if (sheet || openWord || held) set({ sheet: null, openWord: null, held: null });
        return;
      }
      const target = event.target as HTMLElement;
      if (sheet || target.closest('input, textarea, select')) return;

      const nextPage = Math.min(page + 1, book.pageCount - 1);
      // Less than the space between the bars, so no line is skipped in a low window.
      const step = Math.min(400, innerHeight - 190);
      switch (event.key) {
        case 'ArrowRight':
          turnTo(nextPage);
          break;
        case 'ArrowLeft':
          turnTo(Math.max(page - 1, 0));
          break;
        case 'PageDown':
          if (!scrollPage(step)) turnTo(nextPage);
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
          // The space bar presses a button that has the focus.
          if (target.closest('button')) return;
          if (!scrollPage(event.shiftKey ? -step : step) && !event.shiftKey) turnTo(nextPage);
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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
