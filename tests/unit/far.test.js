import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeStore } from '../../src/world/store.js';
import { buildFarTerrain } from '../../src/world/terrain.js';
import { buildFarBoxes } from '../../src/world/buildings.js';
import { TileStreamer } from '../../src/world/streamer.js';
import { FarLand, BLOCK } from '../../src/world/far.js';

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

// What one mesh per tile would draw, for the tiles in `keys`.
function perTile(store, keys) {
  const out = [];
  for (const key of keys) {
    const [tx, tz] = key.split('_').map(Number);
    triangles(buildFarTerrain(store, tx, tz).geometry, Infinity, out);
    const boxes = buildFarBoxes(store, tx, tz);
    if (boxes) triangles(boxes, Infinity, out);
  }
  return out.sort();
}
const same = (got, want, what) => {
  assert.equal(got.length, want.length, `${what}: number of triangles`);
  assert.ok(got.every((t, i) => t === want[i]), `${what}: the same triangles`);
};

test('one mesh for each block of 4 x 4 tiles', () => {
  assert.equal(BLOCK, 4);
  assert.equal(new FarLand(world(-4, -3, 8, 8).store).meshes.length, 6);
  const town = new FarLand(world(-19, -18, 36, 41, () => 0).store).meshes.length;
  assert.ok(town <= 110, `${town} meshes`);
});

test('with every tile shown the blocks draw what one mesh per tile would', () => {
  // wider than tall and starting in the middle of a block, then taller than wide
  for (const [tx0, tz0, wide, tall] of [[-5, -3, 7, 5], [2, -6, 3, 9]]) {
    const { store, keys } = world(tx0, tz0, wide, tall);
    const far = new FarLand(store);
    same(drawn(far), perTile(store, keys), `${wide} x ${tall}`);
    for (const key of keys) assert.equal(far.shown(key), true);
  }
});

test('a hidden tile is left out of what is drawn, and comes back', () => {
  const { store, keys } = world(-5, -3, 6, 5);
  const far = new FarLand(store), all = perTile(store, keys);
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
  const { store, keys } = world(0, 0, 8, 4);
  const far = new FarLand(store);
  const left = keys.filter(k => Number(k.split('_')[0]) < 4);
  for (const key of left) far.show(key, false);
  assert.deepEqual(far.meshes.map(m => m.visible).sort(), [false, true]);
  far.show(left[5], true);
  assert.deepEqual(far.meshes.map(m => m.visible), [true, true]);
  same(drawn(far), perTile(store, [left[5], ...keys.filter(k => !left.includes(k))]), 'one tile back');
});

test('a changed index is sent to the graphics card again', () => {
  const far = new FarLand(world(0, 0, 4, 4).store);
  const { index } = far.meshes[0].geometry; // needsUpdate can only be set: it raises the version
  for (const on of [false, true]) {
    const before = index.version;
    far.show('1_1', on);
    assert.ok(index.version > before, `after show(${on})`);
  }
});

test('each block can be culled: a sphere round all its vertices', () => {
  const far = new FarLand(world(-5, -3, 7, 5).store);
  const v = new THREE.Vector3();
  for (const mesh of far.meshes) {
    assert.equal(mesh.frustumCulled, true);
    const sphere = mesh.geometry.boundingSphere, p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) assert.ok(v.fromBufferAttribute(p, i).distanceTo(sphere.center) <= sphere.radius + 1e-3);
  }
});

test('a small block has a 16-bit index, a big one 32-bit', () => {
  // 16 tiles of 357 land vertices each; a box has 20
  const small = new FarLand(world(0, 0, 4, 4).store).meshes[0].geometry;
  assert.ok(small.attributes.position.count <= 65535);
  assert.ok(small.index.array instanceof Uint16Array);
  const { store, keys } = world(0, 0, 4, 4, () => 200);
  const far = new FarLand(store), big = far.meshes[0].geometry;
  assert.ok(big.attributes.position.count > 65535);
  assert.ok(big.index.array instanceof Uint32Array);
  same(drawn(far), perTile(store, keys), 'big block');
});

test('a tile outside the area is never shown and can be asked about', () => {
  const { store, keys } = world(0, 0, 3, 2);
  const far = new FarLand(store);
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
