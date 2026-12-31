import type { PageText, Paragraph, Word } from './pageText.ts';

// ---- Sending a page's text to other people ----

const maxWords = 10_000;

export function packPageText(text: PageText): unknown {
  const round = (part: number) => Math.round(part * 10000);
  return {
    size: [Math.round(text.width), Math.round(text.height)],
    words: text.words.map((word) => [
      word.text,
      round(word.x),
      round(word.y),
      round(word.w),
      round(word.h),
      word.line,
      word.glued ? 1 : 0,
    ]),
    paragraphs: text.paragraphs.map((one) => [one.from, one.to, one.kind]),
  };
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Reads a page's text sent by someone else. Returns null for anything that does not look right. */
export function unpackPageText(packed: unknown): PageText | null {
  if (!packed || typeof packed !== 'object') return null;
  const { size, words, paragraphs } = packed as Record<string, unknown>;
  if (
    !Array.isArray(size) ||
    !isNumber(size[0]) ||
    !isNumber(size[1]) ||
    size[0] <= 0 ||
    size[1] <= 0
  )
    return null;
  if (!Array.isArray(words) || words.length > maxWords || !Array.isArray(paragraphs)) return null;
  const readWords: Word[] = [];
  for (const entry of words) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || entry[0].length > 400) return null;
    if (!entry.slice(1, 7).every(isNumber) || entry.length < 7) return null;
    const [text, x, y, w, h, line, glued] = entry;
    readWords.push({
      text,
      x: x / 10000,
      y: y / 10000,
      w: w / 10000,
      h: h / 10000,
      line,
      glued: glued === 1,
    });
  }
  const readParagraphs: Paragraph[] = [];
  for (const entry of paragraphs) {
    if (!Array.isArray(entry) || !Number.isInteger(entry[0]) || !Number.isInteger(entry[1]))
      return null;
    const [from, to, kind] = entry;
    // Paragraphs follow each other. Overlapping ones could blow up one page into thousands of words.
    const start = (readParagraphs.at(-1)?.to ?? -1) + 1;
    if (from < start || to < from || to >= readWords.length) return null;
    if (kind !== 'text' && kind !== 'heading' && kind !== 'page number') return null;
    readParagraphs.push({ from, to, kind });
  }
  return { width: size[0], height: size[1], words: readWords, paragraphs: readParagraphs };
}
