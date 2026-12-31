import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mainChapters, newerTable, type Table } from '../../src/room/messages.ts';
import { table } from './tables.ts';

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
      const result = list.reduce<Table | null>((table, next) => newerTable(table, next), null);
      results.add(JSON.stringify(result));
    }
  }
  assert.equal(results.size, 1);
  const [zoe, ana] = [table(6, 'zoe'), table(6, 'ana')];
  assert.equal(
    newerTable(zoe, ana, 'zoe'),
    zoe,
    'with the same turn the owner of the room comes first',
  );
  assert.equal(newerTable(ana, zoe, 'zoe'), zoe);
});

test('a long list of chapters is cut to the main ones', () => {
  const chapters = Array.from({ length: 300 }, (_, page) => ({
    title: `Part ${page}`,
    page,
    depth: page % 10 === 0 ? 0 : 1,
  }));
  assert.equal(mainChapters(chapters.slice(0, 150)).length, 150, 'a usual book keeps all of them');
  assert.ok(mainChapters(chapters).every((chapter) => chapter.depth === 0));
  assert.equal(mainChapters(chapters).length, 30);
});
