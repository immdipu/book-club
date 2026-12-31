export type Word = {
  text: string;
  /** Position and size as a fraction of the page, 0 to 1. */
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

/** Used for letters that the PDF draws without saying which letter they are. */
export const unknownLetter = '\uFFFD';

/** The box of a word is a little taller than its letters. */
export const boxPerLetter = 1.08;

export const scriptsWithoutSpaces =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null;

type Part = { text: string; start: number; glued: boolean };

/** Cuts text into words, also in scripts that are written without spaces. */
export function cutIntoWords(text: string): Part[] {
  const parts: Part[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    const chunk = match[0];
    const start = match.index;
    if (!scriptsWithoutSpaces.test(chunk) || !wordSegmenter) {
      parts.push({ text: chunk, start, glued: false });
      continue;
    }
    let last: Part | null = null;
    for (const piece of wordSegmenter.segment(chunk)) {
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

export const rightToLeftLetter =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

export const leftToRightLetter = /[\p{L}\p{N}]/u;

/** True when most letters belong to a script written from right to left. */
export function isRightToLeft(text: string): boolean {
  let balance = 0;
  for (const letter of text) {
    if (rightToLeftLetter.test(letter)) balance += 1;
    else if (/\p{L}/u.test(letter)) balance -= 1;
  }
  return balance > 0;
}

/** False when too many letters are unknown to show the text without the picture of the page. */
export function isReadable(text: PageText): boolean {
  const brokenCount = text.words.filter((word) => word.text.includes(unknownLetter)).length;
  return text.words.length > 0 && brokenCount <= text.words.length * 0.15;
}

export function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** The usual size of the letters, as a fraction of the page height. */
export const letterSize = (text: PageText) =>
  median(text.words.map((word) => word.h)) / boxPerLetter;

/** True when a word was cut in two at the end of a line, like "won-" + "derful". */
export function isCutByLineEnd(words: Word[], index: number): boolean {
  const word = words[index];
  const next = words[index + 1];
  if (!word || !next || next.line === word.line) return false;
  return /\p{L}[-\u00AD\u2010]$/u.test(word.text) && /^\p{Ll}/u.test(next.text);
}

/** The word at this index, joined again if a line end cut it in two. */
export function wholeWord(words: Word[], index: number): string {
  const text = words[index]?.text ?? '';
  if (isCutByLineEnd(words, index)) return text.slice(0, -1) + words[index + 1].text;
  if (index > 0 && isCutByLineEnd(words, index - 1)) {
    return words[index - 1].text.slice(0, -1) + text;
  }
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
