import { useEffect, useState } from 'react';
import { Home } from './home/Home.tsx';
import { Notice } from './ui/Notice.tsx';
import { PasswordCard, StopCard, SwapCard } from './ui/Questions.tsx';
import { Reader } from './reader/Reader.tsx';
import { openFile } from './reading.ts';
import { startReading } from './room/together.ts';
import { useApp } from './state.ts';

export function App() {
  const hasBook = useApp((state) => state.book !== null);
  const theme = useApp((state) => state.look.theme);
  const minimized = useApp((state) => state.minimized);
  const opening = useApp((state) => state.opening);
  const isDropping = useDroppedFiles();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className={minimized ? 'app minimized' : 'app'}>
      {hasBook ? <Reader /> : <Home />}
      {opening && (
        <div className="opening" role="status">
          <span className="opening-line" />
          Opening {opening}
        </div>
      )}
      {isDropping && <div className="drop-here">Drop the PDF to open it</div>}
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
      if (file) void startReading(() => openFile(file));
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
