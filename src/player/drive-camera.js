// drive-camera.js: the two views of a car. 'third' rides behind and above it and looks at the road ahead; 'first' is the
// driver's eye. Pure but for the little it remembers between frames: no DOM, and three.js only for its vector maths.
//
// The chase camera is held to the car, not towed: its distance and height are the car's own, and only its heading lags.
// Walls shorten the boom and leave the height, so a shortened boom looks down over the roof. It must never be behind a
// wall, so it is pulled in at once when it has to be. So that this is seldom a jump, lines to either side of the boom
// and from where the car is about to be feel for walls first, and draw it in by degrees. Decks and passages hold it
// down the same way: by the line from it to the car, which must pass under them.
import * as THREE from 'three';
import { CARS, DRIVE } from '../shared/drive.js';
import { resolveCircle, segmentHit } from '../shared/collide.js';
import { outOfBox } from '../shared/car-walls.js';
import { groundAt } from '../shared/move.js';

const RAD = Math.PI / 180;

export const DRIVE_CAMERA = {
  AIM: 8,            // m ahead of the car's middle that the chase view looks at
  AIM_UP: 0.5,       // and over the ground there
  FOLLOW: 7,         // 1/s, the heading after the car's
  TIP: 6,            // 1/s, the view's tilt after the car's pitch
  FOV: 58, FOV_FAST: 68, FOV_PORTRAIT: 72, FOV_RATE: 3,
  HOLD: 1.5,         // s a mouse look stays after the mouse stops
  RETURN: 4,         // 1/s it then goes back at
  TILT_UP: 0.4, TILT_DOWN: 0.5,           // the chase view's look up and down
  DRIVER_TURN: 100 * RAD, DRIVER_TILT: 0.6,
  // the driver's aim raised on a short touch screen, where the buttons along the top would lie over the inside mirror
  SHORT_LIFT: 4 * RAD,
  GAP: 0.3,          // m from walls, ground and ceilings
  PULL: 15, LET: 2,  // 1/s, the boom coming in and going out
  MOVE_AWAY: 12, MOVE_BACK: 2.5,          // 1/s, the height leaving its own and returning to it
  AHEAD: 0.3,        // s of the car's motion that walls are felt for
  // degrees to either side of the boom that walls are felt for. Within FEEL_FULL a wall counts as if it were behind, so
  // the boom is in by the time it is; further out it counts for less, down to nothing at FEEL_NONE.
  FEEL: [3, 6, 9, 12, 16, 20, 25, 30], FEEL_FULL: 6, FEEL_NONE: 34,
  SAMPLE: 0.25,      // m between the points of the boom that are asked for ground and ceiling
  BEYOND: 6, RAMP: 0.5, // m past the camera that are asked too, and the rise per metre at which they count for less
};
const C = DRIVE_CAMERA;

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const toward = (rate, dt) => 1 - Math.exp(-rate * dt);

// How long the boom may be from (px, pz), looking the way `a`: up to GAP short of the first wall behind.
function reach(deps, px, pz, a, back) {
  const long = back + C.GAP;
  const t = deps.hit(px, pz, px - Math.sin(a) * long, pz + Math.cos(a) * long);
  return t === null ? back : clamp(t * long - C.GAP, 0, back);
}

