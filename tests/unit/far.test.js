import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { makeStore } from '../../src/world/store.js';
import { buildFarTerrain, buildNearTerrain, buildFloorDisc, farIndex, floorY } from '../../src/world/terrain.js';
import { buildFarBoxes } from '../../src/world/buildings.js';
import { TileStreamer } from '../../src/world/streamer.js';
import { FarLand, BLOCK } from '../../src/world/far.js';
import { farBoxesOf } from '../../tools/lib/far.mjs';
import { config } from '../../tools/lib/terrain.mjs';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { pointInRings } from '../../src/shared/poly.js';

// Bumpy coarse heights, a cover class that changes from node to node, and `boxes(tx, tz)` boxes on each tile.
function world(tx0, tz0, wide, tall, boxes = (tx, tz) => (tx + tz) & 1 ? 2 : 0) {
  const r = { tx0, tz0, tx1: tx0 + wide - 1, tz1: tz0 + tall - 1 };
  const nx = wide * 16 + 1, nz = tall * 16 + 1;
  const h = new Int16Array(nx * nz), cover = new Uint8Array(nx * nz), flat = [], tileStart = [0];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      h[j * nx + i] = Math.round(400 + 300 * Math.sin(i / 3) + 250 * Math.cos(j / 4) + 90 * Math.sin((i + j) / 2)); // cm
      cover[j * nx + i] = (i + 2 * j) % 7;
    }
  }
  for (let tz = r.tz0; tz <= r.tz1; tz++) {
    for (let tx = r.tx0; tx <= r.tx1; tx++) {
      for (let k = 0; k < boxes(tx, tz); k++) flat.push(tx * 256 + 40 + (k % 16) * 12, tz * 256 + 60 + (k % 7), 9, 5, 0.3 * k, 4, 12 + (k % 5));
      tileStart.push(flat.length / 7);
    }
  }
  const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: r, bakedAt: 't' };
  const store = makeStore(manifest, {
    meta: { nx, nz, x0: tx0 * 256, z0: tz0 * 256, farStep: 16 },
    arrays: { h, cover, boxes: Float32Array.from(flat), tileStart: Uint32Array.from(tileStart) },
  });
  const keys = [];
  for (let tz = r.tz0; tz <= r.tz1; tz++) for (let tx = r.tx0; tx <= r.tx1; tx++) keys.push(`${tx}_${tz}`);
  return { store, keys };
}

// A far land with every block built and drawn fine.
function whole(store) {
  const far = new FarLand(store);
  far.update(0, 0, Infinity, 1000);
  return far;
}

// Ground too rough to be drawn any coarser, however far off.
const rough = (x, z) => 60 * Math.sin(x / 21) * Math.cos(z / 19);
// Coarse heights from `height(x, z)` in metres over `farRange`; only the tiles in `baked` have files, and `tileRange` is
// theirs.
function holed(farRange, baked, height = () => 0, tileRange = farRange) {
  const nx = (farRange.tx1 - farRange.tx0 + 1) * 16 + 1, nz = (farRange.tz1 - farRange.tz0 + 1) * 16 + 1;
  const x0 = farRange.tx0 * 256, z0 = farRange.tz0 * 256;
  const h = new Int16Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = Math.round(height(x0 + i * 16, z0 + j * 16) * 100);
  const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange, farRange, tiles: Object.fromEntries(baked.map(k => [k, {}])) };
  return makeStore(manifest, { meta: { nx, nz, x0, z0, farStep: 16 }, arrays: { h } });
}
const hills = (x, z) => 20 * Math.sin(x / 97) + 15 * Math.cos(z / 71) + 6 * Math.sin((x + z) / 29);

// The height of the drawn surface over (x, z): of the highest triangle there that is not a wall. null where none is.
function drawnHeight(far, x, z) {
  let best = null;
  for (const mesh of far.meshes) {
    if (!mesh.visible) continue;
    const p = mesh.geometry.attributes.position, index = mesh.geometry.index;
    for (let i = 0; i < mesh.geometry.drawRange.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => index.getX(i + k));
      const ax = p.getX(a), az = p.getZ(a), bx = p.getX(b), bz = p.getZ(b), cx = p.getX(c), cz = p.getZ(c);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-6) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const y = u * p.getY(a) + v * p.getY(b) + (1 - u - v) * p.getY(c);
      if (best === null || y > best) best = y;
    }
  }
  return best;
}
const triangleCount = far => far.meshes.filter(m => m.visible).reduce((n, m) => n + m.geometry.drawRange.count / 3, 0);

