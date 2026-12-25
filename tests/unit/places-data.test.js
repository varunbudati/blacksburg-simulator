import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, segmentHit } from '../../src/shared/collide.js';
import { ROOM, TRUNK, walkLines } from '../../src/shared/trunks.js';
import { CELL, makeGrid } from '../../src/shared/car-walls.js';
import { MOVE } from '../../src/shared/move.js';
import { CAMERA } from '../../src/player/camera.js';
import { pointInRings } from '../../src/shared/poly.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { makeProjector } from '../../src/shared/geo.js';
import { PLACES, arrivalPoint, arrivalBlocked } from '../../src/ui/places.js';
import { landmarksLayer, LANDMARKS } from '../../src/landmarks/index.js';
import { shippedTiles } from './shipped.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

let store, records, landmarks;
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  records = [];
  landmarks = landmarksLayer({ heightAt: store.heightAt });
  for (const f of shippedTiles()) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    t.records = decodeBuildings(json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    landmarks.prepare(t); // landmarks have their own walls, and their own arrival points
    records.push(...t.records);
  }
});

// As the game does it: a landmark says where to stand, the map works it out for every other place.
const arrive = id => {
  const place = PLACES.find(p => p.id === id);
  return (place.landmark && landmarks.spawn(place.landmark)) || arrivalPoint(place, projector, arrivalBlocked(store));
};

const outlineDistance = (rings, x, z) => {
  if (pointInRings(rings, x, z)) return 0;
  let best = Infinity;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const dx = f[i] - f[j], dz = f[i + 1] - f[j + 1], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - f[j]) * dx + (z - f[j + 1]) * dz) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - f[j] - dx * t, z - f[j + 1] - dz * t));
    }
  }
  return best;
};

test('a courtyard counts as inside the outline', () => {
  const rec = records.find(r => r.rings.length > 1);
  assert.ok(rec, 'a building with a courtyard');
  // Just inside the courtyard's first edge: not in the footprint, but within the outer ring.
  const f = rec.rings[1];
  const mx = (f[0] + f[2]) / 2, mz = (f[1] + f[3]) / 2, L = Math.hypot(f[2] - f[0], f[3] - f[1]);
  const nx = (f[3] - f[1]) / L * 0.2, nz = -(f[2] - f[0]) / L * 0.2;
  const [px, pz] = pointInRings([rec.rings[1]], mx + nx, mz + nz) ? [mx + nx, mz + nz] : [mx - nx, mz - nz];
  assert.equal(pointInRings(rec.rings, px, pz), false);
  assert.equal(store.inside(px, pz), false, 'open ground, so only the outline rule keeps arrivals out');
  assert.equal(arrivalBlocked(store)(px, pz), true);
  assert.equal(arrivalBlocked(store)(0, 0), false);
});

test('the pins of named buildings are at their building', () => {
  const names = { burruss: 'Burruss Hall', newman: 'Newman Library', torgersen: 'Torgersen Hall', squires: 'Squires Student Center', cassell: 'Cassell Coliseum' };
  for (const [id, name] of Object.entries(names)) {
    const place = PLACES.find(p => p.id === id);
    const [x, z] = projector.toWorld(place.lat, place.lon);
    const own = records.filter(r => r.name === name);
    assert.ok(own.length > 0, `${name} is in the data`);
    const d = Math.min(...own.map(r => outlineDistance(r.rings, x, z)));
    assert.ok(d <= 15, `${id}: ${d.toFixed(1)} m from ${name}`);
  }
});

test('a place with a landmark is arrived at where that landmark says', () => {
  const place = PLACES.find(p => p.id === 'burruss');
  assert.equal(place.landmark, 'burruss-hall');
  assert.ok(landmarks.spawn(place.landmark), 'the module gives a spawn');
  for (const p of PLACES) if (p.landmark) assert.ok(landmarks.spawn(p.landmark), `${p.id} names a landmark that has a spawn`);
});

test('no tree trunk stands on or just ahead of a landmark arrival', () => {
  const spot = landmarks.spawn('burruss-hall');
  for (const f of shippedTiles()) {
    const [tx, tz] = parseKey(f.slice(0, -5)), t = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8')).t;
    for (let i = 0; i < t.length; i += 4) {
      const x = tx * 256 + t[i] / 10, z = tz * 256 + t[i + 1] / 10;
      assert.ok(Math.hypot(x - spot.x, z - spot.z) > 3, `a tree at ${x}, ${z}`);
    }
  }
});

test('every arrival is outside buildings and water and clear of every wall', () => {
  for (const place of PLACES) {
    const a = arrive(place.id);
    assert.equal(store.inside(a.x, a.z), false, `${place.id} inside`);
    assert.equal(store.inOutline(a.x, a.z), false, `${place.id} within an outline`);
    assert.notEqual(store.coverAt(a.x, a.z), 'water', `${place.id} in water`);
    const d = wallDistance(a.x, a.z);
    assert.ok(d >= MOVE.RADIUS, `${place.id}: ${d.toFixed(2)} m from a wall`);
  }
});

test('the camera has its full length behind every arrival', () => {
  assert.equal(CAMERA.DISTANCE, 4.5);
  const short = [];
  for (const place of PLACES) {
    const a = arrive(place.id); // the view looks along (sin yaw, -cos yaw), and the camera sits the other way
    const hit = segmentHit(a.x, a.z, a.x - Math.sin(a.yaw) * CAMERA.DISTANCE, a.z + Math.cos(a.yaw) * CAMERA.DISTANCE, store.wallsNear(a.x, a.z));
    if (hit !== null) short.push(`${place.id}: a wall ${(hit * CAMERA.DISTANCE).toFixed(2)} m behind`);
  }
  assert.deepEqual(short, []);
});

