import { useEffect, useState, type CSSProperties } from 'react';
import { openFile } from './book/openBook.ts';
import { Home, PdfPicker } from './home/Home.tsx';
import { Reader } from './reader/Reader.tsx';
import { TurnBar } from './reader/TurnBar.tsx';
import { startReading } from './room/opening.ts';
import { useApp } from './state.ts';
import { Notice } from './ui/Notice.tsx';
import { inkOf } from './ui/Profile.tsx';
import { OpeningCover, PasswordCard, StopCard, SwapCard } from './ui/Questions.tsx';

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
      {/* The host can be asked about another book while on the home screen. */}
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
  const [isDropping, setIsDropping] = useState(false);
  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout>;
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      clearTimeout(hideTimer);
      setIsDropping(true);
      // "dragover" repeats while the file is over the app, and stops when it leaves.
      hideTimer = setTimeout(() => setIsDropping(false), 200);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      setIsDropping(false);
      const file = event.dataTransfer?.files[0];
      if (file) void startReading((signal) => openFile(file, signal));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  return isDropping;
}
