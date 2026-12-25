import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEER, steerAxis, pedalAt, createPedals } from '../../src/player/touch-drive.js';
import { addTouch } from '../../src/player/touch.js';

const keys = (over = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, toggleCount: 0, handbrake: false, useCount: 0, resetCount: 0, ...over });

test('the stick steers by its sideways part alone', () => {
  assert.equal(steerAxis(100, 100 + STEER.DEAD), 0);
  assert.equal(steerAxis(100, 100 + STEER.RADIUS), 1);
  assert.equal(steerAxis(100, 100 - 3 * STEER.RADIUS), -1);
  assert.equal(steerAxis(100, 128), 0.5);
});

test('a pedal is held while a finger is on it', () => {
  const p = createPedals();
  p.down(1, 'gas');
  assert.deepEqual(p.read(), { moveZ: 1, handbrake: false });
  p.down(2, 'brake'); // the brake has the last word
  assert.deepEqual(p.read(), { moveZ: -1, handbrake: false });
  p.down(3, 'handbrake');
  assert.deepEqual(p.read(), { moveZ: -1, handbrake: true });
  p.up(2);
  p.up(3);
  assert.deepEqual(p.read(), { moveZ: 1, handbrake: false });
  p.up(9); // a finger it never had
  p.up(1);
  assert.deepEqual(p.read(), { moveZ: 0, handbrake: false });
});

test('a finger slides from pedal to pedal, and well off them holds nothing', () => {
  const p = createPedals();
  p.down(1, 'gas');
  p.move(1, null, true); // just over the edge
  assert.equal(p.read().moveZ, 1);
  p.move(1, 'brake', false);
  assert.equal(p.read().moveZ, -1);
  p.move(1, null, false);
  assert.equal(p.read().moveZ, 0);
  p.move(1, 'gas', false);
  assert.equal(p.read().moveZ, 1);
  p.move(2, 'brake', false); // a finger that did not go down on a pedal takes none
  assert.equal(p.read().moveZ, 1);
  p.release();
  p.move(1, 'gas', false);
  assert.equal(p.read().moveZ, 0);
});

test('where a finger is among the pedals', () => {
  const rects = { gas: { left: 0, right: 100, top: 0, bottom: 90 }, brake: { left: 0, right: 100, top: 100, bottom: 190 } };
  assert.equal(pedalAt(rects, 50, 45), 'gas');
  assert.equal(pedalAt(rects, 50, 150), 'brake');
  assert.equal(pedalAt(rects, 50, 95), null);
  assert.equal(pedalAt(rects, 50, 95, 16), 'gas');
  assert.equal(pedalAt(rects, 200, 45, 16), null);
});

test('in a car gas and full steering are both whole, and the buttons count', () => {
  const out = addTouch(keys(), { driving: true, moveX: 1, moveZ: 1, run: false, lookYaw: 0, lookPitch: 0, handbrake: true, useCount: 1, resetCount: 2 });
  assert.deepEqual([out.moveX, out.moveZ, out.handbrake, out.useCount, out.resetCount], [1, 1, true, 1, 2]);
  const both = addTouch(keys({ moveZ: 1 }), { driving: true, moveX: 0, moveZ: 1, run: false, lookYaw: 0, lookPitch: 0 });
  assert.equal(both.moveZ, 1);
  const flip = addTouch(keys(), { driving: false, moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCount: 1 });
  assert.deepEqual([flip.toggleCount, flip.toggleCamera], [1, true]);
});
