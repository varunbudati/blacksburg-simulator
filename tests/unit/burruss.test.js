import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { stepPlayer, groundAt, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { toWorld, toLocal, SILL } from '../../src/landmarks/burruss-hall.js';
import { rayTree, rimEdges, seeded } from './rays.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import style from '../../src/styles/realistic.js';
import { cameraPose } from '../../src/player/camera.js';
import { pointInRing } from '../../src/shared/poly.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

let store, layer, mesh, env, home;
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  layer = landmarksLayer({ heightAt: store.heightAt, onError: (m, e) => { throw e; } });
  const tiles = [];
  for (const f of readdirSync(`${data}t/`).filter(n => n.endsWith('.json'))) {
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
  home = tiles.find(t => t.records.some(r => r.id === 'r1074686'));
  const group = layer.build(home);
  group.updateMatrixWorld(true);
  group.traverse(o => { if (o.isMesh) mesh = o; });
  env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    surfaces: store.surfacesNear,
    worldBounds: store.worldBounds,
  };
});

// Walk from (u, d) toward (u1, d1) for `seconds`; returns every state on the way.
function walk([u, d], [u1, d1], seconds, run = false) {
  const [x, z] = toWorld(u, d), [x1, z1] = toWorld(u1, d1);
  const yaw = Math.atan2(x1 - x, -(z1 - z));
  let s = { x, y: env.heightAt(x, z), z, yaw, vx: 0, vz: 0, phase: 0 };
  const out = [s];
  for (let i = 0; i < seconds * 60; i++) {
    s = stepPlayer(s, { moveX: 0, moveZ: 1, run }, yaw, 1 / 60, env);
    out.push(s);
  }
  return out;
}
const local = s => toLocal(s.x, s.z);

test('one mesh, within the landmark budget, with sound numbers', () => {
  const [info] = layer.list();
  assert.deepEqual([info.id, info.present, info.drawCalls], ['burruss-hall', true, 1]);
  assert.ok(info.triangles > 8000 && info.triangles <= 20_000, `${info.triangles} triangles`);
  for (const name of ['position', 'normal', 'color']) {
    assert.ok(mesh.geometry.attributes[name].array.every(Number.isFinite), name);
  }
});

test('it stands on its footprint, the tower in the middle of the front and the right way round', () => {
  const p = mesh.geometry.attributes.position;
  let top = -Infinity, tallMinU = Infinity, tallMaxU = -Infinity, tallMaxD = -Infinity;
  for (let i = 0; i < p.count; i++) {
    const [u, d] = toLocal(p.getX(i), p.getZ(i)), h = p.getY(i) - SILL;
    assert.ok(Math.abs(u) < 36.5 && d > -41 && d < 103, `a vertex at u ${u}, d ${d}`);
    top = Math.max(top, h);
    if (h > 20) { tallMinU = Math.min(tallMinU, u); tallMaxU = Math.max(tallMaxU, u); tallMaxD = Math.max(tallMaxD, d); }
  }
  assert.ok(Math.abs(top - 29.5) < 0.1, `tower top ${top}`);
  assert.ok(Math.abs(tallMinU + tallMaxU) < 0.2 && tallMaxU < 6.6 && tallMaxD < 13, `tower ${tallMinU}..${tallMaxU}, back ${tallMaxD}`);
  // u runs north-east, to the right of someone looking at the front
  assert.ok(toWorld(10, 0)[0] > toWorld(-10, 0)[0] && toWorld(10, 0)[1] < toWorld(-10, 0)[1]);
});

