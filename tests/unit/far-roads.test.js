import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLAG } from '../../src/shared/road.js';
import { makeStore } from '../../src/world/store.js';
import { FarLand } from '../../src/world/far.js';
import { ribbonIndex, RIBBON } from '../../src/world/far-roads.js';
import { TileStreamer } from '../../src/world/streamer.js';

const RANGE = { tx0: 0, tz0: 0, tx1: 19, tz1: 2 };
const hills = (x, z) => 20 * Math.sin(x / 97) + 15 * Math.cos(z / 71) + 6 * Math.sin((x + z) / 29);

// Coarse hills; the tiles with tx 2 are plain land, so they are drawn every 64 m when far, the others every 32 m.
function land() {
  const nx = 20 * 16 + 1, nz = 3 * 16 + 1, h = new Int16Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = Math.round(hills(i * 16, j * 16) * 100);
  const tiles = {};
  for (let tz = 0; tz <= 2; tz++) for (let tx = 0; tx <= 19; tx++) if (tx !== 2) tiles[`${tx}_${tz}`] = {};
  const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: RANGE, farRange: RANGE, tiles };
  return makeStore(manifest, { meta: { nx, nz, x0: 0, z0: 0, farStep: 16 }, arrays: { h } });
}
// a primary road slanting over several tiles, a street that bends, and a residential road, which is not drawn
const overview = {
  v: 1, b: [], a: [],
  p: [
    { k: 'road', c: 2, pts: [20, 40, 1200, 420, 2600, 300, 5000, 600] },
    { k: 'road', c: 4, pts: [300, 700, 300, 420, 620, 100] },
    { k: 'road', c: 6, pts: [0, 200, 5000, 200] },
    { k: 'road', pts: [0, 250, 5000, 250] },
    { k: 'walk', pts: [0, 260, 5000, 260] },
  ],
};

const triangles = far => far.meshes.filter(m => m.visible).flatMap((m) => {
  const p = m.geometry.attributes.position, index = m.geometry.index, out = [];
  for (let i = 0; i < m.geometry.drawRange.count; i += 3) {
    out.push([0, 1, 2].map((k) => { const v = index.getX(i + k); return [p.getX(v), p.getY(v), p.getZ(v)]; }));
  }
  return out;
});

// The highest of `list`'s triangles over (x, z), or null.
function heightOf(list, x, z) {
  let best = null;
  for (const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] of list) {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-6) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const y = u * ay + v * by + (1 - u - v) * cy;
    if (best === null || y > best) best = y;
  }
  return best;
}

// The land alone and the land with its roads, seen from `x`; the ribbons are the triangles only the second has.
function both(x, graph = null) {
  const store = land();
  const bare = new FarLand(store), far = new FarLand(store);
  const roads = ribbonIndex(overview, graph, store.farRange);
  far.setRoads(roads);
  bare.setRoads(new Map([...roads.keys()].map(k => [k, []]))); // no ribbons, on the same land as under them
  for (const f of [bare, far]) f.update(x, 10, Infinity, 1);
  const key = (t) => t.map(v => v.join(',')).join(' ');
  const under = triangles(bare), had = new Set(under.map(key));
  const ribbonsNow = () => triangles(far).filter(t => !had.has(key(t)));
  return { store, far, bare, under, ribbons: ribbonsNow(), ribbonsNow };
}

// each ribbon triangle: its corners, edge middles and centre
const samples = ([a, b, c]) => [[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]]
  .map(([u, v, w]) => [0, 1, 2].map(k => u * a[k] + v * b[k] + w * c[k]));

