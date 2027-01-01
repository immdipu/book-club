// Gets a book from the list as a PDF. Where the books come from: scripts/find/SOURCES.md
import { type FoundBook, findFile } from './bookList.ts';
import { cleanBook, readPlainText, type TextBook } from './bookText.ts';
import { download, readBytes } from './download.ts';
import { type Epub, readEpub, type ReadBytes } from './epub.ts';
import type { FontTable } from './font.ts';
import { readHtml } from './html.ts';
import { makePdf } from './makePdf.ts';
import { type Picture, toPicture } from './pictures.ts';

export type OnProgress = (done: number, total: number) => void;

export async function getBook(
  book: FoundBook,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<Blob> {
  if (book.pdf) {
    const file = await download(book.pdf, { signal, onProgress });
    if ((await file.slice(0, 4).text()) !== '%PDF') throw new Error('This is not a PDF');
    return file;
  }
  const number = Number(book.id.split('/')[1]);
  const [text, fonts] = await Promise.all([
    getText(number, signal, onProgress),
    readJson<FontTable>('fonts/fonts.json', signal),
  ]);
  const { title, author } = book;
  const loadPicture = async (path: string) => {
    signal.throwIfAborted();
    return toPicture(await text.openPicture(path));
  };
  return makePdf(cleanBook({ ...text, title, author, language: book.language || 'en' }), {
    fonts,
    loadFont: async (name) => readBytes(await download(findFile(`fonts/${name}.z`), { signal })),
    cover: book.hasNamedCover ? null : await loadCover(text, loadPicture),
    loadPicture,
    id: number,
    credits: [
      `${title} is free in the USA, because its copyright has ended there. In other countries, please check the law.`,
      'Typeset for Book Club.',
    ],
  });
}

/** A cover stands upright, and is large enough for a page. Some files have only a dot, or a wide picture. */
async function loadCover(
  { cover }: TextWithPictures,
  loadPicture: (path: string) => Promise<Picture | null>,
): Promise<Picture | null> {
  const picture = cover ? await loadPicture(cover) : null;
  return picture && picture.width > 150 && picture.height > picture.width ? picture : null;
}

async function readJson<Content>(path: string, signal: AbortSignal): Promise<Content> {
  return JSON.parse(await (await download(findFile(path), { signal })).text());
}

/** The number of the ZIP, where the book begins in it, its size, and the name of the copy on GitHub. */
type FilePlace = [zip: number, start: number, size: number, copy: string];

type TextWithPictures = TextBook & Pick<Epub, 'cover' | 'openPicture'>;

async function getText(
  number: number,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<TextWithPictures> {
  const places = await readJson<Record<string, FilePlace>>(
    `places/${Math.floor(number / 1000)}.json`,
    signal,
  );
  const [zip, start, size, copy] = places[number];
  try {
    return await getEpub(zip, start, size, signal, onProgress);
  } catch (error) {
    if (signal.aborted || !copy) throw error;
    console.warn('The first place has no such book', error);
    const book = await getCopy(number, copy, signal);
    return { ...withoutPictures(book), cover: '', openPicture: async () => new Uint8Array() };
  }
}

/** Most books are inside 26 large ZIP files. */
export const zipAddress = (zip: number) =>
  `${zips}/Project_Gutenberg_EPUB_images_${String(zip).padStart(4, '0')}.zip`;

const zips =
  'https://huggingface.co/datasets/flymin/Project_Gutenberg_EPUB/resolve/edabc715a875d4a62eeeedd6a838a627fbde7dab/data';

/** From a larger book, only the text and the cover are downloaded. */
export const maxWholeSize = 50_000_000;

const withoutPictures = <Book extends TextBook>(book: Book): Book => ({
  ...book,
  blocks: book.blocks.filter((block) => block.kind !== 'picture'),
});

async function getEpub(
  zip: number,
  start: number,
  size: number,
  signal: AbortSignal,
  onProgress: OnProgress,
) {
  const url = zipAddress(zip);
  const isWhole = size <= maxWholeSize;
  let read: ReadBytes = async (from, to) =>
    readBytes(await download(url, { signal, range: [start + from, start + to] }));
  if (isWhole) {
    const whole = await download(url, { signal, onProgress, range: [start, start + size] });
    read = async (from, to) => readBytes(whole.slice(from, to));
  }
  const epub = await readEpub(size, read);
  if (!epub.rights.startsWith('Public domain')) throw new Error('This book is not free');
  return isWhole ? epub : withoutPictures(epub);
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
