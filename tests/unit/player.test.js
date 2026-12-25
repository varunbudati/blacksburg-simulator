import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer, mergeIntent } from '../../src/player/player.js';

// flat ground at 0 with a deck 5 m up from x = -10 to 10
const deck = { ring: [-10, -10, 10, -10, 10, 10, -10, 10], plane: [0, 0, 5] };
const env = { heightAt: () => 0, surfaces: () => [deck], resolve: (x, z) => [x, z], inside: () => false, wallsNear: () => [] };

test('put down from a height, the player stays under a deck over it', () => {
  const player = createPlayer({ env });
  player.place(0, 0);
  assert.equal(player.state.y, 5, 'with no height the deck wins');
  player.place(0, 0, 1, 0);
  assert.deepEqual([player.state.y, player.state.yaw], [0, 1]);
});

test('carried, the player is where the car is and looks the way it faces', () => {
  const player = createPlayer({ env });
  player.setView(1, 0.3);
  player.ride({ x: 3, y: 5, z: 4, yaw: 2 });
  const s = player.state;
  assert.deepEqual([s.x, s.y, s.z, s.yaw, s.vx, s.vz], [3, 5, 4, 2, 0, 0]);
  assert.deepEqual(player.view, { yaw: 2, pitch: 0 });
});

test('a held override adds the handbrake and the two car keys', () => {
  const base = { moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, handbrake: false, useCount: 1, resetCount: 0 };
  const out = mergeIntent(base, { handbrake: true, use: true });
  assert.deepEqual([out.handbrake, out.use, out.reset, out.useCount], [true, true, false, 1]);
});
