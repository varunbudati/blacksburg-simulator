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
