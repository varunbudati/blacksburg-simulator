// src/traffic.js and world/traffic-layer.js: the cars in the game, on the shipped tiles round Main Street.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createMoving } from '../../src/traffic.js';
import { trafficLayer } from '../../src/world/traffic-layer.js';
import { decodeRoads } from '../../src/shared/road.js';
import { STATE } from '../../src/shared/people-look.js';
import { PEOPLE } from '../../src/shared/crowd.js';
import { CARS } from '../../src/shared/drive.js';
import { getStyle } from '../../src/styles/index.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { shippedWorld } from './shipped-world.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), traffic = read('traffic.json');
const HERE = { x: 700, y: 0, z: -180 }; // Main Street
const TILES = [];
{
  const have = read('manifest.json').tiles, [tx, tz] = tileOf(HERE.x, HERE.z);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const key = `${tx + i}_${tz + j}`;
    if (!have[key]) continue;
    const { r } = read(`t/${key}.json`);
    if (r) TILES.push({ key, roads: decodeRoads(r, tx + i, tz + j) });
  }
}

const player = (x = HERE.x, z = HERE.z) => ({ x, y: 0, z, vx: 0, vz: 0 });
// a tile through the layer, to the end, as the streamer does it
const build = (layer, data) => {
  const work = layer.pieces(data);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
};
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
camera.position.set(HERE.x, 3, HERE.z + 8);
camera.updateMatrixWorld();

function make({ on = true, fail = false, people, walls = [], cap = 25, radius = 250, tiles = TILES } = {}) {
  const asked = [], warned = [], scene = new THREE.Scene(), layer = trafficLayer();
  const built = tiles.map((t) => build(layer, t));
  const store = {
    wallsNear: () => [Float32Array.from(walls)],
    fetchTraffic: async () => { asked.push('traffic'); if (fail) throw new Error('traffic.json: no answer'); return traffic; },
  };
  const moving = createMoving({
    store, layer, graph: async () => { asked.push('graph'); return graph; }, cap, radius, palette: getStyle('classic').palette,
    scene, people, on, warn: (m) => warned.push(m),
  });
  return { moving, layer, built, scene, asked, warned };
}
const on = (moving) => moving.info().cars;
const run = (s, seconds, you = player(), onFoot = true, cars = []) => { for (let i = 0; i < seconds * 60; i++) s.moving.step(1 / 60, you, onFoot, cars, camera); };
async function filled(opts) {
  const s = make(opts);
  await s.moving.load();
  s.moving.reset(player(), true, [], camera);
  return s;
}

test('with traffic off no file is asked for, nothing is drawn and nothing is solid', async () => {
  const s = make({ on: false });
  await s.moving.load();
  s.moving.reset(player(), true, [], camera);
  run(s, 1);
  s.moving.draw(camera);
  assert.deepEqual(s.asked, []);
  assert.equal(s.scene.children.length, 0);
  assert.equal(s.moving.cars(), null);
  assert.deepEqual(s.moving.push(1, 2, 0.35, 0, 1, 2), [1, 2]);
  assert.deepEqual(s.moving.info(), { on: false, n: 0, ms: 0, cars: [], waiting: 0, lights: [] });
});

test('a failed file warns once and the game goes on without traffic', async () => {
  const s = make({ fail: true });
  await s.moving.load();
  await s.moving.load();
  s.moving.reset(player(), true, [], camera);
  run(s, 1);
  assert.equal(s.warned.length, 1);
  assert.equal(s.asked.filter((a) => a === 'traffic').length, 1);
  assert.equal(s.moving.cars(), null);
});

test('before the files are there nobody is told of any cars', () => {
  const s = make();
  assert.equal(s.moving.cars(), null);
  const own = [{ x: 0 }];
  assert.equal(s.moving.among(own), own);
});

