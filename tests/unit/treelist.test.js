import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleTrees } from '../../tools/lib/treelist.mjs';

const sq = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const base = { woods: [], buildings: [], paths: [], tileRange: { tx0: -1, tz0: -1, tx1: 1, tz1: 1 }, size: 256 };
const at = (x, z, kind = 0) => ({ x, z, kind });
const run = (o) => assembleTrees({ ...base, mapped: [], ...o });

test('a mapped trunk inside a building footprint is dropped, one in a courtyard hole or outside stays', () => {
  const ring = sq(10, 10, 50, 50), hole = sq(25, 25, 35, 35);
  const { trees, stats } = run({ buildings: [[ring, hole]], mapped: [at(15, 15), at(30, 30), at(60, 60)] });
  assert.equal(stats.droppedInBuildings, 1);
  assert.deepEqual(trees.map((t) => [t.x, t.z]).sort((a, b) => a[0] - b[0]), [[30, 30], [60, 60]]);
});

test('a mapped trunk in the drawn strip of a walk, steps or a narrow road is dropped; wide roads and other kinds keep theirs', () => {
  const line = (k, w) => ({ k, w, pts: [0, 100, 200, 100] });
  const dropsAt = (path, dz) => run({ paths: [path], mapped: [at(100, 100 + dz)] }).trees.length === 0;
  assert.ok(dropsAt(line('walk', 2), 0.9), 'walk, inside the strip');
  assert.ok(!dropsAt(line('walk', 2), 1.2), 'walk, just outside the strip');
  assert.ok(dropsAt(line('steps', 2), 0.5));
  assert.ok(dropsAt(line('road', 3.3), 1.5), 'narrow road');
  assert.ok(!dropsAt(line('road', 24), 9.5), 'a 24 m road keeps its verge trees');
  assert.ok(!dropsAt(line('road', 6), 2.5), 'a 6 m road is not narrow');
  assert.ok(!dropsAt(line('stream', 2), 0.5));
  assert.ok(!dropsAt(line('mall', 5), 1));
  assert.equal(run({ paths: [line('walk', 2)], mapped: [at(100, 100.5), at(100, 110)] }).stats.droppedOnPaths, 1);
});

test('every tree lands in the tile that holds it, out-of-range trees are left out, positions are decimetres from the corner', () => {
  const { trees } = run({ mapped: [at(300.04, -10.06, 1), at(5000, 0)] });
  assert.equal(trees.length, 1);
  assert.deepEqual([trees[0].tx, trees[0].tz, trees[0].xdm, trees[0].zdm, trees[0].kind], [1, -1, 440, 2459, 1]);
});

test('the per-tile cap holds with mapped trees counted first and the scattered trees thinned evenly', () => {
  const wood = { rings: [sq(0, 0, 256, 256)] };
  const mapped = Array.from({ length: 30 }, (_, i) => at(200 + (i % 6) * 8, 10 + Math.floor(i / 6) * 8));
  const full = run({ woods: [wood], mapped, cap: 1e9 });
  assert.ok(full.stats.scattered > 120);
  const { trees, stats } = run({ woods: [wood], mapped, cap: 100 });
  assert.equal(trees.filter((t) => t.tx === 0 && t.tz === 0).length, 100);
  assert.equal(stats.mapped, 30);
  assert.equal(trees.filter((t) => !t.mapped && t.tx === 0 && t.tz === 0).length, 70);
  assert.equal(stats.busiest, 100);
  const sc = trees.filter((t) => !t.mapped);
  const west = sc.filter((t) => t.xdm < 1280).length;
  assert.ok(west > 20 && west < 50, `scattered trees are not stripped from one side: ${west} of 70 in the west half`);
  const keep = new Set(full.trees.map((t) => `${t.xdm},${t.zdm}`));
  assert.ok(sc.every((t) => keep.has(`${t.xdm},${t.zdm}`)), 'the survivors are trees of the uncapped list');
});

test('mapped trees are never thinned by the cap', () => {
  const mapped = Array.from({ length: 20 }, (_, i) => at(10 + i * 3, 10));
  assert.equal(run({ mapped, cap: 5 }).trees.length, 20);
});

test('scattered trees keep 3 m from the mapped trees that stayed, and out of blocking areas; dropped mapped trees block nothing', () => {
  const wood = { rings: [sq(0, 0, 200, 200)] };
  const water = [sq(100, 100, 160, 160)];
  const mapped = [at(50, 50), at(52.5, 52.5)];
  const { trees } = run({ woods: [wood], mapped, blockAreas: [water] });
  const sc = trees.filter((t) => !t.mapped);
  assert.ok(sc.length > 500);
  for (const t of sc) {
    assert.ok(!(t.x > 100 && t.x < 160 && t.z > 100 && t.z < 160), 'a tree in the water');
    for (const m of mapped) assert.ok(Math.hypot(t.x - m.x, t.z - m.z) >= 3, 'a tree within 3 m of a mapped tree');
  }
  const dropped = run({ woods: [wood], mapped: [at(50, 50)], buildings: [[sq(40, 40, 60, 60)]] });
  assert.equal(dropped.stats.droppedInBuildings, 1);
  assert.ok(dropped.trees.some((t) => Math.hypot(t.x - 50, t.z - 50) < 3) === false, 'the building keeps trees out anyway');
});

test('the cap may differ by tile', () => {
  const woods = [{ rings: [sq(0, 0, 512, 256)] }];
  const { trees } = run({ woods, cap: (key) => (key === '0_0' ? 100 : 40) });
  assert.equal(trees.filter((t) => t.tx === 0 && t.tz === 0).length, 100);
  assert.equal(trees.filter((t) => t.tx === 1 && t.tz === 0).length, 40);
});

test('trees are only put in the baked tiles', () => {
  const woods = [{ rings: [sq(0, 0, 512, 256)] }];
  const { trees, stats } = run({ woods, mapped: [at(10, 10), at(300, 10)], keys: new Set(['0_0']) });
  assert.ok(trees.length > 100 && trees.every((t) => t.tx === 0 && t.tz === 0));
  assert.equal(stats.mapped, 1);
});

test('a mapped tree well inside a town street is dropped, one at its edge or on a wide road stays', () => {
  const dropped = (w, dz) => run({ paths: [{ k: 'road', w, pts: [50, 100, 150, 100] }], mapped: [at(100, 100 + dz)] }).trees.length === 0;
  for (const w of [6.6, 7, 8]) {
    assert.ok(dropped(w, 0.1) && dropped(w, -(w / 2 - 0.85)), `${w} m road`);
    assert.ok(!dropped(w, w / 2 - 0.65), `edge of a ${w} m road`);
  }
  assert.ok(!dropped(9, 0.1), 'a wide road keeps its median trees');
});

