import { isCutByLineEnd, type PageText, textBetween } from './pageText.ts';

export type Hit = {
  page: number;
  from: number;
  to: number;
  before: string;
  match: string;
  after: string;
};

// The accents of European letters, the signs of Hebrew and Arabic, and the Hindi dot below.
// The other signs of Hindi and Thai are vowels. Without them it would be another word.
const accents = /[\u0300-\u036F\u0591-\u05C7\u0610-\u061A\u064B-\u065F\u0670\u093C]/g;

const simplify = (text: string) =>
  text
    .normalize('NFD')
    .replace(accents, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();

/** Finds a phrase on one page. Accents, capitals and curly quotes do not matter. */
export function findOnPage(text: PageText, page: number, query: string): Hit[] {
  const phrase = simplify(query).trim().replace(/\s+/g, ' ');
  if (!phrase) return [];

  const pageNumbers = text.paragraphs.filter((paragraph) => paragraph.kind === 'page number');
  const isPageNumber = (index: number) =>
    pageNumbers.some(({ from, to }) => index >= from && index <= to);

  let pageText = '';
  const wordStarts: number[] = [];
  text.words.forEach((word, index) => {
    wordStarts.push(pageText.length);
    if (isPageNumber(index)) return;
    const isJoined = word.glued || isCutByLineEnd(text.words, index);
    pageText += simplify(textBetween(text.words, index, index)) + (isJoined ? '' : ' ');
  });
  const wordAt = (position: number) => {
    let word = 0;
    while (word + 1 < wordStarts.length && wordStarts[word + 1] <= position) word += 1;
    return word;
  };

  // A page number at the top is not part of the words before a hit.
  const firstWord = text.words.findIndex((_, index) => !isPageNumber(index));
  const hits: Hit[] = [];
  let position = pageText.indexOf(phrase);
  while (position >= 0) {
    const from = wordAt(position);
    const to = wordAt(position + phrase.length - 1);
    const beforeFrom = Math.max(firstWord, from - 5);
    hits.push({
      page,
      from,
      to,
      before: from > firstWord ? textBetween(text.words, beforeFrom, from - 1) : '',
      match: textBetween(text.words, from, to),
      after: textBetween(text.words, to + 1, to + 7),
    });
    position = pageText.indexOf(phrase, position + phrase.length);
  }
  return hits;
}