test('a reset fills the streets clear of the arrival and of both own cars, and the cars then move', async () => {
  const own = [
    { kind: 'small', x: 640, y: 0, z: -180, yaw: 0, u: 0, w: 0 },
    { kind: 'pickup', x: 780, y: 0, z: -200, yaw: 1, u: 0, w: 0 },
  ];
  const s = make();
  await s.moving.load();
  s.moving.reset(player(), true, own, camera);
  const cars = on(s.moving);
  assert.ok(cars.length > 5, `${cars.length} cars`);
  for (const [x, z] of cars) {
    for (const k of [player(), ...own]) assert.ok(Math.hypot(x - k.x, z - k.z) >= 29, `a car ${Math.hypot(x - k.x, z - k.z).toFixed(0)} m off`);
  }
  run(s, 3, player(), true, own);
  assert.ok(on(s.moving).some((c) => c[2] > 2), 'they drive');
  assert.equal(s.scene.children.length, 2); // the cars, and the lights and signs
  s.moving.draw(camera);
  assert.ok(s.moving.cars().circles && s.moving.cars().occupied);
});

test('the phone has at most ten cars', async () => {
  const s = await filled({ cap: 10, radius: 180 });
  assert.ok(on(s.moving).length > 0 && on(s.moving).length <= 10);
});

test('a jump holds them: they are not stepped and nobody is told of them until the reset', async () => {
  const s = await filled();
  s.moving.hold();
  const before = JSON.stringify(on(s.moving));
  run(s, 2);
  assert.equal(JSON.stringify(on(s.moving)), before);
  assert.equal(s.moving.cars(), null);
  const out = [];
  assert.equal(s.moving.among(out), out);
  s.moving.reset(player(), true, [], camera);
  assert.ok(s.moving.cars());
});

test('the people are given the cars near the player beside the own ones', async () => {
  const s = await filled();
  const own = [{ kind: 'small', x: 0, y: 0, z: 0, yaw: 0, u: 0, w: 0 }];
  const list = s.moving.among(own);
  assert.equal(list[0], own[0]);
  assert.ok(list.length > 1);
  for (const car of list.slice(1)) assert.ok(car.length && car.width);
  // a walker lives to PEOPLE.gone, and walks into any car they are not told of
  const near = list.slice(1).map((c) => Math.hypot(c.x - HERE.x, c.z - HERE.z));
  const there = on(s.moving).filter(([x, z]) => Math.hypot(x - HERE.x, z - HERE.z) <= PEOPLE.gone + 5);
  assert.ok(there.some(([x, z]) => Math.hypot(x - HERE.x, z - HERE.z) > 135), 'a car far off to be told of');
  assert.equal(near.filter((d) => d <= PEOPLE.gone + 5).length, there.length);
});

test('pieces arrive and leave with tiles', async () => {
  const s = make({ tiles: [] });
  await s.moving.load();
  s.moving.reset(player(), true, [], camera);
  assert.equal(on(s.moving).length, 0);
  const built = TILES.map((t) => build(s.layer, t)); // tiles that come later
  s.moving.reset(player(), true, [], camera);
  assert.ok(on(s.moving).length > 5);
  for (const group of built) s.layer.dispose(group);
  assert.equal(on(s.moving).length, 0, 'their cars go with them');
  s.moving.reset(player(), true, [], camera);
  assert.equal(on(s.moving).length, 0);
});

test('tiles built before the files arrived are used', async () => {
  const s = await filled();
  assert.ok(on(s.moving).length > 5);
});

