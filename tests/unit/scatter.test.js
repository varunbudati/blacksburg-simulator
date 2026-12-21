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

test('keeps clear of buildings, water, pitches, paving, parking, paths and mapped trees', () => {
  const water = [sq(400, 400, 440, 440), sq(410, 410, 420, 420)], pitch = sq(450, 100, 500, 140), paving = sq(50, 400, 90, 430), parking = sq(150, 450, 190, 480);
  const mapped = [[200, 200], [210.5, 205], [350, 120]];
  const all = { rings: [building, water, pitch, paving, parking], lines: blockers.lines, points: mapped };
  const trees = scatterTrees([bigWood], all, 1);
  assert.ok(trees.length > 1000);
  for (const [x, z] of trees) {
    assert.ok(!pointInRings([building], x, z), `tree inside the building at ${x},${z}`);
    assert.ok(!pointInRings(water, x, z) || pointInRings([water[1]], x, z), 'tree in water (an island is allowed)');
    for (const r of [pitch, paving, parking]) assert.ok(!pointInRings([r], x, z), `tree on a flat area at ${x},${z}`);
    for (const l of blockers.lines) {
      const d = segDist(x, z, l.pts[0], l.pts[1], l.pts[2], l.pts[3]);
      assert.ok(d > l.w / 2 + 1, `tree ${d.toFixed(2)} m from a path of width ${l.w}`);
    }
    for (const [mx, mz] of mapped) assert.ok(Math.hypot(x - mx, z - mz) >= 3, `tree ${Math.hypot(x - mx, z - mz).toFixed(2)} m from a mapped tree`);
  }
  // every kind of blocker did something: without it the same seed puts trees there
  const free = scatterTrees([bigWood], { rings: [], lines: [] }, 1);
  const inArea = (t) => pointInRings([pitch], t[0], t[1]) || pointInRings([paving], t[0], t[1]) || pointInRings([parking], t[0], t[1]) || (pointInRings(water, t[0], t[1]) && !pointInRings([water[1]], t[0], t[1]));
  assert.ok(free.some(inArea), 'the areas hold trees when they are not blockers');
  assert.ok(free.some((t) => Math.hypot(t[0] - 200, t[1] - 200) < 3), 'the point blocker mattered');
});

test('spacing: no two trees are closer than 3 m', () => {
  const trees = scatterTrees([bigWood], blockers, 5);
  let min = Infinity;
  for (let i = 0; i < trees.length; i++) for (let j = i + 1; j < trees.length; j++) min = Math.min(min, Math.hypot(trees[i][0] - trees[j][0], trees[i][1] - trees[j][1]));
  assert.ok(min >= 3, `closest pair ${min.toFixed(2)} m`);
});

// the tile a tree is stored in: from its position rounded to a decimetre, as the bake does
const tileOf = ([x, z]) => `${Math.floor(Math.round(x * 10) / 2560)}_${Math.floor(Math.round(z * 10) / 2560)}`;
const countBy = (trees) => { const m = new Map(); for (const t of trees) m.set(tileOf(t), (m.get(tileOf(t)) || 0) + 1); return m; };
const wholeTile = { rings: [sq(-300, -300, 600, 600)] };
const open = { rings: [], lines: [] };

test('cap: no tile goes over the cap, the survivors are some of the uncapped trees, thinned evenly', () => {
  const all = scatterTrees([wholeTile], open, 11, { cap: Infinity });
  const capped = scatterTrees([wholeTile], open, 11, { cap: 50 });
  assert.ok(countBy(all).get('0_0') > 150, 'the uncapped tile is well over the small cap');
  for (const [k, n] of countBy(capped)) assert.ok(n <= 50, `tile ${k} has ${n}`);
  assert.equal(countBy(capped).get('0_0'), 50);
  const key = (t) => t.join();
  const allKeys = new Set(all.map(key));
  assert.ok(capped.every((t) => allKeys.has(key(t))), 'capped is a subset of uncapped');
  const tile = capped.filter((t) => tileOf(t) === '0_0');
  const west = tile.filter((t) => t[0] < 128).length, north = tile.filter((t) => t[1] < 128).length;
  assert.ok(west >= 15 && west <= 35 && north >= 15 && north <= 35, `uneven: ${west} of 50 in the west half, ${north} in the north half`);
});

test('cap: the default cap is 1,200 per tile, and mapped trees already in a tile use up its room', () => {
  const dense = scatterTrees([wholeTile], open, 13, { cap: Infinity });
  assert.ok(countBy(dense).get('0_0') > 700, 'a whole-tile wood is dense');
  for (const [k, n] of countBy(scatterTrees([wholeTile], open, 13))) assert.ok(n <= 1200, `tile ${k} has ${n}`);
  const reserved = new Map([['0_0', 30]]);
  const trees = scatterTrees([wholeTile], open, 11, { cap: 500, reserved });
  assert.equal(countBy(trees).get('0_0'), 470);
  assert.equal(countBy(scatterTrees([wholeTile], open, 11, { cap: 500, reserved: new Map([['0_0', 600]]) })).get('0_0') || 0, 0);
});

test('density: about 200 trees per hectare, no hectare of a big wood below 120 or above 300', () => {
  const trees = scatterTrees([{ rings: [sq(-500, -500, 500, 500)] }], open, 4, { cap: Infinity });
  const inner = trees.filter((t) => t[0] >= -400 && t[0] < 400 && t[1] >= -400 && t[1] < 400);
  const mean = inner.length / 64;
  assert.ok(mean >= 170 && mean <= 230, `mean ${mean.toFixed(1)} per hectare`);
  const hectares = new Map();
  for (const t of inner) { const k = `${Math.floor(t[0] / 100)},${Math.floor(t[1] / 100)}`; hectares.set(k, (hectares.get(k) || 0) + 1); }
  assert.equal(hectares.size, 64);
  for (const [k, n] of hectares) assert.ok(n >= 120 && n <= 300, `hectare ${k} holds ${n}`);
  // not rows: along any grid line the trees do not line up (the spread of x within one 4 m column is wide)
  const cols = new Map();
  for (const t of inner) { const c = Math.floor(t[0] / 4); (cols.get(c) || cols.set(c, []).get(c)).push(t[1]); }
  let strict = 0;
  for (const zs of cols.values()) { zs.sort((a, b) => a - b); const gaps = zs.slice(1).map((v, i) => v - zs[i]); const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - gaps.reduce((p, q) => p + q, 0) / gaps.length) ** 2, 0) / gaps.length); if (sd < 1) strict++; }
  assert.ok(strict < cols.size * 0.05, `${strict} of ${cols.size} columns have evenly spaced trees`);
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
