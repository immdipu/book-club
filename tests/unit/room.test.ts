import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { moodLabel } from '../../src/reader/moods.ts';
import { spreadPins } from '../../src/reader/railLayout.ts';
import { initialInk, pickInk } from '../../src/room/ink.ts';
import {
  type Blocked,
  type Presence,
  mainChapters,
  type Message,
  newerTable,
  type SharedBook,
  type Table,
} from '../../src/room/messages.ts';
import { PageSender, RemotePages } from '../../src/room/pageSharing.ts';
import {
  currentReader,
  deciderOf,
  hostOf,
  isBlocked,
  canChangeBook,
  canTakeTurn,
  readerOf,
} from '../../src/room/permissions.ts';
import { readMessage } from '../../src/room/readMessage.ts';
import type { State } from '../../src/state.ts';

type Piece = Extract<Message, { type: 'text' | 'picture' }>;
type Want = Extract<Message, { type: 'want' }>;

const book: SharedBook = {
  id: 'b1',
  key: 'k',
  title: 'T',
  pageCount: 90,
  width: 300,
  height: 500,
  free: null,
  chapters: [],
};
const table = (turn: number, holder: string, reader = holder): Table => ({
  turn,
  holder,
  reader,
  page: 4,
  book: { ...book, id: `by-${holder}` },
  blocked: {},
});

test('everyone ends up with the same table, whatever order it arrives in', () => {
  const tables = [
    table(1, 'ana'),
    table(1, 'minh'),
    table(2, 'minh', 'ana'),
    table(2, 'ana', 'minh'),
  ];
  const results = new Set<string>();
  for (let first = 0; first < tables.length; first += 1) {
    const order = [...tables.slice(first), ...tables.slice(0, first)];
    for (const list of [order, [...order].reverse()]) {
      results.add(
        JSON.stringify(
          list.reduce<Table | null>((current, arrived) => newerTable(current, arrived), null),
        ),
      );
    }
  }
  assert.equal(results.size, 1);
  const [zoe, ana] = [table(6, 'zoe'), table(6, 'ana')];
  assert.equal(
    newerTable(zoe, ana, 'zoe'),
    zoe,
    'at the same moment the owner of the room comes first',
  );
  assert.equal(newerTable(ana, zoe, 'zoe'), zoe);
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
  const here = (bookId: string | null, turn = 3): Presence => ({
    book: bookId,
    page: 0,
    following: true,
    handUp: false,
    offer: null,
    away: false,
    ink: 0,
    turn,
    reader: 'minh',
  });
  const room = (others: Record<string, Presence>) =>
    ({
      me: { id: 'yusuf', role: 'GUEST' },
      people: [{ id: 'yusuf' }, { id: 'ana' }, { id: 'minh' }],
      table: now,
      together: true,
      others,
    }) as unknown as State;
  assert.equal(readerOf(room({ ana: here('by-ana'), minh: here('by-ana') })), 'minh');
  assert.equal(
    readerOf(room({ ana: here('by-ana'), minh: here(null) })),
    'ana',
    'the reader closed the book',
  );
  assert.equal(readerOf(room({ ana: here(null), minh: here(null) })), null, 'nobody is reading');
  assert.equal(
    readerOf(room({ ana: here('by-ana'), minh: here(null, 2) })),
    'minh',
    'has not answered the new table yet',
  );
});