for (const [what, x] of [['fine', 10], ['coarse', 19 * 256]]) {
  test(`a ribbon lies ${RIBBON.lift} m above the land drawn with the ${what} index`, () => {
    const { far, under, ribbons } = both(x);
    assert.equal(far.tiles.get('0_0').step === 1, what === 'fine');
    const here = ribbons.filter(t => t[0][0] < 8 * 256); // the first block
    assert.ok(here.length > 200, `${here.length} ribbon triangles`);
    // only the land near by is searched, or this takes minutes
    const cells = new Map();
    for (const t of under) {
      const key = `${Math.floor(Math.min(...t.map(v => v[0])) / 64)}_${Math.floor(Math.min(...t.map(v => v[2])) / 64)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
    for (const t of here) {
      for (const [sx, sy, sz] of samples(t)) {
        // where two tiles drawn at different steps meet, the land itself has two heights, which its skirts hide
        const seam = v => Math.abs(v - 256 * Math.round(v / 256)) < 0.01;
        if (seam(sx) || seam(sz)) continue;
        const i = Math.floor(sx / 64), j = Math.floor(sz / 64);
        const near = [];
        for (let di = -1; di <= 0; di++) for (let dj = -1; dj <= 0; dj++) near.push(...(cells.get(`${i + di}_${j + dj}`) ?? []));
        // the skirts are upright, so they are left out by heightOf itself
        const ground = heightOf(near, sx, sz);
        assert.ok(Math.abs(sy - ground - RIBBON.lift) < 1e-2, `${what} at ${sx.toFixed(1)} ${sz.toFixed(1)}: ${(sy - ground).toFixed(3)}`);
      }
    }
    for (const [a, b, c] of here) assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0, 'faces up');
  });
}

test('the ribbon is as wide as its class, without a gap along the road, and only main roads have one', () => {
  const { ribbons } = both(10);
  const at = (x, z) => heightOf(ribbons, x, z) !== null;
  const half = RIBBON.half[4];
  for (let z = 430; z < 690; z += 3.7) {
    assert.ok(at(300, z) && at(300 - half + 0.1, z) && at(300 + half - 0.1, z), `covered at ${z}`);
    assert.ok(!at(300 - half - 0.1, z) && !at(300 + half + 0.1, z), `no wider at ${z}`);
  }
  for (let x = 30; x < 1150; x += 7) assert.ok(at(x, 40 + (x - 20) * 380 / 1180), `the slanting road at ${x}`);
  assert.ok(at(300, 420), 'the bend');
  for (const z of [200, 250, 260]) assert.ok(!at(100, z), `nothing along z ${z}`);
});

test('the road graph gives each edge its own width', () => {
  // one edge of the street, from (300, 700) to (620, 100), 2.4 m a side: nodes in decimetres, then y and control
  const graph = { n: [3000, 7000, 0, 0, 6200, 1000, 0, 0], e: [0, 1, 7000, 4, 4, 1, 0, 25, 24] };
  const { ribbons } = both(10, graph);
  assert.ok(heightOf(ribbons, 302.2, 550) !== null);
  assert.equal(heightOf(ribbons, 302.6, 550), null);
});

test('it hides with its tile and adds no draw call', () => {
  const { far, bare, under } = both(10);
  const meshes = f => f.meshes.filter(m => m.visible).length;
  assert.equal(meshes(far), meshes(bare));
  assert.equal(far.meshes.length, bare.meshes.length);
  // those whose middle is well inside the tile: a neighbour's skirt stands on the edge and its ribbon reaches a little in
  const inside = (t, k) => (t[0][k] + t[1][k] + t[2][k]) / 3;
  const ofTile = list => list.filter(t => inside(t, 0) > 256.01 && inside(t, 0) < 511.99 && inside(t, 2) > 0.01 && inside(t, 2) < 255.99).length;
  const all = triangles(far);
  assert.ok(ofTile(all) > ofTile(under), 'the tile has a ribbon');
  far.show('1_0', false);
  assert.equal(ofTile(triangles(far)), 0);
  far.show('1_0', true);
  assert.equal(triangles(far).length, all.length);
});

test('roads that arrive when the land is already built, or half built, are added', () => {
  const store = land();
  const whole = both(10).far;
  const late = new FarLand(store);
  late.update(10, 10, 0, 1); // one tile
  late.setRoads(ribbonIndex(overview, null, store.farRange));
  late.show('1_0', false);
  for (let i = 0; i < 200 && !late.complete; i++) late.update(10, 10, 0, 1);
  assert.equal(late.complete, true);
  late.show('1_0', true);
  assert.equal(triangles(late).length, triangles(whole).length);
  late.update(19 * 256, 10, 0, 1); // the blocks change level with the ribbons in them
  assert.equal(late.complete, true);
});

test('the streamer passes the roads on and is not settled until they are drawn', async () => {
  const store = land();
  store.fetchTile = async () => ({ heights: new Int16Array(65 * 65), json: null });
  const streamer = new TileStreamer({ store, scene: { add() {}, remove() {} }, quality: { nearRadius: 1 }, layers: [{ name: 'box', build: () => new THREE.Object3D(), dispose() {} }] });
  streamer.far.update(10, 10, Infinity, 1);
  const before = triangles(streamer.far).length;
  streamer.setRoads(overview);
  assert.equal(streamer.busy(), true);
  let done = false;
  streamer.settled().then(() => { done = true; });
  for (let i = 0; i < 400 && !done; i++) { streamer.update(10, 10); await new Promise(r => setTimeout(r, 1)); }
  assert.ok(done);
  assert.ok(streamer.far.complete);
  streamer.far.show('0_0', true); streamer.far.show('1_0', true);
  assert.ok(triangles(streamer.far).length > before - 2000);
  streamer.update(50000, 50000);
});

// The slanting road leaves tile 0_0 at x = 256, z = 116, going east. A near road of either tile ends square to itself
// there, so it reaches into the other tile on one side of its line.
const line = x => 40 + (x - 20) * 380 / 1180;
const lean = Math.hypot(1180, 380), ux = 1180 / lean, uz = 380 / lean, half = RIBBON.half[2];
// a point `along` metres on from the crossing and `across` to the side of the road
const at = (along, across) => [256 + ux * along - uz * across, line(256) + uz * along + ux * across];
const reach = () => {
  const out = [];
  for (let along = -3; along <= 3; along += 0.25) for (let across = -half + 0.2; across <= half - 0.2; across += 0.25) {
    const [x, z] = at(along, across);
    if (Math.abs(x - 256) > 0.05 && Math.abs(along) > 0.05) out.push({ x, z, along, own: x < 256 ? '0_0' : '1_0' });
  }
  return out;
};

test('between two far tiles the ribbons cover the whole road across the edge, and stop at the edge', () => {
  const { ribbons: list } = both(10);
  for (const { x, z } of reach()) assert.ok(heightOf(list, x, z) !== null, `covered at ${x.toFixed(1)} ${z.toFixed(1)}`);
});

for (const [nearKey, side] of [['0_0', -1], ['1_0', 1]]) {
  test(`with tile ${nearKey} near, no ribbon lies over its road or its tile`, () => {
    const { far, ribbonsNow } = both(10);
    const all = ribbonsNow().length;
    far.show(nearKey, false);
    const list = ribbonsNow();
    let beyond = 0;
    for (const { x, z, along, own } of reach()) {
      const onItsRoad = Math.sign(along) === side; // its road covers its own side of the crossing, square to the road
      if (own === nearKey || onItsRoad) assert.equal(heightOf(list, x, z), null, `bare at ${x.toFixed(1)} ${z.toFixed(1)}`);
      else if (Math.abs(along) > RIBBON.slack * 380 / 1180 + 0.2) // nearer the crossing the near road is drawn on past its cut
        assert.ok(heightOf(list, x, z) !== null, `covered at ${x.toFixed(1)} ${z.toFixed(1)}`);
      if (own !== nearKey && onItsRoad) beyond++;
    }
    assert.ok(beyond > 20, `${beyond} points of its road are in the far tile`);
    far.show(nearKey, true);
    assert.equal(ribbonsNow().length, all);
  });
}

// A bridge from (100, 400) to (700, 400) with its deck at 80 m, well over the hills, and a road leading on from it.
const bridged = {
  v: 1, b: [], a: [],
  p: [{ k: 'road', c: 2, pts: [100, 400, 700, 400] }, { k: 'road', c: 2, pts: [700, 400, 1900, 400] }],
};
const bridgeGraph = {
  n: [1000, 4000, 8000, 0, 7000, 4000, 8600, 0, 19000, 4000, 0, 0],
  e: [0, 1, 6000, 2, FLAG.BRIDGE, 1, 1, 25, 45, 1, 2, 12000, 2, 0, 1, 1, 25, 45],
};
const deck = x => 80 + 6 * (x - 100) / 600;
function over() {
  const store = land();
  const far = new FarLand(store), bare = new FarLand(store);
  far.setRoads(ribbonIndex(bridged, bridgeGraph, store.farRange));
  for (const f of [far, bare]) f.update(10, 10, Infinity, 1);
  const key = (t) => t.map(v => v.join(',')).join(' ');
  const had = new Set(triangles(bare).map(key));
  return { store, list: triangles(far).filter(t => !had.has(key(t))) };
}

test('a far bridge is at its deck\'s height, across the tile edges, with a side under each edge', () => {
  const { list } = over();
  for (let x = 101; x < 699; x += 3.7) {
    for (const z of [396, 400, 404]) assert.ok(Math.abs(heightOf(list, x, z) - deck(x)) < 0.01, `deck at ${x.toFixed(0)}: ${heightOf(list, x, z)}`);
  }
  // the sides are upright: every corner on one of the two edges, reaching RIBBON.depth down
  for (const z of [395.5, 404.5]) {
    const walls = list.filter(t => t.every(v => Math.abs(v[2] - z) < 0.01) && t.every(v => v[0] < 700.01));
    assert.ok(walls.length >= 6, `${walls.length} side triangles at z ${z}`);
    for (const t of walls) for (const [x, y] of t) assert.ok(Math.abs(y - deck(x)) < 0.01 || Math.abs(y - deck(x) + RIBBON.depth) < 0.01, `${y} at ${x}`);
  }
});

test('a far bridge has a floor, seen from below', () => {
  const { list } = over();
  const facing = ([a, b, c]) => (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const floor = list.filter(t => facing(t) < -0.5 && t.every(v => v[0] < 703 && Math.abs(v[1] - deck(v[0]) + RIBBON.depth) < 0.01));
  for (let x = 110; x < 690; x += 17) assert.ok(heightOf(floor, x, 400) !== null, `floor at ${x}`);
});

test('the road that leaves a bridge comes down to the land no steeper than the grade', () => {
  const { store, list } = over();
  let last = heightOf(list, 700.5, 400);
  assert.ok(Math.abs(last - 86) < 0.2, `it starts at the deck's end: ${last}`);
  for (let x = 702; x < 1400; x += 2) {
    const y = heightOf(list, x, 400);
    assert.ok(y >= last - 2 * RIBBON.grade - 0.6, `at ${x}: ${last} to ${y}`);
    assert.ok(y >= store.farHeightAt(x, 400) - 0.5, `over the land at ${x}`);
    last = y;
  }
});
