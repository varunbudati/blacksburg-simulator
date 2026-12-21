import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPose } from '../../src/player/camera.js';

const flat = { heightAt: () => 0, hit: () => null, ceilingAt: () => null };
const state = { x: 0, y: 0, z: 0 };
const pose = {};

test('boom pulls in', () => {
  // viewYaw 0 looks north, so the camera sits south of the player (+z). The wall is 2 m behind the pivot.
  const hit = (ax, az, bx, bz) => (az < 2 && bz > 2 ? (2 - az) / (bz - az) : null);
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, { ...flat, hit });
  const d = Math.hypot(pose.x - 0, pose.y - 1.5, pose.z - 0);
  assert.ok(Math.abs(d - 1.8) < 0.01, `${d} m from the pivot`);
});

test('boom is the full distance in the open', () => {
  cameraPose(pose, state, { yaw: 0, pitch: 0 }, flat);
  assert.ok(Math.abs(Math.hypot(pose.x, pose.y - 1.5, pose.z) - 4.5) < 1e-9);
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
  assert.ok(Math.hypot(pose.x, pose.y - 1.5, pose.z) < 0.05, 'the boom is pulled in to nothing');
  const look = [pose.px - pose.x, pose.py - pose.y, pose.pz - pose.z];
  assert.ok(Math.abs(Math.hypot(...look) - 1) < 1e-9, 'it has a point to look at');
  assert.ok(look[2] < -0.99, 'north: the way the player looks');
});
