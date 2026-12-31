// Typesets the free books: public-domain text in, small phone-friendly PDFs and cover pictures out.
//   node scripts/free-books/make.mjs                 typeset from scripts/free-books/text
//   node scripts/free-books/make.mjs <folder>        first re-read the original pages (pg11.html, ...)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { covers } from './covers.mjs';
import { packBook } from './pack.mjs';

const here = import.meta.dirname;
const output = join(here, '../../public/books');
const fonts = join(here, '../../node_modules/@fontsource/literata/files');

const books = [
  {
    id: 'aesop',
    source: 21,
    title: 'Aesop’s Fables',
    author: 'Aesop',
    skip: ['PREFACE', 'LIFE OF AESOP', 'FOOTNOTES'],
    keep: 60,
  },
  { id: 'magi', source: 7256, title: 'The Gift of the Magi', author: 'O. Henry' },
  { id: 'prince', source: 902, title: 'The Happy Prince', author: 'Oscar Wilde' },
  { id: 'alice', source: 11, title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll' },
  {
    id: 'oz',
    source: 55,
    title: 'The Wonderful Wizard of Oz',
    author: 'L. Frank Baum',
    skip: ['Introduction'],
  },
  {
    id: 'sherlock',
    source: 1661,
    title: 'The Adventures of Sherlock Holmes',
    author: 'Arthur Conan Doyle',
  },
];

// Runs in the browser: keeps only headings, paragraphs and verse, with no attributes.
function cleanBook({ html, skip, keep }) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed
    .querySelectorAll('.pg-boilerplate, #pg-header, #pg-footer, img, table, script, style, hr')
    .forEach((node) => node.remove());
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return escape(node.textContent.replace(/\s+/g, ' '));
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const inner = [...node.childNodes].map(inline).join('');
    if (node.localName === 'br') return '<br>';
    if (node.localName === 'i' || node.localName === 'em') return `<i>${inner}</i>`;
    return inner;
  };
  const chapters = [];
  let chapter = null;
  for (const node of parsed.body.querySelectorAll('h2, h3, p, pre')) {
    const content = inline(node)
      .trim()
      .replace(/^(<br>\s*)+|(<br>\s*)+$/g, '');
    if (!content) continue;
    if (node.localName === 'h2') {
      const isFrontMatter = /^(by\b|contents)/i.test(node.textContent.trim());
      const isSkipped = skip.some((name) =>
        node.textContent.trim().toLowerCase().startsWith(name.toLowerCase()),
      );
      chapter = isFrontMatter || isSkipped ? null : { heading: content, body: [] };
      if (chapter) chapters.push(chapter);
      continue;
    }
    // The printer's name is not part of the story.
    if (!chapter || content.startsWith('Printed by ')) continue;
    if (node.localName === 'h3') chapter.body.push(`<h2>${content}</h2>`);
    else if (content.includes('<br>')) chapter.body.push(`<p class="verse">${content}</p>`);
    else chapter.body.push(`<p>${content}</p>`);
  }
  return chapters
    .filter((one) => one.body.length > 0)
    .slice(0, keep)
    .map(
      (one) =>
        `<section>\n<h1>${one.heading.replaceAll('<br>', ' <br>')}</h1>\n${one.body.join('\n')}\n</section>`,
    )
    .join('\n');
}

// One file per weight. Chrome cannot put a variable font into a PDF, and draws every letter instead.
const fontFace = async ([weight, style]) => {
  const file = await readFile(join(fonts, `literata-latin-${weight}-${style}.woff2`));
  return `@font-face{font-family:Literata;font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${file.toString('base64')})}`;
};
const faces = [
  [300, 'normal'],
  [300, 'italic'],
  [400, 'normal'],
  [500, 'normal'],
];

