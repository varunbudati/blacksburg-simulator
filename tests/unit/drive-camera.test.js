import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDriveCamera, driveDeps, DRIVE_CAMERA as C } from '../../src/player/drive-camera.js';
import { CARS } from '../../src/shared/drive.js';
import { resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { nearCorner } from '../../src/player/camera.js';
import { handCar, handDrive } from './hand-drive.js';

const flat = { heightAt: () => 0, hit: () => null, clear: (x, z) => [x, z], ceilingAt: () => null };
const walls = (...sets) => {
  const list = sets.map((w) => Float32Array.from(w));
  return { ...flat, hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, list), clear: (x, z, r) => resolveCircle(x, z, r, list) };
};
const still = { lookYaw: 0, lookPitch: 0 };
const WIDE = 16 / 9, TALL = 9 / 16;
const KINDS = ['pickup', 'small'];

// Drives a camera: frame(car) moves it on by one frame and returns a copy of the pose.
function rig(deps = flat, { mode = 'third', aspect = WIDE, fps = 60 } = {}) {
  const camera = createDriveCamera(), out = {};
  return {
    camera,
    frame: (car, look = still) => ({ ...camera.update(out, car, look, deps, { mode, aspect, dt: 1 / fps }) }),
  };
}
const behind = (pose, car) => Math.hypot(pose.x - car.x, pose.z - car.z);
const moved = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('each car at its own distance and height in the open', () => {
  for (const kind of KINDS) {
    const { chase } = CARS[kind];
    for (const [aspect, back, up] of [[WIDE, chase.back, chase.up], [TALL, chase.portraitBack, chase.portraitUp]]) {
      const car = handCar(kind, { x: 5, y: 2, z: -3, yaw: 0 });
      const p = rig({ ...flat, heightAt: () => 2 }, { aspect }).frame(car);
      assert.ok(Math.abs(p.x - 5) < 1e-6 && Math.abs(p.z - (-3 + back)) < 1e-6, `${kind} ${aspect}: ${p.x}, ${p.z}`);
      assert.ok(Math.abs(p.y - (2 + up)) < 1e-6, `${kind} ${aspect}: y ${p.y}`);
      assert.ok(Math.abs(p.px - 5) < 1e-6 && Math.abs(p.pz - (-3 - C.AIM)) < 1e-6, 'aimed ahead');
      assert.equal(p.fov, aspect < 1 ? C.FOV_PORTRAIT : C.FOV);
    }
  }
});

test('it follows the car\'s heading round: east puts it west', () => {
  const car = handCar('small', { yaw: Math.PI / 2 });
  const p = rig().frame(car);
  assert.ok(Math.abs(p.x + CARS.small.chase.back) < 1e-6 && Math.abs(p.z) < 1e-6, `${p.x}, ${p.z}`);
});

// The cab or roof reaches no further forward than this from the middle of the car.
const ROOF_FRONT = 0.6;
test('the ground 8 m past the front bumper is seen over the car', () => {
  for (const kind of KINDS) {
    const { length, height } = CARS[kind];
    for (const aspect of [WIDE, TALL]) {
      const car = handCar(kind);
      const p = rig(flat, { aspect }).frame(car);
      const ground = -(length / 2 + 8); // north of the car is -z
      for (let z = ROOF_FRONT * -1; z <= length / 2; z += 0.1) {
        const y = p.y * ((z - ground) / (p.z - ground));
        assert.ok(y >= height, `${kind} ${aspect.toFixed(2)}: the line is ${y.toFixed(2)} high at ${z.toFixed(1)}`);
      }
      // and it is inside the picture
      const cam = new THREE.PerspectiveCamera(p.fov, aspect, 0.15, 100);
      cam.position.set(p.x, p.y, p.z); cam.lookAt(p.px, p.py, p.pz); cam.updateMatrixWorld();
      const seen = new THREE.Vector3(0, 0, ground).project(cam);
      assert.ok(Math.abs(seen.y) < 1 && seen.z < 1, `${kind}: ${seen.y}`);
    }
  }
});

test('the view widens with speed, and not on a tall screen', () => {
  const r = rig(), car = handCar('pickup');
  assert.equal(r.frame(car).fov, 58);
  car.u = 30;
  let p, last = 58;
  for (let i = 0; i < 240; i++) { p = r.frame(car); assert.ok(p.fov >= last - 1e-9 && p.fov - last < 0.6); last = p.fov; }
  assert.ok(Math.abs(p.fov - 68) < 0.05, `${p.fov}`);
  assert.equal(rig(flat, { aspect: TALL }).frame(car).fov, 72);
  assert.ok(nearCorner(68, WIDE) < C.GAP, 'the near plane stays inside the wall gap');
});