// The triangles of a geometry as strings of their corners (position, normal, colour), keeping the winding. `count` limits
// how much of the index is read, as the draw range does.
function triangles(geo, count = Infinity, out = []) {
  const { position: p, normal: n, color: c } = geo.attributes, index = geo.index.array;
  const corner = v => [p, n, c].map(a => `${a.getX(v)},${a.getY(v)},${a.getZ(v)}`).join('/');
  const end = Math.min(index.length, count);
  for (let i = 0; i < end; i += 3) out.push([corner(index[i]), corner(index[i + 1]), corner(index[i + 2])].join(' '));
  return out;
}
const drawn = far => far.meshes.filter(m => m.visible).reduce((out, m) => triangles(m.geometry, m.geometry.drawRange.count, out), []).sort();

// What one mesh per tile would draw for the tiles in `keys`, at the levels `stepOf` gives, without the skirts between two
// of them that are drawn at one level.
function perTile(store, keys, stepOf = () => 1) {
  const out = [], shown = new Set(keys);
  for (const key of keys) {
    const [tx, tz] = key.split('_').map(Number), step = stepOf(key), all = farIndex(step);
    const grid = 6 * (16 / step) ** 2, side = 6 * 16 / step, index = [...all.subarray(0, grid)];
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dz], i) => { // north, east, south, west
      const beside = `${tx + dx}_${tz + dz}`;
      if (!shown.has(beside) || stepOf(beside) !== step) index.push(...all.subarray(grid + i * side, grid + (i + 1) * side));
    });
    const geo = buildFarTerrain(store, tx, tz).geometry;
    geo.setIndex(index);
    triangles(geo, Infinity, out);
    const boxes = buildFarBoxes(store, tx, tz);
    if (boxes) triangles(boxes, Infinity, out);
  }
  return out.sort();
}
const same = (got, want, what) => {
  assert.equal(got.length, want.length, `${what}: number of triangles`);
  assert.ok(got.every((t, i) => t === want[i]), `${what}: the same triangles`);
};

test('one mesh for each block of 8 x 8 tiles', () => {
  assert.equal(BLOCK, 8);
  assert.equal(new FarLand(world(-4, -3, 8, 8).store).meshes.length, 4);
  const town = new FarLand(world(-30, -31, 55, 60, () => 0).store).meshes.length;
  assert.ok(town <= 64, `${town} meshes`);
});

test('with every tile shown the blocks draw what one mesh per tile would, less the skirts between them', () => {
  // wider than tall and starting in the middle of a block, then taller than wide
  for (const [tx0, tz0, wide, tall] of [[-5, -3, 7, 5], [2, -6, 3, 9]]) {
    const { store, keys } = world(tx0, tz0, wide, tall);
    const far = whole(store);
    same(drawn(far), perTile(store, keys), `${wide} x ${tall}`);
    for (const key of keys) assert.equal(far.shown(key), true);
  }
});

test('a hidden tile is left out of what is drawn, and comes back', () => {
  const { store, keys } = world(-5, -3, 6, 5);
  const far = whole(store), all = perTile(store, keys);
  // a tile with boxes and one without, in the same block and in different blocks
  const off = ['-4_-3', '-3_-3', '0_1'];
  off.forEach((key, i) => {
    far.show(key, false);
    far.show(key, false); // twice is once
    assert.equal(far.shown(key), false);
    same(drawn(far), perTile(store, keys.filter(k => !off.slice(0, i + 1).includes(k))), `${key} hidden`);
  });
  for (const key of off) {
    far.show(key, true);
    far.show(key, true);
    assert.equal(far.shown(key), true);
  }
  same(drawn(far), all, 'all back');
});

test('a block with every tile hidden is not drawn at all', () => {
  const { store, keys } = world(0, 0, 16, 4);
  const far = whole(store);
  const left = keys.filter(k => Number(k.split('_')[0]) < 8);
  for (const key of left) far.show(key, false);
  assert.deepEqual(far.meshes.map(m => m.visible).sort(), [false, true]);
  far.show(left[5], true);
  assert.deepEqual(far.meshes.map(m => m.visible), [true, true]);
  same(drawn(far), perTile(store, [left[5], ...keys.filter(k => !left.includes(k))]), 'one tile back');
});

