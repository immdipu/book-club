import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mark, Presence } from '../../src/room/messages.ts';
import { askersOf, canRemove, hasControl, isOwner } from '../../src/room/permissions.ts';
import type { State } from '../../src/state.ts';
import { book, table } from './tables.ts';

const presence: Presence = {
  book: book.id,
  page: 4,
  following: true,
  wantsControl: true,
  away: false,
  ink: 0,
  version: 1,
};

/** Ana opened the app, Minh has control, and Yusuf can only view. */
const people: State['people'] = [
  { id: 'ana', role: 'OWNER' },
  { id: 'minh', role: 'GUEST' },
  { id: 'yusuf', role: 'GUEST' },
];

const roomOf = (id: string, change: Partial<State> = {}) =>
  ({
    me: people.find((person) => person.id === id) ?? null,
    people,
    table,
    others: { minh: presence, yusuf: presence },
    ...change,
  }) as State;

test('the owner and the people they chose have control', () => {
  assert.equal(hasControl(roomOf('ana')), true);
  assert.equal(hasControl(roomOf('minh')), true);
  assert.equal(hasControl(roomOf('yusuf')), false);
  assert.equal(hasControl(roomOf('yusuf'), 'ana'), true);
  assert.equal(hasControl(roomOf('yusuf', { table: null })), false);
});

test('only one person is the owner, and outside a room everyone is', () => {
  assert.deepEqual(
    people.map(({ id }) => isOwner(roomOf(id))),
    [true, false, false],
  );
  const alone = roomOf('nobody', { people: [] });
  assert.equal(isOwner(alone) && hasControl(alone), true);
});

test('a shared highlight is removed by anyone with control, and a private one by its owner', () => {
  const markBy = (by: string | null): Mark => ({ id: 'm', page: 0, from: 0, to: 1, by, text: 'x' });
  assert.deepEqual(
    people.map(({ id }) => canRemove(roomOf(id), markBy('ana'))),
    [true, true, false],
  );
  assert.equal(canRemove(roomOf('yusuf'), markBy(null)), true);
});

test('only the owner has to answer people who ask for control', () => {
  assert.deepEqual(askersOf(roomOf('ana')), ['yusuf'], 'Minh already has control');
  assert.deepEqual(askersOf(roomOf('minh')), []);
});

test('nobody gets control because the owner has left', () => {
  const room = roomOf('yusuf', { people: people.slice(1) });
  assert.equal(hasControl(room), false);
});
