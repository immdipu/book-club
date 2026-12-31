import type { PageText, Paragraph, Word } from './pageText.ts';

const maxWords = 10_000;

/** Makes the text of a page small enough to send to other people. */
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
    paragraphs: text.paragraphs.map(({ from, to, kind }) => [from, to, kind]),
  };
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Reads the text of a page that someone else sent. Returns null if anything in it is not valid. */
export function unpackPageText(packed: unknown): PageText | null {
  if (!packed || typeof packed !== 'object') return null;
  const { size, words, paragraphs } = packed as Record<string, unknown>;
  if (!Array.isArray(size) || !isNumber(size[0]) || !isNumber(size[1])) return null;
  if (size[0] <= 0 || size[1] <= 0) return null;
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
    if (!Array.isArray(entry)) return null;
    const [from, to, kind] = entry;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return null;
    // Paragraphs must not overlap, or a small message could make a page of many thousands of words.
    const minFrom = (readParagraphs.at(-1)?.to ?? -1) + 1;
    if (from < minFrom || to < from || to >= readWords.length) return null;
    if (kind !== 'text' && kind !== 'heading' && kind !== 'page number') return null;
    readParagraphs.push({ from, to, kind });
  }
  return { width: size[0], height: size[1], words: readWords, paragraphs: readParagraphs };
}
