import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../../src/world/store.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { CARS, DRIVE } from '../../src/shared/drive.js';
import { roadSurface } from '../../src/shared/road.js';
import { buildVehicle } from '../../src/world/vehicle-mesh.js';
import { applyStyle, palette } from '../../src/world/look.js';
import { getStyle } from '../../src/styles/index.js';
import { shippedWorld, config } from './shipped-world.js';

// Three by one tiles of flat ground at 1 m: x from -256 to 512, z from 0 to 256. Tile 0_0 has a road surface along
// z = 90..110 at 2 m, a deck at 6 m over it for x 40..50, water in one corner and a landmark's raised floor.
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: 0, tx1: 1, tz1: 0 }, bakedAt: 'test' };
const farPack = () => ({ meta: { nx: 49, nz: 17, x0: -256, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(49 * 17).fill(100) } });
const square = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const road = {
  box: { minX: 0, maxX: 256, minZ: 90, maxZ: 110 },
  heightAt(x, z, maxY) { return this.at(x, z, maxY)?.h ?? -Infinity; },
  at(x, z, maxY = Infinity) {
    if (z < 90 || z > 110 || x < 0 || x > 256) return null;
    if (x >= 40 && x <= 50 && maxY >= 6) return { h: 6, kind: 'deck' };
    return maxY >= 2 ? { h: 2, kind: x < 200 ? 'road' : 'walk' } : null;
  },
};
const tile = (tx, over = {}) => ({
  key: `${tx}_0`, tx, tz: 0, heights: new Int16Array(65 * 65).fill(100), walls: [], records: [], ready: true,
  json: { a: [], b: [], p: [], t: [] }, ...over,
});
const lot = { k: 'parking', r: [square(1000, 200, 1300, 300)] }; // decimetres
const water = { k: 'water', r: [square(2000, 2000, 2200, 2200)] };

function world() {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tile(0, {
    json: { a: [lot, water], b: [], p: [], t: [] },
    roadSurface: road,
    surfaces: [{ ring: square(150, 140, 170, 160), box: [150, 140, 170, 160], heightAt: () => 3 }],
  }));
  const env = driveEnv(store, { noDrive: [square(60, 80, 80, 130)], plain: [square(20, 20, 30, 30)] });
  return { store, env };
}

// How far east a front tyre of the drawn car reaches, its wheels turned to `angle` as the vertex shader turns them.
const meshes = new Map();
function reaches(kind, car, angle) {
  if (!meshes.has(kind)) {
    applyStyle(getStyle('classic'));
    buildVehicle(kind, palette).object.traverse((o) => { if (o.isMesh) meshes.set(kind, o.geometry.attributes); });
  }
  const { position: p, aMove: m } = meshes.get(kind);
  let east = -Infinity;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(m.getW(i) - 2) > 0.1) continue; // the front wheels
    const rx = p.getX(i) - m.getX(i), rz = p.getZ(i) - m.getZ(i);
    const right = m.getX(i) + rx * Math.cos(angle) - rz * Math.sin(angle), back = m.getZ(i) + rx * Math.sin(angle) + rz * Math.cos(angle);
    east = Math.max(east, car.x + Math.cos(car.yaw) * right - Math.sin(car.yaw) * back);
  }
  return east;
}

test('the ground is the higher of the land and the road at or under the height asked from', () => {
  const { env } = world();
  assert.deepEqual(env.ground(10, 50, 9), { h: 1, paved: false });
  assert.deepEqual(env.ground(10, 100, 9), { h: 2, paved: true });
  assert.deepEqual(env.ground(45, 100, 9), { h: 6, paved: true });
  assert.deepEqual(env.ground(45, 100, 3), { h: 2, paved: true }, 'under the deck');
  assert.deepEqual(env.ground(10, 100, 1.5), { h: 1, paved: false }, 'the road is over the height asked from');
  assert.deepEqual(env.ground(220, 100, 9), { h: 2, paved: false }, 'a walk is not paved for a car');
  assert.equal(env.ground(115, 25, 9).paved, true, 'a car park');
});

test('cars are kept off the listed areas, the plain ground and landmark floors, but not off a carriageway in them', () => {
  const { env } = world();
  assert.equal(env.blocked(70, 125, 1, 1), 'keep');
  assert.equal(env.blocked(70, 100, 1.6, 1), null, 'the road through the area');
  assert.equal(env.blocked(25, 25, 1, 1), 'keep');
  assert.equal(env.blocked(160, 150, 1, 1), 'keep', 'a landmark floor');
  assert.equal(env.blocked(149.5, 150, 1, 1), 'keep', 'reached by the rim only');
  assert.equal(env.blocked(147, 150, 1, 1), null);
});

test('a place is beside a street when its carriageway is within the reach asked for', () => {
  const { env } = world();
  assert.equal(env.beside(10, 100, 2, 0), true, 'on it');
  assert.equal(env.beside(10, 89, 2, 0), false);
  assert.equal(env.beside(10, 89, 2, 1.5), true);
  assert.equal(env.beside(10, 87, 2, 1.5), false);
  assert.equal(env.beside(220, 100, 2, 0), false, 'a walk is no carriageway');
});

