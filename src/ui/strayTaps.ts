/** The usual time for a double click, in milliseconds. */
const doubleTapTime = 500;
/** How far apart the two taps may be, in pixels. */
const doubleTapDistance = 30;

/**
 * Some people double tap everything. Ignores the second tap when the first one brought something else under the
 * finger, like a row of a list that just opened, and when it would switch a toggle button straight back.
 */
export function ignoreStrayTaps() {
  let lastTap: { time: number; x: number; y: number; element: Element } | null = null;
  let isStray = false;

  const tappedElement = (event: MouseEvent) => {
    const target = event.target as Element;
    // Turning a page changes what is under the finger, so the whole strip of pages counts as one element.
    return target.closest('button, .strip, .rail') ?? target;
  };

  const onPointerDown = (event: PointerEvent) => {
    isStray =
      lastTap !== null &&
      event.timeStamp - lastTap.time < doubleTapTime &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < doubleTapDistance &&
      (tappedElement(event) !== lastTap.element || lastTap.element.hasAttribute('aria-pressed'));
    if (isStray) event.stopPropagation();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (isStray) event.stopPropagation();
  };

  const onClick = (event: MouseEvent) => {
    // A click from the keyboard has detail 0.
    if (event.detail === 0) return;
    if (isStray) {
      event.stopPropagation();
      return;
    }
    lastTap = {
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
      element: tappedElement(event),
    };
    // With the focus still on the button, the space bar would press it again instead of scrolling the book.
    (event.target as Element).closest('button')?.blur();
  };

  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('click', onClick, true);
}
