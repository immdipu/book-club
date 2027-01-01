// The text of a book, before it is set on pages: headings, paragraphs and verses, with italics, and pictures.
import type { Face } from './font.ts';

export type Span = { text: string; face: Face };
export type Block = {
  kind: 'heading' | 'text' | 'verse' | 'quote' | 'picture';
  /** 1 to 6 for a heading, 0 for the rest. */
  level: number;
  /** A line break inside a block is "\n". Below a picture this is the caption. */
  spans: Span[];
  picture?: {
    /** Where its file is. */
    path: string;
    /** It is in a paragraph with text. A small one is only a sign there, and not worth a place of its own. */
    isInText: boolean;
  };
};
export type TextBook = { title: string; author: string; language: string; blocks: Block[] };

export const textOf = (block: Pick<Block, 'spans'>) =>
  block.spans.map((span) => span.text).join('');

/** Marks for the typesetter that nobody sees: soft hyphens, joiners, and very thin spaces. */
const hiddenLetters = /[\u00ad\u200a-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const otherSpaces = /[\u2000-\u2009\u202f\u205f\u3000\t]/g;

/** Cleans the letters, and drops the spaces around line breaks and at both ends. */
export function tidy(block: Block): Block {
  const spans = block.spans
    .map(({ text, face }) => {
      const clean = text
        .normalize('NFC')
        .replace(hiddenLetters, '')
        .replace(otherSpaces, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/[ \u00a0]{2,}/g, ' ')
        .replace(/\[\[/g, '[')
        .replace(/\]\]/g, ']');
      return { face, text: block.kind === 'heading' ? clean.replace(/\n+/g, '\n') : clean };
    })
    .filter((span) => span.text);
  while (spans.length > 0) {
    spans[0].text = spans[0].text.replace(/^[ \n]+/, '');
    if (spans[0].text) break;
    spans.shift();
  }
  while (spans.length > 0) {
    const last = spans[spans.length - 1];
    last.text = last.text.replace(/[ \n]+$/, '');
    if (last.text) break;
    spans.pop();
  }
  return { ...block, spans };
}

const startMark = /^\W*start of (the |this )?project gutenberg/im;
const endMark = /^\W*end of (the |this )?project gutenberg/im;
const libraryName = /project gutenberg|gutenberg\.(org|net)|pglaf/i;

/**
 * Keeps only the book itself. Project Gutenberg asks that a changed copy doesn't carry its name, so its pages and every
 * line about it go. The title page of the paper book goes too, because the app makes its own.
 */
export function cleanBook(book: TextBook): TextBook {
  let blocks = book.blocks;
  const start = blocks.findIndex((block) => startMark.test(textOf(block)));
  blocks = blocks.slice(start + 1);
  const end = blocks.findIndex((block) => endMark.test(textOf(block)));
  if (end >= 0) blocks = blocks.slice(0, end);
  blocks = blocks.filter((block) => !libraryName.test(textOf(block)));

  const firstHeading = blocks.findIndex((block) => block.kind === 'heading');
  const titlePage = blocks.slice(0, Math.max(0, firstHeading));
  if (titlePage.map(textOf).join('').length < 1000) blocks = blocks.slice(titlePage.length);
  // The picture that faces the title page opens the book.
  const firstPicture = titlePage.find((block) => block.kind === 'picture');

  const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const title = letters(book.title);
  while (blocks.length > 0) {
    const first = textOf(blocks[0]);
    const heading = blocks[0].kind === 'heading' ? letters(first) : '';
    const isTitle = heading !== '' && (title.includes(heading) || heading.startsWith(title));
    const isWriter = first.length < 80 && /^by\s/i.test(first);
    if (!isTitle && !isWriter) break;
    blocks = blocks.slice(1);
  }
  blocks = blocks.filter((block, index) => {
    const next = blocks[index + 1];
    const isTwice = block.kind === 'heading' && next?.kind === 'heading';
    return !isTwice || textOf(block) !== textOf(next);
  });
  if (firstPicture && !blocks.includes(firstPicture)) blocks = [firstPicture, ...blocks];
  return { ...book, blocks };
}

const chapterLine =
  /^(chapter|book|part|volume|act|scene|canto|letter|stave|prologue|epilogue|preface|introduction|cap[ií]tulo|chapitre|kapitel|глава|κεφ)\b/i;

/** Reads plain text with an empty line between paragraphs, _italics_, and headings on their own. */
export function readPlainText(text: string): Block[] {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .replace(/\[Illustration[^\]]*\]/g, '')
    .split(/\n\s*\n/);
  const blocks: Block[] = [];
  for (const paragraph of paragraphs) {
    const lines = paragraph.replace(/^\n+|\s+$/g, '').split('\n');
    const joined = lines.map((line) => line.trim()).join(' ');
    const isShort = lines.length < 3 && joined.length < 70;
    const isCapitals = /\p{Lu}{2}/u.test(joined) && !/\p{Ll}/u.test(joined);
    const isHeading = isShort && (chapterLine.test(joined) || isCapitals);
    const isIndented = lines.every((line) => /^\s{2,}\S/.test(line));
    let kind: Block['kind'] = 'text';
    if (isIndented) kind = 'verse';
    if (isHeading) kind = 'heading';
    const content = kind === 'verse' ? lines.map((line) => line.trim()).join('\n') : joined;
    // Every second piece was between two underscores.
    const spans = content
      .split(/(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/u)
      .map((piece, index): Span => ({ text: piece, face: index % 2 === 1 ? 'italic' : 'text' }));
    const block = tidy({ kind, level: isHeading ? 2 : 0, spans });
    if (block.spans.length > 0) blocks.push(block);
  }
  return blocks;
}
