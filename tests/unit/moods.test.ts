import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moodLabel } from '../../src/reader/moods.ts';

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
