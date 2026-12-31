import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import './styles/index.css';
import { App } from './App.tsx';
import { readShelf, saveNow } from './book/shelf.ts';
import { startQuizzing } from './quiz/quiz.ts';
import { startRoom } from './room/startRoom.ts';
import { ignoreStrayTaps } from './ui/strayTaps.ts';
import { startListening } from './voice/listening.ts';

void readShelf();
startRoom();
startListening();
startQuizzing();
ignoreStrayTaps();
// In Safari a pinch would zoom the whole app instead of the page.
document.addEventListener('gesturestart', (event) => event.preventDefault());
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

createRoot(document.getElementById('root')!).render(<App />);
