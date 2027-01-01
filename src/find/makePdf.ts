// Sets a book on pages the size of a phone, like the six books that come with the app, and writes them as a PDF.
import { type Block, type TextBook, textOf } from './bookText.ts';
import { coverOf, openBookDrawing } from './covers.ts';
import { type Face, faces, type FontTable, Letters, type LoadFont } from './font.ts';
import { hex, hexText, pdfCreator, PdfFile } from './pdfFile.ts';
import type { Picture } from './pictures.ts';

type Options = {
  fonts: FontTable;
  loadFont: LoadFont;
  /** The cover of the old book. Without it the book gets a coloured one. */
  cover: Picture | null;
  /** Gives null for a picture that is missing or damaged. */
  loadPicture: (path: string) => Promise<Picture | null>;
  /** Chooses the colour of the cover, and becomes the fingerprint of the PDF. */
  id: number;
  /** The lines of the last page. */
  credits: string[];
};

// In points, 1/72 inch. The same numbers as in scripts/free-books/make.mjs.
const page = { width: 288, height: 453.6, top: 30.24, side: 28.8, bottom: 39.6 };
const columnWidth = page.width - 2 * page.side;
const columnHeight = page.height - page.top - page.bottom;
const textLine = 16.5;
const textInk = '.149 .169 .184 rg';
const quietInk = '.4 .4 .467 rg';

type Style = {
  /** Without it, every letter keeps the face it has in the book. */
  face?: Face;
  size: number;
  line: number;
  left: number;
  before: number;
  after: number;
  /** The first line of a paragraph that comes after another one. */
  indent: number;
  /** The rest of a line of verse that is too long. */
  hanging: number;
};

const plainStyle = {
  size: 11,
  line: textLine,
  left: 0,
  before: 0,
  after: 0,
  indent: 0,
  hanging: 0,
};
const setApart = { ...plainStyle, left: 13.2, before: 9.9, after: 9.9 };
const styles = {
  chapter: { ...plainStyle, face: 'title', size: 16, line: 20, before: 36, after: 21.6 },
  heading: { ...plainStyle, face: 'bold', line: 15.4, before: 15.4, after: 7.7 },
  text: { ...plainStyle, indent: 14.3 },
  verse: { ...setApart, hanging: 13.2 },
  quote: setApart,
  caption: { ...plainStyle, size: 9, line: 12 },
  credits: { ...plainStyle, size: 9.5, line: 14.25, after: 7.6 },
} satisfies Record<string, Style>;

/** The old pictures are made for a screen where a page is about 600 pixels wide. */
const pointsPerPixel = 0.45;
const pictureGap = 9;

// ---- Lines

const space = 32;
const newLine = 10;

/** The letters of a block, and for each one its face. */
type Text = { codes: Uint16Array; fonts: Letters[] };
type Line = { from: number; to: number; indent: number };

const isLetter = (code: number) => code > 64 && !(code >= 0x2010 && code <= 0x2027);

/** A line may end after a dash, but not after the hyphen of "well-known": that would look like a cut word. */
const isDash = (code: number) => code === 0x2014 || code === 0x2013 || code === 0x2f;

function breakLines(
  { codes, fonts }: Text,
  { size, indent, hanging }: Pick<Style, 'size' | 'indent' | 'hanging'>,
  width: number,
): Line[] {
  const lines: Line[] = [];
  const toUnits = (points: number) => (points / size) * 1000;
  const limit = toUnits(width);
  let from = 0;
  let lineIndent = indent;
  let used = toUnits(indent);
  /** The last place where this line may end, and where the next one begins then. */
  let end = -1;
  let next = -1;
  const endLine = (to: number, nextFrom: number, nextIndent: number) => {
    lines.push({ from, to, indent: lineIndent });
    from = nextFrom;
    lineIndent = nextIndent;
    used = toUnits(nextIndent);
    end = -1;
  };
  for (let at = 0; at < codes.length; at += 1) {
    const code = codes[at];
    if (code === newLine) {
      endLine(at, at + 1, indent);
      continue;
    }
    const font = fonts[at];
    if (at > from && font === fonts[at - 1]) used += font.kernOf(codes[at - 1], code);
    used += font.widthOf(code);
    if (code === space) {
      end = at;
      next = at + 1;
      continue;
    }
    if (used > limit && at > from) {
      if (end > from) endLine(end, next, hanging);
      else endLine(at, at, hanging);
      // Measures the beginning of the new line again.
      at = from - 1;
      continue;
    }
    if (isDash(code) && at + 1 < codes.length && isLetter(codes[at + 1])) {
      end = at + 1;
      next = at + 1;
    }
  }
  if (from < codes.length) endLine(codes.length, codes.length, 0);
  return lines;
}

