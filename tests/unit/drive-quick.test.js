// Cars ask the world many times a frame, so the answers are found through boxes and shorter lists. These tests ask the
// same the long way, on the shipped map round the lawn and the War Memorial.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings, ceilingAt } from '../../src/shared/tiledata.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { driveDeps } from '../../src/player/drive-camera.js';
import { createCar, stepCar, CARS, DRIVE } from '../../src/shared/drive.js';

const root = new URL('../../', import.meta.url);
const bytes = (path) => { const b = readFileSync(new URL(path, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const config = json('world.config.json');

function campus() {
  const store = makeStore(json('public/data/manifest.json'), readPack(bytes('public/data/far.bin')));
  const landmarks = landmarksLayer({ heightAt: store.heightAt });
  for (let tx = -2; tx <= 2; tx++) {
    for (let tz = -2; tz <= 2; tz++) {
      const key = tileKey(tx, tz);
      if (!existsSync(new URL(`public/data/t/${key}.json`, root))) continue;
      const data = { key, tx, tz, heights: new Int16Array(bytes(`public/data/t/${key}.h.bin`)), json: json(`public/data/t/${key}.json`), walls: [], records: [], ready: true };
      store.addTile(key, data);
      data.records = decodeBuildings(data.json, tx, tz, store.heightAt);
      data.walls = buildTileWalls(data.records, data.json, tx, tz);
      landmarks.prepare(data);
    }
  }
  return store;
}

// a small random sequence, the same every run
function numbers(seed) {
  return () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
}

// What env.blocked answers, with every ring of every loaded tile looked at.
function slow(store, x, z, y, r) {
  const b = store.worldBounds, m = DRIVE.edgeMargin, tx = Math.floor(x / 256), tz = Math.floor(z / 256);
  const own = store.tile(tileKey(tx, tz));
  if (store.has(tileKey(tx, tz)) && !own?.ready) return 'unloaded';
  if (x - r < b.minX + m || x + r > b.maxX - m || z - r < b.minZ + m || z + r > b.maxZ - m) return 'edge';
  const tiles = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const t = store.tile(tileKey(tx + i, tz + j)); if (t) tiles.push(t); }
  const water = (own?.json.a ?? []).some((a) => a.k === 'water' && pointInRings([a.r[0]], (x - tx * 256) * 10, (z - tz * 256) * 10));
  const built = tiles.some((t) => t.records.some((rec) => {
    const s = rec.solid || rec;
    return pointInRings(s.rings, x, z) && !(s.gaps.length && ceilingAt(s.gaps, x, z) !== null);
  }));
  if (water || built) return 'water';
  const areas = [...config.noDrive, ...config.plainGround, ...tiles.flatMap((t) => (t.surfaces ?? []).map((f) => f.ring))];
  const rim = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r]);
  for (const ring of areas) {
    for (const [dx, dz] of r > 0 ? [[0, 0], ...rim] : [[0, 0]]) if (pointInRing(ring, x + dx, z + dz)) return 'keep';
  }
  return null;
}

test('the quick answer to whether a car may stand somewhere equals the slow one', () => {
  const store = campus(), env = driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround });
  const next = numbers(7), found = { null: 0, keep: 0, water: 0 };
  for (let n = 0; n < 10_000; n++) {
    const x = -260 + next() * 520, z = -260 + next() * 520, r = n % 5 === 0 ? 0 : n % 2 ? 1 : 0.9;
    const y = store.heightAt(x, z), want = slow(store, x, z, y, r);
    assert.equal(env.blocked(x, z, y, r), want, `at ${x.toFixed(2)}, ${z.toFixed(2)}, radius ${r}`);
    found[want]++;
  }
  assert.ok(found.null > 1000 && found.keep > 1000 && found.water > 500, JSON.stringify(found));
});