test('a changed index is sent to the graphics card again', () => {
  const far = whole(world(0, 0, 4, 4).store);
  const { index } = far.meshes[0].geometry; // needsUpdate can only be set: it raises the version
  for (const on of [false, true]) {
    const before = index.version;
    far.show('1_1', on);
    assert.ok(index.version > before, `after show(${on})`);
  }
});

test('each block can be culled: a sphere round all its vertices', () => {
  const far = whole(world(-5, -3, 7, 5).store);
  const v = new THREE.Vector3();
  for (const mesh of far.meshes) {
    assert.equal(mesh.frustumCulled, true);
    const sphere = mesh.geometry.boundingSphere, p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) assert.ok(v.fromBufferAttribute(p, i).distanceTo(sphere.center) <= sphere.radius + 1e-3);
  }
});

test('a small block has a 16-bit index, a big one 32-bit', () => {
  // 16 tiles of 357 land vertices each; a box has 20
  // (a block of 8 x 8 holds more tiles than this world has)
  const small = whole(world(0, 0, 4, 4).store).meshes[0].geometry;
  assert.ok(small.attributes.position.count <= 65535);
  assert.ok(small.index.array instanceof Uint16Array);
  const { store, keys } = world(0, 0, 4, 4, () => 200);
  const far = whole(store), big = far.meshes[0].geometry;
  assert.ok(big.attributes.position.count > 65535);
  assert.ok(big.index.array instanceof Uint32Array);
  same(drawn(far), perTile(store, keys), 'big block');
});

test('a tile outside the area is never shown and can be asked about', () => {
  const { store, keys } = world(0, 0, 3, 2);
  const far = whole(store);
  for (const key of ['3_0', '0_2', '-1_0', '40_40']) {
    assert.equal(far.shown(key), false);
    far.show(key, false);
    far.show(key, true);
    assert.equal(far.shown(key), false);
  }
  same(drawn(far), perTile(store, keys), 'untouched');
});

test('the streamer draws each tile coarse or in full detail, never both and never neither', async () => {
  const { store, keys } = world(0, 0, 6, 2);
  store.fetchTile = async () => ({ heights: new Int16Array(65 * 65), json: null });
  const meshes = new Set(), scene = { add: o => meshes.add(o), remove: o => meshes.delete(o) };
  const layers = [{ name: 'land', build: t => { if (t.key === '1_0') throw new Error('boom'); return new THREE.Object3D(); }, dispose() {} }];
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers });
  for (const mesh of streamer.far.meshes) assert.ok(meshes.has(mesh), 'every block is in the scene');
  const check = what => {
    for (const key of keys) {
      const lod = streamer.tileLod(key);
      assert.equal(lod.farTerrain, !lod.detail, `${what}: ${key}`);
      assert.equal(lod.farBoxes, lod.farTerrain, `${what}: ${key}`);
    }
    same(drawn(streamer.far), perTile(store, keys.filter(k => !streamer.tileLod(k).detail)), what);
  };
  const go = async (x, z) => {
    let done = false;
    streamer.ensureNear(x, z).then(() => { done = true; });
    for (let i = 0; i < 200 && !done; i++) { streamer.update(x, z); await new Promise(r => setTimeout(r, 1)); }
    assert.ok(done, 'ensureNear resolved');
  };
  const errors = console.error; console.error = () => {};
  try {
    streamer.far.update(10, 10, Infinity, 1);
    check('before any tile');
    await go(10, 10);
    assert.equal(streamer.tileLod('0_0').detail, true);
    assert.equal(streamer.tileState(300, 10), 'failed');
    check('near the west end');
    await go(1400, 10);
    assert.equal(streamer.tileLod('0_0').detail, false, 'released');
    check('near the east end');
    await go(10, 10);
    check('back again');
  } finally { console.error = errors; }
  streamer.update(5000, 5000); // release everything, so that no retry is left pending
});

