import { textBetween, type PageText } from './pageText.ts';

export type Hit = { page: number; from: number; to: number; before: string; match: string; after: string };

const simplify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase();

/** Finds a phrase on one page. Accents, capitals and curly quotes do not matter. */
export function findOnPage(text: PageText, page: number, query: string): Hit[] {
  const wanted = simplify(query).trim().replace(/\s+/g, ' ');
  if (!wanted) return [];
  let whole = '';
  const starts: number[] = [];
  const pageNumbers = text.paragraphs.filter((one) => one.kind === 'page number');
  const isPageNumber = (index: number) => pageNumbers.some((one) => index >= one.from && index <= one.to);
  text.words.forEach((word, index) => {
    starts.push(whole.length);
    if (isPageNumber(index)) return;
    whole += simplify(textBetween(text.words, index, index)) + (word.glued ? '' : ' ');
  });
  const wordAtPlace = (place: number) => {
    let word = 0;
    while (word + 1 < starts.length && starts[word + 1] <= place) word += 1;
    return word;
  };
  // Words around a hit, without running into the page number.
  const firstWord = text.words.findIndex((_, index) => !isPageNumber(index));
  const hits: Hit[] = [];
  let place = whole.indexOf(wanted);
  while (place >= 0) {
    const from = wordAtPlace(place);
    const to = wordAtPlace(place + wanted.length - 1);
    hits.push({
      page,
      from,
      to,
      before: from > firstWord ? textBetween(text.words, Math.max(firstWord, from - 5), from - 1) : '',
      match: textBetween(text.words, from, to),
      after: textBetween(text.words, to + 1, to + 7),
    });
    place = whole.indexOf(wanted, place + wanted.length);
  }
  return hits;
}
