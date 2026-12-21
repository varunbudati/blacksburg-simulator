import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scatterTrees, treeHash, treeHeight } from '../../tools/lib/scatter.mjs';
import { pointInRings } from '../../src/shared/poly.js';

const sq = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const bigWood = { rings: [sq(-20, -20, 600, 600)] };
const building = sq(100, 100, 140, 130);
const walk = { pts: [0, 250, 600, 250], w: 3 };
const road = { pts: [300, 0, 300, 600], w: 8 };
const blockers = { rings: [building], lines: [walk, road] };

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

test('repeatable: the same seed gives the same list', () => {
  const a = scatterTrees([bigWood], blockers, 7), b = scatterTrees([bigWood], blockers, 7);
  assert.ok(a.length > 100);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, scatterTrees([bigWood], blockers, 8));
});

test('stays in the wood', () => {
  const wood = { rings: [sq(0, 0, 200, 200), sq(80, 80, 120, 120)] }; // with a clearing
  const trees = scatterTrees([wood], { rings: [], lines: [] }, 3);
  assert.ok(trees.length > 20);
  for (const [x, z] of trees) assert.ok(pointInRings(wood.rings, x, z), `${x},${z} is outside the wood`);
});

test('keeps clear of buildings and paths', () => {
  const trees = scatterTrees([bigWood], blockers, 1);
  for (const [x, z] of trees) {
    assert.ok(!pointInRings([building], x, z), `tree inside the building at ${x},${z}`);
    for (const l of blockers.lines) {
      const d = segDist(x, z, l.pts[0], l.pts[1], l.pts[2], l.pts[3]);
      assert.ok(d > l.w / 2 + 1, `tree ${d.toFixed(2)} m from a path of width ${l.w}`);
    }
  }
});

test('spacing: no two trees are closer than 3 m', () => {
  const trees = scatterTrees([bigWood], blockers, 5);
  let min = Infinity;
  for (let i = 0; i < trees.length; i++) for (let j = i + 1; j < trees.length; j++) min = Math.min(min, Math.hypot(trees[i][0] - trees[j][0], trees[i][1] - trees[j][1]));
  assert.ok(min >= 3, `closest pair ${min.toFixed(2)} m`);
});

test('cap: a wood covering a whole tile gives at most 400 trees for that tile', () => {
  const wood = { rings: [sq(-300, -300, 600, 600)] };
  const trees = scatterTrees([wood], { rings: [], lines: [] }, 11);
  const perTile = new Map();
  for (const [x, z] of trees) { const k = `${Math.floor(x / 256)}_${Math.floor(z / 256)}`; perTile.set(k, (perTile.get(k) || 0) + 1); }
  assert.ok(perTile.get('0_0') > 150, `tile 0_0 got ${perTile.get('0_0')}, the wood should be well filled`);
  for (const [k, n] of perTile) assert.ok(n <= 400, `tile ${k} has ${n} trees`);
});

test('kind follows the wood leaf type, and height follows the mapped-tree rule', () => {
  const conifer = scatterTrees([{ rings: [sq(0, 0, 150, 150)], leaf: 1 }], { rings: [], lines: [] }, 2);
  assert.ok(conifer.length && conifer.every((t) => t[3] === 1));
  const broad = scatterTrees([{ rings: [sq(0, 0, 150, 150)], leaf: 0 }], { rings: [], lines: [] }, 2);
  assert.ok(broad.every((t) => t[3] === 0));
  const mixed = scatterTrees([{ rings: [sq(0, 0, 400, 400)] }], { rings: [], lines: [] }, 2);
  const share = mixed.filter((t) => t[3] === 1).length / mixed.length;
  assert.ok(share > 0.1 && share < 0.4, `conifer share ${share}`);
  for (const [x, z, h] of mixed) {
    assert.ok(h >= 7 && h <= 14);
    assert.equal(h, treeHeight(Math.round(x * 10) % 2560, Math.round(z * 10) % 2560));
  }
  assert.ok(treeHash(1, 2) >= 0 && treeHash(1, 2) < 1);
});
