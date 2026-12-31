import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newContext, picture, Room } from './helpers.ts';

describe('reading a page', { concurrency: 5 }, () => {
  it('keeps my own place when I join others on an earlier page', async () => {
    const context = await newContext();
    const alone = await Room.open('minh', '', context);
    await alone.openFreeBook('minh', 'The Happy Prince');
    await alone.press('minh', 'ArrowRight', 9);
    await alone.waitForPage('minh', 10);
    await alone.page.waitForTimeout(600);
    await alone.finish();

    const room = await Room.open('ana,minh', '', context);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.book-slot').getByText('Page 10 of').waitFor();
    await room.finish();
    await context.close();
  });

  it('keeps my own place when the reader looks at the end for a moment', async () => {
    const context = await newContext();
    const alone = await Room.open('minh', '', context);
    await alone.openFreeBook('minh', 'The Happy Prince');
    await alone.press('minh', 'ArrowRight', 9);
    await alone.waitForPage('minh', 10);
    await alone.page.waitForTimeout(600);
    await alone.finish();

    const room = await Room.open('ana,minh', '', context);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'End');
    await room.waitForPage('minh', 97);
    await room.page.waitForTimeout(600);
    await room.press('ana', 'Home');
    await room.waitForPage('minh', 1);
    await room.page.waitForTimeout(600);
    await room.of('minh').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.book-slot').getByText('Page 10 of').waitFor();
    await room.finish();
    await context.close();
  });

  it('takes any size that someone types, and keeps it for this book', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    const size = ana.getByLabel('Page size in percent');
    const width = () => room.paper('ana').evaluate((paper) => paper.clientWidth);
    const usualWidth = await width();
    await size.fill('137');
    await size.press('Enter');
    assert.ok(Math.abs((await width()) - usualWidth * 1.37) <= 2);
    await ana.getByRole('button', { name: 'Bigger' }).click();
    assert.equal(await size.inputValue(), '150');
    // The mouse is still over the button, and the wheel has to scroll the page anyway.
    const scrollTop = () => ana.locator('.panel:not([inert])').evaluate((panel) => panel.scrollTop);
    const before = await scrollTop();
    await room.page.mouse.wheel(0, 120);
    await room.page.waitForTimeout(300);
    assert.ok((await scrollTop()) > before);
    await size.fill('900');
    await size.press('Enter');
    assert.equal(await size.inputValue(), '400');
    await size.fill('80');
    await size.press('Enter');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);

    await ana.getByRole('button', { name: 'Back to the books' }).click();
    await room.openFreeBook('ana', 'Alice');
    assert.equal(await size.inputValue(), '100');
    await ana.getByRole('button', { name: 'Back to the books' }).click();
    await room.openFreeBook('ana', 'The Happy Prince');
    assert.equal(await size.inputValue(), '80');
    await room.finish();
  });

  it('makes the page larger with small steps on a trackpad, around the pointer', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('ana').locator(picture).waitFor();
    await room.settle('ana');
    const paper = room.paper('ana');
    const before = (await paper.boundingBox())!;
    const [x, y] = [before.x + before.width * 0.6, before.y + before.height * 0.4];
    await room.page.mouse.move(x, y);
    const frame = (await room.page.locator('iframe[name="ana"]').boundingBox())!;
    await room.of('ana').evaluate(
      ([clientX, clientY]) => {
        const target = document.elementFromPoint(clientX, clientY)!;
        const pinch = {
          deltaY: -2,
          ctrlKey: true,
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
        };
        for (let step = 0; step < 30; step += 1)
          target.dispatchEvent(new WheelEvent('wheel', pinch));
      },
      [x - frame.x, y - frame.y],
    );
    const after = (await paper.boundingBox())!;
    assert.ok(after.width > before.width * 1.5, `${before.width} to ${after.width}`);
    assert.ok(Math.abs((x - after.x) / after.width - 0.6) < 0.02);
    assert.ok(Math.abs((y - after.y) / after.height - 0.4) < 0.02);
    await room.finish();
  });

  it('keeps the meaning of a word open when the reader turns the page', async () => {
    const room = await Room.open('ana,minh');
    await room.page.route('**/*.wiktionary.org/**', (route) =>
      route.fulfill({
        json: {
          en: [
            {
              partOfSpeech: 'Noun',
              language: 'English',
              definitions: [{ definition: 'A tall stone post.' }],
            },
          ],
        },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await room.resizeFrame('minh', { width: 1180, height: 720 });
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 3);
    await room.waitForPage('minh', 4);
    // The words of a page are ready a moment after its picture.
    await room.settle('minh');
    const box = (await room.paper('minh').boundingBox())!;
    await room.page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4);
    const card = room.of('minh').locator('.word-card');
    await card.getByText('A tall stone post.').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Highlight for everyone' }).count(), 1);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 5);
    assert.equal(await card.count(), 1);
    // The word is out of view now, but the card must still fit when the window gets smaller.
    await room.resizeFrame('minh', { width: 1046, height: 375 });
    await room.settle('minh');
    const meaning = await card
      .getByText('A tall stone post.')
      .evaluate((element) => element.getBoundingClientRect().toJSON());
    assert.ok(meaning.right < 1046 && meaning.bottom < 375, JSON.stringify(meaning));
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 6);
    assert.equal(await card.count(), 0);
    await room.finish();
  });

  it('never says that a word is missing before it has looked', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await ana.getByRole('button', { name: 'Contents and search' }).click();
    await ana.evaluate(() => {
      const watch = () => {
        if (document.querySelector('.list .empty')?.textContent?.includes('not in this book'))
          (window as any).wasMissing = true;
        requestAnimationFrame(watch);
      };
      watch();
    });
    const search = ana.getByLabel('Search this book');
    await search.pressSequentially('swallow', { delay: 90 });
    await ana.locator('.list mark').first().waitFor();
    assert.equal(await ana.evaluate(() => (window as any).wasMissing), undefined);
    await search.fill('xylophone');
    await ana.getByText('“xylophone” is not in this book.').waitFor();
    await room.finish();
  });

  it('says why a book of pictures can’t be searched', async () => {
    const room = await Room.open('ana');
    await room.openFile('ana', 'scanned.pdf');
    await room.of('ana').getByRole('button', { name: 'Contents and search' }).click();
    await room.of('ana').getByLabel('Search this book').fill('river');
    await room.of('ana').getByText('The pages of this book are pictures').waitFor();
    await room.finish();
  });

  it('says so when a page is only a picture', async () => {
    const room = await Room.open('ana');
    await room.openFile('ana', 'scanned.pdf');
    await room.of('ana').locator(picture).waitFor();
    await room.of('ana').getByRole('button', { name: 'Text size and colours' }).click();
    await room.of('ana').getByRole('button', { name: 'Large text' }).click();
    await room.of('ana').getByText('This page is a picture').first().waitFor();
    await room.finish();
  });

  it('keeps the keyboard inside a question', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFile('ana', 'locked.pdf');
    const password = ana.getByLabel('Password of the PDF');
    for (const key of ['Tab', 'Shift+Tab']) {
      await password.focus();
      for (const _ of [1, 2, 3, 4]) {
        await room.page.keyboard.press(key);
        const isBehind = await ana.evaluate(() => Boolean(document.activeElement?.closest('main')));
        assert.equal(isBehind, false, `${key} reached the page behind the question`);
      }
    }
    await password.focus();
    await room.page.keyboard.press('Escape');
    await ana.getByText('This PDF is locked').waitFor({ state: 'detached' });
    await room.finish();
  });

  it('leaves the keyboard where the person went after closing a sheet', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const contents = room.of('ana').getByRole('button', { name: 'Contents and search' });
    await contents.click();
    await room.settle('ana');
    await room.page.keyboard.press('Escape');
    // Another frame stands in for the room's chat.
    await room.of('minh').evaluate(() => window.focus());
    await room.of('ana').locator('.sheet').waitFor({ state: 'detached' });
    await room.page.waitForTimeout(100);
    assert.equal(await room.of('minh').evaluate(() => document.hasFocus()), true);
    // A sheet that was opened with the keyboard gives the focus back to its button.
    await contents.press('Enter');
    await room.settle('ana');
    await room.page.keyboard.press('Escape');
    await room
      .of('ana')
      .waitForFunction(
        () => document.activeElement?.getAttribute('aria-label') === 'Contents and search',
      );
    await room.finish();
  });

  it('gives keys to the page as soon as a sheet closes', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await ana.getByRole('button', { name: 'Contents and search' }).click();
    await room.settle('ana');
    await ana.getByLabel('Search this book').click();
    await room.page.keyboard.press('Escape');
    // Two frames later the sheet is still sliding out.
    await ana.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await room.page.keyboard.press('ArrowRight');
    await room.waitForPage('ana', 2);
    await room.finish();
  });

  it('stays on the page for keys behind a list and for a click on the page number', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    await room.of('ana').locator('.rail-count').click();
    await room.of('ana').getByRole('button', { name: 'Contents' }).click();
    await room.of('ana').locator('.sheet').waitFor();
    await room.press('ana', 'End');
    await room.press('ana', 'ArrowRight');
    await room.page.waitForTimeout(500);
    await room.waitForPage('ana', 3);
    await room.waitForPage('minh', 3);
    await room.finish();
  });
});
