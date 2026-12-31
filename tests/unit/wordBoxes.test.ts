import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxesFor } from '../../src/pdf/wordBoxes.ts';
import { page, piece } from './printPage.ts';

test('a highlight over two lines has two strokes', () => {
  const text = page(piece('one two', 40, 100), piece('three four', 40, 114));
  assert.equal(boxesFor(text.words, 1, 2).length, 2);
});
