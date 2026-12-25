import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeStore, loadWorld } from '../../src/world/store.js';
import { readPack, writePack } from '../../src/shared/binpack.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { createPlayer } from '../../src/player/player.js';
import { pointInRings } from '../../src/shared/poly.js';
import { push } from '../../src/shared/car-walls.js';

// A small synthetic world: tiles 256 m, tileRange tx -1..0, tz -1..0 (so x and z from -256 to 256).
// Far grid: 33 x 33 at 16 m, origin (-256, -256). Heights in centimetres follow a plane: 100 + 3 * i + 5 * j.
const FAR_N = 33, NEAR_N = 65;
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: -1, tx1: 0, tz1: 0 }, bakedAt: 'test' };
const farPlane = (i, j) => 100 + 3 * i + 5 * j;

function farPack() {
  const h = new Int16Array(FAR_N * FAR_N);
  for (let j = 0; j < FAR_N; j++) for (let i = 0; i < FAR_N; i++) h[j * FAR_N + i] = farPlane(i, j);
  return { meta: { nx: FAR_N, nz: FAR_N, x0: -256, z0: -256, farStep: 16 }, arrays: { h } };
}

// A near tile: the same plane sampled every 4 m, plus a bump of +200 cm at the centre so it differs from the far grid.
function nearHeights(tx, tz, bump = 0) {
  const h = new Int16Array(NEAR_N * NEAR_N);
  const i0 = (tx * 256 + 256) / 16, j0 = (tz * 256 + 256) / 16; // far-grid index of the tile corner
  for (let j = 0; j < NEAR_N; j++) {
    for (let i = 0; i < NEAR_N; i++) {
      h[j * NEAR_N + i] = farPlane(i0 + i / 4, j0 + j / 4) + (i === 32 && j === 32 ? bump : 0);
    }
  }
  return h;
}

const tileData = (tx, tz, bump) => ({ key: `${tx}_${tz}`, tx, tz, heights: nearHeights(tx, tz, bump), json: null, walls: [], records: [], ready: true });

test('uses the tile when loaded', () => {
  const store = makeStore(manifest, farPack());
  // The tile centre of 0_0 is (128, 128). Without the tile only the 16 m grid is known: the plane there.
  const farValue = store.heightAt(128, 128);
  assert.equal(farValue, farPlane(24, 24) / 100);
  store.addTile('0_0', tileData(0, 0, 200));
  assert.equal(store.heightAt(128, 128), (farPlane(24, 24) + 200) / 100); // 4 m value now
  assert.equal(store.heightAt(-128, -128), farPlane(8, 8) / 100);          // tile -1_-1 is not loaded: 16 m value
  assert.ok(store.tile('0_0'));
  assert.equal(store.tile('-1_-1'), undefined);
});

test('far and near agree at shared nodes', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('-1_0', tileData(-1, 0, 0));
  // Every 16 m node inside the loaded tile: near and far give the same height.
  for (let j = 0; j <= 16; j++) {
    for (let i = 0; i <= 16; i++) {
      const x = -256 + i * 16, z = j * 16;
      if (i === 16) continue; // x = 0 belongs to tile 0_0, which is not loaded
      assert.ok(Math.abs(store.heightAt(x, z) - store.farHeightAt(x, z)) < 1e-9, `node ${x},${z}`);
    }
  }
});

test('outside the area', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tileData(0, 0, 0));
  for (const [x, z] of [[-1e6, -1e6], [1e6, 1e6], [1e6, -5], [-5, 1e6], [256, 256], [-256, -256]]) {
    const v = store.heightAt(x, z);
    assert.ok(Number.isFinite(v), `finite at ${x},${z}`);
    assert.equal(v, store.farHeightAt(x, z));
  }
  assert.equal(store.heightAt(-1e6, -1e6), farPlane(0, 0) / 100);
  assert.equal(store.heightAt(1e6, 1e6), farPlane(32, 32) / 100);
  assert.deepEqual(store.worldBounds, { minX: -256, maxX: 256, minZ: -256, maxZ: 256 });
});

test('removeTile makes heightAt fall back to the far grid', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tileData(0, 0, 200));
  assert.notEqual(store.heightAt(128, 128), store.farHeightAt(128, 128));
  store.removeTile('0_0');
  assert.equal(store.heightAt(128, 128), store.farHeightAt(128, 128));
  assert.equal(store.tile('0_0'), undefined);
});

