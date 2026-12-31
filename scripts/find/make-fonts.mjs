// Makes the font files in public/find/fonts, for the books that the app sets itself. Needs Google Chrome.
//   node scripts/find/make-fonts.mjs
// Each file is a TrueType font, packed the way a PDF holds it. The table fonts.json has the glyph and the width of every
// letter, so the app needs no code that can read a font.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { readLetters, readWoff2, writeTrueType } from './woff2.mjs';

const source = join(import.meta.dirname, '../../node_modules/@fontsource/literata/files');
const output = join(import.meta.dirname, '../../public/find/fonts');

const alphabets = [
  'latin',
  'latin-ext',
  'vietnamese',
  'greek',
  'greek-ext',
  'cyrillic',
  'cyrillic-ext',
  'extra',
];
const faces = { text: '300-normal', italic: '300-italic', title: '400-normal', bold: '500-normal' };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();

/** How much closer two letters stand than their widths say, measured by Chrome in the same font. */
const measureKerning = (file, letters) =>
  page.evaluate(
    async ({ data, letters }) => {
      const font = new FontFace('Kern', `url(data:font/woff2;base64,${data})`);
      document.fonts.add(await font.load());
      const context = document.createElement('canvas').getContext('2d');
      context.font = '1000px Kern';
      // This switches ligatures off.
      context.letterSpacing = '0.01px';
      const width = (text) => context.measureText(text).width - text.length * 0.01;
      const widths = new Map(letters.map((letter) => [letter, width(letter)]));
      const pairs = {};
      for (const first of letters) {
        let list = '';
        for (const second of letters) {
          const change = width(first + second) - widths.get(first) - widths.get(second);
          // Below 0.8% of the letter size nobody sees it.
          if (Math.abs(change) >= 8) list += `${second}${Math.round(change)} `;
        }
        if (list) pairs[first] = list;
      }
      document.fonts.delete(font);
      return pairs;
    },
    { data: file.toString('base64'), letters },
  );

/** Basic Latin with its accents, dashes and quotes. */
const isCommon = (code) =>
  (code >= 0x21 && code <= 0x7e) ||
  (code >= 0xc0 && code <= 0xff) ||
  (code >= 0x2013 && code <= 0x2026) ||
  code === 0xab ||
  code === 0xbb;

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const table = {};
for (const [face, style] of Object.entries(faces)) {
  table[face] = [];
  for (const alphabet of alphabets) {
    const name = `literata-${alphabet}-${style}`;
    const file = readFileSync(join(source, `${name}.woff2`));
    const font = readWoff2(file);
    const trueType = writeTrueType(font);
    writeFileSync(join(output, `${name}.z`), deflateSync(trueType, { level: 9 }));

    const toThousandths = (value) => Math.round((value * 1000) / font.head.readUInt16BE(18));
    const widthCount = font.hhea.readUInt16BE(34);
    const widthOf = (glyph) =>
      toThousandths(font.hmtx.readUInt16BE(Math.min(glyph, widthCount - 1) * 4));
    const glyphs = readLetters(font);
    const common = [...glyphs.keys()].filter(isCommon).map((code) => String.fromCharCode(code));
    table[face].push({
      file: name,
      size: trueType.length,
      box: [36, 38, 40, 42].map((at) => toThousandths(font.head.readInt16BE(at))),
      ascent: toThousandths(font.hhea.readInt16BE(4)),
      descent: toThousandths(font.hhea.readInt16BE(6)),
      letters: [...glyphs].flatMap(([letter, glyph]) => [letter, glyph, widthOf(glyph)]),
      kerning: alphabet === 'latin' ? await measureKerning(file, common) : {},
    });
  }
}
await browser.close();
writeFileSync(join(output, 'fonts.json'), JSON.stringify(table));
