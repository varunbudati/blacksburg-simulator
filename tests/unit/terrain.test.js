import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../../src/world/store.js';
import { buildNearTerrain } from '../../src/world/terrain.js';

// Two tiles side by side (0_0 and 1_0). Their shared edge has bumpy, non-trivial heights.
const N = 65, FAR_N = 33;
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: 1, tz1: 0 }, bakedAt: 't' };
const field = (x, z) => Math.round(400 + 300 * Math.sin(x / 23) + 250 * Math.cos(z / 17) + 90 * Math.sin((x + z) / 5)); // cm

function farPack() {
  const h = new Int16Array(FAR_N * FAR_N);
  for (let j = 0; j < FAR_N; j++) for (let i = 0; i < FAR_N; i++) h[j * FAR_N + i] = field(i * 16 - 256, j * 16 - 256) - 700;
  return { meta: { nx: FAR_N, nz: FAR_N, x0: -256, z0: 0, farStep: 16 }, arrays: { h } };
}
function tile(tx, tz) {
  const heights = new Int16Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = field(tx * 256 + i * 4, tz * 256 + j * 4);
  return { key: `${tx}_${tz}`, tx, tz, heights, json: null, walls: [], records: [], ready: true };
}

const pos = m => m.geometry.attributes.position.array, nor = m => m.geometry.attributes.normal.array;

test('a tile draws the same edge whatever order its neighbour arrived in', () => {
  const store = makeStore(manifest, farPack());
  const a = tile(0, 0), b = tile(1, 0);
  store.addTile(a.key, a);
  const meshA = buildNearTerrain(a, store); // neighbour absent
  store.addTile(b.key, b);
  const meshB = buildNearTerrain(b, store); // neighbour present
  for (let j = 0; j < N; j++) {
    const ka = (j * N + 64) * 3, kb = (j * N) * 3;
    assert.equal(pos(meshA)[ka], pos(meshB)[kb], `x at row ${j}`);
    assert.equal(pos(meshA)[ka + 1], pos(meshB)[kb + 1], `y at row ${j}`);
    assert.equal(pos(meshA)[ka + 2], pos(meshB)[kb + 2], `z at row ${j}`);
  }
});

test('edge normals agree after the neighbour is added and the edge refreshed', () => {
  const store = makeStore(manifest, farPack());
  const a = tile(0, 0), b = tile(1, 0);
  store.addTile(a.key, a);
  const meshA = buildNearTerrain(a, store); // built with the coarse ground beyond its east edge
  store.addTile(b.key, b);
  const meshB = buildNearTerrain(b, store);
  meshA.userData.refresh();
  let worst = 0;
  for (let j = 0; j < N; j++) {
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(nor(meshA)[(j * N + 64) * 3 + c] - nor(meshB)[(j * N) * 3 + c]));
  }
  assert.ok(worst < 1e-6, `largest difference ${worst}`);
});

test('refresh changes the edge when the neighbour goes away again', () => {
  const store = makeStore(manifest, farPack());
  const a = tile(0, 0), b = tile(1, 0);
  store.addTile(a.key, a); store.addTile(b.key, b);
  const mesh = buildNearTerrain(a, store);
  const before = nor(mesh).slice((32 * N + 64) * 3, (32 * N + 64) * 3 + 3);
  store.removeTile(b.key);
  mesh.userData.refresh();
  const after = nor(mesh).slice((32 * N + 64) * 3, (32 * N + 64) * 3 + 3);
  assert.notDeepEqual(Array.from(before), Array.from(after)); // now lit against the coarse ground
});