test('the tunnel is open from end to end, both ways, and nothing hangs at head height in it', () => {
  for (const [from, to] of [[[-42, 24.6], [42, 24.15]], [[41, 24.15], [-42, 24.6]]]) {
    const states = walk(from, to, 25);
    const reached = states.some(s => (local(s)[0] - to[0]) * Math.sign(from[0] - to[0]) < 2);
    assert.ok(reached, `from ${from}: got to ${local(states.at(-1))}`);
    for (const s of states) assert.ok(Math.abs(local(s)[1] - 24.4) < 1.6, `left the tunnel at ${local(s)}`);
  }
  for (const d of [23.2, 24.4, 25.6]) {
    for (const h of [0.4, 1.8, 2.4]) {
      const [ax, az] = toWorld(-42, d), [bx, bz] = toWorld(42, d - 0.45);
      const from = new THREE.Vector3(ax, SILL + h - 0.3, az), dir = new THREE.Vector3(bx - ax, 0, bz - az);
      const length = dir.length();
      mesh.material.side = THREE.DoubleSide;
      const hits = new THREE.Raycaster(from, dir.normalize(), 0, length).intersectObject(mesh);
      assert.equal(hits.length, 0, `something across the tunnel at d ${d}, h ${h}: ${JSON.stringify(hits[0] && toLocal(hits[0].point.x, hits[0].point.z))}`);
    }
  }
});

test('a passage wall holds inside the tunnel', () => {
  const states = walk([0, 24.4], [0, 40], 3);
  assert.ok(local(states.at(-1))[1] < 24.4 + 1.9 - MOVE.RADIUS + 0.01, `${local(states.at(-1))}`);
});

test('the front steps lift the player to the sill and stop at the door', () => {
  const states = walk([0, -29], [0, 0], 12);
  const start = states[0], end = states.at(-1);
  assert.ok(start.y < SILL - 2, `starts below, at ${start.y}`);
  assert.ok(Math.abs(end.y - SILL) < 0.01, `ends at ${end.y}`);
  const [u, d] = local(end);
  assert.ok(Math.abs(u) < 0.1 && d > -0.8 && d < -0.5, `stopped at ${u}, ${d}`);
  assert.equal(store.inside(end.x, end.z), false);
  for (let i = 1; i < states.length; i++) {
    const rise = Math.abs(states[i].y - states[i - 1].y), run = Math.hypot(states[i].x - states[i - 1].x, states[i].z - states[i - 1].z);
    assert.ok(rise <= MOVE.STEP_UP && rise <= 0.3 * run + 0.02, `a jump of ${rise} over ${run} at ${local(states[i])}`);
  }
});

// Every ramp of Burruss Hall's tile: surfacesNear gives only those over one point.
const ownDecks = () => store.tile('-1_-1').surfaces;

test('the steps meet the ground all round: no edge of a ramp stands higher than a step', () => {
  for (const deck of ownDecks()) {
    for (let i = 0; i < deck.ring.length; i += 2) {
      const [x, z] = [deck.ring[i], deck.ring[i + 1]];
      const lift = deck.plane[0] * x + deck.plane[1] * z + deck.plane[2] - store.heightAt(x, z);
      assert.ok(lift < MOVE.STEP_UP && lift > -0.3, `corner ${toLocal(x, z)} stands ${lift} m up`);
    }
  }
});

test('on the steps the feet are close to the tread drawn under them, and no lawn shows through', () => {
  mesh.material.side = THREE.DoubleSide;
  const down = new THREE.Vector3(0, -1, 0);
  for (let u = -4.4; u <= 4.4; u += 0.4) {
    for (let d = -22.9; d < -0.8; d += 0.21) {
      const [x, z] = toWorld(u, d);
      const hit = new THREE.Raycaster(new THREE.Vector3(x, SILL + 1.5, z), down, 0, 8).intersectObject(mesh)[0];
      assert.ok(hit, `no tread at ${u}, ${d}`);
      const ground = store.heightAt(x, z);
      const feet = groundAt(x, z, Infinity, store.heightAt, store.surfacesNear(x, z));
      assert.ok(hit.point.y > ground, `lawn above the tread at ${u}, ${d}`);
      // flat treads over a slope: within one riser of the ramp walked on
      assert.ok(Math.abs(hit.point.y - feet) < 0.25, `feet ${feet - hit.point.y} m off the tread at ${u}, ${d}`);
    }
  }
});

test('no part of the steps is steep: every ramp falls at most 0.3 m in a metre', () => {
  for (const deck of ownDecks()) assert.ok(Math.hypot(deck.plane[0], deck.plane[1]) <= 0.3, `slope ${Math.hypot(deck.plane[0], deck.plane[1])}`);
});

