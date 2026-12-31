/**
 * Scrolls one page until these words can be seen. The strip of pages itself never moves.
 * With the end of a sentence, all of it comes into sight, and as much as possible of what follows.
 */
export function bringIntoView(words: HTMLElement, behavior: ScrollBehavior, end?: HTMLElement) {
  const panel = words.closest('.panel');
  if (!panel) return;
  const box = words.getBoundingClientRect();
  const frame = panel.getBoundingClientRect();
  // What the bars cover, above and below.
  const style = getComputedStyle(panel);
  const top = parseFloat(style.getPropertyValue('--top'));
  const bottom = parseFloat(style.getPropertyValue('--bottom'));
  const lowest = (end ?? words).getBoundingClientRect().bottom;
  const isInHeight = box.top > frame.top + top + 4 && lowest < frame.bottom - bottom - 8;
  const space = end ? top + 16 : frame.height * 0.35;
  const isInWidth = box.left > frame.left && box.right < frame.right;
  if (isInHeight && isInWidth) return;
  panel.scrollBy({
    top: isInHeight ? 0 : box.top - frame.top - space,
    left: isInWidth ? 0 : box.left - frame.left - frame.width * 0.3,
    behavior,
  });
}
