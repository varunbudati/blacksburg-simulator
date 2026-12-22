import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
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
    for (let d = -20.7; d < -0.8; d += 0.21) {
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

test('the walls hold: the wings, the tower, the low walls in front and the bastion', () => {
  const stops = (from, to, axis, value) => {
    const end = local(walk(from, to, 8).at(-1));
    assert.ok(Math.abs(end[axis] - value) < 0.1, `from ${from}: stopped at ${end}, not ${value}`);
  };
  stops([-20, 3], [-20, 20], 1, 8.7 - MOVE.RADIUS);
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