test('the walls hold: the wings, the tower, the low walls in front and the bastion', () => {
  const stops = (from, to, axis, value) => {
    const end = local(walk(from, to, 8).at(-1));
    assert.ok(Math.abs(end[axis] - value) < 0.1, `from ${from}: stopped at ${end}, not ${value}`);
  };
  stops([-17.8, 3], [-17.8, 20], 1, 8.4 - MOVE.RADIUS);  // the wings are solid along their buttress faces
  stops([9, 3], [9, 20], 1, 7.44 - MOVE.RADIUS);
  stops([-9, -6], [-9, 8], 1, -2.7 - MOVE.RADIUS);   // the terrace wall
  stops([0, -40], [0, -10], 1, -31.6 - MOVE.RADIUS); // the bastion
  stops([9, -12], [0, -12], 0, 5.1 + MOVE.RADIUS);   // the wall beside the steps
  stops([0, 120], [0, 90], 1, 101.7 + MOVE.RADIUS);  // the back
});

test('the spawn is on the front axis with the whole tower in view', () => {
  const spot = layer.spawn('burruss-hall');
  const [u, d] = toLocal(spot.x, spot.z);
  assert.ok(Math.abs(u) < 0.01 && d < -55 && d > -65, `${u}, ${d}`);
  const facing = toLocal(spot.x + Math.sin(spot.yaw), spot.z - Math.cos(spot.yaw));
  assert.ok(Math.abs(facing[0] - u) < 0.01 && facing[1] > d, 'faces the building');
  // the camera stands 4.5 m behind, at eye height; the view is 55 degrees tall, so 27.5 above level
  const up = Math.atan2(SILL + 29.5 - (store.heightAt(spot.x, spot.z) + MOVE.EYE), -d + 4.5);
  assert.ok(up < 27.5 * Math.PI / 180, `the top is ${(up * 180) / Math.PI} degrees up`);
});

const caster = (from, dir, far) => new THREE.Raycaster(from, dir, 0, far);
const point = (u, d, h) => { const [x, z] = toWorld(u, d); return new THREE.Vector3(x, SILL + h, z); };

// Is something drawn between the eye and a point inside the building?
function seesInto(eye, target) {
  const dir = target.clone().sub(eye), far = dir.length();
  return caster(eye, dir.normalize(), far).intersectObject(mesh).length === 0;
}

test('the building is closed: from the ground all round, nothing inside it can be seen', () => {
  mesh.material.side = THREE.FrontSide;
  const eyes = [];
  for (const [u, d] of [[55, 30], [55, 40], [65, 45], [45, 60], [80, 50], [-55, 40], [-80, 50], [-45, 60], [60, 5], [-60, 5],
    [50, 90], [-50, 90], [20, 140], [-20, 140], [30, -40], [-30, -40], [0, -60]]) {
    const [x, z] = toWorld(u, d);
    eyes.push(new THREE.Vector3(x, store.heightAt(x, z) + MOVE.EYE, z));
  }
  const inner = [];
  for (const s of [-1, 1]) for (let u = 28; u <= 34; u += 1) for (let d = 14; d <= 20.8; d += 1.7) for (const h of [12.6, 13.1, 13.6]) inner.push([s * u, d, h]);
  for (let u = -10; u <= 10; u += 4) for (let d = 13; d <= 20; d += 3) inner.push([u, d, 13]);
  for (let u = -28; u <= 28; u += 7) for (const d of [30, 45, 60, 75, 90]) inner.push([u, d, 11.5]);
  const holes = [];
  for (const eye of eyes) for (const t of inner) if (seesInto(eye, point(...t))) holes.push(`${t} from ${toLocal(eye.x, eye.z).map(Math.round)}`);
  assert.deepEqual(holes.slice(0, 5), [], `${holes.length} sight lines go through`);
});

