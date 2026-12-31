import { useEffect, useState, type CSSProperties } from 'react';
import { Home, PdfPicker } from './home/Home.tsx';
import { Notice } from './ui/Notice.tsx';
import { inkOf } from './ui/Profile.tsx';
import { OpeningCover, PasswordCard, StopCard, SwapCard } from './ui/Questions.tsx';
import { Reader } from './reader/Reader.tsx';
import { TurnBar } from './reader/TurnBar.tsx';
import { openFile } from './reading.ts';
import { startReading } from './room/together.ts';
import { useApp } from './state.ts';

export function App() {
  const hasBook = useApp((state) => state.book !== null);
  const theme = useApp((state) => state.look.theme);
  const minimized = useApp((state) => state.minimized);
  const ink = useApp((state) => state.ink);
  const isDropping = useDroppedFiles();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div
      className={minimized ? 'app minimized' : 'app'}
      style={{ '--mine': inkOf(ink) } as CSSProperties}
    >
      {hasBook ? <Reader /> : <Home />}
      {/* Somebody may ask the host about another book while the host looks at the shelf. */}
      {!hasBook && <TurnBar />}
      <PdfPicker />
      {isDropping && <div className="drop-here">Drop the PDF to open it</div>}
      <OpeningCover />
      <PasswordCard />
      <SwapCard />
      <StopCard />
      <Notice />
    </div>
  );
}

function useDroppedFiles() {
  const [isDropping, setDropping] = useState(false);
  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout>;
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      clearTimeout(leaving);
      setDropping(true);
      // The browser repeats "dragover" while the file is above the app, and stops when it leaves.
      leaving = setTimeout(() => setDropping(false), 200);
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      setDropping(false);
      const file = event.dataTransfer?.files[0];
      if (file) void startReading((signal) => openFile(file, signal));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return isDropping;
}
