import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPose, createRig, nearCorner, CAMERA } from '../../src/player/camera.js';
import { createPlayer, PITCH_MIN, PITCH_MAX } from '../../src/player/player.js';
import { MOVE } from '../../src/shared/move.js';
import { resolveCircle, segmentHit } from '../../src/shared/collide.js';

const flat = { heightAt: () => 0, hit: () => null, ceilingAt: () => null };
const state = { x: 0, y: 0, z: 0 };
const pose = {};

test('boom pulls in', () => {
  // viewYaw 0 looks north, so the camera sits south of the player (+z). The wall is 2 m behind the pivot.
  const hit = (ax, az, bx, bz) => (az < 2 && bz > 2 ? (2 - az) / (bz - az) : null);
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, { ...flat, hit });
  const d = Math.hypot(pose.x - 0, pose.y - MOVE.EYE, pose.z - 0);
  assert.ok(Math.abs(d - 1.8) < 0.01, `${d} m from the pivot`);
});

test('boom is the full distance in the open', () => {
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, flat);
  assert.ok(Math.abs(Math.hypot(pose.x, pose.y - MOVE.EYE, pose.z) - 4.5) < 1e-9);
});

test('camera stays under a passage ceiling', () => {
  cameraPose(pose, state, { yaw: 0, pitch: -1.2 }, { ...flat, ceilingAt: () => 3 });
  assert.ok(pose.y <= 3 - 0.3 + 1e-9, `y ${pose.y}`);
  assert.ok(pose.y >= 0.3 - 1e-9, `y ${pose.y}`);
});

test('the ground rule wins over the ceiling rule', () => {
  cameraPose(pose, state, { yaw: 0, pitch: -1.2 }, { ...flat, ceilingAt: () => 0.5 });
  assert.ok(Math.abs(pose.y - 0.3) < 1e-9, `y ${pose.y}`);
});

test('the lower of the camera and player ceilings applies', () => {
  const at = (x, z) => (z > 1 ? 2.5 : 4);
  cameraPose(pose, state, { yaw: 0, pitch: -1.2 }, { ...flat, ceilingAt: at });
  assert.ok(pose.y <= 2.2 + 1e-9, `y ${pose.y}`);
});

test('the camera is never on its pivot', () => {
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, { ...flat, hit: () => 0 });
  assert.ok(Math.hypot(pose.x, pose.y - MOVE.EYE, pose.z) < 0.05, 'the boom is pulled in to nothing');
  const look = [pose.px - pose.x, pose.py - pose.y, pose.pz - pose.z];
  assert.ok(Math.abs(Math.hypot(...look) - 1) < 1e-9, 'it has a point to look at');
  assert.ok(look[2] < -0.99, 'north: the way the player looks');
});

test('first person: the pose is the player\'s position plus EYE in height, looking along the view', () => {
  const st = { x: 3, y: 5, z: -7 };
  cameraPose(pose, st, { yaw: 0.7, pitch: 0.2 }, { ...flat, hit: () => 0, ceilingAt: () => 100 }, 'first');
  assert.ok(Math.abs(pose.x - 3) < 1e-9 && Math.abs(pose.z + 7) < 1e-9, `${pose.x}, ${pose.z}`);
  assert.ok(Math.abs(pose.y - (5 + MOVE.EYE)) < 1e-9, `y ${pose.y}`);
  const look = [pose.px - pose.x, pose.py - pose.y, pose.pz - pose.z];
  assert.ok(Math.abs(look[0] - Math.sin(0.7) * Math.cos(0.2)) < 1e-9 && Math.abs(look[1] - Math.sin(0.2)) < 1e-9);
  assert.ok(Math.abs(look[2] + Math.cos(0.7) * Math.cos(0.2)) < 1e-9);
});

test('third person: with no hit the pose is 4.5 m from the EYE-high point, away from the view direction', () => {
  const st = { x: 1, y: 2, z: 3 };
  cameraPose(pose, st, { yaw: Math.PI / 2, pitch: 0 }, flat, 'third'); // looks east, so the camera is west of the player
  assert.ok(Math.abs(pose.px - 1) < 1e-9 && Math.abs(pose.py - (2 + MOVE.EYE)) < 1e-9 && Math.abs(pose.pz - 3) < 1e-9, 'pivot');
  assert.ok(Math.abs(Math.hypot(pose.x - 1, pose.y - (2 + MOVE.EYE), pose.z - 3) - 4.5) < 1e-9);
  assert.ok(pose.x < 1 - 4.4, `x ${pose.x}`);
  cameraPose(pose, st, { yaw: Math.PI / 2, pitch: 0 }, flat); // third is the default
  assert.ok(Math.abs(pose.x - (1 - 4.5)) < 1e-9);
});