test('the camera\'s shorter list of surfaces gives the heights the store\'s whole list gives', () => {
  const store = campus(), next = numbers(11);
  let raised = 0;
  for (let n = 0; n < 300; n++) {
    const [x, z] = n % 2 ? [80 + next() * 120, 80 + next() * 120] : [120 + next() * 80, -200 + next() * 80];
    const car = createCar('pickup', x, store.heightAt(x, z), z, 0);
    const quick = driveDeps(store, car), whole = driveDeps({ ...store, tilesNear: undefined }, car);
    for (let k = 0; k < 10; k++) {
      const px = x + next() * 30 - 15, pz = z + next() * 30 - 15, h = whole.heightAt(px, pz);
      assert.equal(quick.heightAt(px, pz), h, `car ${x.toFixed(1)}, ${z.toFixed(1)} to ${px.toFixed(1)}, ${pz.toFixed(1)}`);
      if (h > store.heightAt(px, pz) + 0.05) raised++;
    }
  }
  assert.ok(raised > 20, `${raised} of the points are on a floor over the ground`);
});

test('the quick answer to whether a car\'s body is over kept ground equals the slow one', () => {
  const store = campus(), env = driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround });
  const rings = [...config.noDrive, ...config.plainGround];
  for (let tx = -2; tx <= 2; tx++) for (let tz = -2; tz <= 2; tz++) rings.push(...(store.tile(tileKey(tx, tz))?.surfaces ?? []).map((f) => f.ring));
  const next = numbers(5);
  let over = 0, clear = 0;
  for (let n = 0; n < 3000; n++) {
    // near the corners of the areas, where the answer changes
    const ring = rings[Math.floor(next() * (n % 2 ? config.noDrive.length : rings.length))], i = 2 * Math.floor(next() * (ring.length / 2));
    const j = (i + 2) % ring.length, t = next();
    const x = ring[i] + (ring[j] - ring[i]) * t + next() * 14 - 7, z = ring[i + 1] + (ring[j + 1] - ring[i + 1]) * t + next() * 14 - 7;
    const yaw = next() * 6.3, size = CARS[n % 3 ? 'pickup' : 'small'], y = store.heightAt(x, z);
    // the long way: every point of the body 8 cm apart
    const on = (px, pz) => ['road', 'junction', 'deck'].includes(store.roadAt(px, pz, y + DRIVE.rayUp)?.kind);
    const deep = (tol) => {
      const a = size.length / 2 - tol, b = size.width / 2 - tol, fx = Math.sin(yaw), fz = -Math.cos(yaw);
      for (let p = 0; p <= 1.0001; p += 1 / 66) for (let q = 0; q <= 1.0001; q += 1 / 25) {
        const u = a * (2 * p - 1), v = b * (2 * q - 1), px = x + fx * u - fz * v, pz = z + fz * u + fx * v;
        if (rings.some((r) => pointInRing(r, px, pz)) && !on(px, pz)) return true;
      }
      return false;
    };
    const quick = env.over(x, z, yaw, y, size);
    if (quick) { assert.ok(deep(-0.01), `said over, is not: ${x}, ${z}, ${yaw}`); over++; }
    else { assert.ok(!deep(0), `over and not said: ${x}, ${z}, ${yaw}`); clear++; }
  }
  assert.ok(over > 500 && clear > 300, `${over}, ${clear}`);
});

test('a car that stands over a corner of the lawn gets no further onto it, and can back off', () => {
  // a corner of its own, out on the grass: those of the lawn's ring are all on the street
  const corner = [-157.6, 2.3, -172.6, 20.4, -150, 40, -130.1, -23.9];
  const env = driveEnv(campus(), { noDrive: [corner] });
  // the corner at (-157.6, 2.3), from the west, the front of the car already over it
  for (const kind of ['small', 'pickup']) {
    const x = -159.64, z = 2.4, car = createCar(kind, x, env.ground(x, z, Infinity).h, z, 1.691), size = CARS[kind];
    const over = () => env.overBy(car.x, car.z, car.yaw, car.gy, size);
    const start = over();
    assert.ok(start > 0, kind);
    for (let i = 0; i < 360; i++) {
      stepCar(car, { throttle: 1, steer: [0, 1, -1][Math.floor(i / 120)] }, 1 / 60, env);
      assert.ok(over() <= start, `${kind}: ${over()} from ${start} at ${car.x}, ${car.z}`);
    }
    for (let i = 0; i < 180; i++) stepCar(car, { throttle: -1 }, 1 / 60, env);
    assert.equal(over(), 0, `${kind}: still over at ${car.x}, ${car.z}`);
  }
});
