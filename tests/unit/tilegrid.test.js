import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileOf, tileKey, parseKey, tileOrigin, inRange, nearSet, updateLoaded } from '../../src/shared/tilegrid.js';

const range = { tx0: -4, tz0: -3, tx1: 3, tz1: 4 };

test('tileOf', () => {
  assert.deepEqual(tileOf(-0.6, 0.5), [-1, 0]);
  assert.deepEqual(tileOf(156.4, -142.7), [0, -1]);
  assert.deepEqual(tileOf(372.6, 854.9), [1, 3]);
});

test('tileOrigin, keys', () => {
  assert.deepEqual(tileOrigin(-1, -1), [-256, -256]);
  assert.deepEqual(parseKey(tileKey(-4, 3)), [-4, 3]);
  assert.equal(tileKey(-1, 2), '-1_2');
});

test('inRange is inclusive', () => {
  assert.ok(inRange(3, 4, range));
  assert.ok(inRange(-4, -3, range));
  assert.ok(!inRange(4, 0, range));
  assert.ok(!inRange(0, -4, range));
});

test('nearSet', () => {
  assert.equal(nearSet(0, 0, 2, range).length, 25);
  assert.equal(nearSet(-4, -3, 2, range).length, 9);
  assert.equal(nearSet(0, 0, 2, range)[0], '0_0');
  const s = nearSet(0, 0, 1, range);
  assert.deepEqual(s.slice(0, 5), ['0_0', '-1_0', '0_-1', '0_1', '1_0']);
});

test('updateLoaded', () => {
  const loaded = new Set(['3_0', '4_0', '0_0']);
  const r = updateLoaded(loaded, 0, 0, 2, range);
  assert.ok(!r.unload.includes('3_0'));
  assert.ok(r.unload.includes('4_0'));
  assert.ok(!r.load.includes('0_0'));
  assert.equal(r.load.length, 24);
  assert.equal(r.load[0], '-1_0');
});

test('nearSet and updateLoaded leave out tiles without files', () => {
  const has = key => key !== '1_0';
  assert.equal(nearSet(0, 0, 1, range, has).length, 8);
  assert.ok(!updateLoaded(new Set(), 0, 0, 1, range, has).load.includes('1_0'));
});