test('pulls in: a wall 2 m behind puts the pose 1.8 m from the pivot', () => {
  const hit = (ax, az, bx, bz) => (az < 2 && bz > 2 ? (2 - az) / (bz - az) : null);
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, { ...flat, hit }, 'third');
  assert.ok(Math.abs(Math.hypot(pose.x, pose.y - MOVE.EYE, pose.z) - 1.8) < 0.01);
});

test('pitch is limited to -1.2 and 0.9', () => {
  const env = { heightAt: () => 0, resolve: (x, z) => [x, z], worldBounds: { minX: -9, maxX: 9, minZ: -9, maxZ: 9 } };
  const player = createPlayer({ env });
  player.setView(0, -5);
  assert.equal(player.view.pitch, -1.2);
  player.setView(0, 5);
  assert.equal(player.view.pitch, 0.9);
  assert.equal(PITCH_MIN, -1.2);
  assert.equal(PITCH_MAX, 0.9);
});

test('no see-through: the near plane\'s corner is closer than 0.3 m, so a wall at contact (0.35 m) is never cut', () => {
  for (const [name, fov, aspect] of [['16:9', 55, 16 / 9], ['21:9', 55, 21 / 9], ['9:16 portrait', 72, 9 / 16]]) {
    const r = nearCorner(fov, aspect);
    assert.ok(r < 0.3, `${name}: ${r.toFixed(3)} m`);
    assert.ok(r < MOVE.RADIUS);
  }
  assert.equal(CAMERA.NEAR, 0.15);
});

test('no see-through: at a grazing angle to a wall the boom ends at least 0.3 m from it', () => {
  const walls = [new Float32Array([1, -50, 1, 50])]; // a wall along z at x = 1, east of the player
  const deps = {
    ...flat,
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, walls),
    clear: (x, z, r) => resolveCircle(x, z, r, walls),
  };
  const st = { x: 0.65, y: 0, z: 0 }; // standing at contact
  for (const yaw of [-0.1, -0.2, -0.4, -0.8]) { // looks north, a little west: the boom swings back toward the wall
    cameraPose(pose, st, { yaw, pitch: 0 }, deps, 'third');
    assert.ok(1 - pose.x >= 0.3 - 1e-6, `yaw ${yaw}: ${1 - pose.x} m from the wall`);
  }
  // without the push-out it ends closer than the gap
  cameraPose(pose, st, { yaw: -0.4, pitch: 0 }, { ...deps, clear: undefined }, 'third');
  assert.ok(1 - pose.x < 0.3, 'the pull-in alone leaves it close');
});

test('the toggle flips once per press, even when the flag stays on', () => {
  const rig = createRig();
  assert.equal(rig.mode, 'third');
  assert.equal(rig.step(true), true);
  assert.equal(rig.mode, 'first');
  for (let i = 0; i < 5; i++) assert.equal(rig.step(true), false); // held
  assert.equal(rig.mode, 'first');
  assert.equal(rig.step(false), false);
  assert.equal(rig.step(true), true);
  assert.equal(rig.mode, 'third');
});

test('two presses on consecutive frames give two flips', () => {
  const rig = createRig();
  rig.press();
  assert.equal(rig.mode, 'first');
  rig.press(); // the very next frame
  assert.equal(rig.mode, 'third');
  rig.press(); rig.press(); rig.press();
  assert.equal(rig.mode, 'first');
});

// ---- low walls: waist-high, seen over rather than pulled in from. The camera looks up, so it wants to be near the ground.
const wall = (x0, x1, z0, z1, top) => Object.assign([x0, z0, x1, z0, x1, z1, x0, z1], { low: true, top });
const lookingUp = { yaw: 0, pitch: 0.9 }; // the camera drops behind, to the south; its boom is 2.8 m long on the ground
const withWall = (...walls) => ({ ...flat, low: () => walls });

test('low wall: a boom that crosses it keeps the camera 0.3 m over its top', () => {
  cameraPose(pose, state, lookingUp, flat);
  assert.ok(Math.abs(pose.y - 0.3) < 1e-9, `without the wall ${pose.y}`);
  cameraPose(pose, state, lookingUp, withWall(wall(-1, 1, 1.2, 1.7, 1.1)));
  assert.ok(Math.abs(pose.y - 1.4) < 1e-9, `y ${pose.y}`);
});

test('low wall: a boom that ends over it, or within 0.3 m of it, does too', () => {
  for (const z0 of [2.6, 3.05]) {
    cameraPose(pose, state, lookingUp, withWall(wall(-1, 1, z0, z0 + 0.5, 1.1)));
    assert.ok(Math.abs(pose.y - 1.4) < 1e-9, `wall from z ${z0}: y ${pose.y}`);
  }
});

