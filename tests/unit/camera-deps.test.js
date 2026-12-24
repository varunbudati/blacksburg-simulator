import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraDeps } from '../../src/player/camera-deps.js';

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
