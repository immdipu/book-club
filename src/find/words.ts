// Words as people type them, for the search: typing errors, similar sounds, numbers, and words that say nothing.

const otherLetters: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };

/** "L’Été, 1" becomes "lete 1". Keeps tabs and line breaks. */
export const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '')
    .replace(/[ßæœøłđ]/g, (letter) => otherLetters[letter])
    .replace(/[^\p{L}\p{N}\n\t]+/gu, ' ');

const ones =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
// A Map, because an object would also have a "constructor".
const shortForms = new Map([
  ['dr', 'doctor'],
  ['mr', 'mister'],
  ['st', 'saint'],
  ['vol', 'volume'],
]);

/** The folded words of a text, with every number as digits: "Thirty-nine Steps" becomes "39", "steps". */
export function wordsOf(text: string): string[] {
  const words: string[] = [];
  let lastWasTens = false;
  for (const word of fold(text).split(/\s+/)) {
    if (!word) continue;
    const one = ones.indexOf(word);
    const ten = tens.indexOf(word);
    if (lastWasTens && one > 0 && one < 10) {
      words[words.length - 1] = String(Number(words[words.length - 1]) + one);
    } else if (one >= 0) words.push(String(one));
    else if (ten >= 0) words.push(String((ten + 2) * 10));
    else words.push(shortForms.get(word) ?? word);
    lastWasTens = ten >= 0;
  }
  return words;
}

/** People type these, but they say nothing about the book. */
const smallWords = new Set(
  (
    'a an and the of in on to by or for with about from i me my s some any all best good great famous old new want need ' +
    'book books novel novels pdf ebook full free read reading download online version ' +
    'libro libros livro livros livre livres buch bucher en em de la le el les der die das und y et'
  ).split(' '),
);

export const isSmallWord = (word: string) => smallWords.has(word);

/** The words that say something about the book. If there are only small ones, it is those: "It", "All for Love". */
export function keyWords(text: string): string[] {
  const words = wordsOf(text);
  const main = words.filter((word) => !smallWords.has(word));
  return main.length > 0 ? main : words;
}

/**
 * How many letters must change to turn one word into the other. Two letters in the wrong order count as one change.
 * Gives up above `max`.
 */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + change);
      const isSwapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      if (isSwapped) value = Math.min(value, beforeLast[j - 2] + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    beforeLast = last;
    last = row;
  }
  return last[b.length];
}

/** Words with a similar sound get the same letters: "shakspir" and "shakespeare" are both "skspr". */
export const soundOf = (word: string) =>
  word
    .replace(/ph/g, 'f')
    .replace(/ght/g, 't')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[ckqx]+/g, 'k')
    .replace(/z/g, 's')
    .replace(/w/g, 'v')
    .replace(/d/g, 't')
    .replace(/(?!^)[aeiouyh]+/g, '')
    .replace(/^[aeiouy]+/, 'a')
    .replace(/(.)\1+/g, '$1');

/** The "hr" of "harry" would fit too many other words. */
export const isClearSound = (sound: string) =>
  sound.length > 2 || (sound.length === 2 && !/^[ahl]/.test(sound));
