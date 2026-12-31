import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMessage } from '../../src/room/readMessage.ts';
import { book, table } from './tables.ts';

test('strange messages are ignored', () => {
  const strange = [
    null,
    7,
    [],
    { type: 'nope' },
    { type: 'here', here: { book: null, page: -1, ink: 0, version: 0 } },
    { type: 'here', here: { book: null, page: 1, ink: 99, version: 0 } },
    { type: 'table', table: { ...table, book: { ...book, pageCount: 0 } } },
    { type: 'table', table: { ...table, control: 'everyone' } },
    { type: 'page', book: 'b', place: { page: 1, number: -1 } },
    { type: 'picture', book: 'b', number: 1, page: 1, format: 'svg', part: 0, parts: 1, data: '' },
    { type: 'picture', book: 'b', number: 1, page: 1, format: 'webp', part: 5, parts: 2, data: '' },
    { type: 'want', book: 'b', pages: 7, arrived: 0 },
    { type: 'finger', book: 'b', finger: { page: 1, from: 5, to: 2 } },
    { type: 'marks', book: 'b', marks: 'x' },
  ];
  for (const message of strange) {
    assert.equal(readMessage(message), null, JSON.stringify(message));
  }
  assert.deepEqual(readMessage({ type: 'table', table }), { type: 'table', table });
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

test('only known speakers are accepted from the room', () => {
  const voice = { page: 1, from: 0, to: 5, speed: 1 };
  const read = (speaker: unknown) =>
    readMessage({ type: 'voice', book: 'a', voice: { ...voice, speaker } });
  assert.deepEqual(read('story'), {
    type: 'voice',
    book: 'a',
    voice: { ...voice, speaker: 'story' },
  });
  assert.deepEqual(read('https://bad.example/voice'), {
    type: 'voice',
    book: 'a',
    voice: { ...voice, speaker: undefined },
  });
});

test('a pause is only accepted as yes or no', () => {
  const voice = { page: 1, from: 0, to: 5, speed: 1, speaker: undefined };
  const read = (isPaused: unknown) =>
    readMessage({ type: 'voice', book: 'a', voice: { ...voice, isPaused } });
  assert.deepEqual(read(true), { type: 'voice', book: 'a', voice: { ...voice, isPaused: true } });
  assert.deepEqual(read('yes'), { type: 'voice', book: 'a', voice });
});
