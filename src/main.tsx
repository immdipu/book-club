import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import './style.css';
import { App } from './App.tsx';
import { startListening } from './reader/listening.ts';
import { startQuizzing } from './reader/quizzing.ts';
import { readShelf, saveNow } from './reading.ts';
import { startRoom } from './room/together.ts';
import { ignoreStrayTaps } from './ui/strayTaps.ts';

void readShelf();
startRoom();
startListening();
startQuizzing();
ignoreStrayTaps();
// Two fingers make the book bigger, never the whole app.
document.addEventListener('gesturestart', (event) => event.preventDefault());
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

createRoot(document.getElementById('root')!).render(<App />);
