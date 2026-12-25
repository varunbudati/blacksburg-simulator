// move.js: the one movement rule, shared by the game, the bake tools and the tests. Pure: no DOM, no three.js.
//
// stepPlayer(state, intent, viewYaw, dt, env) -> new state
//   state   { x, y, z, yaw, vx, vz, phase, step, settle, settleT, from, held }  (the last five are the walk animation and
//           optional on input: 0, null, 0, null, 0 = standing)
//   intent  { moveX, moveZ, ... }  moveX and moveZ run -1 to 1, with right and forward positive
//   env     { heightAt(x, z), resolve(x, z, r, y, fromX, fromZ) -> [x, z] (from: where the piece of the move begins), worldBounds, inside(x, z, y)?, surfaces(x, z)? }
//           `surfaces`, when given, lists the walkable decks, ramps and roads near a point: see groundAt. They change `y`
//           only. `y` is the height of the feet: a parapet or a shore stops a walker at one height and not another.
//           `inside`, when given, is true where the player may not stand: a piece of the move that would end there from
//           outside is dropped, so no corner case of the walls and no world-edge clamp can carry the player in.
// World axes: +x east, +z south. viewYaw 0 looks north and grows clockwise seen from above, so forward is
// (sin viewYaw, -cos viewYaw) and right is (cos viewYaw, sin viewYaw).

import { GAIT, REST_PHASE, beginSettle, beginWalk, walkEased } from './gait.js';
import { pointInRing } from './poly.js';

export const MOVE = {
  WALK: 3.6, RUN: 7.2, RADIUS: 0.35, EYE: 1.65, ACCEL: 12, SUBSTEP: 0.3, DT_MAX: 0.05, STRIDE_WALK: GAIT.STRIDE_WALK, STRIDE_RUN: GAIT.STRIDE_RUN, STEP_UP: 0.45,
};

// The walk animation is bookkeeping only: nothing below changes where the player goes (the position and velocity follow
// the exact-integral rule whatever the animation fields are). The figure is in one of three states:
//  - standing: `step` 0, the phase at mid-stance (REST_PHASE).
//  - walking: `step` is the length of the step being taken and `phase` advances by distance over two steps, so the foot on
//    the ground holds still. The length follows strideAt(the speed achieved), about 1.05 m at WALK and 1.45 m at RUN (3.4
//    and 5 steps a second), and changes only at mid-stance, when both feet are under the hip, so neither foot jumps. While
//    the player is letting go it stays as it is. The first step is one of the wanted pace; `from` is the pose the figure
//    set off from, until that step has left it behind (see gait.js).
//  - settling: `settle` holds the pose the figure stopped in, and it is stepped back to standing over `settleT` seconds.
// Walking turns into settling when a let-go body is nearly still, or when the body has been held up (slower than
// HELD_SPEED although the player wants to go) for HELD_TIME seconds; `held` counts them. Setting off takes GO_SPEED, which
// is faster, so a player sliding slowly along a wall stands instead of starting and stopping, at any frame rate.
export { REST_PHASE };
const REST_SPEED = 0.3;     // below this wanted speed the player is letting go
const SETTLE_SPEED = 0.1;   // once a let-go body is slower than this, the figure settles to standing
const HELD_SPEED = 0.3, GO_SPEED = 0.5; // m/s achieved; for a slow push of the stick, these shares of the wanted speed:
const HELD_SHARE = 0.5, GO_SHARE = 0.75;
const HELD_TIME = 0.05;     // longer than the dip through zero when the player turns back

export function strideAt(speed) {
  const { WALK, RUN, STRIDE_WALK, STRIDE_RUN } = MOVE;
  if (!(speed > 0)) return 0;
  if (speed < WALK) return STRIDE_WALK * Math.pow(speed / WALK, 0.85);
  return STRIDE_WALK + (STRIDE_RUN - STRIDE_WALK) * Math.min(1, (speed - WALK) / (RUN - WALK));
}

// Where the feet are: the highest of the terrain and every surface over the point that is no more than STEP_UP above
// `currentY`, the height the feet are at now. A surface is { ring: [x, z, ...], plane: [a, b, c] } with the height
// a * x + b * z + c, or has heightAt(x, z, maxY) -> its highest height there at or under maxY, else -Infinity (the roads
// of a tile). A deck higher than a step is walked under; with currentY = Infinity (a teleport) the highest wins.
export function groundAt(x, z, currentY, heightAt, surfaces) {
  let y = heightAt(x, z);
  if (!surfaces) return y;
  for (let i = 0; i < surfaces.length; i++) {
    const surface = surfaces[i];
    if (surface.heightAt) {
      const top = surface.heightAt(x, z, currentY + MOVE.STEP_UP);
      if (top > y) y = top;
      continue;
    }
    const { ring, plane } = surface;
    const h = plane[0] * x + plane[1] * z + plane[2];
    if (h > y && h <= currentY + MOVE.STEP_UP && pointInRing(ring, x, z)) y = h;
  }
  return y;
}

