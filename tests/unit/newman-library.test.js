import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { pointInRing } from '../../src/shared/poly.js';
import { edge } from '../../src/landmarks/shared.js';
import { standingSpot } from '../../src/ui/places.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import library from '../../src/landmarks/newman-library.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import { cameraPose } from '../../src/player/camera.js';
import { cameraDeps } from '../../src/player/camera-deps.js';
import classic from '../../src/styles/classic.js';
import style from '../../src/styles/realistic.js';
import { fixture, heightAt as madeUp } from './landmark-ground.js';
import { rayTree } from './rays.js';
import { watertight } from './watertight.js';
import { overlaps } from './overlaps.js';
import { shippedTiles } from './shipped.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const ID = 'r548450';
const LEVELS = [['classic', null, 10_000], ['smooth', 0, 10_000], ['detailed', 1, 16_000]];
const dress = detail => (detail === null ? null : landmarkDress(style, detail, new THREE.MeshBasicMaterial()));

let store, env, record, rings, ceilings, spawn;
const tiles = [];
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [library], onError: (m, e) => { throw e; } });
  for (const f of shippedTiles()) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    t.records = decodeBuildings(json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    layer.prepare(t);
    tiles.push(t);
  }
  record = tiles.flatMap(t => t.records).find(r => r.id === ID);
  rings = library.collision({ records: [record], heightAt: store.heightAt });
  [ceilings] = library.ceilings({ records: [record], heightAt: store.heightAt });
  spawn = library.spawn();
  env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    surfaces: store.surfacesNear,
    worldBounds: store.worldBounds,
  };
});

const geometry = (detail, records = [record], heightAt = store.heightAt) =>
  library.build({ THREE, records, heightAt, palette: classic.palette, material: new THREE.MeshBasicMaterial(), dress: dress(detail) }).geometry;
const points = ring => Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i], ring[2 * i + 1]]);
const outline = () => rings[0];
const posts = () => rings.slice(1);
// the middle of the walk under the drum, from one end to the other: halfway between the edge above and the glass
function strip() {
  const p = points(ceilings.ring), n = p.length / 2;
  return Array.from({ length: n }, (_, i) => [(p[i][0] + p[2 * n - 1 - i][0]) / 2, (p[i][1] + p[2 * n - 1 - i][1]) / 2]);
}

test('one mesh, within the budget, the same bytes each time, from the record alone', () => {
  const records = fixture(ID);
  for (const [name, detail, most] of LEVELS) {
    const a = geometry(detail);
    assert.ok(a.index.count / 3 <= most, `${name}: ${a.index.count / 3} triangles`);
    assert.ok(a.attributes.position.array.every(Number.isFinite), name);
    const other = geometry(detail, records, madeUp); // a new ground: built again, not the kept one
    assert.ok(other.index.count / 3 <= most, `${name} on other ground: ${other.index.count / 3}`);
    assert.deepEqual(geometry(detail).attributes.position.array, a.attributes.position.array, name);
  }
  assert.equal(library.build({ THREE, records, heightAt: madeUp, palette: classic.palette, material: new THREE.MeshBasicMaterial() }).isMesh, true);
});

