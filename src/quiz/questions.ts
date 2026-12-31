// Makes the questions of a quiz: a sentence of the book with a gap, and four words from the same page to choose from.
import { isCutByLineEnd, isReadable, type PageText, type Word } from '../pdf/pageText.ts';
import { sentencesOf } from '../pdf/sentences.ts';
import type { Question } from '../room/messages.ts';

/** Words on each side of the gap. More would not fit beside the answers in a low window. */
const wordsAround = 8;

const noSpaces =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const onlyLetters = /^[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u;
/** Nobody learns anything from these. */
const tooCommon = new Set(
  (
    'about after again always another anything because been before being between both came come could does done down each even ever every from going ' +
    'have having here herself himself into itself just know like little made make many might more most much must myself never nothing only other ' +
    'others over quite really said same seen shall should some something still such than that their them themselves then there ' +
    'these they thing things think this those though through under until upon very well went were what when where whether ' +
    'which while will with without would your yours yourself'
  ).split(' '),
);

/** A word without the signs around it, which stay in the sentence when the word is taken out. */
export function partsOf(text: string): { before: string; core: string; after: string } {
  const [, before, core, after] = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su.exec(text)!;
  return { before, core, after };
}

export const coreOf = (words: Word[], index: number) => partsOf(words[index]?.text ?? '').core;

export const isSameWord = (one: string, two: string) => one.toLowerCase() === two.toLowerCase();

const startsLarge = (word: string) => /^\p{Lu}/u.test(word);

/** Half a word at the end of a line cannot stand alone. */
const isWhole = (words: Word[], index: number) =>
  !isCutByLineEnd(words, index) && !isCutByLineEnd(words, index - 1);

function isWorthLearning(word: string, shortest: number): boolean {
  const length = noSpaces.test(word) ? word.length + 3 : word.length;
  return onlyLetters.test(word) && length >= shortest && !tooCommon.has(word.toLowerCase());
}

/** "king" and "kings" in one question would only be confusing. */
function isAlike(one: string, two: string): boolean {
  const start = noSpaces.test(one) ? 2 : 4;
  return isSameWord(one.slice(0, start), two.slice(0, start));
}

const hasSameEnd = (one: string, two: string) => isSameWord(one.slice(-2), two.slice(-2));

export function shuffled<Item>(items: Item[]): Item[] {
  const mixed = [...items];
  for (let last = mixed.length - 1; last > 0; last -= 1) {
    const other = Math.floor(Math.random() * (last + 1));
    [mixed[last], mixed[other]] = [mixed[other], mixed[last]];
  }
  return mixed;
}

/** Takes one word out of its sentence. Gives null when the page has no good question about it. */
export function makeQuestion(text: PageText, page: number, gap: number): Question | null {
  const { words } = text;
  const answer = coreOf(words, gap);
  const sentence = sentencesOf(text).find(({ from, to }) => gap >= from && gap <= to);
  if (
    !sentence ||
    !onlyLetters.test(answer) ||
    !isWhole(words, gap) ||
    sentence.to - sentence.from < 3
  )
    return null;
  const from = Math.max(sentence.from, gap - wordsAround);
  const to = Math.min(sentence.to, gap + wordsAround);

  const others = words
    .map((_, index) => index)
    .filter((index) => {
      const word = coreOf(words, index);
      // A large first letter among small ones would give the answer away.
      const fits = startsLarge(word) === startsLarge(answer) && isWhole(words, index);
      return fits && (index < from || index > to) && isWorthLearning(word, 4);
    });
  const chosen = [gap];
  let sameEnds = 0;
  // Words about as long as the answer come first.
  const byLength = shuffled(others).sort(
    (one, two) => awayFrom(answer, coreOf(words, one)) - awayFrom(answer, coreOf(words, two)),
  );
  for (const index of byLength) {
    const word = coreOf(words, index);
    if (chosen.some((one) => isAlike(coreOf(words, one), word))) continue;
    // Two words of the same kind, like "asked" and "wished", often both fit.
    if (hasSameEnd(word, answer) && sameEnds++ > 0) continue;
    chosen.push(index);
    if (chosen.length === 4) return { page, from, to, gap, choices: shuffled(chosen) };
  }
  return null;
}

/** Up to two letters more or less make no difference. */
const awayFrom = (answer: string, word: string) =>
  Math.max(2, Math.abs(answer.length - word.length));

/** Questions about good words of a page, each from another sentence, in any order. */
export function questionsOn(text: PageText, page: number): Question[] {
  if (!isReadable(text)) return [];
  const { words, paragraphs } = text;
  const isInText = (index: number) =>
    paragraphs.some((one) => one.kind === 'text' && index >= one.from && index <= one.to);
  const good = words
    .map((_, index) => index)
    // A large letter is a name or the first word of a sentence, and neither is worth much.
    .filter(
      (index) =>
        isWorthLearning(coreOf(words, index), 5) &&
        !startsLarge(coreOf(words, index)) &&
        isInText(index),
    );
  const questions: Question[] = [];
  for (const index of shuffled(good)) {
    if (questions.some(({ from, to }) => index >= from && index <= to)) continue;
    const question = makeQuestion(text, page, index);
    if (question) questions.push(question);
    if (questions.length === 5) break;
  }
  return questions;
}

/** Where a word from the dictionary stands on its page. The page may say "lasted" where the dictionary says "last". */
export function findWord({ words }: PageText, word: string): number {
  const exact = words.findIndex((_, index) => isSameWord(coreOf(words, index), word));
  if (exact >= 0 || word.length < 4) return exact;
  return words.findIndex((_, index) =>
    coreOf(words, index).toLowerCase().startsWith(word.toLowerCase()),
  );
}
