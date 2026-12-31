import { useEffect, useRef } from 'react';
import { showFinger } from '../../room/highlights.ts';
import { get, set } from '../../state.ts';

const holdTime = 320;
const wobble = 10;

/**
 * Touching words. A tap asks for the meaning. Holding (or dragging with a mouse) is the highlighter,
 * and everyone sees it move. A tap beside the words shows or hides the bars.
 */
export function useWordTouch(
  page: number,
  findWord: (x: number, y: number, isHolding: boolean) => number,
) {
  const surface = useRef<HTMLDivElement>(null);
  const find = useRef(findWord);
  find.current = findWord;

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    let start: { x: number; y: number; word: number } | null = null;
    let isHolding = false;
    let hasMoved = false;
    let timer: ReturnType<typeof setTimeout>;

    const hold = (first: number, last: number, done: boolean) => {
      // The reader may have turned the page under my finger.
      if (get().page !== page) return;
      const from = Math.min(first, last);
      const to = Math.max(first, last);
      const { held } = get();
      if (held && held.page === page && held.from === from && held.to === to && held.done === done)
        return;
      set({ held: { page, from, to, done }, asked: null });
      showFinger({ page, from, to, done });
    };

    const down = (event: PointerEvent) => {
      const isOnRibbon = (event.target as Element).closest('button') !== null;
      if (!event.isPrimary || event.button !== 0 || isOnRibbon) {
        cancel();
        return;
      }
      // Someone has just typed a size: this tap only puts the keyboard away.
      if (event.pointerType !== 'mouse' && document.activeElement instanceof HTMLInputElement) {
        document.activeElement.blur();
        cancel();
        return;
      }
      const word = find.current(event.clientX, event.clientY, false);
      start = { x: event.clientX, y: event.clientY, word };
      isHolding = false;
      hasMoved = false;
      clearTimeout(timer);
      if (event.pointerType === 'mouse' || word < 0) return;
      timer = setTimeout(() => {
        if (!start || hasMoved) return;
        isHolding = true;
        navigator.vibrate?.(8);
        hold(word, word, false);
      }, holdTime);
    };
    const move = (event: PointerEvent) => {
      if (!start || !event.isPrimary) return;
      const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (!isHolding) {
        if (distance < (event.pointerType === 'mouse' ? 4 : wobble)) return;
        hasMoved = true;
        clearTimeout(timer);
        if (event.pointerType !== 'mouse') return;
        // With a mouse, people often begin a little beside the first word.
        if (start.word < 0) start.word = find.current(start.x, start.y, true);
        if (start.word < 0) return;
        isHolding = true;
        element.setPointerCapture(event.pointerId);
      }
      const word = find.current(event.clientX, event.clientY, true);
      if (word >= 0) hold(start.word, word, false);
    };
    const up = (event: PointerEvent) => {
      if (!start || !event.isPrimary) return;
      clearTimeout(timer);
      const { word } = start;
      start = null;
      if (isHolding) {
        isHolding = false;
        const { held } = get();
        if (held) hold(held.from, held.to, true);
        return;
      }
      if (hasMoved) return;
      const { asked, held, barsShown, look } = get();
      // A zoomed page has hardly any empty places, so its top and bottom edge bring the bars back.
      const isAtEdge = event.clientY < 56 || event.clientY > innerHeight - 56;
      const wantsBars = isAtEdge && !barsShown && look.view === 'page' && look.zoom > 1;
      if (word >= 0 && !wantsBars) {
        set({ asked: { page, word }, held: null });
        if (held) showFinger(null);
        return;
      }
      if (asked || held) {
        set({ asked: null, held: null });
        if (held) showFinger(null);
        return;
      }
      set({ barsShown: !barsShown });
    };
    const cancel = () => {
      clearTimeout(timer);
      start = null;
      if (!isHolding) return;
      isHolding = false;
      const { held } = get();
      if (held) hold(held.from, held.to, true);
    };
    // Once the highlighter is down, the finger draws and must not scroll the page.
    const keepStill = (event: TouchEvent) => {
      if (isHolding && event.cancelable) event.preventDefault();
    };
    const noMenu = (event: Event) => {
      if (isHolding || start) event.preventDefault();
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', cancel);
    element.addEventListener('touchmove', keepStill, { passive: false });
    element.addEventListener('contextmenu', noMenu);
    return () => {
      clearTimeout(timer);
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', cancel);
      element.removeEventListener('touchmove', keepStill);
      element.removeEventListener('contextmenu', noMenu);
    };
  }, [page]);

  return surface;
}
