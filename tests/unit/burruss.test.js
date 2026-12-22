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

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

let store, layer, mesh, env;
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
  const group = layer.build(tiles.find(t => t.records.some(r => r.id === 'r1074686')));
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

test('the steps meet the ground all round: no edge of a ramp stands higher than a step', () => {
  for (const deck of store.surfacesNear(...toWorld(0, -5))) {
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
  for (const deck of store.surfacesNear(...toWorld(0, -10))) assert.ok(Math.hypot(deck.plane[0], deck.plane[1]) <= 0.3, `slope ${Math.hypot(deck.plane[0], deck.plane[1])}`);
});

test('the walls hold: the wings, the tower, the low walls in front and the bastion', () => {
  const stops = (from, to, axis, value) => {
    const end = local(walk(from, to, 8).at(-1));
    assert.ok(Math.abs(end[axis] - value) < 0.1, `from ${from}: stopped at ${end}, not ${value}`);
  };
  stops([-17.8, 3], [-17.8, 20], 1, 8.7 - MOVE.RADIUS);
  stops([9, 3], [9, 20], 1, 7.7 - MOVE.RADIUS);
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
