// Reads the text of an EPUB. An EPUB is a ZIP of web pages, and the browser can unpack those without a library.
import type { Block, TextBook } from './bookText.ts';
import { attribute, plain, readHtml } from './html.ts';

/** Gives a part of the file, which may still be on a server. */
export type ReadBytes = (from: number, to: number) => Promise<Uint8Array<ArrayBuffer>>;

type Entry = {
  from: number;
  to: number;
  isPacked: boolean;
  checksum: number;
  packedSize: number;
  size: number;
};

const maxUnpackedSize = 150_000_000;
/** The list of the files is at the end of a ZIP, and it is nearly always smaller than this. */
const tailSize = 65_557;
/** Two parts of the file with less than this between them are downloaded together. */
const smallGap = 100_000;

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function readEntries(fileSize: number, readBytes: ReadBytes): Promise<Map<string, Entry>> {
  const tailStart = Math.max(0, fileSize - tailSize);
  const tail = await readBytes(tailStart, fileSize);
  const tailView = viewOf(tail);
  let end = tail.length - 22;
  while (end >= 0 && tailView.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('This is not a ZIP file');
  const listStart = tailView.getUint32(end + 16, true);
  const listEnd = listStart + tailView.getUint32(end + 12, true);
  const list =
    listStart >= tailStart
      ? tail.subarray(listStart - tailStart)
      : await readBytes(listStart, listEnd);

  const view = viewOf(list);
  const decoder = new TextDecoder();
  const entries = new Map<string, Entry>();
  let at = 0;
  for (let left = tailView.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('This ZIP file is damaged');
    const nameLength = view.getUint16(at + 28, true);
    entries.set(decoder.decode(list.subarray(at + 46, at + 46 + nameLength)), {
      from: view.getUint32(at + 42, true),
      to: listStart,
      isPacked: view.getUint16(at + 10, true) !== 0,
      checksum: view.getUint32(at + 16, true),
      packedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  // Every file ends where the next one begins.
  const inOrder = [...entries.values()].sort((a, b) => a.from - b.from);
  inOrder.forEach((entry, index) => {
    if (index > 0) inOrder[index - 1].to = entry.from;
  });
  return entries;
}

/**
 * The browser can only unpack gzip, which is the same packed bytes in a small frame. The ZIP already knows the checksum
 * and the size that the frame needs. ("deflate-raw" would need no frame, but Chrome has it only since version 103.)
 */
function unpack(entry: Entry, packed: Uint8Array<ArrayBuffer>): Response {
  const frameEnd = new DataView(new ArrayBuffer(8));
  frameEnd.setUint32(0, entry.checksum, true);
  frameEnd.setUint32(4, entry.size, true);
  const frameStart = new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 255]);
  const gzip = new Blob([frameStart, packed, frameEnd.buffer]);
  return new Response(gzip.stream().pipeThrough(new DecompressionStream('gzip')));
}

async function openZip(fileSize: number, readBytes: ReadBytes) {
  const entries = await readEntries(fileSize, readBytes);
  const pieces: { from: number; bytes: Uint8Array<ArrayBuffer> }[] = [];
  let unpackedSize = 0;

  /** Gets these files, in as few downloads as possible. */
  const load = async (names: string[]) => {
    const wanted = names
      .map((name) => entries.get(name))
      .filter((entry) => entry !== undefined)
      .sort((a, b) => a.from - b.from);
    const parts: { from: number; to: number }[] = [];
    for (const { from, to } of wanted) {
      const last = parts[parts.length - 1];
      if (last && from - last.to < smallGap) last.to = Math.max(last.to, to);
      else parts.push({ from, to });
    }
    for (const { from, to } of parts) pieces.push({ from, bytes: await readBytes(from, to) });
  };

  const open = async (name: string): Promise<Response> => {
    const entry = entries.get(name);
    if (!entry) return new Response('');
    const isInside = ({ from, bytes }: (typeof pieces)[number]) =>
      from <= entry.from && from + bytes.length >= entry.to;
    if (!pieces.some(isInside)) await load([name]);
    const { from, bytes } = pieces.find(isInside)!;
    unpackedSize += entry.size;
    if (unpackedSize > maxUnpackedSize) throw new Error('This book is too large');
    const file = bytes.subarray(entry.from - from, entry.to - from);
    const view = viewOf(file);
    const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
    const content = file.subarray(start, start + entry.packedSize);
    return entry.isPacked ? unpack(entry, content) : new Response(content);
  };

  return { load, open };
}

export type Epub = TextBook & {
  rights: string;
  /** Where the picture of the cover is, if the book has one of its own. */
  cover: string;
  openPicture: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
};

/** When a book has no cover, Project Gutenberg makes one with its own name on it. */
const madeCover = /\d+-cover\.png$/;
/** Such as "17_cover.jpg", and not "discovery.jpg". */
export const coverName = /(?:^|[^a-z])(?:book|front)?cover(?:[^a-z][^/]*)?$/i;
/** A page with nothing but the large version of a picture. */
const picturePage = /\.wrap-\d+\.html/;

export async function readEpub(fileSize: number, readBytes: ReadBytes): Promise<Epub> {
  const { load, open } = await openZip(fileSize, readBytes);
  const read = async (name: string) => (await open(name)).text();
  const container = await read('META-INF/container.xml');
  const packagePath = attribute(container.match(/<rootfile\s[^>]*>/)?.[0] ?? '', 'full-path');
  const info = await read(packagePath);
  const about = (name: string) =>
    plain(info.match(new RegExp(`<dc:${name}[^>]*>([\\s\\S]*?)</dc:${name}>`))?.[1] ?? '');

  const pathOf = (link: string, from: string) =>
    decodeURIComponent(new URL(link, `http://book/${from}`).pathname.slice(1));
  const files = new Map<string, string>();
  const coverTag = [...info.matchAll(/<meta\s[^>]*>/g)]
    .map(([tag]) => tag)
    .find((tag) => attribute(tag, 'name') === 'cover');
  const coverId = attribute(coverTag ?? '', 'content');
  let cover = '';
  for (const [tag] of info.matchAll(/<(?:\w+:)?item\s[^>]*>/g)) {
    const isPage = attribute(tag, 'media-type').includes('html');
    const isContents = /\bnav\b/.test(attribute(tag, 'properties'));
    const path = pathOf(attribute(tag, 'href'), packagePath);
    if (attribute(tag, 'id') === coverId) cover = path;
    if (isPage && !isContents && !picturePage.test(path)) files.set(attribute(tag, 'id'), path);
  }
  const pages = [...info.matchAll(/<(?:\w+:)?itemref\s[^>]*>/g)]
    .map(([tag]) => files.get(attribute(tag, 'idref')))
    .filter((path) => path !== undefined);

  await load(pages);
  const blocks: Block[] = [];
  for (const page of pages) {
    const start = blocks.length;
    readHtml(await read(page), blocks);
    for (const { picture } of blocks.slice(start)) {
      if (picture) picture.path = pathOf(picture.path, page);
    }
  }
  return {
    title: about('title'),
    author: about('creator'),
    language: about('language'),
    rights: about('rights'),
    // Some books have the cover again on their first page.
    blocks: blocks.filter((block) => !coverName.test(block.picture?.path ?? '')),
    cover: madeCover.test(cover) ? '' : cover,
    openPicture: async (path) => new Uint8Array(await (await open(path)).arrayBuffer()),
  };
}