/** Makes the lines of a heading about equally long. */
function balanceLines(text: Text, size: number, width: number): Line[] {
  const style = { size, indent: 0, hanging: 0 };
  const lineCount = breakLines(text, style, width).length;
  let tooNarrow = width / 2;
  let enough = width;
  while (enough - tooNarrow > 2) {
    const middle = (tooNarrow + enough) / 2;
    if (breakLines(text, style, middle).length > lineCount) tooNarrow = middle;
    else enough = middle;
  }
  return breakLines(text, style, enough);
}

// ---- Pages

const round = (value: number) => String(Math.round(value * 100) / 100);
const listOf = (ids: number[]) => ids.map((id) => `${id} 0 R`).join(' ');

/** "#ff8a5c" becomes "1 .54 .36", the way a PDF writes a colour. */
const colour = (value: string) =>
  [1, 3, 5].map((at) => round(parseInt(value.slice(at, at + 2), 16) / 255)).join(' ');

/** Turns an SVG path into the commands of a PDF, which counts from the foot of the page and not from its top. */
const pdfPath = (path: string) =>
  path
    .replace(/([\d.]+) ([\d.]+)/g, (_, x, y) => `${x} ${round(page.height - Number(y))}`)
    .replace(/([MLC])([^MLCZ]+)/g, (_, command, points) => `${points} ${command.toLowerCase()} `)
    .replace('Z', '');

/** Collects the pages. pdf.js walks along the list of pages, so a long list is cut into groups. */
class Pages {
  private static groupSize = 32;
  private pdf: PdfFile;
  private groups: number[] = [];
  private pictures: number[] = [];
  readonly rootId: number;
  readonly ids: number[] = [];

  constructor(pdf: PdfFile) {
    this.pdf = pdf;
    this.rootId = pdf.reserve();
  }

  /** Returns the name with which a page can draw the picture. */
  addPicture({ jpeg, width, height, isGrey }: Picture): string {
    const colours = isGrey ? 'DeviceGray' : 'DeviceRGB';
    const details = `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/${colours}`;
    this.pictures.push(this.pdf.addPacked(jpeg, `${details}/BitsPerComponent 8/Filter/DCTDecode`));
    return `/Picture${this.pictures.length - 1}`;
  }

  async add(content: string, height = page.height) {
    // Packing waits a moment on every page, and that keeps the app alive during a long book.
    const contentId = await this.pdf.addStream(content);
    if (this.ids.length % Pages.groupSize === 0) this.groups.push(this.pdf.reserve());
    const group = this.groups[this.groups.length - 1];
    const size = height === page.height ? '' : `/MediaBox[0 0 ${page.width} ${round(height)}]`;
    this.ids.push(
      this.pdf.add(`<</Type/Page/Parent ${group} 0 R/Contents ${contentId} 0 R${size}>>`),
    );
  }

  finish(fonts: string) {
    for (const [index, id] of this.groups.entries()) {
      const start = index * Pages.groupSize;
      const pages = this.ids.slice(start, start + Pages.groupSize);
      this.pdf.add(
        `<</Type/Pages/Parent ${this.rootId} 0 R/Count ${pages.length}/Kids[${listOf(pages)}]>>`,
        id,
      );
    }
    const pictures = this.pictures.map((id, index) => `/Picture${index} ${id} 0 R`).join('');
    this.pdf.add(
      `<</Type/Pages/Count ${this.ids.length}/Kids[${listOf(this.groups)}]/MediaBox[0 0 ${page.width} ${page.height}]/Resources<</Font<<${fonts}>>/XObject<<${pictures}>>/ExtGState<</Soft<</ca .75>>/Solid<</ca 1>>>>>>>>`,
      this.rootId,
    );
  }
}

// ---- Chapters

type ChapterMark = { title: string; page: number; top: number; depth: number };

/**
 * Every book uses the six kinds of headings in its own way. The first kind that comes more than once stands for
 * the chapters, or for the parts of a long book when there are many more headings right below it.
 */
