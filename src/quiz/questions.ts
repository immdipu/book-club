// Makes the questions of a quiz: a sentence of the book with a gap, and four words from the same page to choose from.
import { isCutByLineEnd, isReadable, type PageText, type Word } from '../pdf/pageText.ts';
import { sentencesOf } from '../pdf/sentences.ts';
import type { Question } from '../room/messages.ts';

/** Words on each side of the gap. More would not fit beside the answers in a low window. */
const wordsAround = 8;

const denseScripts =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const onlyLetters = /^[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u;
const tooCommon = new Set(
  (
    'about after again always another anything because been before being between both came come could does done down each even ever every from going ' +
    'have having here herself himself into itself just know like little made make many might more most much must myself never nothing only other ' +
    'others over quite really said same seen shall should some something still such than that their them themselves then there ' +
    'these they thing things think this those though through under until upon very well went were what when where whether ' +
    'which while will with without would your yours yourself'
  ).split(' '),
);

/** Splits off the punctuation around a word. It stays in the sentence when the word is taken out. */
export function partsOf(text: string): { before: string; core: string; after: string } {
  const [, before, core, after] = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su.exec(text)!;
  return { before, core, after };
}

export const coreOf = (words: Word[], index: number) => partsOf(words[index]?.text ?? '').core;

export const isSameWord = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const startsWithCapital = (word: string) => /^\p{Lu}/u.test(word);

/** False for both halves of a word that is cut at the end of a line. */
const isWhole = (words: Word[], index: number) =>
  !isCutByLineEnd(words, index) && !isCutByLineEnd(words, index - 1);

function isWorthLearning(word: string, minLength: number): boolean {
  // Words in these scripts have only a few letters.
  const length = denseScripts.test(word) ? word.length + 3 : word.length;
  return onlyLetters.test(word) && length >= minLength && !tooCommon.has(word.toLowerCase());
}

/** "king" and "kings" in one question would only be confusing. */
function isAlike(a: string, b: string): boolean {
  const length = denseScripts.test(a) ? 2 : 4;
  return isSameWord(a.slice(0, length), b.slice(0, length));
}

const hasSameEnding = (a: string, b: string) => isSameWord(a.slice(-2), b.slice(-2));

export function shuffled<Item>(items: Item[]): Item[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last -= 1) {
    const other = Math.floor(Math.random() * (last + 1));
    [result[last], result[other]] = [result[other], result[last]];
  }
  return result;
}

/** Makes a question about the word at `gap`, or returns null when the page has no good one. */
export function makeQuestion(text: PageText, page: number, gap: number): Question | null {
  const { words } = text;
  const answer = coreOf(words, gap);
  const sentence = sentencesOf(text).find(({ from, to }) => gap >= from && gap <= to);
  if (!sentence || sentence.to - sentence.from < 3) return null;
  if (!onlyLetters.test(answer) || !isWhole(words, gap)) return null;
  const from = Math.max(sentence.from, gap - wordsAround);
  const to = Math.min(sentence.to, gap + wordsAround);

  const candidates = words
    .map((_, index) => index)
    .filter((index) => {
      const word = coreOf(words, index);
      const isOutside = index < from || index > to;
      // One capital letter among small ones would give the answer away.
      const hasSameCase = startsWithCapital(word) === startsWithCapital(answer);
      return isOutside && hasSameCase && isWhole(words, index) && isWorthLearning(word, 4);
    });
  // Words about as long as the answer come first. A difference of two letters does not matter.
  const lengthDifference = (index: number) =>
    Math.max(2, Math.abs(answer.length - coreOf(words, index).length));
  const sorted = shuffled(candidates).sort((a, b) => lengthDifference(a) - lengthDifference(b));

  const choices = [gap];
  let hasSimilar = false;
  for (const index of sorted) {
    const word = coreOf(words, index);
    if (choices.some((choice) => isAlike(coreOf(words, choice), word))) continue;
    // Words with the same ending, like "asked" and "wished", often both fit the gap, so allow only one.
    if (hasSameEnding(word, answer)) {
      if (hasSimilar) continue;
      hasSimilar = true;
    }
    choices.push(index);
    if (choices.length === 4) return { page, from, to, gap, choices: shuffled(choices) };
  }
  return null;
}

/** Up to five questions about a page, each from another sentence. */
export function questionsOn(text: PageText, page: number): Question[] {
  if (!isReadable(text)) return [];
  const { words, paragraphs } = text;
  const isInText = (index: number) =>
    paragraphs.some(({ kind, from, to }) => kind === 'text' && index >= from && index <= to);
  const candidates = words
    .map((_, index) => index)
    .filter((index) => {
      const word = coreOf(words, index);
      // A capital letter means a name or the first word of a sentence.
      return isWorthLearning(word, 5) && !startsWithCapital(word) && isInText(index);
    });

  const questions: Question[] = [];
  for (const index of shuffled(candidates)) {
    if (questions.some(({ from, to }) => index >= from && index <= to)) continue;
    const question = makeQuestion(text, page, index);
    if (question) questions.push(question);
    if (questions.length === 5) break;
  }
  return questions;
}

/** Finds a dictionary word on its page, or returns -1. The page can say "lasted" where the dictionary says "last". */
export function findWord({ words }: PageText, word: string): number {
  const exact = words.findIndex((_, index) => isSameWord(coreOf(words, index), word));
  if (exact >= 0 || word.length < 4) return exact;
  return words.findIndex((_, index) =>
    coreOf(words, index).toLowerCase().startsWith(word.toLowerCase()),
  );
}
