// The Realistic look's book of tile files: it holds those round the player, so that a tile is built the same whichever
// way the player arrives, without fetching the whole town first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createBook, needNear, FIRST_REACH } from '../../src/realistic/book.js';
import { buildRealisticTile, tileContext } from '../../src/realistic/index.js';
import { surroundings } from '../../src/realistic/site.js';
import { FRONTS } from '../../src/realistic/fronts-data.js';
import { groundMap } from '../../src/realistic/ground-map.js';
import { setupLight } from '../../src/realistic/light.js';
import style from '../../src/styles/realistic.js';
import { makeStore } from '../../src/world/store.js';
import { TileStreamer } from '../../src/world/streamer.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { readPack } from '../../src/shared/binpack.js';
import { tileKey, parseKey } from '../../src/shared/tilegrid.js';

const empty = () => ({ heights: new Int16Array(65 * 65), json: { a: [], p: [], b: [], t: [] } });
const tick = (ms = 1) => new Promise(r => setTimeout(r, ms));
const scene = { add() {}, remove() {} };
const layers = [{ name: 'ok', build: () => new THREE.Object3D(), dispose() {} }];
const away = (key, tx, tz) => { const [x, z] = parseKey(key); return Math.max(Math.abs(x - tx), Math.abs(z - tz)); };

// 39 x 44 tiles, one in seven without files
function town() {
  const range = { tx0: -22, tz0: -23, tx1: 16, tz1: 20 }, tiles = {};
  for (let tz = range.tz0; tz <= range.tz1; tz++) for (let tx = range.tx0; tx <= range.tx1; tx++) {
    if ((tx * 3 + tz * 5 + 700) % 7) tiles[tileKey(tx, tz)] = {};
  }
  tiles['0_0'] = {};
  const nx = 39 * 16 + 1, nz = 44 * 16 + 1;
  const store = makeStore({ tileSize: 256, nearStep: 4, farStep: 16, tileRange: range, tiles, bakedAt: 't' },
    { meta: { nx, nz, x0: range.tx0 * 256, z0: range.tz0 * 256, farStep: 16 }, arrays: { h: new Int16Array(nx * nz) } });
  const asked = [];
  store.fetchTile = async key => { asked.push(key); return empty(); };
  return { store, asked };
}

test('only files near the start are asked for before the first tile', async () => {
  const { store, asked } = town();
  const book = createBook({ fetchTile: store.fetchTile, has: store.has });
  await needNear(book, store, 10, 10, 2);
  assert.ok(asked.length > 25 && asked.length <= 49, `${asked.length}`);
  for (const key of asked) assert.ok(store.has(key) && away(key, 0, 0) <= 3, key);
  assert.equal(new Set(asked).size, asked.length, 'each asked for once');
  assert.equal(book.heights.size, asked.length);
  for (const key of asked) assert.ok(book.json(key), key);
});

test('before the first picture only the files that the tiles round the player are built from are asked for', async () => {
  const { store, asked } = town();
  const book = createBook({ fetchTile: store.fetchTile, has: store.has });
  await needNear(book, store, 10, 10, FIRST_REACH);
  assert.ok(asked.length <= 25, `${asked.length}`);
  for (const key of asked) assert.ok(away(key, 0, 0) <= 2, key);
  const before = asked.length;
  // the 3 x 3 the loading screen waits for: each tile's neighbours are there already
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) await book.need(dx, dz);
  assert.equal(asked.length, before);
});

test('no more than six files are on their way at a time', async () => {
  let now = 0, most = 0;
  const book = createBook({ fetchTile: async () => { most = Math.max(most, ++now); await tick(); now--; return empty(); }, has: () => true });
  await Promise.all([book.need(0, 0), book.need(5, 0), book.need(1, 0)]);
  assert.equal(most, 6);
  assert.equal(book.heights.size, 21);
});

