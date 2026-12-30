// Turns the loose pieces of text inside a PDF page into words, lines and paragraphs.
// Everything else (tapping a word, highlights, large text) points at a word by its number on the page.

export type Word = {
  text: string;
  /** Position and size as a part of the page, 0 to 1. */
  x: number;
  y: number;
  w: number;
  h: number;
  line: number;
  /** True when no space follows this word, as in Chinese or Thai. */
  glued: boolean;
};

export type Paragraph = { from: number; to: number; kind: 'text' | 'heading' | 'page number' };

export type PageText = {
  /** Page size in points (1/72 inch). */
  width: number;
  height: number;
  words: Word[];
  paragraphs: Paragraph[];
};

export type TextPiece = {
  str: string;
  dir: string;
  /** Position on the page: [a, b, c, d, x, baseline], already turned the right way up. */
  matrix: number[];
  width: number;
  font: string;
  endsLine: boolean;
};

type Line = { from: number; to: number; left: number; right: number; top: number; height: number };

const scriptsWithoutSpaces =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const wordCutter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

type Part = { text: string; start: number; glued: boolean };

/** Cuts a run of text into words, also for scripts that write no spaces. */
export function cutIntoWords(text: string): Part[] {
  const parts: Part[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    const run = match[0];
    const start = match.index;
    if (!scriptsWithoutSpaces.test(run) || !wordCutter) {
      parts.push({ text: run, start, glued: false });
      continue;
    }
    let last: Part | null = null;
    for (const piece of wordCutter.segment(run)) {
      // Punctuation stays with the word before it.
      if (!piece.isWordLike && last) {
        last.text += piece.segment;
        continue;
      }
      last = { text: piece.segment, start: start + piece.index, glued: true };
      parts.push(last);
    }
    if (last) last.glued = false;
  }
  return parts;
}

export function buildPageText(
  pieces: TextPiece[],
  width: number,
  height: number,
  measure: (text: string, font: string) => number,
): PageText {
  const words: Word[] = [];
  let line = 0;
  let lineBaseline: number | null = null;
  let previousEnd = 0;
  let previousEndedWithSpace = true;

  for (const piece of pieces) {
    const [a, b, c, d, x, baseline] = piece.matrix;
    const isTilted = Math.abs(b) > Math.abs(a) * 0.1;
    if (piece.str && !isTilted) {
      const size = Math.hypot(c, d);
      const isNewLine = lineBaseline !== null && Math.abs(baseline - lineBaseline) > size * 0.5;
      if (isNewLine && words.length > 0 && words[words.length - 1].line === line) line += 1;
      if (lineBaseline === null || isNewLine) previousEndedWithSpace = true;
      lineBaseline = baseline;

      const isRightToLeft = piece.dir === 'rtl';
      const fullWidth = measure(piece.str, piece.font) || 1;
      const partWidth = (text: string) => (measure(text, piece.font) / fullWidth) * piece.width;
      const touchesPrevious = !isRightToLeft && Math.abs(x - previousEnd) < size * 0.15;

      for (const part of cutIntoWords(piece.str)) {
        const before = partWidth(piece.str.slice(0, part.start));
        const own = partWidth(part.text);
        const left = isRightToLeft ? x + piece.width - before - own : x + before;
        const last = words[words.length - 1];
        const continuesWord =
          part.start === 0 && !previousEndedWithSpace && touchesPrevious && last && !last.glued && last.line === line;
        if (continuesWord && !scriptsWithoutSpaces.test(part.text)) {
          last.text += part.text;
          last.w = (left + own) / width - last.x;
          continue;
        }
        words.push({
          text: part.text,
          x: left / width,
          y: (baseline - size * 0.82) / height,
          w: own / width,
          h: (size * 1.08) / height,
          line,
          glued: part.glued,
        });
      }
      previousEnd = x + piece.width;
      previousEndedWithSpace = /\s$/.test(piece.str);
    }
    if (piece.endsLine) {
      if (words.length > 0 && words[words.length - 1].line === line) line += 1;
      lineBaseline = null;
    }
  }
  return { width, height, words, paragraphs: findParagraphs(words, width, height) };
}

function middle(numbers: number[]): number {
  const sorted = [...numbers].sort((one, two) => one - two);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function findLines(words: Word[], width: number, height: number): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  let currentNumber = -1;
  words.forEach((word, index) => {
    const left = word.x * width;
    const right = (word.x + word.w) * width;
    if (!current || word.line !== currentNumber) {
      current = { from: index, to: index, left, right, top: word.y * height, height: word.h * height };
      currentNumber = word.line;
      lines.push(current);
      return;
    }
    current.to = index;
    current.left = Math.min(current.left, left);
    current.right = Math.max(current.right, right);
    // A big first letter should not make the whole line look like a heading.
    current.height = Math.min(current.height, word.h * height);
  });
  return lines;
}

