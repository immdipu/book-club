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
  /** Position on the page as [a, b, c, d, x, baseline], with y pointing down. */
  matrix: number[];
  width: number;
  font: string;
  endsLine: boolean;
};

type Measure = (text: string, font: string) => number;

type Run = {
  text: string;
  /** Where this run begins in the text of its line. */
  start: number;
  left: number;
  width: number;
  size: number;
  baseline: number;
  font: string;
  /** Null for spaces and punctuation, which follow their neighbours. */
  direction: 'ltr' | 'rtl' | null;
};

// Some PDFs store Arabic letters as presentation forms and Chinese letters as radicals.
const presentationForms = /[\uFB50-\uFDFF\uFE70-\uFEFC\u2F00-\u2FDF\u2E9F\u2EF3]/gu;

// Pairs of a radical and the usual letter, for radicals that NFKC does not change.
const radicals =
  '⺠民⻅见⻆角⻉贝⻋车⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻬齐⻮齿⻰龙';

const bracketPairs = '()[]{}«»';

// Combining signs, such as vowel signs, that belong to the letter before them.
const onlyMarks = /^\p{M}+$/u;

export function buildPageText(
  pieces: TextPiece[],
  width: number,
  height: number,
  measure: Measure,
): PageText {
  const lines = groupIntoLines(pieces);
  const pageLetters = lines
    .flat()
    .map((run) => run.text)
    .join('');
  const isPageRightToLeft = isRightToLeft(pageLetters);

  const words: Word[] = [];
  let lineNumber = 0;
  for (const line of lines) {
    const runs = inReadingOrder(line, isPageRightToLeft);
    const parts = cutIntoWords(joinRuns(runs));
    for (const part of parts) {
      const end = part.start + part.text.length;
      const wordRuns = runs.filter(
        (run) => run.start < end && run.start + run.text.length > part.start,
      );
      const [first] = wordRuns;
      if (!first) continue;
      const spans = wordRuns.map((run) =>
        spanOf(run, part.start - run.start, end - run.start, measure),
      );
      const left = Math.min(...spans.map((span) => span.left));
      const right = Math.max(...spans.map((span) => span.right));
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
    if (scriptsWithoutSpaces.test(word.text) && scriptsWithoutSpaces.test(next.text[0])) {
      word.glued = true;
    }
  });
  return { width, height, words, paragraphs: findParagraphs(words, width, height) };
}

function groupIntoLines(pieces: TextPiece[]): Run[][] {
  const lines: Run[][] = [[]];
  let lineBaseline: number | null = null;
  for (const piece of pieces) {
    const [a, b] = piece.matrix;
    const isTilted = Math.abs(b) > Math.abs(a) * 0.1;
    const isInvisible = piece.str === '\u0000' && piece.width === 0;
    if (piece.str && !isTilted && !isInvisible) {
      const run = readRun(piece);
      // Shadows and fake bold draw the same words twice, almost in the same place.
      const isSameText = (other: Run) =>
        other.text === run.text &&
        Math.hypot(other.left - run.left, other.baseline - run.baseline) < run.size * 0.15;
      if (run.text.length > 1 && lines.slice(-2).flat().some(isSameText)) continue;
      const isNewLine =
        lineBaseline !== null && Math.abs(run.baseline - lineBaseline) > run.size * 0.5;
      if (isNewLine) lines.push([]);
      lineBaseline = run.baseline;
      lines[lines.length - 1].push(run);
    }
    // pdf.js can report a vowel sign at the end of the line before its own.
    if (piece.endsLine && !onlyMarks.test(piece.str)) {
      lines.push([]);
      lineBaseline = null;
    }
  }
  return lines;
}

function readRun(piece: TextPiece): Run {
  const [, , c, d, left, baseline] = piece.matrix;
  let direction: Run['direction'] = null;
  if (rightToLeftLetter.test(piece.str)) direction = 'rtl';
  else if (leftToRightLetter.test(piece.str)) direction = 'ltr';
  return {
    text: cleanLetters(piece.str),
    start: 0,
    left,
    width: piece.width,
    size: Math.hypot(c, d),
    baseline,
    font: piece.font,
    direction,
  };
}