test('a walk of 3 km never holds more tiles than its reach allows', async () => {
  const { store } = town(), radius = 2, reach = radius + 3;
  const book = createBook({ fetchTile: store.fetchTile, has: store.has });
  const centres = [];
  const streamer = new TileStreamer({
    store, scene, quality: { nearRadius: radius }, layers,
    needs: (tx, tz, signal) => book.need(tx, tz, signal),
    onCentre: (tx, tz) => { centres.push([tx, tz]); book.forget(tx, tz, reach); },
  });
  let most = 0;
  for (let x = 10; x <= 3010; x += 64) {
    streamer.update(x, 10);
    await tick();
    most = Math.max(most, book.heights.size);
    const [tx, tz] = centres.at(-1);
    for (const key of book.heights.keys()) assert.ok(away(key, tx, tz) <= reach, `${key} held at ${tx} ${tz}`);
  }
  assert.ok(centres.length > 10, 'the walk crossed tiles');
  assert.ok(most > 25 && most <= (2 * reach + 1) ** 2, `${most}`);
});

test('a tile built from the book is not downloaded a second time', async () => {
  const { store, asked } = town();
  const book = createBook({ fetchTile: store.fetchTile, has: store.has });
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers, needs: (tx, tz, signal) => book.need(tx, tz, signal) });
  for (let i = 0; i < 100; i++) { streamer.update(10, 10); await tick(); }
  assert.equal(streamer.tileState(10, 10), 'ready');
  assert.deepEqual(store.tile('0_0').heights, book.heights.get('0_0'));
  assert.equal(new Set(asked).size, asked.length, `asked again: ${asked.length} for ${new Set(asked).size}`);
});

test('a neighbour that cannot be had fails the tile, and a later try succeeds', async () => {
  const { store } = town();
  let broken = true;
  const stalled = () => Object.assign(new Error('no'), { stalled: true });
  let now = 0;
  const book = createBook({ fetchTile: async key => { if (broken && key === '2_0') throw stalled(); return empty(); }, has: store.has, now: () => now });
  assert.ok(store.has('2_0'));
  const failed = [];
  const streamer = new TileStreamer({
    store, scene, quality: { nearRadius: 1 }, layers, onTileFailed: k => failed.push(k),
    needs: (tx, tz, signal) => book.need(tx, tz, signal),
  });
  for (let i = 0; i < 100; i++) { streamer.update(10, 10); await tick(); }
  assert.ok(failed.includes('1_0'), `failed: ${failed}`);
  assert.ok(!failed.includes('-1_0'));
  assert.equal(streamer.tileState(300, 10), 'failed');
  assert.equal(store.tile('1_0'), undefined);
  broken = false;
  now = 11_000; // a stalled file is left alone for a while
  await book.need(1, 0);
  assert.ok(book.heights.has('2_0'), 'asked for again');
});

test('a file that stalled is not waited for again until the streamer would try again', async () => {
  let now = 0, broken = true;
  const asked = [];
  const book = createBook({
    fetchTile: async key => {
      asked.push(key);
      if (broken && key === '1_0') throw Object.assign(new Error('no data'), { stalled: true });
      return empty();
    },
    has: () => true,
    now: () => now,
  });
  await assert.rejects(book.need(0, 0), e => e.stalled === true);
  now = 9000; // another tile beside it fails at once, with no second wait
  await assert.rejects(book.need(2, 0), e => e.stalled === true);
  await assert.rejects(book.need(0, 1), e => e.stalled === true);
  assert.equal(asked.filter(k => k === '1_0').length, 1);
  broken = false;
  now = 10_000;
  await book.need(0, 0);
  assert.equal(asked.filter(k => k === '1_0').length, 2);
});

