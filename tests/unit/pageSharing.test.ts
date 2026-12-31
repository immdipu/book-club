import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Message } from '../../src/room/messages.ts';
import { PageSender, RemotePages } from '../../src/room/pageSharing.ts';
import { readMessage } from '../../src/room/readMessage.ts';

type Piece = Extract<Message, { type: 'text' | 'picture' }>;
type Want = Extract<Message, { type: 'want' }>;

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// A room that stays open asks for its pages forever, and the tests would never end.
const rooms: { close(): unknown }[] = [];
after(() => rooms.forEach((room) => room.close()));

/** One person sends the pages of a PDF to the others, over a line with this speed and delay. */
function readTogether(people: string[], { kilobytesPerSecond = 5000, delay = 5 } = {}) {
  const line = { delay };
  let freeAt = 0;
  const sent: string[] = [];
  const maker = {
    text: async () => ({ width: 300, height: 500, words: [], paragraphs: [] }),
    picture: async () => new Blob(['x'.repeat(70_000)], { type: 'image/webp' }),
  };
  const send = ([to]: string[], message: unknown) => {
    const wire = JSON.stringify(message);
    const { type, page } = message as Piece;
    sent.push(`${type} ${page} to ${to}`);
    const now = performance.now();
    freeAt = Math.max(freeAt, now) + wire.length / kilobytesPerSecond;
    setTimeout(
      () => followers[to]?.receive(readMessage(JSON.parse(wire)) as Piece),
      freeAt - now + line.delay,
    );
  };
  const newSender = () => new PageSender('b1', maker, send);
  const room = { sent, sender: newSender() };
  const join = (id: string) =>
    new RemotePages('b1', (want) => {
      setTimeout(
        () => room.sender.receiveWant(id, readMessage(JSON.parse(JSON.stringify(want))) as Want),
        line.delay,
      );
    });
  const followers: Record<string, RemotePages> = {};
  for (const id of people) followers[id] = join(id);
  const everyone = Object.values(followers);
  rooms.push({
    close: () => [room.sender, ...Object.values(followers)].forEach((end) => end.close()),
  });
  return {
    sent,
    line,
    followers,
    turnTo: (page: number) => everyone.forEach((pages) => pages.watch(page, page + 1)),
    ask: (id: string, want: Want) => room.sender.receiveWant(id, want),
    comeBack(id: string) {
      followers[id].close();
      followers[id] = join(id);
      return followers[id];
    },
    restartSender: () => {
      room.sender.close();
      room.sender = newSender();
    },
    /** Waits until everybody has something, and says how long it took. */
    async until(isThere: (pages: RemotePages) => Promise<unknown>) {
      const started = performance.now();
      await Promise.all(Object.values(followers).map(isThere));
      return performance.now() - started;
    },
  };
}

test('a page is there when all its parts are, and only pages someone asked for count', async () => {
  const pages = new RemotePages('b1', () => {});
  const part = (page: number, number: number) =>
    pages.receive({
      type: 'picture',
      book: 'b1',
      number,
      page,
      format: 'webp',
      part: number,
      parts: 2,
      data: 'AAAA',
    });
  part(7, 0);
  part(7, 1);
  assert.equal(pages.hasPicture(7), false, 'nobody asked for page 7');
  pages.watch(3, 4);
  part(3, 1);
  part(3, 1);
  assert.equal(pages.hasPicture(3), false, 'the same part twice is not the whole page');
  part(3, 0);
  assert.equal(pages.hasPicture(3), true);
  assert.match(await pages.picture(3), /^blob:/);
  pages.close();
});

