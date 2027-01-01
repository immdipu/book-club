// Gets the real covers of the popular books, and makes the small pictures for the search. Needs Google Chrome.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { coverName } from '../../src/find/epub.ts';

/**
 * Books with the name of Project Gutenberg on their cover. A changed book may not carry it, so they get a coloured one.
 * Found by reading the text on all the covers.
 */
export const namedCovers = new Set(
  (await readFile(join(import.meta.dirname, 'named-covers.txt'), 'utf8'))
    .trim()
    .split('\n')
    .map(Number),
);

/** Runs `work` for every item, a few at a time. */
async function forEach(items, work) {
  const left = [...items];
  const worker = async () => {
    while (left.length > 0) await work(left.shift());
  };
  await Promise.all(Array.from({ length: 12 }, worker));
}

/** Downloads the cover out of the EPUB file of a book, which is inside a large ZIP. */
async function downloadCover(url, start, size) {
  const read = async (from, to) => {
    const headers = { Range: `bytes=${start + from}-${start + Math.min(to, size) - 1}` };
    const response = await fetch(url, { headers });
    if (response.status !== 206) throw new Error(`${url} answered ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  };
  // The list of the files is at the end.
  const list = await read(Math.max(0, size - 65_557), size);
  const mark = Buffer.from('PK\x01\x02', 'latin1');
  for (let at = list.indexOf(mark); at >= 0; at = list.indexOf(mark, at + 4)) {
    const nameLength = list.readUInt16LE(at + 28);
    const name = list.toString('utf8', at + 46, at + 46 + nameLength);
    // A book without a cover of its own has a coloured one from Project Gutenberg, such as "29414-cover.png".
    if (!coverName.test(name) || !/\.jpe?g$/i.test(name)) continue;
    const packedSize = list.readUInt32LE(at + 20);
    const from = list.readUInt32LE(at + 42);
    const file = await read(from, from + 30 + nameLength + 100 + packedSize);
    const begin = 30 + file.readUInt16LE(26) + file.readUInt16LE(28);
    const content = file.subarray(begin, begin + packedSize);
    return list.readUInt16LE(at + 10) === 8 ? inflateRawSync(content) : content;
  }
  return Buffer.alloc(0);
}

/** `books` has the number, the address of the ZIP, the first byte and the size of each book. */
export async function downloadCovers(books, folder) {
  await mkdir(folder, { recursive: true });
  await forEach(books, async ([id, url, start, size]) => {
    const file = join(folder, `${id}.jpg`);
    if (existsSync(file)) return;
    try {
      await writeFile(file, await downloadCover(url, start, size));
    } catch (error) {
      console.warn('No cover for', id, String(error));
    }
  });
}

/** Makes the small pictures. Returns the numbers of the books that have one. */
export async function makeSmallCovers(ids, folder, output) {
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const done = new Set();
  await forEach(ids, async (id) => {
    const original = await readFile(join(folder, `${id}.jpg`)).catch(() => Buffer.alloc(0));
    if (original.length === 0) return;
    const small = await page.evaluate(async (data) => {
      const picture = new Image();
      picture.src = `data:image/jpeg;base64,${data}`;
      await picture.decode().catch(() => {});
      const { naturalWidth: width, naturalHeight: height } = picture;
      // Some are only an empty dot, or a wide picture.
      if (width < 100 || height < width) return '';
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = Math.min(320, Math.round((160 * height) / width));
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.6).split(',')[1];
    }, original.toString('base64'));
    if (!small) return;
    await writeFile(join(output, `${id}.webp`), Buffer.from(small, 'base64'));
    done.add(id);
  });
  await browser.close();
  return done;
}
