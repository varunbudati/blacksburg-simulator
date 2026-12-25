import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { decodeRoads, roadSurface } from '../../src/shared/road.js';
import { stepPlayer } from '../../src/shared/move.js';
import { cameraPose } from '../../src/player/camera.js';
import { cameraDeps } from '../../src/player/camera-deps.js';
import { pointInRings } from '../../src/shared/poly.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import squires, { entrance, flight } from '../../src/landmarks/squires.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import { FINISH } from '../../src/realistic/surfaces.js';
import classic from '../../src/styles/classic.js';
import style from '../../src/styles/realistic.js';
import { rayTree } from './rays.js';
import { watertight } from './watertight.js';

const read = p => readFileSync(new URL(`../../public/data/${p}`, import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const fixture = JSON.parse(readFileSync(new URL('records/w32937985.json', import.meta.url), 'utf8'));

let store, tile, layer, rec, heightAt, env, plain, rings;
const dress = detail => landmarkDress(style, detail, new THREE.MeshBasicMaterial());
const build = d => squires.build({ THREE, records: [rec], heightAt, palette: classic.palette, material: new THREE.MeshBasicMaterial(), dress: d }).geometry;

before(() => {
  store = makeStore(JSON.parse(read('manifest.json')), readPack(toBuffer(read('far.bin'))));
  layer = landmarksLayer({ heightAt: store.heightAt, onError: (m, e) => { throw e; }, modules: [squires] });
  for (const key of ['1_-1', '1_-2', '0_-1']) {
    const [tx, tz] = key.split('_').map(Number), json = JSON.parse(read(`t/${key}.json`));
    const t = { key, tx, tz, heights: new Int16Array(toBuffer(read(`t/${key}.h.bin`))), json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    // Squires from the fixture, its neighbours as shipped
    t.records = decodeBuildings(key === '1_-1' ? { ...json, b: [...json.b.filter(r => r.id !== 'w32937985'), ...fixture.b] } : json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    if (json.r) t.roadSurface = roadSurface(decodeRoads(json.r, tx, tz));
    layer.prepare(t);
    if (key === '1_-1') tile = t;
  }
  heightAt = store.heightAt;
  rec = tile.records.find(r => r.id === 'w32937985');
  rings = rec.solid.rings;
  plain = build(null);
  env = { heightAt, resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)), inside: store.inside, surfaces: store.surfacesNear, worldBounds: store.worldBounds };
});

const triangles = g => g.index.count / 3;
const vertices = g => {
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  return [...new Set(g.index.array)].map(i => ({ i, x: p[3 * i], y: p[3 * i + 1], z: p[3 * i + 2], nx: n[3 * i], ny: n[3 * i + 1], nz: n[3 * i + 2] }));
};

test('budget, one mesh, the same bytes twice', () => {
  for (const [d, most] of [[null, 8000], [dress(0), 8000], [dress(1), 12000]]) {
    // another height function of the same ground builds it afresh
    const a = build(d), b = squires.build({ THREE, records: [rec], heightAt: (x, z) => heightAt(x, z), palette: classic.palette, material: new THREE.MeshBasicMaterial(), dress: d }).geometry;
    assert.notEqual(a, b);
    assert.ok(triangles(a) > 1000 && triangles(a) <= most, `${triangles(a)} triangles`);
    assert.deepEqual(a.attributes.position.array, b.attributes.position.array);
    for (const name of Object.keys(a.attributes)) assert.ok(a.attributes[name].array.every(Number.isFinite), name);
  }
});

test('a record decoded afresh, as when its tile is loaded again, gets the kept geometry', () => {
  const decode = json => decodeBuildings({ ...JSON.parse(read('t/1_-1.json')), ...json }, 1, -1, heightAt)[0];
  const of = r => squires.build({ THREE, records: [r], heightAt, palette: classic.palette, material: new THREE.MeshBasicMaterial(), dress: null }).geometry;
  const a = decode({ b: fixture.b }), b = decode({ b: fixture.b });
  assert.notEqual(a.roof, b.roof);
  assert.equal(of(a), of(b));
  b.roof.faces[0].y[0] += 1;
  assert.notEqual(of(b), of(a), 'another roof is built afresh');
});

test('tops follow the record\'s roof', () => {
  const cast = rayTree(plain);
  let seen = 0, over = 0;
  for (const face of rec.roof.faces) {
    const n = face.y.length;
    for (let i = 1; i + 1 < n; i++) {
      // a point inside the triangle (0, i, i+1) when it lies in the face
      const x = (face.xz[0] + face.xz[2 * i] + face.xz[2 * i + 2]) / 3, z = (face.xz[1] + face.xz[2 * i + 1] + face.xz[2 * i + 3]) / 3;
      if (!pointInRings([face.xz], x, z) || face.y.some(y => Math.abs(y - face.y[0]) > 0.01)) continue;
      const y = 60 - cast([x, 60, z], [0, -1, 0]).front;
      assert.ok(y >= face.y[0] - 0.05, `${x.toFixed(0)},${z.toFixed(0)}: ${y.toFixed(2)} under the roof at ${face.y[0]}`);
      seen++;
      if (y > face.y[0] + 0.5) over++; // the atrium's glass and the gable
    }
  }
  assert.ok(seen > 100 && over < seen * 0.2, `${over} of ${seen} above`);
  assert.ok(Math.max(...vertices(plain).map(v => v.y)) <= rec.top + 0.6);
});

test('no window strip below the ground beside it', () => {
  const g = build(dress(1)), mat = g.attributes.aMat.array, door = entrance(rec.rings);
  let n = 0;
  for (const v of vertices(g)) {
    if (mat[3 * v.i + 1] !== FINISH.glazing || Math.abs(v.ny) > 0.1) continue;
    if (Math.hypot(v.x - door.middle[0], v.z - door.middle[1]) < 20) continue; // the doors go down to the terrace
    if (Math.hypot(v.x - 323.7, v.z + 176.7) < 10 || [[331, -231.2], [447.5, -231]].some(([x, z]) => Math.hypot(v.x - x, v.z - z) < 5)) continue; // and the canopy and the other doors
    const ground = heightAt(v.x + 0.4 * v.nx, v.z + 0.4 * v.nz);
    assert.ok(v.y >= ground + 0.2, `glass at ${v.x.toFixed(1)} ${v.y.toFixed(2)} ${v.z.toFixed(1)}, ground ${ground.toFixed(2)}`);
    n++;
  }
  assert.ok(n > 100, `${n} points of glass`);
});

// Points all over a tread, corners and inside, on the two triangles it is drawn as.
const inside = ([a, b, c, d]) => [[a, b, c], [a, c, d]].flatMap(([p, q, r]) => {
  const out = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; i + j <= 10; j++) out.push(p.map((v, k) => v + ((q[k] - v) * i) / 10 + ((r[k] - v) * j) / 10));
  return out;
});

test('no ground or path shows through a tread, and each is within 0.2 m of it', () => {
  const treads = flight(rec.rings, heightAt);
  assert.ok(treads.length > 40, `${treads.length}`);
  for (const t of treads) {
    for (const [x, y, z] of inside(t)) {
      const ground = Math.max(heightAt(x, z), tile.roadSurface?.at(x, z)?.h ?? -Infinity);
      assert.ok(y - ground >= 0.004 && y - heightAt(x, z) <= 0.2, `${x.toFixed(1)},${z.toFixed(1)}: ${(y - ground).toFixed(3)}`);
    }
  }
});

test('the steps\' edges, the foot of the flight and its two ends are each one straight line', () => {
  const treads = flight(rec.rings, heightAt), parts = 10;
  const bent = line => {
    const [ax, az] = line[0], [bx, bz] = line.at(-1), L = Math.hypot(bx - ax, bz - az);
    return Math.max(...line.map(([x, z]) => Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / L));
  };
  const xz = ([x, , z]) => [x, z];
  const rows = Array.from({ length: treads.length / parts }, (_, k) => treads.slice(k * parts, (k + 1) * parts));
  for (const [k, row] of rows.entries()) assert.ok(bent([...row.map(t => xz(t[3])), xz(row.at(-1)[2])]) < 0.01, `step ${k}`);
  assert.ok(bent([...rows.map(r => xz(r[0][0])), xz(rows.at(-1)[0][3])]) < 0.01, 'one end');
  assert.ok(bent([...rows.map(r => xz(r.at(-1)[1])), xz(rows.at(-1).at(-1)[2])]) < 0.01, 'the other end');
});

test('the steps\' uprights and nosings are darker than their treads, in both looks', () => {
  const treads = flight(rec.rings, heightAt), flat = treads.flat();
  const xs = flat.map(p => p[0]), zs = flat.map(p => p[2]);
  for (const d of [null, dress(1)]) {
    const g = build(d), col = g.attributes.color.array, light = v => col[3 * v.i] * 0.21 + col[3 * v.i + 1] * 0.72 + col[3 * v.i + 2] * 0.07;
    const here = vertices(g).filter(v => v.x >= Math.min(...xs) - 0.1 && v.x <= Math.max(...xs) + 0.1 && v.z >= Math.min(...zs) - 0.1
      && v.z <= Math.max(...zs) + 0.1 && flat.some(p => Math.hypot(p[0] - v.x, p[2] - v.z) < 0.2 && Math.abs(p[1] - v.y) < 0.3));
    const treadLight = Math.max(...here.filter(v => v.ny > 0.9).map(light));
    const uprights = here.filter(v => Math.abs(v.ny) < 0.1), lines = here.filter(v => v.ny > 0.9 && light(v) < 0.8 * treadLight);
    assert.ok(uprights.length > 200 && lines.length > 200, `${uprights.length} ${lines.length}`);
    for (const v of uprights) assert.ok(light(v) < 0.85 * treadLight, `${light(v)} beside ${treadLight}`);
  }
});

test('the glass between the wings runs unbroken from the doors to the gable\'s peak', () => {
  const door = entrance(rec.rings), [ox, oz] = door.out, cast = rayTree(plain);
  const floor = heightAt(...door.middle);
  // 0.4 m beside the middle mullion, looking level at the face
  const x = door.middle[0] - 0.4 * oz, z = door.middle[1] + 0.4 * ox;
  for (let y = floor + 0.2; y < 21.9; y += 0.1) {
    const hit = 8 - cast([x + 8 * ox, y, z + 8 * oz], [-ox, 0, -oz]).front;
    assert.ok(hit > -0.01 && hit < 0.12, `at height ${y.toFixed(1)} the face is ${hit.toFixed(2)} m out`);
  }
});

// Where the camera is for a player at (x, z) looking `yaw` degrees, level.
function eye(x, z, yaw) {
  const state = { x, y: heightAt(x, z), z };
  return cameraPose({}, state, { yaw: (yaw * Math.PI) / 180, pitch: 0 }, cameraDeps(store, { state }));
}

test('the canopy is a wall to the camera, the thin porch columns are not', () => {
  const door = entrance(rec.rings);
  for (const [x, z] of [[320.4, -173.9], [319.6, -173.3]]) {
    const c = eye(x, z, -129);
    assert.ok(!pointInRings([door.canopy], c.x, c.z) && Math.hypot(c.x - x, c.z - z) < 4, `the camera at ${c.x.toFixed(1)},${c.z.toFixed(1)}`);
  }
});

test('the camera never looks at the player through the brick over the porches', () => {
  const door = entrance(rec.rings), [ox, oz] = door.out, cast = rayTree(plain);
  // the first drawn thing between the pivot and the camera that is not one of the thin columns
  const blocked = (from, to) => {
    const d = to.map((v, i) => v - from[i]), L = Math.hypot(...d), u = d.map(v => v / L);
    for (let gone = 0; gone < L;) {
      const o = from.map((v, i) => v + u[i] * gone), hit = cast(o, u, L - gone), t = Math.min(hit.front, hit.back);
      if (t >= L - gone) return false;
      const x = o[0] + u[0] * t, z = o[2] + u[2] * t;
      if (!door.columns.some(c => Math.hypot(x - c.at[0], z - c.at[1]) < 0.45)) return true;
      gone += t + 0.02;
    }
    return false;
  };
  let poses = 0;
  const through = [];
  for (let side = -14; side <= 14; side += 0.4) {
    for (let p = -1.2; p <= 4.5; p += 0.3) {
      const x = door.middle[0] - side * oz + ox * p, z = door.middle[1] + side * ox + oz * p, y = heightAt(x, z);
      const [rx, rz] = env.resolve(x, z, 0.35);
      if (Math.hypot(rx - x, rz - z) > 1e-6 || store.inside(x, z, y)) continue;
      for (let a = 0; a < 24; a++) {
        for (const pitch of [-1, -0.6, -0.3, 0]) {
          const state = { x, y, z }, c = cameraPose({}, state, { yaw: (a * Math.PI) / 12, pitch }, cameraDeps(store, { state }));
          poses++;
          if (blocked([c.px, c.py, c.pz], [c.x, c.y, c.z])) through.push(`${x.toFixed(2)},${z.toFixed(2)} yaw ${a * 15} pitch ${pitch}`);
        }
      }
    }
  }
  assert.ok(poses > 20000, `${poses} poses`);
  assert.equal(through.length, 0, `${through.length} of ${poses}, e.g. ${through.slice(0, 5).join('; ')}`);
});

test('in and before the porches the camera never goes through a wall, and the columns still stop the walker', () => {
  const door = entrance(rec.rings), [ox, oz] = door.out, deps = state => cameraDeps(store, { state });
  // the building without its columns
  const own = buildTileWalls([{ rings: rings.filter(r => !door.columns.some(c => Math.hypot(r[0] - c.at[0], r[1] - c.at[1]) < 0.5)), gaps: [] }], null, 1, -1);
  let poses = 0;
  const through = [];
  for (let side = -14; side <= 14; side += 0.4) {
    for (let p = -3; p <= 4.5; p += 0.3) {
      const x = door.middle[0] - side * oz + ox * p, z = door.middle[1] + side * ox + oz * p, y = heightAt(x, z);
      const [rx, rz] = env.resolve(x, z, 0.35);
      if (Math.hypot(rx - x, rz - z) > 1e-6 || store.inside(x, z, y)) continue;
      for (let a = 0; a < 24; a++) {
        for (const pitch of [-0.3, 0]) {
          const state = { x, y, z }, c = cameraPose({}, state, { yaw: (a * Math.PI) / 12, pitch }, deps(state));
          poses++;
          if (segmentHit(c.px, c.pz, c.x, c.z, [own]) !== null) through.push(`${x.toFixed(2)},${z.toFixed(2)} yaw ${a * 15} pitch ${pitch}`);
        }
      }
    }
  }
  // three places where it used to, seen from in front of the porches
  for (const [x, z, yaw, pitch] of [[393.03, -194.96, 60, 0], [387.02, -188.98, 180, -17], [393.03, -190.47, 120, 0]]) {
    const state = { x, z, y: heightAt(x, z) }, c = cameraPose({}, state, { yaw: (yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180 }, deps(state));
    if (segmentHit(c.px, c.pz, c.x, c.z, [own]) !== null) through.push(`${x},${z} yaw ${yaw} pitch ${pitch}`);
  }
  assert.ok(poses > 2000, `${poses} poses`);
  assert.deepEqual(through, []);
  for (const { at: [cx, cz] } of door.columns) {
    // walking straight at it from the front, the walker stops a radius short
    const { s } = walk([[cx + 3 * ox, cz + 3 * oz], [cx, cz]], 3), d = Math.hypot(s.x - cx, s.z - cz);
    assert.ok(d > 0.6 && d < 0.8, `stopped ${d.toFixed(2)} from the column's middle`);
  }
});

// Walks the line of points, turning to the next one when within 0.6 m of it.
function walk(line, seconds = 40) {
  let [x, z] = line[0], s = { x, y: heightAt(x, z), z, yaw: 0, vx: 0, vz: 0, phase: 0 }, next = 1;
  for (let i = 0; i < seconds * 60 && next < line.length; i++) {
    const [x1, z1] = line[next], yaw = Math.atan2(x1 - s.x, -(z1 - s.z));
    s = stepPlayer(s, { moveX: 0, moveZ: 1 }, yaw, 1 / 60, env);
    if (Math.hypot(s.x - x1, s.z - z1) < 0.6) next++;
  }
  return { reached: next === line.length, s };
}

test('the mapped walk along the south-east face is walked from end to end', () => {
  const along = [[414.3, -203], [413.2, -203.4], [406.1, -204], [380.5, -183.7], [381, -177.9], [377.9, -175.3], [377.1, -172.2], [344.2, -146.6]];
  assert.ok(walk(along, 60).reached);
  assert.ok(walk([...along].reverse(), 60).reached);
});

test('a walker goes in under the brick wings, and up to the doors', () => {
  const door = entrance(rec.rings), [ox, oz] = door.out;
  // `side` m along the face from the middle, `p` out from it
  const at = (side, p) => [door.middle[0] - side * oz + ox * p, door.middle[1] + side * ox + oz * p];
  const depth = (s) => (s.x - door.middle[0]) * ox + (s.z - door.middle[1]) * oz;
  const doors = depth(walk([at(0, 6), at(0, -6)], 6).s);
  assert.ok(doors > 0.2 && doors < 0.55, `stopped ${doors.toFixed(2)} from the doors`);
  for (const side of [-7.5, 7.5]) {
    const { s } = walk([at(side, 6), at(side, -6)], 6), d = depth(s);
    assert.ok(d < -0.8 && d > -1.3, `stopped ${d.toFixed(2)} from the face`);
    assert.ok(store.ceilingAt(...at(side, -0.7), s.y) > s.y + 2.2, 'and the camera is held under the brick');
    assert.equal(store.ceilingAt(...at(side, 3), s.y), null);
  }
});

test('what stops the walker is drawn', () => {
  const cast = rayTree(plain);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1], L = Math.hypot(dx, dz);
      if (L < 0.3) continue;
      for (let s = 0.15; s < L; s += 0.7) {
        const x = ring[i] + (dx * s) / L, z = ring[i + 1] + (dz * s) / L, nx = dz / L, nz = -dx / L;
        const out = pointInRings([ring], x + nx * 0.1, z + nz * 0.1) ? -1 : 1;
        const y = heightAt(x + out * nx * 0.3, z + out * nz * 0.3) + (ring.low ? 0.25 : 1.5);
        if (ring !== rings[0] && pointInRings([rings[0]], x + out * nx * 0.6, z + out * nz * 0.6)) continue; // against the building
        const hit = cast([x + out * nx * 0.6, y, z + out * nz * 0.6], [-out * nx, 0, -out * nz]);
        assert.ok(hit.front <= 0.95, `${x.toFixed(1)},${z.toFixed(1)}: nothing for ${hit.front.toFixed(2)} m`);
      }
    }
  }
});

