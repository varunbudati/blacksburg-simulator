import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ringArea, ringCentroid, pointInRings, pointInside, simplifyDP,
  clipLineToRect, clipRingToRect, obb, splitSegmentByBand,
} from '../../src/shared/poly.js';

const square = [0, 0, 10, 0, 10, 10, 0, 10];
const reverse = (flat) => {
  const out = [];
  for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i], flat[i + 1]);
  return out;
};
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const len = (p) => Math.hypot(p[2] - p[0], p[3] - p[1]);

test('ringArea is the plain shoelace sum', () => {
  assert.equal(ringArea(square), 100);
  assert.equal(ringArea(reverse(square)), -100);
});

test('ringCentroid', () => {
  const [x, z] = ringCentroid([0, 0, 20, 0, 20, 10, 0, 10]);
  near(x, 10);
  near(z, 5);
});

test('pointInRings is even-odd, so holes are outside', () => {
  const hole = [4, 4, 6, 4, 6, 6, 4, 6];
  assert.equal(pointInRings([square, hole], 2, 2), true);
  assert.equal(pointInRings([square, hole], 5, 5), false);
  assert.equal(pointInRings([square, hole], 12, 5), false);
});

test('pointInside returns a point that pointInRings accepts', () => {
  const hole = [3, 3, 7, 3, 7, 7, 3, 7];
  const p = pointInside([square, hole]);
  assert.equal(pointInRings([square, hole], p[0], p[1]), true);
  // a C shape whose centroid is outside it
  const c = [0, 0, 10, 0, 10, 2, 2, 2, 2, 8, 10, 8, 10, 10, 0, 10];
  const q = pointInside([c]);
  assert.equal(pointInRings([c], q[0], q[1]), true);
});

test('simplifyDP at 0.5 drops a midpoint 0.1 m off a straight edge and keeps a right-angle corner', () => {
  const line = simplifyDP([0, 0, 5, 0.1, 10, 0, 10, 10], 0.5, false);
  assert.deepEqual(line, [0, 0, 10, 0, 10, 10]);
  const ring = simplifyDP([0, 0, 5, 0.1, 10, 0, 10, 10, 0, 10], 0.5, true);
  assert.equal(ring.length, 8);
  assert.deepEqual(ring.slice(0, 2), [0, 0]);
  assert.ok(!ring.includes(0.1));
});

test('clipLineToRect splits a line that leaves and re-enters', () => {
  const rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  // inside, out the top, back in
  const pieces = clipLineToRect([2, 5, 2, 15, 8, 15, 8, 5], rect);
  assert.equal(pieces.length, 2);
  assert.deepEqual(pieces[0], [2, 5, 2, 10]);
  assert.deepEqual(pieces[1], [8, 10, 8, 5]);
  assert.deepEqual(clipLineToRect([20, 20, 30, 30], rect), []);
});

test('clipRingToRect', () => {
  const rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  const out = clipRingToRect([-5, -5, 5, -5, 5, 5, -5, 5], rect);
  near(Math.abs(ringArea(out)), 25);
  assert.deepEqual(clipRingToRect([20, 20, 30, 20, 30, 30], rect), []);
});

test('obb of a 20 x 10 rectangle turned 30 degrees', () => {
  const a = Math.PI / 6;
  const c = Math.cos(a), s = Math.sin(a);
  const pts = [[-10, -5], [10, -5], [10, 5], [-10, 5]].flatMap(([u, v]) => [50 + u * c - v * s, 70 + u * s + v * c]);
  const box = obb(pts);
  near(box.halfW, 10, 0.01);
  near(box.halfD, 5, 0.01);
  near(box.cx, 50, 0.01);
  near(box.cz, 70, 0.01);
  near(Math.cos(2 * (box.angle - a)), 1, 1e-6);
});

test('splitSegmentByBand', () => {
  const band = { ax: 0, az: 0, bx: 10, bz: 0, halfW: 2 };
  const hit = splitSegmentByBand(5, -10, 5, 10, band);
  assert.equal(hit.inside.length, 1);
  near(len(hit.inside[0]), 4);
  assert.equal(hit.outside.length, 2);
  near(len(hit.outside[0]) + len(hit.outside[1]), 16);
  const miss = splitSegmentByBand(20, -10, 20, 10, band);
  assert.equal(miss.inside.length, 0);
  assert.equal(miss.outside.length, 1);
  assert.deepEqual(miss.outside[0], [20, -10, 20, 10]);
});
