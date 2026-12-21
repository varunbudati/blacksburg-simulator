// move.js: the one movement rule, shared by the game, the bake tools and the tests. Pure: no DOM, no three.js.
//
// stepPlayer(state, intent, viewYaw, dt, env) -> new state
//   state   { x, y, z, yaw, vx, vz, phase }
//   intent  { moveX, moveZ, ... }  moveX and moveZ run -1 to 1, with right and forward positive
//   env     { heightAt(x, z), resolve(x, z, r) -> [x, z], worldBounds, inside(x, z)? }
//           `inside`, when given, is true where the player may not stand: a piece of the move that would end there from
//           outside is dropped, so no corner case of the walls and no world-edge clamp can carry the player in.
// World axes: +x east, +z south. viewYaw 0 looks north and grows clockwise seen from above, so forward is
// (sin viewYaw, -cos viewYaw) and right is (cos viewYaw, sin viewYaw).

export const MOVE = {
  WALK: 3.6, RUN: 7.2, RADIUS: 0.35, EYE: 1.65, ACCEL: 12, SUBSTEP: 0.3, DT_MAX: 0.05, STRIDE: 1.5, STEP_UP: 0.45,
};

const TURN_RATE = 14; // per second: how quickly the body turns toward where it is going

function turnToward(from, to, k) {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return from + d * k;
}

export function stepPlayer(state, intent, viewYaw, dt, env) {
  dt = Math.min(Math.max(dt, 0), MOVE.DT_MAX);
  const { WALK, RUN, ACCEL, SUBSTEP, RADIUS, STRIDE } = MOVE;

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
  const yaw = Math.hypot(vx, vz) > 0.3 ? turnToward(state.yaw, Math.atan2(vx, -vz), 1 - Math.exp(-TURN_RATE * dt)) : state.yaw;

  return {
    x, y: env.heightAt(x, z), z, yaw,
    vx: stopX ? 0 : vx, vz: stopZ ? 0 : vz,
    phase: state.phase + moved / (2 * STRIDE),
  };
}
