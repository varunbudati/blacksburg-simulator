// The Realistic ground: the map of how far each point is inside or outside each surface, and the picture sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groundMap } from '../../src/realistic/ground-map.js';
import { encodeRoads } from '../../src/shared/road.js';
import { handRoads } from './hand-roads.js';
import { mapSource } from '../../src/realistic/ground.js';
import { FIELDS, MAP_PX, MAP_BLEED, fieldMetres } from '../../src/realistic/layout.js';
import { parseKey, tileKey } from '../../src/shared/tilegrid.js';
import { shippedTiles } from './shipped.js';

const root = new URL('../../', import.meta.url);
const SIZE = MAP_PX + 2 * MAP_BLEED;

// The bytes of the pixel over a point given in metres from the tile's corner; pixel centres lie on the half metres.
const at = (map, x, z) => {
  const k = 4 * ((Math.floor(z) + MAP_BLEED) * SIZE + Math.floor(x) + MAP_BLEED);
  return [...map.a.slice(k, k + 4), ...map.b.slice(k, k + 4)];
};
const metres = (map, name, x, z) => fieldMetres(at(map, x, z)[FIELDS.indexOf(name)]);
const shade = (map, x, z) => at(map, x, z)[7] / 255;

// made-up tiles; coordinates in metres here, decimetres in the data
const dm = list => list.map(v => Math.round(v * 10));
const square = (x0, z0, x1, z1) => dm([x0, z0, x1, z0, x1, z1, x0, z1]);
const tile = (tx, tz, json) => ({ tx, tz, json: { a: [], p: [], b: [], t: [], ...json } });
const map = (json, opts) => groundMap([tile(0, 0, json)], 0, 0, opts);

test('a point in a parking area is inside lot, 2 m out is 2 m outside', () => {
  const m = map({ a: [{ k: 'parking', r: [square(100.5, 100.5, 120.5, 120.5)] }] });
  assert.equal(m.size, SIZE);
  assert.ok(metres(m, 'lot', 110.5, 110.5) > 3.9);
  assert.ok(Math.abs(metres(m, 'lot', 122.5, 110.5) + 2) < 0.05);
  assert.ok(Math.abs(metres(m, 'lot', 119.5, 110.5) - 1) < 0.05);
  assert.ok(metres(m, 'road', 110.5, 110.5) < -3.9, 'nothing else is there');
});

test('two parking squares sharing an edge: the middle of the edge is at least 1 m inside', () => {
  const m = map({ a: [{ k: 'parking', r: [square(100.5, 100.5, 120.5, 120.5)] }, { k: 'parking', r: [square(120.5, 100.5, 140.5, 120.5)] }] });
  assert.ok(metres(m, 'lot', 120.5, 110.5) >= 1);
  // a hairline between two areas is not a line of grass
  const gap = map({ a: [{ k: 'parking', r: [square(100.5, 100.5, 120.4, 120.5)] }, { k: 'parking', r: [square(120.6, 100.5, 140.5, 120.5)] }] });
  assert.ok(metres(gap, 'lot', 120.5, 110.5) > 0);
});

test('a 1 m walk is drawn 1.4 m wide', () => {
  const m = map({ p: [{ k: 'walk', w: 1, pts: dm([50, 80.5, 90, 80.5]) }] });
  assert.ok(Math.abs(metres(m, 'walk', 70.5, 80.5) - 0.7) < 0.05);
  assert.ok(Math.abs(metres(m, 'walk', 70.5, 81.5) + 0.3) < 0.05);
});

test('a wide road in the neighbour tile reaches in', () => {
  const road = { k: 'road', w: 19, pts: dm([8, 0, 8, 200]) };
  const m = groundMap([tile(0, 0, {}), tile(1, 0, { p: [road] })], 0, 0);
  assert.ok(Math.abs(metres(m, 'road', 255.5, 100.5) - 1) < 0.05);
});

test('nothing on ground kept plain', () => {
  const json = {
    a: [{ k: 'parking', r: [square(10, 10, 60, 60)] }],
    p: [{ k: 'walk', w: 3, pts: dm([0, 30.5, 90, 30.5]) }],
    b: [{ r: [square(20, 40, 30, 50)] }],
    t: [...dm([40, 45, 10]), 0],
  };
  const m = map(json, { plain: [[5, 5, 70, 5, 70, 70, 5, 70]] });
  for (const [x, z] of [[30.5, 30.5], [20.5, 39.5], [40.5, 45.5], [15.5, 15.5]]) assert.deepEqual(at(m, x, z), [0, 0, 0, 0, 0, 0, 0, 0], `${x} ${z}`);
  assert.ok(metres(m, 'walk', 80.5, 30.5) > 0, 'outside the ring the walk goes on');
});

