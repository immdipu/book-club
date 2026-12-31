import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textBetween } from '../../src/pdf/pageText.ts';
import { sentencesOf } from '../../src/pdf/sentences.ts';
import { page, piece } from './printPage.ts';

test('a page is cut into sentences for the voice', () => {
  const read = (text: ReturnType<typeof page>) =>
    sentencesOf(text).map(({ from, to }) => textBetween(text.words, from, to));
  assert.deepEqual(
    read(
      page(
        piece('Dear Mr. Rat, come in! “Why?” asked he.', 40, 100),
        piece('* * *', 40, 160),
        piece('17', 200, 585),
      ),
    ),
    ['Dear Mr. Rat, come in!', '“Why?” asked he.'],
  );
  const long = page(
    ...Array.from({ length: 12 }, (_, line) =>
      piece('and on, and on it goes without an end', 40, 100 + line * 14),
    ),
  );
  assert.ok(read(long).length > 1 && read(long).every((sentence) => sentence.length < 260));
  assert.equal(read(long).join(' '), textBetween(long.words, 0, long.words.length - 1));
});
