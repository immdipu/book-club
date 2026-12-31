import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packPageText, unpackPageText } from '../../src/pdf/packPageText.ts';
import { page, piece } from './printPage.ts';

test('page text survives the trip, and broken text is refused', () => {
  const text = page(piece('The river town', 40, 100));
  const copy = unpackPageText(JSON.parse(JSON.stringify(packPageText(text))))!;
  assert.deepEqual(
    copy.words.map((word) => word.text),
    ['The', 'river', 'town'],
  );
  assert.deepEqual(copy.paragraphs, text.paragraphs);
  const broken = [
    null,
    'x',
    {},
    { size: [0, 0], words: [], paragraphs: [] },
    { size: [1, 1], words: [['a']], paragraphs: [] },
  ];
  for (const value of broken) assert.equal(unpackPageText(value), null);
  assert.equal(
    unpackPageText({ size: [1, 1], words: [], paragraphs: [[0, 3, 'text']] }),
    null,
    'points past the last word',
  );
  const words = ['a', 'b', 'c'].map((word) => [word, 1, 1, 1, 1, 0, 0]);
  assert.ok(
    unpackPageText({
      size: [1, 1],
      words,
      paragraphs: [
        [0, 1, 'text'],
        [2, 2, 'heading'],
      ],
    }),
  );
  assert.equal(
    unpackPageText({
      size: [1, 1],
      words,
      paragraphs: [
        [0, 1, 'text'],
        [1, 2, 'text'],
      ],
    }),
    null,
    'overlapping',
  );
});
