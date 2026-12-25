import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeStore } from '../../src/world/store.js';
import { TileStreamer } from '../../src/world/streamer.js';
import { roadsLayer } from '../../src/world/roads.js';
import { FLAG } from '../../src/shared/road.js';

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

test('what a layer makes ready in pieces is done over frames, before any layer builds', async () => {
  const seen = [];
  const wait = () => { const t = performance.now(); while (performance.now() - t < 5); };
  const layers = [
    { name: 'first', build: t => { if (t.key === '0_0') seen.push('build'); return new THREE.Object3D(); }, dispose() {} },
    { name: 'last', build: () => new THREE.Object3D(), dispose() {}, *preparing(t) { for (let i = 0; i < 3; i++) { wait(); if (t.key === '0_0') seen.push(i); yield; } } },
  ];
  const streamer = new TileStreamer({ store: makeWorld(), scene, quality: { nearRadius: 0 }, layers });
  const ready = streamer.ensureNear(10, 10);
  assert.ok(await run(streamer, ready));
  assert.deepEqual(seen, [0, 1, 2, 'build']);
});

test('a layer that throws while preparing is the one that is named', async () => {
  const said = [], errors = console.error;
  console.error = (...args) => said.push(args[0]);
  try {
    const layers = [
      { name: 'terrain', build: () => new THREE.Object3D(), dispose() {} },
      { name: 'roads', preparing: function* () { yield; throw new Error('boom'); }, build: () => new THREE.Object3D(), dispose() {} },
    ];
    const streamer = new TileStreamer({ store: single(), scene, quality: { nearRadius: 1 }, layers });
    assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
    assert.deepEqual(said, ['tile 0_0: layer roads failed']);
  } finally { console.error = errors; }
});

// A road record that cannot be read: an edge without its points, on a bridge (the walls read it first) and on the ground.
for (const [what, edge] of [['road', { i: 0 }], ['bridge', { i: 0, f: FLAG.BRIDGE }]]) {
  test(`a bad ${what} record drops only the roads of its tile, with one warning`, async () => {
    const store = single(), warned = [], failed = [], warn = console.warn;
    const json = { a: [{ k: 'water', r: [[0, 0, 100, 0, 100, 100]] }], p: [], b: [], r: { v: 1, e: [edge] } };
    store.fetchTile = async () => ({ heights: new Int16Array(65 * 65), json });
    console.warn = (...args) => warned.push(args[0]);
    try {
      const layers = [{ name: 'terrain', build: () => new THREE.Object3D(), dispose() {} }, roadsLayer({ heightAt: store.heightAt, material: null })];
      const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers, onTileFailed: (k) => failed.push(k) });
      assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
      assert.deepEqual(failed, []);
      assert.equal(streamer.tileState(10, 10), 'ready');
      const tile = store.tile('0_0');
      assert.equal(tile.roads, undefined);
      assert.equal(tile.roadSurface, undefined);
      assert.ok(tile.walls.length >= 12, 'the shore is whole');
      assert.deepEqual(warned, ['tile 0_0: bad roads record, the tile is shown without its roads']);
    } finally { console.warn = warn; }
  });
}

test('a tile that fails without its roads too is reported with both errors', async () => {
  const store = single(), said = [], errors = console.error;
  store.fetchTile = async () => ({ heights: new Int16Array(65 * 65), json: { a: [], p: [], b: [], r: { v: 1, e: [] } } });
  console.error = (...args) => said.push(args.map(a => a.message ?? a));
  try {
    let tries = 0;
    const layers = [
      { name: 'terrain', prepare() { throw new Error(tries++ ? 'second fault' : 'first fault'); }, build: () => new THREE.Object3D(), dispose() {} },
      { name: 'roads', forsake: json => !!json?.r && delete json.r, build: () => new THREE.Object3D(), dispose() {} },
    ];
    const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers });
    assert.ok(await run(streamer, streamer.ensureNear(10, 10)), 'ensureNear resolved');
    assert.equal(streamer.tileState(10, 10), 'failed');
    assert.deepEqual(said, [['tile 0_0: could not be prepared', 'second fault', 'also without its roads, which had failed with', 'first fault']]);
  } finally { console.error = errors; }
});

