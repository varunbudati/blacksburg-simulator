// player.js: the player's state and the view direction. Movement itself is the pure stepPlayer() in shared/move.js.
import { stepPlayer, groundAt, MOVE, REST_PHASE } from '../shared/move.js';
import { recoverPoint } from '../shared/collide.js';

const PITCH_MIN = -1.2, PITCH_MAX = 0.9;
const TAU = 2 * Math.PI;

// env is { heightAt, resolve, inside, wallsNear, footprintAt, worldBounds, surfaces? }; `inside(x, z, y)` is true where a player with feet at y may not stand. `faceYaw` is the first view direction.
export function createPlayer({ env, x = 0, z = 0, faceYaw = 0 }) {
  // The ground under a player whose feet are at `from`: the terrain, or a deck or ramp within a step of it.
  const ground = (px, pz, from) => (env.surfaces ? groundAt(px, pz, from, env.heightAt, env.surfaces(px, pz)) : env.heightAt(px, pz));
  let state = { x, y: ground(x, z, Infinity), z, yaw: faceYaw, vx: 0, vz: 0, phase: REST_PHASE, step: 0, settle: null, settleT: 0, from: null, held: 0 };
  const view = { yaw: faceYaw, pitch: 0 };

  const wrap = a => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };
  const setView = (yaw, pitch) => {
    view.yaw = wrap(yaw);
    view.pitch = Math.min(Math.max(pitch, PITCH_MIN), PITCH_MAX);
  };

  return {
    get state() { return state; },
    view,
    setView,
    // Stand on the ground again, after the height under the player changed (a tile arrived).
    refit() { state = { ...state, y: ground(state.x, state.z, state.y) }; },
    // Put the player at a point with no speed, on the highest ground there, or, with `fromY`, on the ground a person at
    // that height comes to: under a deck stays under it. `yaw`, when given, turns the figure.
    place(x, z, yaw = state.yaw, fromY = Infinity) { state = { ...state, x, z, y: ground(x, z, fromY), yaw, vx: 0, vz: 0 }; },
    // Be carried: where the car { x, y, z, yaw } is, looking the way it faces.
    ride(car) {
      state = { ...state, x: car.x, y: car.y, z: car.z, yaw: car.yaw, vx: 0, vz: 0, phase: REST_PHASE, step: 0, settle: null, settleT: 0, from: null, held: 0 };
      setView(car.yaw, 0);
    },
    // Stop where the player is, with no glide.
    halt() { state = { ...state, vx: 0, vz: 0 }; },
    // If the player stands inside a building or water (a teleport, or walls that arrived around them), move them to the
    // nearest open point just outside a wall, clear of every wall: see recoverPoint.
    recover() {
      const inside = env.inside && ((px, pz) => env.inside(px, pz, state.y));
      if (!inside || !inside(state.x, state.z)) return;
      const [x, z] = recoverPoint(state.x, state.z, MOVE.RADIUS, {
        inside, wallSets: env.wallsNear(state.x, state.z, state.y), ring: env.footprintAt ? env.footprintAt(state.x, state.z) : null,
      });
      state = { ...state, x, z, y: ground(x, z, Infinity), vx: 0, vz: 0 };
    },
    // Apply one frame of intent: turn the view, then move relative to it.
    update(intent, dt) {
      setView(view.yaw + (intent.lookYaw || 0), view.pitch + (intent.lookPitch || 0));
      state = stepPlayer(state, intent, view.yaw, dt, env);
    },
  };
}

export { PITCH_MIN, PITCH_MAX };

// Merge a held override (from __sim.setIntent) over the intent read from the keyboard, mouse or touch.
// Movement values from the override replace; look amounts add; the one-frame flags combine.
export function mergeIntent(base, override) {
  if (!override) return base;
  const out = { ...base };
  if (typeof override.moveX === 'number') out.moveX = override.moveX;
  if (typeof override.moveZ === 'number') out.moveZ = override.moveZ;
  out.run = !!(base.run || override.run);
  out.lookYaw = base.lookYaw + (override.lookYaw || 0);
  out.lookPitch = base.lookPitch + (override.lookPitch || 0);
  out.toggleCamera = !!(base.toggleCamera || override.toggleCamera);
  out.openMap = !!(base.openMap || override.openMap);
  out.handbrake = !!(base.handbrake || override.handbrake);
  out.use = !!override.use;     // held: whoever reads them acts when they turn on
  out.reset = !!override.reset;
  return out;
}
