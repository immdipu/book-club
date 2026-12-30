import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import './style.css';
import { App } from './App.tsx';
import { loadLibrary, saveNow } from './reading.ts';
import { startRoom } from './room/together.ts';

void loadLibrary();
startRoom();
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

createRoot(document.getElementById('root')!).render(<App />);