test('water, the edge of the area and a tile that is not there hold a car', () => {
  const { store, env } = world();
  assert.equal(env.blocked(210, 210, 1, 1), 'water');
  assert.equal(env.blocked(-256 + DRIVE.edgeMargin + 0.5, 50, 1, 1), 'unloaded', 'tile -1_0 is listed and not loaded');
  store.addTile('-1_0', tile(-1, { ready: false }));
  assert.equal(env.blocked(-20, 50, 1, 1), 'unloaded', 'not ready yet');
  store.addTile('-1_0', tile(-1));
  assert.equal(env.blocked(-20, 50, 1, 1), null);
  assert.equal(env.blocked(-256 + DRIVE.edgeMargin + 0.5, 50, 1, 1), 'edge');
  assert.equal(env.blocked(100, 3, 1, 1), 'edge');
});

test('a tile no file is listed for is plain land to drive on', () => {
  const store = makeStore({ ...manifest, tiles: { '0_0': 0 } }, farPack());
  store.addTile('0_0', tile(0));
  assert.equal(driveEnv(store, { noDrive: [], plain: [] }).blocked(-100, 50, 1, 1), null);
});

test('what a car is pushed out of is the store\'s grid for its height', () => {
  const { store, env } = world();
  assert.equal(env.solids(20, 100, 1), store.solidsNear(20, 100, 1));
});

test('a corner of a car that touches kept ground counts as over it, and one clear of it by a centimetre and more does not', () => {
  const { env } = world(); // the area starts at x = 60
  for (const [kind, size] of Object.entries(CARS)) {
    for (const yaw of [0, 0.3, -0.8, 2.5]) {
      const reach = (size.length / 2) * Math.abs(Math.sin(yaw)) + (size.width / 2) * Math.abs(Math.cos(yaw)); // of its easternmost corner
      assert.equal(env.over(60 - reach + 0.012, 122, yaw, 1, size), true, `${kind} at yaw ${yaw}`);
      assert.equal(env.over(60 - reach - 0.015, 122, yaw, 1, size), false, `${kind} just outside at yaw ${yaw}`);
    }
  }
});

// Two places on the shipped map where a sidewalk ends in a point inside the carriageway, narrower there than the
// points of a car's outline are apart.
test('a car a centimetre over the point of a sidewalk between carriageways is over it', () => {
  const { store } = shippedWorld(0, 0, 2);
  const env = driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround });
  assert.equal(env.over(169.792, -157.52, 3.3833, 8.29, CARS.small), true);
  assert.equal(env.over(169.941, -158.147, -3.0062, 8.29, CARS.pickup), true);
});

test('a turned front wheel is drawn no further round than keeps its tyre out of kept ground', () => {
  const { env } = world(); // the area starts at x = 60
  for (const [kind, { width }] of Object.entries(CARS)) {
    for (const side of [1, -1]) {
      // alongside the area, heading north or south, the body 2 cm clear of it
      const car = { kind, x: 60 - width / 2 - 0.02, z: 105, yaw: side > 0 ? 0 : Math.PI, gy: 1, steer: side * DRIVE.lock };
      assert.equal(env.over(car.x, car.z, car.yaw, car.gy, CARS[kind]), false);
      const drawn = env.wheelAngle(car);
      assert.ok(Math.abs(drawn) < DRIVE.lock / 2, `${kind}: drawn at ${drawn}`);
      assert.ok(reaches(kind, car, drawn) < 60, `${kind}: the tyre to x = ${reaches(kind, car, drawn)}`);
      assert.ok(reaches(kind, car, car.steer) > 60.05, 'at the steer itself it would be over');
      assert.equal(env.wheelAngle({ ...car, x: car.x - 1 }), car.steer, 'with room, the steer itself');
      assert.equal(env.wheelAngle({ ...car, steer: -car.steer / 4 }) * car.steer <= 0, true);
    }
  }
});

// the made polygons of the road record at a corner of two walks and at the foot of a crosswalk
test('a piece of sidewalk in kept ground is not open to cars, and a junction there is', () => {
  const piece = (x, more) => ({ p: [x, 82, x + 8, 82, x + 8, 90, x, 90], y: [1.1, 1.1, 1.1, 1.1], t: [0, 1, 2, 0, 2, 3], skirt: [], ...more });
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tile(0, { roadSurface: roadSurface({ edges: [], walks: [], polys: [piece(100, { walk: true }), piece(120)] }) }));
  const env = driveEnv(store, { noDrive: [square(90, 80, 140, 92)] });
  assert.equal(env.over(104, 86, 0, 1.1, CARS.small), true, 'on the sidewalk piece');
  assert.equal(env.blocked(104, 86, 1.1, 1), 'keep');
  assert.deepEqual(env.ground(104, 86, 9), { h: 1.1, paved: false });
  assert.equal(env.over(124, 86, 0, 1.1, CARS.small), false, 'on the junction');
  assert.equal(env.blocked(124, 86, 1.1, 1), null);
});
