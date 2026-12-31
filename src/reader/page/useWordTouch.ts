import { useEffect, useRef } from 'react';
import { showFinger } from '../../room/highlights.ts';
import { get, set } from '../../state.ts';

/** Milliseconds until a still finger starts to highlight. */
const holdTime = 320;
/** Pixels a finger may move and still count as a tap. */
const tapTolerance = 10;

/**
 * A tap on a word asks for its meaning, and a tap beside the words shows or hides the bars.
 * Holding a finger down, or dragging with a mouse, highlights words. Others see that live.
 */
export function useWordTouch(
  page: number,
  findWord: (x: number, y: number, isHolding: boolean) => number,
) {
  const surface = useRef<HTMLDivElement>(null);
  const findWordRef = useRef(findWord);
  findWordRef.current = findWord;

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    let start: { x: number; y: number; word: number } | null = null;
    let isHolding = false;
    let hasMoved = false;
    let holdTimer: ReturnType<typeof setTimeout>;

    const hold = (first: number, last: number, done: boolean) => {
      // The page can turn during a touch, because it follows whoever reads aloud.
      if (get().page !== page) return;
      const from = Math.min(first, last);
      const to = Math.max(first, last);
      const { held } = get();
      if (held && held.page === page && held.from === from && held.to === to && held.done === done)
        return;
      set({ held: { page, from, to, done }, openWord: null });
      showFinger({ page, from, to, done });
    };

    const finishHold = () => {
      isHolding = false;
      const { held } = get();
      if (held) hold(held.from, held.to, true);
    };

    const cancel = () => {
      clearTimeout(holdTimer);
      start = null;
      if (isHolding) finishHold();
    };

    const onPointerDown = (event: PointerEvent) => {
      const isOnButton = (event.target as Element).closest('button') !== null;
      if (!event.isPrimary || event.button !== 0 || isOnButton) {
        cancel();
        return;
      }
      // After typing in the size field, the first tap only closes the keyboard.
      if (event.pointerType !== 'mouse' && document.activeElement instanceof HTMLInputElement) {
        document.activeElement.blur();
        cancel();
        return;
      }
      const word = findWordRef.current(event.clientX, event.clientY, false);
      start = { x: event.clientX, y: event.clientY, word };
      isHolding = false;
      hasMoved = false;
      clearTimeout(holdTimer);
      if (event.pointerType === 'mouse' || word < 0) return;
      holdTimer = setTimeout(() => {
        if (!start || hasMoved) return;
        isHolding = true;
        navigator.vibrate?.(8);
        hold(word, word, false);
      }, holdTime);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!start || !event.isPrimary) return;
      if (!isHolding) {
        const isMouse = event.pointerType === 'mouse';
        const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
        if (distance < (isMouse ? 4 : tapTolerance)) return;
        hasMoved = true;
        clearTimeout(holdTimer);
        if (!isMouse) return;
        // With a mouse, people often start a little beside the first word.
        if (start.word < 0) start.word = findWordRef.current(start.x, start.y, true);
        if (start.word < 0) return;
        isHolding = true;
        element.setPointerCapture(event.pointerId);
      }
      const word = findWordRef.current(event.clientX, event.clientY, true);
      if (word >= 0) hold(start.word, word, false);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!start || !event.isPrimary) return;
      clearTimeout(holdTimer);
      const { word } = start;
      start = null;
      if (isHolding) {
        finishHold();
        return;
      }
      if (hasMoved) return;
      const { openWord, held, areBarsShown, look } = get();
      // A zoomed page has hardly any empty space, so taps near the top and bottom show the bars.
      const isAtEdge = event.clientY < 56 || event.clientY > innerHeight - 56;
      const wantsBars = isAtEdge && !areBarsShown && look.view === 'page' && look.zoom > 1;
      if (word >= 0 && !wantsBars) {
        set({ openWord: { page, word }, held: null });
        if (held) showFinger(null);
        return;
      }
      if (openWord || held) {
        set({ openWord: null, held: null });
        if (held) showFinger(null);
        return;
      }
      set({ areBarsShown: !areBarsShown });
    };

    // While highlighting, a moving finger must not scroll the page.
    const onTouchMove = (event: TouchEvent) => {
      if (isHolding && event.cancelable) event.preventDefault();
    };

    // Holding a finger down would open the browser's own menu.
    const onContextMenu = (event: Event) => {
      if (isHolding || start) event.preventDefault();
    };

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', cancel);
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('contextmenu', onContextMenu);
    return () => {
      clearTimeout(holdTimer);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', cancel);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('contextmenu', onContextMenu);
    };
  }, [page]);

  return surface;
}
