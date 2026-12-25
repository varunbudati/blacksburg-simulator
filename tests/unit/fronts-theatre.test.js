// The theatre's front, on a made-up house as wide as the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import college from '../../src/realistic/fronts-data/college.js';
import { frontDress, addFront } from '../../src/realistic/fronts.js';
import { drawn, record, all, geometry, FLAT } from './front-kit.js';
import { overlaps } from './overlaps.js';
import { rayTree } from './rays.js';
import { UPPER } from '../../src/world/batch.js';

const W = 7.3, DEPTH = 8, TOP = 8.5;
const RING = [0, 0, 73, 0, 73, 80, 0, 80]; // decimetres
const flat = { v: FLAT.v.map((v, i) => (i % 3 === 0 && v === 120 ? 73 : i % 3 === 2 ? 900 : v)), f: FLAT.f };
const theatre = { ...college.find((e) => e.extras.includes('theatre')), id: 'w1', walls: [[0, DEPTH, W, DEPTH]] };

function front(detail) {
  const { B, dress, rec } = drawn(record(flat, RING)), from = B.n;
  const tris = addFront(B, 0, rec, theatre, frontDress(dress, [theatre]), { paving: () => 0, detail });
  return { B, from, tris };
}

test('the theatre keeps to its budget in both profiles', () => {
  assert.ok(front(1).tris <= 1600, `${front(1).tris} detailed`);
  assert.ok(front(0).tris <= 1100, `${front(0).tris} smooth`);
});

test('no faces of the theatre lie over each other', () => {
  for (const detail of [1, 0]) {
    const found = overlaps(geometry(front(detail).B), (x, z) => [x, z], 0.004);
    assert.deepEqual(found, [], `detail ${detail}`);
  }
});

test('the ground floor is closed, with its doorway set 2 m back', () => {
  const cast = rayTree(geometry(front(1).B));
  const depth = (s, y) => cast([s, y, DEPTH + 1], [0, 0, -1], 6).front - 1;
  for (let s = 0.03; s < W; s += 0.06) {
    for (let y = 0.05; y < 3.55; y += 0.1) assert.ok(depth(s, y) < 2.01, `a hole at ${s.toFixed(2)}, ${y.toFixed(2)}`);
  }
  assert.ok(Math.abs(depth(W / 2, 1.4) - 2) < 0.12, `${depth(W / 2, 1.4)} at the doors`);
  assert.ok(Math.abs(depth(0.3, 1.4)) < 0.1, 'the wall beside them');
});

test('the marquee hangs over head height and no farther out than 1.8 m', () => {
  for (const detail of [1, 0]) {
    const { B, from } = front(detail);
    const out = all(B, from).filter((p) => p.z > DEPTH + 0.25);
    assert.ok(out.some((p) => p.z > DEPTH + 1.6), 'no marquee');
    for (const p of out) assert.ok(p.z <= DEPTH + 1.8 && p.y >= 3.25, `${(p.z - DEPTH).toFixed(2)} m out, ${p.y.toFixed(2)} m up`);
  }
});

test('two heads stand above the parapet, and the windows keep their glass', () => {
  const { B, from } = front(1), points = all(B, from);
  const heads = points.filter((p) => p.y > 9.55);
  assert.ok(heads.some((p) => p.x < W / 2 - 1.5) && heads.some((p) => p.x > W / 2 + 1.5));
  assert.ok(heads.every((p) => Math.abs(Math.abs(p.x - W / 2) - 2.05) < 0.45 && p.y > TOP));
  // the engine blanks the wall in the front's plane: the three panes are to keep their window type
  assert.equal(points.filter((p) => p.kind === UPPER && p.type === 4).length, 12);
});
