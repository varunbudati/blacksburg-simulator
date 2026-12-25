import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWalkers } from '../../src/walkers.js';
import { getStyle } from '../../src/styles/index.js';
import { walkJson, HAND_LINES } from './hand-walk.js';

const box = () => new THREE.BoxGeometry(0.4, 1, 0.3).translate(0, 0.5, 0);
const at = (x, z) => ({ x, y: 0, z, vx: 0, vz: 0 });

// Flat open ground, with what is asked for on it.
function fakeStore({ walls = [], trunks = [], parked = [], lines = HAND_LINES, fail = false } = {}) {
  const asked = [], sets = [Float32Array.from(walls)];
  return {
    asked,
    has: () => false, tile: () => undefined,
    heightAt: () => 0, surfacesNear: () => [], roadAt: (x, z) => (Math.abs(z) < 4 ? { h: 0, kind: 'road' } : null),
    wallsNear: () => sets,
    trunksWithin: (x, z, reach, out) => { out.push(...trunks); return out; },
    parkedWithin: (x, z, reach, out) => { out.push(...parked); return out; },
    fetchWalk: async () => { asked.push('walk'); if (fail) throw new Error('walk.graph.json: no answer'); return walkJson(lines); },
  };
}

function make(store, more = {}) {
  const scene = new THREE.Scene(), warned = [];
  const walkers = createWalkers({ store, cap: 25, near: 4, mid: 8, palette: getStyle('classic').palette, scene, shape: box, warn: (m) => warned.push(m), ...more });
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(0, 2, 8);
  camera.updateMatrixWorld();
  return { walkers, scene, camera, warned, store };
}
const run = (s, seconds, you = at(0, 12), cars = []) => { for (let i = 0; i < seconds * 60; i++) s.walkers.step(1 / 60, you, true, cars, s.camera); };

test('with people off no graph is asked for, nothing is drawn and nothing is solid', async () => {
  const store = fakeStore(), s = make(store, { on: false });
  await s.walkers.load();
  s.walkers.reset(at(0, 12), true, [], s.camera);
  run(s, 1);
  assert.deepEqual(store.asked, []);
  assert.equal(s.scene.children.length, 0);
  assert.equal(s.walkers.crowd(), null);
  assert.deepEqual(s.walkers.push(0, 6, 0.35, 0, 0, 6), [0, 6]);
  assert.deepEqual(s.walkers.info(), { on: false, count: 0, target: 0, ms: 0, list: [] });
});

test('a failed graph warns once and the game goes on without people', async () => {
  const store = fakeStore({ fail: true }), s = make(store);
  await s.walkers.load();
  await s.walkers.load();
  s.walkers.reset(at(0, 12), true, [], s.camera);
  run(s, 1);
  assert.equal(s.warned.length, 1);
  assert.deepEqual(store.asked, ['walk']);
  assert.equal(s.walkers.crowd(), null);
});

test('a reset fills the walks at once, a step moves people, and a hold hides them from the cars', async () => {
  const s = make(fakeStore());
  await s.walkers.load();
  s.walkers.reset(at(0, 12), true, [], s.camera);
  const before = s.walkers.info();
  assert.ok(before.on && before.count > 3 && before.count === before.target, `${before.count} of ${before.target}`);
  run(s, 2);
  const after = s.walkers.info();
  assert.ok(after.list.filter((p) => p.v > 0.5).length > 2, 'they walk');
  assert.ok(s.walkers.crowd());
  s.walkers.hold();
  assert.equal(s.walkers.crowd(), null);
  s.walkers.reset(at(0, 12), true, [], s.camera);
  assert.ok(s.walkers.crowd());
});

test('switched off they are gone from the picture, and come back', async () => {
  const s = make(fakeStore());
  await s.walkers.load();
  s.walkers.reset(at(0, 12), true, [], s.camera);
  await s.walkers.setOn(false);
  assert.equal(s.scene.children.length, 0);
  assert.equal(s.walkers.crowd(), null);
  await s.walkers.setOn(true);
  s.walkers.reset(at(0, 12), true, [], s.camera);
  assert.equal(s.scene.children.length, 1);
  assert.ok(s.walkers.info().count > 3);
});

test('a walker is solid to one on foot, and a wall still has the last word', async () => {
  const open = make(fakeStore());
  await open.walkers.load();
  open.walkers.reset(at(0, 12), true, [], open.camera);
  const p = open.walkers.info().list[0];
  const [x, z] = open.walkers.push(p.x + 0.1, p.z, 0.35, p.y, p.x + 1, p.z);
  assert.ok(Math.hypot(x - p.x, z - p.z) > 0.59, 'pushed clear of the walker');
  // a wall between where the step began and where the push would put it: the push is not made, and the step is left to the walls
  const walls = open.store.wallsNear();
  walls.push(Float32Array.of(p.x + 0.5, p.z - 2, p.x + 0.5, p.z + 2));
  assert.deepEqual(open.walkers.push(p.x + 0.1, p.z, 0.35, p.y, p.x + 0.45, p.z), [p.x + 0.1, p.z]);
});

// Nothing slips in between two circles at the side of a car; its very corners are rounded off.
test('trunks and parked cars reach the crowd as circles that cover the car', () => {
  const car = { x: 10, z: 20, yaw: Math.PI / 2, halfLength: 2.4, halfWidth: 0.95, y: 0, roof: 1.5 };
  const s = make(fakeStore({ trunks: [1, 2, 0.3], parked: [car] }));
  const c = s.walkers.env.trunks(10, 20);
  assert.deepEqual(c.slice(0, 3), [1, 2, 0.3]);
  for (let u = -1.8; u <= 1.8; u += 0.1) {
    for (const v of [-0.85, 0.85]) {
      let inside = false;
      for (let i = 3; i < c.length; i += 3) inside ||= Math.hypot(10 + u - c[i], 20 + v - c[i + 1]) <= c[i + 2];
      assert.ok(inside, `${u.toFixed(1)}, ${v}`);
    }
  }
});

test('the walkers ask the walk lights where there are any, and stream at a class change', async () => {
  let asked = 0, lights = null;
  const s = make(fakeStore(), { signal: () => lights });
  await s.walkers.load();
  s.walkers.reset(at(0, 12), true, [], s.camera);
  run(s, 1);
  assert.equal(asked, 0);
  lights = () => { asked++; return 'wait'; };
  run(s, 30);
  assert.ok(asked > 0, 'nobody asked');
  const crowd = s.walkers.crowd();
  assert.equal(crowd.changing, false);
  s.walkers.classChange();
  assert.equal(crowd.changing, true);
});
