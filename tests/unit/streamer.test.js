import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeStore } from '../../src/world/store.js';
import { TileStreamer } from '../../src/world/streamer.js';

const FAR_N = 33;
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: 1, tz1: 0 }, bakedAt: 't' };
const makeWorld = () => {
  const store = makeStore(manifest, { meta: { nx: FAR_N, nz: FAR_N, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(FAR_N * FAR_N) } });
  store.fetchTile = async () => ({ heights: new Int16Array(65 * 65), json: null });
  return store;
};
const scene = { add() {}, remove() {} };

// Drive frames until the promise settles (or give up).
async function run(streamer, promise, x = 10, z = 10) {
  let done = false;
  promise.then(() => { done = true; });
  for (let i = 0; i < 200 && !done; i++) { streamer.update(x, z); await new Promise(r => setTimeout(r, 1)); }
  return done;
}

test('a layer that throws fails its tile and leaves the others running', async () => {
  const store = makeWorld();
  const errors = console.error; console.error = () => {};
  const failed = [], disposed = [];
  try {
    const layers = [
      { name: 'ok', build: () => new THREE.Object3D(), dispose: o => disposed.push(o) },
      { name: 'bad', build: t => { if (t.key === '1_0') throw new Error('boom'); return new THREE.Object3D(); }, dispose: o => disposed.push(o) },
    ];
    const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers, onTileFailed: k => failed.push(k) });
    assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
    assert.deepEqual(failed, ['1_0']);
    assert.equal(streamer.tileState(300, 10), 'failed');
    assert.equal(streamer.tileState(10, 10), 'ready');
    assert.equal(store.tile('1_0'), undefined);
    assert.equal(disposed.length, 1, 'the half-built tile released its first layer object');
    assert.deepEqual(streamer.stats(), { nearTiles: 1, loadingTiles: 0, failedTiles: 1 });
  } finally { console.error = errors; }
});

test('a neighbour arriving refreshes a tile whose terrain is built but whose later layers have not run', async () => {
  const store = makeWorld();
  let release;
  const held = new Promise(r => { release = r; });
  store.fetchTile = async key => { if (key === '1_0') await held; return { heights: new Int16Array(65 * 65), json: null }; };
  let refreshed = 0;
  const wait = ms => { const t = performance.now(); while (performance.now() - t < ms); };
  const layers = [
    { name: 'terrain', build: t => { if (t.key === '0_0') wait(6); return new THREE.Object3D(); }, dispose() {}, refresh: () => { refreshed++; } },
    { name: 'paint', build: () => new THREE.Object3D(), dispose() {} },
  ];
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers });
  streamer.update(10, 10);
  await new Promise(r => setTimeout(r, 5));
  streamer.update(10, 10); // runs only the terrain job of 0_0: it used up the frame's budget
  assert.equal(streamer.tileState(10, 10), 'loading', '0_0 is still building');
  assert.equal(refreshed, 0);
  release();
  await new Promise(r => setTimeout(r, 5));
  assert.equal(refreshed, 1, 'the half-built neighbour had its edge normals redone');
});

test('busy from the first download until the last tile is built', async () => {
  const streamer = new TileStreamer({ store: makeWorld(), scene, quality: { nearRadius: 1 }, layers: [{ name: 'ok', build: () => new THREE.Object3D(), dispose() {} }] });
  assert.equal(streamer.busy(), false);
  const ready = streamer.ensureNear(10, 10);
  assert.equal(streamer.busy(), true);
  assert.ok(await run(streamer, ready));
  assert.equal(streamer.busy(), false);
});

for (const [what, spoil] of [
  ['a layer that throws while preparing', { prepare: t => { if (t.key === '1_0') throw new Error('boom'); } }],
  ['building data that cannot be read', {}],
]) {
  test(`${what} fails the tile instead of leaving it loading`, async () => {
    const store = makeWorld();
    if (!spoil.prepare) store.fetchTile = async key => ({ heights: new Int16Array(65 * 65), json: key === '1_0' ? { a: [], p: [], b: [null] } : null });
    const errors = console.error; console.error = () => {};
    const failed = [];
    try {
      const layers = [{ name: 'ok', build: () => new THREE.Object3D(), dispose() {}, ...spoil }];
      const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers, onTileFailed: k => failed.push(k) });
      assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
      assert.deepEqual(failed, ['1_0']);
      assert.equal(streamer.tileState(300, 10), 'failed');
      assert.equal(store.tile('1_0'), undefined);
      assert.deepEqual(streamer.stats(), { nearTiles: 1, loadingTiles: 0, failedTiles: 1 });
    } finally { console.error = errors; }
  });
}

test('a download that stalled fails its tile at once; another failure is tried again first', async () => {
  const store = makeWorld(), attempts = { '0_0': 0, '1_0': 0 }, failed = [];
  store.fetchTile = async key => {
    attempts[key]++;
    throw Object.assign(new Error('no'), key === '1_0' ? { stalled: true } : {});
  };
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers: [], onTileFailed: k => failed.push(k) });
  streamer.update(10, 10);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(failed, ['1_0']);
  assert.equal(streamer.tileState(300, 10), 'failed');
  assert.equal(streamer.tileState(10, 10), 'loading', 'waiting for its quick retry');
  await new Promise(r => setTimeout(r, 1200)); // past the first pause
  streamer.update(10, 10);
  assert.deepEqual(attempts, { '0_0': 2, '1_0': 1 });
  streamer.update(5000, 5000); // let both go, so that no retry is left pending
});