test('strangers cannot take the turn or the book, and nobody is stuck without a host', () => {
  // Ana opened the app, Minh opened the book, Yusuf reads aloud, Leo just came in.
  const names = ['ana', 'minh', 'yusuf', 'leo'];
  const usual = {
    gone: [] as string[],
    shelf: [] as string[],
    away: [] as string[],
    blocked: {} as Blocked,
    free: 'alice' as string | null,
  };
  const room = (me: string, options: Partial<typeof usual> = {}) => {
    const { gone, shelf, away, blocked, free } = { ...usual, ...options };
    const present = names.filter((id) => !gone.includes(id));
    const here = (id: string): Presence => {
      const book = shelf.includes(id) ? null : 'by-minh';
      return {
        book,
        page: 0,
        following: true,
        handUp: false,
        offer: null,
        away: away.includes(id),
        ink: 0,
        turn: 3,
        reader: 'yusuf',
      };
    };
    const role = (id: string) => (id === 'ana' ? 'OWNER' : 'GUEST');
    const now = { ...table(3, 'minh', 'yusuf'), blocked };
    return {
      me: { id: me, role: role(me) },
      people: present.map((id) => ({ id, role: role(id) })),
      table: { ...now, book: { ...now.book!, free } },
      together: !shelf.includes(me),
      minimized: away.includes(me),
      others: Object.fromEntries(present.filter((id) => id !== me).map((id) => [id, here(id)])),
    } as unknown as State;
  };
  const who = (rule: (state: State) => boolean, options: Parameters<typeof room>[1] = {}) =>
    names.filter((id) => !options.gone?.includes(id) && rule(room(id, options)));
  assert.deepEqual(who(canTakeTurn), ['ana', 'minh']);
  assert.deepEqual(
    who(canChangeBook),
    ['ana', 'minh'],
    'whoever reads turns the pages and nothing more',
  );
  assert.deepEqual(
    who(canTakeTurn, { away: ['yusuf'] }),
    ['ana', 'minh'],
    'they can still be asked',
  );
  assert.deepEqual(
    who(canTakeTurn, { away: ['yusuf'], gone: ['ana', 'minh'] }),
    ['yusuf', 'leo'],
    'nobody is left to ask',
  );
  assert.deepEqual(who(canTakeTurn, { gone: ['ana', 'minh', 'yusuf'] }), ['leo']);
  assert.deepEqual(
    who(canChangeBook, { gone: ['minh'], free: null }),
    ['ana'],
    'the PDF is gone, but Ana can be asked',
  );
  assert.deepEqual(
    who(canChangeBook, { gone: ['ana', 'minh'], free: null }),
    ['yusuf', 'leo'],
    'the PDF is gone',
  );
  assert.deepEqual(who(canChangeBook, { gone: ['ana', 'minh'] }), ['yusuf']);
  assert.equal(canChangeBook(room('ana'), 'leo'), false, 'the same rule for what arrives');
  assert.equal(canTakeTurn(room('ana'), 'leo'), false);
  assert.equal(canTakeTurn(room('ana'), 'minh'), true);
  // Ana looks for a book on the shelf, and Minh, who opened this one, has left.
  assert.deepEqual(
    who(canChangeBook, { gone: ['minh'], shelf: ['ana'] }),
    ['ana'],
    'Ana can still be asked',
  );
  assert.equal(deciderOf(room('leo', { gone: ['minh'], shelf: ['ana'] })), 'ana');
  assert.equal(deciderOf(room('ana', { gone: ['minh'], shelf: ['ana'] })), 'ana');
  assert.equal(
    deciderOf(room('leo', { gone: ['minh'], shelf: ['ana'], away: ['ana'] })),
    'yusuf',
    'Ana has put the app away',
  );
  assert.equal(deciderOf(room('ana', { gone: ['minh'], shelf: ['ana'], away: ['ana'] })), 'yusuf');
  assert.deepEqual(
    who(canChangeBook, { shelf: ['ana', 'minh', 'yusuf'] }),
    ['ana', 'minh', 'leo'],
    'only Leo is in the book',
  );
  assert.equal(canChangeBook(room('ana', { shelf: ['ana', 'minh', 'yusuf'] }), 'leo'), true);
  assert.equal(
    canTakeTurn(room('leo', { gone: ['yusuf', 'ana', 'minh'], blocked: { leo: null } })),
    false,
  );
  assert.equal(hostOf(room('leo')), 'ana');
  assert.equal(hostOf(room('leo', { gone: ['ana'] })), 'minh');
  assert.equal(hostOf(room('leo', { gone: ['ana', 'minh'] })), 'yusuf');
  assert.equal(hostOf(room('leo', { gone: ['ana', 'minh', 'yusuf'] })), null);
  assert.equal(deciderOf(room('leo', { gone: ['ana', 'minh'] })), 'yusuf');
  assert.equal(
    isBlocked(room('leo', { blocked: { ana: 'minh' } }), 'ana'),
    false,
    'nobody blocks the host',
  );
  // Minh stands in for Ana. What he decides ends when she is back, and when he leaves.
  assert.equal(isBlocked(room('leo', { blocked: { leo: 'minh' }, gone: ['ana'] }), 'leo'), true);
  assert.equal(isBlocked(room('leo', { blocked: { leo: 'minh' } }), 'leo'), false);
  assert.equal(
    isBlocked(room('leo', { blocked: { leo: 'minh' }, gone: ['ana', 'minh'] }), 'leo'),
    false,
  );
  assert.equal(
    isBlocked(room('leo', { blocked: { leo: null }, gone: ['ana'] }), 'leo'),
    true,
    'Ana decided it',
  );
});

