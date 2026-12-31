import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPageText, type TextPiece } from '../../src/pdf/buildPageText.ts';
import { packPageText, unpackPageText } from '../../src/pdf/packPageText.ts';
import { cutIntoWords, isReadable, textBetween, wholeWord } from '../../src/pdf/pageText.ts';
import { findOnPage } from '../../src/pdf/search.ts';
import { sentencesOf } from '../../src/pdf/sentences.ts';
import { boxesFor, findWordAt } from '../../src/pdf/wordBoxes.ts';

const measure = (text: string) => text.length;
const piece = (
  str: string,
  x: number,
  baseline: number,
  more: Partial<TextPiece> & { size?: number } = {},
): TextPiece => ({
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
  assert.deepEqual(
    text.words.map((word) => word.text),
    ['The', 'river', 'town'],
  );
  assert.equal(text.words[1].x * 400, 40 + 4 * 5);
  assert.equal(findWordAt(text.words, 65 / 400, 97 / 600, 0.02, 0.02), 1);
  assert.equal(findWordAt(text.words, 0.9, 0.9, 0.02, 0.02), -1);
});

test('a word drawn in two pieces is one word', () => {
  const text = page(piece('W', 40, 100, { endsLine: false }), piece('aistcoat and', 45, 100));
  assert.deepEqual(
    text.words.map((word) => word.text),
    ['Waistcoat', 'and'],
  );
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
  assert.deepEqual(
    text.paragraphs.map((one) => one.kind),
    ['heading', 'text', 'text', 'page number'],
  );
  assert.match(
    textBetween(text.words, text.paragraphs[2].from, text.paragraphs[2].to),
    /^some words .* continues here\.$/,
  );
  assert.equal(findOnPage(text, 0, '17').length, 0);
});

const wholeLine = 'some words that fill the whole line of this page here';
/** Prints lines under each other and gives back the paragraphs. Spaces in front move a line in, '' leaves a gap. */
const paragraphsOf = (lines: string[]) => {
  const place = (line: string) => 40 + line.search(/\S/) * 5;
  const text = page(
    ...lines.flatMap((line, row) =>
      line ? [piece(line.trim(), place(line), 100 + row * 14)] : [],
    ),
  );
  return text.paragraphs.map((one) => textBetween(text.words, one.from, one.to));
};

test('every verse begins a new line', () => {
  const verses = [
    'How doth the little crocodile',
    'Improve his shining tail,',
    'And pour the waters of the Nile',
  ];
  assert.deepEqual(paragraphsOf([wholeLine, `${wholeLine}.`, '', ...verses]).slice(1), verses);
});

test('every speech is a paragraph of its own, also when it is long', () => {
  const lines = [
    `   “${wholeLine}.”`,
    '   “He might.”',
    '   “Did he?” she asked him, and she looked at the door',
    'and at the window.',
  ];
  const speeches = [
    `“${wholeLine}.”`,
    '“He might.”',
    '“Did he?” she asked him, and she looked at the door and at the window.',
  ];
  assert.deepEqual(paragraphsOf(lines), speeches);
});

test('short paragraphs stay apart in Hindi and Urdu too, where sentences end with other signs', () => {
  assert.equal(
    paragraphsOf(['राजा घर गया।', 'उसके सब लोग बहुत देर तक वहाँ चुप खड़े रहे', 'और रोए।']).length,
    2,
  );
  const urdu = ['وہ کہاں گیا؟', 'بادشاہ کچھ نہیں بولا اور وہ بہت دیر تک چپ رہا', 'اور رویا۔'];
  const text = page(...urdu.map((line, row) => piece(line, 300 - line.length * 5, 100 + row * 14)));
  assert.equal(text.paragraphs.length, 2);
});

test('the points of a list stay apart, and a long one stays whole', () => {
  const lines = [
    `1. ${wholeLine}`,
    'before he stood there?',
    'a) in a tree',
    'b) under a bridge',
    '2. What did he give?',
  ];
  assert.deepEqual(paragraphsOf(lines), [
    `1. ${wholeLine} before he stood there?`,
    ...lines.slice(2),
  ]);
});

