// Cars and the hand-built places, on the shipped map: no arrival is in a parked car's way, every wall that stops a walker
// stops a car that can get to it, no car fits under anything lower than itself, and the car's camera keeps clear of
// Torgersen Bridge and the library.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { shippedWorld, config } from './shipped-world.js';
import { LANDMARKS } from '../../src/landmarks/index.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { createDriveCamera, driveDeps, DRIVE_CAMERA } from '../../src/player/drive-camera.js';
import { bays, distanceTo, keepPoints, outline } from '../../src/shared/parking.js';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';
import { push } from '../../src/shared/car-walls.js';
import { segmentHit } from '../../src/shared/collide.js';
import { isSkipped } from '../../src/shared/tiledata.js';
import { createCar, stepCar, CARS } from '../../src/shared/drive.js';
import { MOVE } from '../../src/shared/move.js';

const places = []; // { module, store, env, spawns, rings, ceilings }
before(() => {
  const anywhere = shippedWorld(0, 0, 0).landmarks;
  for (const module of LANDMARKS) {
    const at = anywhere.spawn(module.id, { aspect: 1.7 });
    const { store, landmarks } = shippedWorld(at.x, at.z);
    const ids = new Set(module.osmIds);
    const records = store.tilesNear(at.x, at.z).flatMap((t) => t.records.filter((r) => isSkipped(r.id, ids)));
    const ctx = { records, heightAt: store.heightAt };
    places.push({
      id: module.id, store, env: driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround }),
      spawns: [1.7, 0.46].map((aspect) => landmarks.spawn(module.id, { aspect })),
      rings: module.collision(ctx), ceilings: module.ceilings?.(ctx) ?? [],
    });
  }
});
const place = (id) => places.find((p) => p.id === id);

// Whether a car of this kind may stand there: clear of every wall, trunk and car, and of ground it is kept from.
function clear({ env }, car) {
  const { offsets, radius } = CARS[car.kind];
  return offsets.every((a) => {
    const x = car.x + Math.sin(car.yaw) * a, z = car.z - Math.cos(car.yaw) * a;
    if (env.blocked(x, z, car.y, radius)) return false;
    const [px, pz] = push(env.solids(x, z, car.y), x, z, radius);
    return Math.hypot(px - x, pz - z) < 1e-6;
  });
}
const carAt = ({ store }, kind, x, z, yaw) => createCar(kind, x, store.roadAt(x, z, store.heightAt(x, z) + 1)?.h ?? store.heightAt(x, z), z, yaw);

test('no landmark arrival is in a parked car\'s bay, nor nearer one than a walker needs', () => {
  const keep = keepPoints(config, PLACES, makeProjector(config));
  const near = [];
  for (const { id, store, spawns } of places) {
    for (const spot of spawns) {
      // every bay taken: whichever are, in a visit
      for (const tile of store.tilesNear(spot.x, spot.z)) {
        for (const c of bays(tile, { noDrive: config.noDrive, plain: config.plainGround, keep }, { cap: 1000, taken: 1 })) {
          const d = distanceTo(outline(c.x, c.z, c.yaw, c.kind), spot.x, spot.z);
          if (d < MOVE.RADIUS) near.push(`${id}: ${d.toFixed(2)} m`);
        }
      }
    }
  }
  assert.deepEqual(near, []);
});