const endsSentence = /[.!?:;。！？…]["'”’)\]]*$/u;

export function findParagraphs(words: Word[], width: number, height: number): Paragraph[] {
  const lines = findLines(words, width, height);
  if (lines.length === 0) return [];
  const bodyHeight = middle(lines.map((line) => line.height));
  const gaps = lines.slice(1).map((line, index) => line.top - lines[index].top);
  const usualGap = middle(gaps.filter((gap) => gap > 0)) || bodyHeight * 1.4;
  const rightEdge = Math.max(...lines.map((line) => line.right));

  const isPageNumber = (line: Line) => {
    const nearEdge = line.top < height * 0.09 || line.top > height * 0.9;
    const text = words
      .slice(line.from, line.to + 1)
      .map((word) => word.text)
      .join('');
    return nearEdge && /^[\-–—\s]*([0-9]+|[ivxlc]+)[\-–—\s]*$/i.test(text);
  };

  const paragraphs: Paragraph[] = [];
  let current: Paragraph | null = null;
  let isFirstLineOfParagraph = false;

  lines.forEach((line, index) => {
    if (isPageNumber(line)) {
      paragraphs.push({ from: line.from, to: line.to, kind: 'page number' });
      current = null;
      return;
    }
    const isHeading = line.height > bodyHeight * 1.18;
    const kind = isHeading ? 'heading' : 'text';
    const previous = lines[index - 1];
    let startsNew = !current || current.kind !== kind;
    if (!startsNew && previous) {
      const gap = line.top - previous.top;
      const indent = line.left - previous.left;
      const movedToNextColumn = gap < 0;
      const previousWasShort = previous.right < rightEdge - width * 0.12;
      const previousEnded = endsSentence.test(words[previous.to].text);
      const allowedGap = isHeading ? line.height * 1.9 : usualGap * 1.35;
      if (gap > allowedGap) startsNew = true;
      else if (movedToNextColumn) startsNew = previousEnded && previousWasShort;
      else if (isHeading) startsNew = false;
      else if (indent > bodyHeight * 0.6) startsNew = !isFirstLineOfParagraph || previousEnded;
      else if (previousWasShort && previousEnded) startsNew = true;
    }
    if (startsNew) {
      current = { from: line.from, to: line.to, kind };
      paragraphs.push(current);
      isFirstLineOfParagraph = true;
      return;
    }
    current!.to = line.to;
    isFirstLineOfParagraph = false;
  });
  return paragraphs;
}

/** True when a word was cut in two at the end of a line, like "won-" + "derful". */
export function isCutByLineEnd(words: Word[], index: number): boolean {
  const word = words[index];
  const next = words[index + 1];
  if (!word || !next || next.line === word.line) return false;
  return /\p{L}[-\u00AD\u2010]$/u.test(word.text) && /^\p{Ll}/u.test(next.text);
}

/** The full word at this place, joined again if a line end cut it in two. */
export function wholeWord(words: Word[], index: number): string {
  const text = words[index]?.text ?? '';
  if (isCutByLineEnd(words, index)) return text.slice(0, -1) + words[index + 1].text;
  if (index > 0 && isCutByLineEnd(words, index - 1)) return words[index - 1].text.slice(0, -1) + text;
  return text;
}

export function textBetween(words: Word[], from: number, to: number): string {
  let text = '';
  for (let index = from; index <= Math.min(to, words.length - 1); index += 1) {
    if (isCutByLineEnd(words, index)) {
      text += words[index].text.slice(0, -1);
      continue;
    }
    text += words[index].text + (words[index].glued ? '' : ' ');
  }
  return text.trim();
}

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
export function wordAt(words: Word[], x: number, y: number, reachX: number, reachY: number): number {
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

// ---- Sending a page's text to other people ----

const mostWords = 6000;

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

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Reads a page's text sent by someone else. Returns null for anything that does not look right. */
export function unpackPageText(packed: unknown): PageText | null {
  if (!packed || typeof packed !== 'object') return null;
  const { size, words, paragraphs } = packed as Record<string, unknown>;
  if (!Array.isArray(size) || !isNumber(size[0]) || !isNumber(size[1]) || size[0] <= 0 || size[1] <= 0) return null;
  if (!Array.isArray(words) || words.length > mostWords || !Array.isArray(paragraphs)) return null;
  const readWords: Word[] = [];
  for (const entry of words) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || entry[0].length > 400) return null;
    if (!entry.slice(1, 7).every(isNumber) || entry.length < 7) return null;
    const [text, x, y, w, h, line, glued] = entry;
    readWords.push({ text, x: x / 10000, y: y / 10000, w: w / 10000, h: h / 10000, line, glued: glued === 1 });
  }
  const readParagraphs: Paragraph[] = [];
  for (const entry of paragraphs) {
    if (!Array.isArray(entry) || !Number.isInteger(entry[0]) || !Number.isInteger(entry[1])) return null;
    const [from, to, kind] = entry;
    if (from < 0 || to < from || to >= readWords.length) return null;
    if (kind !== 'text' && kind !== 'heading' && kind !== 'page number') return null;
    readParagraphs.push({ from, to, kind });
  }
  return { width: size[0], height: size[1], words: readWords, paragraphs: readParagraphs };
}
