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
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null;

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

const rightToLeftLetter =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const leftToRightLetter = /[\p{L}\p{N}]/u;

/** True when most letters belong to a script written from right to left. */
export function isRightToLeft(text: string): boolean {
  let balance = 0;
  for (const letter of text) {
    if (rightToLeftLetter.test(letter)) balance += 1;
    else if (/\p{L}/u.test(letter)) balance -= 1;
  }
  return balance > 0;
}

// Letters that look right but have the wrong code: Arabic letters saved as shapes, Chinese ones saved as radicals.
const shapes = /[\uFB50-\uFDFF\uFE70-\uFEFC\u2F00-\u2FDF\u2E9F\u2EF3]/gu;
const radicals =
  '⺠民⻅见⻆角⻉贝⻋车⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻬齐⻮齿⻰龙';
/** Stands for a letter the PDF draws but does not name. */
export const unknownLetter = '\uFFFD';

function cleanLetters(text: string): string {
  return (
    text
      .replace(shapes, (letter) => letter.normalize('NFKC'))
      .replace(/[\u2E80-\u2EFF]/gu, (letter) => {
        const place = radicals.indexOf(letter);
        return place % 2 === 0 ? radicals[place + 1] : letter;
      })
      // Some Mac fonts give the space a number of its own.
      .replace(/[\u0001-\u001F]/g, ' ')
      .replaceAll('\u0000', unknownLetter)
  );
}

type Run = {
  text: string;
  /** Where this run begins in the text of its line. */
  start: number;
  left: number;
  width: number;
  size: number;
  baseline: number;
  font: string;
  /** Null for spaces and signs, which follow their neighbours. */
  direction: 'left' | 'right' | null;
};

function readRun(piece: TextPiece): Run {
  const [, , c, d, left, baseline] = piece.matrix;
  let direction: Run['direction'] = null;
  if (rightToLeftLetter.test(piece.str)) direction = 'left';
  else if (leftToRightLetter.test(piece.str)) direction = 'right';
  const size = Math.hypot(c, d);
  return {
    text: cleanLetters(piece.str),
    start: 0,
    left,
    width: piece.width,
    size,
    baseline,
    font: piece.font,
    direction,
  };
}

const brackets = '()[]{}«»';
/** "(" becomes ")", and the other way round. */
const turnBrackets = (text: string) =>
  text.replace(/[()[\]{}«»]/g, (sign) => {
    const place = brackets.indexOf(sign);
    return brackets[place % 2 === 0 ? place + 1 : place - 1];
  });

/** Puts the pieces of one line in the order a person reads them. Some PDFs store Arabic letter by letter, backwards. */
function inReadingOrder(runs: Run[], pageGoesLeft: boolean): Run[] {
  if (!runs.some((run) => run.direction === 'left')) return runs;
  const middleOf = (run: Run) => run.left + run.width / 2;
  const flip = (list: Run[], isPartOfFlip: (run: Run) => boolean) => {
    const result: Run[] = [];
    let group: Run[] = [];
    const finish = () => {
      // Spaces at the end of a group belong to the text around it.
      const tail: Run[] = [];
      while (group.length > 0 && group[group.length - 1].direction === null)
        tail.unshift(group.pop()!);
      result.push(...group.reverse(), ...tail);
      group = [];
    };
    for (const run of list) {
      if (isPartOfFlip(run) || (group.length > 0 && run.direction === null)) group.push(run);
      else {
        finish();
        result.push(run);
      }
    }
    finish();
    return result;
  };
  // Moving about to place letters makes pdf.js report spaces that are not there.
  const real = runs.filter((run) => run.width > run.size * 0.05 || run.text.trim() !== '');
  const fromLeft = real.sort((one, two) => middleOf(one) - middleOf(two));
  const wholeLine = runs.map((run) => run.text).join('');
  if (pageGoesLeft || isRightToLeft(wholeLine)) {
    // PDFs name a bracket by its shape, and in Arabic the shape "(" closes.
    for (const run of real) {
      if (run.direction !== 'right') run.text = turnBrackets(run.text);
    }
    return flip(fromLeft.reverse(), (run) => run.direction === 'right');
  }
  return flip(fromLeft, (run) => run.direction === 'left');
}

