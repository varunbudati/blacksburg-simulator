// Lane Stadium on the shipped ground, with the four records as a tile holds them (tests/unit/records/r2417911.json).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import laneStadium from '../../src/landmarks/lane-stadium.js';
import { FIELD, NORTH_GROUND, NORTH_Z, SOUTH } from '../../src/landmarks/lane-stadium-plan.js';
import { makeStore } from '../../src/world/store.js';
import { readPack } from '../../src/shared/binpack.js';
import { buildTileWalls, resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { pointInRing } from '../../src/shared/poly.js';
import { CAMERA } from '../../src/player/camera.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import classic from '../../src/styles/classic.js';
import realistic from '../../src/styles/realistic.js';
import { fixture } from './landmark-ground.js';
import { rayTree } from './rays.js';
import { watertight } from './watertight.js';

const data = new URL('../../public/data/', import.meta.url);
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const json = key => JSON.parse(readFileSync(new URL(`t/${key}.json`, data), 'utf8'));

let store, records, solid, env, geometry, cast;
const build = dress => laneStadium.build({ THREE, records, heightAt: store.heightAt, palette: classic.palette, material: new THREE.MeshBasicMaterial(), dress }).geometry;
const dressed = detail => landmarkDress(realistic, detail, new THREE.MeshBasicMaterial());

before(() => {
  store = makeStore(JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8')), readPack(toBuffer(readFileSync(new URL('far.bin', data)))));
  // the stadium's tile and those round its arrival and corners, their ground only; the walls are the four records'
  for (const [tx, tz] of [[0, 2], [1, 2], [0, 3], [1, 3]]) {
    const key = `${tx}_${tz}`;
    store.addTile(key, { key, tx, tz, heights: new Int16Array(toBuffer(readFileSync(new URL(`t/${key}.h.bin`, data)))), json: json(key), walls: [], records: [], ready: true });
  }
  records = fixture('r2417911', store.heightAt);
  // as the layer does it: the module's own rings (the four records' and the goalposts') in place of the records'
  solid = laneStadium.collision?.({ records, heightAt: store.heightAt }) ?? records.map(r => r.rings[0]);
  const walls = buildTileWalls([{ rings: solid, gaps: [] }], { a: [] }, 1, 3);
  env = {
    heightAt: store.heightAt, resolve: (x, z, r) => resolveCircle(x, z, r, walls), surfaces: () => [], walls,
    inside: (x, z) => solid.some(ring => pointInRing(ring, x, z)), worldBounds: store.worldBounds,
  };
  geometry = build(null);
  cast = rayTree(geometry);
});

test('one mesh within budget at both levels, the same bytes twice', () => {
  const triangles = g => g.index.count / 3;
  assert.ok(triangles(geometry) > 8000 && triangles(geometry) <= 20_000, `${triangles(geometry)} triangles in Classic`);
  for (const [detail, budget] of [[0, 20_000], [1, 40_000]]) {
    const g = build(dressed(detail));
    assert.ok(triangles(g) <= budget, `${triangles(g)} triangles at detail ${detail}`);
    for (const name of ['position', 'normal', 'color', 'aFac', 'aMat']) assert.ok(g.attributes[name].array.every(Number.isFinite), name);
  }
  const again = build(dressed(0)), first = build(dressed(1)), once = build(null); // other dresses in between: built anew each time
  assert.deepEqual(Buffer.from(once.attributes.position.array.buffer), Buffer.from(geometry.attributes.position.array.buffer));
  assert.deepEqual(Buffer.from(once.attributes.color.array.buffer), Buffer.from(geometry.attributes.color.array.buffer));
  assert.ok(again.index.count < first.index.count);
});

function walk(points, seconds = 90) {
  const [x, z] = points[0];
  let s = { x, y: store.heightAt(x, z), z, yaw: 0, vx: 0, vz: 0, phase: 0 }, next = 1;
  const out = [s];
  for (let i = 0; i < seconds * 60 && next < points.length; i++) {
    const [tx, tz] = points[next];
    if (Math.hypot(tx - s.x, tz - s.z) < 0.25) { next++; continue; }
    s = stepPlayer(s, { moveX: 0, moveZ: 1 }, Math.atan2(tx - s.x, -(tz - s.z)), 1 / 60, env);
    out.push(s);
  }
  out.reached = next >= points.length;
  return out;
}

const MIDFIELD = [FIELD.x, FIELD.z];
const CORNERS = {
  'north-west': [[316, 768], [338, 777], [352, 792]], 'north-east': [[424, 765], [405, 775], [396, 786]],
  'south-east': [[440, 927], [412, 908], [401, 901]], 'south-west': [[327, 921], [343.5, 906.5], [353, 896]],
};

test('a walker gets from outside each of the four corners to the middle of the field', () => {
  for (const [corner, way] of Object.entries(CORNERS)) {
    assert.ok(!env.inside(...way[0]), `${corner}: the start is outside every ring`);
    assert.ok(walk([...way, MIDFIELD]).reached, corner);
  }
});

test('a walker on the field cannot enter a stand', () => {
  for (const goal of [[460, 842], [460, 800], [290, 842], [300, 890], [372, 955], [340, 940], [372, 745], [392, 750]]) {
    const way = walk([MIDFIELD, goal], 40);
    assert.ok(!way.reached, `${goal} was reached`);
    for (const s of way) assert.ok(!env.inside(s.x, s.z), `inside a stand at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
  }
});

test('no edge of a ring is without a drawn wall to 2.2 m', () => {
  const bare = [];
  for (const rec of records) {
    const ring = rec.rings[0];
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1], L = Math.hypot(dx, dz);
      if (L < 0.6) continue;
      const n = [dz / L, -dx / L]; // out of the ring
      for (let s = 0.3; s < L - 0.29; s += 1) {
        const x = ring[i] + (dx * s) / L, z = ring[i + 1] + (dz * s) / L;
        for (const h of [0.3, 1.2, 2.2]) {
          // from a metre outside toward the inside: something drawn within a metre of the ring
          const y = store.heightAt(x + n[0] * 0.5, z + n[1] * 0.5) + h;
          const hit = cast([x + n[0], y, z + n[1]], [-n[0], 0, -n[1]], 2);
          if (!(Math.min(hit.front, hit.back) < 2)) bare.push(`${rec.id} edge ${i / 2} at ${x.toFixed(1)}, ${z.toFixed(1)}, ${h} m`);
        }
      }
    }
  }
  assert.deepEqual(bare.slice(0, 8), [], `${bare.length} bare places`);
});

test('the field is between 0.05 and 0.15 above the ground', () => {
  const { x, z, ax, az, length, width } = FIELD;
  for (let u = -length / 2; u <= length / 2; u += 1.1) {
    for (let v = -width / 2; v <= width / 2; v += 1.1) {
      const px = x + ax * u + az * v, pz = z + az * u - ax * v;
      const hit = cast([px, 30, pz], [0, -1, 0], 40);
      const above = 30 - hit.front - store.heightAt(px, pz);
      if (Math.abs(u) > length / 2 - 2 && Math.abs(v) < 4) continue; // under a goalpost
      assert.ok(above >= 0.05 && above <= 0.15, `${above.toFixed(3)} at ${px.toFixed(1)}, ${pz.toFixed(1)}`);
    }
  }
});

test('no tree stands inside', () => {
  for (const key of ['1_2', '1_3', '0_2', '0_3']) {
    const t = json(key).t, [tx, tz] = key.split('_').map(Number);
    for (let i = 0; i < t.length; i += 4) {
      const x = tx * 256 + t[i] / 10, z = tz * 256 + t[i + 1] / 10;
      assert.ok(!env.inside(x, z), `a tree at ${x}, ${z}`);
    }
  }
});

test('the arrival is clear and sees the field', () => {
  const spot = laneStadium.spawn({});
  assert.ok(!env.inside(spot.x, spot.z));
  const [x, z] = resolveCircle(spot.x, spot.z, MOVE.RADIUS + 0.3, env.walls);
  assert.deepEqual([x, z], [spot.x, spot.z]);
  const ahead = [Math.sin(spot.yaw), -Math.cos(spot.yaw)];
  assert.equal(segmentHit(spot.x, spot.z, spot.x - ahead[0] * CAMERA.DISTANCE, spot.z - ahead[1] * CAMERA.DISTANCE, env.walls), null, 'room for the camera');
  // from the eyes, the turf 55 m ahead
  const eye = [spot.x, store.heightAt(spot.x, spot.z) + MOVE.EYE, spot.z];
  const px = spot.x + ahead[0] * 55, pz = spot.z + ahead[1] * 55, at = [px, store.heightAt(px, pz) + 0.1, pz];
  const d = at.map((v, k) => v - eye[k]), L = Math.hypot(...d);
  const hit = cast(eye, d.map(v => v / L), L + 1);
  assert.ok(Math.abs(hit.front - L) < 0.6, `something ${hit.front.toFixed(1)} m away hides the grass ${L.toFixed(1)} m away`);
});

test('every polygon is named at both levels', () => {
  for (const detail of [0, 1]) assert.doesNotThrow(() => build(dressed(detail)));
});

test('the outside of the stadium is watertight', { timeout: 120_000 }, () => {
  const found = watertight(geometry, { heightAt: store.heightAt, samples: 5000, step: 1.6 });
  assert.ok(found.rays > 10_000);
  // A slit where a coping or a thin end meets the next part, too narrow to be seen, is let through: something that the
  // rays 15 cm to both sides of it, one way or the other, do not find. A real opening is wider than that both ways.
  const front = (eye, at) => { const d = at.map((v, k) => v - eye[k]), L = Math.hypot(...d), hit = cast(eye, d.map(v => v / L)); return !(hit.back < hit.front - 0.002); };
  const holes = found.leaks.filter(line => {
    const n = line.match(/-?[\d.]+/g).map(Number), at = n.slice(0, 3), eye = n.slice(3);
    const d = at.map((v, k) => v - eye[k]), flat = Math.hypot(d[0], d[2]) || 1, L = Math.hypot(...d);
    const side = [-d[2] / flat, 0, d[0] / flat], up = [-d[1] * d[0] / flat / L, flat / L, -d[1] * d[2] / flat / L];
    return ![side, up].some(a => [-0.15, 0.15].every(s => front(eye, at.map((v, k) => v + a[k] * s))));
  });
  assert.deepEqual(holes.slice(0, 12), [], `${holes.length} holes of ${found.leaks.length} leaks`);
});

// how far (x, z) lies outside every wall the player meets; 0 inside one
function outside(x, z) {
  if (env.inside(x, z)) return 0;
  let best = Infinity;
  for (const r of solid) {
    for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1];
      const t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (z - r[i + 1]) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - r[i] - dx * t, z - r[i + 1] - dz * t));
    }
  }
  return best;
}
// points over every triangle of the model, about half a metre apart, as [x, y, z]
function* surfacePoints(g) {
  const P = g.attributes.position.array, I = g.index.array;
  for (let t = 0; t < I.length; t += 3) {
    const v = [0, 1, 2].map(k => [P[3 * I[t + k]], P[3 * I[t + k] + 1], P[3 * I[t + k] + 2]]);
    const long = Math.max(...v.map((p, k) => Math.hypot(...p.map((c, m) => c - v[(k + 1) % 3][m]))));
    const n = Math.min(150, Math.max(1, Math.ceil(long / 0.5)));
    for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) yield v[0].map((c, m) => c + ((v[1][m] - c) * a) / n + ((v[2][m] - c) * b) / n);
  }
}
// the ground the model stands on: typed north of NORTH_Z, the tiles' south of it
function groundAt(x, z) {
  if (z >= NORTH_Z) return store.heightAt(x, z);
  const { x0, z0, dx, dz, rows } = NORTH_GROUND;
  const u = Math.min(Math.max((x - x0) / dx, 0), rows[0].length - 1.001), v = Math.min(Math.max((z - z0) / dz, 0), rows.length - 1.001);
  const i = Math.floor(u), j = Math.floor(v), mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(rows[j][i], rows[j][i + 1], u - i), mix(rows[j + 1][i], rows[j + 1][i + 1], u - i), v - j);
}

test('nothing drawn at body height stands where a walker can go', () => {
  const loose = new Set();
  for (const [x, y, z] of surfacePoints(geometry)) {
    const h = y - groundAt(x, z);
    if (h < 0.3 || h > 2.2 || outside(x, z) <= 0.45) continue;
    loose.add(`${Math.round(x)}, ${Math.round(z)}`);
  }
  assert.deepEqual([...loose].slice(0, 12), [], `${loose.size} places`);
});

test("the south stand's seats stay inside its side walls", () => {
  const out = new Set();
  for (const [x, y, z] of surfacePoints(geometry)) {
    if (x < 305 || x > 450 || z < SOUTH.foot + 0.5 || z > 945 || y > 30 || y - groundAt(x, z) < 2.2) continue;
    if (outside(x, z) > 0.6) out.add(`${Math.round(x)}, ${Math.round(z)}`);
  }
  assert.deepEqual([...out].slice(0, 12), [], `${out.size} places`);
});

test("the south rim's deck does not end on the outer face of its parapet", () => {
  const ring = records[2].rings[0], P = geometry.attributes.position.array, N = geometry.attributes.normal.array;
  let on = 0;
  for (let i = 0; i < P.length; i += 3) {
    if (Math.abs(P[i + 1] - SOUTH.upper.y[1]) > 0.01 || P[i + 2] < 955 || Math.abs(N[i + 1]) < 0.9) continue;
    for (let k = 24; k < 38; k += 2) if (Math.hypot(P[i] - ring[k], P[i + 2] - ring[k + 1]) < 0.15) on++;
  }
  assert.equal(on, 0, 'deck corners on the outline');
});

test('no lone slab of wall stands in front of the dark under the upper deck', () => {
  // looking north under the south stand at its west jog: nothing nearer than the dark back
  for (const x of [318, 319.5, 321]) {
    for (const y of [9, 12, 17, 24]) {
      const hit = cast([x, y, 958], [0, 0, -1], 30);
      const z = 958 - Math.min(hit.front, hit.back);
      assert.ok(z <= SOUTH.core + 0.05, `something at ${x}, ${y}, ${z.toFixed(2)}, in front of the dark back`);
    }
  }
});

test("the west entrance's broad ring runs from tower to tower", () => {
  const ring = records[1].rings[0], [x0, z0, x1, z1] = ring.slice(62, 66); // points 31 and 32 of the outline
  const L = Math.hypot(x1 - x0, z1 - z0), out = [(z1 - z0) / L, 0, -(x1 - x0) / L];
  const y = store.heightAt((x0 + x1) / 2, (z0 + z1) / 2) + 5.2;
  for (const s of [0.6, L - 0.6, L / 4, L / 2]) {
    const at = [x0 + ((x1 - x0) * s) / L, y + (s === L / 2 ? 4.4 : s === L / 4 ? 3.4 : 0), z0 + ((z1 - z0) * s) / L];
    const hit = cast(at.map((v, k) => v + out[k] * 5), out.map(v => -v), 8);
    assert.ok(Math.abs(hit.front - (5 - 0.62)) < 0.05, `${s.toFixed(1)} m along: ${hit.front.toFixed(2)}`);
  }
});

test("the seats' benches are not made of ribbed sheet", () => {
  const g = build(dressed(1)), M = g.attributes.aMat.array;
  for (let i = 0; i < M.length; i += 3) assert.ok(!(M[i] === 6 && M[i + 1] === 3), 'a ribbed metal face');
});
