// move.js: the one movement rule, shared by the game, the bake tools and the tests. Pure: no DOM, no three.js.
//
// stepPlayer(state, intent, viewYaw, dt, env) -> new state
//   state   { x, y, z, yaw, vx, vz, phase, step, settle, settleT }  (the last three are the walk animation and optional on
//           input: 0, null, 0 = standing)
//   intent  { moveX, moveZ, ... }  moveX and moveZ run -1 to 1, with right and forward positive
//   env     { heightAt(x, z), resolve(x, z, r) -> [x, z], worldBounds, inside(x, z)? }
//           `inside`, when given, is true where the player may not stand: a piece of the move that would end there from
//           outside is dropped, so no corner case of the walls and no world-edge clamp can carry the player in.
// World axes: +x east, +z south. viewYaw 0 looks north and grows clockwise seen from above, so forward is
// (sin viewYaw, -cos viewYaw) and right is (cos viewYaw, sin viewYaw).

import { GAIT, REST_PHASE, dutyOf, beginSettle } from './gait.js';

export const MOVE = {
  WALK: 3.6, RUN: 7.2, RADIUS: 0.35, EYE: 1.65, ACCEL: 12, SUBSTEP: 0.3, DT_MAX: 0.05, STRIDE_WALK: GAIT.STRIDE_WALK, STRIDE_RUN: GAIT.STRIDE_RUN, STEP_UP: 0.45,
};

// The walk animation is bookkeeping only: nothing below changes where the player goes (the position and velocity follow
// the exact-integral rule whatever `phase`, `step` and `settle` are). `step` is the length of the step being taken, fixed
// when a foot lands, so the foot on the ground holds still however the speed changes during the step; strideAt(speed)
// is the length a step has at that speed (about 1.05 m at WALK and 1.45 m at RUN, so the cadence stays near 3.4 steps a
// second walking and 5 running). `phase` advances by distance over two steps. At rest `step` is 0 and the phase is at
// mid-stance (REST_PHASE). When the body stops, or is blocked, `settle` holds the pose to be played back (see gait.js):
// the feet that are not under the hip are lifted and set down, taking `settleT` seconds.
export { REST_PHASE };
const REST_SPEED = 0.3;     // below this wanted speed the player is letting go; below this achieved speed they are blocked
const SETTLE_SPEED = 0.15;  // once the body is slower than this after a release, the figure settles to standing

export function strideAt(speed) {
  const { WALK, RUN, STRIDE_WALK, STRIDE_RUN } = MOVE;
  if (!(speed > 0)) return 0;
  if (speed < WALK) return STRIDE_WALK * Math.pow(speed / WALK, 0.85);
  return STRIDE_WALK + (STRIDE_RUN - STRIDE_WALK) * Math.min(1, (speed - WALK) / (RUN - WALK));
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

  const wanted = Math.hypot(tx, tz), v0 = Math.hypot(state.vx, state.vz);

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
  let was = env.inside ? env.inside(x, z) : false;
  for (let i = 0; i < pieces; i++) {
    let [nx, nz] = env.resolve(x + dx / pieces, z + dz / pieces, RADIUS);
    const cx = Math.min(Math.max(nx, b.minX), b.maxX), cz = Math.min(Math.max(nz, b.minZ), b.maxZ);
    const clampX = cx !== nx, clampZ = cz !== nz;
    nx = cx; nz = cz;
    if (env.inside) {
      const now = env.inside(nx, nz);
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
  const letGo = wanted < REST_SPEED, active = wanted >= REST_SPEED && va > 0.05;
  if (dt < 1e-4) {
    // a zero-length frame (the browser can repeat one): nothing moved, so nothing to learn about the walk
  } else if (settle && active) { settle = null; settleT = 0; step = 0; phase = REST_PHASE; } // set off again before standing: start from the pose
  else if (settle) {
    settleT += dt;
    if (settleT >= settle.total) { settle = null; settleT = 0; step = 0; phase = REST_PHASE; }
  } else if (step === 0) {
    if (active) { step = strideAt(Math.max(va, wanted)); phase += moved / (2 * step); } // starting from rest: a step of the wanted pace
  } else if ((va < REST_SPEED && (!letGo || v0 > 2 * REST_SPEED)) || (letGo && Math.hypot(vxo, vzo) < SETTLE_SPEED)) {
    settle = beginSettle(phase, step); settleT = 0; // blocked, or the body has come to rest
  } else {
    // a foot lands at the start of each contact; the next step's length is fixed then
    const duty = dutyOf(step), before = Math.floor((phase - (0.25 - duty / 2)) * 2);
    phase += moved / (2 * step);
    if (Math.floor((phase - (0.25 - duty / 2)) * 2) !== before) step = strideAt(va) || step;
  }

  return {
    x, y: env.heightAt(x, z), z, yaw,
    vx: vxo, vz: vzo,
    phase, step, settle, settleT,
  };
}
