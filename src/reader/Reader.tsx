import { useEffect } from 'react';
import { turnTo, watchPages } from '../room/together.ts';
import { get, set, useApp, type Sheet } from '../state.ts';
import { ContentsSheet } from './ContentsSheet.tsx';
import { HeldBar } from './HeldBar.tsx';
import { Hint } from './Hint.tsx';
import { LookSheet } from './LookSheet.tsx';
import { Pages, scrollPage } from './Pages.tsx';
import { PeopleSheet } from './PeopleSheet.tsx';
import { Rail } from './Rail.tsx';
import { TopBar } from './TopBar.tsx';
import { showsTurns, SmallTurnBar, TurnBar } from './TurnBar.tsx';
import { WordCard } from './WordCard.tsx';

export function Reader() {
  const bars = useApp((state) => state.barsShown);
  const sheet = useApp((state) => state.sheet);
  const minimized = useApp((state) => state.minimized);
  const view = useApp((state) => state.look.view);
  const page = useApp((state) => state.page);
  const hasTurns = useApp(showsTurns);
  useKeys();
  useEffect(watchPages, [page]);

  return (
    <div className={`reader ${bars && !minimized ? 'bars-on' : 'bars-off'} view-${view} ${hasTurns ? 'with-turns' : ''}`}>
      <Pages />
      {minimized ? <SmallTurnBar /> : <Tools sheet={sheet} />}
    </div>
  );
}

function Tools({ sheet }: { sheet: Sheet }) {
  return (
    <>
      <TopBar />
      <div className="bottom">
        <TurnBar />
        <Rail />
      </div>
      <Hint />
      <HeldBar />
      <WordCard />
      {sheet === 'contents' && <ContentsSheet />}
      {sheet === 'look' && <LookSheet />}
      {sheet === 'people' && <PeopleSheet />}
    </>
  );
}

function useKeys() {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea') || event.metaKey || event.ctrlKey || event.altKey) return;
      const { page, book, sheet, asked, held } = get();
      if (!book) return;
      const isButton = target.closest('button') !== null;
      switch (event.key) {
        case 'ArrowRight':
        case 'PageDown':
          turnTo(Math.min(page + 1, book.pageCount - 1));
          break;
        case 'ArrowLeft':
        case 'PageUp':
          turnTo(Math.max(page - 1, 0));
          break;
        case 'ArrowDown':
          scrollPage(90);
          break;
        case 'ArrowUp':
          scrollPage(-90);
          break;
        case ' ':
          if (isButton) return;
          if (!scrollPage(event.shiftKey ? -400 : 400) && !event.shiftKey) turnTo(Math.min(page + 1, book.pageCount - 1));
          break;
        case 'Home':
          turnTo(0);
          break;
        case 'End':
          turnTo(book.pageCount - 1);
          break;
        case 'Escape':
          if (sheet || asked || held) set({ sheet: null, asked: null, held: null });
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