// The same, drawn in for walls near the boom too.
function feel(deps, px, pz, a, back) {
  let best = reach(deps, px, pz, a, back);
  for (const deg of C.FEEL) {
    for (const side of [-1, 1]) {
      const d = reach(deps, px, pz, a + side * deg * RAD, back);
      best = Math.min(best, d + (back - d) * clamp((deg - C.FEEL_FULL) / (C.FEEL_NONE - C.FEEL_FULL), 0, 1));
    }
  }
  return best;
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const at = new THREE.Vector3(), dir = new THREE.Vector3();

export function createDriveCamera() {
  let fresh = true;
  let lag = 0;      // the camera's heading less the car's
  let yaw = 0;      // the car's, last frame
  let boom = 0;
  let lift = 0;     // the height less the one it would have in the open
  let fov = C.FOV;
  let pitch = 0;    // the car's, smoothed: a jolt of the body is not one of the view
  let swing = 0;    // rad/s the mouse is turning the view, smoothed
  let lookYaw = 0, lookPitch = 0, idle = 0;

  function look(input, first, dt) {
    if (dt > 0) swing += (input.lookYaw / dt - swing) * toward(C.PULL, dt);
    if (input.lookYaw || input.lookPitch) {
      idle = 0;
      lookYaw += input.lookYaw;
      lookPitch += input.lookPitch;
    } else {
      const before = idle;
      idle += dt;
      if (idle > C.HOLD) {
        const keep = 1 - toward(C.RETURN, idle - Math.max(before, C.HOLD));
        lookYaw *= keep;
        lookPitch *= keep;
      }
    }
    lookYaw = first ? clamp(lookYaw, -C.DRIVER_TURN, C.DRIVER_TURN) : wrap(lookYaw);
    lookPitch = first ? clamp(lookPitch, -C.DRIVER_TILT, C.DRIVER_TILT) : clamp(lookPitch, -C.TILT_DOWN, C.TILT_UP);
  }

  function driver(out, car, lift) {
    const { eye } = CARS[car.kind];
    euler.set(car.pitch, -car.yaw, car.roll);
    at.set(eye.right, eye.up, -eye.forward).applyEuler(euler);
    const tilt = lookPitch + lift, cp = Math.cos(tilt);
    dir.set(Math.sin(lookYaw) * cp, Math.sin(tilt), -Math.cos(lookYaw) * cp).applyEuler(euler);
    out.x = car.x + at.x; out.y = car.y + at.y; out.z = car.z + at.z;
    out.px = out.x + dir.x; out.py = out.y + dir.y; out.pz = out.z + dir.z;
  }

  function chase(out, car, deps, portrait, dt) {
    const size = CARS[car.kind];
    const back = portrait ? size.chase.portraitBack : size.chase.back;
    const up = portrait ? size.chase.portraitUp : size.chase.up;

    // The lag behind a heading that turned at an even rate over the frame: the same at any frame rate.
    if (!fresh && dt > 0) {
      const slack = wrap(car.yaw - yaw) / dt / C.FOLLOW;
      lag = (lag + slack) * Math.exp(-C.FOLLOW * dt) - slack;
    }
    const a = car.yaw + lag + lookYaw;

    // ---- the boom
    const hard = reach(deps, car.x, car.z, a, back);
    let soft = feel(deps, car.x, car.z, a, back);
    const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
    const px = car.x + (sin * car.u + cos * car.w) * C.AHEAD, pz = car.z + (-cos * car.u + sin * car.w) * C.AHEAD;
    const turn = ((car.u * Math.tan(car.steer)) / size.wheelbase) * C.AHEAD;
    if (swing) soft = Math.min(soft, feel(deps, car.x, car.z, a + swing * C.AHEAD, back)); // where the mouse is taking it
    if (deps.hit(car.x, car.z, px, pz) === null) soft = Math.min(soft, feel(deps, px, pz, a + turn, back));
    if (fresh) boom = soft;
    else boom += (soft - boom) * toward(soft < boom ? C.PULL : C.LET, dt);
    boom = Math.min(boom, hard);
    let x = car.x - Math.sin(a) * boom, z = car.z + Math.cos(a) * boom;
    const [cx, cz] = deps.clear(x, z, C.GAP);
    if (deps.hit(car.x, car.z, cx, cz) === null) { x = cx; z = cz; }

    // ---- the height
    if (fresh) pitch = car.pitch;
    else pitch += (car.pitch - pitch) * toward(C.TIP, dt);
    const slope = Math.tan(pitch) * Math.cos(lookYaw); // the view tips with the road
    const base = clamp(up - boom * (slope + Math.tan(lookPitch)), up * 0.6, up + 4);
    const d = Math.hypot(x - car.x, z - car.z);
    const ux = d > 0.01 ? (x - car.x) / d : -Math.sin(a), uz = d > 0.01 ? (z - car.z) / d : Math.cos(a);
    const ref = car.y + 1; // the point on the car that is kept in sight
    // over the ground, and over a parked car it would end in
    let lo = Math.max(deps.heightAt(x, z), deps.topAt?.(x, z) ?? -Infinity) + C.GAP, hi = Infinity;
    const n = Math.max(1, Math.ceil(d / C.SAMPLE));
    for (let i = 0; i <= n; i++) { // from the car to the camera: the line between them
      const s = (d * i) / n, qx = car.x + ux * s, qz = car.z + uz * s;
      const ceil = deps.ceilingAt(qx, qz);
      if (ceil !== null) {
        const under = ceil - C.GAP;
        if (i === n || under <= ref) hi = Math.min(hi, under);
        else if (i > 0) hi = Math.min(hi, ref + ((under - ref) * d) / s);
      }
      if (s >= 1 && i < n) {
        const over = deps.heightAt(qx, qz) + C.GAP;
        if (over > ref) lo = Math.max(lo, ref + ((over - ref) * d) / s);
      }
    }
    let softLo = lo, softHi = hi; // where the height is eased to, ahead of where it has to be
    for (let s = C.SAMPLE * 2; s <= C.BEYOND; s += C.SAMPLE * 2) { // past it: what it is about to come to
      const qx = x + ux * s, qz = z + uz * s;
      const ceil = deps.ceilingAt(qx, qz);
      if (ceil !== null) softHi = Math.min(softHi, ceil - C.GAP + C.RAMP * s);
      softLo = Math.max(softLo, Math.max(deps.heightAt(qx, qz), deps.topAt?.(qx, qz) ?? -Infinity) + C.GAP - C.RAMP * s);
    }
    lo = Math.min(lo, car.y + up + 6);
    softLo = Math.min(softLo, car.y + up + 6);
    const want = Math.max(Math.min(car.y + base, softHi), softLo) - car.y - base;
    if (fresh) lift = want;
    else lift += (want - lift) * toward(Math.abs(want) > Math.abs(lift) ? C.MOVE_AWAY : C.MOVE_BACK, dt);
    const y = Math.max(Math.min(car.y + base + lift, hi), lo); // where they conflict, the ground wins

    out.x = x; out.y = y; out.z = z;
    out.px = car.x + Math.sin(a) * C.AIM;
    out.py = car.y + C.AIM_UP + C.AIM * slope;
    out.pz = car.z - Math.cos(a) * C.AIM;
  }

  return {
    // Writes { x, y, z, px, py, pz, fov } into `out`: the eye, the point it looks at and the vertical field of view.
    // `input` is this frame's mouse, { lookYaw, lookPitch } in radians. deps as driveDeps gives them. `short`: the screen
    // is short and has the car's buttons on it.
    update(out, car, input, deps, { mode = 'third', aspect, dt, short = false }) {
      const first = mode === 'first', portrait = aspect < 1;
      look(input, first, dt);
      const wide = portrait ? C.FOV_PORTRAIT : C.FOV + (C.FOV_FAST - C.FOV) * Math.min(Math.abs(car.u) / DRIVE.top, 1);
      if (fresh || portrait) fov = wide;
      else fov += (wide - fov) * toward(C.FOV_RATE, dt);
      out.fov = fov;
      if (first) driver(out, car, short ? C.SHORT_LIFT : 0);
      else chase(out, car, deps, portrait, dt);
      // The driver's view holds no boom: the chase view starts afresh after it.
      yaw = car.yaw;
      fresh = first;
      if (first) lag = 0;
      return out;
    },
    // On getting in, on a reset of the car and on a jump: straight behind, looking ahead.
    reset() {
      fresh = true;
      lag = 0; lookYaw = 0; lookPitch = 0; idle = 0; swing = 0;
    },
  };
}

// Only walls within this of the car are looked at, gathered again when it has gone KEEP metres: the camera casts dozens of
// lines a frame, and the nine tiles round a car hold thousands of walls. The longest line, from where a car at its top
// speed is about to be, stays well inside.
const NEAR = 25, KEEP = 2;

// The walls of `store` near the car at its height, as one wall set in a list, the same list until something changes.
function wallsBy(store, car) {
  const from = [], near = [null];
  let cx = NaN, cz = NaN;
  return () => {
    const sets = store.boomWallsNear(car.x, car.z, car.y);
    let same = sets.length === from.length && Math.abs(car.x - cx) <= KEEP && Math.abs(car.z - cz) <= KEEP;
    for (let i = 0; same && i < sets.length; i++) same = sets[i] === from[i];
    if (same) return near;
    cx = car.x; cz = car.z;
    from.length = sets.length;
    const out = [];
    for (let i = 0; i < sets.length; i++) {
      const w = (from[i] = sets[i]);
      for (let k = 0; k + 3 < w.length; k += 4) {
        if (Math.min(w[k], w[k + 2]) > cx + NEAR || Math.max(w[k], w[k + 2]) < cx - NEAR) continue;
        if (Math.min(w[k + 1], w[k + 3]) > cz + NEAR || Math.max(w[k + 1], w[k + 3]) < cz - NEAR) continue;
        out.push(w[k], w[k + 1], w[k + 2], w[k + 3]);
      }
    }
    near[0] = Float32Array.from(out);
    return near;
  };
}

// The ground at (x, z) as come to from the car: the line there is walked, a step at a time, so that a road that climbs
// away from the car is followed up, and a deck over its head or beside it is not taken for ground to stand the camera on.
const STRIDE = 1; // m: on such a step a surface may rise by MOVE.STEP_UP
function groundFrom(store, surfacesAt, car, x, z) {
  const n = Math.max(1, Math.ceil(Math.hypot(x - car.x, z - car.z) / STRIDE));
  let y = car.y;
  const line = surfacesAt?.(x, z);
  for (let i = 1; i <= n; i++) {
    const px = car.x + ((x - car.x) * i) / n, pz = car.z + ((z - car.z) * i) / n;
    y = groundAt(px, pz, y, store.heightAt, line ?? store.surfacesNear(px, pz));
  }
  return y;
}

// The surfaces that can be under a line from the car, from a shorter list than the store's: a landmark's floors are many
// hundreds, and the height is asked for hundreds of times a frame. The list holds the surfaces of the car's nine tiles
// that come within NEAR of it, and is made again when the car has gone KEEP metres or a tile's surfaces change.
function surfacesBy(store, car) {
  if (!store.tilesNear) return null;
  const seen = [], near = [], out = [];
  let cx = NaN, cz = NaN;
  // a floor's box is [minX, minZ, maxX, maxZ], a tile's roads' is { minX, ... }; a surface without one is kept
  const overlaps = (s, x0, z0, x1, z1) => {
    const b = s.box;
    if (!b) return true;
    return b.minX === undefined ? b[0] <= x1 && b[2] >= x0 && b[1] <= z1 && b[3] >= z0 : b.minX <= x1 && b.maxX >= x0 && b.minZ <= z1 && b.maxZ >= z0;
  };
  return (x, z) => {
    // beyond what the list covers, there is none to give
    if (Math.abs(x - car.x) > NEAR - KEEP || Math.abs(z - car.z) > NEAR - KEEP) return null;
    const tiles = store.tilesNear(car.x, car.z);
    let same = seen.length === 2 * tiles.length && Math.abs(car.x - cx) <= KEEP && Math.abs(car.z - cz) <= KEEP;
    for (let i = 0; same && i < tiles.length; i++) same = seen[2 * i] === tiles[i].surfaces && seen[2 * i + 1] === tiles[i].roadSurface;
    if (!same) {
      cx = car.x; cz = car.z;
      seen.length = 2 * tiles.length;
      near.length = 0;
      for (let i = 0; i < tiles.length; i++) {
        const floors = (seen[2 * i] = tiles[i].surfaces), road = (seen[2 * i + 1] = tiles[i].roadSurface);
        for (const floor of floors ?? []) if (overlaps(floor, cx - NEAR, cz - NEAR, cx + NEAR, cz + NEAR)) near.push(floor);
        if (road && overlaps(road, cx - NEAR, cz - NEAR, cx + NEAR, cz + NEAR)) near.push(road);
      }
    }
    out.length = 0;
    const x0 = Math.min(x, car.x), z0 = Math.min(z, car.z), x1 = Math.max(x, car.x), z1 = Math.max(z, car.z);
    for (let i = 0; i < near.length; i++) if (overlaps(near[i], x0, z0, x1, z1)) out.push(near[i]);
    return out;
  };
}

// The roof of the parked car that (x, z) is in or within GAP of, at about the car's height, or null.
function parkedTop(store, car, x, z) {
  let top = null;
  for (const c of store.parkedNear?.(x, z) ?? []) {
    if (Math.abs(c.y - car.y) < 2.5 && outOfBox(x, z, C.GAP, c.x, c.z, c.yaw, c.halfLength, c.halfWidth)) top = Math.max(top ?? -Infinity, c.roof);
  }
  return top;
}

// What the camera asks of the world, for a car in it. As cameraDeps in camera-deps.js, but from the car's height, which is
// read as the car moves.
export function driveDeps(store, car) {
  const walls = wallsBy(store, car); // low walls are not among them: the camera looks over those
  const surfacesAt = surfacesBy(store, car);
  return {
    heightAt: (x, z) => groundFrom(store, surfacesAt, car, x, z),
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, walls()),
    clear: (x, z, r) => resolveCircle(x, z, r, walls(), store.trunksNear?.(x, z)), // not in the bark of a tree either
    ceilingAt: (x, z) => store.ceilingAt(x, z, car.y),
    topAt: (x, z) => parkedTop(store, car, x, z), // the top of a parked car at the camera, or null
  };
}