test('low wall: neither crossed nor near, or with the boom leading away from it, changes nothing', () => {
  for (const w of [wall(5, 6, 1.2, 1.7, 1.1), wall(-1, 1, -0.85, -0.35, 1.1), wall(0.35, 0.85, -3, 0.2, 1.1)]) {
    cameraPose(pose, state, lookingUp, withWall(w));
    assert.ok(Math.abs(pose.y - 0.3) < 1e-9, `wall ${w}: y ${pose.y}`);
  }
});

test('low wall: the lift comes in by degrees as the boom nears it', () => {
  const at = gap => { cameraPose(pose, state, lookingUp, withWall(wall(gap, gap + 1, 1.2, 1.7, 1.1))); return pose.y; };
  let last = at(2);
  assert.ok(Math.abs(last - 0.3) < 1e-9);
  for (let gap = 2; gap >= 0; gap -= 0.05) {
    const y = at(gap);
    assert.ok(y >= last - 1e-9 && y - last < 0.08, `at ${gap}: ${last} to ${y}`);
    last = y;
  }
  assert.ok(Math.abs(last - 1.4) < 1e-9);
});

test('low wall: a passage ceiling wins over it', () => {
  cameraPose(pose, state, lookingUp, { ...withWall(wall(-1, 1, 1.2, 1.7, 1.1)), ceilingAt: () => 1.5 });
  assert.ok(Math.abs(pose.y - 1.2) < 1e-9, `y ${pose.y}`);
});

// A car 1.9 m high, lengthwise behind a player who looks north: its near end `gap` metres behind him.
const carBehind = (gap, x = 0) => ({ x, z: gap + 2.6, yaw: 0, halfLength: 2.6, halfWidth: 1, roof: 1.9 });
const withCars = (...cars) => ({ ...flat, cars: () => cars });
// the height of the line from the camera to the pivot, `z` metres behind the pivot
const sight = (z) => MOVE.EYE + ((pose.y - MOVE.EYE) * z) / pose.z;

test('the boom stops in front of a car behind the player', () => {
  for (const gap of [2.5, 3, 4]) {
    cameraPose(pose, state, { yaw: 0, pitch: 0 }, withCars(carBehind(gap)));
    assert.ok(pose.z <= gap - CAMERA.WALL_GAP + 1e-9, `gap ${gap}: camera ${pose.z} m back`);
    assert.ok(Math.abs(pose.y - MOVE.EYE) < 1e-9, `gap ${gap}: at ${pose.y}`);
  }
});

test('with his back to a car the camera is over it and sees him past its roof', () => {
  for (const gap of [0.35, 0.8, 1.5]) {
    cameraPose(pose, state, { yaw: 0, pitch: 0 }, withCars(carBehind(gap)));
    assert.ok(pose.z >= 1.5 && pose.z <= 1.6 + 1e-9, `gap ${gap}: camera ${pose.z} m back`);
    assert.ok(pose.y > 1.9 + CAMERA.MIN_CLEARANCE - 1e-9, `gap ${gap}: over the roof, not at ${pose.y}`);
    assert.ok(sight(gap) > 1.9, `gap ${gap}: the line to the head is ${sight(gap)} m up at the car`);
    assert.ok(pose.y <= state.y + CAMERA.CAR_TOP + 1e-9, `gap ${gap}: at ${pose.y}`);
  }
});

test('the camera comes over a car by degrees, and a ceiling holds it down', () => {
  let last = null;
  for (let gap = 0.35; gap <= 6; gap += 0.01) {
    cameraPose(pose, state, { yaw: 0, pitch: 0 }, withCars(carBehind(gap)));
    if (last) assert.ok(Math.hypot(pose.y - last[0], pose.z - last[1]) < 0.15, `a jump at gap ${gap}`);
    last = [pose.y, pose.z];
  }
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, { ...withCars(carBehind(0.5)), ceilingAt: () => 2.8 });
  assert.ok(pose.y <= 2.8 - CAMERA.MIN_CLEARANCE + 1e-9, `${pose.y}`);
});

test('a car beside the boom, or under a view from high up, is left alone', () => {
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, withCars(carBehind(2, 1.5)));
  assert.ok(Math.abs(pose.z - CAMERA.DISTANCE) < 1e-9 && Math.abs(pose.y - MOVE.EYE) < 1e-9, `${pose.y}, ${pose.z}`);
  const low = { ...carBehind(2.5), roof: 0.5 };
  cameraPose(pose, state, { yaw: 0, pitch: -0.9 }, withCars(low));
  assert.ok(Math.abs(Math.hypot(pose.y - MOVE.EYE, pose.z) - CAMERA.DISTANCE) < 1e-9, `${pose.y}, ${pose.z}`);
});