// Tile JSON areas are in decimetres from the tile corner. Tile 0_0 holds a grass area over 10 to 200 m, and a water area
// over 50 to 150 m with an island (a hole) over 90 to 110 m.
const ring = (a, b) => [a * 10, a * 10, b * 10, a * 10, b * 10, b * 10, a * 10, b * 10];
function coverStore(withCover) {
  const pack = farPack();
  if (withCover) {
    pack.arrays.cover = new Uint8Array(FAR_N * FAR_N).fill(2);
  }
  const store = makeStore(manifest, pack);
  const json = { v: 1, b: [], p: [], t: [], a: [{ k: 'water', r: [ring(50, 150), ring(90, 110)] }, { k: 'grass', r: [ring(10, 200)] }] };
  return { store, json };
}

test('coverAt: water wins over grass, and an island stays grass', () => {
  const { store, json } = coverStore(true);
  store.addTile('0_0', { ...tileData(0, 0, 0), json });
  assert.equal(store.coverAt(60, 60), 'water');   // inside grass and water
  assert.equal(store.coverAt(100, 100), 'grass'); // on the island of the water area
  assert.equal(store.coverAt(20, 20), 'grass');   // grass only
  assert.equal(store.coverAt(230, 230), 'grass'); // no area: the default
});

test('coverAt: with no tile loaded the far class is returned', () => {
  const { store } = coverStore(true);
  assert.equal(store.coverAt(60, 60), 'water');
  const pack = farPack();
  pack.arrays.cover = new Uint8Array(FAR_N * FAR_N);
  pack.arrays.cover[16 * FAR_N + 16] = 6; // the sample at (0, 0)
  const s = makeStore(manifest, pack);
  assert.equal(s.coverAt(1, 1), 'building');
  assert.equal(s.coverAt(100, 100), 'grass');
  assert.equal(s.coverAt(-1e6, 1e6), 'grass'); // outside the area: the nearest edge sample
});

test('a pack wider than it is tall: the last column and the last row are their own nodes', () => {
  for (const [NX, NZ] of [[33, 17], [17, 33]]) {
    const h = new Int16Array(NX * NZ), cover = new Uint8Array(NX * NZ);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) h[j * NX + i] = farPlane(i, j);
    const at = (i, j) => j * NX + i;
    cover[at(NX - 1, 4)] = 2; // water in the last column
    cover[at(4, NZ - 1)] = 4; // paving in the last row
    const tileRange = { tx0: 0, tz0: 0, tx1: (NX - 1) / 16 - 1, tz1: (NZ - 1) / 16 - 1 };
    const store = makeStore({ ...manifest, tileRange }, { meta: { nx: NX, nz: NZ, x0: 0, z0: 0, farStep: 16 }, arrays: { h, cover } });
    const x = (NX - 1) * 16, z = (NZ - 1) * 16;
    assert.equal(store.farHeightAt(x, 64), farPlane(NX - 1, 4) / 100);
    assert.equal(store.farHeightAt(64, z), farPlane(4, NZ - 1) / 100);
    assert.equal(store.farHeightAt(1e6, 1e6), farPlane(NX - 1, NZ - 1) / 100);
    assert.equal(store.coverAt(x, 64), 'water');
    assert.equal(store.coverAt(64, z), 'paving');
    assert.equal(store.coverAt(1e6, 64), 'water');
    assert.equal(store.coverAt(64, 1e6), 'paving');
  }
});

// ---- Collision (Task 8)
const square = (x0, z0, s) => [x0, z0, x0 + s, z0, x0 + s, z0 + s, x0, z0 + s];
const building = (id, x0, z0, s, gaps = []) => ({ id, name: null, kind: 'yes', rings: [square(x0, z0, s)], gaps, base: 0, foot: -1, top: 10 });
const westEast = { ax: 100, az: 110, bx: 120, bz: 110, w: 6, c: 3, ceil: 3.5 }; // through the middle of a 20 m building at 100..120
function collisionWorld(records, json = null) {
  const store = makeStore(manifest, farPack());
  const data = { ...tileData(0, 0, 0), json, records, walls: buildTileWalls(records, json, 0, 0) };
  store.addTile('0_0', data);
  return { store, data };
}
const envOf = store => ({ heightAt: store.heightAt, resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)), inside: store.inside, wallsNear: store.wallsNear, footprintAt: store.footprintAt, worldBounds: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const walkIt = (o = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, openMap: false, ...o });
function walk(env, s, it, viewYaw, seconds) {
  for (let i = 0; i < seconds * 60; i++) s = stepPlayer(s, it, viewYaw, 1 / 60, env);
  return s;
}

