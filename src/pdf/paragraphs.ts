import { isRightToLeft, middle, type Paragraph, type Word } from './pageText.ts';

type Line = { from: number; to: number; left: number; right: number; top: number; height: number };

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