/** A word's box is a little taller than its letters. */
const boxPerLetter = 1.08;

export function buildPageText(
  pieces: TextPiece[],
  width: number,
  height: number,
  measure: (text: string, font: string) => number,
): PageText {
  // 1. Which pieces share a line?
  const lines: Run[][] = [[]];
  let lineBaseline: number | null = null;
  for (const piece of pieces) {
    const [a, b] = piece.matrix;
    const isTilted = Math.abs(b) > Math.abs(a) * 0.1;
    const isInvisibleSign = piece.str === '\u0000' && piece.width === 0;
    if (piece.str && !isTilted && !isInvisibleSign) {
      const run = readRun(piece);
      // Shadows and thick letters are the same words drawn twice, almost in the same place.
      const isTwin = (one: Run) =>
        one.text === run.text &&
        Math.hypot(one.left - run.left, one.baseline - run.baseline) < run.size * 0.15;
      if (run.text.length > 1 && lines.slice(-2).flat().some(isTwin)) continue;
      const isNewLine =
        lineBaseline !== null && Math.abs(run.baseline - lineBaseline) > run.size * 0.5;
      if (isNewLine) lines.push([]);
      lineBaseline = run.baseline;
      lines[lines.length - 1].push(run);
    }
    // pdf.js can put a vowel sign at the end of the line before its own.
    if (piece.endsLine && !/^\p{M}+$/u.test(piece.str)) {
      lines.push([]);
      lineBaseline = null;
    }
  }

  // 2. Join each line in reading order, then cut it into words.
  const words: Word[] = [];
  const pageGoesLeft = isRightToLeft(
    lines
      .flat()
      .map((run) => run.text)
      .join(''),
  );
  let lineNumber = 0;
  for (const line of lines) {
    const runs = inReadingOrder(line, pageGoesLeft);
    let text = '';
    let previous: Run | null = null;
    for (const run of runs) {
      // A vowel sign floats above its letter and never starts a new word.
      const isMark = /^\p{M}+$/u.test(run.text);
      if (previous && !isMark && !touches(previous, run)) text += ' ';
      run.start = text.length;
      text += run.text;
      if (!isMark) previous = run;
    }
    const parts = cutIntoWords(text);
    for (const part of parts) {
      const end = part.start + part.text.length;
      const pieces = runs.filter(
        (run) => run.start < end && run.start + run.text.length > part.start,
      );
      const [first] = pieces;
      if (!first) continue;
      const boxes = pieces.map((run) =>
        spanOf(run, part.start - run.start, end - run.start, measure),
      );
      const left = Math.min(...boxes.map((box) => box.left));
      const right = Math.max(...boxes.map((box) => box.right));
      words.push({
        text: part.text,
        x: left / width,
        y: (first.baseline - first.size * 0.82) / height,
        w: (right - left) / width,
        h: (first.size * boxPerLetter) / height,
        line: lineNumber,
        glued: part.glued,
      });
    }
    if (parts.length > 0) lineNumber += 1;
  }

  // Chinese and Thai need no space where a line ends.
  words.forEach((word, index) => {
    const next = words[index + 1];
    if (!next || next.line === word.line) return;
    if (scriptsWithoutSpaces.test(word.text) && scriptsWithoutSpaces.test(next.text[0]))
      word.glued = true;
  });
  return { width, height, words, paragraphs: findParagraphs(words, width, height) };
}

/** True when no gap is left between two pieces, so they can be parts of one word. */
function touches(previous: Run, next: Run): boolean {
  const reach = next.size * 0.15;
  const gapAfter = next.left - (previous.left + previous.width);
  if (Math.abs(gapAfter) < reach) return true;
  const isRightToLeftPair = previous.direction === 'left' || next.direction === 'left';
  const gapBefore = previous.left - (next.left + next.width);
  return isRightToLeftPair && gapBefore < reach && gapBefore > -next.size * 0.5;
}