test('a walker cannot pass through a car, and walls still win', async () => {
  const s = await filled();
  const car = s.moving.among([])[0];
  const [x, z] = s.moving.push(car.x, car.z + 0.01, 0.35, car.y, car.x, car.z + 3);
  assert.ok(Math.hypot(x - car.x, z - car.z) > 0.9, `still ${Math.hypot(x - car.x, z - car.z).toFixed(2)} m from its middle`);
  // anywhere at its side and at its corners: nowhere does the body reach into it
  const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  for (const [a, b] of [[0.3, 0.55], [-0.3, -0.55], [0.5, 0.5], [-0.5, 0.5]]) {
    const u = a * car.length, v = b * car.width;
    const [px, pz] = s.moving.push(car.x + fx * u - fz * v, car.z + fz * u + fx * v, 0.35, car.y, car.x - fz * 4, car.z + fx * 4);
    const along = (px - car.x) * fx + (pz - car.z) * fz, over = (pz - car.z) * fx - (px - car.x) * fz;
    const gap = Math.hypot(Math.max(Math.abs(along) - car.length / 2, 0), Math.max(Math.abs(over) - car.width / 2, 0));
    assert.ok(gap >= 0.349, `${gap.toFixed(2)} m from the car at ${a}, ${b}`);
  }
  const up = s.moving.push(car.x, car.z, 0.35, car.y + 6, car.x, car.z);
  assert.deepEqual(up, [car.x, car.z], 'not from a deck over it');
  // a wall all round, 0.2 m off: the push would cross it
  const r = 0.2, [a, b] = [car.x, car.z + 0.01];
  const walls = [a - r, b - r, a + r, b - r, a + r, b - r, a + r, b + r, a + r, b + r, a - r, b + r, a - r, b + r, a - r, b - r];
  const held = make({ walls });
  await held.moving.load();
  held.moving.reset(player(), true, [], camera);
  const c = held.moving.among([])[0];
  assert.deepEqual([c.x, c.z], [car.x, car.z]);
  assert.deepEqual(held.moving.push(a, b, 0.35, c.y, a, b), [a, b]);
  // a push that is not made leaves one who came from outside where they were, not in the car: a wall along its middle
  const rx = Math.cos(c.yaw), rz = Math.sin(c.yaw), at = (off) => [c.x + rx * off, c.z + rz * off];
  const split = make({ walls: [c.x + rz * 9, c.z - rx * 9, c.x - rz * 9, c.z + rx * 9] });
  await split.moving.load();
  split.moving.reset(player(), true, [], camera);
  assert.deepEqual(split.moving.push(...at(-0.05), 0.2, c.y, ...at(c.width / 2 + 0.5)), at(c.width / 2 + 0.5));
});

test('the simulation is told of the player, both own cars and the walkers, still ones standing', async () => {
  const crowd = {
    count: 2, x: [1, 5], y: [0, 0], z: [2, 6], px: [0.9, 4.9], pz: [2, 6], state: [STATE.walk, STATE.cross],
    nearCar: () => false, waiting: (out) => { out.splice(0, out.length, 1, 2, 3, 4, 0, 8); return 1; },
  };
  const s = await filled({ people: () => crowd });
  const own = [{ kind: 'small', x: 20, y: 0.4, gy: 0.1, z: 30, yaw: Math.PI / 2, u: 2, w: 0 }];
  s.moving.step(1 / 60, { x: 3, y: 0, z: 4, vx: 1, vz: -1 }, true, own, camera);
  const w = s.moving.world, things = [];
  for (let i = 0; i < w.obstacles.length; i += 6) things.push(w.obstacles.slice(i, i + 6).map((v) => +v.toFixed(2) + 0));
  assert.deepEqual(things[0], [3, 0, 4, 0.35, 1, -1]);
  assert.equal(things.length, 1 + 7 + 2);
  assert.deepEqual(things[2], [20, 0.1, 30, 0.9, 2, 0]);
  assert.deepEqual(things[8], [1, 0, 2, 0.25, 0, 0], 'not on a crossing: standing');
  assert.deepEqual(things[9], [5, 0, 6, 0.25, 3, 0]);
  assert.equal(w.nWaiting, 1);
  s.moving.step(1 / 60, player(), false, [], camera);
  assert.equal(s.moving.world.obstacles.length, 12, 'in a car there is nobody on foot');
});

