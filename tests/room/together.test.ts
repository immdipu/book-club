import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { picture, Room } from './helpers.ts';

describe('reading together', { concurrency: 5 }, () => {
  it('lets a follower look around and go back to the reader', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    for (const _ of [1, 2, 3]) await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 4);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.of('minh').locator('.control-bar').getByText('On page 2').waitFor();
    await room.waitForPage('minh', 4);
    await room.of('minh').getByRole('button', { name: 'Go there' }).click();
    await room.waitForPage('minh', 2);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 3);
    await room.finish();
  });

  it('follows the reader again after coming back to their page by hand', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.press('minh', 'ArrowLeft');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.finish();
  });

  it('stays on my page when someone points at a line on the next one', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Text size and colours' }).click();
    await room.of('minh').getByRole('button', { name: 'Large text' }).click();
    await room.press('minh', 'Escape');
    for (const _ of [1, 2, 3, 4]) await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 5);
    await room.press('minh', 'ArrowLeft');
    await room.waitForPage('minh', 4);
    // The drag starts in the margin, just beside the first word.
    await room.drag('ana', [0.05, 0.5], [0.6, 0.54]);
    await room.of('minh').locator('.flow-face').waitFor({ state: 'attached' });
    await room.page.waitForTimeout(700);
    await room.waitForPage('minh', 4);
    await room.finish();
  });

  it('shows the face of someone on another page, and leaves followers with the reader', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=150');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.press('minh', 'ArrowRight', 5);
    const faces = room.of('ana').locator('.rail-face:not(.away)');
    await faces.first().waitFor();
    // Minh reads ahead, so Ana sees one face. Yusuf follows her, so his must never show up.
    await room.of('ana').evaluate(() => {
      const watch = () => {
        const count = document.querySelectorAll('.rail-face:not(.away)').length;
        (window as any).mostFaces = Math.max((window as any).mostFaces ?? 0, count);
        requestAnimationFrame(watch);
      };
      watch();
    });
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('yusuf', 2);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('yusuf', 3);
    assert.equal(await room.of('ana').evaluate(() => (window as any).mostFaces), 1);
    await room.finish();
  });

  it('rests exactly on a page when pages turn quickly', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const places = await room.of('ana').evaluate(async () => {
      const wait = (milliseconds: number) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds));
      const press = (key: string) =>
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const strip = document.querySelector('.strip')!;
      const found: number[] = [];
      for (const pause of [60, 75, 90, 105]) {
        press('Home');
        await wait(350);
        press('ArrowRight');
        await wait(pause + 40);
        press('ArrowRight');
        await wait(pause);
        press('ArrowRight');
        await wait(400);
        found.push(strip.scrollLeft / strip.clientWidth);
      }
      return found;
    });
    assert.deepEqual(
      places,
      places.map(() => 3),
    );
    await room.waitForPage('minh', 4);
    await room.finish();
  });

  it('starts a newcomer on the page to which someone with control took the room', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.giveControl('ana', 0);
    await room.of('minh').getByText('You have control now').waitFor();
    await room.press('minh', 'ArrowRight', 11);
    await room.waitForPage('ana', 12);
    await room.join('yusuf');
    await room.waitForPage('yusuf', 12);
    await room.waitForPage('ana', 12);
    await room.finish();
  });

  it('gives a late joiner the page and the highlights at once', async () => {
    const room = await Room.open('ana,minh');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.drag('ana', [0.12, 0.2], [0.4, 0.24]);
    await room.of('minh').locator('.stroke.live').first().waitFor();
    await room.of('ana').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.join('yusuf');
    await room.waitForPage('yusuf', 2);
    await room.of('yusuf').locator('.stroke.kept').first().waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.finish();
  });

  it('gives people everything back when Free4Talk restarts their app', async () => {
    const room = await Room.open('ana,minh');
    // Minh only has the pages that Ana sends.
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.drag('minh', [0.12, 0.2], [0.4, 0.24]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.giveControl('ana', 0);
    await room.of('minh').getByText('You have control now').waitFor();
    await room.page.waitForTimeout(500);
    await room.leave('minh');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.press('ana', 'ArrowLeft');
    await room.join('minh');
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    await room.of('minh').getByText('You have control').waitFor();
    assert.equal(await room.of('ana').locator('.stroke.kept').count(), 0);
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.finish();
  });

  it('turns the page for everyone, also when the news about control comes later', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const table = await room.watchTable();
    // Messages from two people can arrive in any order.
    await room.page.evaluate(() => ((window as any).room.people.get('minh').ready = false));
    await room.giveControl('ana', 1);
    await room.of('yusuf').getByText('You have control now').waitFor();
    await room.page.evaluate(() => ((window as any).room.people.get('minh').ready = true));
    const news = await table();
    const place = { page: 1, number: news.place.number + 1 };
    await room.sendAs('yusuf', 'minh', { type: 'page', book: news.book.id, place });
    await room.sendAs('ana', 'minh', { type: 'table', table: news });
    await room.waitForPage('minh', 2);
    await room.finish();
  });

  it('catches up after a short break of the line', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const setOnline = (isOnline: boolean) =>
      room.page.evaluate(
        (isOnline) => ((window as any).room.people.get('minh').ready = isOnline),
        isOnline,
      );
    await setOnline(false);
    await room.giveControl('ana', 1);
    await room.of('yusuf').getByText('You have control now').waitFor();
    await setOnline(true);
    await room.press('yusuf', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.finish();
  });
});
