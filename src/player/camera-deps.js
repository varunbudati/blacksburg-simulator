// camera-deps.js: what the camera asks of the world, for a player in it (cameraPose in camera.js says what each is).
import { resolveCircle, segmentHit } from '../shared/collide.js';
import { CAMERA } from './camera.js';
import { MOVE, groundAt } from '../shared/move.js';

export function cameraDeps(store, player) {
  // The highest top of a parapet that the camera can be over, on its way to (x, z): it needs MIN_CLEARANCE over the top,
  // and keeps as much under a ceiling there or over the player.
  const over = (x, z) => {
    const { state } = player;
    const here = store.ceilingAt(x, z, state.y), at = store.ceilingAt(state.x, state.z, state.y);
    return Math.min(here ?? Infinity, at ?? Infinity) - 2 * CAMERA.MIN_CLEARANCE;
  };
  return {
    // The camera stays above a deck or ramp too, one that is within reach of the player's head.
    heightAt: (x, z) => groundAt(x, z, player.state.y + MOVE.EYE, store.heightAt, store.surfacesNear(x, z)),
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, store.boomWallsNear(ax, az, player.state.y, over(bx, bz))), // low walls are looked over
    low: (x, z) => store.lowNear(x, z, player.state.y),                              // from at least 0.3 m above them, deck parapets too
    ceilingAt: (x, z) => store.ceilingAt(x, z, player.state.y),     // a passage, or a deck over the player
    clear: (x, z, r) => resolveCircle(x, z, r, store.boomWallsNear(x, z, player.state.y, over(x, z))),
  };
}
