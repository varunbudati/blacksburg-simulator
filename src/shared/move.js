// move.js: the one movement rule, shared by the game, the bake tools and the tests. Pure: no DOM, no three.js.
//
// stepPlayer(state, intent, viewYaw, dt, env) -> new state
//   state   { x, y, z, yaw, vx, vz, phase, step }  (`step` is optional on input: 0, standing)
//   intent  { moveX, moveZ, ... }  moveX and moveZ run -1 to 1, with right and forward positive
//   env     { heightAt(x, z), resolve(x, z, r) -> [x, z], worldBounds, inside(x, z)? }
//           `inside`, when given, is true where the player may not stand: a piece of the move that would end there from
//           outside is dropped, so no corner case of the walls and no world-edge clamp can carry the player in.
// World axes: +x east, +z south. viewYaw 0 looks north and grows clockwise seen from above, so forward is
// (sin viewYaw, -cos viewYaw) and right is (cos viewYaw, sin viewYaw).

export const MOVE = {
  WALK: 3.6, RUN: 7.2, RADIUS: 0.35, EYE: 1.65, ACCEL: 12, SUBSTEP: 0.3, DT_MAX: 0.05, STRIDE_WALK: 1.05, STRIDE_RUN: 1.45, STEP_UP: 0.45,
};

// The walk animation. `step` in the state is the length of the step the figure is taking, fixed at the start of each step
// (so the foot on the ground holds still however the speed changes during it). strideAt(speed) is the length a step has
// at that speed: about 1.05 m at WALK and 1.45 m at RUN, so the cadence stays near 3.4 steps a second walking and 5
// running. A step starts when a foot lands, at phase 0 or 0.5 (mod 1). At rest the legs are closed up, `step` is 0 and
// the phase is at mid-stance (REST_PHASE), where both feet are under the hip.
export const REST_PHASE = 0.25;
const REST_SPEED = 0.3;   // below this the figure is stopping: the step closes up
const CLOSE_TIME = 0.07;  // seconds, the time constant of the closing
const MIN_STEP = 0.02;    // a step shorter than this is rest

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
  const v = Math.hypot(vxo, vzo);
  const yaw = Math.hypot(vx, vz) > 0.3 ? turnToward(state.yaw, Math.atan2(vx, -vz), 1 - Math.exp(-TURN_RATE * dt)) : state.yaw;

  // The walk cycle. A step's length is fixed when it starts, and the phase advances by distance over two of them.
  let step = state.step || 0, phase = state.phase;
  if (v < REST_SPEED && Math.hypot(tx, tz) < REST_SPEED) {
    step *= Math.exp(-dt / CLOSE_TIME);
    if (step < MIN_STEP) { step = 0; phase = Math.round((phase - REST_PHASE) * 2) / 2 + REST_PHASE; }
  } else {
    if (step === 0) step = strideAt(Math.max(v, Math.hypot(tx, tz))); // starting from rest: a step of the wanted pace
    const before = Math.floor(phase * 2);
    phase += moved / (2 * step);
    if (Math.floor(phase * 2) !== before) step = strideAt(v) || step; // a foot landed: the next step's length
  }

  return {
    x, y: env.heightAt(x, z), z, yaw,
    vx: vxo, vz: vzo,
    phase, step,
  };
}
