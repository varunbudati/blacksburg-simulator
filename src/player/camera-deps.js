// camera-deps.js: what the camera asks of the world, for a player in it (cameraPose in camera.js says what each is).
import { resolveCircle, segmentHit } from '../shared/collide.js';
import { MOVE, groundAt } from '../shared/move.js';

export function cameraDeps(store, player) {
  return {
    // The camera stays above a deck or ramp too, one that is within reach of the player's head.
    heightAt: (x, z) => groundAt(x, z, player.state.y + MOVE.EYE, store.heightAt, store.surfacesNear(x, z)),
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, store.boomWallsNear(ax, az, player.state.y)), // low walls are looked over
    low: (x, z) => store.lowNear(x, z, player.state.y),                              // from at least 0.3 m above them
    ceilingAt: store.ceilingAt,
    clear: (x, z, r) => resolveCircle(x, z, r, store.boomWallsNear(x, z, player.state.y)),
  };
}