test('passage is open', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20, [westEast])]);
  assert.equal(store.inside(110, 110), false, 'on the centreline');
  assert.equal(store.inside(110, 115), true, '5 m to the side');
  assert.equal(store.inside(110, 95), false, 'outside the building');
  assert.equal(store.ceilingAt(110, 110), 3.5);
  assert.equal(store.ceilingAt(110, 115), null);
  const env = envOf(store), start = { x: 95, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 };
  // viewYaw pi / 2 looks east.
  const through = walk(env, start, walkIt({ moveZ: 1 }), Math.PI / 2, 9);
  assert.ok(through.x > 121, `ended at x ${through.x}`);
  assert.ok(Math.abs(through.z - 110) < 0.5);
  const side = walk(env, { ...start, x: 110 }, walkIt({ moveX: 1 }), Math.PI / 2, 3); // right of east is south
  assert.ok(Math.abs(side.z - 110) < 3, `ended ${side.z - 110} m from the centreline`);
  assert.ok(side.z > 111, 'it did walk sideways');
});

test('a building blocks', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20)]);
  const s = walk(envOf(store), { x: 90, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 }, walkIt({ moveZ: 1 }), Math.PI / 2, 8);
  assert.ok(s.x < 100, `x ${s.x}`);
  assert.equal(store.inside(s.x, s.z), false);
});

test('walls arrive around the player', () => {
  const rec = building('w1', 100, 100, 20);
  const { store, data } = collisionWorld([rec]);
  data.walls = []; // the tile's walls have not been filled yet
  const env = envOf(store);
  const player = createPlayer({ env, x: 102, z: 102 });
  assert.equal(store.inside(102, 102), true);
  data.walls = buildTileWalls([rec], null, 0, 0); // and now they arrive around the standing player
  player.recover();
  const p = player.state;
  assert.equal(store.inside(p.x, p.z), false);
  assert.ok(Math.hypot(p.x - 102, p.z - 102) < 12);
});

test('recover leaves an open player where they stand', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20)]);
  const player = createPlayer({ env: envOf(store), x: 50, z: 50 });
  player.recover();
  assert.equal(player.state.x, 50);
  assert.equal(player.state.z, 50);
});

test('clip edges are not walls', () => {
  // The bake clips to the tile plus an 8 m margin: cuts lie at -80 and 2640 dm. A water ring cut on its west and north
  // sides, 2 shores left.
  const json = { a: [{ k: 'water', r: [[-80, -80, 1000, -80, 1000, 1000, -80, 1000]] }] };
  const { store, data } = collisionWorld([], json);
  assert.equal(data.walls.length, 8, 'two shores');
  for (let i = 0; i < data.walls.length; i += 4) {
    const [x0, z0, x1, z1] = data.walls.slice(i, i + 4);
    assert.ok(!(x0 === -8 && x1 === -8) && !(z0 === -8 && z1 === -8), `a wall along the cut: ${[x0, z0, x1, z1]}`);
  }
  assert.equal(store.inside(50, 50), true, 'inside the water');
  assert.equal(store.inside(120, 50), false);
});

test('clip edges are not walls, concave ring with a zero-width bridge', () => {
  // Like the Duck Pond's tile: along the cut at 2640 the ring goes down, and later comes back over part of the same line.
  const ring = [2640, 300, 2000, 300, 2000, 1000, 2640, 1000, 2640, 2500, 2000, 2500, 2000, 1500, 2640, 1500, 2640, 1000];
  const walls = buildTileWalls([], { a: [{ k: 'water', r: [ring] }] }, 0, 0);
  for (let i = 0; i < walls.length; i += 4) assert.ok(!(walls[i] === 264 && walls[i + 2] === 264), 'a wall along the cut at x = 264 m');
  assert.ok(walls.length > 0);
  // And an edge on 0 or 2560 is a real shore.
  const inner = buildTileWalls([], { a: [{ k: 'water', r: [[0, 0, 500, 0, 500, 500, 0, 500]] }] }, 0, 0);
  assert.equal(inner.length, 16);
});

test('a water island counts as blocked', () => {
  const json = { a: [{ k: 'water', r: [[0, 0, 1000, 0, 1000, 1000, 0, 1000], [400, 400, 600, 400, 600, 600, 400, 600]] }] };
  const { store } = collisionWorld([], json);
  assert.equal(store.inside(50, 50), true, 'on the island');
});

test('pointInside is strictly inside and outside the passage bands', () => {
  const rec = building('w9', 100, 100, 20, [westEast]);
  const { store } = collisionWorld([rec]);
  const p = store.pointInside('w9');
  assert.ok(p);
  assert.ok(pointInRings(rec.rings, p[0], p[1]));
  assert.equal(store.ceilingAt(p[0], p[1]), null);
  assert.equal(store.inside(p[0], p[1]), true);
  assert.equal(store.pointInside('nope'), null);
});

