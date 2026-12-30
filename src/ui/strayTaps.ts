/** The longest time between the two taps of a double tap, as on most computers, and how far apart they land. */
const doubleTapTime = 500;
const sameSpot = 30;

/**
 * Some people double tap everything. The second tap belongs to the thing they tapped first. It must not press
 * what that brought up under the finger, like a name in the list that slides in, or the shade that closes it.
 * It must not switch the same thing off again either.
 */
export function ignoreStrayTaps() {
  let last: { time: number; x: number; y: number; thing: Element } | null = null;
  let isStray = false;

  const thingUnder = (event: MouseEvent) => {
    const target = event.target as Element;
    // Pages change under the finger while someone turns them, and the strip stays the same thing.
    return target.closest('button, .strip, .rail') ?? target;
  };

  const press = (event: PointerEvent) => {
    isStray =
      last !== null &&
      event.timeStamp - last.time < doubleTapTime &&
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < sameSpot &&
      (thingUnder(event) !== last.thing || last.thing.hasAttribute('aria-pressed'));
    if (isStray) event.stopPropagation();
  };
  const release = (event: PointerEvent) => {
    if (isStray) event.stopPropagation();
  };
  const click = (event: MouseEvent) => {
    // The keyboard presses buttons too, and that has nothing to do with taps.
    if (event.detail === 0) return;
    if (isStray) {
      event.stopPropagation();
      return;
    }
    last = { time: event.timeStamp, x: event.clientX, y: event.clientY, thing: thingUnder(event) };
    // Space scrolls the book again. It would press this button once more while the button has the focus.
    (event.target as Element).closest('button')?.blur();
  };

  window.addEventListener('pointerdown', press, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('click', click, true);
}