test('nothing new reaches a road, and no ring holds a tree', () => {
  const road = tile.roadSurface;
  for (const v of vertices(plain)) assert.notEqual(road?.at(v.x, v.z)?.kind, 'road', `${v.x.toFixed(1)},${v.z.toFixed(1)}`);
  const t = tile.json.t;
  for (let i = 0; i < t.length; i += 4) {
    const x = 256 + t[i] / 10, z = -256 + t[i + 1] / 10;
    for (const ring of rings) assert.ok(!pointInRings([ring], x, z), `a tree at ${x},${z}`);
  }
});

test('watertight', () => {
  const { rays, leaks } = watertight(plain, { heightAt });
  assert.ok(rays > 20000);
  assert.deepEqual(leaks.slice(0, 8), [], `${leaks.length} leaks`);
});

test('the arrival is clear and faces the entrance', () => {
  const spot = layer.spawn('squires'), door = entrance(rec.rings);
  assert.equal(store.inside(spot.x, spot.z), false);
  const d = Math.hypot(door.middle[0] - spot.x, door.middle[1] - spot.z);
  assert.ok(d > 30 && d < 60, `${d}`);
  assert.ok(Math.sin(spot.yaw) * (door.middle[0] - spot.x) - Math.cos(spot.yaw) * (door.middle[1] - spot.z) > 0.97 * d);
});
