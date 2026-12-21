import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPose } from '../../src/player/camera.js';
import { createPlayer, PITCH_MIN, PITCH_MAX } from '../../src/player/player.js';
import { MOVE } from '../../src/shared/move.js';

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
