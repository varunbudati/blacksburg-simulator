import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICK, stickVector, addTouch } from '../../src/player/touch.js';

const R = STICK.RADIUS;
const length = v => Math.hypot(v.moveX, v.moveZ);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('stick: inside the dead zone the vector is zero', () => {
  assert.equal(R, 56);
  for (const [x, y] of [[100, 100], [107.9, 100], [100, 92.1], [105, 106]]) {
    assert.deepEqual(stickVector(100, 100, x, y, R), { moveX: 0, moveZ: 0, run: false });
  }
});

test('stick: a full drag up is forward', () => {
  assert.deepEqual(stickVector(100, 300, 100, 244, R), { moveX: 0, moveZ: 1, run: false });
  assert.deepEqual(stickVector(100, 300, 156, 300, R), { moveX: 1, moveZ: 0, run: false });
  assert.deepEqual(stickVector(100, 300, 100, 356, R), { moveX: 0, moveZ: -1, run: false });
});

test('stick: past 1.25 radii it runs, and the vector stays at length 1', () => {
  const v = stickVector(100, 300, 100, 220, R);
  assert.equal(v.run, true);
  near(length(v), 1);
  assert.equal(stickVector(100, 300, 100, 300 - 1.25 * R, R).run, false);
  assert.equal(stickVector(100, 300, 100, 300 - 1.25 * R - 0.5, R).run, true);
  near(length(stickVector(0, 0, 60, -60, R)), 1);
});

test('stick: just outside the dead zone the length is distance / radius, not eased up from 0', () => {
  const v = stickVector(100, 300, 100, 291.9, R);
  near(length(v), 8.1 / R);
  assert.ok(length(v) * 3.6 > 0.3, 'fast enough to walk');
});

test('touch joins the keyboard: vectors add, limited to length 1, look amounts add', () => {
  const base = { moveX: 1, moveZ: 0, run: false, lookYaw: 0.1, lookPitch: 0.2, toggleCount: 2 };
  const out = addTouch(base, { moveX: 0, moveZ: 1, run: true, lookYaw: 0.3, lookPitch: -0.1 });
  near(length(out), 1);
  near(out.moveX, out.moveZ);
  assert.equal(out.run, true);
  near(out.lookYaw, 0.4);
  near(out.lookPitch, 0.1);
  assert.equal(out.toggleCount, 2);
  const small = addTouch({ moveX: 0, moveZ: 0, run: true, lookYaw: 0, lookPitch: 0 }, { moveX: 0.2, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0 });
  assert.deepEqual([small.moveX, small.run], [0.2, true]);
});
