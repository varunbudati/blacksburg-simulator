// The mast poles of the traffic lights in the way of you and your car, at the lit crossings round downtown.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createStreetSigns } from '../../src/world/street-signs.js';
import { createMoving } from '../../src/traffic.js';
import { trafficLayer } from '../../src/world/traffic-layer.js';
import { resolveCircle } from '../../src/shared/collide.js';
import { push } from '../../src/shared/car-walls.js';
import { ROOM } from '../../src/shared/trunks.js';
import { MOVE } from '../../src/shared/move.js';
import { getStyle } from '../../src/styles/index.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { config, shippedWorld } from './shipped-world.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const POLE = 0.27;

let store, signs, told, solid, others;
before(() => {
  const [x, z] = [660, -262], [tx, tz] = tileOf(x, z), have = read('manifest.json').tiles;
  store = shippedWorld(x, z, 2).store;
  signs = createStreetSigns({
    graph: read('roads.graph.json'), traffic: read('traffic.json'), palette: getStyle('classic').palette, has: (k) => k in have,
    keep: [...config.noDrive, ...config.plainGround], heightAt: store.heightAt, onStand: (poles) => { told = poles; },
  });
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
    const data = store.tile(tileKey(tx + i, tz + k));
    if (data) signs.addTile(data.key, data);
  }
  const all = [];
  for (let i = 0; i < told.length; i += 2) if (Math.hypot(told[i] - x, told[i + 1] - z) < 250) all.push([told[i], told[i + 1]]);
  others = all.map(([a, b]) => store.trunksWithin(a, b, 3, []));
  store.setPoles(told);
  const has = ([a, b]) => store.trunksNear(a, b).some((set) => {
    for (let n = 0; n < set.length; n += 3) if (set[n] === Math.fround(a) && set[n + 1] === Math.fround(b)) return true;
    return false;
  });
  solid = all.map((p, i) => [p, i]).filter(([p]) => has(p));
  assert.ok(solid.length >= 8 && solid.length >= all.length / 2, `${solid.length} of ${all.length}`);
});

test('the signs tell of every mast pole that stands', () => {
  assert.deepEqual(told, signs.items().filter((it) => it.kind === 'signal').flatMap((it) => [it.x, it.z]));
});

test('a mast pole stops you on foot and your car', () => {
  for (const [[x, z]] of solid) {
    const at = [Math.fround(x) + 0.1, Math.fround(z)];
    const [px, pz] = resolveCircle(...at, MOVE.RADIUS, store.wallsNear(x, z), store.trunksNear(x, z));
    assert.ok(Math.hypot(px - x, pz - z) >= MOVE.RADIUS + POLE - 1e-2, `on foot at ${x}, ${z}`);
    const [cx, cz] = push(store.solidsNear(x, z, store.heightAt(x, z)), ...at, 0.9);
    assert.ok(Math.hypot(cx - x, cz - z) >= 0.9 + POLE - 1e-2, `by car at ${x}, ${z}`);
  }
});

test('a solid pole has room round it, and takes no trunk or lamp away', () => {
  for (const [[x, z], i] of solid) {
    const round = others[i];
    for (let n = 0; n < round.length; n += 3) assert.ok(Math.hypot(round[n] - x, round[n + 1] - z) - round[n + 2] - POLE >= ROOM.wall - 1e-4, `${x}, ${z}`);
    assert.deepEqual(store.trunksWithin(x, z, 3, []), round, `${x}, ${z}`);
  }
});

test('without the signs they are walked through again', () => {
  const [[x, z]] = solid[0], count = () => store.trunksNear(x, z).reduce((n, set) => n + set.length / 3, 0), with_ = count();
  store.setPoles([]);
  assert.equal(count(), with_ - 1);
  store.setPoles(told);
  assert.equal(count(), with_);
});

test('in the game the poles are solid while the traffic is on, and not while it is off', async () => {
  const [[x, z]] = solid[0], [tx, tz] = tileOf(x, z);
  const world = shippedWorld(x, z, 2).store, layer = trafficLayer();
  world.fetchTraffic = async () => read('traffic.json');
  const count = () => world.trunksNear(x, z).reduce((n, set) => n + set.length / 3, 0), trees = count();
  const moving = createMoving({
    store: world, layer, graph: async () => read('roads.graph.json'), cap: 5, radius: 250, palette: getStyle('classic').palette,
    scene: new THREE.Scene(), keep: [...config.noDrive, ...config.plainGround], warn: (m) => assert.fail(m),
  });
  await moving.load();
  // as in the game, where tiles go on coming in: what stands is told as it is built
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
    const data = world.tile(tileKey(tx + i, tz + k));
    if (data) for (const _ of layer.pieces(data)) ;
  }
  assert.equal(count(), trees + 1);
  await moving.setOn(false);
  assert.equal(count(), trees);
  await moving.setOn(true);
  assert.equal(count(), trees + 1);
});
