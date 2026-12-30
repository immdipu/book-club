import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  currentReader,
  firstInk,
  newerTable,
  pickInk,
  readMessage,
  type Here,
  type SharedBook,
  type Table,
} from '../../src/room/messages.ts';
import { PageSender, RemotePages } from '../../src/room/pageSharing.ts';
import { readerOf } from '../../src/room/who.ts';
import { spreadPins } from '../../src/reader/railLayout.ts';
import type { State } from '../../src/state.ts';

const book: SharedBook = { id: 'b1', key: 'k', title: 'T', pageCount: 90, width: 300, height: 500, free: null, chapters: [] };
const table = (turn: number, holder: string, reader = holder): Table => ({
  turn,
  holder,
  reader,
  page: 4,
  book: { ...book, id: `by-${holder}` },
});

test('everyone ends up with the same table, whatever order it arrives in', () => {
  const tables = [table(1, 'ana'), table(1, 'minh'), table(2, 'minh', 'ana'), table(2, 'ana', 'minh')];
  const results = new Set<string>();
  for (let first = 0; first < tables.length; first += 1) {
    const order = [...tables.slice(first), ...tables.slice(0, first)];
    for (const list of [order, [...order].reverse()]) {
      results.add(JSON.stringify(list.reduce<Table | null>((current, arrived) => newerTable(current, arrived), null)));
    }
  }
  assert.equal(results.size, 1);
});

test('the turn goes back to the holder, then to nobody', () => {
  const now = table(3, 'ana', 'minh');
  assert.equal(currentReader(now, ['ana', 'minh']), 'minh');
  assert.equal(currentReader(now, ['ana']), 'ana');
  assert.equal(currentReader(now, ['yusuf']), null);
  assert.equal(currentReader(null, ['ana']), null);
});

test('only somebody who has the book open can be the reader', () => {
  const now = table(3, 'ana', 'minh');
  const here = (bookId: string | null, turn = 3): Here => ({ book: bookId, page: 0, following: true, handUp: false, ink: 0, turn });
  const room = (others: Record<string, Here>) =>
    ({
      me: { id: 'yusuf', role: 'GUEST' },
      people: [{ id: 'yusuf' }, { id: 'ana' }, { id: 'minh' }],
      table: now,
      together: true,
      others,
    }) as unknown as State;
  assert.equal(readerOf(room({ ana: here('by-ana'), minh: here('by-ana') })), 'minh');
  assert.equal(readerOf(room({ ana: here('by-ana'), minh: here(null) })), 'ana', 'the reader closed the book');
  assert.equal(readerOf(room({ ana: here(null), minh: here(null) })), null, 'nobody is reading');
  assert.equal(readerOf(room({ ana: here('by-ana'), minh: here(null, 2) })), 'minh', 'has not answered the new table yet');
});

test('two people never keep the same colour', () => {
  assert.equal(pickInk('ana', 3, { minh: { ink: 3 } }), 3, 'the first name keeps it');
  assert.equal(pickInk('minh', 3, { ana: { ink: 3 }, leo: { ink: 0 } }), 1);
  assert.ok(firstInk('any-id') >= 0 && firstInk('any-id') < 8);
});

test('strange messages are ignored', () => {
  const strange = [
    null,
    7,
    [],
    { type: 'nope' },
    { type: 'here', here: { book: null, page: -1, ink: 0, turn: 0 } },
    { type: 'here', here: { book: null, page: 1, ink: 99, turn: 0 } },
    { type: 'table', table: { turn: 1, holder: 'a', reader: 'a', book: { ...book, pageCount: 0 } } },
    { type: 'picture', book: 'b', page: 1, format: 'svg', part: 0, parts: 1, data: '' },
    { type: 'picture', book: 'b', page: 1, format: 'webp', part: 5, parts: 2, data: '' },
    { type: 'finger', book: 'b', finger: { page: 1, from: 5, to: 2 } },
    { type: 'marks', book: 'b', marks: 'x' },
  ];
  for (const one of strange) assert.equal(readMessage(one), null, JSON.stringify(one));
  assert.equal(readMessage({ type: 'table', table: table(1, 'ana') })?.type, 'table');
});