test('a tile without files has no gap: the drawn height of a plain tile next to the player equals store.heightAt', () => {
  const range = { tx0: 0, tz0: 0, tx1: 2, tz1: 2 };
  const store = holed(range, ['0_1'], hills);
  const far = new FarLand(store);
  far.update(100, 400, Infinity, 2);
  far.show('0_1', false); // the near tile the player is leaving
  for (let x = 258; x < 500; x += 13) {
    for (let z = 260; z < 500; z += 17) assert.ok(Math.abs(drawnHeight(far, x, z) - store.heightAt(x, z)) < 1e-3, `at ${x} ${z}`);
  }
});

test('a near tile beside a plain tile leaves no gap deeper than its skirt', () => {
  // 16 m nodes on hills, and between them a ditch that only the near tile's 4 m heights see
  const fine = (x, z) => hills(x, z) - 9 * Math.sin(Math.PI * (((z % 16) + 16) % 16) / 16) ** 2 + 2 * Math.max(0, Math.sin(Math.PI * z / 16)) * 0.5;
  const store = holed({ tx0: 0, tz0: 0, tx1: 1, tz1: 0 }, ['0_0'], hills);
  const heights = new Int16Array(65 * 65);
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) heights[j * 65 + i] = Math.round(fine(i * 4, j * 4) * 100);
  const near = buildNearTerrain({ tx: 0, tz: 0, heights }, store).geometry.attributes.position;
  const plain = buildFarTerrain(store, 1, 0).geometry.attributes.position;
  // the east side is side 1 of the near skirt, the west side is side 3 of the far one
  const nearDrop = near.getY(64) - near.getY(65 * 65 + 65), farDrop = plain.getY(0) - plain.getY(17 * 17 + 3 * 17 + 16);
  assert.ok(Math.abs(nearDrop - 3) < 1e-3, `near skirt ${nearDrop}`);
  assert.ok(Math.abs(farDrop - 32) < 1e-3, `far skirt ${farDrop}`);
  let below = 0;
  for (let z = 0; z <= 256; z += 4) {
    const gap = heights[(z / 4) * 65 + 64] / 100 - store.farHeightAt(256, z); // near above far: the near skirt covers it
    assert.ok(gap <= nearDrop, `near ${gap} above far at z ${z}`);
    assert.ok(-gap <= farDrop, `far ${-gap} above near at z ${z}`);
    below = Math.max(below, -gap);
  }
  assert.ok(below > 3, 'the made-up ditch is deeper than a near skirt');
});

test('edge skirts and the floor follow the far range', () => {
  const inner = { tx0: 1, tz0: 1, tx1: 1, tz1: 1 };
  const store = holed({ tx0: 0, tz0: 0, tx1: 2, tz1: 2 }, ['1_1'], () => 4, inner);
  // the foot of one side's skirt: north, east, south, west
  const foot = (tx, tz, side) => buildFarTerrain(store, tx, tz).geometry.attributes.position.getY(17 * 17 + side * 17 + 8);
  for (let side = 0; side < 4; side++) assert.equal(foot(1, 1, side), -28, 'the edge of the baked area is no edge of the land');
  assert.equal(foot(0, 1, 3), floorY(store));
  assert.equal(foot(0, 1, 1), -28);
  assert.equal(buildFloorDisc(store).geometry.parameters.radius, 12000);
});

test('boxes are found by their place in the far range', () => {
  const farRange = { tx0: -1, tz0: -1, tx1: 1, tz1: 0 };
  const store = holed(farRange, ['0_0'], () => 0, { tx0: 0, tz0: 0, tx1: 0, tz1: 0 });
  store.far.boxes = Float32Array.from([40, 60, 9, 5, 0, 4, 12]);
  store.far.tileStart = Uint32Array.from([0, 0, 0, 0, 0, 1, 1]); // the fifth tile, row by row, is 0_0
  for (const key of ['-1_-1', '0_-1', '1_-1', '-1_0', '1_0']) assert.equal(buildFarBoxes(store, ...key.split('_').map(Number)), null, key);
  assert.equal(buildFarBoxes(store, 0, 0).index.count, 30);
});

