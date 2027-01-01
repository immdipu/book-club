// The font of the books that the app makes. Its files come ready from scripts/find/make-fonts.mjs, so nothing here has
// to read a font.
import { hex, type PdfFile } from './pdfFile.ts';

export const faces = ['text', 'italic', 'bold', 'title'] as const;
export type Face = (typeof faces)[number];

/** The font is cut into files by alphabet. */
type FontPart = {
  file: string;
  size: number;
  box: number[];
  ascent: number;
  descent: number;
  /** Letter, glyph and width, again and again. */
  letters: number[];
  /** For every first letter the second letters, each with the change of the distance: "A": "V-60 W-45". */
  kerning: Record<string, string>;
};
export type FontTable = Record<Face, FontPart[]>;

/** Gives a TrueType file, packed with zlib as a PDF wants it. */
export type LoadFont = (file: string) => Promise<Uint8Array>;

const letterCount = 65536;
const hyphen = 0x2d;
const hardHyphen = 0x2011;

/** Widths and glyphs of one face, over all its files. Widths are in 1/1000 of the letter size. */
export class Letters {
  private widths = new Uint16Array(letterCount);
  private glyphs = new Uint16Array(letterCount);
  /** Which file has the letter, counted from 1. */
  private partNumbers = new Uint8Array(letterCount);
  private kerning = new Map<number, number>();
  /** The letters that were drawn, for each file. */
  private used: Set<number>[];
  /** The names of the files inside the PDF. */
  private names: string[];
  private parts: FontPart[];
  readonly face: Face;

  constructor(face: Face, parts: FontPart[]) {
    this.face = face;
    this.parts = parts;
    this.used = parts.map(() => new Set());
    this.names = parts.map((_, index) => `/${face}${index}`);
    parts.forEach(({ letters, kerning }, index) => {
      for (let at = 0; at < letters.length; at += 3) {
        const letter = letters[at];
        if (this.partNumbers[letter]) continue;
        this.partNumbers[letter] = index + 1;
        this.glyphs[letter] = letters[at + 1];
        this.widths[letter] = letters[at + 2];
      }
      // A hyphen where the line may not end. The font has none, and it looks like any other.
      if (this.partNumbers[hyphen] && !this.partNumbers[hardHyphen]) {
        this.partNumbers[hardHyphen] = this.partNumbers[hyphen];
        this.glyphs[hardHyphen] = this.glyphs[hyphen];
        this.widths[hardHyphen] = this.widths[hyphen];
      }
      for (const [first, list] of Object.entries(kerning)) {
        for (const pair of list.trim().split(' ')) {
          const key = first.charCodeAt(0) * letterCount + pair.charCodeAt(0);
          this.kerning.set(key, Number(pair.slice(1)));
        }
      }
    });
  }

  has(letter: number): boolean {
    return this.partNumbers[letter] > 0;
  }

  /** A letter that no file has is drawn as an empty space, but it stays in the text. */
  widthOf(letter: number): number {
    return this.has(letter) ? this.widths[letter] : 600;
  }

  kernOf(first: number, second: number): number {
    return this.kerning.get(first * letterCount + second) ?? 0;
  }

  /** The name of the font in the PDF that has this letter. */
  use(letter: number): string {
    const part = Math.max(0, this.partNumbers[letter] - 1);
    this.used[part].add(letter);
    return this.names[part];
  }

  /** Adds the files that were used, and gives the entries for the list of fonts. */
  async addTo(pdf: PdfFile, loadFont: LoadFont): Promise<string> {
    let entries = '';
    for (const [index, letters] of this.used.entries()) {
      if (letters.size === 0) continue;
      const sorted = [...letters].sort((a, b) => a - b);
      const id = await this.addPart(pdf, this.parts[index], sorted, loadFont);
      entries += `${this.names[index]} ${id} 0 R`;
    }
    return entries;
  }

  /**
   * In this font the number of a letter is its Unicode number, and a small table leads from there to the glyph.
   * So the pages hold plain text, and the way back from the PDF to the text is simply the same number.
   */
  private async addPart(pdf: PdfFile, part: FontPart, letters: number[], loadFont: LoadFont) {
    const name = `/BOOKCL+${part.file}`;
    const isItalic = this.face === 'italic';
    const file = pdf.addPacked(
      new Uint8Array(await loadFont(part.file)),
      `/Length1 ${part.size}/Filter/FlateDecode`,
    );
    const descriptor = pdf.add(
      `<</Type/FontDescriptor/FontName${name}/Flags ${isItalic ? 70 : 6}/FontBBox[${part.box.join(' ')}]/ItalicAngle ${isItalic ? -9 : 0}/Ascent ${part.ascent}/Descent ${part.descent}/CapHeight 700/StemV 80/FontFile2 ${file} 0 R>>`,
    );
    const glyphTable = new DataView(new ArrayBuffer((letters[letters.length - 1] + 1) * 2));
    for (const letter of letters) glyphTable.setUint16(letter * 2, this.glyphs[letter]);
    const glyphTableId = await pdf.addStream(new Uint8Array(glyphTable.buffer));
    const widths = letters.map((letter) => `${letter}[${this.widthOf(letter)}]`).join('');
    const descendant = pdf.add(
      `<</Type/Font/Subtype/CIDFontType2/BaseFont${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${descriptor} 0 R/DW 600/W[${widths}]/CIDToGIDMap ${glyphTableId} 0 R>>`,
    );
    const toUnicode = await pdf.addStream(unicodeMap(letters));
    return pdf.add(
      `<</Type/Font/Subtype/Type0/BaseFont${name}/Encoding/Identity-H/DescendantFonts[${descendant} 0 R]/ToUnicode ${toUnicode} 0 R>>`,
    );
  }
}

function unicodeMap(letters: number[]): string {
  let groups = '';
  // A group may not have more than 100 letters.
  for (let start = 0; start < letters.length; start += 100) {
    const group = letters.slice(start, start + 100);
    const rows = group.map((letter) => `<${hex(letter)}><${hex(letter)}>`).join('\n');
    groups += `${group.length} beginbfchar\n${rows}\nendbfchar\n`;
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def
/CMapName/Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000><ffff>
endcodespacerange
${groups}endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}
