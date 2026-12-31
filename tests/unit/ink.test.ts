import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialInk, pickInk } from '../../src/room/ink.ts';

test('two people never keep the same colour', () => {
  assert.equal(pickInk('ana', 3, { minh: { ink: 3 } }), 3, 'the first name keeps it');
  assert.equal(pickInk('minh', 3, { ana: { ink: 3 }, leo: { ink: 0 } }), 1);
  assert.ok(initialInk('any-id') >= 0 && initialInk('any-id') < 8);
});