function findLevels(blocks: Block[]): { part: number; chapter: number } {
  const counts = [1, 2, 3, 4, 5, 6].map(
    (level) => blocks.filter((block) => block.level === level).length,
  );
  const length = blocks.reduce((sum, block) => sum + textOf(block).length, 0);
  let part = counts.findIndex((count) => count > 1) + 1;
  if (part === 0) part = counts.findIndex((count) => count > 0) + 1;
  const above = counts.slice(0, part).reduce((sum, count) => sum + count, 0);
  const below = counts[part] ?? 0;
  const hasChaptersBelow = below >= above * 3 && length / below > 4000;
  return { part, chapter: hasChaptersBelow ? part + 1 : part };
}

/** The list of chapters. Smaller headings hang below the chapter before them. */
function addContents(pdf: PdfFile, marks: ChapterMark[], pageIds: number[]): number | null {
  if (marks.length === 0) return null;
  type Node = { id: number; mark: ChapterMark; children: Node[] };
  const top: Node[] = [];
  for (const mark of marks) {
    const node = { id: pdf.reserve(), mark, children: [] };
    const parent = mark.depth > 0 ? top[top.length - 1] : undefined;
    (parent?.children ?? top).push(node);
  }
  const root = pdf.reserve();
  const ends = (nodes: Node[]) =>
    `/First ${nodes[0].id} 0 R/Last ${nodes[nodes.length - 1].id} 0 R`;
  const write = (nodes: Node[], parent: number) => {
    nodes.forEach(({ id, mark, children }, index) => {
      let links = '';
      if (index > 0) links += `/Prev ${nodes[index - 1].id} 0 R`;
      if (index < nodes.length - 1) links += `/Next ${nodes[index + 1].id} 0 R`;
      if (children.length > 0) links += `${ends(children)}/Count -${children.length}`;
      pdf.add(
        `<</Title${hexText(mark.title)}/Parent ${parent} 0 R/Dest[${pageIds[mark.page]} 0 R/XYZ 0 ${round(mark.top)} null]${links}>>`,
        id,
      );
      write(children, id);
    });
  };
  write(top, root);
  pdf.add(`<</Type/Outlines${ends(top)}/Count ${top.length}>>`, root);
  return root;
}

// ---- The book

/** Arabic, Hindi or Chinese letters are not in this font, and a book full of gaps helps nobody. */
function isReadable(blocks: Block[], font: Letters): boolean {
  let known = 0;
  let unknown = 0;
  for (const block of blocks) {
    const text = textOf(block);
    for (let at = 0; at < text.length; at += 1) {
      const code = text.charCodeAt(at);
      if (code <= space) continue;
      if (font.has(code)) known += 1;
      else unknown += 1;
    }
  }
  return known > 0 && unknown <= known * 0.02;
}