const TURN_RATE = 14; // per second: how quickly the body turns toward where it is going

function turnToward(from, to, k) {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return from + d * k;
}

export function stepPlayer(state, intent, viewYaw, dt, env) {
  dt = Math.min(Math.max(dt, 0), MOVE.DT_MAX);
  const { WALK, RUN, ACCEL, SUBSTEP, RADIUS } = MOVE;

  // Wanted velocity: the stick or keys in the view's frame, no faster on a diagonal.
  let mx = intent.moveX || 0, mz = intent.moveZ || 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const speed = intent.run ? RUN : WALK;
  const sy = Math.sin(viewYaw), cy = Math.cos(viewYaw);
  const tx = (mz * sy + mx * cy) * speed;
  const tz = (-mz * cy + mx * sy) * speed;

  const wanted = Math.hypot(tx, tz);

  // v eases toward the target; the distance covered is the exact integral of that curve, so frame rate does not matter.
  const e = Math.exp(-ACCEL * dt);
  const vx = tx + (state.vx - tx) * e;
  const vz = tz + (state.vz - tz) * e;
  const k = (1 - e) / ACCEL;
  const dx = tx * dt + (state.vx - tx) * k;
  const dz = tz * dt + (state.vz - tz) * k;

  // Apply the distance in short pieces so a wall can never be skipped.
  const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SUBSTEP));
  const b = env.worldBounds;
  let x = state.x, z = state.z, stopX = false, stopZ = false;
  let was = env.inside ? env.inside(x, z, state.y) : false;
  for (let i = 0; i < pieces; i++) {
    let [nx, nz] = env.resolve(x + dx / pieces, z + dz / pieces, RADIUS, state.y, x, z);
    const cx = Math.min(Math.max(nx, b.minX), b.maxX), cz = Math.min(Math.max(nz, b.minZ), b.maxZ);
    const clampX = cx !== nx, clampZ = cz !== nz;
    nx = cx; nz = cz;
    if (env.inside) {
      const now = env.inside(nx, nz, state.y);
      if (now && !was) continue; // this piece would carry the player in: drop it
      was = now;
    }
    x = nx; z = nz;
    stopX = stopX || clampX; stopZ = stopZ || clampZ;
  }

  const moved = Math.hypot(x - state.x, z - state.z);
  const vxo = stopX ? 0 : vx, vzo = stopZ ? 0 : vz;
  const va = dt > 0 ? moved / dt : 0; // the speed actually achieved: a wall takes it away, the asked-for speed does not
  const yaw = Math.hypot(vx, vz) > 0.3 ? turnToward(state.yaw, Math.atan2(vx, -vz), 1 - Math.exp(-TURN_RATE * dt)) : state.yaw;

  // The walk cycle (bookkeeping for the figure only; nothing here feeds back into x, z, vx or vz).
  let step = state.step || 0, phase = state.phase, settle = state.settle || null, settleT = state.settleT || 0;
  let from = state.from || null, held = state.held || 0;
  const letGo = wanted < REST_SPEED;
  const setsOff = !letGo && va >= Math.min(GO_SPEED, GO_SHARE * wanted), isHeld = va < Math.min(HELD_SPEED, HELD_SHARE * wanted);
  if (dt >= 1e-4) { // in a zero-length frame (the browser can repeat one) nothing moved, so there is nothing to learn
    if ((settle || step === 0) && setsOff) {
      ({ phase, step, from } = beginWalk({ phase, step, settle, settleT }, strideAt(Math.max(va, wanted))));
      settle = null; settleT = 0; held = 0;
    }
    if (settle) {
      settleT += dt;
      if (settleT >= settle.total - 1e-9) { settle = null; settleT = 0; step = 0; phase = REST_PHASE; }
    } else if (step > 0) {
      // advance by the distance moved, stopping at each mid-stance on the way to set the length of the next step
      for (let left = moved, i = 0; left > 0 && i < 50; i++) {
        const mid = REST_PHASE + (Math.floor((phase - REST_PHASE) * 2 + 1e-9) + 1) / 2, d = (mid - phase) * 2 * step;
        if (left < d) { phase += left / (2 * step); break; }
        phase = mid; left -= d;
        if (!letGo && !isHeld && !from) step = strideAt(va);
      }
      if (from && walkEased(from, phase)) from = null;
      held = !letGo && isHeld ? held + dt : 0;
      if (letGo ? va < SETTLE_SPEED : held >= HELD_TIME - 1e-9) {
        settle = beginSettle({ phase, step, from }); settleT = 0; from = null; held = 0;
      }
    }
  }

  return {
    x, y: env.surfaces ? groundAt(x, z, state.y, env.heightAt, env.surfaces(x, z)) : env.heightAt(x, z), z, yaw,
    vx: vxo, vz: vzo,
    phase, step, settle, settleT, from, held,
  };
}