test('band ends inside are walled', () => {
  // A 20 m square at 100..120 with a passage w = 4 from the west face to 5 m inside it (its band reaches 1.5 m more).
  const gap = { ax: 100, az: 110, bx: 105, bz: 110, w: 4, c: 3, ceil: 3.5 };
  const { store } = collisionWorld([building('w1', 100, 100, 20, [gap])]);
  const env = envOf(store);
  const start = { x: 94, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 };
  const along = walk(env, start, walkIt({ moveZ: 1 }), Math.PI / 2, 5);
  assert.ok(along.x > 100 && along.x < 106.5, `stopped at x ${along.x}`);
  assert.equal(store.inside(along.x, along.z), false);
  // Walkers leaving the band at 16 headings never reach an inside point.
  for (let h = 0; h < 16; h++) {
    let s = { x: 103, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 };
    for (let i = 0; i < 300; i++) {
      s = stepPlayer(s, walkIt({ moveZ: 1, run: true }), (h * Math.PI) / 8, 1 / 60, env);
      assert.equal(store.inside(s.x, s.z), false, `heading ${h}: inside at ${s.x}, ${s.z}`);
    }
  }
});

test('recover lands clear', () => {
  const A = building('A', -20, -20, 40), B = building('B', 20, -20, 20); // B abuts A on the east
  const { store } = collisionWorld([A, B]);
  const player = createPlayer({ env: envOf(store), x: 15, z: 0 });
  player.recover();
  const p = player.state;
  assert.equal(store.inside(p.x, p.z), false);
  assert.ok(Math.hypot(p.x - 15, p.z) <= 21, `moved ${Math.hypot(p.x - 15, p.z)} m`);
  for (const w of store.wallsNear(p.x, p.z)) {
    for (let i = 0; i < w.length; i += 4) {
      const dx = w[i + 2] - w[i], dz = w[i + 3] - w[i + 1], t = Math.max(0, Math.min(1, ((p.x - w[i]) * dx + (p.z - w[i + 1]) * dz) / (dx * dx + dz * dz)));
      assert.ok(Math.hypot(p.x - w[i] - dx * t, p.z - w[i + 1] - dz * t) >= MOVE.RADIUS - 1e-6, 'within a radius of a wall');
    }
  }
  const after = stepPlayer(p, walkIt(), 0, 1 / 60, envOf(store));
  assert.equal(store.inside(after.x, after.z), false);
});

test('a tile without walls does not break wallsNear', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', { ...tileData(0, 0, 0), walls: undefined });
  const w = store.wallsNear(10, 10);
  assert.deepEqual(resolveCircle(10, 10, 0.35, w), [10, 10]);
});

// ---- loadWorld, with a fetch of our own in place of the network.

const bytes = data => new Response(data).arrayBuffer();
const realManifest = JSON.stringify(manifest);
const farBin = (meta = {}) => writePack({ v: 2, ...farPack().meta, ...meta }, farPack().arrays);
const aborted = () => new DOMException('aborted', 'AbortError');
const onAbort = (signal, stop) => { if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop); };
const stall = signal => new Promise((_, reject) => onAbort(signal, () => reject(aborted())));
// A body in `parts` pieces, one every `every` ms; after `stopAt` pieces no more bytes come and it never ends.
const body = (data, signal, { parts = 1, every = 0, stopAt = Infinity }) => new ReadableStream({
  async start(out) {
    const whole = new Uint8Array(await bytes(data)), size = Math.ceil(whole.length / parts);
    let gone = false, timer;
    onAbort(signal, () => { gone = true; clearTimeout(timer); out.error(aborted()); });
    for (let i = 0; i < parts && i < stopAt && !gone; i++) {
      if (every) await new Promise(r => { timer = setTimeout(r, every); });
      if (!gone) out.enqueue(whole.slice(i * size, (i + 1) * size));
    }
    if (!gone && stopAt >= parts) out.close();
  },
});
// What each file answers: its data, or { never: true } (no answer), { half: true } (headers, some bytes, then nothing) or
// { slow: true, data } (the data, a piece at a time). Undefined is a 404. With `streams` false the answers have no
// `body`, as in older browsers.
async function withNetwork(files, run, { streams = true } = {}) {
  const real = globalThis.fetch, asked = [];
  globalThis.fetch = (url, { signal } = {}) => {
    const name = url.split('?')[0].replace('/data/', '');
    let file = files[name];
    asked.push({ name, signal, url });
    if (file?.never) return stall(signal);
    if (file === undefined) return Promise.resolve({ ok: false, status: 404 });
    const how = file.half ? { parts: 4, stopAt: 2 } : file.slow ? { parts: 12, every: 40 } : {};
    const data = file.half ? new Uint8Array(400) : file.slow ? file.data : file;
    if (streams) return Promise.resolve({ ok: true, status: 200, body: body(data, signal, how) });
    return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => (file.half ? stall(signal) : bytes(data)) });
  };
  try { return await run(asked); } finally { globalThis.fetch = real; }
}
const files = () => ({
  'manifest.json': realManifest, 'far.bin': farBin(), 'overview.json': JSON.stringify({ b: [], p: [], a: [] }),
  't/0_0.h.bin': new Int16Array(NEAR_N * NEAR_N), 't/0_0.json': JSON.stringify({ a: [], p: [] }),
});
const download = e => e.download === true;
const tile = (store, signal = new AbortController().signal) => store.fetchTile('0_0', signal);

