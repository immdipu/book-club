import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newContext, Room } from './helpers.ts';

describe('highlights and bookmarks', { concurrency: 5 }, () => {
  it('scrolls to every line the reader highlights, also right after the one before', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 4);
    await room.waitForPage('minh', 5);
    // In a low window the end of the page is out of sight.
    await room.resizeFrame('minh', { height: 330 });
    await room.drag('ana', [0.15, 0.2], [0.5, 0.2]);
    await room.of('minh').locator('.finger-face').waitFor();
    await room.drag('ana', [0.15, 0.8], [0.5, 0.8]);
    await room.of('minh').waitForFunction(() => {
      const face = document.querySelector<HTMLElement>('.finger-face');
      if (!face || parseFloat(face.style.top) < 60) return false;
      return face.getBoundingClientRect().bottom < innerHeight - 66;
    });
    await room.finish();
  });

  it('leaves the page of people with control where it is when somebody points at a line', async () => {
    const room = await Room.open('ana,minh,leo');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('leo', 1);
    await room.press('ana', 'ArrowRight', 4);
    for (const id of ['minh', 'leo']) await room.waitForPage(id, 5);
    for (const id of ['ana', 'minh']) {
      await room.resizeFrame(id, { height: 330 });
      await room.settle(id);
      await room.paper(id).evaluate((paper) => {
        let element: Element | null = paper;
        while (element) {
          element.scrollTop = 9999;
          element = element.parentElement;
        }
      });
    }
    const isAtTop = (id: string) =>
      room.paper(id).evaluate((paper) => paper.getBoundingClientRect().top > -60);
    await room.giveControl('ana', 1);
    assert.deepEqual([await isAtTop('ana'), await isAtTop('minh')], [false, false]);
    await room.drag('leo', [0.15, 0.2], [0.5, 0.2]);
    for (const id of ['ana', 'minh']) await room.of(id).locator('.finger-face').waitFor();
    await room.page.waitForTimeout(700);
    assert.deepEqual(
      [await isAtTop('ana'), await isAtTop('minh')],
      [false, true],
      'only the person who views is moved to the line',
    );
    await room.finish();
  });

  it('puts a new highlight at the end of the open list, so the ✕ takes away the right one', async () => {
    const room = await Room.open('ana,minh');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const { book } = await table();
    await room.giveControl('ana', 0);
    const send = (id: string, page: number) =>
      room.sendAs('minh', 'ana', {
        type: 'marks',
        book: book.id,
        marks: [{ id, page, from: 0, to: 1, by: 'minh', text: id }],
      });
    await send('second', 5);
    await send('first', 4);
    await room.openHighlights('ana');
    const rows = room.of('ana').locator('.row .row-mark');
    await rows.nth(1).waitFor();
    await send('new', 0);
    await rows.nth(2).waitFor();
    assert.deepEqual(await rows.allTextContents(), ['first', 'second', 'new']);
    await room.finish();
  });

  it('shows a reaction beside the line, and lets the owner take it away', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 3);
    await room.waitForPage('minh', 4);
    await room.waitForPage('yusuf', 4);
    await room.giveControl('ana', 0);
    await room.drag('minh', [0.15, 0.3], [0.5, 0.34]);
    await room.of('minh').getByRole('button', { name: 'I don’t understand' }).click();
    await room.of('minh').locator('.marks .mood', { hasText: '❓' }).waitFor();
    // The others see it on Minh's face first, and later beside the line.
    await room.of('yusuf').locator('.finger-face .face-mood', { hasText: '❓' }).waitFor();
    assert.equal(
      await room.of('yusuf').locator('.stroke.kept').count(),
      0,
      'a reaction is no highlight',
    );
    await room.of('yusuf').locator('.marks .mood', { hasText: '❓' }).waitFor();
    await room.openHighlights('ana');
    await room.of('ana').getByRole('button', { name: 'Remove this reaction' }).click();
    for (const id of ['minh', 'yusuf'])
      await room.of(id).locator('.stroke.moody').first().waitFor({ state: 'detached' });
    await room.finish();
  });

  it('lets everyone with control take a shared highlight away, and nobody else', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.page.evaluate(() =>
      addEventListener('message', ({ data }) => {
        if (data?.data?.type === 'marks') (window as any).marks = data.data;
      }),
    );
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    await room.press('ana', 'ArrowRight', 3);
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 4);
    await room.giveControl('ana', 0);
    await room.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    const strokes = (id: string) => room.of(id).locator('.stroke.kept');
    for (const id of ['minh', 'yusuf']) await strokes(id).first().waitFor();

    // Yusuf can only view. He has no button for it, and a message from him changes nothing.
    await room.openHighlights('yusuf');
    await room.of('yusuf').locator('.row .row-mark').waitFor();
    const remove = { name: 'Remove this highlight' };
    assert.equal(await room.of('yusuf').getByRole('button', remove).count(), 0);
    const { book, marks } = await room.page.evaluate(() => (window as any).marks);
    await room.sendAs('yusuf', 'ana|minh', { type: 'unmark', book, id: marks[0].id });
    await room.page.waitForTimeout(300);
    assert.ok((await strokes('ana').count()) > 0);

    await room.openHighlights('minh');
    await room.of('minh').getByRole('button', remove).click();
    for (const id of ['ana', 'yusuf']) await strokes(id).first().waitFor({ state: 'detached' });
    await room.finish();
  });

  it('lets go of a highlight when the reader turns the page under the finger', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    await room.settle('minh');
    const box = (await room.paper('minh').boundingBox())!;
    await room.page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await room.page.mouse.down();
    await room.page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 8 });
    await room.of('minh').locator('.stroke.live').first().waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 4);
    await room.page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3, { steps: 4 });
    await room.page.mouse.up();
    await room.page.waitForTimeout(300);
    assert.equal(await room.of('minh').locator('.stroke.live, .held-bar').count(), 0);
    await room.finish();
  });

  it('waits for the shelf before a book opens, so highlights are never lost', async () => {
    const context = await newContext();
    const first = await Room.open('ana', '', context);
    await first.openFreeBook('ana', 'The Happy Prince');
    await first.press('ana', 'ArrowRight', 3);
    await first.waitForPage('ana', 4);
    await first.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await first.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await first.of('ana').locator('.stroke.kept').first().waitFor();
    await first.page.waitForTimeout(500);
    await first.finish();

    const slowDownShelf = () => {
      const open = CacheStorage.prototype.open;
      CacheStorage.prototype.open = async function (name) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        return open.call(this, name);
      };
    };
    const again = await Room.open('ana', '', context, slowDownShelf);
    await again.of('ana').getByRole('button', { name: 'The Happy Prince' }).last().click();
    await again.waitForPage('ana', 4);
    await again.of('ana').locator('.stroke.kept').first().waitFor();
    await again.finish();
    await context.close();
  });

  it('keeps the highlights from another tab with the same book', async () => {
    const context = await newContext();
    const old = await Room.open('ana', '', context);
    await old.openFreeBook('ana', 'The Happy Prince');
    await old.press('ana', 'ArrowRight', 3);
    await old.waitForPage('ana', 4);
    await old.page.waitForTimeout(600);
    const other = await Room.open('ana', '', context);
    await other.openFreeBook('ana', 'The Happy Prince');
    await other.waitForPage('ana', 4);
    await other.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await other.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await other.page.waitForTimeout(600);
    await other.finish();
    await old.press('ana', 'ArrowRight');
    await old.waitForPage('ana', 5);
    await old.press('ana', 'ArrowLeft');
    await old.waitForPage('ana', 4);
    await old.of('ana').locator('.stroke.kept').first().waitFor();
    await old.finish();
    await context.close();
  });

  it('never shares highlights from an earlier day', async () => {
    const context = await newContext();
    const alone = await Room.open('ana', '', context);
    await alone.openFreeBook('ana', 'The Happy Prince');
    await alone.press('ana', 'ArrowRight', 3);
    await alone.waitForPage('ana', 4);
    await alone.drag('ana', [0.15, 0.3], [0.5, 0.34]);
    await alone.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await alone.page.waitForTimeout(600);
    await alone.finish();

    const room = await Room.open('ana,minh', '', context);
    const countStrokes = (id: string) => room.of(id).locator('.stroke.kept').count();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 4);
    await room.of('ana').locator('.stroke.kept').first().waitFor();
    await room.join('yusuf');
    await room.waitForPage('yusuf', 4);
    await room.page.waitForTimeout(500);
    assert.equal((await room.sentMessages()).filter(({ type }) => type === 'marks').length, 0);
    // A highlight made while reading together is for everyone, also for people who join later.
    await room.drag('ana', [0.15, 0.6], [0.5, 0.64]);
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.join('priya');
    await room.of('priya').locator('.stroke.kept').first().waitFor();
    assert.equal(await countStrokes('priya'), await countStrokes('minh'));
    assert.ok((await countStrokes('ana')) > (await countStrokes('minh')));
    await room.finish();
    await context.close();
  });

  it('makes a bookmark with a finger, and takes it away again', async () => {
    const context = await newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('ana', 3);
    const ribbon = room.of('ana').locator('.panel:not([inert]) .ribbon');
    await ribbon.tap();
    await room.of('ana').locator('.panel:not([inert]) .ribbon[aria-pressed="true"]').waitFor();
    assert.equal(await room.of('ana').locator('.bars-off, .word-card').count(), 0);
    await room.page.waitForTimeout(600);
    await ribbon.tap();
    await room.of('ana').locator('.panel:not([inert]) .ribbon[aria-pressed="false"]').waitFor();
    await room.finish();
    await context.close();
  });
});
