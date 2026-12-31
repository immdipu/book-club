// Makes the PDFs that Chrome prints several times smaller, so a book opens quickly on a slow line.
import * as mupdf from 'mupdf';

/** The width of every glyph, in thousandths of the letter size. */
function readWidths(font) {
  const descendant = font.get('DescendantFonts').get(0);
  const list = descendant.get('W');
  const defaultWidth = descendant.get('DW');
  const widths = new Map();
  // The list has two forms: "first [width width ...]" and "first last width".
  for (let i = 0; i < list.length;) {
    const first = list.get(i).asNumber();
    const next = list.get(i + 1);
    if (next.isArray()) {
      next.forEach((width, index) => widths.set(first + index, width.asNumber()));
      i += 2;
    } else {
      for (let glyph = first; glyph <= next.asNumber(); glyph += 1) {
        widths.set(glyph, list.get(i + 2).asNumber());
      }
      i += 3;
    }
  }
  return (glyph) => widths.get(glyph) ?? (defaultWidth.isNull() ? 1000 : defaultWidth.asNumber());
}

/**
 * Chrome gives every letter its own position: "<0088> Tj 4.91 0 Td <0059> Tj 7.75 0 Td …". This joins them into one
 * string, with a number wherever two letters are closer or further apart than the font says.
 */
function joinLetters(content, widthsOf) {
  return content.replace(/BT\n([\s\S]*?)ET\n/g, (_, block) => {
    let font = null;
    let size = 0;
    let run = '';
    let start = 0; // where the last Td or Tm put the pen
    let pen = 0; // where the pen is after the run so far
    let next = 0; // where the next letter belongs
    let out = '';
    const finishRun = () => {
      if (run) out += `[<${run}>]TJ\n`;
      run = '';
    };
    for (const part of block.matchAll(
      /(\/Span<<.*>> BDC|EMC)|\/(\w+) ([\d.]+) Tf|(.+) Tm|(-?[\d.]+) (-?[\d.]+) Td|<([0-9A-F]+)> Tj|(\S+)/g,
    )) {
      const [whole, note, fontName, fontSize, matrix, right, up, letters, unknown] = part;
      if (unknown) throw new Error(`Did not expect "${unknown}" in a page's text`);
      if (note) {
        finishRun();
        out += `${whole}\n`;
      } else if (fontName) {
        finishRun();
        font = widthsOf(fontName);
        size = Number(fontSize);
        out += `${whole}\n`;
      } else if (matrix) {
        finishRun();
        start = pen = next = 0;
        out += `${whole}\n`;
      } else if (right) {
        if (Number(up) !== 0) throw new Error('Did not expect a letter above the line');
        next += Number(right);
      } else {
        const gap = run ? Math.round(((pen - next) / size) * 1000) : 0;
        if (run && gap !== 0) run += `>${gap}<`;
        if (!run && next !== start) out += `${Number((next - start).toFixed(4))} 0 Td\n`;
        if (!run) start = pen = next;
        pen -= (gap / 1000) * size;
        for (const letter of letters.match(/.{4}/g)) {
          run += letter;
          pen += (font(parseInt(letter, 16)) / 1000) * size;
        }
      }
    }
    finishRun();
    return `BT\n${out}ET\n`;
  });
}

export function packBook(bytes) {
  const book = mupdf.Document.openDocument(bytes, 'application/pdf');
  const known = new Map();
  for (let index = 0; index < book.countPages(); index += 1) {
    const page = book.findPage(index);
    const fonts = page.get('Resources').get('Font');
    const widthsOf = (name) => {
      const font = fonts.get(name);
      const id = font.asIndirect();
      if (!known.has(id)) known.set(id, readWidths(font));
      return known.get(id);
    };
    const contents = page.get('Contents');
    contents.writeStream(joinLetters(contents.readStream().asString(), widthsOf));
  }
  // The tags are for screen readers in other PDF apps. Book Club reads the words themselves.
  const root = book.getTrailer().get('Root');
  root.delete('StructTreeRoot');
  root.delete('MarkInfo');
  return book
    .saveToBuffer('garbage=compact,compress,objstms,compression-effort=100')
    .asUint8Array();
}
