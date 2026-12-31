import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Room } from './helpers.ts';

describe('taking turns', { concurrency: 5 }, () => {
  it('passes the turn to someone who asked, and everyone follows them', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.press('yusuf', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.waitForPage('minh', 2);
    // Nobody is waiting now, so the button lets the reader choose.
    await room.settle('yusuf');
    await room.of('yusuf').getByRole('button', { name: 'Pass the turn' }).click();
    await room.settle('yusuf');
    await room
      .of('yusuf')
      .locator('.people')
      .getByRole('button', { name: 'Choose' })
      .last()
      .click();
    await room.of('yusuf').locator('.turn-bar:not(.mine)').waitFor();
    await room.finish();
  });

  it('lets people read in the order in which they asked', async () => {
    const room = await Room.open('ana,minh,yusuf,priya', '&size=phone');
    await room.openFreeBook('ana', 'The Happy Prince');
    const askToRead = async (id: string) => {
      await room.of(id).getByRole('button', { name: 'Ask to read' }).click();
      await room.of(id).getByRole('button', { name: 'Waiting' }).waitFor();
    };
    await askToRead('priya');
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read next').waitFor();
    await askToRead('minh');
    // Priya's app restarts, and she keeps her place in the queue.
    await room.leave('priya');
    await room.join('priya');
    await room.of('priya').getByRole('button', { name: 'Waiting' }).waitFor();
    // The button waits 0.7 seconds after the queue has changed (useSettled).
    await room.page.waitForTimeout(1000);
    await room.of('ana').getByRole('button', { name: 'Pass the turn' }).click();
    await room.of('priya').locator('.turn-bar.mine').waitFor();
    // The turn moves on in the same order when the reader goes to the shelf.
    await room.of('priya').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.finish();
  });

  it('lets a reader turn the pages, but not change the book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.press('minh', 'ArrowRight', 2);
    await room.waitForPage('yusuf', 3);
    await room.dropFile('minh', 'two-columns.pdf');
    await room.of('minh').getByRole('button', { name: 'Ask to read it together' }).waitFor();
    assert.equal(await room.of('minh').getByRole('button', { name: 'For everyone' }).count(), 0);
    await room.finish();
  });

  it('keeps the turn for a host who puts the app away, and lets the host take it back', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    const ask = room.of('minh').getByRole('button', { name: 'Ask to read' });
    await ask.waitFor();
    await room.toggleMinimized('ana');
    await room.of('ana').getByText('Your turn to read').waitFor();
    await room.page.waitForTimeout(300);
    assert.equal(await room.of('minh').getByRole('button', { name: 'I’ll read' }).count(), 0);
    await ask.click();
    await room.of('ana').getByText('Someone wants to read').waitFor();
    await room.toggleMinimized('ana');
    await room.passTurn('ana');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    // Ana opened the book, so she may take the turn back at any time.
    await room.settle('ana');
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.notice').getByText('reads now.').waitFor();
    assert.equal(await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).count(), 0);
    await room.finish();
  });

  it('lets others go on when a reader puts the app away and the host is gone', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.of('yusuf').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.toggleMinimized('minh');
    await room.of('yusuf').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.finish();
  });

  it('gives the turn to nobody who asks at the last moment', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    // Ana wants to open the list of people, and Minh's request comes just before her tap.
    await room.of('ana').waitForFunction(() => {
      if (!document.querySelector('.turn-bar')?.textContent?.includes('Wants to read next'))
        return false;
      document.querySelector<HTMLElement>('.turn-bar .primary')!.click();
      return true;
    });
    await room.of('ana').locator('.people').waitFor();
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    await room.finish();
  });

  it('asks for the turn once with a double tap', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.settle('minh');
    await room.doubleTap('minh', 'Ask to read');
    await room.of('minh').getByRole('button', { name: 'Waiting' }).waitFor();
    await room.finish();
  });

  it('takes “It’s your turn” away together with the turn', async () => {
    const room = await Room.open('ana,minh');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).click();
    await room.of('ana').locator('.turn-bar.mine').getByText('Wants to read').waitFor();
    await room.passTurn('ana');
    await room.of('minh').getByText('It’s your turn to read').waitFor();
    await room.settle('minh');
    await room.of('minh').getByRole('button', { name: 'Pass the turn' }).click();
    await room.settle('minh');
    await room
      .of('minh')
      .locator('.people')
      .getByRole('button', { name: 'Choose' })
      .first()
      .click();
    await room.of('ana').getByText('It’s your turn to read').waitFor();
    assert.equal(await room.of('minh').getByText('It’s your turn to read').count(), 0);
    await room.finish();
  });

  it('gives the turn back only when nobody else got it since', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    const readAlone = async () => {
      await room.clickInPeople('minh', 'Read alone');
      await room.of('ana').locator('.turn-bar.mine').waitFor();
      await room.settle('minh');
    };
    const askAndGet = async (id: string) => {
      await room.of(id).getByRole('button', { name: 'Ask to read' }).click();
      await room.of('ana').getByText('Wants to read next').waitFor();
      await room.passTurn('ana');
      await room.of(id).locator('.turn-bar.mine').waitFor();
    };
    await askAndGet('minh');
    await readAlone();
    // The Undo button stays for ten seconds.
    await room.page.waitForTimeout(6000);
    await room.of('minh').getByRole('button', { name: 'Undo' }).click();
    await room.of('ana').getByRole('button', { name: 'I’ll read' }).waitFor();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await readAlone();
    await askAndGet('yusuf');
    await room.of('minh').getByRole('button', { name: 'Undo' }).click();
    await room.of('minh').getByRole('button', { name: 'Ask to read' }).waitFor();
    await room.of('yusuf').locator('.turn-bar.mine').waitFor();
    await room.finish();
  });

  it('lets anyone read on when the reader of a free book leaves', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('yusuf', 1);
    await room.leave('ana');
    await room.of('minh').getByRole('button', { name: 'I’ll read' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('yusuf', 2);
    await room.finish();
  });

  it('lets the turn go on from the room’s page, wherever the next reader was', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.press('ana', 'ArrowRight', 2);
    await room.waitForPage('minh', 3);
    await room.press('minh', 'ArrowRight', 5);
    await room.waitForPage('minh', 8);
    await room.clickInPeople('ana', 'Choose');
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.waitForPage('minh', 3);
    await room.waitForPage('yusuf', 3);
    await room.waitForPage('ana', 3);
    // Ana reads ahead. When Minh leaves, the turn goes back to Ana, on the room's page.
    await room.press('ana', 'ArrowRight', 4);
    await room.waitForPage('ana', 7);
    await room.leave('minh');
    await room.of('ana').getByText('The reader left. It’s your turn to read.').waitFor();
    await room.waitForPage('ana', 3);
    await room.waitForPage('yusuf', 3);
    await room.finish();
  });

  it('never waits for a reader who is not in the book', async () => {
    const room = await Room.open('ana,minh,yusuf');
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.waitForPage('minh', 1);
    await room.waitForPage('yusuf', 1);
    // The turn moves on when the reader goes to the shelf.
    await room.of('ana').getByRole('button', { name: 'Back to the books' }).click();
    await room.of('minh').locator('.turn-bar.mine').waitFor();
    await room.press('minh', 'ArrowRight');
    await room.waitForPage('yusuf', 2);
    // Someone who is left alone needs no turns.
    await room.leave('minh');
    await room.of('yusuf').locator('.turn-bar').waitFor({ state: 'detached' });
    await room.press('yusuf', 'ArrowRight');
    await room.waitForPage('yusuf', 3);
    await room.finish();
  });

  it('counts a double tap once, whatever comes up under the finger', async () => {
    const room = await Room.open('ana,minh,yusuf');
    // Ana has a phone: the list of people comes up right where “Pass the turn” was.
    await room.openFreeBook('ana', 'The Happy Prince');
    await room.of('yusuf').locator('.turn-bar').waitFor();
    await room.doubleTap('ana', 'Pass the turn', 450);
    await room.of('ana').locator('.turn-bar.mine').waitFor();
    assert.equal(await room.of('ana').locator('.sheet').count(), 1);
    // Minh has a laptop: a second click beside the list would close it again.
    await room.doubleTap('minh', 'Contents');
    assert.equal(await room.of('minh').locator('.sheet').count(), 1);
    await room.finish();
  });
});
