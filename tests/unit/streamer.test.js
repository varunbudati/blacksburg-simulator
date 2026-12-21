import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeStore } from '../../src/world/store.js';
import { TileStreamer } from '../../src/world/streamer.js';

const FAR_N = 33;
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: 1, tz1: 0 }, bakedAt: 't' };
const makeWorld = () => {
  const store = makeStore(manifest, { meta: { n: FAR_N, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(FAR_N * FAR_N) } });
  store.fetchTile = async () => new Int16Array(65 * 65);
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