const step = (far, key) => far.tiles.get(key).step;
// The same world with one kind of ground everywhere, and no boxes.
function oneKind(wide, tall, height = () => 0, files = true) {
  const range = { tx0: 0, tz0: 0, tx1: wide - 1, tz1: tall - 1 }, keys = [];
  for (let tz = 0; tz < tall; tz++) for (let tx = 0; tx < wide; tx++) keys.push(`${tx}_${tz}`);
  return holed(range, files ? keys : [], height);
}
const stepsAlong = (far, n) => Array.from({ length: n }, (_, tx) => step(far, `${tx}_0`));

test('a tile with a detailed tile or its neighbour is drawn with every node', () => {
  const { store } = world(0, 0, 40, 8, () => 0);
  for (const radius of [1, 2]) {
    for (let tx = 0; tx < 40; tx++) {
      const far = new FarLand(store);
      far.update(tx * 256 + 10, 10, 0, radius);
      // detailed tiles reach radius + 1 before they are let go, and their neighbours one further
      for (let k = Math.max(0, tx - radius - 2); k <= Math.min(39, tx + radius + 2); k++) assert.equal(step(far, `${k}_0`), 1, `radius ${radius}, player ${tx}, tile ${k}`);
    }
  }
});

test('land is thinned tile by tile as it gets further off', () => {
  // rough hills: nothing here may be drawn coarser than every second node
  const far = new FarLand(oneKind(40, 1, rough));
  far.update(10, 10, Infinity, 2);
  assert.deepEqual(stepsAlong(far, 12), [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
  assert.equal(step(far, '39_0'), 2);
  const near = new FarLand(oneKind(40, 1, rough));
  near.update(10, 10, Infinity, 1);
  assert.deepEqual(stepsAlong(near, 8), [1, 1, 1, 1, 1, 1, 2, 2]);
  const plain = new FarLand(oneKind(40, 1, rough, false));
  plain.update(10, 10, Infinity, 2);
  assert.equal(step(plain, '7_0'), 4);
});

test('a tile is drawn coarser still only where its height would change by under a pixel at 720 lines', () => {
  // flat but for a 6 m bump on one node in every tile, which every eighth and every fourth node miss
  const bumpy = (x, z) => (x % 256 === 16 && z % 256 === 16 ? 6 : 0);
  const store = oneKind(60, 1, bumpy);
  const far = new FarLand(store);
  far.update(10, 10, Infinity, 2);
  const pixel = 2 * Math.tan((55 / 2) * Math.PI / 180) / 720; // metres a pixel covers, a metre off
  for (let tx = 7; tx < 60; tx++) {
    const off = (tx - 1) * 256, visible = 6 > off * pixel;
    assert.equal(step(far, `${tx}_0`) === 2, visible, `tile ${tx}: ${step(far, `${tx}_0`)}`);
    if (!visible) assert.equal(step(far, `${tx}_0`), 16, `tile ${tx}`);
  }
  assert.equal(step(far, '59_0'), 16);
});

test('a tile with more than one kind of ground is drawn no coarser than plain land, at any distance', () => {
  const { store } = world(0, 0, 60, 1, () => 0);
  store.far.h.fill(0);
  const far = new FarLand(store);
  far.update(10, 10, Infinity, 2);
  assert.equal(step(far, '59_0'), 4);
});

test('a tile changes its level a tile later on the way back than on the way out', () => {
  const far = new FarLand(oneKind(40, 1, rough));
  const at = tx => { far.update(tx * 256 + 10, 10, Infinity, 1); return step(far, '0_0'); };
  assert.deepEqual([5, 6, 7, 6, 5].map(at), [1, 1, 2, 2, 1]);
});

test('a hidden tile stays hidden whatever its level', () => {
  const far = new FarLand(oneKind(40, 2, () => 0));
  far.show('0_0', false); // before anything is built
  for (const tx of [1, 20, 39, 1]) {
    far.update(tx * 256 + 10, 10, Infinity, 1);
    assert.equal(drawnHeight(far, 10, 10), null, `player on tile ${tx}`);
    assert.notEqual(drawnHeight(far, 300, 10), null);
  }
});

// The triangles of the skirts that are drawn: those that are upright.
function walls(far) {
  const out = [];
  for (const mesh of far.meshes) {
    if (!mesh.visible) continue;
    const p = mesh.geometry.attributes.position, index = mesh.geometry.index;
    for (let i = 0; i < mesh.geometry.drawRange.count; i += 3) {
      const c = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + k)));
      const flat = (c[1].z - c[0].z) * (c[2].x - c[0].x) - (c[1].x - c[0].x) * (c[2].z - c[0].z);
      if (Math.abs(flat) < 1e-6) out.push(c);
    }
  }
  return out;
}