test('shade lies along a footprint and under a trunk, not in a passage', () => {
  const m = map({
    b: [{ r: [square(100, 100, 130, 120)], g: [{ a: dm([115, 100]), b: dm([115, 120]), w: 4, c: 3 }] }],
    t: [...dm([50.5, 50.5, 10]), 0],
  });
  assert.ok(Math.abs(shade(m, 99.5, 110.5) - 0.45 * (1 - 0.5 / 1.2)) < 0.02);
  assert.ok(Math.abs(shade(m, 105.5, 110.5) - 0.45) < 0.01);
  assert.equal(shade(m, 98.5, 110.5), 0);
  assert.equal(shade(m, 115.5, 110.5), 0, 'in the passage');
  assert.equal(shade(m, 115.5, 99.5), 0, 'at its mouth');
  assert.ok(Math.abs(shade(m, 50.5, 50.5) - 0.25) < 0.01);
  assert.equal(shade(m, 52.5, 50.5), 0);
});

const shipped = shippedTiles().map(n => {
  const [tx, tz] = parseKey(n.slice(0, -5));
  return { tx, tz, json: JSON.parse(readFileSync(new URL(`public/data/t/${n}`, root), 'utf8')) };
});
const config = JSON.parse(readFileSync(new URL('world.config.json', root), 'utf8'));

test('both sides of a tile edge agree', () => {
  const byKey = new Map(shipped.map(t => [tileKey(t.tx, t.tz), t]));
  // a pair side by side with a tree and a footprint on the edge they share
  const onEdge = t => (t.json.t || []).some((v, i) => i % 4 === 0 && Math.abs(v - 2560) < 15)
    && t.json.b.some(b => b.r[0].some((v, i) => i % 2 === 0 && Math.abs(v - 2560) < 15));
  const left = shipped.find(t => byKey.has(tileKey(t.tx + 1, t.tz)) && onEdge(t));
  assert.ok(left, 'no such edge in the shipped tiles');
  const a = groundMap(shipped, left.tx, left.tz), b = groundMap(shipped, left.tx + 1, left.tz);
  let worst = 0, where = '';
  for (let z = 0; z < MAP_PX; z++) {
    for (let x = MAP_PX - MAP_BLEED; x < MAP_PX + MAP_BLEED; x++) {
      const p = at(a, x + 0.5, z + 0.5), q = at(b, x + 0.5 - MAP_PX, z + 0.5);
      p.forEach((v, c) => { if (Math.abs(v - q[c]) > worst) { worst = Math.abs(v - q[c]); where = `${FIELDS[c] ?? 'shade'} ${x} ${z}: ${v} ${q[c]}`; } });
    }
  }
  assert.ok(worst <= 4, where);
});

test('no shipped tile takes over 60 ms', () => {
  groundMap(shipped, 0, 0, { plain: config.plainGround }); // the first run is the compiler's
  for (const t of shipped) {
    let best = Infinity;
    for (let i = 0; i < 10 && best > 60; i++) { // other work on the machine must not fail it
      const t0 = performance.now();
      groundMap(shipped, t.tx, t.tz, { plain: config.plainGround });
      best = Math.min(best, performance.now() - t0);
    }
    assert.ok(best <= 60, `${tileKey(t.tx, t.tz)}: ${best.toFixed(0)} ms`);
  }
});

test('the ground sheet is 512 by 2560 WebP under 700 KB', () => {
  const file = readFileSync(new URL('public/materials/ground.webp', root));
  assert.equal(file.toString('latin1', 8, 16), 'WEBPVP8 ', 'a lossy WebP');
  assert.equal(file.readUInt16LE(26) & 0x3fff, 512);
  assert.equal(file.readUInt16LE(28) & 0x3fff, 2560);
  assert.ok(file.length < 700_000, `${file.length} bytes`);
});

// ---- where a tile's map comes from: the Worker, or the page when the Worker cannot be had