test('loadWorld reads the manifest, the coarse pack and a tile, with or without response streams', async () => {
  for (const streams of [true, false]) {
    await withNetwork(files(), async () => {
      const store = await loadWorld('/');
      assert.equal(store.idleLimitMs, 20_000);
      assert.equal((await tile(store)).heights.length, NEAR_N * NEAR_N);
    }, { streams });
  }
});

test('a road record of an unknown version is left out of its tile, and said once', async () => {
  const warned = [], warn = console.warn;
  console.warn = (m) => warned.push(m);
  const known = { v: 1, e: [] };
  try {
    for (const [r, kept] of [[{ v: 2, e: [] }, undefined], [{ e: [] }, undefined], [known, known]]) {
      await withNetwork({ ...files(), 't/0_0.json': JSON.stringify({ a: [], p: [], r }) }, async () => {
        const store = await loadWorld('/');
        for (let i = 0; i < 2; i++) assert.deepEqual((await tile(store)).json.r, kept);
      });
    }
  } finally { console.warn = warn; }
  assert.equal(warned.length, 2, 'once for each page that met one');
  assert.match(warned[0], /road record/);
});

// A page can be served from the browser's cache after the data has changed under it, or the other way round.
test('loadWorld asks for a reload when far.bin is not the format this page reads', async () => {
  for (const meta of [{ v: 1 }, { v: 4 }, { nx: FAR_N - 1 }, { nz: undefined }]) {
    await withNetwork({ ...files(), 'far.bin': farBin(meta) }, () => assert.rejects(loadWorld('/'),
      e => e.stale === true && e.message === 'The map has been updated. Reload the page.', JSON.stringify(meta)));
  }
});

// A town is not square, so the coarse grid has no one side to give.
test('the shipped far.bin is of format 3, with a width and a depth', () => {
  const { meta } = readPack(readFileSync(new URL('../../public/data/far.bin', import.meta.url)));
  assert.deepEqual([meta.v, meta.n], [3, undefined]);
  assert.ok(meta.nx > 1 && meta.nz > 1);
});

test('loadWorld refuses a truncated far.bin', async () => {
  const whole = farBin();
  for (const length of [0, 6, 40, whole.byteLength - 100]) {
    await withNetwork({ ...files(), 'far.bin': whole.slice(0, length) }, () => assert.rejects(loadWorld('/'), /far\.bin is incomplete/, `${length} bytes`));
  }
});

test('a missing file is marked as a download that failed, not as one that stalled', async () => {
  for (const name of ['manifest.json', 'far.bin']) {
    await withNetwork({ ...files(), [name]: undefined }, () => assert.rejects(loadWorld('/'), e => download(e) && !e.stalled, name));
  }
});

test('a file whose bytes keep coming loads, however long it takes in all', { timeout: 20_000 }, async () => {
  const all = files(), slow = name => ({ slow: true, data: all[name] });
  await withNetwork(Object.fromEntries(Object.keys(all).map(name => [name, slow(name)])), async () => {
    const started = performance.now();
    const store = await loadWorld('/', { idleLimitMs: 250 });
    assert.ok(performance.now() - started > 750, 'manifest and far.bin each took longer than the limit');
    assert.equal((await tile(store)).heights.length, NEAR_N * NEAR_N);
    assert.deepEqual(await store.fetchOverview(), { b: [], p: [], a: [] });
  });
});

