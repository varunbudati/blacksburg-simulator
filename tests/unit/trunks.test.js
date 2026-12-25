import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRUNK, trunksOf, walkLines, clearTrunks } from '../../src/shared/trunks.js';
import { resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';

const list = (set) => Array.from({ length: set.length / 3 }, (_, i) => [...set.slice(3 * i, 3 * i + 3)].map((v) => Math.round(v * 1000) / 1000));
const circles = (...c) => Float32Array.from(c.flat());
const env = (walls, trunks) => ({
  heightAt: () => 0, resolve: (x, z, r) => resolveCircle(x, z, r, walls, trunks),
  worldBounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
});
function walk(e, x, z, yaw, seconds) {
  let s = { x, z, y: 0, yaw: 0, vx: 0, vz: 0 };
  for (let i = 0; i < seconds * 60; i++) s = stepPlayer(s, { moveX: 0, moveZ: 1 }, yaw, 1 / 60, e);
  return s;
}

test('a trunk stands where the tree does, its radius from the tree\'s width within limits', () => {
  const set = trunksOf({ t: [100, 200, 10, 0, 0, 0, 2, 1, 2560, 5, 40, 0, 50, 50, 18, 0] }, 1, -1);
  assert.ok(set instanceof Float32Array);
  assert.deepEqual(list(set), [[266, -236, 0.28], [256, -256, TRUNK.min], [512, -255.5, TRUNK.max], [261, -251, 0.448]]);
  assert.equal(trunksOf({}, 0, 0).length, 0);
  assert.equal(trunksOf(null, 0, 0).length, 0);
});

test('walk lines are the mapped paths and the walks of the road record, in world metres', () => {
  const lines = walkLines({ p: [{ k: 'footway', w: 2, pts: [0, 0, 100, 0, 100, 100] }] }, 1, 0);
  assert.deepEqual([...lines], [256, 0, 266, 0, 266, 0, 266, 10]);
  const road = walkLines({ p: [], r: { v: 1, w: [{ p: [0, 0, 50, 0] }] } }, 0, 0);
  assert.deepEqual([...road], [0, 0, 5, 0]);
});

test('a walker goes round a trunk', () => {
  const s = walk(env([], [circles([0.2, -3, 0.4])]), 0, 0, 0, 3); // northward, a little left of its middle
  assert.ok(s.z < -7, `reached ${s.z}`);
  assert.ok(Math.hypot(s.x - 0.2, s.z + 3) > 0.4 + MOVE.RADIUS);
});

test('a walker inside a trunk is pushed out, standing still or walking', () => {
  for (const [x, z] of [[0, 0], [0.1, -0.2]]) {
    const e = env([], [circles([0, 0, 0.5])]);
    const s = stepPlayer({ x, z, y: 0, yaw: 0, vx: 0, vz: 0 }, { moveX: 0, moveZ: 0 }, 0, 1 / 60, e);
    assert.ok(Math.hypot(s.x, s.z) >= 0.5 + MOVE.RADIUS - 1e-6, `held at ${s.x}, ${s.z}`);
  }
});

const clear = (trunks, { walls = [], lines = [], others = [trunks] } = {}) => list(clearTrunks(trunks, { walls, lines, others }));
const gap = 2 * MOVE.RADIUS + 0.2;

test('a trunk that leaves a walker no room beside a wall is not solid', () => {
  const wall = Float32Array.of(-10, 0, 10, 0);
  const near = 0.3 + gap - 0.05, far = 0.3 + gap + 0.05;
  assert.deepEqual(clear(circles([0, near, 0.3], [5, far, 0.3], [5, -near, 0.3]), { walls: [wall] }).map((c) => c[1]), [Math.round(far * 1000) / 1000]);
});

test('of two trunks too close to walk between, one stays: the thicker, else the first by place', () => {
  const close = circles([0, 0, 0.3], [0.6 + gap - 0.05, 0, 0.5]);
  assert.deepEqual(clear(close).map((c) => c[2]), [0.5]);
  assert.deepEqual(clear(circles([1.4, 0, 0.3], [0, 0, 0.3])), [[0, 0, 0.3]]);
  assert.equal(clear(circles([0, 0, 0.3], [0.8 + gap, 0, 0.5])).length, 2);
});

test('a trunk of the next tile counts, and is not itself answered for', () => {
  const own = circles([0, 0, 0.2]);
  assert.deepEqual(clear(own, { others: [own, circles([1, 0, 0.5])] }), []);
  assert.equal(clear(circles([1, 0, 0.5]), { others: [own, circles([1, 0, 0.5])] }).length, 1);
});

test('the middle of a walk is left clear, and a trunk at its side stays', () => {
  const lines = [Float32Array.of(-10, 0, 10, 0)];
  const reach = 0.3 + MOVE.RADIUS + 0.1;
  assert.deepEqual(clear(circles([0, reach - 0.05, 0.3], [5, reach + 0.05, 0.3]), { lines }).map((c) => c[0]), [5]);
});

test('with the rule nobody is caught: from inside any kept trunk the push ends clear of walls and trunks', () => {
  const walls = [Float32Array.of(0, -1, 20, -1, 0, -1, 0, 20)];
  const raw = [];
  for (let i = 0; i < 900; i++) raw.push((i % 30) * 0.7 + (i % 7) * 0.05, Math.floor(i / 30) * 0.67, 0.15 + (i % 11) * 0.04);
  const trunks = clearTrunks(Float32Array.from(raw), { walls, lines: [], others: [Float32Array.from(raw)] });
  assert.ok(trunks.length > 30, `${trunks.length / 3} kept`);
  for (const [cx, cz, r] of list(trunks)) {
    for (let a = 0; a < 16; a++) {
      const [x, z] = resolveCircle(cx + Math.cos(a) * r, cz + Math.sin(a) * r, MOVE.RADIUS, walls, [trunks]);
      for (const [ox, oz, or] of list(trunks)) assert.ok(Math.hypot(x - ox, z - oz) >= or + MOVE.RADIUS - 0.002, `in a trunk at ${x}, ${z}`);
      assert.ok(x >= MOVE.RADIUS - 0.002 && z >= -1 + MOVE.RADIUS - 0.002, `in a wall at ${x}, ${z}`);
    }
  }
});