export async function makePdf(book: TextBook, options: Options): Promise<Blob> {
  const fonts = Object.fromEntries(
    faces.map((face) => [face, new Letters(face, options.fonts[face])]),
  ) as Record<Face, Letters>;
  if (!isReadable(book.blocks, fonts.text)) throw new Error('The font does not have these letters');

  const pdf = new PdfFile();
  const pages = new Pages(pdf);
  const marks: ChapterMark[] = [];
  let content = '';
  /** How far down the page is filled, without the margin. */
  let y = 0;

  const toText = (spans: Block['spans'], face?: Face): Text => {
    const text = spans.map((span) => span.text).join('');
    const codes = new Uint16Array(text.length);
    const letterFonts: Letters[] = [];
    for (let at = 0; at < text.length; at += 1) codes[at] = text.charCodeAt(at);
    for (const span of spans) {
      const font = fonts[face ?? span.face];
      for (let count = span.text.length; count > 0; count -= 1) letterFonts.push(font);
    }
    return { codes, fonts: letterFonts };
  };

  const drawLine = (text: Text, line: Line, size: number, x: number, baseline: number) => {
    content += `BT 1 0 0 1 ${round(x + line.indent)} ${round(baseline)} Tm\n`;
    let name = '';
    let run = '';
    for (let at = line.from; at < line.to; at += 1) {
      const code = text.codes[at];
      const font = text.fonts[at];
      const newName = font.use(code);
      if (newName !== name) {
        if (run) content += `[<${run}>]TJ\n`;
        content += `${newName} ${size} Tf\n`;
        run = '';
        name = newName;
      } else {
        const kern = font.kernOf(text.codes[at - 1], code);
        if (kern) run += `>${-kern}<`;
      }
      run += hex(code);
    }
    content += `${run ? `[<${run}>]TJ\n` : ''}ET\n`;
  };

  const drawInMiddle = (text: Text, line: Line, size: number, baseline: number) => {
    let width = 0;
    for (let at = line.from; at < line.to; at += 1) {
      width += (text.fonts[at].widthOf(text.codes[at]) / 1000) * size;
    }
    drawLine(text, line, size, (page.width - width) / 2, baseline);
  };

  const endPage = async () => {
    const number = toText([{ text: String(pages.ids.length + 1), face: 'text' }]);
    content += `${quietInk}\n`;
    drawInMiddle(number, { from: 0, to: number.codes.length, indent: 0 }, 8, 17);
    await pages.add(content);
    content = '';
    y = 0;
  };

  const drawBlock = async (spans: Block['spans'], style: Style) => {
    const text = toText(spans, style.face);
    const width = columnWidth - style.left;
    const lines = style.face
      ? balanceLines(text, style.size, width)
      : breakLines(text, style, width);
    content += `${textInk}\n`;
    for (const [index, line] of lines.entries()) {
      const linesLeft = lines.length - index;
      const room = Math.floor((columnHeight - y) / style.line + 0.01);
      // Never the first line alone at the foot of a page, nor the last one alone at the top of the next.
      const needsTwo = (index === 0 && linesLeft > 1) || linesLeft === 2;
      if (room < (needsTwo ? 2 : 1)) {
        await endPage();
        content += `${textInk}\n`;
      }
      y += style.line;
      const baseline = page.height - page.top - y + style.line / 2 - style.size * 0.34;
      drawLine(text, line, style.size, page.side + style.left, baseline);
    }
  };

  type Placed = { name: string; width: number; height: number; caption: Text; lines: Line[] };
  /** Pictures that did not fit on the page where they belong. */
  const waiting: Placed[] = [];
  let pageOfWaiting = 0;
  const loaded = new Map<string, { name: string; picture: Picture } | null>();

  const loadPicture = async (path: string) => {
    if (!loaded.has(path)) {
      const picture = await options.loadPicture(path);
      loaded.set(path, picture && { name: pages.addPicture(picture), picture });
    }
    return loaded.get(path);
  };

  const addPicture = async ({ picture: place, spans }: Block) => {
    const found = place && (await loadPicture(place.path));
    if (!found || found.picture.width < (place.isInText ? 200 : 30)) return;
    const { size, line } = styles.caption;
    const caption = toText(spans);
    const lines = balanceLines(caption, size, columnWidth).slice(0, 12);
    const { width, height } = found.picture;
    const maxHeight = columnHeight - lines.length * line;
    const scale = Math.min(pointsPerPixel, columnWidth / width, maxHeight / height);
    if (waiting.length === 0) pageOfWaiting = pages.ids.length;
    waiting.push({
      name: found.name,
      width: width * scale,
      height: height * scale,
      caption,
      lines,
    });
  };

  /** Draws the pictures. One that doesn't fit waits until text has filled the page, if that is possible. */
  const placePictures = async (canWait: boolean) => {
    while (waiting.length > 0) {
      const { name, width, height, caption, lines } = waiting[0];
      const { size, line: lineHeight } = styles.caption;
      const gap = y > 0 ? pictureGap : 0;
      const space = columnHeight - y - gap - lines.length * lineHeight;
      // A little smaller is better than a page with an empty half.
      const scale = Math.min(1, space / height);
      if (scale < 0.7 && y > 0) {
        if (canWait && waiting.length === 1 && pageOfWaiting === pages.ids.length) return;
        await endPage();
        continue;
      }
      waiting.shift();
      y += gap + height * scale;
      const left = (page.width - width * scale) / 2;
      const foot = page.height - page.top - y;
      content += `q ${round(width * scale)} 0 0 ${round(height * scale)} ${round(left)} ${round(foot)} cm ${name} Do Q\n${quietInk}\n`;
      for (const line of lines) {
        y += lineHeight;
        drawInMiddle(caption, line, size, page.height - page.top - y + 1);
      }
      y += pictureGap;
    }
  };

  const addRealCover = async (cover: Picture) => {
    const height = (page.width * cover.height) / cover.width;
    const name = pages.addPicture(cover);
    await pages.add(`q ${page.width} 0 0 ${round(height)} 0 0 cm ${name} Do Q`, height);
  };

  const addColouredCover = async () => {
    const { cloth, drawing } = coverOf(options.id);
    content += `${colour(cloth)} rg 0 0 ${page.width} ${page.height} re f\n${colour(drawing)} rg\n`;
    content += `${pdfPath(openBookDrawing.left)} f\n/Soft gs ${pdfPath(openBookDrawing.right)} f /Solid gs\n1 1 1 rg\n`;
    const side = 25.5;
    const width = page.width - 2 * side;
    let titleSize = 25.5;
    if (book.title.length > 40) titleSize = 20;
    if (book.title.length > 70) titleSize = 16;
    let baseline = page.height - 28.5 - titleSize;
    const title = toText([{ text: book.title, face: 'bold' }]);
    for (const line of balanceLines(title, titleSize, width).slice(0, 8)) {
      drawLine(title, line, titleSize, side, baseline);
      baseline -= titleSize * 1.1;
    }
    baseline += titleSize * 0.1 - 6;
    const authorSize = 12.75;
    const author = toText([{ text: book.author, face: 'title' }]);
    for (const line of balanceLines(author, authorSize, width).slice(0, 3)) {
      drawLine(author, line, authorSize, side, baseline);
      baseline -= 16;
    }
    await pages.add(content);
    content = '';
  };

  if (options.cover) await addRealCover(options.cover);
  else await addColouredCover();

  const levels = findLevels(book.blocks);
  let previous: Block['kind'] | null = null;
  for (const [index, block] of book.blocks.entries()) {
    if (block.kind === 'picture') {
      await addPicture(block);
      await placePictures(true);
      continue;
    }
    const isHeading = block.kind === 'heading';
    await placePictures(!isHeading);
    const isChapter = isHeading && block.level <= levels.chapter;
    if (isChapter && previous !== 'heading' && y > 0) await endPage();
    const style: Style = isChapter ? styles.chapter : styles[block.kind];

    // The space above, but not at the top of a page. Only a chapter always has it.
    const isNewKind = previous !== block.kind || isHeading || block.kind === 'verse';
    const isRightBelowHeading = previous === 'heading' && !isHeading;
    if (isNewKind && !isRightBelowHeading && (y > 0 || isChapter)) y += style.before;

    if (isHeading) {
      // A heading needs two lines of text below it on the same page.
      const needed = style.line + style.after + 2 * textLine;
      if (!isChapter && y + needed > columnHeight) await endPage();
      if (block.level <= Math.max(levels.chapter, levels.part + 1)) {
        marks.push({
          title: textOf(block).replace(/\s+/g, ' '),
          page: pages.ids.length,
          top: page.height - page.top - y,
          depth: block.level > levels.part ? 1 : 0,
        });
      }
    }
    if (block.kind === 'verse') {
      // A short verse stays on one page.
      const lineCount = textOf(block).split('\n').length;
      if (lineCount <= 12 && y + lineCount * style.line > columnHeight) await endPage();
    }

    const indent = block.kind === previous ? style.indent : 0;
    await drawBlock(block.spans, { ...style, indent });
    const next = book.blocks[index + 1];
    if (next && (next.kind !== block.kind || isHeading) && y > 0) y += style.after;
    previous = block.kind;
  }

  await placePictures(false);
  if (y > 0) await endPage();
  y = styles.chapter.before;
  for (const line of options.credits) {
    await drawBlock([{ text: line, face: 'text' }], styles.credits);
    y += styles.credits.after;
  }
  await endPage();

  let fontList = '';
  for (const face of faces) fontList += await fonts[face].addTo(pdf, options.loadFont);
  pages.finish(fontList);

  const contents = addContents(pdf, marks, pages.ids);
  const outlines = contents === null ? '' : `/Outlines ${contents} 0 R`;
  const language = /^[a-z]{2,3}$/.test(book.language) ? book.language : 'en';
  const root = pdf.add(`<</Type/Catalog/Pages ${pages.rootId} 0 R${outlines}/Lang(${language})>>`);
  const info = pdf.add(
    `<</Title${hexText(book.title)}/Author${hexText(book.author)}/Creator(${pdfCreator})>>`,
  );
  return pdf.finish(root, info, options.id.toString(16).padStart(32, '0'));
}
