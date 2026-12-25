// The kept ground and cars, on the shipped map: no car is set down with any of itself in a ring, not even on a road that
// runs through one, and nothing off the carriageway is open inside the street round the Drillfield or before the hall.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { shippedWorld, config } from './shipped-world.js';
import { createVehicles } from '../../src/vehicles.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { CARS } from '../../src/shared/drive.js';
import { laneOffset, offsetPoint, sample } from '../../src/shared/road.js';
import { pointInRing } from '../../src/shared/poly.js';
import { makeProjector } from '../../src/shared/geo.js';
import { PLACES, arrivalBlocked, arrivalPoint, standingSpot } from '../../src/ui/places.js';

const RINGS = [...config.noDrive, ...config.plainGround];
const DRIVEN = new Set(['road', 'junction', 'deck']);

// whether a point of the body, 25 cm apart, is in a ring
function inRings(car) {
  const { length, width } = CARS[car.kind], fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 8; j++) {
      const u = (i / 20 - 0.5) * length, v = (j / 8 - 0.5) * width;
      if (RINGS.some((ring) => pointInRing(ring, car.x + fx * u - fz * v, car.z + fz * u + fx * v))) return true;
    }
  }
  return false;
}

const walker = (store) => ({
  state: { x: 0, y: 0, z: 0 },
  ride(car) { this.state = { x: car.x, y: car.y, z: car.z }; },
  place(x, z, yaw) { this.state = { x, z, y: store.heightAt(x, z), yaw }; },
  setView() {},
});

let campus;
before(() => { campus = shippedWorld(0, 0, 2).store; });

test('a place chosen on the map brings neither car into kept ground', () => {
  const projector = makeProjector(config), bad = [];
  for (const place of PLACES) {
    const [px, pz] = projector.toWorld(place.lat, place.lon);
    const { store, landmarks } = shippedWorld(px, pz, 1);
    const player = walker(store), vehicles = createVehicles({ store, config, player });
    const spot = (place.landmark && landmarks.spawn(place.landmark, { aspect: 1.7 })) || arrivalPoint(place, projector, arrivalBlocked(store));
    const at = standingSpot(store, spot);
    player.place(at.x, at.z, at.yaw);
    for (const kind of Object.keys(CARS)) {
      const brought = vehicles.bring(kind, at.x, at.z, at.yaw);
      // by the lawn there is a road a little further on
      if (['burruss', 'war-memorial'].includes(place.id)) assert.ok(brought, `${kind} left behind at ${place.id}`);
      if (brought && inRings(vehicles.car(kind))) bad.push(`${kind} at ${place.id}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('R along Drillfield Drive never puts a car back into kept ground', () => {
  const places = [];
  for (const tile of campus.tilesNear(0, 0).concat()) {
    for (const e of tile.roads.edges) {
      for (let s = e.o[0]; s < e.o[1]; s += 6) {
        const q = sample(e.line, s), [x, z] = offsetPoint(q, laneOffset(e, 0, 1));
        if (Math.abs(x) < 215 && Math.abs(z) < 215 && RINGS.some((ring) => pointInRing(ring, x, z))) places.push([x, z, Math.atan2(q.tx, -q.tz)]);
      }
    }
  }
  assert.ok(places.length > 8, `only ${places.length} places of a road in a ring`);
  const bad = [];
  for (const [x, z, yaw] of places) {
    for (const kind of Object.keys(CARS)) {
      const said = [], vehicles = createVehicles({ store: campus, config, player: walker(campus), say: (m) => said.push(m) });
      assert.ok(vehicles.put(kind, x, z, yaw) && vehicles.enter(kind), `${kind} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      vehicles.frame({ moveX: 0, moveZ: 0, resetCount: 1 }, 1 / 60, null);
      if (inRings(vehicles.active) || said.length) bad.push(`${kind} from ${x.toFixed(1)}, ${z.toFixed(1)}: ${said} ${vehicles.active.x.toFixed(1)}, ${vehicles.active.z.toFixed(1)}`);
    }
  }
  assert.deepEqual(bad, []);
});

// Every point of ground off the carriageway that can be reached from (x, z) without crossing a street, `step` apart,
// within the box; those a car could go to.
function openGround(x, z, step, inBox) {
  const env = driveEnv(campus, { noDrive: config.noDrive, plain: config.plainGround });
  const seen = new Set(), queue = [], open = [];
  const add = (i, j) => {
    const key = i * 100003 + j, px = x + i * step, pz = z + j * step;
    if (seen.has(key) || !inBox(px, pz) || DRIVEN.has(campus.roadAt(px, pz)?.kind)) return;
    seen.add(key);
    queue.push([i, j]);
    if (env.blocked(px, pz, campus.heightAt(px, pz), 0) === null) open.push(`${px.toFixed(1)}, ${pz.toFixed(1)}`);
  };
  add(0, 0);
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    add(i + 1, j); add(i - 1, j); add(i, j + 1); add(i, j - 1);
  }
  return { open, points: seen.size };
}

test('inside the street round the Drillfield all that is not carriageway is closed to cars', () => {
  let out = 0;
  const { open, points } = openGround(0, 0, 0.5, (x, z) => (Math.abs(x) < 232 && Math.abs(z) < 232) || !++out);
  assert.equal(out, 0, 'the ground inside the streets leaks out of them');
  assert.ok(points > 300000, `only ${points} points`);
  assert.deepEqual(open.slice(0, 10), [], `${open.length} points open`);
});

test('the lawn between the hall and its street is closed to cars', () => {
  // along the front of the hall (s, north-east) and out from it (t, south-east)
  const xz = (s, t) => [0.729 * s + 0.6845 * t, -0.6845 * s + 0.729 * t];
  const env = driveEnv(campus, { noDrive: config.noDrive, plain: config.plainGround });
  let n = 0;
  for (let s = -26; s <= 40; s += 1) {
    // from the lawn the walker starts on, over the street, and on until the building
    let street = false;
    for (let t = -90; t > -200; t -= 0.5) {
      const [x, z] = xz(s, t), y = campus.heightAt(x, z);
      const driven = DRIVEN.has(campus.roadAt(x, z)?.kind);
      street ||= driven;
      if (!street || driven) continue;
      if (campus.inside(x, z, y)) break;
      n++;
      assert.equal(env.blocked(x, z, y, 0), 'keep', `${x.toFixed(1)}, ${z.toFixed(1)} is open`);
    }
  }
  assert.ok(n > 2000, `only ${n} points`);
});

test('both cars start clear of every ring', () => {
  for (const [kind, x, z, yaw] of config.cars) assert.equal(inRings({ kind, x, z, yaw }), false, kind);
});