test('a wall pulls it in', () => {
  const car = handCar('pickup');
  for (const z of [6, 4, 2.6]) {
    const p = rig(walls([-20, z, 20, z])).frame(car);
    assert.ok(Math.abs(p.z - (z - C.GAP)) < 1e-5, `wall at ${z}: ${p.z}`);
    assert.ok(Math.abs(p.y - CARS.pickup.chase.up) < 1e-6, 'it keeps its height, so it is over the car');
  }
});

test('beside a wall it never comes nearer than the gap', () => {
  const car = handCar('pickup', { x: 0 });
  const r = rig(walls([1.0, -200, 1.0, 200]));
  for (let i = 0; i < 120; i++) {
    car.yaw = -0.5 * Math.sin(i / 20); // the tail swings out toward the wall
    car.z -= 0.2;
    const p = r.frame(car);
    assert.ok(1 - p.x >= C.GAP - 1e-6, `${1 - p.x} m from the wall`);
  }
});

test('a wall that comes round behind is met gradually, and left slowly', () => {
  // a wall end east of the car's tail: turning left swings the boom round into it
  const deps = walls([2, 3, 30, 3]);
  const r = rig(deps), car = handCar('pickup');
  let last = r.frame(car), largest = 0, nearest = Infinity;
  for (let i = 1; i <= 150; i++) {
    car.yaw = -Math.min(i / 60, 1) * 0.9;
    const p = r.frame(car);
    largest = Math.max(largest, moved(p, last));
    nearest = Math.min(nearest, behind(p, car));
    assert.equal(deps.hit(car.x, car.z, p.x, p.z), null, `frame ${i}: the wall is between`);
    last = p;
  }
  assert.ok(nearest < 4, `it did come in, to ${nearest}`);
  assert.ok(largest < 0.6, `${largest.toFixed(2)} m in a frame`);
  const pulled = behind(last, car);
  car.yaw = 0;
  let previous = pulled, out = 0;
  for (let i = 0; i < 240; i++) {
    const d = behind(r.frame(car), car);
    out = Math.max(out, d - previous);
    previous = d;
  }
  assert.ok(out < 0.2, `let out ${out.toFixed(2)} m in a frame`);
  assert.ok(Math.abs(previous - CARS.pickup.chase.back) < 0.05, `back to ${previous}`);
});

test('under a deck it stays under, and comes down and up without a jump', () => {
  // a deck over z -10 to 10, its underside at 3.2
  const deps = { ...flat, ceilingAt: (x, z) => (Math.abs(z) <= 10 ? 3.2 : null) };
  const r = rig(deps), car = handCar('pickup', { z: 35 });
  let last = null, largest = 0, inside = 0;
  for (let i = 0; i < 420; i++) {
    car.z -= 10 / 60; car.u = 10; // north, through it
    const p = r.frame(car);
    if (Math.abs(p.z) <= 10) { inside++; assert.ok(p.y <= 3.2 - C.GAP + 1e-6, `at ${p.z}: y ${p.y}`); }
    // the line from the camera to the car passes under the deck
    for (let k = 0; k <= 1; k += 0.02) {
      const z = car.z + (p.z - car.z) * k, y = 1 + (p.y - 1) * k;
      if (Math.abs(z) <= 9.7) assert.ok(y <= 3.2 - C.GAP + 0.05, `the deck is in the way at ${z}: ${y}`);
    }
    if (last) largest = Math.max(largest, Math.abs(p.y - last.y));
    last = p;
  }
  assert.ok(inside > 30, `${inside} frames under`);
  assert.ok(largest < 0.15, `${largest.toFixed(3)} m up or down in a frame`);
  assert.ok(Math.abs(last.y - CARS.pickup.chase.up) < 0.05, `up again: ${last.y}`);
});

test('it stays over the ground behind, on a bank too', () => {
  const g = (x, z) => Math.min(Math.max(z - 3, 0) * 0.9, 5);
  const p = rig({ ...flat, heightAt: g }).frame(handCar('small'));
  assert.ok(p.y >= g(p.x, p.z) + C.GAP - 1e-6, `${p.y}`);
  // the line down to the car clears the bank
  for (let k = 0.1; k <= 1; k += 0.05) assert.ok(1 + (p.y - 1) * k >= g(0, p.z * k), `at ${p.z * k}`);
});

