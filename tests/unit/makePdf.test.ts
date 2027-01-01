import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cleanBook, readPlainText, textOf } from '../../src/find/bookText.ts';
import { readEpub } from '../../src/find/epub.ts';
import { makePdf } from '../../src/find/makePdf.ts';
import { readJpeg } from '../../src/find/pictures.ts';

const epub = new Uint8Array(readFileSync(join(import.meta.dirname, '../books/lighthouse.epub')));
const fonts = join(import.meta.dirname, '../../public/find/fonts');
const options = {
  fonts: JSON.parse(readFileSync(join(fonts, 'fonts.json'), 'utf8')),
  loadFont: async (file: string) => readFileSync(join(fonts, `${file}.z`)),
  cover: null,
  loadPicture: async () => null,
  id: 84,
  credits: ['The last page.'],
};

async function readLighthouse() {
  let loaded = 0;
  const book = await readEpub(epub.length, async (from, to) => {
    loaded += to - from;
    return epub.slice(from, to);
  });
  return { book, loaded };
}

it('keeps the book itself, and nothing about where it is from', async () => {
  const { book, loaded } = await readLighthouse();
  assert.equal(book.rights, 'Public domain in the USA.');
  assert.ok(loaded < epub.length / 2, 'the picture is not downloaded with the text');
  assert.deepEqual(
    cleanBook(book).blocks.map((block) => `${block.kind}: ${textOf(block)}`),
    [
      'heading: Chapter 1',
      'text: Every evening the cat climbed the ninety‑nine steps of the lighthouse and sat down beside the lamp.',
      'text: “Is it not too bright for you?” asked the keeper—but the cat only closed one eye.',
      'picture: The cat and\nthe lamp',
      'verse: The sea is wide,\nThe night is long.',
      'heading: Chapter 2',
      'text: One winter the lamp went out. The cat ran down all the steps and woke the keeper.',
      // The file of this one is missing, so it gets no place on the pages.
      'picture: The cat and the lamp.',
      'text: A small ship came home that night, and nobody on it ever knew why.',
    ],
  );
});

it('sets a book on pages, with its letters and its chapters', async () => {
  const { book } = await readLighthouse();
  const pdf = await makePdf(cleanBook(book), options);
  const data = new Uint8Array(await pdf.arrayBuffer());
  const document = await getDocument({ data, verbosity: 0 }).promise;
  assert.equal(document.numPages, 4);
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const { items } = await (await document.getPage(number)).getTextContent();
    const text = items.map((item) => ('str' in item ? item.str + (item.hasEOL ? ' ' : '') : ''));
    pages.push(text.join('').replace(/\s+/g, ' ').trim());
  }
  assert.equal(pages[0], 'The Lighthouse Cat Nobody Special');
  assert.match(pages[1], /^Chapter 1 Every evening the cat climbed the ninety‑nine steps/);
  assert.match(pages[2], /^Chapter 2 One winter the lamp went out\./);
  assert.equal(pages[3], 'The last page. 4');
  const chapters = await document.getOutline();
  assert.deepEqual(
    chapters.map((chapter) => chapter.title),
    ['Chapter 1', 'Chapter 2'],
  );
  await document.loadingTask.destroy();
});

it('refuses a book in letters that the font does not have', async () => {
  const blocks = readPlainText('我们的船在夜里回家了。\n\n没有人知道为什么。');
  const book = { title: 'A ship', author: '', language: 'zh', blocks };
  await assert.rejects(makePdf(book, options), /does not have these letters/);
});

it('finds the book in the plain text of an old copy', () => {
  const text = [
    'The Project Gutenberg EBook of A Ship, by Nobody',
    '*** START OF THIS PROJECT GUTENBERG EBOOK A SHIP ***',
    'Produced by Volunteers',
    'A SHIP',
    'by Nobody',
    'CHAPTER I',
    'It was a _very_ small\nship.',
    'End of the Project Gutenberg EBook of A Ship, by Nobody',
    'Please read the licence.',
  ].join('\r\n\r\n');
  const book = cleanBook({
    title: 'A Ship',
    author: 'Nobody',
    language: 'en',
    blocks: readPlainText(text),
  });
  assert.deepEqual(book.blocks.map(textOf), ['CHAPTER I', 'It was a very small ship.']);
});

it('shows the real cover and the drawings', async () => {
  const { book } = await readLighthouse();
  assert.equal(book.cover, 'OEBPS/17_cover.jpg');
  const loadPicture = async (path: string) => readJpeg(await book.openPicture(path));
  const cover = await loadPicture(book.cover);
  const pdf = await makePdf(cleanBook(book), { ...options, cover, loadPicture });
  const data = new Uint8Array(await pdf.arrayBuffer());
  const document = await getDocument({ data, verbosity: 0 }).promise;
  const pictureSizes: number[][] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const { fnArray, argsArray } = await page.getOperatorList();
    fnArray.forEach((command, index) => {
      if (command === OPS.paintImageXObject)
        pictureSizes.push([number, ...argsArray[index].slice(1)]);
    });
  }
  // The cover fills the first page, and the page has its shape.
  assert.deepEqual(pictureSizes, [
    [1, 200, 300],
    [2, 400, 300],
  ]);
  const { width, height } = (await document.getPage(1)).getViewport({ scale: 1 });
  assert.equal(height / width, 1.5);
  await document.loadingTask.destroy();
});
