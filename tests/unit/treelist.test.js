import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assembleTrees, scanHeights } from '../../tools/lib/treelist.mjs';
import { scanTrees } from '../../tools/lib/world.mjs';
import { pointInRing } from '../../src/shared/poly.js';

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

// trees the laser scan shows
const seen = (x, z, h = 15, sure = false, needle = false) => ({ x, z, h, sure, needle });
const spots = (r) => r.trees.filter((t) => t.scan).map((t) => [t.x, t.z]);
const kept = (o, x = 100, z = 100, sure = false) => spots(run({ ...o, scan: [seen(x, z, 15, sure)] }));

test('a scan tree keeps its height, and its kind says whether it is needle-leaved', () => {
  const { trees, stats } = run({ scan: [seen(100, 100, 18.3), seen(200, 100, 9, false, true)] });
  assert.deepEqual(trees.map((t) => [t.h, t.kind, t.scan]), [[18.3, 0, true], [9, 1, true]]);
  assert.equal(stats.scan, 2);
});

test('a mapped tree wins over a scan tree within 5 m and takes the height of a peak within 3 m', () => {
  const scan = [seen(102, 100, 21), seen(104.5, 100, 16), seen(108, 100, 12)];
  const mapped = scanHeights([at(100, 100), at(150, 150)], scan);
  assert.deepEqual(mapped.map((m) => m.h), [21, undefined]);
  const { trees, stats } = run({ mapped, scan });
  assert.deepEqual(spots({ trees }), [[108, 100]]);
  assert.equal(trees.find((t) => t.x === 100).h, 21);
  assert.ok(trees.find((t) => t.x === 150).h >= 7, 'a mapped tree with no peak keeps a height by its place');
  assert.equal(stats.scanDropped.mapped, 2);
});

test('a mapped tree on ground kept plain or within 6 m of it keeps its own height', () => {
  const scan = [seen(100, 101, 21), seen(126, 100, 18), seen(128, 100, 16)];
  const mapped = scanHeights([at(100, 100), at(125.5, 100), at(127.5, 100)], scan, [sq(80, 80, 120, 120)]);
  assert.deepEqual(mapped.map((m) => m.h), [undefined, undefined, 16]);
});

test('no scan tree stands in a building, water or a pitch, or in a mapped wood', () => {
  const area = [sq(80, 80, 120, 120)];
  assert.equal(kept({ buildings: [area] }).length, 0);
  assert.equal(kept({ blockAreas: [area] }, 100, 100, true).length, 0);
  assert.equal(kept({ woods: [{ rings: area }] }).length, 0);
  assert.equal(kept({ buildings: [[sq(80, 80, 120, 120), sq(90, 90, 110, 110)]] }).length, 1, 'a courtyard takes a tree');
});

test('in parking and paving only a tree the scan is sure of is kept', () => {
  const paved = [[sq(80, 80, 120, 120)]];
  assert.equal(kept({ paved }).length, 0);
  assert.equal(kept({ paved }, 100, 100, true).length, 1);
});

test('no scan tree on ground kept plain or within 6 m of it', () => {
  const plain = [sq(80, 80, 120, 120)];
  assert.equal(kept({ plain }).length, 0);
  assert.equal(kept({ plain }, 125.5, 100).length, 0);
  assert.equal(kept({ plain }, 127, 100).length, 1);
});

test('a scan tree less than 1.5 m inside a paved strip moves to the nearer verge, one further in is dropped', () => {
  const walk = [{ k: 'walk', w: 6, pts: [0, 100, 200, 100] }]; // paving from 97 to 103
  const [[x, z]] = kept({ paths: walk }, 100, 102);
  assert.ok(z >= 103.2 && z <= 104 && Math.abs(x - 100) < 0.6, `moved to ${x}, ${z}`);
  assert.equal(kept({ paths: walk }, 100, 100.5).length, 0);
  assert.deepEqual(kept({ paths: walk }, 100, 104), [[100, 104]]);
  // carriageways, junctions, decks and sidewalks are told by taken()
  const taken = (x, z) => z > 97 && z < 103;
  const [[, road]] = kept({ taken }, 100, 98);
  assert.ok(road <= 96.8 && road > 96, `moved to z ${road}`);
  assert.equal(kept({ taken }, 100, 100).length, 0);
  assert.equal(kept({ taken, buildings: [[sq(80, 80, 120, 97)]] }, 100, 98).length, 0, 'no room on the near side');
});