test('a request with no bytes for the idle limit, before the headers or half-way through the body, fails', { timeout: 10_000 }, async () => {
  const stalled = e => download(e) && e.stalled === true && /no data for 0\.05 s/.test(e.message);
  for (const how of [{ never: true }, { half: true }]) {
    for (const streams of [true, false]) {
      const what = name => `${name} ${JSON.stringify(how)}, streams ${streams}`;
      for (const name of ['manifest.json', 'far.bin']) {
        await withNetwork({ ...files(), [name]: how }, () => assert.rejects(loadWorld('/', { idleLimitMs: 50 }), stalled, what(name)), { streams });
      }
      for (const name of ['t/0_0.h.bin', 't/0_0.json', 'overview.json']) {
        await withNetwork({ ...files(), [name]: how }, async () => {
          const store = await loadWorld('/', { idleLimitMs: 50 });
          await assert.rejects(name === 'overview.json' ? store.fetchOverview() : tile(store), stalled, what(name));
        }, { streams });
      }
    }
  }
});

test('a tile let go while loading stops at once', { timeout: 10_000 }, async () => {
  await withNetwork({ ...files(), 't/0_0.h.bin': { never: true }, 't/0_0.json': { half: true } }, async asked => {
    const store = await loadWorld('/'), release = new AbortController();
    const atOnce = async (promise, what) => {
      const started = performance.now();
      await assert.rejects(promise, e => !e.stalled, what);
      assert.ok(performance.now() - started < 1000, what);
    };
    const loading = tile(store, release.signal);
    await new Promise(r => setTimeout(r, 20)); // the headers and first bytes of one file are in
    release.abort();
    await atOnce(loading, 'let go half-way');
    assert.ok(asked.filter(a => a.name.startsWith('t/')).every(a => a.signal.aborted));
    await atOnce(tile(store, release.signal), 'asked for after that');
  });
});

test('groundFrom reads the heights it is given, whether or not the streamer holds those tiles', () => {
  const store = makeStore(manifest, farPack());
  const ground = store.groundFrom(new Map([['0_0', nearHeights(0, 0, 200)]]));
  const near = makeStore(manifest, farPack());
  near.addTile('0_0', tileData(0, 0, 200));
  for (const [x, z] of [[128, 128], [3, 250], [255, 1]]) assert.equal(ground(x, z), near.heightAt(x, z));
  assert.equal(ground(-100, -100), store.farHeightAt(-100, -100), 'a tile it was not given');
  assert.equal(store.heightAt(128, 128), store.farHeightAt(128, 128), 'and the store is as it was');
});

test('without tiles or a far range in the manifest every tile of the area has files', () => {
  const store = makeStore(manifest, farPack());
  assert.deepEqual(store.farRange, manifest.tileRange);
  assert.equal(store.has('-1_-1'), true);
  assert.equal(store.has('1_0'), false);
});

test('only the listed tiles have files, and the far range may be wider than the area', () => {
  const farRange = { tx0: -2, tz0: -2, tx1: 1, tz1: 1 };
  const store = makeStore({ ...manifest, farRange, tiles: { '0_0': {} } }, farPack());
  assert.deepEqual(store.farRange, farRange);
  assert.equal(store.has('0_0'), true);
  assert.equal(store.has('-1_0'), false);
  assert.deepEqual(store.worldBounds, { minX: -256, maxX: 256, minZ: -256, maxZ: 256 });
});

test('loadWorld reads a far.bin of format 3', async () => {
  await withNetwork({ ...files(), 'far.bin': farBin({ v: 3 }) }, async () => {
    assert.equal((await loadWorld('/')).far.nx, FAR_N);
  });
});

// ---- What moves bumps into: trunks, rails, steps and roads ------------------------------------------------------------

// A tile of 0_0 or -1_0 with trees at world points [x, z] of 10 m (0.35 m trunks), and paths [kind, x0, z0, x1, z1].
function solidTile(tx, tz, { trees = [], paths = [], walls = [] } = {}) {
  const [ox, oz] = [tx * 256, tz * 256];
  const json = {
    a: [], p: paths.map(([k, ...pts]) => ({ k, w: 2, pts: pts.map((v, i) => (v - (i % 2 ? oz : ox)) * 10) })),
    t: trees.flatMap(([x, z]) => [(x - ox) * 10, (z - oz) * 10, 10, 0]),
  };
  return { ...tileData(tx, tz, 0), json, walls: Float32Array.from(walls) };
}

const circlesOf = (sets) => sets.flatMap((s) => Array.from({ length: s.length / 3 }, (_, i) => `${s[3 * i]},${s[3 * i + 1]}`)).sort();

