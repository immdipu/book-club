// The owner has control and can give it to others. Everyone else can view.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Room } from './helpers.ts';

const title = 'The Happy Prince';

describe('view and control', () => {
  it('opens the owner’s book for everyone, and lets nobody else open or close one', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.of('minh').getByText('is choosing a book').waitFor();
    assert.equal(await room.of('minh').getByRole('button', { name: 'Open a PDF' }).count(), 0);
    await room.dropFile('minh', 'two-columns.pdf');

    await room.openFreeBook('ana', title);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    assert.equal(
      await room.of('minh').getByRole('button', { name: 'Back to the books' }).count(),
      0,
    );

    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    for (const id of ['minh', 'yusuf']) await room.of(id).getByText('is choosing a book').waitFor();
    await room.finish();
  });

  it('closes the book for everyone when the owner leaves, and opens it when they are back', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', title);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    await room.giveControl('ana', 0);
    await room.leave('ana');
    for (const id of ['minh', 'yusuf']) {
      await room.of(id).getByText('The person who shared the book has left.').waitFor();
      assert.equal(await room.of(id).locator('.rail').count(), 0);
    }
    await room.join('ana', 'OWNER');
    await room.openFreeBook('ana', title);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    await room.finish();
  });

  it('keeps what someone does who can only view on their own screen', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', title);
    await room.waitForTitle('minh', title);
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);

    await room.drag('minh', [0.3, 0.4], [0.7, 0.4]);
    const bar = room.of('minh').getByRole('toolbar', { name: 'Highlighted words' });
    assert.equal(await bar.getByRole('button').count(), 2, 'only Keep and Remove');
    await bar.getByRole('button', { name: 'Keep highlight' }).click();
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    assert.equal(await room.of('minh').getByRole('button', { name: 'Listen together' }).count(), 0);

    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 4);
    await room.waitForPage('ana', 3);
    assert.equal(await room.of('ana').locator('.stroke').count(), 0);
    await room.of('minh').getByRole('button', { name: 'Go there' }).click();
    await room.waitForPage('minh', 3);
    await room.finish();
  });

  it('gives control to someone who asks, and takes it back', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', title);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    // This one is Minh's own, before and after they get control.
    await room.drag('minh', [0.3, 0.4], [0.7, 0.4]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();

    await room.of('minh').getByRole('button', { name: 'Ask for control' }).click();
    await room.of('ana').getByText('Asks for control').waitFor();
    await room.of('ana').getByRole('button', { name: 'Give control' }).click();
    await room.of('minh').getByText('You have control now').waitFor();
    assert.equal(await room.of('ana').locator('.stroke').count(), 0);

    await room.press('minh', 'ArrowRight');
    for (const id of ['ana', 'yusuf']) await room.waitForPage(id, 4);
    await room.drag('minh', [0.3, 0.5], [0.7, 0.5]);
    await room.of('minh').getByRole('button', { name: 'Keep highlight' }).click();
    for (const id of ['ana', 'yusuf']) await room.of(id).locator('.stroke.kept').first().waitFor();

    await room.openPeople('ana');
    const row = room.of('ana').locator('.people li').first();
    await row.getByRole('button', { name: 'View' }).click();
    await room.of('minh').getByText('You can only view now').waitFor();
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('minh', 5);
    await room.waitForPage('yusuf', 4);
    // What was shared stays.
    await room.of('yusuf').locator('.stroke.kept').first().waitFor();
    await room.finish();
  });

  it('closes the bar with a swipe or the cross, and asks for control in the list of people', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', title);
    const bar = room.of('minh').locator('.control-bar');
    const swipe = async (distance: number) => {
      const box = (await bar.boundingBox())!;
      const [x, y] = [box.x + box.width * 0.8, box.y + box.height / 2];
      await room.page.mouse.move(x, y);
      await room.page.mouse.down();
      await room.page.mouse.move(x + box.width * distance, y, { steps: 5 });
      // Slow enough not to count as a flick.
      await room.page.waitForTimeout(400);
      await room.page.mouse.up();
      await room.settle('minh');
    };
    await bar.waitFor();
    await swipe(-0.2);
    // It came back, and the button under the finger was not pressed.
    await bar.getByRole('button', { name: 'Ask for control' }).waitFor();
    await swipe(-0.6);
    await bar.waitFor({ state: 'detached' });
    await room.of('yusuf').locator('.control-bar').getByRole('button', { name: 'Close' }).click();
    await room.of('yusuf').locator('.control-bar').waitFor({ state: 'detached' });

    await room.openPeople('minh');
    await room.of('minh').getByRole('button', { name: 'Ask for control' }).click();
    await room.of('ana').getByRole('button', { name: 'Give control' }).click();
    await room.of('minh').getByText('You have control', { exact: true }).waitFor();
    await room.finish();
  });

  it('says “not now” to someone who asks', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', title);
    await room.of('minh').getByRole('button', { name: 'Ask for control' }).click();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.of('minh').getByText('said “not now”').waitFor();
    await room.of('minh').getByRole('button', { name: 'Ask for control' }).waitFor();
    await room.finish();
  });

  it('ignores messages from someone without control, whatever their app sends', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const readTable = await room.watchTable();
    await room.openFreeBook('ana', title);
    for (const id of ['minh', 'yusuf']) await room.waitForTitle(id, title);
    const table = await readTable();
    const book = table.book.id;
    const mark = { id: 'x', page: 0, from: 1, to: 3, by: null, text: 'x' };
    const forged = [
      { type: 'table', table: { ...table, version: table.version + 9, control: ['yusuf'] } },
      { type: 'table', table: { ...table, version: table.version + 9, book: null } },
      { type: 'page', book, place: { page: 9, number: 99 } },
      { type: 'marks', book, marks: [mark] },
      { type: 'voice', book, voice: { page: 0, from: 1, to: 5, speed: 1 } },
    ];
    for (const message of forged) await room.sendAs('yusuf', 'ana|minh', message);
    await room.page.waitForTimeout(500);
    for (const id of ['ana', 'minh']) {
      await room.waitForTitle(id, title);
      await room.waitForPage(id, 1);
      assert.equal(await room.of(id).locator('.stroke').count(), 0);
    }
    await room.finish();
  });
});