test('no crack between two levels: a skirt hangs under every line where the level changes, or a tile is missing', () => {
  const store = oneKind(20, 3, hills);
  const far = new FarLand(store);
  far.update(10, 300, Infinity, 1);
  far.show('1_1', false);
  const hung = walls(far);
  const covered = (ax, az, bx, bz) => hung.some(c => c.every(v => (ax === bx ? Math.abs(v.x - ax) < 1e-6 && v.z >= az - 1e-6 && v.z <= bz + 1e-6 : Math.abs(v.z - az) < 1e-6 && v.x >= ax - 1e-6 && v.x <= bx + 1e-6)));
  for (let tz = 0; tz < 3; tz++) {
    for (let tx = 0; tx < 19; tx++) {
      const a = far.tiles.get(`${tx}_${tz}`), b = far.tiles.get(`${tx + 1}_${tz}`), x = (tx + 1) * 256;
      const join = !a.on || !b.on || a.step !== b.step;
      assert.equal(covered(x, tz * 256, x, (tz + 1) * 256), join, `east of ${tx}_${tz}`);
    }
  }
  assert.equal(covered(256, 256, 512, 256), true, 'north of the hidden tile');
  assert.equal(covered(0, 0, 0, 256), true, 'the edge of the land');
});

test('a tile that comes and goes gives its neighbours in other blocks their skirts and takes them back', () => {
  const far = whole(oneKind(16, 1));
  const before = walls(far).length;
  far.show('8_0', false);
  const at = walls(far).filter(c => c.every(v => v.x === 8 * 256));
  assert.ok(at.length > 0, 'the tile west of it, in the other block, has a skirt towards it');
  far.show('8_0', true);
  assert.equal(walls(far).length, before);
});

test('drawn triangles equal the per-tile meshes at every level', () => {
  const range = { tx0: 0, tz0: 0, tx1: 19, tz1: 2 };
  const keys = [];
  for (let tz = 0; tz <= 2; tz++) for (let tx = 0; tx <= 19; tx++) keys.push(`${tx}_${tz}`);
  const baked = keys.filter(k => Number(k.split('_')[0]) !== 2);
  const store = holed(range, baked, rough);
  const far = new FarLand(store);
  for (const x of [10, 19 * 256]) {
    far.update(x, 10, Infinity, 1);
    same(drawn(far), perTile(store, keys, k => step(far, k)), `from ${x}`);
  }
  assert.deepEqual([0, 2, 19].map(tx => step(far, `${tx}_0`)), [2, 4, 1]);
});

test('a coarse tile still covers its whole square, with fewer triangles', () => {
  for (const [step, land, skirt] of [[2, 128, 64], [4, 32, 32]]) {
    const index = farIndex(step);
    assert.equal(index.length, (land + skirt) * 3, `step ${step}`);
    const { store } = world(0, 0, 1, 1, () => 0);
    const p = buildFarTerrain(store, 0, 0).geometry.attributes.position;
    let area = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => index[i + k]);
      const up = ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))) / 2;
      assert.ok(up >= 0);
      area += up;
      for (const v of [a, b, c]) assert.ok(p.getX(v) % (16 * step) === 0 && p.getZ(v) % (16 * step) === 0);
    }
    assert.equal(area, 256 * 256);
  }
});

test('a 55 x 60 world with 1,078 baked tiles draws under 500,000 far triangles from the middle before culling', () => {
  const tiles = [];
  for (let tz = -23; tz <= 20; tz++) for (let tx = -22; tx <= 16; tx++) tiles.push({ key: `${tx}_${tz}`, d: (tx + 2.5) ** 2 + (tz + 1) ** 2 });
  tiles.sort((a, b) => a.d - b.d);
  const store = holed({ tx0: -30, tz0: -31, tx1: 24, tz1: 28 }, tiles.slice(0, 1078).map(t => t.key), () => 0, { tx0: -22, tz0: -23, tx1: 16, tz1: 20 });
  for (const radius of [1, 2]) {
    for (const [x, z] of [[-640, -256], [0, 0], [-2048, -2048]]) {
      const far = new FarLand(store);
      far.update(x, z, Infinity, radius);
      assert.equal(far.complete, true);
      assert.ok(triangleCount(far) < 500_000, `radius ${radius} at ${x} ${z}: ${triangleCount(far)}`);
    }
  }
});

