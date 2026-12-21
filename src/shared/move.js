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
// Stopping: the foot on the ground cannot slide, so on release the body glides on until the phase reaches the next
// mid-stance point (feet together under the hip): between the natural stopping distance, v / ACCEL, and a step more.
// If the body is blocked (a wall), or is already still with the step open, the figure steps in place to the next
// mid-stance point at STEP_IN_PLACE cycles a second (at most a quarter cycle, 0.125 s), so it stands within 0.4 s.
const REST_SPEED = 0.3;      // below this wanted speed the player is letting go; below this achieved speed they are blocked
const STEP_IN_PLACE = 2;     // cycles per second
const DONE_DIST = 0.005;     // m left to the mid-stance point at which the glide counts as arrived

// The next mid-stance phase at or after p.
const nextRest = p => Math.ceil((p - REST_PHASE) * 2 - 1e-9) / 2 + REST_PHASE;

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

  // Letting go with the step open: ease off so the body stops exactly where the feet come together (see above).
  let step = state.step || 0, phase = state.phase;
  const wanted = Math.hypot(tx, tz), v0 = Math.hypot(state.vx, state.vz);
  const gliding = step > 0 && wanted < REST_SPEED && v0 > 0.05;
  let target = 0, A = ACCEL;
  if (gliding) {
    target = nextRest(phase);
    let D = (target - phase) * 2 * step;
    while (D < (v0 / ACCEL) * (1 - 1e-6)) D += step; // a half cycle further
    A = v0 / D;
  }

  // v eases toward the target; the distance covered is the exact integral of that curve, so frame rate does not matter.
  const e = Math.exp(-A * dt);
  const vx = tx + (state.vx - tx) * e;
  const vz = tz + (state.vz - tz) * e;
  const k = (1 - e) / A;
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
  let vxo = stopX ? 0 : vx, vzo = stopZ ? 0 : vz;
  const va = dt > 0 ? moved / dt : 0; // the speed actually achieved: a wall takes it away, the asked-for speed does not
  const yaw = Math.hypot(vx, vz) > 0.3 ? turnToward(state.yaw, Math.atan2(vx, -vz), 1 - Math.exp(-TURN_RATE * dt)) : state.yaw;

  // The walk cycle. A step's length is fixed when it starts, and the phase advances by distance over two of them.
  if (step === 0) {
    if (wanted >= REST_SPEED && va > 0.05) step = strideAt(Math.max(va, wanted)); // starting from rest: a step of the wanted pace
    if (step > 0) phase += moved / (2 * step);
  } else if (gliding && !(va < REST_SPEED && v0 > 2 * REST_SPEED)) {
    phase += moved / (2 * step);
    if ((target - phase) * 2 * step < DONE_DIST) { phase = target; step = 0; vxo = 0; vzo = 0; }
  } else if (va < REST_SPEED && (wanted >= REST_SPEED || v0 > 2 * REST_SPEED || gliding || v0 < 0.05)) {
    // Blocked, or still with the step open: step in place to the next point where the feet are together.
    const t = nextRest(phase);
    phase = Math.min(t, phase + STEP_IN_PLACE * dt);
    if (phase >= t - 1e-9) { phase = t; step = 0; }
  } else {
    const before = Math.floor(phase * 2);
    phase += moved / (2 * step);
    if (Math.floor(phase * 2) !== before) step = strideAt(va) || step; // a foot landed: the next step's length
  }

  return {
    x, y: env.heightAt(x, z), z, yaw,
    vx: vxo, vz: vzo,
    phase, step,
  };
}