test("tops follow the record's roof within 0.5 m", () => {
  const cast = rayTree(geometry(null));
  let tried = 0;
  const bad = [];
  for (const face of record.roof.faces) {
    const ring = face.xz, xs = ring.filter((_, i) => !(i % 2)), zs = ring.filter((_, i) => i % 2);
    for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 2) {
      for (let z = Math.min(...zs) + 1; z < Math.max(...zs); z += 2) {
        const inside = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => pointInRing(ring, x + a, z + b));
        if (!inside) continue;
        tried++;
        const top = 60 - cast([x, 60, z], [0, -1, 0], 100).front;
        if (!(Math.abs(top - face.y[0]) <= 0.5)) bad.push(`${x.toFixed(1)}, ${z.toFixed(1)}: ${top.toFixed(2)} for ${face.y[0].toFixed(2)}`);
      }
    }
  }
  assert.ok(tried > 200, `${tried}`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${tried}`);
});

function walk(points_) {
  const [x, z] = points_[0];
  let s = { x, y: store.heightAt(x, z), z, yaw: 0, vx: 0, vz: 0, phase: 0 };
  const out = [s];
  let next = 1;
  for (let i = 0; i < 90 * 60 && next < points_.length; i++) {
    const [tx, tz] = points_[next];
    if (Math.hypot(tx - s.x, tz - s.z) < 0.3) { next++; continue; }
    s = stepPlayer(s, { moveX: 0, moveZ: 1 }, Math.atan2(tx - s.x, -(tz - s.z)), 1 / 60, env);
    out.push(s);
  }
  out.reached = next >= points_.length;
  return out;
}

test('the colonnade is walked from end to end and the camera stays under it', () => {
  const way = strip().slice(1, -1); // its two ends are the walls that close it
  assert.ok(way.length >= 10, `${way.length} points: too short to be a colonnade`);
  const states = walk(way);
  assert.ok(states.reached, 'walked through');
  const out = {};
  for (const [i, state] of states.entries()) {
    if (i % 20 || !pointInRing(ceilings.ring, state.x, state.z)) continue;
    assert.equal(store.ceilingAt(state.x, state.z, state.y), 8.2);
    assert.ok(state.y + MOVE.EYE < 8.2, `head in the soffit at ${state.x}, ${state.z}`);
    const deps = cameraDeps(store, { state });
    for (let k = 0; k < 8; k++) {
      for (const pitch of [-0.6, 0, 0.6]) {
        const c = cameraPose(out, state, { yaw: (k * Math.PI) / 4, pitch }, deps);
        assert.ok(c.y < 8.2, `the camera at ${c.y.toFixed(2)} from ${state.x.toFixed(1)}, ${state.z.toFixed(1)}`);
      }
    }
  }
});

test('no walker enters the courtyard', () => {
  const yard = record.rings[1];
  const xs = record.rings[0].filter((_, i) => !(i % 2)), zs = record.rings[0].filter((_, i) => i % 2);
  const box = [Math.min(...xs) - 4, Math.min(...zs) - 4, Math.max(...xs) + 4, Math.max(...zs) + 4];
  const seen = new Set(['0,0']), queue = [[0, 0]], step = 0.75;
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head], ax = box[0] + i * step, az = box[1] + j * step;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = ax + di * step, z = az + dj * step, k = `${i + di},${j + dj}`;
      if (seen.has(k) || x < box[0] || x > box[2] || z < box[1] || z > box[3]) continue;
      if (segmentHit(ax, az, x, z, store.wallsNear(ax, az)) !== null) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
      assert.ok(!pointInRing(yard, x, z), `got into the courtyard at ${x}, ${z}`);
    }
  }
  assert.ok(seen.size > 2000, 'the walk went round');
});

test('a column stops the walker and the camera', () => {
  assert.ok(posts().length >= 5, `${posts().length} columns`);
  const way = strip();
  for (const ring of posts()) {
    assert.ok(!ring.low);
    const p = points(ring), x = p.reduce((s, q) => s + q[0], 0) / p.length, z = p.reduce((s, q) => s + q[1], 0) / p.length;
    // across it, from the walk side to the open air
    const [mx, mz] = way.reduce((best, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? q : best));
    const ux = (x - mx) / Math.hypot(x - mx, z - mz), uz = (z - mz) / Math.hypot(x - mx, z - mz);
    const from = [x - ux * 1.2, z - uz * 1.2], to = [x + ux * 1.2, z + uz * 1.2];
    assert.ok(segmentHit(...from, ...to, store.wallsNear(x, z)) !== null, `the column at ${x.toFixed(1)}, ${z.toFixed(1)} stops no one`);
    assert.ok(segmentHit(...from, ...to, store.boomWallsNear(x, z, store.heightAt(x, z))) !== null, 'and the camera does not go through it');
    assert.equal(store.inside(x, z), true);
  }
});

test('the wall rings do not cross themselves or one another', () => {
  const edges = rings.flatMap((ring, r) => points(ring).map((p, i, all) => ({ r, i, n: all.length, p, q: all[(i + 1) % all.length] })));
  const side = (a, b, c) => Math.sign(Math.round(((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 1e6));
  const crossing = [];
  for (const [k, a] of edges.entries()) {
    for (const b of edges.slice(k + 1)) {
      if (a.r === b.r && (Math.abs(a.i - b.i) === 1 || Math.abs(a.i - b.i) === a.n - 1)) continue;
      if (side(a.p, a.q, b.p) * side(a.p, a.q, b.q) < 0 && side(b.p, b.q, a.p) * side(b.p, b.q, a.q) < 0) {
        crossing.push(`${a.r}:${a.i} ${b.r}:${b.i} at ${a.p.map(v => v.toFixed(1))}`);
      }
    }
  }
  assert.deepEqual(crossing, []);
});

test('what stops the player is what is drawn there', () => {
  const cast = rayTree(geometry(null)), bad = [];
  for (const ring of rings) {
    const p = points(ring);
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) continue;
      const n = [(bz - az) / L, -(bx - ax) / L]; // outward, the building being on the right
      for (const t of [0.3, 0.5, 0.7]) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = store.heightAt(x, z) + 1.2;
        const hit = cast([x + n[0] * 0.3, y, z + n[1] * 0.3], [-n[0], 0, -n[1]], 5).front;
        // a column is round inside its eight sides, and a buttress may stand a hand short of its ring
        if (!(hit < 0.3 + 0.12)) bad.push(`${x.toFixed(2)}, ${z.toFixed(2)}: drawn ${(hit - 0.3).toFixed(2)} m further in`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length}`);
});

