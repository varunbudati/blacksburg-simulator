// The edge of kept ground beside a street is a smooth rail: a car that meets it at a slant runs on along it, a corner of
// a lay-by leads it round, and only a car that heads at it is braked and stopped. No part of a car is ever over such
// ground off the carriageway. Tried on the shipped map, round the loop of Drillfield Drive and the streets by it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippedWorld, config } from './shipped-world.js';
import { atKeys, loopLine } from './loop-drive.js';
import { driveEnv } from '../../src/world/drive-env.js';
import { createCar, stepCar, CARS, DRIVE } from '../../src/shared/drive.js';
import { createVehicles } from '../../src/vehicles.js';
import { makeGrid } from '../../src/shared/car-walls.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { bodyCount, bodyOver } from '../../src/shared/nodrive.js';

const { store } = shippedWorld(0, 0, 2);
const env = driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround });
const line = loopLine(store);
const WALK = 1.4; // m/s
const at = (i) => line[((i % line.length) + line.length) % line.length];

// a car on the loop at its metre i, `off` m to the right of the middle, heading along it
function onLoop(kind, i, off, u = 0) {
  const a = at(i), b = at(i + 2), yaw = Math.atan2(b[0] - a[0], a[1] - b[1]);
  const x = a[0] + Math.cos(yaw) * off, z = a[1] + Math.sin(yaw) * off;
  const car = createCar(kind, x, env.ground(x, z, Infinity).h, z, yaw);
  car.u = u;
  return car;
}

// Drives from metre `from` to metre `to` by the keys and tells how it went.
function drive(kind, side, mph, from = 0, to = line.length) {
  const car = onLoop(kind, from, side * (2.4 - CARS[kind].width / 2) * 0.6);
  const keys = atKeys(car, line, { side, mph, from });
  let t = 0, slow = 0, slowest = 0, where = null, over = 0, said = 0, held = 0, short = 0, stall = 0;
  while (keys.at() < to && t < 600 && slow < 8) {
    const x = car.x, z = car.z, u = Math.abs(car.u);
    stepCar(car, keys(1 / 60), 1 / 60, env);
    t += 1 / 60;
    // frames in a row in which a car at speed covers far less ground than its speed says
    short = u > 5 && Math.hypot(car.x - x, car.z - z) < 0.6 * u / 60 ? short + 1 : 0;
    stall = Math.max(stall, short);
    held = car.blocked === 'keep' ? held + 1 / 60 : 0;
    if (held > 0.25 && held <= 0.25 + 1 / 60) said++; // as vehicles.js speaks of it
    if (env.over(car.x, car.z, car.yaw, car.gy, CARS[kind])) over++;
    if (t > 4 && Math.abs(car.u) < WALK) slow += 1 / 60; else slow = 0; // 4 s to get going
    if (slow > slowest) { slowest = slow; where = `${car.x.toFixed(1)}, ${car.z.toFixed(1)}`; }
  }
  return { car, reached: keys.at(), slowest, where, over, said, stall };
}

for (const kind of Object.keys(CARS)) {
  for (const [side, edge] of [[1, 'right edge'], [-1, 'left edge']]) {
    test(`the ${kind} goes round the lawn by keys, hugging the ${edge}, at 15, 25 and 35 mph, and is never held`, () => {
      for (const mph of [15, 25, 35]) {
        const r = drive(kind, side, mph), name = `${kind}, ${edge}, ${mph} mph`;
        assert.ok(r.reached >= line.length, `${name}: got to ${r.reached} of ${line.length} m`);
        assert.ok(r.slowest <= 1, `${name}: ${r.slowest.toFixed(1)} s under walking pace at ${r.where}`);
        assert.equal(r.over, 0, `${name}: over kept ground`);
        assert.equal(r.said, 0, `${name}: told of closed ground`);
      }
    });
  }
}

test('at the corner of the lay-by a car that hugs the edge is led round it', () => {
  for (const kind of Object.keys(CARS)) {
    for (const mph of [10, 20, 30]) {
      for (const side of [1, 1.4]) { // on the edge, and a little over it
        const r = drive(kind, side, mph, 20, 110);
        assert.ok(r.reached >= 110 && r.slowest <= 1 && r.over === 0 && r.said === 0,
          `${kind}, ${mph} mph, side ${side}: at ${r.reached} m, ${r.slowest.toFixed(1)} s slow at ${r.where}, said ${r.said}`);
      }
    }
  }
});

