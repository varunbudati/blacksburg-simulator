import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCircle, segmentHit, pushOutside, findOpenGround } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';

const R = 0.35, EPS = 1e-6;
const walls = (...segs) => [Float32Array.from(segs.flat())];
const WIDE = { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 };
const rest = (x = 0, z = 0) => ({ x, y: 0, z, yaw: 0, vx: 0, vz: 0, phase: 0 });
const intent = (o = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, openMap: false, ...o });
const envFor = w => ({ heightAt: () => 0, resolve: (x, z, r) => resolveCircle(x, z, r, w), worldBounds: WIDE });
const distToSeg = (px, pz, [ax, az, bx, bz]) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

test('pushes out to the radius', () => {
  const w = walls([0, 0, 20, 0]); // along +x at z = 0
  const [x, z] = resolveCircle(10, 0.2, R, w);
  assert.ok(Math.abs(x - 10) < EPS);
  assert.ok(Math.abs(z - R) < EPS, `z ${z}`);
  const [, z2] = resolveCircle(10, -0.2, R, w);
  assert.ok(Math.abs(z2 + R) < EPS, `z ${z2}`);
});

test('leaves a clear circle alone', () => {
  const [x, z] = resolveCircle(10, 1, R, walls([0, 0, 20, 0]));
  assert.deepEqual([x, z], [10, 1]);
});

test('slides', () => {
  const w = walls([-10, 0, 10, 0]); // a 20 m wall; walk toward it at 45 degrees
  let s = rest(-8, -1); // 1 m from the wall
  const it = intent({ moveZ: 1, moveX: 0 });
  // viewYaw 3 * pi / 4 looks south-east (forward = (sin, -cos) = (0.707, 0.707)).
  for (let i = 0; i < 120; i++) {
    s = stepPlayer(s, it, 0.75 * Math.PI, 1 / 60, envFor(w));
    assert.ok(distToSeg(s.x, s.z, [-10, 0, 10, 0]) >= R - EPS, `distance ${distToSeg(s.x, s.z, [-10, 0, 10, 0])}`);
  }
  assert.ok(s.x - -8 > 3, `moved ${s.x + 8} m along the wall`);
  assert.ok(s.z <= -R + EPS, `z ${s.z}: the player reached the wall`);
});

test('corners', () => {
  const w = walls([0, 0, 10, 0], [10, 0, 10, 10]); // an outward corner at (10, 0)
  for (const [x, z] of [[10.1, -0.1], [10.2, -0.2], [9.9, -0.05], [10.05, 0.05], [10.3, -0.01]]) {
    const [rx, rz] = resolveCircle(x, z, R, w);
    for (const seg of [[0, 0, 10, 0], [10, 0, 10, 10]]) assert.ok(distToSeg(rx, rz, seg) >= R - EPS, `from ${x},${z}: ${distToSeg(rx, rz, seg)}`);
  }
});

test('no tunnelling at RUN', () => {
  const w = walls([-10, 0, 10, 0], [-10, 0.2, 10, 0.2]); // 0.2 m thick, heading south (+z) from z = -5 means viewYaw pi
  let s = rest(0, -5);
  for (let i = 0; i < 100; i++) {
    s = stepPlayer(s, intent({ moveZ: 1, run: true }), Math.PI, 0.05, envFor(w));
    assert.ok(s.z < 0.1, `z ${s.z} at step ${i}`);
  }
  assert.equal(MOVE.RUN, 7.2);
});

test('no tunnelling after a hidden tab', () => {
  const w = walls([-10, 0, 10, 0], [-10, 0.2, 10, 0.2]);
  let s = rest(0, -0.5);
  for (let i = 0; i < 50; i++) s = stepPlayer(s, intent({ moveZ: 1, run: true }), Math.PI, 0.05, envFor(w));
  s = stepPlayer(s, intent({ moveZ: 1, run: true }), Math.PI, 2, envFor(w));
  assert.ok(s.z < 0.1, `z ${s.z}`);
});

test('recovers from inside', () => {
  const ring = [-5, -5, 5, -5, 5, 5, -5, 5];
  const [x, z] = pushOutside(0.1, 0.2, R, [ring]);
  assert.ok(Math.max(Math.abs(x), Math.abs(z)) > 5, `${x},${z}`);
  assert.ok(Math.hypot(x - 0.1, z - 0.2) <= 5.35 + 0.2 + 1e-9);
  const [cx, cz] = pushOutside(0, 0, R, [ring]);
  assert.ok(Math.max(Math.abs(cx), Math.abs(cz)) > 5);
  assert.ok(Math.hypot(cx, cz) <= 5.35 + EPS, `${Math.hypot(cx, cz)} m`);
});

test('boom hit', () => {
  const t = segmentHit(0, 0, 4, 0, walls([2, -3, 2, 3]));
  assert.ok(Math.abs(t - 0.5) < 0.01, `${t}`);
  assert.equal(segmentHit(0, 0, 4, 0, walls([5, -3, 5, 3])), null);
  assert.ok(Math.abs(segmentHit(0, 0, 4, 0, walls([3, -3, 3, 3], [1, -3, 1, 3])) - 0.25) < 1e-9, 'the first wall crossed');
});

test('open ground, small', () => {
  const blocked = (x, z) => Math.hypot(x - 100, z - 50) < 5;
  const [x, z] = findOpenGround(100, 50, blocked, 0, 0);
  const d = Math.hypot(x - 100, z - 50);
  assert.ok(d >= 5 && d <= 6, `${d} m`);
});

test('open ground, large', () => {
  const blocked = (x, z) => Math.abs(x) <= 35 && Math.abs(z) <= 35;
  const [x, z] = findOpenGround(0, 0, blocked, -200, 0);
  assert.ok(!blocked(x, z));
  assert.ok(x < -35, `${x}`);
});

test('open ground, clear', () => {
  assert.deepEqual(findOpenGround(3, 4, () => false, 0, 0), [3, 4]);
});

test('open ground always returns a point', () => {
  const [x, z] = findOpenGround(3, 4, () => true, 0, 0);
  assert.ok(Number.isFinite(x) && Number.isFinite(z));
  const [a, b] = findOpenGround(0, 0, () => true, 0, 0);
  assert.ok(Number.isFinite(a) && Number.isFinite(b));
});
