import { flushSync } from 'react-dom';

/** The browser draws the way from the old screen to the new one, as home.css says. An old browser just shows the new one. */
export function smoothly(change: () => void): Promise<void> {
  if (!document.startViewTransition) {
    change();
    return Promise.resolve();
  }
  const transition = document.startViewTransition(() => flushSync(change));
  // It fails when something interrupts the movement. The new screen is there anyway.
  transition.ready.catch(() => {});

  // While it moves, the browser gives every tap to the whole page. So a tap ends the movement.
  const end = () => transition.skipTransition();
  // And the second click of a double click does not take the cursor out of the field.
  const keepCursor = (event: Event) => event.preventDefault();
  window.addEventListener('pointerdown', end);
  window.addEventListener('mousedown', keepCursor);
  return transition.finished.finally(() => {
    window.removeEventListener('pointerdown', end);
    window.removeEventListener('mousedown', keepCursor);
  });
}
