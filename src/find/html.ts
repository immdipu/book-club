// Reads the text of a web page. It uses no DOM, so it is fast on a long book, and it also runs in the tests.
import { type Block, type Span, textOf, tidy } from './bookText.ts';
import type { Face } from './font.ts';

const listOf = (names: string) => new Set(names.split(' '));

const blockTags = listOf(
  'address article aside blockquote body center dd div dl dt fieldset figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main ol p pre section table tbody tfoot thead tr ul',
);
const emptyTags = listOf('area base br col embed hr img input link meta source track wbr');
const skippedTags = listOf(
  'audio button canvas head iframe math nav noscript object rp rt script select style svg template textarea title video',
);
/** Page numbers of the paper book, and the pages that Project Gutenberg adds. */
const skippedNames = /\b(pg-boilerplate|pagenum|pageno|page-?break|x-ebookmaker-pageno)\b/;
/** A picture with its caption. */
const figureNames = /\b(capt\w*|fig\w*|illus\w*)\b/;
/** Lines below a picture that are not about what it shows. */
const uselessCaption =
  /^\W*(copyright|(view |click |see )?(larger|enlarge)|full size|to face|facing|page \d|p\. \d|frontispiece|back$)/i;
/** The first letter of a chapter as a picture. The letter itself is in the text too. */
const letterPicture = /drop[-_]|dropcap|initial/i;
/** A small picture that opens a large one. Both are in the EPUB. */
const largePicture = /([^/]+\.(?:jpe?g|png|gif))\.id-\d+\.wrap-/i;
/** Parts that are about the file and not of the book. */
const extraParts =
  /\b(titlepage|halftitlepage|imprint|colophon|copyright-page|cover|toc|landmarks|loi)\b/;
const verseNames = /\b(poem|poetry|verse|stanza|song|hymn)\b/;
const noteNames = /\b(noteref|fnanchor|footnote-?ref)\b/;

/** A tag that is open at the moment. */
type Open = {
  name: string;
  isSkipped: boolean;
  face: Face | null;
  kind: Block['kind'] | null;
  /** Everything in here is one block, and what would be a new block is only a new line. */
  isOneBlock: boolean;
  keepsSpaces: boolean;
  /** A link to another place in the book. */
  isLink: boolean;
  largePicture: string | null;
  /** The small number of a footnote. It gets brackets, or it would stick to the word before it. */
  isNote: boolean;
};

const tokens =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[!?][^>]*>|<(\/?[a-zA-Z][^\s/>]*)(?:"[^"]*"|'[^']*'|[^"'>])*>|[^<]+|</g;

/** Adds the text of the page to `blocks`. */
export function readHtml(html: string, blocks: Block[]) {
  const reader = new HtmlReader(blocks);
  for (const [token, tag] of html.matchAll(tokens)) {
    if (tag?.startsWith('/')) reader.closeTag(tag.slice(1).toLowerCase());
    else if (tag) reader.openTag(tag.toLowerCase(), token);
    else if (!token.startsWith('<')) reader.addText(decodeEntities(token));
  }
  reader.finish();
}

class HtmlReader {
  private blocks: Block[];
  private stack: Open[] = [];
  private spans: Span[] = [];
  /** The level of the heading that is being read. */
  private level = 0;
  private linkedLetters = 0;
  private wasContents = false;
  /** The pictures of this block, and their words for people who can't see them. */
  private pictures: string[] = [];
  private pictureWords = '';

  constructor(blocks: Block[]) {
    this.blocks = blocks;
  }

  /** The value of the innermost open tag that has one. */
  private around<Key extends keyof Open>(key: Key): Open[Key] | undefined {
    for (let index = this.stack.length - 1; index >= 0; index -= 1) {
      if (this.stack[index][key]) return this.stack[index][key];
    }
  }

  private lastLetters() {
    return this.spans[this.spans.length - 1]?.text ?? '';
  }

  private add(text: string) {
    if (!text) return;
    if (this.around('isLink')) this.linkedLetters += text.trim().length;
    const face = this.around('face') ?? 'text';
    const last = this.spans[this.spans.length - 1];
    if (last?.face === face) last.text += text;
    else this.spans.push({ text, face });
  }

