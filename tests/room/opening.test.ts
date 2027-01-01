import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newContext, picture, Room } from './helpers.ts';

describe('opening books', { concurrency: 5 }, () => {
  it('keeps a PDF on the device and comes back to the same page', async () => {
    const context = await newContext();
    const room = await Room.open('ana', '', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 3);
    await room.page.waitForTimeout(900);
    await room.finish();

    const again = await Room.open('ana', '', context);
    const book = again.of('ana').locator('.book-slot .book');
    await book.getByText('Page 3 of').waitFor();
    await book.click();
    await again.waitForPage('ana', 3);
    await again.of('ana').locator(picture).waitFor();
    await again.finish();
    await context.close();
  });

  it('keeps books with a star and the last 20 others', async () => {
    const context = await newContext();
    const room = await Room.open('ana', '', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.page.waitForTimeout(900);
    // Twenty newer books, and a very old one with a star.
    await room
      .of('ana')
      .locator('body')
      .evaluate(async () => {
        const store = await caches.open('book-club');
        const book = { pageCount: 9, page: 0, cover: '', bookmarks: [], marks: [], words: [] };
        const save = (title: string, openedAt: number, isFavorite: boolean) => {
          const saved = { ...book, key: title, title, openedAt, isFavorite };
          return store.put(`./kept/books/${title}`, new Response(JSON.stringify(saved)));
        };
        for (let i = 1; i <= 20; i += 1) await save(`Newer${i}`, Date.now() + i, false);
        await save('Starred', 1, true);
      });
    await room.finish();

    const full = await Room.open('ana', '', context);
    const ana = full.of('ana');
    await ana.locator('.own .book').nth(20).waitFor();
    await ana.locator('.free .book', { hasText: 'Aesop' }).click();
    await ana.locator(picture).waitFor();
    await ana.getByLabel('Back to the books').click();
    await ana.locator('.own .book', { hasText: 'Aesop' }).waitFor();
    await ana.locator('.own .book').nth(20).waitFor({ state: 'detached' });
    assert.equal(await ana.locator('.own .book').count(), 20);
    assert.equal(
      await ana.getByRole('button', { name: 'Favorite: Newer2', exact: true }).count(),
      1,
    );
    assert.equal(
      await ana.getByRole('button', { name: 'Favorite: Newer1', exact: true }).count(),
      0,
    );
    await ana.locator('.favorites .book', { hasText: 'Starred' }).waitFor();
    await ana.getByRole('button', { name: 'Favorite: Aesop' }).click();
    await ana.locator('.favorites .book', { hasText: 'Aesop' }).waitFor();
    await full.page.waitForTimeout(400);
    await full.finish();

    const again = await Room.open('ana', '', context);
    await again.of('ana').locator('.favorites .book').nth(1).waitFor();
    assert.equal(await again.of('ana').locator('.own .book').count(), 19);
    // This one had to go, but its page is still known.
    await again.openFile('ana', 'two-columns.pdf');
    await again.waitForPage('ana', 2);
    await again.finish();
    await context.close();
  });

  it('keeps a star when the book is open in another tab', async () => {
    const context = await newContext();
    const reading = await Room.open('ana', '', context);
    await reading.openFile('ana', 'two-columns.pdf');
    await reading.of('ana').locator(picture).waitFor();
    await reading.page.waitForTimeout(900);

    const other = await Room.open('ana', '', context);
    await other.of('ana').getByRole('button', { name: 'Favorite: Report on Rivers' }).click();
    await other.of('ana').locator('.favorites .book').waitFor();
    await reading.press('ana', 'ArrowRight');
    await reading.waitForPage('ana', 2);
    await reading.page.waitForTimeout(900);
    await reading.finish();
    await other.finish();

    const again = await Room.open('ana', '', context);
    await again.of('ana').locator('.favorites .book', { hasText: 'Page 2 of' }).waitFor();
    await again.finish();
    await context.close();
  });

  it('shows a private PDF to others page by page and never sends the file', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.of('minh').locator(picture).waitFor();
    await room.page.waitForTimeout(1500);
    const sent = await room.sentMessages();
    const kinds = new Set(sent.map((message) => message.type));
    assert.ok(kinds.has('picture') && kinds.has('text'));
    assert.ok(
      Math.max(...sent.map((message) => message.size)) < 64_000,
      'every message stays small',
    );
    const allowed = ['hello', 'here', 'table', 'page', 'want', 'text', 'picture'];
    assert.deepEqual(
      [...kinds].filter((kind) => !allowed.includes(kind)),
      [],
    );
    await room.finish();
  });

  it('explains damaged files and opens locked ones with a password', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFile('ana', 'not-a-pdf.pdf');
    await ana.getByText('This file can’t be opened').waitFor();
    await room.openFile('ana', 'locked.pdf');
    await ana.getByText('This file can’t be opened').waitFor({ state: 'detached', timeout: 2000 });
    await ana.getByLabel('Password of the PDF').fill('wrong');
    await ana.getByRole('button', { name: 'Open', exact: true }).click();
    await ana.getByText('That password didn’t work').waitFor();
    await ana.getByLabel('Password of the PDF').fill('river');
    await ana.getByLabel('Password of the PDF').press('Enter');
    await ana.locator(picture).waitFor();
    await room.finish();
  });

  it('shows the words before the picture on a slow line', async () => {
    const room = await Room.open('ana,minh', '&delay=300&speed=90');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator('.panel:not([inert]) .draft').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 0);
    await room.of('minh').locator(picture).waitFor({ timeout: 15000 });
    await room.finish();
  });

  it('opens a book for people who double tap its cover', async () => {
    const room = await Room.open('ana');
    await room.slowDownBooks(900);
    const ana = room.of('ana');
    // Moves the cover to where “Cancel” comes up while the book opens.
    await ana.evaluate(() => {
      const cover = [...document.querySelectorAll<HTMLElement>('.book')].find((book) =>
        book.textContent?.includes('Aesop'),
      )!;
      const { width, height } = cover.getBoundingClientRect();
      const [left, top] = [(innerWidth - width) / 2, (innerHeight - height) / 2 + 40];
      cover.style.cssText = `position: fixed; z-index: 1; width: ${width}px; left: ${left}px; top: ${top}px`;
    });
    await room.doubleTap('ana', 'Aesop');
    await room.waitForTitle('ana', 'Aesop');
    await room.finish();
  });

  it('stops opening a book when the person cancels', async () => {
    const room = await Room.open('ana,minh');
    await room.slowDownBooks(4000);
    await room.of('ana').getByRole('button', { name: 'The Happy Prince' }).first().click();
    await room.of('ana').getByText('Opening The Happy Prince').waitFor();
    await room.of('ana').getByRole('button', { name: 'Cancel' }).click();
    await room.of('ana').getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    await room.of('ana').getByText('Opening Aesop').waitFor();
    await room.press('ana', 'Escape');
    await room.page.waitForTimeout(4500);
    assert.equal(
      await room.of('ana').locator('.rail').count(),
      0,
      'a book that comes late stays closed',
    );
    assert.equal(await room.of('minh').locator('.rail').count(), 0);
    await room.finish();
  });

  it('shows the new PDF when one takes the place of another on the same page number', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.openFile('ana', 'languages.pdf');
    await room.of('minh').locator(picture).waitFor();
    // Once more, straight from one PDF to the next.
    await room.replaceBook('ana', 'arabic.pdf');
    await room.waitForTitle('minh', await room.title('ana'));
    await room.of('minh').locator(picture).waitFor();
    await room.finish();
  });

  it('keeps everyone on the newest book when books change quickly', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=200');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    for (const file of ['two-columns.pdf', 'languages.pdf', 'arabic.pdf'])
      await room.replaceBook('ana', file);
    for (const id of ['minh', 'yusuf']) {
      await room.waitForTitle(id, await room.title('ana'));
      await room.of(id).locator(picture).waitFor();
    }
    await room.finish();
  });

  it('never covers the words with an empty picture, and asks for a better one', async () => {
    const room = await Room.open('ana,minh');
    const minh = room.of('minh');
    // The first picture that arrives turns out to be white.
    await minh.evaluate(async () => {
      const paper = document.createElement('canvas');
      paper.getContext('2d')!.fillStyle = 'white';
      paper.getContext('2d')!.fillRect(0, 0, 300, 150);
      const white = await new Promise<Blob>((resolve) => paper.toBlob((blob) => resolve(blob!)));
      const createUrl = URL.createObjectURL;
      URL.createObjectURL = (blob) => {
        URL.createObjectURL = createUrl;
        (window as any).whiteUrl = createUrl(white);
        return blob && (window as any).whiteUrl;
      };
    });
    await room.openFile('ana', 'two-columns.pdf');
    await minh.locator(picture).first().waitFor();
    const { whiteUrl, shownUrl } = await minh.evaluate((picture) => {
      const { src } = document.querySelector<HTMLImageElement>(picture)!;
      return { whiteUrl: (window as any).whiteUrl, shownUrl: src };
    }, picture);
    assert.ok(whiteUrl);
    assert.notEqual(shownUrl, whiteUrl);
    await room.finish();
  });
});