test('the mouse looks round, and it returns behind after 1.5 s', () => {
  const r = rig(), car = handCar('pickup');
  r.frame(car);
  const turned = r.frame(car, { lookYaw: 1.2, lookPitch: 0 });
  assert.ok(turned.x < -5, `looking right puts it to the left: ${turned.x}`);
  let p;
  for (let i = 0; i < 89; i++) p = r.frame(car);
  assert.ok(Math.abs(p.x - turned.x) < 1e-6, 'held for 1.5 s');
  for (let i = 0; i < 180; i++) p = r.frame(car);
  assert.ok(Math.abs(p.x) < 0.02 && Math.abs(p.z - 7) < 0.02, `back behind: ${p.x}, ${p.z}`);
});

test('reset snaps behind and forgets the look', () => {
  const r = rig(), car = handCar('pickup');
  r.frame(car); r.frame(car, { lookYaw: 2, lookPitch: -0.3 });
  Object.assign(car, { x: 100, z: 50, yaw: Math.PI });
  r.camera.reset();
  const p = r.frame(car);
  assert.ok(Math.abs(p.x - 100) < 1e-6 && Math.abs(p.z - 43) < 1e-6 && Math.abs(p.y - 3.5) < 1e-6, `${p.x}, ${p.y}, ${p.z}`);
});

test('the same at 30 and 60 frames a second', () => {
  const deps = { ...walls([8, -80, 8, 20]), ceilingAt: (x, z) => (z < -40 && z > -55 ? 3.4 : null) };
  const run = (fps) => {
    const r = rig(deps, { fps }), car = handCar('pickup'), poses = [];
    for (let i = 0; i <= 6 * fps; i++) {
      const t = i / fps;
      car.u = 8; car.yaw = t < 2 ? 0 : t < 3 ? (t - 2) * 0.3 : t < 4 ? 0.3 - (t - 3) * 0.3 : 0;
      car.x = t < 2 ? 0 : t < 4 ? Math.min(t - 2, 4 - t) * 2 : 0;
      car.z = -8 * t;
      const p = r.frame(car, i === fps ? { lookYaw: 0.5, lookPitch: 0 } : still);
      if (i % (fps / 2) === 0) poses.push(p);
    }
    return poses;
  };
  const a = run(30), b = run(60);
  for (let i = 0; i < a.length; i++) {
    assert.ok(moved(a[i], b[i]) < 0.15, `at ${i / 2} s: ${moved(a[i], b[i]).toFixed(3)} m apart`);
    assert.ok(Math.abs(a[i].fov - b[i].fov) < 0.2);
  }
});

test('the driver sits in the left seat and looks no further than 100 degrees round', () => {
  for (const kind of KINDS) {
    const { eye } = CARS[kind];
    const car = handCar(kind, { x: 3, y: 1, z: 4, yaw: Math.PI / 2 }); // facing east: left is north
    const r = rig(flat, { mode: 'first' });
    const p = r.frame(car);
    assert.ok(Math.abs(p.x - (3 + eye.forward)) < 1e-6 && Math.abs(p.z - (4 + eye.right)) < 1e-6 && Math.abs(p.y - (1 + eye.up)) < 1e-6, `${p.x} ${p.y} ${p.z}`);
    assert.ok(Math.abs(p.px - p.x - 1) < 1e-6 && Math.abs(p.pz - p.z) < 1e-6, 'looks ahead');
    for (const sign of [1, -1]) {
      r.camera.reset(); r.frame(car);
      const q = r.frame(car, { lookYaw: 3 * sign, lookPitch: 0 });
      const turned = Math.atan2(q.px - q.x, -(q.pz - q.z)) - car.yaw, round = Math.atan2(Math.sin(turned), Math.cos(turned));
      assert.ok(Math.abs(round - sign * (100 * Math.PI) / 180) < 1e-6, `${round}`);
    }
  }
});

test('the driver\'s eye moves with the body: nose up raises a forward eye, the right side up lowers the left seat', () => {
  const at = (over) => rig(flat, { mode: 'first' }).frame(handCar('pickup', over));
  const level = at({});
  const nose = at({ pitch: 0.2 }), side = at({ roll: 0.2 });
  assert.ok(nose.py - nose.y > 0.19, 'looks up the slope');
  assert.ok(side.y < level.y - 0.05, `${side.y} against ${level.y}`);
});