function wallDistance(x, z) {
  let best = Infinity;
  for (const w of store.wallsNear(x, z)) {
    for (let i = 0; i < w.length; i += 4) {
      const dx = w[i + 2] - w[i], dz = w[i + 3] - w[i + 1], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - w[i]) * dx + (z - w[i + 1]) * dz) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - w[i] - dx * t, z - w[i + 1] - dz * t));
    }
  }
  return best;
}

// True where a walker cannot stand for a trunk.
const inTrunk = (x, z) => store.trunksNear(x, z).some((s) => {
  for (let i = 0; i < s.length; i += 3) if (Math.hypot(x - s[i], z - s[i + 1]) < s[i + 2] + MOVE.RADIUS) return true;
  return false;
});

// The segments of some sets as a grid, and the shortest distance from a point to one of them, Infinity past 2 m.
function segmentsNear(sets) {
  const { walls, wallCells } = makeGrid(sets);
  return (x, z) => {
    let best = Infinity;
    for (let i = Math.floor((x - 2) / CELL); i <= Math.floor((x + 2) / CELL); i++) {
      for (let j = Math.floor((z - 2) / CELL); j <= Math.floor((z + 2) / CELL); j++) {
        for (const n of wallCells.get(i * 100003 + j) ?? []) {
          const ax = walls[4 * n], az = walls[4 * n + 1], dx = walls[4 * n + 2] - ax, dz = walls[4 * n + 3] - az, l2 = dx * dx + dz * dz;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
          best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
      }
    }
    return best <= 2 ? best : Infinity;
  };
}

// Taking discs that touch neither a wall nor each other out of open ground never parts it, so this is what keeps every
// door, passage and walk reachable; the middle of every walk is left clear besides.
test('every solid trunk leaves room to walk round it, and the middle of every mapped walk', () => {
  const bad = [], solid = [];
  let trees = 0;
  for (const f of shippedTiles()) {
    const [tx, tz] = parseKey(f.slice(0, -5)), t = store.tile(f.slice(0, -5));
    if (!t.json.t.length) continue;
    trees += t.json.t.length / 4;
    const wall = segmentsNear(store.wallsNear(tx * 256 + 128, tz * 256 + 128)), walk = segmentsNear([walkLines(t.json, tx, tz)]);
    for (let i = 0; i < t.json.t.length; i += 4) {
      const x = tx * 256 + t.json.t[i] / 10, z = tz * 256 + t.json.t[i + 1] / 10;
      let own = null;
      for (const s of store.trunksNear(x, z)) for (let k = 0; k < s.length; k += 3) if (Math.hypot(s[k] - x, s[k + 1] - z) < 0.01) own = [s[k], s[k + 1], s[k + 2]];
      if (!own) continue;
      solid.push(...own);
      const [cx, cz, r] = own;
      if (wall(cx, cz) - r < ROOM.wall - 1e-3) bad.push(`${f}: a wall by ${cx},${cz}`);
      if (walk(cx, cz) - r < ROOM.line - 1e-3) bad.push(`${f}: a walk by ${cx},${cz}`);
    }
  }
  assert.ok(solid.length / 3 > trees / 2, `${solid.length / 3} of ${trees} trees are solid`);
  // every solid trunk against every other one near it, of whatever tile
  const { circles, circleCells } = makeGrid([], [solid]);
  const reach = 2 * TRUNK.max + ROOM.wall;
  for (let k = 0; k < circles.length; k += 3) {
    const x = circles[k], z = circles[k + 1], r = circles[k + 2];
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        for (const n of circleCells.get(i * 100003 + j) ?? []) {
          const d = Math.hypot(circles[3 * n] - x, circles[3 * n + 1] - z);
          if (d > 0.01 && d - circles[3 * n + 2] - r < ROOM.wall - 1e-3) bad.push(`two trunks at ${x},${z}`);
        }
      }
    }
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test('no arrival is within a trunk', () => {
  assert.deepEqual(PLACES.filter((p) => { const a = arrive(p.id); return inTrunk(a.x, a.z); }).map((p) => p.id), []);
});

// A walk on a 1 m grid from the point: how far from it the walk gets, up to `goal`.
function reach(x0, z0, goal) {
  const seen = new Set(['0,0']), queue = [[0, 0]];
  let far = 0;
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    far = Math.max(far, Math.hypot(i, j));
    if (far >= goal) break;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj, k = `${ni},${nj}`;
      if (seen.has(k)) continue;
      const x = x0 + ni, z = z0 + nj;
      if (store.inside(x, z) || wallDistance(x, z) < MOVE.RADIUS || inTrunk(x, z) || segmentHit(x0 + i, z0 + j, x, z, store.wallsNear(x, z)) !== null) continue;
      seen.add(k);
      queue.push([ni, nj]);
    }
  }
  return far;
}

test('no arrival is closed in: a walk from it reaches 150 m away', () => {
  for (const place of PLACES) {
    const a = arrive(place.id);
    const far = reach(a.x, a.z, 150);
    assert.ok(far >= 150, `${place.id}: only ${far.toFixed(0)} m from the arrival point`);
  }
});