test('in two columns a line that ends with a full stop does not end the paragraph', () => {
  const left = [
    'The tall column stood in the park.',
    'Children followed it to the school',
    'and a bird flew over the old city',
  ];
  const right = ['until the evening came. The people', 'went home then.'];
  const print = (line: string, x: number, row: number) => piece(line, x, 100 + row * 14);
  const text = page(
    ...left.map((line, row) => print(line, 30, row)),
    ...right.map((line, row) => print(line, 210, row)),
  );
  assert.equal(text.paragraphs.length, 1);
});

test('a line at the foot of the page that is stored first stays apart', () => {
  const text = page(
    piece('12 | The Happy Prince', 40, 570),
    piece('High above the city,', 40, 100),
    piece('on a column', 40, 114),
  );
  assert.equal(
    textBetween(text.words, text.paragraphs[0].from, text.paragraphs[0].to),
    '12 | The Happy Prince',
  );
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
  const text = page(
    piece('ﺎ', 40, 100, loose),
    sign,
    gap,
    piece('ﻲ', 45, 100, loose),
    piece('عال', 50, 100),
  );
  assert.equal(text.words.map((word) => word.text).join('|'), 'عاليًا');
  // The same when pdf.js says that the line ends after the sign.
  const early = page(
    { ...sign, endsLine: true },
    piece('ﺎ', 40, 100, loose),
    piece('ﻲ', 45, 100, loose),
    piece('عال', 50, 100),
  );
  assert.equal(early.words.map((word) => word.text).join('|'), 'عاليًا');
});

test('an English name inside Arabic stays in order', () => {
  const pieces = [
    piece('هنا', 40, 100, { endsLine: false }),
    piece(' ', 55, 100, { endsLine: false }),
  ];
  pieces.push(
    piece('Oscar ', 60, 100, { endsLine: false }),
    piece('Wilde', 90, 100, { endsLine: false }),
  );
  pieces.push(piece(' ', 115, 100, { endsLine: false }), piece('الكاتب', 120, 100));
  const text = page(piece('كان الأمير السعيد', 40, 80), ...pieces);
  assert.equal(textBetween(text.words, 3, 9), 'الكاتب Oscar Wilde هنا');
});

test('Chinese letters saved as radicals are joined to the line', () => {
  const text = page(
    piece('快乐王', 40, 100, { endsLine: false }),
    piece('⼦', 55, 100),
    piece('的⻩金', 40, 114),
  );
  assert.equal(textBetween(text.words, 0, text.words.length - 1), '快乐王子的黄金');
});

test('a page that hides its letters is not readable as text', () => {
  const text = page(piece('\u0000\u0000a b\u0000 good', 40, 100));
  assert.equal(isReadable(text), false);
});

test('a word printed twice for a shadow is read once', () => {
  const twice = [
    piece('The Broken Mast', 40, 100),
    piece('The Broken Mast', 41, 101),
    piece('It fell.', 40, 120),
  ];
  assert.equal(textBetween(page(...twice).words, 0, 9), 'The Broken Mast It fell.');
});

test('a Mac space with a strange number is a space', () => {
  assert.equal(page(piece('모든\u0001인간은', 40, 100)).words.length, 2);
});

test('Arabic brackets open and close the right way round', () => {
  const inside = { endsLine: false };
  const text = page(
    piece('(', 40, 100, inside),
    piece('العشاء', 45, 100, inside),
    piece(')', 75, 100),
  );
  assert.equal(text.words[0].text, '(العشاء)');
});

test('Hebrew with vowel points does not fall apart at blanks without width', () => {
  const inside = { endsLine: false };
  const text = page(
    piece('ית', 40, 100, inside),
    piece(' ', 50, 100, { ...inside, width: 0.2 }),
    piece('ברא', 50, 100),
  );
  assert.equal(text.words[0].text, 'בראית');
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
  for (const one of broken) assert.equal(unpackPageText(one), null);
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
  assert.ok(read(long).length > 1 && read(long).every((one) => one.length < 260));
  assert.equal(read(long).join(' '), textBetween(long.words, 0, long.words.length - 1));
});