/** Where some letters of a run are on the page. */
function spanOf(
  run: Run,
  from: number,
  to: number,
  measure: (text: string, font: string) => number,
) {
  const fullWidth = measure(run.text, run.font) || 1;
  const place = (end: number) =>
    (measure(run.text.slice(0, Math.max(0, end)), run.font) / fullWidth) * run.width;
  if (run.direction === 'left') {
    return { left: run.left + run.width - place(to), right: run.left + run.width - place(from) };
  }
  return { left: run.left + place(from), right: run.left + place(to) };
}

/** False when the PDF hides too many of its letters to show the text on its own. */
export function isReadable(text: PageText): boolean {
  const broken = text.words.filter((word) => word.text.includes(unknownLetter)).length;
  return text.words.length > 0 && broken <= text.words.length * 0.15;
}

function middle(numbers: number[]): number {
  const sorted = [...numbers].sort((one, two) => one - two);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** The usual size of the letters, as a part of the page height. */
export const letterSize = (text: PageText) =>
  middle(text.words.map((word) => word.h)) / boxPerLetter;

function findLines(words: Word[], width: number, height: number): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  let currentNumber = -1;
  // Right-to-left pages are measured from the right, so "left" always means where a line begins.
  const isMirrored = isRightToLeft(words.map((word) => word.text).join(' '));
  words.forEach((word, index) => {
    const left = (isMirrored ? 1 - word.x - word.w : word.x) * width;
    const right = left + word.w * width;
    if (!current || word.line !== currentNumber) {
      current = {
        from: index,
        to: index,
        left,
        right,
        top: word.y * height,
        height: word.h * height,
      };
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

const endsSentence = /[.!?:;。！？…؟۔।]["'”’)\]]*$/u;
/** A capital letter, a number, a dash, or the letter of an answer, as in "b)". */
const beginsSomething = /^[^\p{L}]*\p{Lu}|^[\p{N}–—-]|^\(?\p{L}[.)]/u;

export function findParagraphs(words: Word[], width: number, height: number): Paragraph[] {
  const lines = findLines(words, width, height);
  if (lines.length === 0) return [];
  const bodyHeight = middle(lines.map((line) => line.height));
  const gaps = lines.slice(1).map((line, index) => line.top - lines[index].top);
  const usualGap = middle(gaps.filter((gap) => gap > 0)) || bodyHeight * 1.4;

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
      const previousEnded = endsSentence.test(words[previous.to].text);
      const firstWord = words[line.from];
      // The lines around it that begin at the same place show how wide this column is.
      const column = lines
        .slice(Math.max(0, index - 8), index + 8)
        .filter((one) => Math.abs(one.left - previous.left) < width * 0.1);
      const columnLeft = Math.min(...column.map((one) => one.left));
      const columnRight = Math.max(...column.map((one) => one.right));
      // The next word would still have fitted. The writer ended this line, as in verses, lists and conversations.
      const previousWasShort =
        columnRight - previous.right > firstWord.w * width + bodyHeight * 0.4;
      const previousWasIndented =
        isFirstLineOfParagraph && previous.left - columnLeft > bodyHeight * 0.6;
      // Some PDFs store the line at the foot of the page first.
      const previousWasFooter = previous.top > height * 0.9 && line.left < previous.right;
      const allowedGap = isHeading ? line.height * 1.9 : usualGap * 1.35;
      if (gap > allowedGap || /^[•●▪]/.test(firstWord.text)) startsNew = true;
      else if (movedToNextColumn) startsNew = previousEnded || previousWasFooter;
      else if (isHeading) startsNew = false;
      else if (indent > bodyHeight * 0.6) startsNew = !isFirstLineOfParagraph || previousEnded;
      else if (previousWasShort) startsNew = previousEnded || beginsSomething.test(firstWord.text);
      // Two lines that both begin further in are two short paragraphs, as in a quick conversation.
      else if (previousWasIndented && indent > -1) startsNew = previousEnded;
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
  if (index > 0 && isCutByLineEnd(words, index - 1))
    return words[index - 1].text.slice(0, -1) + text;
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
export function wordAt(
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

// ---- Sending a page's text to other people ----

const mostWords = 10_000;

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
  if (!Array.isArray(words) || words.length > mostWords || !Array.isArray(paragraphs)) return null;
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
