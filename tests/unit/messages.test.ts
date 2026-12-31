import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mainChapters, newerPage } from '../../src/room/messages.ts';

test('everyone ends up on the same page, whatever order the page turns arrive in', () => {
  const places = [
    { page: 7, number: 1 },
    { page: 3, number: 2 },
    { page: 5, number: 2 },
  ];
  const [first, second, third] = places;
  for (const order of [places, [third, second, first], [second, third, first]]) {
    assert.deepEqual(order.reduce(newerPage), third);
  }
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