test('a car that meets the lay-by at 35 mph runs round it without a hitch', () => {
  for (const kind of Object.keys(CARS)) {
    for (const side of [1, -1]) {
      const r = drive(kind, side, 35, 0, 120);
      assert.ok(r.stall <= 3, `${kind}, side ${side}: ${r.stall} frames all but still`);
    }
  }
});

test('led round a corner a car is braked, and moved aside no faster than its speed allows', () => {
  // a block of kept ground ahead that takes the eastern metre of the car's way, its face square to it
  for (const [kind, { width, length }] of Object.entries(CARS)) {
    const edge = width / 2 - 1, block = [[edge, -60, edge + 20, -60, edge + 20, -30, edge, -30]];
    const env = {
      ...bare,
      blocked: () => null,
      over: (x, z, yaw, y, car) => bodyOver(x, z, yaw, ...size(car), block, () => false),
      overBy: (x, z, yaw, y, car) => bodyCount(x, z, yaw, ...size(car), block, () => false),
    };
    const v = 13.4, car = createCar(kind, 0, 0, -30 + length / 2 + 1, 0);
    car.u = v;
    let least = v, aside = 0;
    for (let f = 0; f < 240 && car.z > -36; f++) {
      const x = car.x, u = car.u;
      stepCar(car, { throttle: 1 }, DRIVE.step, env);
      least = Math.min(least, car.u);
      aside = Math.max(aside, Math.abs(car.x - x) / (Math.max(DRIVE.leadRate, DRIVE.leadShare * u) * DRIVE.step));
    }
    assert.ok(car.z <= -36, `${kind}: got to z = ${car.z}`);
    assert.ok(car.x < -0.9, `${kind}: led to x = ${car.x}`);
    assert.ok(least < v - 0.4, `${kind}: not under ${least.toFixed(2)} m/s while led`);
    assert.ok(aside < 1.01, `${kind}: a step aside ${aside.toFixed(2)} times what its speed allows`);
  }
});

// A flat lawn north of z = -20, with nothing else about.
const bare = {
  ground: () => ({ h: 0, paved: true }),
  solids: ((grid) => () => grid)(makeGrid([])),
  blocked: (x, z, y, r) => (z - r < -20 ? 'keep' : null),
};
const north = [[-200, -200, 4000, -200, 4000, -20, -200, -20]];
const size = ({ length, width }) => [length / 2 - 0.005, width / 2 - 0.005];
const open = {
  ...bare,
  over: (x, z, yaw, y, car) => bodyOver(x, z, yaw, ...size(car), north, () => false),
  overBy: (x, z, yaw, y, car) => bodyCount(x, z, yaw, ...size(car), north, () => false),
};
function meet(kind, angle, mph, input = { throttle: 1 }) {
  // heading east, turned `angle` toward the north, where the lawn is
  const v = mph / 2.23694, far = angle > 1 ? (v * v) / 8 + 15 : 12; // head-on, with room to stop from there
  const car = createCar(kind, 0, 0, far - 20, Math.PI / 2 - angle);
  car.u = v;
  let hardest = 0, was = car.u, held = 0, said = 0, least = Infinity, nearest = 0;
  for (let f = 0; f < 60 * 20; f++) {
    stepCar(car, input, 1 / 60, open);
    hardest = Math.max(hardest, (was - car.u) * 60);
    was = car.u;
    held = car.blocked === 'keep' ? held + 1 / 60 : 0;
    if (held > 0.25 && held <= 0.25 + 1 / 60) said++;
    least = Math.min(least, car.u);
    const { length, width } = CARS[kind], s = Math.abs(Math.sin(car.yaw)), c = Math.abs(Math.cos(car.yaw));
    nearest = Math.min(nearest, car.z - (c * length) / 2 - (s * width) / 2 + 20);
  }
  return { car, hardest, said, least, nearest };
}