// A layer in pieces: each takes long enough to use up a frame's budget, so every frame runs one.
function pieceLayer(count, log, fail = () => false) {
  const object = new THREE.Object3D();
  return {
    name: 'slow',
    build: () => assert.fail('the pieces are used instead'),
    pieces: function* (t) {
      try {
        for (let i = 0; i < count; i++) {
          if (fail(t)) throw new Error('boom');
          const from = performance.now(); while (performance.now() - from < 5);
          log.push(`${t.key}:${i}`);
          yield;
        }
        return object;
      } finally { log.push(`${t.key}:end`); }
    },
    dispose: o => log.push(o === object ? 'disposed' : 'other'),
  };
}
const oneTile = { ...manifest, tileRange: { tx0: 0, tz0: 0, tx1: 0, tz1: 0 } };
const single = () => { const store = makeWorld(); store.manifest.tileRange = oneTile.tileRange; return store; };

test('a layer in pieces is built over several frames', async () => {
  const log = [], ready = [];
  const streamer = new TileStreamer({ store: single(), scene, quality: { nearRadius: 1 }, layers: [pieceLayer(3, log)], onTileReady: t => ready.push(t.key) });
  streamer.update(10, 10);
  await new Promise(r => setTimeout(r, 5));
  streamer.update(10, 10);
  assert.deepEqual(log, ['0_0:0']);
  assert.equal(streamer.tileState(10, 10), 'loading');
  assert.equal(streamer.busy(), true);
  for (let i = 0; i < 3; i++) streamer.update(10, 10);
  assert.deepEqual(log, ['0_0:0', '0_0:1', '0_0:2', '0_0:end']);
  assert.deepEqual(ready, ['0_0']);
  assert.equal(streamer.busy(), false);
});

test('a tile released half-built ends its pieces and disposes what it had', async () => {
  const log = [];
  const store = single();
  const layers = [{ name: 'ground', build: () => new THREE.Object3D(), dispose: () => log.push('ground disposed') }, pieceLayer(3, log)];
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers });
  streamer.update(10, 10);
  await new Promise(r => setTimeout(r, 5));
  streamer.update(10, 10);
  assert.deepEqual(log, ['0_0:0']);
  streamer.update(5000, 10); // far away
  assert.deepEqual(log, ['0_0:0', '0_0:end', 'ground disposed']);
  assert.equal(store.tile('0_0'), undefined);
  assert.equal(streamer.busy(), false);
});

test('a layer that throws between pieces fails its tile', async () => {
  const log = [], failed = [];
  const errors = console.error; console.error = () => {};
  try {
    const layers = [pieceLayer(3, log, () => log.length > 0)];
    const streamer = new TileStreamer({ store: single(), scene, quality: { nearRadius: 1 }, layers, onTileFailed: k => failed.push(k) });
    assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
    assert.deepEqual(failed, ['0_0']);
    assert.equal(streamer.tileState(10, 10), 'failed');
  } finally { console.error = errors; }
});

// Four tiles by one: only 0_0 has files.
function holes() {
  const nx = 4 * 16 + 1, nz = 17;
  const store = makeStore({ ...manifest, tileRange: { tx0: 0, tz0: 0, tx1: 3, tz1: 0 }, tiles: { '0_0': {} } },
    { meta: { nx, nz, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(nx * nz) } });
  const asked = [];
  store.fetchTile = async key => { asked.push(key); return { heights: new Int16Array(65 * 65), json: null }; };
  return { store, asked };
}
const plainLayer = [{ name: 'ok', build: () => new THREE.Object3D(), dispose() {} }];

test('a tile without files is never requested and counts as ready', async () => {
  const { store, asked } = holes(), failed = [];
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 2 }, layers: plainLayer, onTileFailed: k => failed.push(k) });
  assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
  assert.deepEqual(asked, ['0_0']);
  assert.deepEqual(failed, []);
  assert.equal(streamer.tileState(300, 10), 'ready');
  assert.deepEqual(streamer.tileLod('1_0'), { detail: false, farTerrain: true, farBoxes: true });
  assert.deepEqual(streamer.stats(), { nearTiles: 1, loadingTiles: 0, failedTiles: 0 });
});

test('teleporting onto plain land settles', async () => {
  const { store, asked } = holes();
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers: plainLayer });
  assert.ok(await run(streamer, streamer.ensureNear(900, 10), 900), 'ensureNear resolved');
  assert.ok(await run(streamer, streamer.settled(), 900), 'settled resolved');
  assert.deepEqual(asked, []);
  assert.equal(streamer.tileState(900, 10), 'ready');
  assert.equal(streamer.busy(), false);
});

test('settled waits for the far land', async () => {
  const nx = 40 * 16 + 1, nz = 17;
  const store = makeStore({ ...manifest, tileRange: { tx0: 0, tz0: 0, tx1: 39, tz1: 0 }, tiles: {} },
    { meta: { nx, nz, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(nx * nz) } });
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers: [] });
  streamer.update(10, 10);
  let done = false;
  streamer.settled().then(() => { done = true; });
  await new Promise(r => setTimeout(r, 1));
  assert.equal(streamer.far.complete, false);
  assert.equal(streamer.busy(), true);
  assert.equal(done, false);
  for (let i = 0; i < 100 && !streamer.far.complete; i++) streamer.update(10, 10);
  await new Promise(r => setTimeout(r, 1));
  assert.equal(done, true);
});