test('no tree stands in the library or its colonnade', () => {
  for (const t of tiles) {
    const trees = t.json.t;
    for (let i = 0; i < trees.length; i += 4) {
      const x = t.tx * 256 + trees[i] / 10, z = t.tz * 256 + trees[i + 1] / 10;
      assert.ok(!pointInRing(record.rings[0], x, z) || pointInRing(record.rings[1], x, z), `a tree at ${x}, ${z}`);
    }
  }
});

test('the arrival is open ground that sees the drum', () => {
  assert.equal(store.inOutline(spawn.x, spawn.z), false);
  assert.deepEqual(standingSpot(store, spawn), spawn, 'not on a road, under a deck or astride a kerb');
  const [nx, nz] = resolveCircle(spawn.x, spawn.z, MOVE.RADIUS, store.wallsNear(spawn.x, spawn.z));
  assert.ok(Math.hypot(nx - spawn.x, nz - spawn.z) < 0.001, 'clear of walls');
  const behind = segmentHit(spawn.x, spawn.z, spawn.x - Math.sin(spawn.yaw) * 4.5, spawn.z + Math.cos(spawn.yaw) * 4.5, store.wallsNear(spawn.x, spawn.z));
  assert.equal(behind, null, 'room for the camera');
  // straight ahead and up, the first thing of the model is the drum, above the windows' lowest band
  const eye = [spawn.x, store.heightAt(spawn.x, spawn.z) + 2.5, spawn.z];
  const d = [Math.sin(spawn.yaw), 0.2, -Math.cos(spawn.yaw)], k = Math.hypot(...d);
  const far = rayTree(geometry(null))(eye, d.map(v => v / k), 200).front;
  assert.ok(far > 30 && far < 90, `${far.toFixed(0)} m`);
});

for (const [name, detail] of LEVELS) {
  test(`${name}: no holes, and no two faces in one plane`, () => {
    const g = geometry(detail);
    assert.deepEqual(watertight(g, { heightAt: store.heightAt }).leaks.slice(0, 5), []);
    assert.deepEqual(overlaps(g, (x, z) => [x, z]).slice(0, 3), []);
  });
}

test('the outline it walls in is the map outline, drum and all', () => {
  // every vertex of the map's ring is on a wall, or on the edge above the open walk under the drum
  const off = (ring, x, z) => Math.min(...points(ring).map((a, i, all) => {
    const b = all[(i + 1) % all.length], dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
  }));
  for (const [x, z] of points(record.rings[0])) {
    const d = Math.min(off(outline(), x, z), off(ceilings.ring, x, z));
    assert.ok(d < 0.7, `${x.toFixed(1)}, ${z.toFixed(1)}: ${d.toFixed(2)} m`);
  }
});

// ---- faults that were repaired ----------------------------------------------------------------------------------

// A point or direction of the model's frame, [x, h, -z], in the world's.
const world = ([x, h, d]) => [x, h, -d];

// The face with the wooden doors, as the model finds it: { f, s, d }, the doors' middle at s and their sill at d.
function doorFace() {
  const ring = record.rings[0], n = ring.length / 2;
  const i = points(ring).reduce((best, [x, z], k, all) => (Math.hypot(x - 226.9, z + 127.3) < Math.hypot(all[best][0] - 226.9, all[best][1] + 127.3) ? k : best), 0);
  const j = (i + 1) % n, f = edge([ring[2 * i], -ring[2 * i + 1]], [ring[2 * j], -ring[2 * j + 1]]), s = f.length / 2;
  const ground = x => { const p = f.at(x, 0, 0.5); return store.heightAt(p[0], -p[2]); };
  return { f, s, d: Math.max(ground(s - 2.4), ground(s), ground(s + 2.4)) };
}

