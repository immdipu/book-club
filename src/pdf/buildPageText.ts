import {
  boxPerLetter,
  cutIntoWords,
  isRightToLeft,
  leftToRightLetter,
  type PageText,
  rightToLeftLetter,
  scriptsWithoutSpaces,
  unknownLetter,
  type Word,
} from './pageText.ts';
import { findParagraphs } from './paragraphs.ts';

export type TextPiece = {
  str: string;
  /** Position on the page: [a, b, c, d, x, baseline], already turned the right way up. */
  matrix: number[];
  width: number;
  font: string;
  endsLine: boolean;
};

// Letters that look right but have the wrong code: Arabic letters saved as shapes, Chinese ones saved as radicals.
const shapes = /[\uFB50-\uFDFF\uFE70-\uFEFC\u2F00-\u2FDF\u2E9F\u2EF3]/gu;

const radicals =
  '⺠民⻅见⻆角⻉贝⻋车⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻬齐⻮齿⻰龙';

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