test('one that gives up does not cancel the other\'s file', async () => {
  const signals = new Map(), answer = [];
  const book = createBook({
    fetchTile: (key, signal) => new Promise(resolve => { signals.set(key, signal); answer.push(() => resolve(empty())); }),
    has: key => key === '0_0' || key === '1_0' || key === '2_0',
  });
  const first = new AbortController(), second = new AbortController();
  const one = book.need(0, 0, first.signal), two = book.need(1, 0, second.signal); // both want 0_0 and 1_0
  first.abort();
  await assert.rejects(one);
  assert.equal(signals.get('0_0').aborted, false);
  answer.forEach(f => f());
  await two;
  assert.equal(signals.size, 3);

  const alone = new AbortController();
  book.forget(50, 0, 1);
  const last = book.need(0, 0, alone.signal);
  alone.abort();
  await assert.rejects(last);
  assert.equal(signals.get('0_0').aborted, true, 'nobody waits for it any more');
});

test('Classic asks for no neighbour', async () => {
  const { store, asked } = town();
  const streamer = new TileStreamer({ store, scene, quality: { nearRadius: 1 }, layers });
  await (async () => { let done = false; streamer.ensureNear(10, 10).then(() => { done = true; }); for (let i = 0; i < 200 && !done; i++) { streamer.update(10, 10); await tick(); } })();
  assert.ok(asked.length > 0);
  for (const key of asked) assert.ok(away(key, 0, 0) <= 1, key);
});

// ---- on the shipped tiles

// A small file shares its buffer with others, so only its own bytes are taken.
const int16 = path => { const b = readFileSync(new URL(path, root)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

const root = new URL('../../', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const shipped = new Map(readdirSync(new URL('public/data/t/', root)).filter(n => n.endsWith('.json'))
  .map(n => [n.slice(0, -5), read(`public/data/t/${n}`)]));

test('a tile built through the book is the same as with every tile loaded', async () => {
  setupLight(style, 'detailed');
  const config = read('world.config.json');
  const all = [...shipped].map(([key, json]) => { const [tx, tz] = parseKey(key); return { tx, tz, json }; });
  const book = createBook({
    fetchTile: async key => ({ heights: int16(`public/data/t/${key}.h.bin`), json: shipped.get(key) }),
    has: key => shipped.has(key),
  });
  const material = new THREE.MeshBasicMaterial();
  // the real ground: every tile's heights on one side, only the book's, as the look takes them, on the other
  const bytes = readFileSync(new URL('public/data/far.bin', root));
  const store = makeStore(read('public/data/manifest.json'), readPack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  const every = new Map([...shipped.keys()].map(key => [key, int16(`public/data/t/${key}.h.bin`)]));
  const ground = store.groundFrom(every);
  const some = tileContext(store, book, config, 1, material);
  // the game is given every hand-made front: without this the tiles would be drawn plain and nothing else would tell
  assert.ok(FRONTS.length > 0);
  for (const { id } of FRONTS) assert.ok(some.fronts.get(id)?.length, `${id}: its front is not handed to the game`);
  const whole = { ...some, heightAt: ground, around: surroundings(all) };
  for (const [tx, tz] of [[0, 0], [-4, -3], [2, -2]]) {
    await book.need(tx, tz);
    const json = shipped.get(tileKey(tx, tz));
    const build = ctx => buildRealisticTile({ tx, tz, json, records: decodeBuildings(json, tx, tz, ground) }, new Set(), ctx).geometry;
    const a = build(whole), b = build(some);
    assert.ok(a, 'a tile with buildings');
    for (const name of Object.keys(a.attributes)) assert.deepEqual(b.attributes[name].array, a.attributes[name].array, `${tx}_${tz} ${name}`);
    const m = groundMap(all, tx, tz, { plain: config.plainGround }), n = groundMap(book.near(tx, tz), tx, tz, { plain: config.plainGround });
    assert.ok(Buffer.from(m.a).equals(Buffer.from(n.a)) && Buffer.from(m.b).equals(Buffer.from(n.b)), `${tx}_${tz} ground`);
  }
});