test('what stops the player at walking height is what is drawn there, all round', () => {
  mesh.material.side = THREE.DoubleSide;
  const rec = store.record('r1074686');
  const rings = rec.solid.rings, off = [];
  const insideAny = (x, z) => store.inside(x, z);
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = ring[j], az = ring[j + 1], dx = ring[i] - ax, dz = ring[i + 1] - az, L = Math.hypot(dx, dz);
      if (L < 1) continue;
      let nx = dz / L, nz = -dx / L;
      if (insideAny(ax + dx / 2 + nx * 0.05, az + dz / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
      for (let t = 0.5; t <= L - 0.5; t += 0.4) {
        const x = ax + (dx / L) * t, z = az + (dz / L) * t;
        const fx = x + nx * 0.6, fz = z + nz * 0.6;
        if (insideAny(fx, fz)) continue; // another wall stands there
        const from = new THREE.Vector3(fx, store.heightAt(fx, fz) + (ring.low ? 0.45 : 1), fz);
        const hit = caster(from, new THREE.Vector3(-nx, 0, -nz), 3).intersectObject(mesh)[0];
        const gap = hit ? hit.distance - 0.6 : Infinity;
        if (!(Math.abs(gap) <= 0.4)) off.push(`${toLocal(x, z).map(v => v.toFixed(1))}: ${gap.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(off.slice(0, 8), [], `${off.length} places`);
});

test('the figure does not sink into the buttresses, the entrance shafts or the tunnel arches', () => {
  const end = (from, to) => local(walk(from, to, 8).at(-1));
  assert.ok(end([19.65, 3], [19.65, 20])[1] < 8.4 - MOVE.RADIUS + 0.05, `buttress: ${end([19.65, 3], [19.65, 20])}`);
  assert.ok(end([11, 3], [11, 20])[1] < 7.44 - MOVE.RADIUS + 0.05, `link buttress: ${end([11, 3], [11, 20])}`);
  assert.ok(end([5.25, -5], [5.25, 5])[1] < -0.56 - MOVE.RADIUS + 0.05, `shaft: ${end([5.25, -5], [5.25, 5])}`);
  mesh.material.side = THREE.DoubleSide;
  // the player's centre gets to 1.9 - RADIUS from the middle of the tunnel: nothing stands further in than 1.85
  for (let u = -34; u <= 33; u += 0.1) {
    const d = 24.4;
    for (const side of [-1, 1]) {
      const [ax, az] = toWorld(u, d), [bx, bz] = toWorld(u, d + side);
      const hit = caster(new THREE.Vector3(ax, store.heightAt(ax, az) + 1, az), new THREE.Vector3(bx - ax, 0, bz - az).normalize(), 3).intersectObject(mesh)[0];
      assert.ok(hit && hit.distance > 1.6, `at u ${u.toFixed(1)} something stands ${hit?.distance} m from the middle`);
    }
  }
});

test('the tunnel arches stand about 4.5 m high, and the ceiling the camera keeps under is raised with them', () => {
  mesh.material.side = THREE.DoubleSide;
  for (const u of [-34, -25, 0, 20, 33]) {
    const [x, z] = toWorld(u, 24.4), ground = store.heightAt(x, z);
    const ceil = store.ceilingAt(x, z);
    assert.ok(ceil - ground > 4.4 && ceil - ground < 4.85, `ceiling ${ceil - ground} m up at u ${u}`);
    const hit = caster(new THREE.Vector3(x, ground + 1, z), new THREE.Vector3(0, 1, 0), 10).intersectObject(mesh)[0];
    assert.ok(hit.point.y - ground > 4.2 && hit.point.y <= ceil + 0.01, `drawn ${hit.point.y - ground} m up at u ${u}`);
  }
});

test('out on the lawn in front nothing is drawn but the one bastion', () => {
  const p = mesh.geometry.attributes.position, others = [];
  for (let i = 0; i < p.count; i++) {
    const [u, d] = toLocal(p.getX(i), p.getZ(i));
    if (d < -23.05 && !(Math.abs(u) <= 4.55 && d >= -31.75 && d <= -30.65)) others.push(`${u.toFixed(1)}, ${d.toFixed(1)}`);
  }
  assert.deepEqual(others.slice(0, 5), [], `${others.length} vertices`);
});

test('each tread of the front steps is one height from side to side', () => {
  mesh.material.side = THREE.DoubleSide;
  const down = new THREE.Vector3(0, -1, 0);
  for (let d = -22.9; d < -0.8; d += 0.33) {
    const heights = [];
    for (let u = -4.4; u <= 4.4; u += 0.55) heights.push(caster(point(u, d, 1.5), down, 8).intersectObject(mesh)[0].point.y);
    assert.ok(Math.max(...heights) - Math.min(...heights) < 0.002, `at d ${d.toFixed(2)}: ${Math.min(...heights)} to ${Math.max(...heights)}`);
  }
});

test('the low walls in front stop the player but do not pull the camera in', () => {
  // across each terrace wall, the bastion, and a wall beside the steps
  for (const [from, to] of [[[9, -5], [9, 0]], [[-9, -5], [-9, 0]], [[0, -34], [0, -28]], [[2, -15], [7, -15]]]) {
    const [ax, az] = toWorld(...from), [bx, bz] = toWorld(...to);
    assert.notEqual(segmentHit(ax, az, bx, bz, store.wallsNear(ax, az)), null, `a wall from ${from}`);
    assert.equal(segmentHit(ax, az, bx, bz, store.boomWallsNear(ax, az)), null, `the camera sees over it from ${from}`);
  }
});

// Outside places to look from: at eye height off every side of the outline, 5 to 120 m away, and from a ring 40 m up.
function viewpoints() {
  const eyes = [], ring = store.record('r1074686').rings[0];
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], length = Math.hypot(dx, dz);
    let nx = dz / length, nz = -dx / length;
    if (store.inOutline(ring[j] + dx / 2 + nx * 0.5, ring[j + 1] + dz / 2 + nz * 0.5)) { nx = -nx; nz = -nz; }
    for (let t = 2; t < length; t += 7) {
      for (const far of [5, 12, 25, 50, 120]) {
        const x = ring[j] + (dx * t) / length + nx * far, z = ring[j + 1] + (dz * t) / length + nz * far;
        if (!store.inside(x, z)) eyes.push([x, store.heightAt(x, z) + MOVE.EYE, z]);
      }
    }
  }
  for (let a = 0; a < 48; a++) {
    for (const [ru, rd] of [[50, 66], [80, 100]]) {
      const [x, z] = toWorld(ru * Math.cos((a * Math.PI) / 24), 50 + rd * Math.sin((a * Math.PI) / 24));
      eyes.push([x, SILL + 40, z]);
    }
  }
  return eyes;
}

// What may be met from behind, each with the reason.
const OPEN = [
  {
    // Window frames, glass and mullions, the lancets, slits, carved panels and frieze, the door's lights and bars, the
    // lamps' glass: flat pieces a few centimetres proud of a wall, with no sides. Seen edge-on from beyond the wall's
    // corner they are simply not there. Recognised by the wall right behind, facing the same way.
    name: 'flat dressings on a wall',
    holds: (cast, point, normal) => cast(point.map((v, k) => v - normal[k] * 1e-4), normal.map(v => -v), 0.2).front < 0.2,
  },
];

// The ground is met before the model when the ray dips under it on the way.
const underground = (eye, d, far) => {
  for (let t = 0.5; t < far + 0.5; t += 0.5) {
    const s = Math.min(t, far);
    if (eye[1] + d[1] * s < store.heightAt(eye[0] + d[0] * s, eye[2] + d[2] * s) - 0.02) return true;
  }
  return false;
};


// The same from outside for what the Realistic look draws, at both of its levels.
function dressedGeometry(detail) {
  const dress = landmarkDress(style, detail, new THREE.MeshBasicMaterial());
  const dressed = landmarksLayer({ heightAt: store.heightAt, dress, onError: (m, e) => { throw e; } });
  let geometry = null;
  dressed.build(home).traverse(o => { if (o.isMesh && o.name === 'landmark:burruss-hall') geometry = o.geometry; });
  return geometry;
}

function watertight(geometry) {
  const cast = rayTree(geometry), eyes = viewpoints(), random = seeded(1074686);
  const bad = [];
  let rays = 0;
  const look = (eye, at) => {
    const d = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], far = Math.hypot(...d);
    for (let k = 0; k < 3; k++) d[k] /= far;
    const hit = cast(eye, d);
    rays++;
    if (!(hit.back < hit.front - 0.002)) return;
    const far2 = hit.back, tri = hit.backTri;
    if (underground(eye, d, far2)) return;
    const point = eye.map((v, k) => v + d[k] * far2);
    const ix = geometry.index.array, pos = geometry.attributes.position.array;
    // the way the triangle faces, from its corners (the normals stored for light can differ)
    const [a, b, c] = [0, 1, 2].map(v => [0, 1, 2].map(k => pos[3 * ix[3 * tri + v] + k]));
    const e1 = b.map((v, k) => v - a[k]), e2 = c.map((v, k) => v - a[k]);
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const size = Math.hypot(...cross), normal = cross.map(v => v / size);
    if (OPEN.some(o => o.holds(cast, point, normal))) return;
    const [u, dd] = toLocal(point[0], point[2]);
    bad.push([u, dd, point[1] - SILL, toLocal(eye[0], eye[2])]);
  };
  // beside every edge where a surface stops, closely where the roofs, gables, parapets and turrets are
  for (const [a, b] of rimEdges(geometry, cast)) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const high = Math.max(a[1], b[1]) - SILL > 10;
    for (let t = random() * (high ? 0.3 : 1.5); t < length; t += high ? 0.3 : 1.5) {
      const at = a.map((v, k) => v + ((b[k] - v) * t) / length + (random() - 0.5) * 0.05);
      for (let n = 0; n < (high ? 6 : 3); n++) look(eyes[Math.floor(random() * eyes.length)], at);
    }
  }
  // and all over
  for (let i = 0; i < 20000; i++) {
    const [x, z] = toWorld(-36 + 72 * random(), -1 + 103 * random());
    const at = [x, SILL - 1 + 32 * random() * random(), z];
    for (let n = 0; n < 4; n++) look(eyes[Math.floor(random() * eyes.length)], at);
  }
  // one line per half metre of the building where something got through
  const places = [...new Map(bad.map(([u, d, h, eye]) => [`${Math.round(u)},${Math.round(d)},${Math.round(h)}`, `u ${u.toFixed(2)} d ${d.toFixed(2)} h ${h.toFixed(2)} from ${eye.map(Math.round)}`])).values()];
  if (process.env.LEAKS) console.log(`${rays} rays, ${bad.length} leaks\n${places.join('\n')}`);
  assert.ok(rays > 100_000, `${rays} rays`);
  assert.deepEqual(places.slice(0, 6), [], `${bad.length} of ${rays} rays got through, at ${places.length} places`);
}

test('watertight: from outside, no ray gets to the back of a surface', () => watertight(mesh.geometry));
for (const [name, detail] of [['detailed', 1], ['smooth', 0]]) {
  test(`watertight in the Realistic look, ${name}`, () => watertight(dressedGeometry(detail)));
}

// The camera as main.js sets it up, for a player at (u, d) on the ground or the steps.
function cameraAt(u, d, yaw, pitch, lows = true) {
  const [x, z] = toWorld(u, d), y = groundAt(x, z, Infinity, store.heightAt, store.surfacesNear(x, z));
  return cameraPose({}, { x, y, z }, { yaw, pitch }, {
    heightAt: (cx, cz) => groundAt(cx, cz, y + MOVE.EYE, store.heightAt, store.surfacesNear(cx, cz)),
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, store.boomWallsNear(ax, az)),
    clear: (cx, cz, r) => resolveCircle(cx, cz, r, store.boomWallsNear(cx, cz)),
    ceilingAt: store.ceilingAt,
    low: lows ? store.lowNear : undefined,
  });
}
// The low walls with their tops as drawn: the highest point of the mesh over each one's footprint.
function lowWalls() {
  mesh.material.side = THREE.DoubleSide;
  return store.record('r1074686').solid.rings.filter(r => r.low).map(ring => {
    let top = -Infinity;
    const [ax, az, bx, bz, cx, cz] = ring;
    for (let i = 0.02; i < 1; i += 0.096) {
      for (let j = 0.02; j < 1; j += 0.096) {
        const x = ax + (bx - ax) * i + (cx - bx) * j, z = az + (bz - az) * i + (cz - bz) * j;
        const hit = caster(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0), 60).intersectObject(mesh)[0];
        top = Math.max(top, hit.point.y);
      }
    }
    return { ring, top };
  });
}
const free = (u, d) => {
  const [x, z] = toWorld(u, d);
  const [nx, nz] = resolveCircle(x, z, MOVE.RADIUS, store.wallsNear(x, z));
  return !store.inside(x, z) && Math.hypot(nx - x, nz - z) < 0.001;
};

test('round the steps, terrace walls and bastion the camera is never in a low wall, nor under its top behind it', () => {
  const walls = lowWalls(), bad = [];
  let poses = 0;
  const places = [[-8.95, -12.6], [6.5, 0], [9, -3.6]];
  for (let u = -14; u <= 14; u += 0.9) for (let d = -34; d <= 0.3; d += 0.9) places.push([u, d]);
  for (const [u, d] of places) {
    if (!free(u, d)) continue;
    const [x, z] = toWorld(u, d);
    for (let k = 0; k < 24; k++) {
      for (const pitch of [-0.3, 0, 0.2, 0.3, 0.6, 0.9]) {
        const c = cameraAt(u, d, (k * Math.PI) / 12, pitch);
        poses++;
        for (const { ring, top } of walls) {
          let crosses = pointInRing(ring, c.x, c.z);
          for (let i = 0, j = ring.length - 2; i < ring.length && !crosses; j = i, i += 2) {
            crosses = segmentHit(x, z, c.x, c.z, [[ring[j], ring[j + 1], ring[i], ring[i + 1]]]) !== null;
          }
          if (crosses && c.y < top - 0.001) bad.push(`player ${u.toFixed(2)}, ${d.toFixed(2)} yaw ${k * 15} pitch ${pitch}: camera ${toLocal(c.x, c.z).map(v => v.toFixed(2))} ${(top - c.y).toFixed(2)} m under a top`);
        }
      }
    }
  }
  assert.ok(poses > 50_000, `${poses} poses`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${poses} poses`);
});

test('walking past the ends of the low walls, their lift changes by little in one frame', () => {
  const most = {};
  for (const [name, speed] of [['walk', MOVE.WALK], ['run', MOVE.RUN]]) {
    let worst = 0;
    for (const [from, to] of [[[16, -4], [3, -4]], [[16, -1], [3, -1]], [[14, -6], [14, 2]], [[5.8, -23], [5.8, -6]], [[3, -24], [3, -6]],
      [[9, -30], [-9, -30]], [[9, -33], [-9, -33]], [[6, -28], [6, -36]], [[-8.95, -23], [-8.95, -6]]]) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]), steps = Math.ceil(length / (speed / 60));
      for (let k = 0; k < 16; k++) {
        for (const pitch of [0.2, 0.5, 0.9]) {
          let last = null;
          for (let i = 0; i <= steps; i++) {
            const u = from[0] + ((to[0] - from[0]) * i) / steps, d = from[1] + ((to[1] - from[1]) * i) / steps;
            const lift = cameraAt(u, d, (k * Math.PI) / 8, pitch).y - cameraAt(u, d, (k * Math.PI) / 8, pitch, false).y;
            if (last !== null && free(u, d)) worst = Math.max(worst, Math.abs(lift - last));
            last = lift;
          }
        }
      }
    }
    most[name] = worst;
  }
  if (process.env.JUMPS) console.log('largest change of the lift in one frame', most);
  // the lift is a glide, not a jump: up to about 1.1 m comes in over the last part of the way to the wall
  assert.ok(most.walk < 0.2 && most.run < 0.4, JSON.stringify(most));
});

test('walking into the wing fronts at an angle slides on past the buttresses', () => {
  for (const s of [-1, 1]) {
    for (const degrees of [8, 30, 60, 75, 80]) {
      const a = (degrees * Math.PI) / 180;
      const end = local(walk([s * 27, 8], [s * (27 - 10 * Math.cos(a)), 8 + 10 * Math.sin(a)], 24).at(-1));
      assert.ok(Math.abs(end[0]) < 16, `side ${s}, ${degrees} degrees: stopped at u ${end[0]}`);
    }
  }
});