test('driveDeps: walls, ground and ceiling are asked for at the car\'s height', () => {
  const asked = [];
  const { surface, rails } = handDrive();
  const store = {
    heightAt: () => 0, surfacesNear: () => [surface],
    boomWallsNear: (x, z, y) => { asked.push(y); return rails.filter((r) => y >= r.y0 && y <= r.y1).map((r) => r.walls); },
    ceilingAt: (x, z, y) => { asked.push(y); return 5; },
  };
  const car = handCar('pickup', { x: 40 }), deps = driveDeps(store, car);
  assert.equal(deps.heightAt(40, 0), 0, 'under the bridge the ground is the street');
  assert.equal(deps.ceilingAt(40, 0), 5);
  car.y = 6;
  assert.ok(Math.abs(deps.heightAt(40, 0) - 6) < 1e-6, 'on it, the deck');
  assert.ok(deps.hit(40, 0, 50, 0) !== null, 'the parapet');
  const [x] = deps.clear(43.7, 0, 0.3);
  assert.ok(x < 43.7);
  assert.deepEqual(asked, [0, 6, 6]);
});

test('driveDeps puts the camera beside a trunk, not in it', () => {
  const store = { heightAt: () => 0, surfacesNear: () => [], boomWallsNear: () => [], trunksNear: () => [Float32Array.of(5, 0, 0.4)] };
  const [x, z] = driveDeps(store, handCar('small')).clear(5.1, 0, 0.3);
  assert.ok(Math.hypot(x - 5, z) >= 0.7 - 1e-6, `at ${x}, ${z}`);
});

test('driveDeps keeps up with walls that arrive and a car that moves on', () => {
  let sets = [];
  const car = handCar('small');
  const deps = driveDeps({ heightAt: () => 0, surfacesNear: () => [], boomWallsNear: () => sets, ceilingAt: () => null }, car);
  assert.equal(deps.hit(0, 0, 0, 10), null);
  sets = [Float32Array.of(-1, 5, 1, 5)]; // its tile arrives
  assert.ok(Math.abs(deps.hit(0, 0, 0, 10) - 0.5) < 1e-6);
  sets = [sets[0], Float32Array.of(-1, 105, 1, 105)];
  assert.equal(deps.hit(0, 100, 0, 110), null, 'too far from the car to be looked at');
  car.z = 100;
  assert.ok(Math.abs(deps.hit(0, 100, 0, 110) - 0.5) < 1e-6);
});

test('driveDeps: a deck just over the car is not the ground beside it, a road climbing behind it is', () => {
  // west of x = -1 a deck 2 m up; behind the car (z > 0) the road climbs 22%
  const surface = { heightAt: (x, z, maxY = Infinity) => { const h = x < -1 ? 2 : Math.max(z, 0) * 0.22; return h <= maxY ? h : -Infinity; } };
  const car = handCar('pickup');
  const deps = driveDeps({ heightAt: () => 0, surfacesNear: () => [surface], boomWallsNear: () => [], ceilingAt: () => null }, car);
  assert.equal(deps.heightAt(-3, 0), 0, 'the deck, not climbed to from the car');
  assert.ok(Math.abs(deps.heightAt(0, 12) - 2.64) < 1e-9, `the ramp: ${deps.heightAt(0, 12)}`);
});

test('beside a deck just over the car the camera stays down', () => {
  const surface = { heightAt: (x, z, maxY = Infinity) => (z > 4 && 2 <= maxY ? 2 : -Infinity) };
  const car = handCar('pickup');
  const deps = driveDeps({ heightAt: () => 0, surfacesNear: () => [surface], boomWallsNear: () => [], ceilingAt: (x, z) => (z > 4 ? 1 : null) }, car);
  const out = createDriveCamera().update({}, car, { lookYaw: 0, lookPitch: 0 }, deps, { aspect: 16 / 9, dt: 1 / 60 });
  assert.ok(out.y < 1.5, out.y);
});

test('on a short touch screen the driver looks a little higher', () => {
  const car = handCar('pickup'), rise = (short) => {
    const p = createDriveCamera().update({}, car, still, flat, { mode: 'first', aspect: 844 / 390, dt: 1 / 60, short });
    return Math.atan2(p.py - p.y, Math.hypot(p.px - p.x, p.pz - p.z));
  };
  assert.ok(Math.abs(rise(true) - rise(false) - C.SHORT_LIFT) < 1e-9, `${rise(true)}`);
});
