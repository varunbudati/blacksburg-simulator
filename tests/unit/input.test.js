// The keys, with the page's events faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../../src/player/input.js';

test('in a car Space is kept from the page, but not from a button of the error panel', () => {
  const heard = {};
  globalThis.addEventListener = (type, fn) => { heard[type] = fn; };
  globalThis.document = { addEventListener: () => {}, pointerLockElement: null };
  const input = createInput({ addEventListener: () => {} }, { pads: () => [] });
  input.enable({ lock: false });
  input.setDriving(true);
  const press = (type, inPanel) => {
    let kept = false;
    heard[type]({ code: 'Space', repeat: false, preventDefault: () => { kept = true; }, target: { closest: (s) => (inPanel && s === '#error' ? {} : null) } });
    return kept;
  };
  assert.deepEqual([press('keydown', false), press('keyup', false)], [true, true]);
  assert.deepEqual([press('keydown', true), press('keyup', true)], [false, false]);
  delete globalThis.addEventListener;
  delete globalThis.document;
});