test('a page arrives in parts, once each, and only when asked for', async () => {
  const asked: number[] = [];
  const pages = new RemotePages('b1', (message) => asked.push(message.page));
  const part = (page: number, number: number, data: string) =>
    ({ type: 'picture', book: 'b1', page, format: 'webp', part: number, parts: 2, data }) as const;
  pages.receive(part(7, 0, 'AAAA'));
  assert.equal(pages.has(7), false, 'nobody asked for page 7');
  pages.watch(3, 4);
  assert.deepEqual(asked, [3, 4]);
  pages.watch(3, 4);
  assert.deepEqual(asked, [3, 4], 'does not ask twice');
  pages.receive(part(3, 1, 'BBBB'));
  pages.receive(part(3, 1, 'BBBB'));
  assert.equal(pages.has(3), false, 'the same part twice is not the whole page');
  pages.receive(part(3, 0, 'AAAA'));
  assert.equal(pages.has(3), true);
  assert.match(await pages.picture(3), /^blob:/);
  pages.close();
});

const calm = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function sending(present: string[]) {
  const sent: string[] = [];
  const pages = {
    text: async () => ({ width: 300, height: 500, words: [], paragraphs: [] }),
    picture: async () => new Blob(['x'.repeat(30_000)], { type: 'image/webp' }),
  };
  const note = (to: string[], message: unknown) => {
    const { type, page, part } = message as { type: string; page: number; part?: number };
    sent.push(`${type} ${page}${part ? ` part ${part}` : ''} to ${to.join('+')}`);
  };
  return { sent, sender: new PageSender('b1', pages, note, (id) => present.includes(id)) };
}

test('pages that people flipped past are not sent', async () => {
  const { sent, sender } = sending(['minh', 'yusuf']);
  for (let page = 1; page <= 20; page += 1) {
    sender.asked('minh', page, false);
    sender.asked('minh', page + 1, true);
    await calm(15);
  }
  await calm(700);
  const pictures = sent.filter((one) => one.startsWith('picture') && !one.includes('part'));
  assert.deepEqual(pictures, ['picture 20 to minh', 'picture 21 to minh'], 'only the last page, and the next one after it');
  const before = sent.length;
  sender.asked('minh', 30, false);
  sender.asked('yusuf', 30, false);
  await calm(500);
  assert.equal(sent[before], 'text 30 to minh+yusuf', 'one answer serves both');
  sender.close();
});

test('even a big crowd gets the picture', async () => {
  const crowd = Array.from({ length: 40 }, (_, index) => `p${index}`);
  const { sent, sender } = sending(crowd);
  for (const id of crowd) sender.asked(id, 1, false);
  const started = performance.now();
  while (!sent.some((one) => one.includes('part 2')) && performance.now() - started < 9000) await calm(50);
  assert.ok(sent.some((one) => one.startsWith('picture 1 part 2')), `sent: ${sent.map((one) => one.slice(0, 18))}`);
  sender.close();
});

test('faces on the rail do not cover each other or the handle', () => {
  const crowd = ['a', 'b', 'c', 'd'].map((id) => ({ id, at: 0.01 }));
  for (const handle of [0, 3, 150, 297, 300]) {
    const places = Object.values(spreadPins(crowd, 300, 30, handle)).concat(handle).sort((one, two) => one - two);
    for (let index = 1; index < places.length; index += 1) {
      assert.ok(places[index] - places[index - 1] >= 25.9, `handle at ${handle}: ${places}`);
    }
    assert.ok(places[0] >= -16 && places.at(-1)! <= 316, `inside the rail: ${places}`);
  }
});
