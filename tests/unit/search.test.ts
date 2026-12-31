import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findOnPage } from '../../src/pdf/search.ts';
import { page, piece } from './printPage.ts';

test('search ignores capitals, accents and curly quotes, and finds phrases', () => {
  const text = page(piece('Alice’s CAFÉ was open', 40, 100));
  const [hit] = findOnPage(text, 4, "alice's cafe");
  assert.deepEqual([hit.page, hit.from, hit.to, hit.after], [4, 0, 1, 'was open']);
});

test('search finds a word that a line end cuts in two', () => {
  const text = page(piece('a plat-', 40, 100), piece('inum chain', 40, 114));
  const [hit] = findOnPage(text, 0, 'platinum chain');
  assert.deepEqual([hit.from, hit.to, hit.match], [1, 3, 'platinum chain']);
});

test('search keeps the vowel signs of Hindi and Thai, which make another word', () => {
  assert.equal(findOnPage(page(piece('रोम का राजा', 40, 100)), 0, 'राम').length, 0);
  assert.equal(findOnPage(page(piece('ไม้', 40, 100)), 0, 'ไม่').length, 0);
  assert.equal(findOnPage(page(piece('ज़मीन', 40, 100)), 0, 'जमीन').length, 1);
  assert.equal(findOnPage(page(piece('Việt', 40, 100)), 0, 'viet').length, 1);
});
