import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Room } from './helpers.ts';

describe('messages that the app would never send', { concurrency: 5 }, () => {
  it('does not believe a book, a holder or an answer from someone who may not decide', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    const now = await table();
    const later = (change: object) => ({
      type: 'table',
      table: { ...now, turn: now.turn + 5, ...change },
    });
    await room.sendAs('yusuf', 'ana|minh', later({ book: null }));
    await room.sendAs('yusuf', 'ana|minh', later({ holder: 'yusuf', reader: 'yusuf' }));
    await room.sendAs(
      'yusuf',
      'ana|minh',
      later({
        book: { ...now.book, id: 'other', free: 'aesop', key: 'free:aesop', title: 'Other' },
      }),
    );
    // Minh asks for another book, and only Ana can answer.
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).click();
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.sendAs('yusuf', 'minh', later({ turn: now.turn + 1, reader: 'yusuf' }));
    await room.sendAs('yusuf', 'minh', { type: 'answer', yes: true });
    // Nor can the same book id get other contents, or a page past its end.
    const { book } = now;
    await room.sendAs(
      'yusuf',
      'ana|minh',
      later({
        turn: now.turn + 1,
        book: { ...book, free: 'aesop', key: 'free:aesop', title: 'Rude' },
        page: 19999,
      }),
    );
    await room.page.waitForTimeout(2500);
    assert.equal(await room.title('ana'), 'The Happy Prince');
    assert.equal(await room.of('ana').locator('.turn-bar').getByText('Wants to open').count(), 1);
    await room.of('minh').getByText('Waiting for an answer').waitFor();
    await room.of('ana').getByRole('button', { name: 'Not now' }).click();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('yusuf', 2);
    await room.finish();
  });

  it('believes news about a turn, a book or a block only from those who may decide it', async () => {
    const room = await Room.open('ana,minh,yusuf,priya');
    const table = await room.watchTable();
    // No book is open yet. The block that Yusuf sends must not become Ana's own.
    const empty = {
      turn: 1,
      book: null,
      holder: 'yusuf',
      reader: 'yusuf',
      page: 0,
      blocked: { minh: null },
    };
    await room.sendAs('yusuf', 'ana', { type: 'table', table: empty });
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.waitForPage(id, 1);
    let now = await table();
    const send = (to: string, change: object) =>
      room.sendAs('yusuf', to, { type: 'table', table: { ...now, ...change } });
    const other = { ...now.book, id: 'other', free: 'aesop', key: 'free:aesop', title: 'Other' };
    // Another book in Ana's name.
    await send('ana|minh|priya', { turn: now.turn, book: other });
    // Turns and blocks that are not up to Yusuf, to everybody or to one person alone.
    await send('minh|priya', { turn: now.turn + 1, reader: 'minh' });
    await send('ana', { turn: now.turn + 2, reader: 'yusuf' });
    await send('minh', { blocked: { minh: null, priya: null } });
    await send('minh', { turn: now.turn + 3, blocked: { minh: null } });
    await room.page.waitForTimeout(1500);
    await room.press('ana', 'ArrowRight');
    for (const id of ['minh', 'priya']) await room.waitForPage(id, 2);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    for (const id of ['minh', 'priya'])
      await room.of(id).getByRole('button', { name: 'Ask to read' }).waitFor();
    // The same turn number with an earlier name, then a flood of tables with a higher number.
    await room.clickInPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    now = await table();
    await send('ana|priya', { reader: 'ana' });
    const flood = setInterval(
      () => void send('ana|minh|priya', { turn: now.turn + 1 }).catch(() => clearInterval(flood)),
      60,
    );
    await room.press('ana', 'Escape');
    await room.of('ana').locator('.turn-bar').getByRole('button', { name: 'I’ll read' }).click();
    await room.page.waitForTimeout(700);
    clearInterval(flood);
    await room.press('ana', 'ArrowRight');
    for (const id of ['minh', 'priya']) await room.waitForPage(id, 3);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    assert.equal(await room.of('minh').locator('.turn-bar.mine').count(), 0);
    await room.finish();
  });

  it('keeps the turn with whoever reads when the host is gone', async () => {
    const room = await Room.open('ana,minh,yusuf,priya');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf', 'priya']) await room.waitForPage(id, 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    const now = await table();
    const forged = { ...now, reader: 'yusuf', turn: now.turn + 1 };
    await room.sendAs('yusuf', 'minh|priya', { type: 'table', table: forged });
    await room.sendAs('yusuf', 'minh|priya', {
      type: 'table',
      table: { ...forged, turn: now.turn + 2, blocked: { minh: 'yusuf', priya: 'yusuf' } },
    });
    await room.page.waitForTimeout(600);
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.of('priya').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.finish();
  });

  it('brings back someone who thinks that they have the turn', async () => {
    const room = await Room.open('ana,minh');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    const now = await table();
    await room.sendAs('minh', 'ana', {
      type: 'table',
      table: { ...now, turn: now.turn + 3, reader: 'minh' },
    });
    await room.page.waitForTimeout(3000);
    const later = await table();
    assert.deepEqual([later.turn, later.reader], [now.turn + 4, 'ana']);
    await room.finish();
  });

  it('counts a yes only for a book of whoever asked, and only until the next book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    const now = await table();
    const book = {
      ...now.book,
      id: 'story',
      free: 'wizard',
      key: 'free:wizard',
      title: 'A nice story',
    };
    const here = {
      book: now.book.id,
      page: 0,
      following: true,
      handUp: false,
      offer: 'A nice story',
      away: false,
      ink: 3,
      turn: now.turn,
      reader: 'ana',
    };
    await room.sendAs('yusuf', 'ana', { type: 'here', here });
    await room.of('ana').getByText('Wants to open A nice story').waitFor();
    await room.of('ana').locator('.turn-bar button.quiet:enabled').waitFor();
    // The title changes just before the tap, so the button is disabled for a moment.
    await room.sendAs('yusuf', 'ana', { type: 'here', here: { ...here, offer: 'Something rude' } });
    const button = await room.of('ana').waitForFunction(() => {
      if (!document.querySelector('.turn-bar')?.textContent?.includes('Something rude')) {
        return null;
      }
      const button = document.querySelector<HTMLButtonElement>('.turn-bar button.quiet')!;
      return { wasDisabled: button.disabled };
    });
    assert.deepEqual(await button.jsonValue(), { wasDisabled: true });
    await room.of('ana').getByRole('button', { name: 'Open it' }).click();
    // Ana said yes to Yusuf, so he cannot open the book in Minh's name.
    await room.sendAs('yusuf', 'ana|minh', {
      type: 'table',
      table: { ...now, book, holder: 'minh', reader: 'minh', turn: now.turn + 2 },
    });
    await room.page.waitForTimeout(400);
    assert.equal(await room.title('ana'), 'The Happy Prince');
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('ana').getByRole('button', { name: 'Aesop’s Fables' }).click();
    await room.of('ana').getByRole('button', { name: 'For everyone' }).click();
    await room.waitForTitle('minh', 'Aesop');
    const later = await table();
    await room.sendAs('yusuf', 'ana|minh', {
      type: 'table',
      table: { ...later, book, holder: 'yusuf', reader: 'yusuf', turn: later.turn + 2 },
    });
    await room.page.waitForTimeout(600);
    for (const id of ['ana', 'minh']) await room.waitForTitle(id, 'Aesop');
    await room.finish();
  });

  it('brings back somebody who was sent far ahead in two steps', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    const now = await table();
    const ahead = (turn: number, blocked = {}) => ({
      type: 'table',
      table: { ...now, turn: now.turn + turn, reader: 'minh', blocked },
    });
    await room.sendAs('minh', 'yusuf', ahead(1e6));
    await room.sendAs('minh', 'yusuf', ahead(1.9e6, { yusuf: null }));
    await room.page.waitForTimeout(300);
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('yusuf', 2);
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.finish();
  });

  it('goes on after someone sent the highest number before there was a book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = {
      turn: 1e15,
      book: null,
      holder: 'yusuf',
      reader: 'yusuf',
      page: 0,
      blocked: {},
    };
    await room.sendAs('yusuf', 'ana|minh', { type: 'table', table });
    await room.page.waitForTimeout(300);
    await room.leave('yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.finish();
  });

  it('goes on after someone sent the highest number there is', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    for (const turn of [1e9, 1e15])
      await room.sendAs('yusuf', 'ana|minh', {
        type: 'table',
        table: { ...(await table()), turn, book: null },
      });
    await room.page.waitForTimeout(300);
    await room.leave('yusuf');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.finish();
  });

  it('gives long answers only a few times to someone who says hello all the time', async () => {
    const room = await Room.open('ana,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    const answers = async () =>
      (await room.sentMessages()).filter(({ from, to }) => from === 'ana' && to === 'yusuf').length;
    const before = await answers();
    for (let count = 0; count < 40; count += 1) {
      await room.sendAs('yusuf', 'ana', { type: 'hello' });
    }
    await room.page.waitForTimeout(400);
    assert.ok((await answers()) - before < 20);
    await room.finish();
  });

  it('has room for everybody’s highlights, whatever one person sends', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    for (const id of ['minh', 'yusuf']) await room.waitForPage(id, 1);
    await room.press('ana', 'ArrowRight', 3);
    await room.waitForPage('minh', 4);
    const { book } = await table();
    const send = (from: string, marks: object[]) =>
      room.sendAs(from, 'ana', { type: 'marks', book: book.id, marks });
    const junk = (name: string, page: number) =>
      Array.from({ length: 500 }, (_, index) => ({
        id: `${name}${index}`,
        page,
        from: 0,
        to: 0,
        by: null,
        text: '',
      }));
    await send('yusuf', junk('nowhere', 19_000));
    await send('yusuf', junk('here', 3));
    // Yusuf uses the id of Minh's highlight before Minh does.
    await send('yusuf', [{ id: 'same', page: 0, from: 0, to: 0, by: null, text: '' }]);
    await send('minh', [{ id: 'same', page: 3, from: 20, to: 21, by: 'minh', text: 'words' }]);
    await room.page.waitForTimeout(500);
    const kept = await room.of('ana').locator('.stroke.kept').count();
    assert.ok(kept > 150 && kept <= 152, `${kept} on the page`);
    await room.finish();
  });

  it('does not believe a highlight in somebody else’s name', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.press('ana', 'ArrowRight', 3);
    await room.waitForPage('minh', 4);
    const { book } = await table();
    const mark = { page: 3, from: 0, to: 1, text: 'x' };
    await room.sendAs('yusuf', 'minh', {
      type: 'marks',
      book: book.id,
      marks: [{ ...mark, id: 'forged', by: 'ana' }],
    });
    await room.sendAs('yusuf', 'minh', {
      type: 'marks',
      book: book.id,
      marks: [{ ...mark, id: 'own', from: 5, to: 6, by: 'yusuf' }],
    });
    await room.of('minh').locator('.stroke.kept').first().waitFor();
    assert.equal(await room.of('minh').locator('.stroke.kept').count(), 1);
    await room.finish();
  });

  it('does not believe highlights that nobody made', async () => {
    const room = await Room.open('ana,minh,yusuf');
    const table = await room.watchTable();
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    const { book } = await table();
    const marks = Array.from({ length: 400 }, (_, index) => ({
      id: `forged ${index}`,
      page: 0,
      from: 0,
      to: 9,
      text: 'x',
      by: 'nobody',
    }));
    await room.sendAs('minh', 'ana|yusuf', { type: 'marks', book: book.id, marks });
    // Nor a highlight in the name of the person who receives it.
    await room.sendAs('minh', 'yusuf', {
      type: 'marks',
      book: book.id,
      marks: [{ ...marks[0], id: 'mine', by: 'yusuf' }],
    });
    await room.page.waitForTimeout(400);
    for (const id of ['ana', 'yusuf'])
      assert.equal(await room.of(id).locator('.stroke').count(), 0);
    await room.finish();
  });
});
