import { type PointerEvent, useRef } from 'react';

/** Something that can be swiped off the screen, to the left or to the right. It follows the finger. */
export function useSwipeAway(onAway: () => void) {
  const element = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ startX: number; startTime: number; isMoving: boolean } | null>(null);

  /** Fades out on the way to this place, where 0 is where it rests. */
  const leave = (x: number) => {
    const { style } = element.current!;
    style.transform = `translateX(${x}px)`;
    style.opacity = '0';
    style.pointerEvents = 'none';
    // As long as the transition of the control bar in bars.css.
    setTimeout(onAway, 200);
  };

  const start = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    swipe.current = { startX: event.clientX, startTime: event.timeStamp, isMoving: false };
  };

  const move = (event: PointerEvent) => {
    const { current } = swipe;
    if (!current || !event.isPrimary) return;
    const { style, offsetWidth } = element.current!;
    if (!current.isMoving) {
      // A mouse button can be released outside.
      if (event.buttons === 0) swipe.current = null;
      // Less than this is a tap on one of the buttons.
      if (event.buttons === 0 || Math.abs(event.clientX - current.startX) < 8) return;
      element.current!.setPointerCapture(event.pointerId);
      current.isMoving = true;
      // It may still be on its way back from the last swipe.
      const { m41: x } = new DOMMatrix(getComputedStyle(element.current!).transform);
      current.startX = event.clientX - x;
      style.transition = 'none';
    }
    const x = event.clientX - current.startX;
    style.transform = `translateX(${x}px)`;
    style.opacity = `${1 - Math.abs(x) / offsetWidth}`;
  };

  const end = (event: PointerEvent) => {
    const { current } = swipe;
    if (!current || !event.isPrimary) return;
    swipe.current = null;
    if (!current.isMoving) return;
    const { style, offsetWidth } = element.current!;
    const x = event.clientX - current.startX;
    const speed = Math.abs(x) / Math.max(1, event.timeStamp - current.startTime);
    const isFarEnough = Math.abs(x) > offsetWidth * 0.35;
    const isFlick = Math.abs(x) > 24 && speed > 0.5;
    style.transition = '';
    if (event.type === 'pointerup' && (isFarEnough || isFlick)) {
      leave(Math.sign(x) * offsetWidth);
    } else {
      style.transform = '';
      style.opacity = '';
    }
  };

  const swipeable = {
    ref: element,
    onPointerDown: start,
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  };
  return { swipeable, leave };
}
