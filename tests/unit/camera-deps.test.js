import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraDeps } from '../../src/player/camera-deps.js';
import { CARS } from '../../src/shared/drive.js';

// Some walls are looked over only from a player's height (a parapet from its own deck, not from below it).
test('the camera asks the store about walls with the height the player stands at', () => {
  const asked = [];
  const store = {
    heightAt: () => 0, surfacesNear: () => [], ceilingAt: () => null,
    boomWallsNear: (x, z, y) => { asked.push(['boom', y]); return []; },
    lowNear: (x, z, y) => { asked.push(['low', y]); return []; },
  };
  const player = { state: { y: 2 } };
  const deps = cameraDeps(store, player);
  for (const y of [2, 9.4]) {
    player.state = { y };
    asked.length = 0;
    deps.hit(0, 0, 1, 1);
    deps.clear(0, 0, 0.3);
    deps.low(0, 0);
    assert.deepEqual(asked, [['boom', y], ['boom', y], ['low', y]]);
  }
});

// The camera's floor is a deck within reach of the player's head: the court for someone on it, the lawn from below.
test('the camera looks for its floor from the height the player stands at', () => {
  const deck = { ring: [-5, -5, 5, -5, 5, 5, -5, 5], plane: [0, 0, 9] };
  const store = { heightAt: () => 1, surfacesNear: () => [deck] };
  const player = { state: { y: 9 } };
  const deps = cameraDeps(store, player);
  assert.equal(deps.heightAt(0, 0), 9);
  player.state = { y: 1 };
  assert.equal(deps.heightAt(0, 0), 1);
});

// A deck over the player is a ceiling for someone under it and the floor for someone on it: the store has to be told.
test('the camera asks for ceilings with the height the player stands at', () => {
  const asked = [];
  const store = { ceilingAt: (x, z, y) => { asked.push(y); return null; } };
  const player = { state: { y: 4 } };
  cameraDeps(store, player).ceilingAt(0, 0);
  assert.deepEqual(asked, [4]);
});

// The camera takes account of the parked cars and the player's own, those that are about level with him.
test('the camera is told of the cars near the player at his height', () => {
  const parked = [{ x: 1, z: 2, y: 0, yaw: 0, halfLength: 2, halfWidth: 0.9, roof: 1.5 }, { x: 1, z: 2, y: 6, yaw: 0, halfLength: 2, halfWidth: 0.9, roof: 7.5 }];
  const store = { parkedWithin: (x, z, reach, out) => { out.push(...parked); return out; } };
  const own = () => [{ kind: 'pickup', x: 3, y: 0, z: 4, yaw: 1 }, { kind: 'small', x: 3, y: 9, z: 4, yaw: 1 }];
  const cars = cameraDeps(store, { state: { y: 0 } }, own).cars(0, 0);
  assert.deepEqual(cars.map((c) => c.roof), [1.5, CARS.pickup.height]);
  assert.deepEqual([cars[1].x, cars[1].z, cars[1].halfLength, cars[1].halfWidth], [3, 4, CARS.pickup.length / 2, CARS.pickup.width / 2]);
});
