import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import './style.css';
import { App } from './App.tsx';
import { readShelf, saveNow } from './reading.ts';
import { startRoom } from './room/together.ts';
import { ignoreStrayTaps } from './ui/strayTaps.ts';

void readShelf();
startRoom();
ignoreStrayTaps();
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

createRoot(document.getElementById('root')!).render(<App />);
