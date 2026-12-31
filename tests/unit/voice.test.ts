import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMessage } from '../../src/room/readMessage.ts';
import { toSpoken } from '../../src/voice/humanVoice.ts';
import { isEnglish } from '../../src/words/languages.ts';

test('Roman numbers are read as numbers, and other capital letters stay', () => {
  assert.equal(toSpoken('CHAPTER II.'), 'CHAPTER 2.');
  assert.equal(toSpoken('Chapter XIV'), 'Chapter 14');
  assert.equal(toSpoken('II. THE RED-HEADED LEAGUE'), '2. THE RED-HEADED LEAGUE');
  for (const same of [
    'I. Then he left.',
    'I am part I think of it',
    'It is the best part. I like it.',
    'CIVIL WAR',
    'He came in.',
  ]) {
    assert.equal(toSpoken(same), same);
  }
});

test('the human voice reads only English', () => {
  const english =
    'the old man went to the river and it was cold but he had a boat that was his and'.split(' ');
  const swedish =
    'det var en gång en gammal man som bodde vid havet och han hade ingen båt men han'.split(' ');
  assert.equal(isEnglish([...english, ...english, ...english]), true);
  assert.equal(isEnglish([...swedish, ...swedish, ...swedish]), false);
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