  addText(text: string) {
    if (this.around('isSkipped')) return;
    if (this.around('keepsSpaces')) {
      this.add(text.replace(/\r\n?/g, '\n'));
      return;
    }
    const flat = text.replace(/[ \t\r\n\f]+/g, ' ');
    const isAfterSpace = /(^|[ \n])$/.test(this.lastLetters());
    this.add(isAfterSpace ? flat.replace(/^ /, '') : flat);
  }

  private endBlock() {
    if (this.around('isOneBlock')) {
      if (this.spans.length > 0 && !this.lastLetters().endsWith('\n')) this.add('\n');
      return;
    }
    const kind = this.around('kind') ?? 'text';
    const level = kind === 'heading' ? this.level || 2 : 0;
    let block = tidy({ kind, level, spans: this.spans });
    if (kind === 'heading' && block.spans.length === 0) {
      block = tidy({ kind, level, spans: [{ text: this.pictureWords, face: 'text' }] });
    }
    const isContents = kind !== 'heading' && this.isContents(textOf(block));
    const isInText = kind !== 'heading' && kind !== 'picture' && block.spans.length > 0;
    const pictures = this.pictures.map((path): Block => ({
      kind: 'picture',
      level: 0,
      spans: [],
      picture: { path, isInText },
    }));
    this.spans = [];
    this.level = 0;
    this.linkedLetters = 0;
    this.pictures = [];
    this.pictureWords = '';
    // The picture of a chapter comes below its heading, on the same page.
    if (kind === 'heading' && block.spans.length > 0) this.blocks.push(block);
    this.blocks.push(...pictures);
    if (kind === 'picture') this.addCaption(block);
    if (kind === 'heading') this.wasContents = false;
    if (kind === 'heading' || kind === 'picture' || block.spans.length === 0) return;

    if (textOf(block).includes('\n')) block.kind = 'verse';
    if (!isContents) this.blocks.push(block);
    else if (!this.wasContents && this.blocks[this.blocks.length - 1]?.kind === 'heading') {
      // The heading above the list of contents.
      this.blocks.pop();
    }
    this.wasContents = isContents;
  }

  /** A caption without its picture is dropped. */
  private addCaption({ spans }: Block) {
    const above = this.blocks[this.blocks.length - 1];
    if (above?.kind !== 'picture' || spans.length === 0) return;
    if (uselessCaption.test(textOf({ spans }))) return;
    if (above.spans.length > 0) above.spans.push({ text: '\n', face: 'text' });
    above.spans.push(...spans);
  }

  private addPicture(tag: string) {
    const words = attribute(tag, 'alt');
    // The first letter of a chapter can be a picture.
    if (/^\p{P}?\p{L}$/u.test(words)) {
      this.add(words);
      return;
    }
    const path = attribute(tag, 'src');
    if (!path || letterPicture.test(`${attribute(tag, 'class')} ${path}`)) return;
    this.pictures.push(this.around('largePicture') ?? path);
    this.pictureWords ||= words;
  }

  /** A line of the list of contents. It has the page numbers of the paper book, and the app has its own list. */
  private isContents(text: string): boolean {
    const isRow = this.stack.some((open) => open.name === 'tr');
    if (!isRow) return this.linkedLetters > text.length / 2;
    const isHead = /^[^\p{L}]*(chapter)?[^\p{L}]*pages?[^\p{L}]*$/iu.test(text);
    return this.linkedLetters > 0 || isHead;
  }

  closeTag(name: string) {
    const isSkipped = this.around('isSkipped');
    if (name === 'a' && !isSkipped && this.around('isNote')) this.add(']');
    const from = this.stack.map((open) => open.name).lastIndexOf(name);
    if (from < 0) return;
    this.stack[from].isOneBlock = false;
    if (blockTags.has(name) && !isSkipped) this.endBlock();
    this.stack.length = from;
  }