// The space above an h2 is padding. With a margin, Chrome writes a heading at the top of a page twice into the contents.
const bookPage = (book, text, fontCss) => {
  const cover = covers[book.id];
  return `<!doctype html><html lang="en"><title>${book.title}</title><meta name="author" content="${book.author}"><style>${fontCss}
  @page{size:4in 6.3in;margin:.42in .4in .55in;@bottom-center{content:counter(page);font:8pt Literata;color:#667}}
  @page:first{margin:0;@bottom-center{content:none}}
  html{font:300 11pt/1.5 Literata;color:#262b2f} body{margin:0}
  .cover{box-sizing:border-box;width:384px;height:604px;background:${cover.cloth};color:${cover.ink};position:relative;break-after:page;-webkit-print-color-adjust:exact;overflow:hidden}
  .cover svg{position:absolute;inset:0;width:384px;height:605px}
  .cover header{position:absolute;left:34px;right:34px;top:38px}
  .cover b{display:block;font:500 34px/1.1 Literata;letter-spacing:-.015em;text-wrap:balance}
  .cover i{display:block;margin-top:12px;font:400 17px Literata}
  section{break-before:page} section:first-of-type{break-before:auto}
  h1{font:400 16pt/1.25 Literata;margin:.5in 0 .3in;text-wrap:balance;letter-spacing:-.01em}
  h2{font:500 11pt/1.4 Literata;margin:0 0 .7em;padding-top:1.4em;break-after:avoid} h1+h2{padding-top:0}
  p{margin:0;text-indent:1.3em;orphans:2;widows:2;hyphens:auto} h1+p,h2+p{text-indent:0}
  .verse{text-indent:0;margin:.9em 0 .9em 1.2em;hyphens:none;break-inside:avoid} .verse+p{text-indent:0}
  .end{break-before:page;padding-top:.5in;font-size:9.5pt;color:#556} .end p{text-indent:0;margin-bottom:.8em}
  </style><div class="cover"><svg viewBox="0 0 384 605">${cover.art}</svg><header><b>${book.title}</b><i>${book.author}</i></header></div>${text}
  <div class="end"><p>${book.title} is in the public domain.</p><p>Typeset for Book Club.</p></div>`;
};

// Chrome leaves out the space where a heading wraps, and the PDF's list of contents then says "LongTale".
// A hard space followed by a place to break stays in.
const keepSpaces = (text) =>
  text.replace(/<h([12])>(.*?)<\/h\1>/g, (_, level, title) => {
    const spaced = title.replace(/\s*<br>\s*/g, ' <br>').replaceAll(' ', '&nbsp;<wbr>');
    return `<h${level}>${spaced}</h${level}>`;
  });

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const fontCss = (await Promise.all(faces.map(fontFace))).join('');
const originals = process.argv[2];

await Promise.all(
  books.map(async (book) => {
    const page = await browser.newPage({ viewport: { width: 384, height: 604 } });
    const textFile = join(here, 'text', `${book.id}.html`);
    if (originals) {
      const html = await readFile(join(originals, `pg${book.source}.html`), 'utf8');
      // The Gift of the Magi is a single story with no chapter heading of its own.
      const prepared =
        book.id === 'magi'
          ? html.replace(
              '<div class="chapter">',
              '<h2>The Gift of the Magi</h2><div class="chapter">',
            )
          : html;
      await page.goto('about:blank');
      await writeFile(
        textFile,
        await page.evaluate(cleanBook, {
          html: prepared,
          skip: book.skip ?? [],
          keep: book.keep ?? 999,
        }),
      );
    }
    await page.setContent(bookPage(book, keepSpaces(await readFile(textFile, 'utf8')), fontCss));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: join(output, `${book.id}.jpg`),
      type: 'jpeg',
      quality: 86,
      clip: { x: 0, y: 0, width: 384, height: 604 },
    });
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      outline: true,
      tagged: true,
    });
    await writeFile(join(output, `${book.id}.pdf`), packBook(pdf));
    await page.close();
  }),
);
await browser.close();