test('sending pages', { concurrency: true }, async (sending) => {
  const tests = [
    sending.test('pages that people flip past are not sent', async () => {
      const room = readTogether(['minh']);
      room.turnTo(0);
      await room.until((pages) => pages.picture(1));
      room.sent.length = 0;
      for (let page = 2; page <= 20; page += 1) {
        room.turnTo(page);
        await wait(15);
      }
      await room.until((pages) => pages.picture(21));
      const pictures = new Set(room.sent.filter((entry) => entry.startsWith('picture')));
      assert.deepEqual(
        [...pictures],
        ['picture 20 to minh', 'picture 21 to minh'],
        'only the last page and the one after it',
      );
    }),
    sending.test('on a slow line the words come soon, even after many page turns', async () => {
      const room = readTogether(['minh', 'yusuf', 'priya'], {
        kilobytesPerSecond: 125,
        delay: 150,
      });
      room.turnTo(0);
      await room.until((pages) => pages.picture(0));
      for (let page = 1; page <= 10; page += 1) {
        room.turnTo(page);
        await wait(260);
      }
      const words = await room.until((pages) => pages.text(10));
      const picture = words + (await room.until((pages) => pages.picture(10)));
      assert.ok(words < 1500, `the words took ${Math.round(words)} ms`);
      assert.ok(picture < 5000, `the picture took ${Math.round(picture)} ms`);
    }),
    sending.test('nobody can fill the line by starting over all the time', async () => {
      const room = readTogether(['minh', 'leo'], { kilobytesPerSecond: 250 });
      room.turnTo(0);
      await room.until((pages) => pages.picture(1));
      const { minh, leo } = room.followers;
      const flood = setInterval(() => {
        room.ask('leo', {
          type: 'want',
          book: 'b1',
          pages: [{ page: 1, have: 0 }],
          arrived: 0,
          isFlipping: false,
          again: true,
        });
        room.ask('leo', {
          type: 'want',
          book: 'b1',
          pages: [{ page: 2, have: 0 }],
          arrived: 1e9,
          isFlipping: false,
          again: false,
        });
      }, 50);
      await wait(1500);
      minh.watch(40, 41);
      const started = performance.now();
      await Promise.race([minh.picture(40), wait(4000)]);
      clearInterval(flood);
      leo.close();
      assert.ok(performance.now() - started < 3000, 'the page did not come');
    }),
    sending.test('nobody gets pages without end', async () => {
      const room = readTogether(['minh', 'leo']);
      room.turnTo(0);
      await room.until((pages) => pages.picture(1));
      room.followers.leo.close();
      const sentToLeo = () => room.sent.filter((entry) => entry.endsWith('to leo')).length;
      const before = sentToLeo();
      // Leo asks for the other page each time, and only guesses how much has arrived.
      for (let count = 0; count < 1500; count += 1) {
        const arrived = before + count;
        room.ask('leo', {
          type: 'want',
          book: 'b1',
          pages: [{ page: count % 2, have: 0 }],
          arrived,
          isFlipping: false,
          again: false,
        });
        if (count % 5 === 0) await wait(1);
      }
      assert.ok(sentToLeo() - before <= 400, `${sentToLeo() - before} pieces`);
    }),
    sending.test(
      'on a fast line to the other side of the world a page takes a moment, not seconds',
      async () => {
        const room = readTogether(['minh'], { delay: 150 });
        room.turnTo(0);
        const first = await room.until((pages) => pages.picture(0));
        assert.ok(first < 1500, `it took ${Math.round(first)} ms`);
      },
    ),
    sending.test('finds its pace again when the line becomes longer', async () => {
      const room = readTogether(['minh']);
      room.turnTo(0);
      await room.until((pages) => pages.picture(1));
      room.line.delay = 250;
      let last = 0;
      for (const page of [10, 20, 30]) {
        room.turnTo(page);
        last = await room.until((pages) => pages.picture(page + 1));
      }
      assert.ok(last < 5000, `it took ${Math.round(last)} ms`);
    }),
    sending.test('even a big crowd gets the picture', async () => {
      const room = readTogether(Array.from({ length: 40 }, (_, index) => `p${index}`));
      room.turnTo(0);
      await room.until((pages) => pages.picture(1));
    }),
    sending.test('goes on after the follower or the sender starts again', async () => {
      const room = readTogether(['minh'], { kilobytesPerSecond: 200 });
      room.turnTo(0);
      await room.until((pages) => pages.text(0));
      room.comeBack('minh').watch(0, 1);
      await room.until((pages) => pages.picture(0));
      room.restartSender();
      room.followers.minh.askNow();
      await room.until((pages) => pages.picture(1));
    }),
  ];
  await Promise.all(tests);
});