  openTag(name: string, tag: string) {
    const names = `${attribute(tag, 'class')} ${attribute(tag, 'epub:type')}`;
    const isNote =
      name === 'a' && (noteNames.test(names) || this.stack.some((open) => open.name === 'sup'));
    const isSkipped = this.around('isSkipped');
    if (blockTags.has(name)) {
      if (!isSkipped) this.endBlock();
      // A web page may leave out "</p>" and "</li>".
      const last = this.stack[this.stack.length - 1]?.name;
      const isNextRow = last === name && /^(li|tr|dt|dd)$/.test(name);
      if (last === 'p' || isNextRow) this.stack.pop();
    }
    if (!isSkipped) this.addSigns(name, tag, isNote);
    if (emptyTags.has(name) || tag.endsWith('/>')) return;

    const isHeading = /^h[1-6]$/.test(name);
    if (isHeading) this.level = Math.min(this.level || 9, Number(name[1]));
    const isExtraPart = /^(section|body|div)$/.test(name) && extraParts.test(names);
    this.stack.push({
      name,
      isSkipped: skippedTags.has(name) || skippedNames.test(names) || isExtraPart,
      face: isHeading ? null : faceOf(name, names, attribute(tag, 'style')),
      kind: kindOf(name, names),
      isOneBlock: name === 'hgroup' || /\bstanza\b/.test(names),
      keepsSpaces: name === 'pre',
      isLink: name === 'a' && attribute(tag, 'href').includes('#'),
      largePicture: attribute(tag, 'href').match(largePicture)?.[1] ?? null,
      isNote,
    });
  }

  /** Letters that stand for a tag. */
  private addSigns(name: string, tag: string, isNote: boolean) {
    if (name === 'br') this.add('\n');
    if (name === 'li') this.add('• ');
    if (isNote) this.add('[');
    if (name === 'img') this.addPicture(tag);
    const isCell = name === 'td' || name === 'th';
    if (isCell && this.spans.length > 0 && !/· ?$/.test(this.lastLetters())) this.add(' · ');
  }

  finish() {
    this.stack.length = 0;
    this.endBlock();
  }
}

function kindOf(name: string, names: string): Block['kind'] | null {
  if (/^h[1-6]$/.test(name) || name === 'hgroup') return 'heading';
  if (name === 'pre' || verseNames.test(names)) return 'verse';
  if (name === 'figure' || name === 'figcaption' || figureNames.test(names)) return 'picture';
  if (name === 'blockquote' || name === 'dd') return 'quote';
  return null;
}

function faceOf(name: string, names: string, style: string): Face | null {
  const isItalic =
    /^(i|em|cite|dfn|var)$/.test(name) ||
    /\bital\w*\b/.test(names) ||
    /font-style:\s*italic/.test(style);
  if (isItalic) return 'italic';
  const isBold =
    /^(b|strong|th)$/.test(name) ||
    /\bbold\b/.test(names) ||
    /font-weight:\s*(bold|[6-9]00)/.test(style);
  return isBold ? 'bold' : null;
}

export function attribute(tag: string, name: string): string {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s"'>]+)`, 'i');
  const value = tag.match(pattern)?.[1] ?? '';
  return decodeEntities(value.replace(/^["']|["']$/g, ''));
}

/** The text without its tags. */
export const plain = (html: string) =>
  decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

// The names of the letters from 160 to 255, which older books use.
const latinNames =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(
    ' ',
  );
const otherNames: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  hellip: '…',
  dagger: '†',
  Dagger: '‡',
  bull: '•',
  prime: '′',
  Prime: '″',
  lsaquo: '‹',
  rsaquo: '›',
  oelig: 'œ',
  OElig: 'Œ',
  scaron: 'š',
  Scaron: 'Š',
  Yuml: 'Ÿ',
  euro: '€',
  trade: '™',
  minus: '−',
  ensp: ' ',
  emsp: ' ',
  thinsp: '\u2009',
  zwj: '',
  zwnj: '',
};

function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const isHex = /^#x/i.test(name);
      const code = isHex ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    const latin = latinNames.indexOf(name);
    return latin >= 0 ? String.fromCharCode(160 + latin) : (otherNames[name] ?? whole);
  });
}