test('the trunks near a point are those of its own and the next tile, and follow tiles and walls', () => {
  const store = makeStore(manifest, farPack());
  assert.deepEqual(store.trunksNear(10, 100), []);
  store.addTile('0_0', solidTile(0, 0, { trees: [[1, 100], [60, 60]] }));
  assert.deepEqual(circlesOf(store.trunksNear(1.5, 100)), ['1,100']);
  assert.deepEqual(circlesOf(store.trunksNear(-0.5, 100)), ['1,100'], 'from the next tile, not loaded');
  assert.deepEqual(circlesOf(store.trunksNear(30, 100)), [], 'far from every trunk');
  // the next tile brings a wall right beside the trunk: it stops being solid, and is again when the tile leaves
  store.addTile('-1_0', solidTile(-1, 0, { walls: [0.2, 90, 0.2, 110], trees: [[-3, 100]] }));
  assert.deepEqual(circlesOf(store.trunksNear(1.5, 100)), []);
  assert.deepEqual(circlesOf(store.trunksNear(-3, 100)), ['-3,100']);
  store.removeTile('-1_0');
  assert.deepEqual(circlesOf(store.trunksNear(1.5, 100)), ['1,100']);
  // walls that arrive on a tile already there
  store.tile('0_0').walls = Float32Array.of(61, 50, 61, 70);
  assert.deepEqual(circlesOf(store.trunksNear(60, 60)), []);
});

test('the trunks within a reach of a point come as one list, from every tile that holds one', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', solidTile(0, 0, { trees: [[1, 100], [60, 60], [200, 200]] }));
  store.addTile('-1_0', solidTile(-1, 0, { trees: [[-20, 100]] }));
  const out = store.trunksWithin(1, 100, 32, []);
  assert.deepEqual(circlesOf([out]).sort(), ['-20,100', '1,100']);
});

test('no trunk is solid at the edge of the area, where it would hold a walker against it', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', solidTile(0, 0, { trees: [[247.5, 100], [246, 120]] }));
  assert.deepEqual(circlesOf(store.trunksNear(247, 100)), []);
  assert.deepEqual(circlesOf(store.trunksNear(246, 120)), ['246,120']);
});

test('steps are walls to cars only, and not where they cross a carriageway', () => {
  const store = makeStore(manifest, farPack());
  const t = solidTile(0, 0, { paths: [['steps', 100, 100, 120, 100]] });
  t.roadSurface = { box: { minX: 108, maxX: 112, minZ: 90, maxZ: 110 }, heightAt: () => 0, at: (x) => (x > 108 && x < 112 ? { h: 0, kind: 'road' } : null) };
  store.addTile('0_0', t);
  assert.equal(store.wallsNear(105, 100).reduce((n, w) => n + w.length, 0), 0, 'no wall for a walker');
  const grid = store.solidsNear(105, 100, 0);
  assert.ok(Math.abs(push(grid, 105, 101.5, 1)[1] - 102.2) < 1e-4, 'held off the side, 1.2 m from the middle');
  assert.ok(Math.abs(push(grid, 115, 98.5, 1)[1] - 97.8) < 1e-4);
  assert.deepEqual(push(grid, 110, 101.5, 1), [110, 101.5], 'the carriageway is open');
  assert.ok(push(grid, 99.5, 100, 1)[0] < 99.01, 'and its end is closed');
});

test('solids follow a tile arriving and leaving, rails at their height, and are kept in between', () => {
  const store = makeStore(manifest, farPack());
  const a = solidTile(0, 0, { walls: [10, 90, 10, 110], trees: [[50, 50]] });
  a.ranged = [{ walls: Float32Array.of(30, 90, 30, 110), y0: 5, y1: 7 }];
  store.addTile('0_0', a);
  const grid = store.solidsNear(20, 100, 0);
  assert.equal(store.solidsNear(21, 101, 0.5), grid, 'the same grid while nothing changes');
  assert.equal(push(grid, 9.5, 100, 1)[0], 9);
  assert.equal(push(grid, 29.5, 100, 1)[0], 29.5, 'a rail 5 m up does not hold down here');
  assert.ok(Math.abs(push(grid, 51, 50, 1)[0] - 51.28) < 1e-5, 'a trunk');
  assert.equal(push(store.solidsNear(20, 100, 4.1), 29.5, 100, 1)[0], 29, 'a car just under it cannot go under it: it holds');
  const up = store.solidsNear(20, 100, 6);
  assert.equal(push(up, 29.5, 100, 1)[0], 29);
  assert.equal(store.solidsNear(20, 100, 0), grid, 'a car on the deck and one under it each keep their own');
  store.addTile('-1_0', solidTile(-1, 0, { walls: [-20, 90, -20, 110] }));
  assert.equal(push(store.solidsNear(20, 100, 0), -19.5, 100, 1)[0], -19);
  store.removeTile('-1_0');
  assert.equal(push(store.solidsNear(20, 100, 0), -19.5, 100, 1)[0], -19.5);
});