const box = { name: 'box', build: () => new THREE.Object3D(), dispose() {} };

// A long flat strip of tiles, to drive along.
function strip() {
  const tileRange = { tx0: 0, tz0: 0, tx1: 15, tz1: 4 };
  const nx = 16 * 16 + 1, nz = 5 * 16 + 1;
  const store = makeStore({ ...manifest, tileRange }, { meta: { nx, nz, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(nx * nz) } });
  return store;
}

test('the centre leads by at most a tile and equals the player on foot', () => {
  const store = strip();
  store.fetchTile = () => new Promise(() => {});
  const centres = [];
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers: [box], onCentre: (tx, tz) => centres.push([tx, tz]) });
  const at = 5 * 256 + 200, mid = 2 * 256 + 10;
  streamer.update(at, mid);
  assert.deepEqual(centres.at(-1), [5, 2], 'on foot: the player');
  streamer.update(at, mid, at + 90, mid);
  assert.deepEqual(centres.at(-1), [6, 2]);
  streamer.update(at, mid, at + 5000, mid - 5000);
  assert.deepEqual(centres.at(-1), [6, 1], 'at most one tile each way');
  assert.equal(streamer.tileState(at, mid), 'loading', 'the car\'s own tile is still wanted');
  assert.ok(streamer.stats().loadingTiles > 0);
  streamer.update(at, mid);
  assert.deepEqual(centres.at(-1), [5, 2]);
});

// 30 m/s along the strip, each download taking `latency` seconds of the drive. Returns how many frames the car spent on a
// tile that was not there.
async function drive(lead, latency) {
  const store = strip();
  let frame = 0;
  const pending = [];
  store.fetchTile = () => new Promise(resolve => pending.push({ at: frame + latency * 60, resolve }));
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers: [box] });
  const z = 2 * 256 + 128, v = 30;
  let x = 128, waited = 0;
  const step = async () => {
    for (let i = 0; i < pending.length; i++) {
      if (pending[i].at <= frame) pending.splice(i--, 1)[0].resolve({ heights: new Int16Array(65 * 65), json: null });
    }
    await new Promise(r => setImmediate(r));
    streamer.update(x, z, x + v * lead, z);
    frame++;
  };
  while (streamer.tileState(x, z) !== 'ready' || streamer.stats().loadingTiles) await step();
  for (; x < 14 * 256; x += v / 60) {
    await step();
    if (streamer.tileState(x, z) !== 'ready') waited++;
  }
  return waited;
}

test('at 30 m/s a car never meets an unloaded tile though downloads are slow', async () => {
  // 6 s a file, two at a time, three files a column: the car gets there first without the lead, and not with it
  assert.ok(await drive(0, 6) > 0, 'without the lead the car waits');
  assert.equal(await drive(3, 6), 0);
});

test('a failed tile says what went wrong when it was built, and nothing for a download', async () => {
  const errors = console.error; console.error = () => {};
  try {
    for (const [spoil, fetch, message] of [
      [{ build: () => { throw new RangeError('no room'); } }, null, 'no room'],
      [{ prepare: () => { throw new RangeError('no room'); } }, null, 'no room'],
      [{}, async () => { throw Object.assign(new Error('no'), { stalled: true }); }, undefined],
    ]) {
      const store = makeWorld(), seen = [];
      if (fetch) store.fetchTile = fetch;
      const layers = [{ name: 'it', build: () => new THREE.Object3D(), dispose() {}, ...spoil }];
      const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers, onTileFailed: (k, e) => seen.push(e?.message) });
      assert.ok(await run(streamer, streamer.ensureNear(10, 10)));
      assert.deepEqual([...new Set(seen)], [message]);
    }
  } finally { console.error = errors; }
});
