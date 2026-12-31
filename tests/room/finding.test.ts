import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { newContext, picture, Room } from './helpers.ts';

const epub = readFileSync(join(import.meta.dirname, '../books/lighthouse.epub'));
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'range' };

/** Puts a small book in the place of Frankenstein. Returns the parts of the file that the app asks for. */
async function fakeSource(room: Room): Promise<string[]> {
  const asked: string[] = [];
  await room.page.route('**/find/places/0.json', (route) =>
    route.fulfill({ json: { 84: [1, 1000, epub.length, 'Lighthouse_84'] } }),
  );
  await room.page.route('https://huggingface.co/**', (route) => {
    const range = route.request().headers().range;
    if (!range) return route.fulfill({ headers });
    asked.push(range);
    const [from, last] = range.slice(6).split('-').map(Number);
    return route.fulfill({ status: 206, headers, body: epub.subarray(from - 1000, last - 999) });
  });
  return asked;
}

async function search(room: Room, words: string, title: string) {
  const ana = room.of('ana');
  await ana.getByLabel('Search free books').fill(words);
  await ana.getByRole('button', { name: title }).first().click();
}

describe('finding free books', { concurrency: 4 }, () => {
  it('downloads a book from the search and keeps it', async () => {
    const context = await newContext();
    const room = await Room.open('ana,minh', '', context);
    const asked = await fakeSource(room);
    await search(room, 'frankenstien', 'Frankenstein; or, The modern Prometheus');
    await room.waitForTitle('ana', 'Frankenstein');
    await room.of('ana').locator(picture).waitFor();
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('minh', 2);
    await room.of('minh').locator(picture).waitFor();
    assert.deepEqual(asked, [`bytes=1000-${epub.length + 999}`]);
    await room.page.waitForTimeout(900);
    await room.finish();

    // The next time it is on the shelf, and nothing is downloaded.
    const again = await Room.open('ana', '', context);
    const askedAgain = await fakeSource(again);
    await again.of('ana').locator('.book-slot .book', { hasText: 'Page 2 of 4' }).waitFor();
    await search(again, 'frankenstein', 'Frankenstein; or, The modern Prometheus');
    await again.waitForPage('ana', 2);
    assert.deepEqual(askedAgain, []);
    await again.finish();
    await context.close();
  });

  it('takes a copy from another place when the first one is gone', async () => {
    const room = await Room.open('ana');
    await fakeSource(room);
    await room.page.route('https://huggingface.co/**', (route) =>
      route.fulfill({ status: 404, headers }),
    );
    await room.page.route('https://raw.githubusercontent.com/**', (route) => {
      const isWebPage = route.request().url().endsWith('/84-h/84-h.htm');
      if (!isWebPage) return route.fulfill({ status: 404, headers });
      const body = '<h2>Chapter 1</h2><p>The caf\xe9 was closed.</p>';
      return route.fulfill({ headers, body: Buffer.from(body, 'latin1') });
    });
    await search(room, 'frankenstein', 'Frankenstein; or, The modern Prometheus');
    await room.waitForTitle('ana', 'Frankenstein');
    await room.press('ana', 'ArrowRight');
    await room.waitForPage('ana', 2);
    await room.of('ana').locator('.panel:not([inert])', { hasText: 'café' }).waitFor();
    await room.finish();
  });

  it('says so when a book is not there or cannot be downloaded', async () => {
    const room = await Room.open('ana');
    const ana = room.of('ana');
    await ana.getByLabel('Search free books').fill('harry potter');
    await ana.getByText('No free book found for “harry potter”.').waitFor();
    await ana.getByRole('button', { name: 'Clear the search' }).click();
    await ana.getByRole('heading', { name: 'Free books' }).waitFor();
    // No other site can be reached from here.
    await search(room, 'frankenstein', 'Frankenstein; or, The modern Prometheus');
    await ana.getByText('This book couldn’t be downloaded.').waitFor();
    await room.finish();
  });
});