test('the margin has room for two feelings, or one and a number', () => {
  const mark = (by: string, mood: 'love' | 'funny' | 'lost') => ({
    id: '',
    page: 0,
    from: 0,
    to: 0,
    by,
    text: '',
    mood,
  });
  assert.equal(moodLabel([]), '');
  assert.equal(moodLabel([mark('ana', 'love')]), '❤️');
  assert.equal(moodLabel([mark('ana', 'love'), mark('minh', 'love')]), '❤️2');
  assert.equal(moodLabel([mark('ana', 'love'), mark('ana', 'love')]), '❤️', 'it counts people');
  assert.equal(
    moodLabel([
      mark('ana', 'love'),
      mark('ana', 'lost'),
      mark('ana', 'funny'),
      mark('minh', 'funny'),
    ]),
    '😂❓',
  );
});

test('two people never keep the same colour', () => {
  assert.equal(pickInk('ana', 3, { minh: { ink: 3 } }), 3, 'the first name keeps it');
  assert.equal(pickInk('minh', 3, { ana: { ink: 3 }, leo: { ink: 0 } }), 1);
  assert.ok(initialInk('any-id') >= 0 && initialInk('any-id') < 8);
});

test('a long list of chapters is cut to the main ones', () => {
  const chapters = Array.from({ length: 300 }, (_, page) => ({
    title: `Part ${page}`,
    page,
    depth: page % 10 === 0 ? 0 : 1,
  }));
  assert.equal(mainChapters(chapters.slice(0, 150)).length, 150, 'a usual book keeps all of them');
  assert.ok(mainChapters(chapters).every((one) => one.depth === 0));
  assert.equal(mainChapters(chapters).length, 30);
});

test('strange messages are ignored', () => {
  const strange = [
    null,
    7,
    [],
    { type: 'nope' },
    { type: 'here', here: { book: null, page: -1, ink: 0, turn: 0 } },
    { type: 'here', here: { book: null, page: 1, ink: 99, turn: 0 } },
    {
      type: 'table',
      table: { turn: 1, holder: 'a', reader: 'a', book: { ...book, pageCount: 0 } },
    },
    { type: 'picture', book: 'b', number: 1, page: 1, format: 'svg', part: 0, parts: 1, data: '' },
    { type: 'picture', book: 'b', number: 1, page: 1, format: 'webp', part: 5, parts: 2, data: '' },
    { type: 'want', book: 'b', pages: 7, arrived: 0 },
    { type: 'finger', book: 'b', finger: { page: 1, from: 5, to: 2 } },
    { type: 'marks', book: 'b', marks: 'x' },
  ];
  for (const one of strange) assert.equal(readMessage(one), null, JSON.stringify(one));
  assert.equal(readMessage({ type: 'table', table: table(1, 'ana') })?.type, 'table');
});

const calm = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// A room that stays open after a failed test asks for its pages forever, and the tests would never end.
const rooms: { close(): unknown }[] = [];
after(() => rooms.forEach((room) => room.close()));

/** One person sends a PDF of 100 pages to others over a line that is as slow and as far as you like. */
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
        () => room.sender.asked(id, readMessage(JSON.parse(JSON.stringify(want))) as Want),
        line.delay,
      );
    });
  const followers: Record<string, RemotePages> = {};
  for (const id of people) followers[id] = join(id);
  const everyone = Object.values(followers);
  rooms.push({
    close: () => [room.sender, ...Object.values(followers)].forEach((one) => one.close()),
  });
  return {
    sent,
    line,
    followers,
    turnTo: (page: number) => everyone.forEach((one) => one.watch(page, page + 1)),
    ask: (id: string, want: Want) => room.sender.asked(id, want),
    comeBack(id: string) {
      followers[id].close();
      followers[id] = join(id);
      return followers[id];
    },
    restartSender: () => {
      room.sender.close();
      room.sender = newSender();
    },
    /** How long it takes until everybody has something. */
    async until(isThere: (one: RemotePages) => Promise<unknown>) {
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
  assert.equal(pages.has(7), false, 'nobody asked for page 7');
  pages.watch(3, 4);
  part(3, 1);
  part(3, 1);
  assert.equal(pages.has(3), false, 'the same part twice is not the whole page');
  part(3, 0);
  assert.equal(pages.has(3), true);
  assert.match(await pages.picture(3), /^blob:/);
  pages.close();
});

