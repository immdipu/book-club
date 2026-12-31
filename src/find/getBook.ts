// Gets a book from the list as a PDF. Where the books come from: scripts/find/SOURCES.md
import { type FoundBook, findFile } from './bookList.ts';
import { cleanBook, readPlainText, type TextBook } from './bookText.ts';
import { download, readBytes } from './download.ts';
import { readEpub, type ReadBytes } from './epub.ts';
import type { FontTable } from './font.ts';
import { readHtml } from './html.ts';
import { makePdf } from './makePdf.ts';

export type OnProgress = (done: number, total: number) => void;

export async function getBook(
  book: FoundBook,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<Blob> {
  if (book.pdf) {
    const file = await download(book.pdf.url, { signal, onProgress });
    if ((await file.slice(0, 4).text()) !== '%PDF') throw new Error('This is not a PDF');
    return file;
  }
  const number = Number(book.id.split('/')[1]);
  const [text, fonts] = await Promise.all([
    getText(number, signal),
    readJson<FontTable>('fonts/fonts.json', signal),
  ]);
  const { title, author } = book;
  return makePdf(cleanBook({ ...text, title, author, language: book.language || 'en' }), {
    fonts,
    loadFont: async (name) => readBytes(await download(findFile(`fonts/${name}.z`), { signal })),
    id: number,
    credits: [
      `${title} is free in the USA, because its copyright has ended there. In other countries, please check the law.`,
      'Typeset for Book Club.',
    ],
  });
}

async function readJson<Content>(path: string, signal: AbortSignal): Promise<Content> {
  return JSON.parse(await (await download(findFile(path), { signal })).text());
}

/** The number of the ZIP, where the book begins in it, its size, and the name of the copy on GitHub. */
type FilePlace = [zip: number, start: number, size: number, copy: string];

async function getText(number: number, signal: AbortSignal): Promise<TextBook> {
  const places = await readJson<Record<string, FilePlace>>(
    `places/${Math.floor(number / 1000)}.json`,
    signal,
  );
  const [zip, start, size, copy] = places[number];
  try {
    return await getEpub(zip, start, size, signal);
  } catch (error) {
    if (signal.aborted || !copy) throw error;
    console.warn('The first place has no such book', error);
    return getCopy(number, copy, signal);
  }
}

const zips =
  'https://huggingface.co/datasets/flymin/Project_Gutenberg_EPUB/resolve/edabc715a875d4a62eeeedd6a838a627fbde7dab/data';

/** A larger book has pictures, which this app does not show, so only its text is downloaded. */
const maxWholeSize = 1_500_000;

async function getEpub(zip: number, start: number, size: number, signal: AbortSignal) {
  const url = `${zips}/Project_Gutenberg_EPUB_images_${String(zip).padStart(4, '0')}.zip`;
  const read: ReadBytes = async (from, to) =>
    readBytes(await download(url, { signal, range: [start + from, start + to] }));
  const whole = size <= maxWholeSize ? await read(0, size) : null;
  const epub = await readEpub(size, whole ? async (from, to) => whole.slice(from, to) : read);
  if (!epub.rights.startsWith('Public domain')) throw new Error('This book is not free');
  return epub;
}

/** Older copies of the same books, one project for each. They have the web page, the plain text, or both. */
async function getCopy(number: number, name: string, signal: AbortSignal): Promise<TextBook> {
  const folder = `https://raw.githubusercontent.com/GITenberg/${name}/HEAD`;
  const files = [
    `${number}-h/${number}-h.htm`,
    `${number}-0.txt`,
    `${number}-8.txt`,
    `${number}.txt`,
  ];
  let problem: unknown;
  for (const file of files) {
    try {
      const text = decodeText(await readBytes(await download(`${folder}/${file}`, { signal })));
      const book: TextBook = { title: '', author: '', language: '', blocks: [] };
      if (file.endsWith('.htm')) readHtml(text, book.blocks);
      else book.blocks = readPlainText(text);
      return book;
    } catch (error) {
      if (signal.aborted) throw error;
      problem = error;
    }
  }
  throw problem;
}

/** Older files are not in UTF-8 but in the Western European letters of Windows. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
