import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { picture, Room } from './helpers.ts';

describe('what the host decides', { concurrency: 5 }, () => {
  it('opens a guest’s book for everyone only when the host says yes', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    const offer = async () => {
      await room.dropFile('minh', 'two-columns.pdf');
      await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
      await room.of('minh').getByText('Waiting for an answer').waitFor();
      await room.of('ana').getByText('Wants to open').waitFor();
    };
    await offer();
    assert.equal(
      await room.of('yusuf').getByText('Wants to open').count(),
      0,
      'only the host is asked',
    );
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('minh').getByText('wants to keep the book').waitFor();
    await room.of('ana').getByText('Your turn to read').waitFor();
    assert.equal(await room.title('ana'), 'The Happy Prince');
    await room.settle('minh');
    await offer();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    const start = Date.now();
    for (const id of ['ana', 'yusuf']) await room.waitForTitle(id, await room.title('minh'));
    assert.ok(Date.now() - start < 8000);
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    // Ana is the owner of the room, so she is still the host.
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).waitFor();
    await room.finish();
  });

  it('asks the host for another book, even when the owner of the PDF has left', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    for (const id of ['ana', 'yusuf']) await room.of(id).locator(picture).waitFor();
    // Yusuf reads another PDF alone.
    await room.dropFile('yusuf', 'languages.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Only for me' }).click();
    await room.leave('minh');
    await room.of('ana').getByText('The PDF’s owner left').waitFor();
    await room.clickInPeople('yusuf', 'Read');
    await room.of('yusuf').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('yusuf').getByText('wants to keep the book').waitFor();
    await room.settle('yusuf');
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room.of('ana').locator(picture).waitFor();
    await room.of('ana').getByText('Reading aloud').waitFor();
    await room.finish();
  });

  it('asks again when the host came back while the question was open', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    await room.leave('ana');
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.join('ana', 'OWNER');
    await room.waitForPage('ana', 1);
    await room.of('minh').getByRole('button', { name: 'For everyone' }).click();
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('minh').getByText('wants to keep the book').waitFor();
    // Now Minh asks for a free book, and Ana opens it herself. That is an answer too.
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('ana').getByText('Wants to open').waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('ana').getByRole('button', { name: 'For everyone' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.of('ana').getByText('Your turn to read').waitFor();
    await room.finish();
  });

  it('gives a tap that was already on its way to “Pass the turn” no book to open', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.dropFile('minh', 'two-columns.pdf');
    // Start to look before Minh asks, to see the button in its first moment.
    const isReady = room.of('ana').waitForFunction(() => {
      const button = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Open it',
      );
      return button && { wasDisabled: button.disabled };
    });
    // Ana is alone in the book now, but she still has to be asked.
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    assert.deepEqual(await (await isReady).jsonValue(), { wasDisabled: true });
    await room.of('ana').getByRole('button', { name: 'Open it', disabled: false }).waitFor();
    await room.finish();
  });

  it('waits a moment for the news when the host comes back on a slow line', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=1500');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.page.waitForTimeout(3000);
    await room.join('ana', 'OWNER');
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).first().click();
    await room.of('ana').getByText('The room is reading The Happy Prince').waitFor();
    await room.of('ana').getByRole('button', { name: 'Only for me' }).click();
    await room.waitForTitle('ana', 'Aesop');
    assert.equal(await room.title('minh'), 'The Happy Prince');
    await room.finish();
  });

  it('opens a book after the host said yes to two people on a slow line', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=700');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    for (const [id, file] of [
      ['minh', 'two-columns.pdf'],
      ['yusuf', 'languages.pdf'],
    ]) {
      await room.dropFile(id, file);
      await room.of(id).getByRole('button', { name: 'Ask to read it together' }).click();
      await room.of(id).getByText('Waiting for an answer').waitFor();
    }
    const offers = room.of('ana').locator('.turn-note.offer');
    await offers.waitFor();
    await room.page.waitForTimeout(1500);
    const first = await offers.textContent();
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room
      .of('ana')
      .waitForFunction(
        (first) => document.querySelector('.turn-note.offer')?.textContent !== first,
        first,
      );
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    await room.page.waitForTimeout(3000);
    await room.waitForSameBook();
    assert.notEqual(await room.title('ana'), 'The Happy Prince');
    await room.finish();
  });

  it('asks the host at the shelf about the next book, and pulls them away only after a yes', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'leo']) await room.waitForPage(id, 1);
    await room.of('leo').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').getByText('Wants to read next').waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    // Leo asked, so he gets the turn. He still may not change the book.
    await room.of('leo').locator('.turn-bar.mine').waitFor();
    await room.dropFile('leo', 'two-columns.pdf');
    await room.of('leo').getByRole('button', { name: 'Ask to read it together' }).waitFor();
    assert.equal(await room.of('leo').getByRole('button', { name: 'For everyone' }).count(), 0);
    await room.of('leo').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('ana').getByText('Wants to open').waitFor();
    assert.equal(await room.of('minh').getByText('Wants to open').count(), 0);
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    for (const id of ['ana', 'minh']) await room.waitForTitle(id, await room.title('leo'));
    // Leo opened this book, so he may change it. Ana is at the shelf again, and stays there.
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.replaceBook('leo', 'languages.pdf');
    await room.waitForTitle('minh', await room.title('leo'));
    await room.page.waitForTimeout(500);
    await room.of('ana').getByRole('button', { name: 'Read with the room' }).click();
    await room.waitForTitle('ana', await room.title('leo'));
    await room.finish();
  });

  it('keeps the book that a friend agreed to while the host has put the app away', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=300');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.toggleMinimized('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.page.waitForTimeout(700);
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('minh').getByRole('button', { name: 'Open it' }).click();
    const title = await room.title('yusuf');
    await room.waitForTitle('minh', title);
    await room.page.waitForTimeout(3000);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    await room.finish();
  });

  it('forgets whom a guest has blocked when that guest leaves or the host is back', async () => {
    const room = await Room.open('ana,minh,yusuf,leo');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'leo']) await room.waitForPage(id, 1);
    await room.leave('ana');
    await room.of('leo').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('leo').locator('.turn-bar.mine').waitFor();
    const blockAll = async () => {
      await room.of('leo').getByRole('button', { name: 'People reading' }).click();
      const buttons = room
        .of('leo')
        .locator('.people')
        .getByRole('button', { name: 'Block', exact: true });
      for (const index of [1, 0]) {
        await room.settle('leo');
        await buttons.nth(index).click();
      }
      for (const id of ['minh', 'yusuf'])
        await room.of(id).getByText('You can only read along now').waitFor();
      await room.press('leo', 'Escape');
    };
    const waitUntilFree = async () => {
      for (const id of ['minh', 'yusuf'])
        await room.of(id).getByText('You can take part again').waitFor();
    };
    await blockAll();
    await room.join('ana', 'OWNER');
    await waitUntilFree();
    // Her table needs a moment to reach everyone.
    await room.page.waitForTimeout(1500);
    await room.leave('ana');
    // Leo's blocks ended when Ana came back, and they stay gone after she leaves.
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await blockAll();
    await room.leave('leo');
    await waitUntilFree();
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.finish();
  });

  it('blocks someone who disturbs, and takes away what they did', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 3);
    await room.waitForPage('minh', 4);
    await room.waitForPage('yusuf', 4);
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    for (const id of ['ana', 'yusuf']) await room.of(id).locator('.stroke.kept').first().waitFor();
    await room.openPeople('yusuf');
    assert.equal(
      await room.of('yusuf').getByRole('button', { name: 'Block' }).count(),
      0,
      'only the host can',
    );

    await room.block('ana', 'Wants to read');
    await room.of('minh').getByText('You can only read along now').waitFor();
    for (const id of ['ana', 'yusuf'])
      await room.of(id).locator('.stroke.kept').first().waitFor({ state: 'detached' });
    assert.equal(await room.of('ana').getByText('Wants to read').count(), 0);
    assert.equal(await room.of('minh').getByRole('button', { name: 'Ask to read' }).count(), 0);

    // Everything that Minh's app sends now is ignored, but he can still follow.
    const { book, turn, ...rest } = await table();
    await room.sendAs('minh', 'ana|yusuf', {
      type: 'marks',
      book: book.id,
      marks: [{ id: 'm', page: 3, from: 0, to: 4, by: 'minh', text: 'x' }],
    });
    await room.sendAs('minh', 'ana|yusuf', {
      type: 'finger',
      book: book.id,
      finger: { page: 3, from: 0, to: 4, done: true },
    });
    await room.sendAs('minh', 'ana|yusuf', {
      type: 'table',
      table: { ...rest, book, turn: turn + 3, reader: 'minh', blocked: {} },
    });
    await room.page.waitForTimeout(400);
    assert.equal(await room.of('yusuf').locator('.stroke').count(), 0);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.press('ana', 'Escape');
    await room.of('ana').locator('.sheet').waitFor({ state: 'detached' });
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 5);
    await room.press('ana', 'ArrowLeft');

    // Restarting the app does not lift the block. Only the host does.
    await room.leave('minh');
    await room.join('minh');
    await room.waitForPage('minh', 4);
    assert.equal(await room.of('minh').getByRole('button', { name: 'Ask to read' }).count(), 0);
    await room.clickInPeople('ana', 'Unblock');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.finish();
  });

  it('closes the book of someone who gets blocked', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('minh', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.block('ana', 'Reading aloud');
    for (const id of ['ana', 'yusuf'])
      await room.of(id).getByRole('heading', { name: 'Open a book, read it together' }).waitFor();
    await room.of('minh').getByText('You can only read along now').waitFor();
    // Minh cannot open another book for the room either.
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.openFile('minh', 'languages.pdf');
    await room.of('minh').locator('.rail').waitFor();
    await room.page.waitForTimeout(500);
    assert.equal(await room.of('ana').locator('.rail').count(), 0);
    await room.openFreeBook('yusuf', 'The Happy Prince');
    await room.of('ana').locator('.rail').waitFor();
    await room.finish();
  });

  it('lets the host clear up after someone who scribbled and left', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.press('ana', 'ArrowRight', 3);
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 4);
    const strokes = (id: string) => room.of(id).locator('.stroke.kept');
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    for (const id of ['ana', 'yusuf']) await strokes(id).first().waitFor();

    // After another book and back, everyone still knows whose highlight it is.
    await room.replaceBook('ana', 'two-columns.pdf');
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Stop for everyone' }).click();
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['ana', 'yusuf']) await strokes(id).first().waitFor();
    // Yusuf's app is closed while Minh gets blocked. The highlight must be gone when he is back.
    await room.leave('yusuf');
    await room.leave('minh');
    await room.of('ana').getByRole('button', { name: 'Contents' }).waitFor();
    await room.join('priya');
    await strokes('priya').first().waitFor();
    await room.block('ana', 'Left');
    for (const id of ['ana', 'priya']) await strokes(id).first().waitFor({ state: 'detached' });
    await room.join('yusuf');
    await room.waitForPage('yusuf', 4);
    await room.page.waitForTimeout(600);
    assert.equal(await strokes('yusuf').count(), 0);
    await room.finish();
  });

  it('keeps the rows of the list of people in their place, and blocks once with a double tap', async () => {
    const room = await Room.open('ana,minh,yusuf,leo');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('leo', 1);
    await room.openPeople('ana');
    const rowOfLeo = room.of('ana').locator('.people li').nth(2);
    // Measured inside the frame, because the page around it may scroll.
    const rowTop = () => rowOfLeo.evaluate((row) => row.getBoundingClientRect().top);
    const before = await rowTop();
    await room.of('leo').getByRole('button', { name: 'Ask to read' }).click();
    await rowOfLeo.getByText('Wants to read').waitFor();
    assert.equal(await rowTop(), before);
    await room.doubleTap('ana', 'Block');
    await room.of('minh').getByText('You can only read along now').waitFor();
    assert.equal(await room.of('ana').getByRole('button', { name: 'Unblock' }).count(), 1);
    assert.equal(await room.of('ana').locator('.notice').count(), 0, 'the row says it already');
    await room.finish();
  });

  it('lets the host block someone who opened a book and left', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFreeBook('leo', 'The Happy Prince');
    for (const id of ['ana', 'minh']) await room.waitForPage(id, 1);
    await room.leave('leo');
    await room.clickInPeople('ana', 'I’ll read');
    await room.block('ana', 'Left, but opened this book');
    await room.join('leo');
    await room.waitForPage('leo', 1);
    await room.of('leo').getByText('Reading aloud').waitFor();
    for (const name of ['I’ll read', 'Ask to read'])
      assert.equal(await room.of('leo').getByRole('button', { name }).count(), 0);
    await room.finish();
  });

  it('gives the room to nobody who was blocked and waits there alone', async () => {
    const room = await Room.open('ana,leo');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('leo', 1);
    await room.clickInPeople('ana', 'Block');
    await room.of('leo').getByText('You can only read along now').waitFor();
    await room.leave('ana');
    await room.leave('leo');
    await room.join('leo');
    await room.openFreeBook('leo', 'Aesop’s Fables');
    await room.join('ana', 'OWNER');
    await room.page.waitForTimeout(1500);
    assert.equal(await room.of('ana').locator('.rail').count(), 0);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForTitle('leo', 'The Happy Prince');
    await room.finish();
  });

  it('blocks someone in the very moment in which they open a book', async () => {
    const room = await Room.open('ana,leo,minh', '&delay=500');
    await room.openFreeBook('leo', 'The Happy Prince');
    for (const id of ['ana', 'minh']) await room.waitForPage(id, 1);
    // Wait until Leo knows that the others are in his book.
    await room.page.waitForTimeout(1500);
    await room.of('ana').getByRole('button', { name: 'People reading' }).click();
    await room.of('leo').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('leo').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('leo').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.settle('ana');
    await Promise.all([
      room.clickNow('leo', 'button', 'For everyone'),
      room.clickNow('ana', 'li:first-child button', 'Block'),
    ]);
    await room.of('leo').getByText('You can only read along now').waitFor();
    await room.page.waitForTimeout(2500);
    const titles = [await room.title('ana'), await room.title('minh')];
    assert.deepEqual(titles, ['The Happy Prince', 'The Happy Prince']);
    await room.finish();
  });
});
