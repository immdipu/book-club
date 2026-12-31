import type { Word } from './pageText.ts';

export type Box = { x: number; y: number; w: number; h: number };

/** One box per line for a run of words, so a highlight looks like marker strokes. */
export function boxesFor(words: Word[], from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let currentLine = -1;
  for (let index = from; index <= Math.min(to, words.length - 1); index += 1) {
    const word = words[index];
    const box = boxes[boxes.length - 1];
    if (!box || word.line !== currentLine) {
      boxes.push({ x: word.x, y: word.y, w: word.w, h: word.h });
      currentLine = word.line;
      continue;
    }
    const right = Math.max(box.x + box.w, word.x + word.w);
    const bottom = Math.max(box.y + box.h, word.y + word.h);
    box.x = Math.min(box.x, word.x);
    box.y = Math.min(box.y, word.y);
    box.w = right - box.x;
    box.h = bottom - box.y;
  }
  return boxes;
}

/** The word under a point (0 to 1), or the nearest one within reach. Returns -1 when there is none. */
export function findWordAt(
  words: Word[],
  x: number,
  y: number,
  reachX: number,
  reachY: number,
): number {
  let best = -1;
  let bestDistance = Infinity;
  words.forEach((word, index) => {
    const outsideX = Math.max(word.x - x, 0, x - (word.x + word.w)) / reachX;
    const outsideY = Math.max(word.y - y, 0, y - (word.y + word.h)) / reachY;
    const distance = Math.hypot(outsideX, outsideY);
    if (distance <= 1 && distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}