test('the traffic is told of the whole of your car, corners and all', async () => {
  const s = await filled();
  for (const kind of ['pickup', 'small']) {
    const own = { kind, x: 20, y: 0, z: 30, yaw: 0.5, u: 0, w: 0 }, { length, width } = CARS[kind];
    s.moving.step(1 / 60, player(), false, [own], camera);
    const list = s.moving.world.obstacles, fx = Math.sin(own.yaw), fz = -Math.cos(own.yaw);
    // how far a point is outside all the circles
    const out = (x, z) => Math.min(...Array.from({ length: list.length / 6 }, (_, i) => Math.hypot(x - list[6 * i], z - list[6 * i + 2]) - list[6 * i + 3]));
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const u = (a * length) / 2, v = (b * width) / 2;
      assert.ok(out(own.x + fx * u - fz * v, own.z + fz * u + fx * v) <= 0.01, `${kind}: a corner sticks out`);
    }
  }
});

test('switched off they are gone from the picture, and come back', async () => {
  const s = await filled();
  await s.moving.setOn(false);
  assert.equal(s.scene.children.length, 0);
  assert.equal(s.moving.cars(), null);
  await s.moving.setOn(true);
  assert.equal(s.scene.children.length, 2); // the cars, and the lights and signs
});

// -- the lights -------------------------------------------------------------------------------------

test('the walkers are told of the lights only while there is traffic, by the cars\' own clock', async () => {
  const off = make({ on: false });
  await off.moving.load();
  assert.equal(off.moving.signal(), null);
  const s = await filled();
  const signal = s.moving.signal(), c = traffic.j.find((v) => v.g);
  const x = graph.n[4 * c.n[0]] / 10, z = graph.n[4 * c.n[0] + 1] / 10, seen = new Set();
  for (let i = 0; i < 130 * 2; i++) {
    seen.add(signal(x, z, 1, 0));
    for (let k = 0; k < 30; k++) s.moving.step(1 / 60, player(), true, [], camera);
  }
  assert.deepEqual([...seen].sort(), ['wait', 'walk']);
  s.moving.hold();
  assert.equal(s.moving.signal(), null);
});

test('the lights and signs are filled with the tiles and go with the traffic', async () => {
  const { store } = shippedWorld(HERE.x, HERE.z, 1);
  store.fetchTraffic = async () => traffic;
  const layer = trafficLayer(), scene = new THREE.Scene(), [tx, tz] = tileOf(HERE.x, HERE.z), groups = [];
  const moving = createMoving({
    store, layer, graph: async () => graph, cap: 5, radius: 250, palette: getStyle('classic').palette, scene, warn: (m) => assert.fail(m),
  });
  const tiles = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((k) => store.tile(tileKey(tx + i, tz + k)))).filter(Boolean);
  for (const data of tiles) groups.push(build(layer, data)); // before the files: used when they come
  await moving.load();
  const signs = moving.signs();
  assert.ok(signs.items().some((it) => it.kind === 'signal') && signs.items().some((it) => it.kind !== 'signal'));
  moving.draw(camera);
  assert.ok(signs.shownTriangles() > 0 && signs.shownTriangles() <= 10_000);
  assert.equal(moving.info().lights.length, 3);
  await moving.setOn(false);
  assert.equal(scene.children.length, 0);
  await moving.setOn(true);
  assert.equal(scene.children.length, 2);
  for (const group of groups) layer.dispose(group);
  assert.equal(signs.items().length, 0);
});

test('a tile let go while its signs are half put up leaves nothing behind', async () => {
  const { store } = shippedWorld(HERE.x, HERE.z, 1);
  store.fetchTraffic = async () => traffic;
  const layer = trafficLayer(), [tx, tz] = tileOf(HERE.x, HERE.z);
  const moving = createMoving({ store, layer, graph: async () => graph, cap: 5, radius: 250, palette: getStyle('classic').palette, scene: new THREE.Scene() });
  await moving.load();
  for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) {
    const data = store.tile(tileKey(tx + i, tz + k));
    if (!data) continue;
    const work = layer.pieces(data);
    work.next();
    work.return();
  }
  assert.equal(moving.signs().items().length, 0);
});
