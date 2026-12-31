import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { freeBooks } from '../../src/book/freeBooks.ts';

// Everyone in the room downloads these, some on slow phones.
describe('free books', () => {
  for (const { id, title } of freeBooks) {
    it(`${title} is small and complete`, async () => {
      const file = await readFile(new URL(`../../public/books/${id}.pdf`, import.meta.url));
      const task = getDocument({ data: new Uint8Array(file), verbosity: 0 });
      const book = await task.promise;
      assert.ok(
        file.length / book.numPages < 3000,
        `${Math.round(file.length / book.numPages)} bytes per page`,
      );
      assert.ok((await book.getOutline()).length > 0, 'has chapters');
      const { items } = await (await book.getPage(4)).getTextContent();
      const text = items.map((item) => ('str' in item ? item.str : '')).join(' ');
      assert.ok(text.split(' ').length > 40, `page 4 says: ${text}`);
      await task.destroy();
    });
  }
});
