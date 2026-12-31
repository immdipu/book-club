import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRomanNumbers } from '../../src/voice/humanVoice.ts';

test('Roman numbers are read as numbers, and other capital letters stay', () => {
  assert.equal(readRomanNumbers('CHAPTER II.'), 'CHAPTER 2.');
  assert.equal(readRomanNumbers('Chapter XIV'), 'Chapter 14');
  assert.equal(readRomanNumbers('II. THE RED-HEADED LEAGUE'), '2. THE RED-HEADED LEAGUE');
  for (const text of [
    'I. Then he left.',
    'I am part I think of it',
    'It is the best part. I like it.',
    'CIVIL WAR',
    'He came in.',
  ]) {
    assert.equal(readRomanNumbers(text), text);
  }
});
