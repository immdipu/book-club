import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boxesFor,
  buildPageText,
  cutIntoWords,
  isReadable,
  packPageText,
  textBetween,
  unpackPageText,
  wholeWord,
  wordAt,
  type TextPiece,
} from '../../src/book/pageText.ts';
import { findOnPage } from '../../src/book/search.ts';

const measure = (text: string) => text.length;
const piece = (str: string, x: number, baseline: number, more: Partial<TextPiece> & { size?: number } = {}): TextPiece => ({
  str,
  matrix: [more.size ?? 10, 0, 0, more.size ?? 10, x, baseline],
  width: str.length * 5,
  font: 'serif',
  endsLine: true,
  ...more,
});
const page = (...pieces: TextPiece[]) => buildPageText(pieces, 400, 600, measure);

test('words get their own place on the page', () => {
  const text = page(piece('The river town', 40, 100));
  assert.deepEqual(text.words.map((word) => word.text), ['The', 'river', 'town']);
  assert.equal(text.words[1].x * 400, 40 + 4 * 5);
  assert.equal(wordAt(text.words, 65 / 400, 97 / 600, 0.02, 0.02), 1);
  assert.equal(wordAt(text.words, 0.9, 0.9, 0.02, 0.02), -1);
});

test('a word drawn in two pieces is one word', () => {
  const text = page(piece('W', 40, 100, { endsLine: false }), piece('aistcoat and', 45, 100));
  assert.deepEqual(text.words.map((word) => word.text), ['Waistcoat', 'and']);
});

test('a word cut by the end of a line is joined again', () => {
  const text = page(piece('it was won-', 40, 100), piece('derful there', 40, 114));
  assert.equal(wholeWord(text.words, 2), 'wonderful');
  assert.equal(wholeWord(text.words, 3), 'wonderful');
  assert.equal(textBetween(text.words, 0, 4), 'it was wonderful there');
});

test('paragraphs, headings and page numbers are told apart', () => {
  const line = 'some words that fill the whole line of this page here';
  const text = page(
    piece('Chapter One', 40, 60, { size: 20 }),
    piece(line, 40, 100),
    piece('and the last short one.', 40, 114),
    piece(line, 52, 128),
    piece('continues here.', 40, 142),
    piece('17', 200, 585),
  );
  assert.deepEqual(text.paragraphs.map((one) => one.kind), ['heading', 'text', 'text', 'page number']);
  assert.match(textBetween(text.words, text.paragraphs[2].from, text.paragraphs[2].to), /^some words .* continues here\.$/);
  assert.equal(findOnPage(text, 0, '17').length, 0);
});

test('right-to-left words are counted from the right', () => {
  const text = page(piece('אחת שתיים', 40, 100));
  assert.equal(text.words[0].text, 'אחת');
  assert.ok(text.words[0].x > text.words[1].x);
});

test('Chinese is cut into words without spaces', () => {
  const words = cutIntoWords('快乐王子的雕像。');
  assert.ok(words.length > 2);
  assert.equal(words.map((word) => word.text).join(''), '快乐王子的雕像。');
  const text = page(piece('快乐王子的雕像。', 40, 100));
  assert.equal(textBetween(text.words, 0, text.words.length - 1), '快乐王子的雕像。');
});

test('Arabic stored letter by letter, backwards, is read the right way round', () => {
  const letters = 'كتاب جديد 12';
  // Drawn from the left: the number, then every letter from last to first.
  const drawn = ['12', ' ', 'ﺪ', 'ﻳ', 'ﺪ', 'ﺟ', ' ', 'ﺏ', 'ﺎ', 'ﺘ', 'ﻛ'];
  let x = 40;
  const pieces = drawn.map((str) => {
    const one = piece(str, x, 100, { endsLine: false });
    x += str.length * 5;
    return one;
  });
  const text = page(...pieces);
  assert.equal(textBetween(text.words, 0, 9), letters);
  assert.ok(text.words[0].x > text.words[1].x);
  assert.ok(isReadable(text));
});

test('a vowel sign stays inside its Arabic word', () => {
  const loose = { endsLine: false };
  const sign = piece('ً', 47, 97, { ...loose, width: 0 });
  const gap = piece(' ', 45, 100, { ...loose, width: 0 });
  const text = page(piece('ﺎ', 40, 100, loose), sign, gap, piece('ﻲ', 45, 100, loose), piece('عال', 50, 100));
  assert.equal(text.words.map((word) => word.text).join('|'), 'عاليًا');
});

test('an English name inside Arabic stays in order', () => {
  const pieces = [piece('هنا', 40, 100, { endsLine: false }), piece(' ', 55, 100, { endsLine: false })];
  pieces.push(piece('Oscar ', 60, 100, { endsLine: false }), piece('Wilde', 90, 100, { endsLine: false }));
  pieces.push(piece(' ', 115, 100, { endsLine: false }), piece('الكاتب', 120, 100));
  const text = page(piece('كان الأمير السعيد', 40, 80), ...pieces);
  assert.equal(textBetween(text.words, 3, 9), 'الكاتب Oscar Wilde هنا');
});

test('Chinese letters saved as radicals are joined to the line', () => {
  const text = page(piece('快乐王', 40, 100, { endsLine: false }), piece('⼦', 55, 100), piece('的⻩金', 40, 114));
  assert.equal(textBetween(text.words, 0, text.words.length - 1), '快乐王子的黄金');
});

test('a page that hides its letters is not readable as text', () => {
  const text = page(piece('\u0000\u0000a b\u0000 good', 40, 100));
  assert.equal(isReadable(text), false);
});

test('a highlight over two lines has two strokes', () => {
  const text = page(piece('one two', 40, 100), piece('three four', 40, 114));
  assert.equal(boxesFor(text.words, 1, 2).length, 2);
});

test('search ignores capitals, accents and curly quotes, and finds phrases', () => {
  const text = page(piece('Alice’s CAFÉ was open', 40, 100));
  const [hit] = findOnPage(text, 4, "alice's cafe");
  assert.deepEqual([hit.page, hit.from, hit.to, hit.after], [4, 0, 1, 'was open']);
});

test('page text survives the trip, and broken text is refused', () => {
  const text = page(piece('The river town', 40, 100));
  const copy = unpackPageText(JSON.parse(JSON.stringify(packPageText(text))))!;
  assert.deepEqual(copy.words.map((word) => word.text), ['The', 'river', 'town']);
  assert.deepEqual(copy.paragraphs, text.paragraphs);
  const broken = [null, 'x', {}, { size: [0, 0], words: [], paragraphs: [] }, { size: [1, 1], words: [['a']], paragraphs: [] }];
  for (const one of broken) assert.equal(unpackPageText(one), null);
  assert.equal(unpackPageText({ size: [1, 1], words: [], paragraphs: [[0, 3, 'text']] }), null, 'points past the last word');
  const words = ['a', 'b', 'c'].map((word) => [word, 1, 1, 1, 1, 0, 0]);
  assert.ok(unpackPageText({ size: [1, 1], words, paragraphs: [[0, 1, 'text'], [2, 2, 'heading']] }));
  assert.equal(unpackPageText({ size: [1, 1], words, paragraphs: [[0, 1, 'text'], [1, 2, 'text']] }), null, 'overlapping');
});