test('the roads near a point: their pieces, and the highest surface at or under a height', () => {
  const store = makeStore(manifest, farPack());
  assert.deepEqual(store.roadsNear(0, 0), []);
  assert.equal(store.roadAt(0, 0), null);
  const surface = (h, id) => ({ box: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, heightAt: () => h, at: (x, z, maxY = Infinity) => (h <= maxY ? { h, kind: 'road', edge: id, s: 0 } : null) });
  store.addTile('0_0', { ...solidTile(0, 0), roads: { edges: [{ id: 1 }] }, roadSurface: surface(6, 1) });
  store.addTile('-1_0', { ...solidTile(-1, 0), roads: { edges: [{ id: 2 }] }, roadSurface: surface(0, 2) });
  assert.deepEqual(store.roadsNear(5, 5).map((e) => e.id).sort(), [1, 2]);
  assert.equal(store.roadAt(5, 5).h, 6);
  assert.equal(store.roadAt(5, 5, 3).edge, 2);
  assert.equal(store.roadAt(50, 5), null);
});

test('a query takes under 0.01 ms in a wood as thick as the thickest tile', () => {
  const store = makeStore(manifest, farPack());
  const trees = Array.from({ length: 650 }, (_, i) => [5 + (i % 26) * 9.5, 5 + Math.floor(i / 26) * 9.5]);
  for (const [tx, tz] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) store.addTile(`${tx}_${tz}`, solidTile(tx, tz, { trees: trees.map(([x, z]) => [x + tx * 256, z + tz * 256]) }));
  const at = (i) => [40 + (i % 100) * 0.7, 40 + (i % 90) * 0.8];
  // The cost, not the load of the computer: the best of several short runs, one of which other work leaves alone.
  const time = (fn) => {
    for (let i = 0; i < 2000; i++) fn(...at(i));
    let best = Infinity;
    for (let run = 0; run < 20; run++) {
      const start = performance.now();
      for (let i = 0; i < 1000; i++) fn(...at(i));
      best = Math.min(best, (performance.now() - start) / 1000);
    }
    return best;
  };
  assert.ok(store.solidsNear(40, 40, 0).circles.length > 1500, 'the wood is there');
  for (const [name, ms] of [['trunksNear', time(store.trunksNear)], ['solidsNear', time((x, z) => store.solidsNear(x, z, 0))]]) assert.ok(ms < 0.01, `${name}: ${ms.toFixed(4)} ms`);
});

test('fetchPhoto asks for the picture file with the data version', async () => {
  await withNetwork({ ...files(), 'photo/campus.webp': 'picture' }, async asked => {
    const store = await loadWorld('/');
    assert.equal(new TextDecoder().decode(await store.fetchPhoto('campus.webp')), 'picture');
    assert.match(asked.find(a => a.name === 'photo/campus.webp').url, /data\/photo\/campus\.webp\?v=./);
  });
});

test('fetchFood asks with the data version, and refuses a file of another shape', async () => {
  const good = { v: 1, date: '2026-12-24', spots: [] };
  await withNetwork({ ...files(), 'food.json': JSON.stringify(good) }, async asked => {
    const store = await loadWorld('/');
    assert.deepEqual(await store.fetchFood(), good);
    assert.match(asked.find(a => a.name === 'food.json').url, /food\.json\?v=./);
  });
  await withNetwork({ ...files(), 'food.json': JSON.stringify({ v: 2, spots: [] }) }, async () => {
    const store = await loadWorld('/');
    await assert.rejects(store.fetchFood(), /food\.json: bad json/);
  });
});

test('fetchTraffic asks with the data version, and refuses a file of another shape', async () => {
  const good = { v: 1, off: [], j: [] };
  await withNetwork({ ...files(), 'traffic.json': JSON.stringify(good) }, async asked => {
    const store = await loadWorld('/');
    assert.deepEqual(await store.fetchTraffic(), good);
    assert.match(asked.find(a => a.name === 'traffic.json').url, /traffic\.json\?v=./);
  });
  await withNetwork({ ...files(), 'traffic.json': JSON.stringify({ v: 1, off: [] }) }, async () => {
    const store = await loadWorld('/');
    await assert.rejects(store.fetchTraffic(), /traffic\.json: bad json/);
  });
});
