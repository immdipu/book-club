import { isRightToLeft, middle, type Paragraph, type Word } from './pageText.ts';

type Line = { from: number; to: number; left: number; right: number; top: number; height: number };

const endsSentence = /[.!?:;。！？…؟۔।]["'”’)\]]*$/u;

/** A capital letter, a number, a dash, or the letter of an answer, as in "b)". */
const looksLikeStart = /^[^\p{L}]*\p{Lu}|^[\p{N}–—-]|^\(?\p{L}[.)]/u;

export function findParagraphs(words: Word[], width: number, height: number): Paragraph[] {
  const lines = findLines(words, width, height);
  if (lines.length === 0) return [];
  const bodyHeight = middle(lines.map((line) => line.height));
  const gaps = lines.slice(1).map((line, index) => line.top - lines[index].top);
  const usualGap = middle(gaps.filter((gap) => gap > 0)) || bodyHeight * 1.4;

  const paragraphs: Paragraph[] = [];
  let current: Paragraph | null = null;
  let isFirstLineOfParagraph = false;

  /** Decides if a line begins a new paragraph or continues the one before. */
  const startsParagraph = (index: number, isHeading: boolean): boolean => {
    const line = lines[index];
    const previous = lines[index - 1];
    const firstWord = words[line.from];
    const gap = line.top - previous.top;
    const maxGap = isHeading ? line.height * 1.9 : usualGap * 1.35;
    if (gap > maxGap || /^[•●▪]/.test(firstWord.text)) return true;

    const previousEnded = endsSentence.test(words[previous.to].text);
    const isNextColumn = gap < 0;
    if (isNextColumn) {
      // Some PDFs store the line at the foot of the page first.
      const previousWasFooter = previous.top > height * 0.9 && line.left < previous.right;
      return previousEnded || previousWasFooter;
    }
    if (isHeading) return false;

    const indent = line.left - previous.left;
    if (indent > bodyHeight * 0.6) return !isFirstLineOfParagraph || previousEnded;

    // The lines nearby that begin at the same place show how wide this column is.
    const column = lines
      .slice(Math.max(0, index - 8), index + 8)
      .filter((other) => Math.abs(other.left - previous.left) < width * 0.1);
    const columnLeft = Math.min(...column.map((other) => other.left));
    const columnRight = Math.max(...column.map((other) => other.right));

    // The next word would still have fitted, so this is a real line break, as in verses and lists.
    const previousWasShort = columnRight - previous.right > firstWord.w * width + bodyHeight * 0.4;
    if (previousWasShort) return previousEnded || looksLikeStart.test(firstWord.text);

    // Two indented lines in a row are two short paragraphs, as in dialogue.
    const previousWasIndented =
      isFirstLineOfParagraph && previous.left - columnLeft > bodyHeight * 0.6;
    return previousWasIndented && indent > -1 && previousEnded;
  };

  for (const [index, line] of lines.entries()) {
    if (isPageNumber(line, words, height)) {
      paragraphs.push({ from: line.from, to: line.to, kind: 'page number' });
      current = null;
      continue;
    }
    const isHeading = line.height > bodyHeight * 1.18;
    const kind = isHeading ? 'heading' : 'text';
    if (current && current.kind === kind && !startsParagraph(index, isHeading)) {
      current.to = line.to;
      isFirstLineOfParagraph = false;
      continue;
    }
    current = { from: line.from, to: line.to, kind };
    paragraphs.push(current);
    isFirstLineOfParagraph = true;
  }
  return paragraphs;
}

function findLines(words: Word[], width: number, height: number): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  let currentNumber = -1;
  // Right-to-left pages are measured from the right, so "left" is always where a line begins.
  const isMirrored = isRightToLeft(words.map((word) => word.text).join(' '));
  for (const [index, word] of words.entries()) {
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
      continue;
    }
    current.to = index;
    current.left = Math.min(current.left, left);
    current.right = Math.max(current.right, right);
    // A big first letter should not make the whole line look like a heading.
    current.height = Math.min(current.height, word.h * height);
  }
  return lines;
}

function isPageNumber(line: Line, words: Word[], height: number): boolean {
  const isNearEdge = line.top < height * 0.09 || line.top > height * 0.9;
  const text = words
    .slice(line.from, line.to + 1)
    .map((word) => word.text)
    .join('');
  return isNearEdge && /^[\-–—\s]*([0-9]+|[ivxlc]+)[\-–—\s]*$/i.test(text);
}