// a Worker that answers nothing unless the test does, and frames that the test runs by hand
const source = (limitMs = 20) => {
  const worker = { sent: [], ended: false, postMessage: m => worker.sent.push(m), terminate: () => { worker.ended = true; } };
  const frames = [];
  const near = () => [tile(0, 0, {}), tile(1, 0, {})];
  const maps = mapSource({ near, plain: [], startWorker: () => worker, limitMs, frame: f => frames.push(f) });
  return { worker, frames, maps };
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('a Worker that never answers is given up, and the page draws one tile a frame', async () => {
  const { worker, frames, maps } = source();
  const got = [];
  let idle = false;
  maps.ask(0, 0, m => got.push(m));
  maps.ask(1, 0, m => got.push(m));
  maps.idle().then(() => { idle = true; });
  await wait(60);
  assert.equal(worker.ended, true);
  assert.deepEqual([got.length, frames.length], [0, 1]);
  frames.shift()();
  assert.deepEqual([got.length, frames.length], [1, 1]);
  assert.deepEqual([got[0].size, got[0].a.length], [SIZE, 4 * SIZE * SIZE]);
  frames.shift()();
  await wait(0);
  assert.deepEqual([got.length, frames.length, idle], [2, 0, true]);
});

test('a Worker that fails is replaced by the page, for what is asked later too', async () => {
  const { worker, frames, maps } = source(10_000);
  const got = [];
  maps.ask(0, 0, m => got.push(m));
  worker.onerror({});
  maps.ask(1, 0, m => got.push(m));
  assert.equal(worker.sent.filter(m => m.id).length, 1, 'nothing more is sent to it');
  while (frames.length) frames.shift()();
  await maps.idle();
  assert.equal(got.length, 2);
});

test('a tile released before its turn is not drawn', async () => {
  const { worker, frames, maps } = source(10_000);
  const got = [];
  const id = maps.ask(0, 0, () => got.push('dropped'));
  maps.ask(1, 0, () => got.push('kept'));
  worker.onerror({});
  maps.drop(id);
  while (frames.length) frames.shift()();
  await maps.idle();
  assert.deepEqual(got, ['kept']);
});

test('a Worker that answers is kept, however long nothing is asked of it', async () => {
  const { worker, maps } = source();
  const got = [];
  const id = maps.ask(0, 0, m => got.push(m));
  worker.onmessage({ data: { id, size: 1 } });
  await maps.idle();
  await wait(60);
  assert.deepEqual([worker.ended, got.length], [false, 1]);
});

test('the Worker is sent each tile once, and told which to drop', () => {
  const worker = { sent: [], postMessage: m => worker.sent.push(m), terminate() {} };
  const maps = mapSource({ near: (tx, tz) => [tile(tx, tz, {}), tile(tx + 1, tz, {})], plain: [], startWorker: () => worker, limitMs: 10_000 });
  const ids = [maps.ask(0, 0, () => {}), maps.ask(1, 0, () => {})];
  const added = () => worker.sent.filter(m => m.add).map(m => m.add.map(t => t.tx));
  assert.deepEqual(added(), [[0, 1], [2]]);
  maps.forget(4, 0, 2);
  assert.deepEqual(worker.sent.at(-1), { drop: ['0_0', '1_0'] });
  ids.push(maps.ask(0, 0, () => {}));
  assert.deepEqual(added().at(-1), [0, 1], 'sent again once dropped');
  ids.forEach(maps.drop);
});

test('a road from the record is in the road field', () => {
  // the made-up straight road runs along z = 0, here the tile's north edge
  const m = map({ r: encodeRoads(handRoads('straight'), 0, 0) });
  assert.ok(metres(m, 'road', 30.5, 0.5) > 2, `${metres(m, 'road', 30.5, 0.5)}`);
  assert.ok(metres(m, 'road', 30.5, 20.5) < -2);
});

test('a ground map that cannot be drawn is reported, from the Worker and from the page', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const worker = { postMessage() {}, terminate() {} }, frames = [], seen = [];
    const maps = mapSource({ near: () => [], plain: [], startWorker: () => worker, limitMs: 10_000, frame: f => frames.push(f), onError: e => seen.push(e.message) });
    const id = maps.ask(0, 0, () => {});
    worker.onmessage({ data: { id, error: 'no room' } });
    maps.ask(0, 0, () => { throw new RangeError('no texture'); });
    worker.onmessage({ data: { id: id + 1, size: 1 } });
    maps.ask(1, 0, () => { throw new RangeError('none on the page'); });
    worker.onerror({});
    while (frames.length) frames.shift()();
    await maps.idle();
    assert.deepEqual(seen, ['no room', 'no texture', 'none on the page']);
  } finally { console.warn = warn; }
});