test('every wall of a landmark that stops a walker is among a car\'s', () => {
  for (const { id, store, rings } of places) {
    let n = 0;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length, x = ring[i], z = ring[i + 1], y = store.heightAt(x, z);
        if (x === ring[j] && z === ring[j + 1]) continue;
        const { walls } = store.solidsNear(x, z, y);
        let held = false;
        for (let w = 0; w < walls.length && !held; w += 4) {
          held = Math.hypot(walls[w] - x, walls[w + 1] - z) < 0.01 && Math.hypot(walls[w + 2] - ring[j], walls[w + 3] - ring[j + 1]) < 0.01;
        }
        assert.ok(held, `${id}: the wall at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        n++;
      }
    }
    assert.ok(n > 0, id);
  }
});

// whether two segments cross
function crosses(ax, az, bx, bz, cx, cz, dx, dz) {
  const side = (px, pz, qx, qz, x, z) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  return side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0;
}
const ends = (car) => [0, 2].flatMap((k) => [car.x + Math.sin(car.yaw) * CARS[car.kind].offsets[k], car.z - Math.cos(car.yaw) * CARS[car.kind].offsets[k]]);

// The War Memorial is left out: it stands in a no-drive area, and no car gets to any wall of it (the last check).
for (const id of LANDMARKS.map((m) => m.id)) {
  test(`${id}: a car driven at any of its walls does not go through`, () => {
    const at = place(id);
    let reached = 0;
    const through = [];
    for (const kind of Object.keys(CARS)) {
      const spec = CARS[kind], back = spec.offsets[2] + spec.radius + 0.6;
      for (const ring of at.rings) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1];
          const length = Math.hypot(bx - ax, bz - az);
          if (length < 0.05) continue;
          for (const side of [1, -1]) {
            const nx = (side * (bz - az)) / length, nz = (-side * (bx - ax)) / length;
            const car = carAt(at, kind, (ax + bx) / 2 + nx * back, (az + bz) / 2 + nz * back, Math.atan2(-nx, nz));
            if (!clear(at, car)) continue;
            reached++;
            for (let n = 0; n < 150; n++) {
              stepCar(car, { throttle: car.u > 4 ? 0 : 1 }, 1 / 60, at.env);
              if (!crosses(...ends(car), ax, az, bx, bz)) continue;
              through.push(`${kind} at ${((ax + bx) / 2).toFixed(1)}, ${((az + bz) / 2).toFixed(1)}`);
              break;
            }
          }
        }
      }
    }
    assert.deepEqual(through.slice(0, 5), []);
    if (id === 'war-memorial') assert.equal(reached, 0);
    // the front of Burruss Hall stands behind its kept lawn: only the sides and the back are come to
    else if (id === 'burruss-hall') assert.ok(reached > 25, `only ${reached} walls come to`);
    else assert.ok(reached > 50, `only ${reached} walls come to`);
  });
}

// The thin ones: the porch columns of Squires (low, so that the camera looks past them) and the colonnade of the library.
for (const id of ['squires', 'newman-library']) {
  test(`${id}: a car does not pass through a column, met head on or off centre`, () => {
    const at = place(id);
    const columns = at.rings.filter((ring) => ring.length === 16); // eight corners
    assert.ok(columns.length >= 4, `${columns.length} columns`);
    let reached = 0;
    for (const ring of columns) {
      const cx = ring.filter((_, i) => !(i % 2)).reduce((s, v) => s + v, 0) / 8, cz = ring.filter((_, i) => i % 2).reduce((s, v) => s + v, 0) / 8;
      for (const kind of Object.keys(CARS)) {
        const { length, width } = CARS[kind];
        for (let k = 0; k < 8; k++) {
          for (const off of [-0.7, 0, 0.7]) {
            const yaw = (k * Math.PI) / 4, fx = Math.sin(yaw), fz = -Math.cos(yaw);
            const car = carAt(at, kind, cx - fx * 5 - fz * off, cz - fz * 5 + fx * off, yaw);
            if (!clear(at, car)) continue;
            reached++;
            for (let n = 0; n < 150; n++) {
              stepCar(car, { throttle: car.u > 4 ? 0 : 1 }, 1 / 60, at.env);
              const dx = cx - car.x, dz = cz - car.z, sx = Math.sin(car.yaw), sz = -Math.cos(car.yaw);
              const along = dx * sx + dz * sz, across = dz * sx - dx * sz;
              // the middle of a column is never well inside the body
              assert.ok(Math.abs(along) > length / 2 - 0.3 || Math.abs(across) > width / 2 - 0.45, `${kind} at ${cx.toFixed(1)}, ${cz.toFixed(1)}: ${along.toFixed(2)}, ${across.toFixed(2)}`);
            }
          }
        }
      }
    }
    assert.ok(reached > 10, `only ${reached} tries`);
  });
}

test('wherever a car can stand under a landmark\'s ceiling, it fits', () => {
  let under = 0;
  for (const at of places) {
    for (const { ring, y } of at.ceilings) {
      const xs = ring.filter((_, i) => !(i % 2)), zs = ring.filter((_, i) => i % 2);
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) {
        for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.5) {
          const car = carAt(at, 'pickup', x, z, 0);
          if (at.env.blocked(x, z, car.y, 0)) continue;
          const [px, pz] = push(at.env.solids(x, z, car.y), x, z, CARS.pickup.radius);
          if (Math.hypot(px - x, pz - z) > 1e-6) continue;
          under++;
          assert.ok(y - car.y > CARS.pickup.height + 0.2, `${at.id}: ${(y - car.y).toFixed(2)} m at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
  }
  assert.ok(under > 100, `${under} places`);
});

// The camera of a car that stands at a place: behind no wall of those it stops at, and under what is over it.
function lookAt(at, car, mode, aspect, turn = 0) {
  const camera = createDriveCamera(), deps = driveDeps(at.store, car), out = {};
  camera.update(out, car, { lookYaw: turn, lookPitch: 0 }, deps, { mode, aspect, dt: 1 / 60 });
  return { out, deps };
}
function wrong(at, car, { out, deps }, mode) {
  const found = [];
  const ceil = at.store.ceilingAt(out.x, out.z, car.y);
  if (ceil !== null && out.y > ceil - (mode === 'first' ? 0.1 : DRIVE_CAMERA.GAP - 0.01)) found.push(`${(out.y - ceil).toFixed(2)} m over the ceiling`);
  if (mode === 'third' && segmentHit(car.x, car.z, out.x, out.z, at.store.boomWallsNear(car.x, car.z, car.y)) !== null) found.push('behind a wall');
  if (out.y < deps.heightAt(out.x, out.z)) found.push('in the ground');
  return found.map((what) => `${car.kind} ${mode} at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}, ${car.yaw.toFixed(2)}: ${what}`);
}

// the carriageways of Alumni Mall under the bridge, each the way it is driven
const MALL = [
  [[224.9, -181.6], [240.3, -193.7], [248.4, -199.9], [256.6, -206.2], [266, -213.5]],
  [[261, -231], [250.6, -223.3], [239.1, -214.3], [230.1, -207.2], [221, -200]],
];

test('a car drives under Torgersen Bridge on both carriageways, and its camera stays under it', () => {
  const at = place('torgersen-bridge');
  for (const way of MALL) {
    for (const kind of Object.keys(CARS)) {
      for (const [mode, aspect] of [['third', 1.7], ['third', 0.46], ['first', 1.7]]) {
        const [[x0, z0], [x1, z1]] = way, car = carAt(at, kind, x0, z0, Math.atan2(x1 - x0, z0 - z1));
        const camera = createDriveCamera(), deps = driveDeps(at.store, car), out = {};
        const [lx, lz] = way[way.length - 1];
        let next = 1, n = 0, under = 0;
        const bad = [];
        for (; n < 900 && Math.hypot(lx - car.x, lz - car.z) > 4; n++) {
          if (next < way.length - 1 && Math.hypot(way[next][0] - car.x, way[next][1] - car.z) < 5) next++;
          let turn = Math.atan2(way[next][0] - car.x, car.z - way[next][1]) - car.yaw;
          turn = Math.atan2(Math.sin(turn), Math.cos(turn));
          stepCar(car, { throttle: car.u > 8 ? 0 : 1, steer: Math.max(-1, Math.min(1, turn * 3)) }, 1 / 60, at.env);
          assert.equal(car.blocked, null, `${kind} at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}`);
          camera.update(out, car, { lookYaw: 0, lookPitch: 0 }, deps, { mode, aspect, dt: 1 / 60 });
          if (at.store.ceilingAt(car.x, car.z, car.y) !== null) under++;
          bad.push(...wrong(at, car, { out, deps }, mode));
        }
        assert.ok(Math.hypot(lx - car.x, lz - car.z) <= 4, `${kind} got to ${car.x.toFixed(1)}, ${car.z.toFixed(1)}`);
        assert.ok(under > 30, `${under} updates under the bridge`);
        assert.deepEqual(bad.slice(0, 5), []);
      }
    }
  }
});

test('the camera of a car beside Torgersen Bridge or the library is behind no wall and over no ceiling', () => {
  for (const [id, middle, reach] of [['torgersen-bridge', [244.6, -208], 26], ['newman-library', [290, -110], 40]]) {
    const at = place(id);
    let stood = 0;
    const bad = [];
    for (let x = middle[0] - reach; x <= middle[0] + reach; x += 3) {
      for (let z = middle[1] - reach; z <= middle[1] + reach; z += 3) {
        for (let k = 0; k < 8; k++) {
          const car = carAt(at, k % 2 ? 'small' : 'pickup', x, z, (k * Math.PI) / 4);
          if (!clear(at, car)) continue;
          stood++;
          for (const [mode, aspect, turn] of [['third', 1.7, 0], ['third', 0.46, 1.2], ['first', 1.7, 1.2]]) bad.push(...wrong(at, car, lookAt(at, car, mode, aspect, turn), mode));
        }
      }
    }
    assert.ok(stood > 200, `${id}: ${stood} places`);
    assert.deepEqual(bad.slice(0, 8), [], `${id}: ${bad.length}`);
  }
});
