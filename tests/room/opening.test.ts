import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { newContext, pdfs, picture, Room } from './helpers.ts';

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
    const allowed = ['hello', 'here', 'table', 'want', 'text', 'picture'];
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

  it('asks before a private PDF closes for everyone', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Keep reading' }).click();
    await room.waitForPage('ana', 1);
    await room.waitForPage('minh', 1);
    await room.clickInPeople('ana', 'Read alone');
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.of('minh').getByText('closed the book').waitFor();
    await room.of('minh').getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.waitForPage('ana', 1);
    await room.finish();
  });

  it('lets the owner of the room close a book that a guest opened', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.openPeople('yusuf');
    assert.equal(
      await room.of('yusuf').getByRole('button', { name: 'Close for everyone' }).count(),
      0,
    );
    await room.openFile('yusuf', 'languages.pdf');
    await room.of('yusuf').getByText('The room is reading').waitFor();
    await room.clickInPeople('ana', 'Close for everyone');
    await room.of('yusuf').getByText('closed the book.').waitFor();
    assert.equal(
      await room.of('yusuf').getByText('The room is reading').count(),
      0,
      'nothing is left to ask',
    );
    for (const id of ['ana', 'yusuf'])
      await room.of(id).getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('minh').getByText('stopped reading together. You can go on alone.').waitFor();
    await room.page.waitForTimeout(500);
    await room.waitForPage('minh', 1);
    assert.equal(await room.of('ana').locator('.rail').count(), 0, 'it stays closed');
    await room.finish();
  });

  it('asks before a second book replaces the first', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('minh').getByText('The room is reading The Happy Prince').waitFor();
    assert.equal(
      await room.of('minh').getByText('For everyone').count(),
      0,
      'a listener cannot take the book away',
    );
    await room.of('minh').getByRole('button', { name: 'Only for me' }).click();
    await room.waitForPage('minh', 1);
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.waitForPage('ana', 1);
    await room.finish();
  });

  it('asks about a PDF that was still being picked when the room opened a book', async () => {
    const room = await Room.open('ana,minh');
    const picking = room.page.waitForEvent('filechooser');
    await room.of('minh').getByRole('button', { name: 'Open a PDF' }).click();
    const fileWindow = await picking;
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await fileWindow.setFiles(join(pdfs, 'two-columns.pdf'));
    await room.of('minh').getByText('The room is reading The Happy Prince').waitFor();
    await room.finish();
  });

  it('does not offer to read alone while the others need my PDF', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.dropFile('ana', 'languages.pdf');
    await room.of('ana').getByText('the others can’t read on without you').waitFor();
    assert.equal(await room.of('ana').getByRole('button', { name: 'Only for me' }).count(), 0);
    await room.of('ana').getByRole('button', { name: 'Cancel' }).click();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.of('minh').locator(picture).waitFor();
    await room.finish();
  });

  it('shows the new PDF when one takes the place of another on the same page number', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.openFile('ana', 'languages.pdf');
    await room.of('minh').locator(picture).waitFor();
    // Once more, straight from one PDF to the next.
    await room.replaceBook('ana', 'arabic.pdf');
    await room.of('minh').getByText('opened another book.').waitFor();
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

  it('goes along to the next book when the one before was closed on the way', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('ana').locator('.turn-bar').waitFor();
    const back = room.of('ana').getByRole('button', { name: 'Back to the books' });
    await back.click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    const share = room.of('ana').getByRole('button', { name: 'For everyone' });
    await share.waitFor();
    // Ana has the book already. It takes long to load for Minh, so she can close it before he has it.
    await room.slowDownBooks(8000);
    await share.click();
    await room.waitForTitle('ana', 'Aesop');
    await room.of('minh').getByText('Opening Aesop').waitFor();
    await back.click();
    await room.of('minh').getByText('closed the book').waitFor();
    await room.page.unroute('**/books/*.pdf');
    await room.openFreeBook('ana', 'The Gift of the Magi');
    await room.waitForTitle('minh', 'The Gift of the Magi');
    await room.finish();
  });

  it('never sends a private PDF again once its owner has stopped it', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    const shared = await table();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.of('minh').getByText('closed the book').waitFor();
    const before = (await room.sentMessages()).length;
    const again = {
      ...shared,
      turn: 50,
      holder: 'nobody',
      reader: 'nobody',
      book: { ...shared.book, id: 'again' },
    };
    await room.sendAs('yusuf', 'ana|minh', { type: 'table', table: again });
    await room.page.waitForTimeout(2000);
    const pieces = (await room.sentMessages())
      .slice(before)
      .filter(({ from, type }) => from === 'ana' && /text|picture/.test(type));
    assert.equal(pieces.length, 0);
    await room.finish();
  });

  it('says in a low window that a page never came, when the owner of the PDF has left', async () => {
    const room = await Room.open('ana,minh');
    await room.resizeFrame('minh', { height: 330 });
    await room.openFile('ana', 'two-columns.pdf');
    const minh = room.of('minh');
    await minh.locator(picture).waitFor();
    await room.leave('ana');
    await minh.getByText('owner left with the book').waitFor();
    await room.press('minh', 'ArrowRight', 4);
    const words = minh.locator('.panel:not([inert]) .page-gone');
    await words.waitFor();
    await room.page.waitForTimeout(500);
    const bottom = await words.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().bottom;
    });
    assert.ok(bottom < 260, `the words end at ${bottom}`);
    await room.finish();
  });
});
