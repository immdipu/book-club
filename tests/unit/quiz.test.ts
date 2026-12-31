import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPageText, type TextPiece } from '../../src/pdf/buildPageText.ts';
import { coreOf, findWord, makeQuestion, partsOf, questionsOn } from '../../src/quiz/questions.ts';
import { readMessage } from '../../src/room/readMessage.ts';

const line = (str: string, row: number): TextPiece => ({
  str,
  matrix: [10, 0, 0, 10, 40, 60 + row * 14],
  width: str.length * 5,
  font: 'serif',
  endsLine: true,
});
const page = (...lines: string[]) =>
  buildPageText(lines.map(line), 600, 600, (text) => text.length);

const story = page(
  'High above the city, on a tall column, stood the statue of the Prince.',
  'He was covered all over with thin leaves of golden metal, and he had two',
  'bright sapphires for eyes. Everybody admired him very much indeed. One night',
  'a little swallow flew over the houses, because his friends had travelled to',
  'Egypt six weeks before. The children looked at him with wonder and whispered.',
);

test('a question has a gap and four different words of the same page', () => {
  const gap = findWord(story, 'admired');
  const question = makeQuestion(story, 3, gap)!;
  assert.equal(question.page, 3);
  assert.equal(coreOf(story.words, question.gap), 'admired');
  assert.ok(question.choices.includes(gap));
  const words = question.choices.map((index) => coreOf(story.words, index).toLowerCase());
  assert.equal(new Set(words).size, 4);
  // Nobody finds the answer because the other words stand in the same sentence.
  for (const choice of question.choices) {
    if (choice !== gap) assert.ok(choice < question.from || choice > question.to);
  }
});

test('every question of a page is about another sentence and about a word worth learning', () => {
  const questions = questionsOn(story, 0);
  assert.ok(questions.length >= 3);
  const answers = questions.map(({ gap }) => coreOf(story.words, gap));
  for (const answer of answers) assert.match(answer, /^\p{Ll}{5,}$/u);
});

test('a page with hardly any words gives no question instead of a strange one', () => {
  assert.deepEqual(questionsOn(page('The end.'), 0), []);
  assert.equal(makeQuestion(story, 0, 9999), null);
  assert.equal(findWord(story, 'elephant'), -1);
});

test('signs around a word stay in the sentence', () => {
  assert.deepEqual(partsOf('“wonder,”'), { before: '“', core: 'wonder', after: ',”' });
  assert.deepEqual(partsOf('—'), { before: '—', core: '', after: '' });
});

test('quiz messages can only point at places in the book', () => {
  const question = { page: 2, from: 10, to: 20, gap: 12, choices: [12, 40, 50, 60] };
  const quiz = {
    id: 'abc',
    number: 0,
    count: 5,
    question,
    isShown: false,
    isOver: false,
    answers: {},
    right: {},
  };
  const read = (change: object) =>
    readMessage({ type: 'quiz', book: 'b', quiz: { ...quiz, ...change } });
  assert.deepEqual(read({}), { type: 'quiz', book: 'b', quiz });
  assert.deepEqual(readMessage({ type: 'quiz', book: 'b', quiz: null }), {
    type: 'quiz',
    book: 'b',
    quiz: null,
  });
  const wrong = [
    { choices: [12, 40, 50] },
    { choices: [12, 12, 50, 60] },
    { choices: [13, 40, 50, 60] },
    { choices: ['Buy this', 40, 50, 12] },
    { gap: 9 },
    { to: 5000 },
    { page: -1 },
  ];
  for (const change of wrong) assert.equal(read({ question: { ...question, ...change } }), null);
  assert.equal(read({ number: 5 }), null);
  assert.equal(readMessage({ type: 'choice', book: 'b', quiz: 'abc', number: 0, choice: 4 }), null);
  const spots = readMessage({
    type: 'lookedUp',
    book: 'b',
    words: [{ page: 1, word: 5 }, 'x', { page: 1 }],
  });
  assert.deepEqual(spots, { type: 'lookedUp', book: 'b', words: [{ page: 1, word: 5 }] });
});
