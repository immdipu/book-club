import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Blocked, Presence } from '../../src/room/messages.ts';
import {
  canChangeBook,
  canTakeTurn,
  currentReader,
  deciderOf,
  hostOf,
  isBlocked,
  readerOf,
} from '../../src/room/permissions.ts';
import type { State } from '../../src/state.ts';
import { table } from './tables.ts';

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
  assert.equal(canChangeBook(room('ana'), 'leo'), false, 'the same rule for messages from others');
  assert.equal(canTakeTurn(room('ana'), 'leo'), false);
  assert.equal(canTakeTurn(room('ana'), 'minh'), true);
  // Ana is at the shelf, and Minh, who opened this book, has left.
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
  // Minh stands in for Ana. His blocks end when she comes back, and when he leaves.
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