function cleanLetters(text: string): string {
  return (
    text
      .replace(presentationForms, (letter) => letter.normalize('NFKC'))
      .replace(/[\u2E80-\u2EFF]/gu, (letter) => {
        const index = radicals.indexOf(letter);
        return index % 2 === 0 ? radicals[index + 1] : letter;
      })
      // Some Mac fonts use a control character for the space.
      .replace(/[\u0001-\u001F]/g, ' ')
      .replaceAll('\u0000', unknownLetter)
  );
}

/** Puts the runs of a line in reading order. Some PDFs store Arabic letter by letter, backwards. */
function inReadingOrder(runs: Run[], isPageRightToLeft: boolean): Run[] {
  if (!runs.some((run) => run.direction === 'rtl')) return runs;
  const lineText = runs.map((run) => run.text).join('');
  const middleOf = (run: Run) => run.left + run.width / 2;
  const sorted = runs
    // pdf.js reports spaces that are not there when a PDF moves around to place letters.
    .filter((run) => run.width > run.size * 0.05 || run.text.trim() !== '')
    .sort((a, b) => middleOf(a) - middleOf(b));
  if (!isPageRightToLeft && !isRightToLeft(lineText)) {
    return reverseGroups(sorted, (run) => run.direction === 'rtl');
  }
  // PDFs name a bracket by its shape, and in Arabic the shape "(" closes.
  for (const run of sorted) {
    if (run.direction !== 'ltr') run.text = mirrorBrackets(run.text);
  }
  return reverseGroups(sorted.reverse(), (run) => run.direction === 'ltr');
}

/** Reverses each group of neighbouring runs that match. */
function reverseGroups(runs: Run[], isInGroup: (run: Run) => boolean): Run[] {
  const result: Run[] = [];
  let group: Run[] = [];
  const closeGroup = () => {
    // Spaces at the end of a group belong to the text around it.
    const tail: Run[] = [];
    while (group.length > 0 && group[group.length - 1].direction === null) {
      tail.unshift(group.pop()!);
    }
    result.push(...group.reverse(), ...tail);
    group = [];
  };
  for (const run of runs) {
    if (isInGroup(run) || (group.length > 0 && run.direction === null)) {
      group.push(run);
      continue;
    }
    closeGroup();
    result.push(run);
  }
  closeGroup();
  return result;
}

const mirrorBrackets = (text: string) =>
  text.replace(/[()[\]{}«»]/g, (bracket) => {
    const index = bracketPairs.indexOf(bracket);
    return bracketPairs[index % 2 === 0 ? index + 1 : index - 1];
  });

/** Joins the runs of a line into one text, and stores where each run starts in it. */
function joinRuns(runs: Run[]): string {
  let text = '';
  let previous: Run | null = null;
  for (const run of runs) {
    // A vowel sign floats above its letter and never starts a new word.
    const isMark = onlyMarks.test(run.text);
    if (previous && !isMark && !touches(previous, run)) text += ' ';
    run.start = text.length;
    text += run.text;
    if (!isMark) previous = run;
  }
  return text;
}

/** True when there is no gap between two runs, so they can be parts of one word. */
function touches(previous: Run, next: Run): boolean {
  const maxGap = next.size * 0.15;
  const gapAfter = next.left - (previous.left + previous.width);
  if (Math.abs(gapAfter) < maxGap) return true;
  const isRightToLeftPair = previous.direction === 'rtl' || next.direction === 'rtl';
  const gapBefore = previous.left - (next.left + next.width);
  return isRightToLeftPair && gapBefore < maxGap && gapBefore > -next.size * 0.5;
}

/** Left and right edge on the page of the letters `from` to `to` of a run. */
function spanOf(run: Run, from: number, to: number, measure: Measure) {
  const fullWidth = measure(run.text, run.font) || 1;
  const widthUpTo = (end: number) =>
    (measure(run.text.slice(0, Math.max(0, end)), run.font) / fullWidth) * run.width;
  if (run.direction === 'rtl') {
    const right = run.left + run.width;
    return { left: right - widthUpTo(to), right: right - widthUpTo(from) };
  }
  return { left: run.left + widthUpTo(from), right: run.left + widthUpTo(to) };
}