test('no string course crosses the tall window over the doors', () => {
  const { f, s } = doorFace(), bad = [];
  for (const [name, detail] of LEVELS) {
    const cast = rayTree(geometry(detail));
    for (let x = s - 1.6; x <= s + 1.6; x += 0.1) {
      for (let h = 20.27; h < 20.5; h += 0.1) {
        const proud = 1 - cast(world(f.at(x, h, 1)), world(f.out.map(v => -v)), 3).front;
        if (proud > 0.09) bad.push(`${name} ${(x - s).toFixed(1)}, ${h.toFixed(2)}: ${proud.toFixed(2)} proud`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 4), [], `${bad.length}`);
});

// The triangles of a geometry: { at: the middle, area, lum }.
function triangles(g) {
  const P = g.attributes.position.array, C = g.attributes.color.array, I = g.index.array, out = [];
  for (let k = 0; k < I.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map(n => new THREE.Vector3().fromArray(P, 3 * I[k + n]));
    const at = a.clone().add(b).add(c).divideScalar(3), col = new THREE.Color().fromArray(C, 3 * I[k]);
    out.push({ at, area: b.sub(a).cross(c.sub(a)).length() / 2, lum: 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b });
  }
  return out;
}

test('the middle tier of the tall window is pale stone, not dark openings', () => {
  const { f, s, d } = doorFace(), [ox, , oz] = f.at(0, 0); // in the model's frame, whose d is -z
  for (const [name, detail] of LEVELS) {
    let dark = 0, all = 0;
    for (const t of triangles(geometry(detail))) {
      const x = (t.at.x - ox) * f.along[0] + (-t.at.z - oz) * f.along[2], p = (t.at.x - ox) * f.out[0] + (-t.at.z - oz) * f.out[2];
      if (Math.abs(x - s) > 1.7 || t.at.y < d + 7.65 || t.at.y > d + 8.6 || p < 0.03 || p > 0.2) continue;
      if (t.lum < 0.1) dark += t.area;
      all += t.area;
    }
    assert.ok(all > 0, name);
    assert.ok(dark < 0.02, `${name}: ${dark.toFixed(2)} square metres of near black`);
  }
});

test("the drum's stone is darker than its piers, and mixed", () => {
  for (const [name, detail] of LEVELS) {
    const g = geometry(detail), tris = triangles(g);
    // on the drum, between the lowest band and the one over it: nothing but stone there
    const stones = tris.filter(t => t.at.x > 262 && t.at.z < -100 && t.at.z > -150 && t.at.y > 13.6 && t.at.y < 14.2);
    const cast = rayTree(g), [a, b] = [strip()[3], strip()[4]];
    assert.ok(a && b);
    // the piers and courses: the most common colour of the drum's proud bands
    const creams = tris.filter(t => t.at.x > 262 && t.at.z < -100 && t.at.z > -150 && t.at.y > 14.85 && t.at.y < 16.3);
    const cream = Math.max(...creams.map(t => t.lum));
    const tall = tris.filter(t => t.area > 30 && t.at.y < 27 && t.at.x > 275 && t.at.z > -135 && t.at.z < -100);
    const lead = tall.reduce((sum, t) => sum + t.lum * t.area, 0) / tall.reduce((sum, t) => sum + t.area, 0);
    assert.ok(tall.length > 0 && cast, name);
    assert.ok(lead < 0.5 * cream, `${name}: stone ${lead.toFixed(3)} beside piers ${cream.toFixed(3)}`);
    if (name !== 'smooth') assert.ok(new Set(stones.map(t => t.lum.toFixed(3))).size >= 3, `${name}: ${stones.length} stones`);
  }
});

test('the camera under the drum is never in a column, and no column stands between it and the player', () => {
  const states = walk(strip().slice(1, -1)), out = {}, bad = [];
  const centres = posts().map(r => points(r).reduce((c, [x, z]) => [c[0] + x / (r.length / 2), c[1] + z / (r.length / 2)], [0, 0]));
  const toColumns = (ax, az, bx, bz) => Math.min(...centres.map(([x, z]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  }));
  // walking the middle, and standing just inside each column
  const walkway = strip();
  const beside = centres.map(([x, z]) => {
    const [mx, mz] = walkway.reduce((best, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? q : best));
    const L = Math.hypot(mx - x, mz - z), px = x + ((mx - x) / L) * 0.75, pz = z + ((mz - z) / L) * 0.75;
    return { x: px, y: store.heightAt(px, pz), z: pz };
  });
  for (const state of [...states.filter((_, i) => !(i % 20)), ...beside]) {
    const deps = cameraDeps(store, { state });
    for (let k = 0; k < 24; k++) {
      for (const pitch of [-0.4, 0, 0.4]) {
        const c = cameraPose(out, state, { yaw: (k * Math.PI) / 12, pitch }, deps);
        const d = toColumns(state.x, state.z, c.x, c.z);
        if (d < 0.32) bad.push(`from ${state.x.toFixed(1)}, ${state.z.toFixed(1)}: ${d.toFixed(2)} m from a column's middle`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 4), [], `${bad.length}`);
});
