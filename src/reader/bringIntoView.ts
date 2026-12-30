/** Scrolls one page until these words can be seen. The strip of pages itself never moves. */
export function bringIntoView(words: HTMLElement, behavior: ScrollBehavior) {
  const panel = words.closest('.panel');
  if (!panel) return;
  const box = words.getBoundingClientRect();
  const frame = panel.getBoundingClientRect();
  const isInHeight = box.top > frame.top + 64 && box.bottom < frame.bottom - 120;
  const isInWidth = box.left > frame.left && box.right < frame.right;
  if (isInHeight && isInWidth) return;
  panel.scrollBy({
    top: isInHeight ? 0 : box.top - frame.top - frame.height * 0.35,
    left: isInWidth ? 0 : box.left - frame.left - frame.width * 0.3,
    behavior,
  });
}
