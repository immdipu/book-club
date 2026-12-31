import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spreadPins } from '../../src/reader/railLayout.ts';

test('faces on the rail do not cover each other or the handle', () => {
  const crowd = ['a', 'b', 'c', 'd'].map((id) => ({ id, at: 0.01 }));
  for (const handle of [0, 3, 150, 297, 300]) {
    const places = Object.values(spreadPins(crowd, 300, 30, 0, handle))
      .concat(handle)
      .sort((a, b) => a - b);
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