test('a car that comes against the edge at a slant runs on along it, its nose turned to it, and nothing is said', () => {
  for (const kind of Object.keys(CARS)) {
    for (const degrees of [5, 15, 30, 45]) {
      for (const mph of [8, 25]) {
        const angle = (degrees * Math.PI) / 180, r = meet(kind, angle, mph), name = `${kind} at ${degrees} degrees, ${mph} mph`;
        assert.ok(r.least > Math.min(WALK, mph / 2.23694 * 0.5), `${name}: down to ${r.least.toFixed(1)} m/s`);
        assert.ok(r.car.x > 30 && r.car.u > 5, `${name}: at ${r.car.x.toFixed(0)}, ${r.car.u.toFixed(1)} m/s`);
        assert.ok(Math.abs(r.car.yaw - Math.PI / 2) < 0.1, `${name}: nose at ${r.car.yaw.toFixed(2)}`);
        assert.ok(r.nearest > -0.02, `${name}: ${r.nearest.toFixed(2)} m into the lawn`);
        assert.equal(r.said, 0, name);
      }
    }
  }
});

test('a car that heads straight at the edge is braked softly, stopped, and told why', () => {
  for (const kind of Object.keys(CARS)) {
    for (const degrees of [90, 80, 75]) {
      for (const mph of [8, 25, 50]) {
        const r = meet(kind, (degrees * Math.PI) / 180, mph), name = `${kind} at ${degrees} degrees, ${mph} mph`;
        assert.ok(Math.abs(r.car.u) < 0.3, `${name}: ${r.car.u.toFixed(1)} m/s at the end`);
        assert.ok(r.nearest > -0.02, `${name}: ${r.nearest.toFixed(2)} m into the lawn`);
        assert.ok(r.said >= 1, `${name}: nothing said`);
        if (degrees === 90) assert.ok(r.hardest < DRIVE.softBrake + 0.2, `${name}: ${r.hardest.toFixed(1)} m/s2`);
      }
    }
  }
});

test('whatever is pressed, at any frame length, with tiles coming and going, no part of a car goes onto kept ground', () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const player = { state: { x: 0, y: 0, z: 0 }, ride(c) { this.state = { x: c.x, y: c.y, z: c.z }; }, place() {}, setView() {} };
  let frames = 0;
  for (let run = 0; run < 40; run++) {
    const vehicles = createVehicles({ store, config, player, say() {} });
    const kind = run % 2 ? 'small' : 'pickup';
    let set = false;
    for (let k = 0; k < 60 && !set; k++) {
      const i = Math.floor(rnd() * line.length), [x, z] = at(i);
      set = vehicles.put(kind, x + rnd() * 3 - 1.5, z + rnd() * 3 - 1.5, rnd() * 2 * Math.PI);
    }
    if (!set) continue;
    vehicles.enter(kind);
    let input = { moveZ: 1, moveX: 0 }, gone = null;
    const hz = [120, 60, 30, 8][run % 4];
    for (let f = 0; f < 20 * hz; f++) {
      if (f % Math.ceil(hz / 3) === 0) {
        const r = rnd(), q = rnd();
        input = { moveZ: r < 0.55 ? 1 : r < 0.9 ? -1 : 0, moveX: q < 0.35 ? 1 : q < 0.7 ? -1 : rnd() * 2 - 1, handbrake: rnd() < 0.15 };
        if (rnd() < 0.02) input.resetCount = 1;
        if (rnd() < 0.08) {
          if (gone) { store.addTile(gone.key, gone); gone = null; }
          else {
            const car = vehicles.active, tx = Math.floor(car.x / 256), tz = Math.floor(car.z / 256);
            const key = tileKey(tx + Math.floor(rnd() * 3) - 1, tz + Math.floor(rnd() * 3) - 1);
            if (key !== tileKey(tx, tz) && store.tile(key)) { gone = store.tile(key); store.removeTile(key); }
          }
        }
      }
      vehicles.frame(input, 1 / hz, null);
      input.resetCount = 0;
      const car = vehicles.active;
      assert.ok(Number.isFinite(car.x + car.z + car.yaw), `run ${run}`);
      if (++frames % 3 === 0) {
        assert.ok(!env.over(car.x, car.z, car.yaw, car.gy, CARS[kind]), `run ${run}: ${kind} at ${car.x}, ${car.z}, ${car.yaw}`);
      }
    }
    if (gone) store.addTile(gone.key, gone);
  }
  assert.ok(frames > 20_000, `${frames} frames`);
});