test('a moved scan tree keeps 1.3 m off a building', () => {
  const paths = [{ k: 'walk', w: 6, pts: [0, 100, 200, 100] }]; // paving from 97 to 103
  const house = (z) => [[sq(80, z, 120, 120)]];
  const [[, z]] = kept({ paths, buildings: house(104.8) }, 100, 102);
  assert.ok(z >= 103.2 && z <= 103.5, `moved to z ${z}`);
  // off the paving here is within 0.8 m of the wall: the far verge is out of reach, so it is left out
  assert.equal(kept({ paths, buildings: house(104) }, 100, 102).length, 0);
});

test('a moved scan tree keeps 1.1 m from the other scan trees, moved or not', () => {
  const paths = [{ k: 'walk', w: 6, pts: [0, 100, 200, 100] }];
  // the first is moved; the second, listed after it, stands beside where it would have gone or is moved there too
  for (const scan of [[seen(100, 102), seen(100.9, 103.4)], [seen(100, 102), seen(102, 102)]]) {
    const [a, b] = spots(run({ paths, scan }));
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.1, `${a} and ${b}`);
  }
});

test('the cap takes mapped trees, then scan trees, then scattered ones', () => {
  const woods = [{ rings: [sq(0, 0, 100, 100)] }];
  const scan = Array.from({ length: 6 }, (_, i) => seen(150 + i * 10, 200));
  const { trees } = run({ woods, mapped: [at(150, 150)], scan, cap: 10 });
  const here = trees.filter((t) => t.tx === 0 && t.tz === 0);
  assert.deepEqual([here.filter((t) => t.mapped).length, here.filter((t) => t.scan).length, here.length], [1, 6, 10]);
});

test('over the cap, scan trees are thinned evenly and the highest are kept', () => {
  // two clumps: five trees in one corner, two in another
  const scan = [...[10, 11, 12, 13, 14].map((h, i) => seen(2 + i * 3, 2, h)), seen(200, 200, 5), seen(204, 200, 6)];
  const { trees, stats } = run({ scan, cap: 4 });
  assert.deepEqual(trees.map((t) => t.h).sort((a, b) => a - b), [5, 6, 13, 14]);
  assert.equal(stats.scanDropped.cap, 3);
});

test('scattered trees keep 3 m off scan trees', () => {
  const woods = [{ rings: [sq(0, 0, 100, 200)] }];
  const scan = Array.from({ length: 30 }, (_, i) => seen(101, 3 + i * 6));
  const { trees } = run({ woods, scan });
  assert.equal(trees.filter((t) => t.scan).length, 30);
  for (const t of trees) if (!t.scan) for (const s of scan) assert.ok(Math.hypot(t.x - s.x, t.z - s.z) >= 3);
});

test('the tree file has no tree inside a noTrees ring of the config', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const rings = read('../../world.config.json').noTrees;
  const trees = scanTrees(read('../../tools/trees.json'), 256);
  assert.ok(rings.length);
  assert.deepEqual(trees.filter((t) => rings.some((r) => pointInRing(r, t.x, t.z))), []);
});

test('the tree file lists no find on ground kept plain', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const { plainGround, keptLawns } = read('../../world.config.json');
  const rings = [...plainGround, ...keptLawns];
  const trees = scanTrees(read('../../tools/trees.json'), 256);
  assert.ok(rings.length);
  assert.deepEqual(trees.filter((t) => rings.some((r) => pointInRing(r, t.x, t.z))), []);
});
