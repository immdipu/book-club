import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toSpoken } from '../../src/voice/humanVoice.ts';

test('Roman numbers are read as numbers, and other capital letters stay', () => {
  assert.equal(toSpoken('CHAPTER II.'), 'CHAPTER 2.');
  assert.equal(toSpoken('Chapter XIV'), 'Chapter 14');
  assert.equal(toSpoken('II. THE RED-HEADED LEAGUE'), '2. THE RED-HEADED LEAGUE');
  for (const text of [
    'I. Then he left.',
    'I am part I think of it',
    'It is the best part. I like it.',
    'CIVIL WAR',
    'He came in.',
  ]) {
    assert.equal(toSpoken(text), text);
  }
});