test('far land is complete after enough frames', () => {
  const { store, keys } = world(0, 0, 20, 3);
  const far = new FarLand(store);
  assert.equal(far.complete, false);
  assert.equal(drawn(far).length, 0);
  far.update(10, 10, 0, 1);
  assert.equal(far.complete, false, 'no time: one tile a frame');
  let frames = 1;
  for (; !far.complete && frames < 100; frames++) {
    far.update(10, 10, 0, 1);
    if (frames === 24) assert.ok(drawnHeight(far, 10, 10) !== null && drawnHeight(far, 19 * 256, 10) === null, 'nearest first');
  }
  assert.equal(frames, keys.length);
  far.update(10, 10, 0, 1000);
  assert.equal(drawn(far).length > 0, true);
});

test('the blocks with land close by can be built at once', () => {
  const { store } = world(0, 0, 40, 3);
  const far = new FarLand(store);
  far.update(10, 10, 0, 1);
  far.buildClose();
  assert.ok(far.meshes[0].visible);
  assert.equal(far.complete, false);
  assert.equal(drawnHeight(far, 39 * 256, 10), null);
});

test('far boxes given by hand replace the outline\'s, and an empty list writes none', () => {
  const ring = [10, 20, 30, 20, 30, 26, 10, 26], own = [[20, 23, 10, 3, 0, 4, 12]];
  assert.deepEqual(farBoxesOf('w1', ring, 4, 12, {}), own);
  const hand = { w1: [[1, 2, 5, 4, 1.5, 6, 30], [9, 2, 5, 4, 1.5, 6, 20]], w2: [] };
  assert.deepEqual(farBoxesOf('w1', ring, 4, 12, hand), hand.w1);
  assert.deepEqual(farBoxesOf('w2', ring, 4, 12, hand), []);
  assert.deepEqual(farBoxesOf('w3', ring, 4, 12, hand), own);
});

test('the hand-given far boxes are boxes, and stand on the buildings they are for', () => {
  const ids = Object.keys(config.farBoxes);
  assert.deepEqual(ids.sort(), ['r19275724', 'r2417911', 'r2417911_1', 'r2417911_2', 'r2417911_3', 'r548450']);
  // the outlines: the two new records from their fixtures, the others from the shipped tiles
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const records = [read('records/r19275724.json'), ...['1_-1', '1_2', '1_3'].map((key) => {
    const [tx, tz] = key.split('_').map(Number);
    return { tx, tz, b: read(`../../public/data/t/${key}.json`).b };
  })].flatMap((t) => decodeBuildings(t, t.tx, t.tz, () => 0));
  for (const id of ids) {
    const rec = records.find((r) => r.id === id);
    assert.ok(rec, id);
    for (const box of config.farBoxes[id]) {
      const [cx, cz, halfW, halfD, angle, base, top] = box;
      assert.ok(box.length === 7 && box.every(Number.isFinite), `${id}: ${box}`);
      // as obb gives them: halfW the longer half, the angle under half a turn
      assert.ok(halfW >= halfD && halfD > 0 && angle >= 0 && angle < Math.PI && top > base, `${id}: ${box}`);
      // most of its plan lies on the outline: the courtyard of the library is its hole
      const c = Math.cos(angle), s = Math.sin(angle);
      let on = 0;
      for (let i = 0; i < 20; i++) {
        for (let j = 0; j < 20; j++) {
          const u = halfW * ((i + 0.5) / 10 - 1), v = halfD * ((j + 0.5) / 10 - 1);
          if (pointInRings(rec.rings, cx + u * c - v * s, cz + u * s + v * c)) on++;
        }
      }
      // (the stadium's board stands on legs behind the north stand, off its outline)
      if (!(id === 'r2417911_3' && halfD < 3)) assert.ok(on / 400 > 0.6, `${id}: only ${on / 4} % of ${box} is over its outline`);
    }
  }
});