test('sending pages', { concurrency: true }, async (sending) => {
  const tests = [
    sending.test('pages that people flip past are not sent', async () => {
      const room = readTogether(['minh']);
      room.turnTo(0);
      await room.until((one) => one.picture(1));
      room.sent.length = 0;
      for (let page = 2; page <= 20; page += 1) {
        room.turnTo(page);
        await calm(15);
      }
      await room.until((one) => one.picture(21));
      const pictures = new Set(room.sent.filter((one) => one.startsWith('picture')));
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
      await room.until((one) => one.picture(0));
      for (let page = 1; page <= 10; page += 1) {
        room.turnTo(page);
        await calm(260);
      }
      const words = await room.until((one) => one.text(10));
      const picture = words + (await room.until((one) => one.picture(10)));
      assert.ok(words < 1500, `the words took ${Math.round(words)} ms`);
      assert.ok(picture < 5000, `the picture took ${Math.round(picture)} ms`);
    }),
    sending.test('nobody can fill the line by starting over all the time', async () => {
      const room = readTogether(['minh', 'leo'], { kilobytesPerSecond: 250 });
      room.turnTo(0);
      await room.until((one) => one.picture(1));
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
      await calm(1500);
      minh.watch(40, 41);
      const started = performance.now();
      await Promise.race([minh.picture(40), calm(4000)]);
      clearInterval(flood);
      leo.close();
      assert.ok(performance.now() - started < 3000, 'the page did not come');
    }),
    sending.test('nobody gets pages without end', async () => {
      const room = readTogether(['minh', 'leo']);
      room.turnTo(0);
      await room.until((one) => one.picture(1));
      room.followers.leo.close();
      const count = () => room.sent.filter((one) => one.endsWith('to leo')).length;
      const before = count();
      // Always another page, and a guess that it has arrived.
      for (let time = 0; time < 1500; time += 1) {
        const arrived = before + time;
        room.ask('leo', {
          type: 'want',
          book: 'b1',
          pages: [{ page: time % 2, have: 0 }],
          arrived,
          isFlipping: false,
          again: false,
        });
        if (time % 5 === 0) await calm(1);
      }
      assert.ok(count() - before <= 400, `${count() - before} pieces`);
    }),
    sending.test(
      'on a fast line to the other side of the world a page takes a moment, not seconds',
      async () => {
        const room = readTogether(['minh'], { delay: 150 });
        room.turnTo(0);
        const first = await room.until((one) => one.picture(0));
        assert.ok(first < 1500, `it took ${Math.round(first)} ms`);
      },
    ),
    sending.test('finds its pace again when the line becomes longer', async () => {
      const room = readTogether(['minh']);
      room.turnTo(0);
      await room.until((one) => one.picture(1));
      room.line.delay = 250;
      let last = 0;
      for (const page of [10, 20, 30]) {
        room.turnTo(page);
        last = await room.until((one) => one.picture(page + 1));
      }
      assert.ok(last < 5000, `it took ${Math.round(last)} ms`);
    }),
    sending.test('even a big crowd gets the picture', async () => {
      const room = readTogether(Array.from({ length: 40 }, (_, index) => `p${index}`));
      room.turnTo(0);
      await room.until((one) => one.picture(1));
    }),
    sending.test('goes on after the follower or the sender starts again', async () => {
      const room = readTogether(['minh'], { kilobytesPerSecond: 200 });
      room.turnTo(0);
      await room.until((one) => one.text(0));
      room.comeBack('minh').watch(0, 1);
      await room.until((one) => one.picture(0));
      room.restartSender();
      room.followers.minh.askNow();
      await room.until((one) => one.picture(1));
    }),
  ];
  await Promise.all(tests);
});

test('faces on the rail do not cover each other or the handle', () => {
  const crowd = ['a', 'b', 'c', 'd'].map((id) => ({ id, at: 0.01 }));
  for (const handle of [0, 3, 150, 297, 300]) {
    const places = Object.values(spreadPins(crowd, 300, 30, 0, handle))
      .concat(handle)
      .sort((one, two) => one - two);
    for (let index = 1; index < places.length; index += 1) {
      assert.ok(places[index] - places[index - 1] >= 29.9, `handle at ${handle}: ${places}`);
    }
    assert.ok(places[0] >= -16 && places.at(-1)! <= 304, `inside the rail: ${places}`);
  }
});

test('friends on the last page leave the page number free', () => {
  for (const handle of [0, 150, 260]) {
    const { friends } = spreadPins([{ id: 'friends', at: 1 }], 300, 26, 16, handle);
    assert.ok(friends > handle && friends + 16 <= 304, `handle at ${handle}: ${friends}`);
  }
});

test('faces stay on the rail when they need more room than it has', () => {
  const crowd = [8, 20, 30, 42, 55, 70].map((page) => ({ id: String(page), at: page / 97 }));
  for (const handle of [0, 40, 125]) {
    const places = Object.values(spreadPins(crowd, 125, 20, 16, handle));
    assert.ok(
      Math.min(...places) >= -18 && Math.max(...places) + 16 <= 129,
      `handle at ${handle}: ${places}`,
    );
  }
});
