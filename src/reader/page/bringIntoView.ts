/**
 * Scrolls a page until the words can be seen. scrollIntoView() would move the strip of pages too.
 * Pass the last word as `end` to show a whole sentence, with as much as possible of what follows.
 */
export function bringIntoView(words: HTMLElement, behavior: ScrollBehavior, end?: HTMLElement) {
  const panel = words.closest('.panel');
  if (!panel) return;
  const box = words.getBoundingClientRect();
  const frame = panel.getBoundingClientRect();
  const lowest = (end ?? words).getBoundingClientRect().bottom;
  // The bars cover this much of the panel.
  const style = getComputedStyle(panel);
  const topBar = parseFloat(style.getPropertyValue('--top'));
  const bottomBar = parseFloat(style.getPropertyValue('--bottom'));
  const fitsHeight = box.top > frame.top + topBar + 4 && lowest < frame.bottom - bottomBar - 8;
  const fitsWidth = box.left > frame.left && box.right < frame.right;
  if (fitsHeight && fitsWidth) return;
  const spaceAbove = end ? topBar + 16 : frame.height * 0.35;
  panel.scrollBy({
    top: fitsHeight ? 0 : box.top - frame.top - spaceAbove,
    left: fitsWidth ? 0 : box.left - frame.left - frame.width * 0.3,
    behavior,
  });
}
