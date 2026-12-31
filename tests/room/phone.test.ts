import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { newContext, Room } from './helpers.ts';

describe('phones and small windows', { concurrency: 5 }, () => {
  it('gives a tap close under the slider to the page', async () => {
    const context = await newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    await room.resizeFrame('ana', { height: 330 });
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('ana', 3);
    const box = (await room.of('ana').locator('.rail-touch').boundingBox())!;
    await room.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height + 9);
    await room.page.waitForTimeout(600);
    await room.waitForPage('ana', 3);
    await room.finish();
    await context.close();
  });

  it('puts the keyboard away with the first tap, and looks up a word with the next', async () => {
    const context = await newContext({ hasTouch: true });
    const room = await Room.open('ana', '', context);
    const ana = room.of('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('ana', 3);
    const size = ana.getByLabel('Page size in percent');
    await size.tap();
    await size.pressSequentially('90');
    const paper = (await room.paper('ana').boundingBox())!;
    const tapWords = () =>
      room.page.touchscreen.tap(paper.x + paper.width * 0.4, paper.y + paper.height * 0.4);
    await tapWords();
    await room.page.waitForTimeout(400);
    assert.equal(await size.evaluate((field) => field === document.activeElement), false);
    assert.equal(await size.inputValue(), '90');
    assert.equal(await ana.locator('.word-card, .bars-off').count(), 0);
    await tapWords();
    await ana.locator('.word-card').waitFor();
    await room.finish();
    await context.close();
  });

  it('moves the word card out of the way when the phone is turned', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('ana', 3);
    await room.settle('ana');
    const box = (await room.paper('ana').boundingBox())!;
    await room.page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
    const card = room.of('ana').locator('.word-card');
    await card.waitFor();
    await room.resizeFrame('ana', { width: 700, height: 390 });
    await room.of('ana').locator('.word-card.beside').waitFor();
    await room.settle('ana');
    const cardBox = (await card.boundingBox())!;
    const wordBox = (await room.of('ana').locator('.asked-word').boundingBox())!;
    assert.ok(
      cardBox.x > wordBox.x + wordBox.width || cardBox.x + cardBox.width < wordBox.x,
      JSON.stringify({ cardBox, wordBox }),
    );

    // A wider window moves the page, and the card has to move with it.
    for (const width of [1180, 1400]) {
      await room.resizeFrame('ana', { width, height: 720 });
      await room.settle('ana');
      const cardBox = (await card.boundingBox())!;
      const paperBox = (await room.paper('ana').boundingBox())!;
      assert.ok(
        cardBox.x > paperBox.x + paperBox.width,
        JSON.stringify({ width, cardBox, paperBox }),
      );
    }
    await room.finish();
  });

  it('does not find the letters too small after the small window', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.toggleMinimized('minh');
    await room.of('minh').locator('.app.minimized').waitFor();
    await room.press('ana', 'ArrowRight', 8);
    await room.waitForPage('ana', 9);
    await room.page.waitForTimeout(700);
    await room.toggleMinimized('minh');
    await room.waitForPage('minh', 9);
    await room.page.waitForTimeout(500);
    assert.equal(await room.of('minh').getByText('Too small to read?').count(), 0);
    await room.finish();
  });

  it('keeps the same lines in sight after the small window and after a zoom of the room', async () => {
    const room = await Room.open('ana');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.press('ana', 'ArrowRight', 8);
    await room.waitForPage('ana', 9);
    const ana = room.of('ana');
    const resize = async (width: number, height: number) => {
      await room.resizeFrame('ana', { width, height });
      await room.page.waitForTimeout(500);
    };
    const scrollTop = () =>
      ana.locator('.panel:not([inert])').evaluate((panel) => Math.round(panel.scrollTop));
    await resize(393, 330);
    // The end of the page is the hardest case, because a taller window cannot scroll that far.
    await ana.locator('.panel:not([inert])').evaluate((panel) => panel.scrollTo(0, 1e6));
    await room.page.waitForTimeout(200);
    const before = await scrollTop();
    assert.ok(before > 200);
    await resize(390, 700);
    assert.ok((await scrollTop()) < before);
    await resize(393, 330);
    assert.equal(await scrollTop(), before);
    await room.toggleMinimized('ana');
    await room.page.waitForTimeout(500);
    await room.toggleMinimized('ana');
    await resize(393, 330);
    assert.equal(await scrollTop(), before);
    await room.finish();
  });

  it('gives someone who follows a reader no tip that leads away from the page', async () => {
    const context = await newContext({ hasTouch: true });
    const room = await Room.open('ana,minh', '', context);
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 8);
    await room.waitForPage('minh', 9);
    await room.of('minh').getByText('Tap any word to see what it means').waitFor();
    await room.finish();
    await context.close();
  });
});
