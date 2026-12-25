// The stadium and cars, on the shipped map: the ring round the inside of the stands keeps them off the field and out of
// the corner ways, takes nothing from a road or a car park, holds no car fast and says so.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { shippedWorld, config } from './shipped-world.js';
import { createVehicles } from '../../src/vehicles.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { blockedAt } from '../../src/shared/nodrive.js';
import { push } from '../../src/shared/car-walls.js';
import { createCar, stepCar, CARS } from '../../src/shared/drive.js';
import { CLASSES, laneOffset, offsetPoint, sample } from '../../src/shared/road.js';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';

const RING = [315, 772, 442, 772, 442, 932, 315, 932];
const FIELD = [372, 843]; // the middle of it
// a car's place and yaw outside each corner, headed in
const CORNERS = {
  'north-west': [314.7, 754.4, 2.945], 'north-east': [420, 754, Math.PI],
  'south-east': [460, 926, 1.5 * Math.PI], 'south-west': [314.7, 949.6, 0.196],
};

let store;
before(() => { ({ store } = shippedWorld(...FIELD)); });

const env = (noDrive = config.noDrive) => driveEnv(store, { noDrive, plain: config.plainGround });
const circlesIn = (car) => CARS[car.kind].offsets.map((a) => [car.x + Math.sin(car.yaw) * a, car.z - Math.cos(car.yaw) * a]);

test('the ring round the inside of the stadium is a no-drive area', () => {
  assert.ok(config.noDrive.some((ring) => ring.join() === RING.join()));
});

test('no road and no car park has any of itself in the ring', () => {
  const held = [];
  let roads = 0;
  for (const tile of store.tilesNear(...FIELD)) {
    for (const e of tile.roads?.edges ?? []) {
      for (let s = e.line.s[0]; s <= e.line.s[e.line.n - 1]; s += 0.5) {
        const q = sample(e.line, s);
        // the middle of it, and of each lane
        for (const [x, z] of [[q.x, q.z], ...[1, -1].map((dir) => offsetPoint(q, laneOffset(e, 0, dir)))]) {
          if (Math.hypot(x - FIELD[0], z - FIELD[1]) < 150) roads++;
          if (pointInRing(RING, x, z)) held.push(`${CLASSES[e.cls]} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        }
      }
    }
  }
  assert.ok(roads > 100, `only ${roads} points of road round the stadium`);
  for (let x = RING[0]; x <= RING[2]; x += 1) {
    for (let z = RING[1]; z <= RING[5]; z += 1) if (store.coverAt(x, z) === 'parking') held.push(`a car park at ${x}, ${z}`);
  }
  assert.deepEqual(held.slice(0, 5), []);
});

// Whether a small circle that goes a metre at a time from outside, never into a wall or kept ground, gets to the field.
// No car gets further than this does.
function fieldReached(e) {
  const r = CARS.small.radius, seen = new Set(), queue = [];
  const add = (x, z) => {
    const key = x * 100003 + z;
    if (x < 250 || x > 500 || z < 720 || z > 990 || seen.has(key)) return;
    const y = store.heightAt(x, z);
    if (e.blocked(x, z, y, r)) return;
    const [px, pz] = push(e.solids(x, z, y), x, z, r);
    if (Math.hypot(px - x, pz - z) > 1e-6) return;
    seen.add(key);
    queue.push([x, z]);
  };
  for (let x = 250; x <= 500; x++) { add(x, 720); add(x, 990); }
  for (let z = 720; z <= 990; z++) { add(250, z); add(500, z); }
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    add(x + 1, z); add(x - 1, z); add(x, z + 1); add(x, z - 1);
  }
  return seen.has(FIELD[0] * 100003 + FIELD[1]);
}

test('no way leads a car onto the field: without the ring the open corners would', () => {
  assert.equal(fieldReached(env(config.noDrive.filter((ring) => ring.join() !== RING.join()))), true, 'the corners are open');
  assert.equal(fieldReached(env()), false);
});

for (const [name, [x, z, yaw]] of Object.entries(CORNERS)) {
  for (const kind of Object.keys(CARS)) {
    test(`the ${kind} car is stopped at the ${name} corner, outside the stadium, and backs out`, () => {
      const e = env(), car = createCar(kind, x, store.heightAt(x, z), z, yaw);
      for (const [cx, cz] of circlesIn(car)) assert.equal(e.blocked(cx, cz, car.y, CARS[kind].radius), null, 'it starts in the clear');
      for (let n = 0; n < 420; n++) stepCar(car, { throttle: car.u > 7 ? 0 : 1 }, 1 / 60, e);
      assert.equal(car.blocked, 'keep', 'the ring holds it');
      assert.ok(Math.abs(car.u) < 0.5, `at rest, not ${car.u}`);
      for (const [cx, cz] of circlesIn(car)) assert.equal(pointInRing(RING, cx, cz), false, `${cx}, ${cz}`);
      for (const tile of store.tilesNear(x, z)) for (const rec of tile.records) if (rec.id.startsWith('r2417911')) assert.equal(pointInRings(rec.rings, car.x, car.z), false, 'in no stand');
      const at = [car.x, car.z];
      for (let n = 0; n < 240; n++) stepCar(car, { throttle: -1 }, 1 / 60, e);
      assert.ok(Math.hypot(car.x - at[0], car.z - at[1]) > 5, 'it backs out');
    });
  }
}

test('a car beside the stadium drives off as it would without the ring', () => {
  const without = config.noDrive.filter((ring) => ring.join() !== RING.join());
  const inStands = (x, z) => store.inside(x, z, store.heightAt(x, z));
  let n = 0;
  for (let x = 250; x <= 500; x += 2) {
    for (let z = 720; z <= 990; z += 2) {
      if (pointInRing(RING, x, z) || inStands(x, z)) continue;
      // a car's circle clear of the ring by more than its own reach
      if (x > RING[0] - 2 && x < RING[2] + 2 && z > RING[1] - 2 && z < RING[5] + 2) continue;
      n++;
      assert.equal(blockedAt(x, z, 1, [RING], () => false), false, `${x}, ${z}`);
      assert.equal(env().blocked(x, z, store.heightAt(x, z), 1), env(without).blocked(x, z, store.heightAt(x, z), 1));
    }
  }
  assert.ok(n > 5000);
});

test('the driver stopped there reads the general words, not those of the lawn', () => {
  const said = [];
  const player = { state: { x: 0, y: 0, z: 0 }, ride() {}, place() {}, setView() {} };
  const vehicles = createVehicles({ store, config, player, say: (text) => said.push(text) });
  const [x, z, yaw] = CORNERS['north-east'];
  assert.ok(vehicles.put('pickup', x, z, yaw));
  assert.ok(vehicles.enter('pickup'));
  for (let n = 0; n < 420; n++) vehicles.frame({ moveX: 0, moveZ: vehicles.mph > 15 ? 0 : 1 }, 1 / 60, null);
  assert.deepEqual(said, ['Cars stop here.']);
});
