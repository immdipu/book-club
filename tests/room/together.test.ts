import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newContext, picture, Room } from './helpers.ts';

describe('reading together', { concurrency: 5 }, () => {
  it('lets a follower look around and go back to the reader', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    for (const _ of [1, 2, 3]) await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 4);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.of('minh').locator('.turn-bar').getByText('On page 2').waitFor();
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

  it('starts a newcomer on the room’s page, and never moves the room to theirs', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.clickInPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.press('minh', 'ArrowRight', 11);
    await room.waitForPage('yusuf', 12);
    // Ana opened the book and Minh reads. Both leave, so the turn belongs to nobody.
    await room.leave('ana');
    await room.leave('minh');
    await room.join('leo');
    await room.of('yusuf').getByText('Nobody is reading aloud').waitFor();
    await room.waitForPage('leo', 12);
    await room.waitForPage('yusuf', 12);
    await room.of('leo').getByRole('button', { name: 'I’ll read' }).click();
    await room.press('leo', 'ArrowRight');
    await room.waitForPage('yusuf', 13);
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

  it('brings people back to where they were when their app starts again', async () => {
    const room = await Room.open('ana,minh,yusuf,priya', '&size=phone');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.waitForPage(id, 1);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.clickInPeople('priya', 'Read alone');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    // Free4Talk restarts the app of a guest who looks at someone's camera.
    for (const id of ['minh', 'priya', 'yusuf']) await room.leave(id);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    const before = (await room.sentMessages()).length;
    for (const id of ['minh', 'priya', 'yusuf']) await room.join(id);
    await room.waitForPage('yusuf', 2);
    await room.page.waitForTimeout(500);
    // The table contains all chapters, so it should not be sent again and again.
    const tables = (await room.sentMessages())
      .slice(before)
      .filter(({ from, to, type }) => from === 'ana' && to === 'yusuf' && type === 'table');
    assert.ok(tables.length <= 4, `Ana sent the table ${tables.length} times to Yusuf`);
    await room.of('yusuf').getByRole('button', { name: 'Waiting' }).waitFor();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    for (const id of ['minh', 'priya']) {
      await room.of(id).getByRole('button', { name: 'Read with the room' }).waitFor();
      assert.equal(await room.of(id).locator('.rail').count(), 0, `${id} chose to be elsewhere`);
    }
    // A request to read counts for one book only.
    await room.replaceBook('ana', 'two-columns.pdf');
    await room.of('yusuf').locator(picture).waitFor();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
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
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    await setOnline(false);
    await room.passTurn('ana');
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.page.waitForTimeout(300);
    await setOnline(true);
    await room.press('yusuf', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.finish();
  });

  it('goes on from the same page when the reader drops out and returns', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 6);
    await room.waitForPage('yusuf', 7);
    await room.leave('ana');
    await room.of('minh').getByText('Nobody is reading aloud').waitFor();
    await room.join('ana');
    await room.waitForPage('ana', 7);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.waitForPage('minh', 7);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 8);
    await room.finish();
  });

  it('goes on when the person who opened the PDF leaves and comes back', async () => {
    const context = await newContext();
    const room = await Room.open('ana,minh,yusuf', '&size=phone', context);
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.page.waitForTimeout(1200);
    await room.leave('ana');
    await room.of('minh').getByText('left with the book').waitFor();
    assert.equal(await room.of('minh').locator(picture).count(), 1, 'the page stays readable');
    // Leo joins while Ana is away, and asks for pages before her PDF is open again.
    await room.join('leo');
    await room.of('leo').getByRole('heading', { level: 1 }).waitFor();
    await room.page.waitForTimeout(500);
    await room.join('ana');
    await room.of('ana').locator(picture).waitFor();
    await room.of('leo').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 3);
    await room.waitForPage('minh', 3);
    await room.of('minh').locator(picture).waitFor();
    await room.finish();
    await context.close();
  });

  it('goes on from the page of whoever read on alone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByText('Nobody is reading aloud').waitFor();
    await room.press('minh', 'ArrowRight', 5);
    await room.press('yusuf', 'ArrowRight', 2);
    await room.waitForPage('yusuf', 3);
    await room
      .of('yusuf')
      .getByRole('button', { name: 'Go to page 6, where this person is' })
      .waitFor();
    await room.leave('yusuf');
    await room.of('minh').locator('.turn-bar').waitFor({ state: 'detached' });
    await room.press('minh', 'ArrowRight', 2);
    await room.waitForPage('minh', 8);
    await room.join('ana');
    await room.waitForPage('ana', 8);
    await room.waitForPage('minh', 8);
    await room.finish();
  });

  it('starts from the page of whoever reads on alone, also when somebody else is at the shelf', async () => {
    const room = await Room.open('ana,yusuf,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    await room.of('yusuf').getByRole('button', { name: 'Back to the books' }).click();
    await room.leave('ana');
    await room.press('minh', 'ArrowRight', 5);
    await room.waitForPage('minh', 6);
    await room.of('yusuf').getByRole('button', { name: 'Read with the room' }).click();
    await room.waitForPage('yusuf', 6);
    await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.waitForPage('minh', 6);
    await room.finish();
  });

  it('lets one person read a free book alone and come back, without stopping the others', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.clickInPeople('ana', 'Read alone');
    await room.of('minh').getByText('It’s your turn to read').waitFor();
    await room.press('minh', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    await room.waitForPage('ana', 1);
    // Undo brings Ana back with her turn. First she has to hear which page Minh is on.
    await room.page.waitForTimeout(500);
    await room
      .of('ana')
      .locator('.notice', { hasText: 'You read alone now.' })
      .getByRole('button', { name: 'Undo' })
      .click();
    await room.waitForPage('ana', 3);
    await room.of('ana').getByRole('button', { name: 'Pass the turn' }).waitFor();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.clickInPeople('ana', 'Read alone');
    await room
      .of('minh')
      .getByRole('button', { name: 'Ask to read' })
      .waitFor({ state: 'detached' });
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 4);
    await room.waitForPage('ana', 3);
    await room.clickInPeople('ana', 'Read with the room');
    await room.waitForPage('ana', 4);
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('ana', 5);
    await room.finish();
  });

  it('lets my own book take the place of a PDF whose owner is gone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFile('ana', 'two-columns.pdf');
    await room.of('minh').locator(picture).waitFor();
    await room.of('yusuf').locator(picture).waitFor();
    await room.dropFile('yusuf', 'arabic.pdf');
    await room.of('yusuf').getByRole('button', { name: 'Only for me' }).click();
    await room.leave('ana');
    await room.of('minh').getByText('left with the book').waitFor();
    await room.clickInPeople('yusuf', 'Read together');
    await room.waitForTitle('minh', await room.title('yusuf'));
    await room.of('minh').locator(picture).waitFor();
    await room.finish();
  });

  it('agrees on one book when two people open one in the same moment', async () => {
    const room = await Room.open('ana,minh', '&delay=300');
    await Promise.all([
      room.openFreeBook('ana', 'The Happy Prince'),
      room.openFreeBook('minh', 'Aesop’s Fables'),
    ]);
    await room.page.waitForTimeout(2500);
    const titles = await Promise.all(
      ['ana', 'minh'].map((id) => room.of(id).locator('.top-bar h1').textContent()),
    );
    assert.equal(titles[0], titles[1]);
    await room.press('ana', 'ArrowRight');
    await room.finish();
  });

  it('keeps everyone in one book when two people act at the same moment', async () => {
    // Two guests, the later name first. Then the host against a guest with an earlier name.
    for (const [people, first, second, pause] of [
      ['ana,minh,yusuf,priya', 'yusuf', 'minh', 30],
      ['yusuf,minh,ana', 'yusuf', 'minh', 0],
    ] as const) {
      // Slow enough that the second person has not heard of the first book, even on a busy computer.
      const room = await Room.open(people, '&delay=900');
      await room.settle('minh');
      await room.clickNow(first, '.shelf button', 'The Happy Prince');
      await room.page.waitForTimeout(pause);
      await room.clickNow(second, '.shelf button', 'Aesop');
      await room.waitForSameBook();
      if (pause === 0) {
        assert.equal(await room.title('minh'), 'The Happy Prince', 'the host comes first');
      }
      await room.finish();
    }

    // The host opens a book while the reader passes the turn.
    const room = await Room.open('yusuf,minh,priya');
    await room.openFreeBook('minh', 'The Happy Prince');
    await room.waitForPage('priya', 1);
    await room.of('priya').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('minh').getByText('Wants to read next').waitFor();
    await room.dropFile('yusuf', 'two-columns.pdf');
    await room.of('yusuf').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.page.waitForTimeout(800);
    await Promise.all([
      room.clickNow('yusuf', 'button', 'For everyone'),
      room.clickNow('minh', 'button', 'Pass the turn'),
    ]);
    await room.waitForSameBook();
    assert.notEqual(await room.title('minh'), 'The Happy Prince');
    await room.finish();
  });

  it('brings two friends together who opened books at the same moment without a host', async () => {
    const room = await Room.open('ana,minh,yusuf', '&delay=300');
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    await room.leave('ana');
    // When Minh is back, Yusuf has not heard yet that Minh is in the old book again.
    await room.of('yusuf').getByRole('button', { name: 'Back to the books' }).click();
    await room.leave('minh');
    await room.join('minh');
    await room.clickNow('yusuf', '.shelf button', 'Aesop');
    await room.waitForSameBook();
    await room.finish();
  });

  it('says who opened another book while my own question was open', async () => {
    const room = await Room.open('ana,leo,minh');
    await room.openFreeBook('leo', 'The Happy Prince');
    await room.waitForPage('ana', 1);
    await room.dropFile('ana', 'two-columns.pdf');
    await room.of('ana').getByRole('button', { name: 'For everyone' }).waitFor();
    await room.replaceBook('leo', 'languages.pdf');
    await room.of('ana').locator('.notice').getByText('opened another book').waitFor();
    await room.waitForTitle('ana', await room.title('leo'));
    await room.finish();
  });
});
