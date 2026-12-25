// drive.js: the two cars and how they move. Pure: no DOM, no three.js. The values are starting values, to be tuned by
// playing.
//
// Frame: world axes (+x east, +z south, y up, metres). `yaw` is as the view's: 0 looks north, clockwise from above, so
// forward is (sin yaw, -cos yaw) and right is (cos yaw, sin yaw). (x, z) is the middle of the car in plan, halfway
// between the axles; y is the ground under its wheels.

import { crossed, push, pushOutline } from './car-walls.js';
import { CLASSES, FLAG, laneOffset, offsetPoint, sample } from './road.js';

// Metres, m/s2, radians. `offsets` are the centres of the three circles the car is solid as, along forward from (x, z);
// `track` is between the wheel centres across; `wheel` is the tyre's radius and `tyre` its width. `chase` is where the camera rides behind
// and above, on a wide and on a tall screen; `eye` is the driver's, right of the middle (negative: the left seat), over
// y, and forward of (x, z).
export const CARS = {
  pickup: {
    length: 5.3, width: 2.0, height: 1.9, wheelbase: 3.4, track: 1.7, wheel: 0.4,
    radius: 1.0, offsets: [-1.6, 0, 1.6], accel: 3.5, tyre: 0.29,
    chase: { back: 7, up: 3.5, portraitBack: 9, portraitUp: 4.0 },
    eye: { right: -0.45, up: 1.39, forward: 0.05 },
  },
  small: {
    length: 4.2, width: 1.8, height: 1.5, wheelbase: 2.6, track: 1.55, wheel: 0.32,
    radius: 0.9, offsets: [-1.2, 0, 1.2], accel: 4.0, tyre: 0.25,
    chase: { back: 6.8, up: 2.7, portraitBack: 9, portraitUp: 3.3 },
    eye: { right: -0.4, up: 1.25, forward: -0.14 },
  },
};

export const DRIVE = {
  step: 1 / 120,           // s, the fixed substep
  maxMove: 0.5,            // m, the most a substep moves
  brake: 9, top: 30, reverse: 4, // m/s2, m/s, m/s
  lock: (35 * Math.PI) / 180,     // the front wheels' most, standing
  lockFast: (5 * Math.PI) / 180,  // and from `fastAt` m/s on
  fastAt: 25,
  steerTime: 0.2,          // s from straight to full lock, standing, and back to straight at any speed
  steerTimeFast: 0.5,      // s from straight to full lock from `fastAt` m/s on: a tap of a key stays small
  aLat: 7,                 // m/s2, the most sideways: the yaw rate is at most aLat / |u|
  grip: 8, handbrakeGrip: 2, // 1/s, how fast sideways speed dies
  roll: 1.5,               // m/s2 lost without throttle
  handbrake: 4,            // m/s2 lost with the handbrake on
  offTop: 8, offGrip: 4,   // off the paved: the top speed in m/s and the grip
  offSlow: 4,              // m/s2 lost there above that speed
  bump: 0.015,             // m the body shakes off the paved
  spring: 14, give: 0.15,  // 1/s of the critically damped body spring, and how far off its wheels' height the body goes, m,
  catchUp: 2,              // before it is drawn back, at this many m/s: a step in the ground is not one of the body
  rest: 0.05,              // m/s: slower than this with no throttle, and the car stands
  swing: 1,                // m/s: under this a sliding nose comes round the more slowly the slower the car
  bounce: 0.2,             // of the speed into a wall, given back
  scrape: 3,               // 1/s the nose turns along a wall it meets at a slant, so that the car slides on
  slant: (70 * Math.PI) / 180, // and past this angle to the wall it is head-on, and only stops
  rail: (50 * Math.PI) / 180, // kept ground met at less than this to its edge is run along, not stopped at
  lead: 2.4,               // m: the furthest to one side that a way past a corner of it is looked for
  leadRate: 3,             // m/s: the fastest a slow car is led aside,
  leadShare: 0.7,          // and a faster one at this share of its speed: a corner met fast does not all but stop it
  leadSpeed: 4,            // m/s: what it is braked to, at most, while it is led
  glance: 0.3,             // of each metre, how far a car brushing such ground is eased off it sideways,
  nudge: 0.01,             // and the least, m
  softBrake: 4,            // m/s2 ahead of a blocked area, looked for u*u/(2*softBrake) + softLead metres ahead
  softLead: 1.5,
  verge: 1.5,              // m: a car on a street does not brake for such ground this near its carriageway
  loadingTime: 3,          // s ahead that an unloaded tile is braked for
  slope: 0.35,             // off a carriageway, a steeper rise or fall between front and rear is a wall
  sheer: 0.7,              // and one steeper than this is a wall even back over the car's own tracks
  stepDown: 1.3, stepReach: 5, // m: but a fall of no more than this a side, with paved ground no further on, is driven down
  trailStep: 0.3, trail: 200, // m between the places a car remembers having been, and how many of them
  track: 0.75, trackTurn: 0.4, // m and radians from one of them that is still going over it again
  pull: 0.6, pullUnder: 4, pullFor: 12, // the most of the lock a car held by a bank leans toward them, below this m/s, this far
  overlap: 0.05, barely: 0.2, // m into a solid that counts as being in it, and as hardly being in it
  jam: 1.5,                // s of throttle against a solid that only its own climbing brings, and the car is let through
  rayUp: 0.45,             // m over y that ground is looked for from
  edgeMargin: 8,           // m inside the world's bounds where a car stops
  stuckAfter: 3, stuckUnder: 0.5, // s of throttle under this speed, and it is stuck
  leaveUnder: 1,           // m/s: slower than this the driver can get out
  enterWithin: 3,          // m from the car's long axis the walker can get in
  doorClear: 0.35,         // m a spot beside the car is clear of walls, trunks and cars
  resetStep: 6,            // m along the road between tries when the road spot is taken
  resetRise: 3,            // m: a road within this of the car's height comes first
};

// A car at rest, plain data outside every tile:
//   { kind, x, y, z, yaw,
//     u, w,            m/s forward and to the right
//     steer,           the front wheels' angle, radians, positive to the right
//     pitch, roll,     radians of the body: pitch positive nose up, roll positive right side up
//     vy, vpitch, vroll, acc,   the springs' speeds and the time not yet stepped
//     paved,           whether it is on carriageway or car park
//     blocked,         what env.blocked last held it back with, or null
//     braking, reversing,       for the lamps
//     trail,           where it has been, oldest first: [x, z, yaw, gy] every DRIVE.trailStep, without its loops
//     slip,            s left of sliding off a bank
//     rail,            while the wheel is held into kept ground the car is led along: 1 to its right, -1 left, else 0
//     held,            null, or [x, z, dir]: where a bank last held it, and the throttle's way then
//     jam }            s of throttle held back by a solid that the climb itself would bring
export function createCar(kind, x, y, z, yaw) {
  return {
    kind, x, y, z, yaw, u: 0, w: 0, steer: 0, pitch: 0, roll: 0, vy: 0, vpitch: 0, vroll: 0, acc: 0,
    paved: true, blocked: null, braking: false, reversing: false,
    turn: 0, // where the steering wheel is, -1..1 of the lock there is at this speed
    gy: y,   // the height the wheels stand at; y follows it on the spring
    trail: [], held: null, slip: 0, jam: 0, rail: 0,
  };
}

// Moves `car` on by dt seconds in fixed substeps and returns it (the same object).
//   input: { throttle, steer, handbrake }: throttle -1..1 (positive drives, negative brakes and then reverses), steer
//   -1..1 (positive to the right), handbrake boolean.
//   env: {
//     ground(x, z, fromY) -> { h, paved }   the highest ground or road at or under fromY
//     solids(x, z, y) -> grid               of car-walls.js, for a car at that height
//     others                                optional circle set [x, z, r, ...]: what the grid does not hold, the other car
//     boxes                                 optional: the outlines of the moving cars, as car-walls.js pushOutline takes them
//     blocked(x, z, y, r) -> null | 'water' | 'keep' | 'unloaded' | 'edge'   for a circle of radius r
//     over(x, z, yaw, y, size) -> bool      optional: whether a part of the body (CARS' length and width) is over ground
//                                           that is kept from cars: the circles leave its corners out
//     overBy(x, z, yaw, y, size) -> number  optional, with over: how much of it is, for a car that is over already
//     beside(x, z, y, r) -> bool            optional: whether there is carriageway at (x, z) or r from it
//     person(pose) -> bool                  optional: whether a person is by a car at pose { x, z, yaw, kind, gy, y,
//                                           length, width }: no move takes a car from clear of everyone to by someone
//   }
export function stepCar(car, input, dt, env) {
  const throttle = unit(input?.throttle), steer = unit(input?.steer), handbrake = !!input?.handbrake;
  // a long frame is not made up for
  if (dt > 0) car.acc = Math.min(car.acc + Math.min(dt, MOST_FRAME), MOST_FRAME);
  const h = DRIVE.step;
  while (car.acc > h - 1e-9) {
    car.acc = Math.max(car.acc - h, 0);
    const before = (car.before ??= []);
    for (let i = 0; i < POSE.length; i++) before[i] = car[POSE[i]];
    substep(car, throttle, steer, handbrake, env);
  }
  return car;
}

const MOST_FRAME = 0.25; // s
const POSE = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'];
const JUMP = 1;          // m: further than this from the step before, the car has been put somewhere else

// The car as it is to be seen, written into `out`: between where it was a substep ago and where it is, by the time not
// yet stepped. A screen's frames and the substeps do not keep time: without this some frames would not move the car.
export function drawnPose(car, out = {}) {
  Object.assign(out, car);
  const { before } = car;
  if (!before?.length || (car.u === 0 && car.w === 0) || !(Math.hypot(car.x - before[0], car.z - before[2]) <= JUMP)) return out;
  const t = Math.min(Math.max(car.acc / DRIVE.step, 0), 1);
  for (let i = 0; i < POSE.length; i++) {
    const k = POSE[i], by = car[k] - before[i];
    out[k] = before[i] + (k === 'yaw' ? wrap(by) : by) * t;
  }
  return out;
}
const STILL = 0.3;       // m/s: slower than this no lamp lights
const unit = (v) => (v > 1 ? 1 : v < -1 ? -1 : +v || 0);
const toward = (v, goal, by) => (v < goal ? Math.min(v + by, goal) : Math.max(v - by, goal));

// The front wheels' curvature, 1/m, held to what the grip sideways allows at speed u.
function curvature(car, u) {
  const k = Math.tan(car.steer) / CARS[car.kind].wheelbase, most = DRIVE.aLat / Math.max(u * u, 1e-6);
  return Math.max(-most, Math.min(most, k));
}

function substep(car, throttle, steerInput, handbrake, env) {
  const h = DRIVE.step, spec = CARS[car.kind];
  if (!(Math.abs(car.y - car.gy) <= 1)) car.gy = car.y; // put somewhere else since the last step

  // On a tile that is not there the car is held as it is, until the tile is back.
  if (env.blocked(car.x, car.z, car.gy, 0) === 'unloaded') {
    car.u = car.w = car.vy = car.vpitch = car.vroll = 0;
    car.blocked = 'unloaded';
    car.braking = car.reversing = false;
    return;
  }

  // ---- the wheel
  const fast = Math.min(Math.abs(car.u) / DRIVE.fastAt, 1);
  const back = steerInput === 0 || steerInput * car.turn < 0;
  const time = back ? DRIVE.steerTime : DRIVE.steerTime + (DRIVE.steerTimeFast - DRIVE.steerTime) * fast;
  car.turn = toward(car.turn, steerInput || pull(car, throttle), h / time);
  car.steer = car.turn * (DRIVE.lock + (DRIVE.lockFast - DRIVE.lock) * fast);

  // ---- the speed
  const dir = car.u > 0.05 ? 1 : car.u < -0.05 ? -1 : Math.sign(throttle);
  const ahead = dir ? lookAhead(car, dir, env) : null;
  let u = car.u;
  const braking = throttle * u < 0 && Math.abs(u) > 0.05;
  if (braking) u = toward(u, 0, DRIVE.brake * Math.abs(throttle) * h);
  else if (throttle === 0) u = toward(u, 0, DRIVE.roll * h);
  else if (!(ahead && throttle * dir > 0)) {
    const forward = throttle > 0, top = car.paved ? (forward ? DRIVE.top : DRIVE.reverse) : Math.min(forward ? DRIVE.top : DRIVE.reverse, DRIVE.offTop);
    const most = forward ? top : -top;
    if (Math.abs(u) <= top) u = toward(u, most, spec.accel * Math.abs(throttle) * h);
    else u = toward(u, most, (car.paved ? DRIVE.roll : DRIVE.offSlow) * h);
  }
  if (!car.paved && Math.abs(u) > DRIVE.offTop) u = toward(u, Math.sign(u) * DRIVE.offTop, DRIVE.offSlow * h);
  if (handbrake) u = toward(u, 0, DRIVE.handbrake * h);
  // gently to a stand before ground where no car goes
  if (ahead && u * dir > 0) u = dir * Math.max(Math.min(u * dir, car.u * dir - DRIVE.softBrake * h), 0);

  // A car that stands, with neither throttle nor brake, is not moved at all: by no trace of speed, and by no wall.
  if (throttle === 0 && Math.hypot(u, car.w) < DRIVE.rest) {
    car.u = car.w = car.slip = 0;
    wheelsAt(car, car.x, car.z, car.yaw, env);
    car.paved = wheels.paved >= 2;
    car.blocked = null;
    car.braking = car.reversing = false;
    suspend(car);
    return;
  }

  // ---- the move. The velocity keeps its direction in the world as the car turns under it; the tyres then take up
  // what of it is sideways.
  const x0 = car.x, z0 = car.z, yaw0 = car.yaw;
  let fx = Math.sin(yaw0), fz = -Math.cos(yaw0); // right is (-fz, fx)
  let vx = fx * u - fz * car.w, vz = fz * u + fx * car.w;
  const swerve = u * curvature(car, u) * h;
  car.yaw = yaw0 + swerve;
  // On the rail the wheel held into the edge does not turn the car: the nose comes round to the car's way instead, as in a
  // step the edge refuses. Turned by the wheel one step and back by the edge the next, the view would shake.
  if (car.rail && !(swerve * car.rail > 0 && beside(car, x0, z0, yaw0, vx, vz, car.rail, env))) car.rail = 0;
  if (car.rail) {
    const way = Math.atan2(vx, -vz), face = u < 0 ? yaw0 + Math.PI : yaw0;
    car.yaw = yaw0 + Math.max(-DRIVE.rail, Math.min(DRIVE.rail, wrap(way - face))) * DRIVE.scrape * h;
  }
  fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
  u = vx * fx + vz * fz;
  let w = -vx * fz + vz * fx;
  if (car.slip > 0) { // off a bank: the nose comes round to the car's way, and the tyres take none of its speed yet
    car.slip -= h;
    // (the angle between nose and way says nothing of a car that hardly moves)
    car.yaw += Math.atan2(u < 0 ? -w : w, Math.abs(u)) * Math.min(2 * DRIVE.scrape * h, 1) * Math.min(Math.hypot(u, w) / DRIVE.swing, 1);
    fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
    u = vx * fx + vz * fz;
    w = -vx * fz + vz * fx;
  } else w *= Math.exp(-(handbrake ? DRIVE.handbrakeGrip : car.paved ? DRIVE.grip : DRIVE.offGrip) * h);
  const speed = Math.hypot(u, w), limit = DRIVE.maxMove / h;
  if (speed > limit) { u *= limit / speed; w *= limit / speed; }
  vx = fx * u - fz * w; vz = fz * u + fx * w;
  car.x += vx * h; car.z += vz * h;

  // ---- walls, trunks and the other car. Each circle is pushed out; what is across the car at an end turns it.
  const grid = env.solids(car.x, car.z, car.gy), r = spec.radius, gy0 = car.gy;
  // A car can come to be in a solid: a tile's walls arrive round it, or it is set down there. A wall right through it
  // holds it no longer, and whatever does not take it deeper in is a move it may make: it is never frozen there.
  const skip = through(grid, x0, z0, yaw0, spec), deep0 = sunkAt(x0, z0, yaw0, spec, env, grid, skip);
  const raw = deep0 > DRIVE.overlap ? [car.x, car.z, car.yaw, vx, vz] : null;
  remember(car, x0, z0, yaw0, gy0);
  let settled = false, hit = false, turnBy = 0;
  for (let pass = 0; pass < 6 && !settled; pass++) { // the last three only move it, so that they settle
    settled = true;
    for (let k = 0; k < 3; k++) {
      const a = spec.offsets[k], sx = Math.sin(car.yaw), sz = -Math.cos(car.yaw);
      const cx = car.x + sx * a, cz = car.z + sz * a, p = push(grid, cx, cz, r, env.others, skip);
      const dx = p[0] - cx, dz = p[1] - cz, d = Math.hypot(dx, dz);
      if (!(d > 1e-6)) continue;
      settled = false; hit = true;
      if (a === 0 || pass >= 3) { car.x += dx; car.z += dz; }
      else {
        const along = dx * sx + dz * sz, across = -dx * sz + dz * sx;
        car.x += sx * along - sz * across * 0.5;
        car.z += sz * along + sx * across * 0.5;
        car.yaw += (across * 0.5) / a;
      }
      const nx = dx / d, nz = dz / d, into = vx * nx + vz * nz;
      if (dir && a * dir >= 0) turnBy = alongIt(sx * dir, sz * dir, nx, nz) ?? turnBy; // at the leading end
      if (into < 0) {
        const give = (1 + (into < -1 ? DRIVE.bounce : 0)) * into;
        vx -= give * nx; vz -= give * nz;
      }
    }
    // the corners, and what is between the circles, against the parked cars and the moving ones
    for (const [dx, dz] of pushOutline(grid, car.x, car.z, car.yaw, spec.length / 2, spec.width / 2, env.boxes)) {
      const d = Math.hypot(dx, dz);
      if (!(d > 1e-6)) continue;
      settled = false; hit = true;
      car.x += dx; car.z += dz;
      const nx = dx / d, nz = dz / d, into = vx * nx + vz * nz;
      if (dir) turnBy = alongIt(Math.sin(car.yaw) * dir, -Math.cos(car.yaw) * dir, nx, nz) ?? turnBy;
      if (into < 0) {
        const give = (1 + (into < -1 ? DRIVE.bounce : 0)) * into;
        vx -= give * nx; vz -= give * nz;
      }
    }
  }
  if (hit) {
    fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
    u = vx * fx + vz * fz;
    w = -vx * fz + vz * fx;
    car.yaw += turnBy * DRIVE.scrape * h; // the speed goes round with the nose
  }
  // where the pushes do not settle, the car is between things closer than it is wide: it does not squeeze further
  let held = !settled && sunk(car, env, grid, skip) > Math.max(0.2, deep0);
  if (held && raw && sunkAt(raw[0], raw[1], raw[2], spec, env, grid, skip) <= deep0 + 1e-6) {
    [car.x, car.z, car.yaw, vx, vz] = raw;
    fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
    u = vx * fx + vz * fz;
    w = -vx * fz + vz * fx;
    held = false;
  }
  let reason = null;

  // ---- ground where no car goes: a step that takes a clear circle onto it is not made. Kept ground met at a slant is run
  // along like a rail, and its corners lead a car round; only one that heads at it stops.
  if (!held) {
    reason = entered(car, x0, z0, yaw0, env);
    const most = Math.max(DRIVE.overlap, deep0);
    let turned = null, aside = false;
    if (reason === 'keep') {
      const refused = [car.x, car.z, car.yaw];
      turned = glide(car, x0, z0, yaw0, env, grid, skip, most);
      // met at more than a slight slant it may be a corner, which leads round and not along its other side
      if (throttle * u >= 0 && (turned === null || Math.abs(turned) > CORNER)) {
        const glided = [car.x, car.z, car.yaw];
        [car.x, car.z, car.yaw] = refused;
        aside = led(car, x0, z0, yaw0, env, grid, skip, most, throttle || u);
        if (aside) turned = null;
        else [car.x, car.z, car.yaw] = glided;
      }
    }
    // held into the edge it has just been led along, the wheel stops turning the car from the next step on
    if ((turned !== null || aside) && !car.rail && swerve && beside(car, x0, z0, yaw0, vx, vz, Math.sign(swerve), env)) car.rail = Math.sign(swerve);
    if (turned !== null) { // what of the speed points into the edge is lost
      const c = Math.cos(turned), t = Math.sin(turned), px = vx, pz = vz;
      vx = (px * c - pz * t) * c; vz = (px * t + pz * c) * c;
      fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
      u = vx * fx + vz * fz;
      w = -vx * fz + vz * fx;
      reason = null;
    } else if (aside) {
      u = Math.sign(u) * Math.max(Math.abs(u) - DRIVE.brake * h, Math.min(Math.abs(u), DRIVE.leadSpeed));
      w = 0;
      reason = null;
    } else if (reason && reason !== 'person' && (eased(car, x0, z0, yaw0, env) || backed(car, x0, z0, yaw0, env, dir, grid, skip, most))) {
      u -= u * Math.min(h, 1);
      reason = null;
    }
    held = reason !== null;
  }

  // ---- drops and banks, over the car's length: a move may not make it steeper under the car than DRIVE.slope. One met
  // at a slant turns the car's way along it, as a wall does.
  let banked = false;
  if (!held) {
    wheelsAt(car, car.x, car.z, car.yaw, env);
    // what leads back over ground the car has just come over is never refused for its steepness
    let over = wheels.paved < 4 && wheels.slope > DRIVE.slope ? retraced(car, x0, z0) : null;
    // nor is one that takes the car out of a solid it is in, or any while a wall runs through it
    const out = !!skip || (deep0 > 0.005 && sunk(car, env, grid) < deep0 - 1e-6);
    // (found from the height the car stood at there, which may be a level up)
    if (!out && over !== null && over > car.gy) { car.gy = Math.min(over, car.gy + 1); wheelsAt(car, car.x, car.z, car.yaw, env); }
    if (over !== null && wheels.slope > DRIVE.sheer) over = null;
    if (out || over !== null) {
      // taken as it is
    } else if (wheels.paved < 4 && wheels.slope > DRIVE.slope && !stepsDown(car, x0, z0, env)) {
      const steep = wheels.slope, gy = car.gy;
      car.gy = gy0;
      wheelsAt(car, x0, z0, yaw0, env);
      const before = wheels.slope;
      banked = steep > before + 1e-9;
      car.gy = gy;
      if (!banked) wheelsAt(car, car.x, car.z, car.yaw, env);
      else {
        const turned = slide(car, x0, z0, yaw0, gy0, before, env, grid, skip);
        if (throttle) car.held = [x0, z0, Math.sign(throttle)];
        if (turned === null) held = true;
        else {
          const c = Math.cos(turned), s = Math.sin(turned), keep = c; // what of the speed runs along it
          const px = vx, pz = vz;
          vx = (px * c - pz * s) * keep; vz = (px * s + pz * c) * keep;
          car.slip = SLIP;
          fx = Math.sin(car.yaw); fz = -Math.cos(car.yaw);
          u = vx * fx + vz * fz;
          w = -vx * fz + vz * fx;
        }
      }
    }
  }
  // At the height it comes to, other solids may hold: a parapet of a deck. A move that brings the car into one is not
  // made, unless it is barely in it and goes back the way the car came. Held so for DRIVE.jam seconds of throttle, the
  // car is let through, and pushed out as from any wall: it is never held for good. (With a wall through it, it is let go
  // at once, see above.)
  if (!held && !skip) {
    const now = env.solids(car.x, car.z, car.gy);
    const deep = now === grid ? 0 : sunk(car, env, now);
    if (deep > Math.max(DRIVE.overlap, deep0) && !(deep < DRIVE.barely && retraced(car, x0, z0) !== null)) {
      if (throttle) car.jam += h;
      held = car.jam < DRIVE.jam;
    }
    if (!held && Math.hypot(car.x - x0, car.z - z0) > 0.01) car.jam = 0;
  }
  if (held) {
    car.x = x0; car.z = z0; car.yaw = yaw0;
    u = w = 0;
    car.gy = gy0;
    wheelsAt(car, x0, z0, yaw0, env);
  }

  car.u = u; car.w = w;
  car.paved = wheels.paved >= 2;
  car.blocked = reason ?? ahead;
  const slowing = braking || handbrake || (ahead !== null && throttle * dir >= 0);
  car.braking = slowing && Math.abs(u) > STILL;
  car.reversing = u < -STILL && !(throttle > 0);
  suspend(car);
}

// Whether ground that refuses the car lies just to one side of its way (vx, vz): 1 the right, -1 the left. Asked of the
// place before the step; the car is left where it was.
function beside(car, x0, z0, yaw0, vx, vz, side, env) {
  const { x, z, yaw } = car, by = (side * RAILED) / (Math.hypot(vx, vz) || 1);
  car.x = x0 - vz * by;
  car.z = z0 + vx * by;
  car.yaw = yaw0 + side * RAILED_TURN;
  const found = entered(car, x0, z0, yaw0, env) === 'keep';
  car.x = x; car.z = z; car.yaw = yaw;
  return found;
}
const RAILED = 0.12, RAILED_TURN = 0.15; // m and rad: a car this close to turning onto the edge is still on it

// How far, clockwise, the car's way (lx, lz) is from running along what pushes it (nx, nz), when it heads into that at a
// slant; else null.
function alongIt(lx, lz, nx, nz) {
  const along = lx * -nz + lz * nx >= 0 ? 1 : -1, tx = -nz * along, tz = nx * along;
  const off = Math.atan2(lx * tz - lz * tx, lx * tx + lz * tz);
  return lx * nx + lz * nz < 0 && Math.abs(off) < DRIVE.slant ? off : null;
}

// Adds where the car is to its trail, a step on from the last place. Coming back to a place it has been, it forgets the
// loop: what is left leads back to where it came from.
function remember(car, x, z, yaw, gy) {
  const t = car.trail, n = t.length;
  if (n) {
    const last = t[n - 1];
    if (Math.hypot(x - last[0], z - last[1]) < DRIVE.trailStep) return;
    if (Math.hypot(x - last[0], z - last[1]) > 2) t.length = 0; // put somewhere else
    for (let i = 0; i < t.length - 4; i++) {
      if (Math.hypot(x - t[i][0], z - t[i][1]) < DRIVE.trailStep && Math.abs(wrap(yaw - t[i][2])) < 0.5) { t.length = i; break; }
    }
  }
  if (t.length >= DRIVE.trail) t.shift();
  t.push([x, z, yaw, gy]);
}
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// Whether the move from (x0, z0) to where the car now is goes back over its trail: close to a place it has been,
// heading as it did there, toward the places before that one. The height it stood at there, or null. By where a bank has
// just held it, which may have turned its nose any way, the heading does not count.
function retraced(car, x0, z0) {
  const t = car.trail, mx = car.x - x0, mz = car.z - z0, held = car.held;
  const turn = held && Math.hypot(car.x - held[0], car.z - held[1]) < DRIVE.track ? Infinity : DRIVE.trackTurn;
  for (let i = t.length - 1; i > 0; i--) {
    const [ax, az, yaw, gy] = t[i], dx = t[i - 1][0] - ax, dz = t[i - 1][1] - az, l2 = dx * dx + dz * dz;
    if (!(mx * dx + mz * dz > 0) || Math.abs(wrap(car.yaw - yaw)) > turn) continue;
    const s = Math.min(Math.max(((car.x - ax) * dx + (car.z - az) * dz) / l2, 0), 1);
    if (Math.hypot(car.x - ax - dx * s, car.z - az - dz * s) < DRIVE.track) return gy;
  }
  return null;
}

// Where the wheel leans while nothing steers it: for a slow car going back from where a bank held it, toward the trail
// a little way on. 0 otherwise.
function pull(car, throttle) {
  const held = car.held;
  if (!held) return 0;
  if (Math.hypot(car.x - held[0], car.z - held[1]) > DRIVE.pullFor) { car.held = null; return 0; }
  if (throttle * held[2] >= 0 || !(Math.abs(car.u) < DRIVE.pullUnder)) return 0;
  const t = car.trail;
  let near = -1, best = Infinity;
  for (let i = 0; i < t.length; i++) {
    const d = Math.hypot(t[i][0] - car.x, t[i][1] - car.z);
    if (d <= best) { best = d; near = i; }
  }
  const to = t[Math.max(near - 8, 0)];
  if (near < 0 || best > 3) return 0;
  const dx = to[0] - car.x, dz = to[1] - car.z, far = Math.hypot(dx, dz), sign = Math.sign(throttle);
  if (far < 0.5) return 0;
  const off = wrap(Math.atan2(dx, -dz) - car.yaw - (sign < 0 ? Math.PI : 0)); // from the way it is going, clockwise
  const steer = Math.atan((CARS[car.kind].wheelbase * 2 * Math.sin(off)) / far) * sign;
  return Math.max(-DRIVE.pull, Math.min(DRIVE.pull, steer / DRIVE.lock));
}

// A move a bank refuses, turned to run along it: the car's way is tried further and further to either side, up to
// DRIVE.slant. Moves the car and gives the angle its way turned by, clockwise, or null when the bank is met head-on.
function slide(car, x0, z0, yaw0, gy0, steep0, env, grid, skip) {
  const x = car.x, z = car.z, yaw = car.yaw, gy = car.gy, dx = x - x0, dz = z - z0;
  const length = Math.hypot(dx, dz), way = Math.atan2(dx, -dz), most = Math.max(0.02, sunkAt(x0, z0, yaw0, CARS[car.kind], env, grid, skip));
  if (length > 1e-6) {
    // the nose turns as it does along a wall; where the ground asks for more, a few times that
    for (const faster of NOSE) {
      for (const by of SLIDE) {
        for (const turned of [by, -by]) {
          car.x = x0 + Math.sin(way + turned) * length * Math.cos(by);
          car.z = z0 - Math.cos(way + turned) * length * Math.cos(by);
          car.yaw = yaw + turned * DRIVE.scrape * DRIVE.step * faster;
          car.gy = gy0;
          if (entered(car, x0, z0, yaw0, env) || sunk(car, env, grid, skip) > most) continue;
          wheelsAt(car, car.x, car.z, car.yaw, env);
          if (wheels.paved === 4 || wheels.slope <= Math.max(DRIVE.slope, steep0)) return turned;
        }
      }
    }
  }
  // with a rise under one side and a drop under the other the nose may only pass turned
  // against the way, or not at all
  car.x = x; car.z = z; car.yaw = yaw; car.gy = gy0;
  wheelsAt(car, x, z, yaw, env);
  const { h } = wheels;
  if (length > 1e-6 && (h[0] - h[2]) * (h[1] - h[3]) < 0) {
    for (const nose of TWIST) {
      for (const by of [0, ...SLIDE]) {
        for (const turned of [by, -by]) {
          car.x = x0 + Math.sin(way + turned) * length * Math.cos(by);
          car.z = z0 - Math.cos(way + turned) * length * Math.cos(by);
          car.yaw = yaw + nose;
          car.gy = gy0;
          if (entered(car, x0, z0, yaw0, env) || sunk(car, env, grid, skip) > most) continue;
          wheelsAt(car, car.x, car.z, car.yaw, env);
          if (wheels.paved === 4 || wheels.slope <= Math.max(DRIVE.slope, steep0)) return turned;
        }
      }
    }
  }
  car.x = x; car.z = z; car.yaw = yaw; car.gy = gy;
  return null;
}
const TWIST = [0.008, -0.008, 0.025, -0.025]; // rad a substep
const SLIDE = [0.02, 0.06, 0.15, 0.3, 0.5, 0.75, 1, 1.2]; // rad, none past DRIVE.slant
const NOSE = [1, 4, 12];
const SLIP = 0.4;                                        // s the tyres let the car slide after a bank has turned it

// A step that kept ground refuses, turned to run along its edge: the car's way is turned further and further to either
// side, up to DRIVE.rail, and the least that is free is taken, with the nose coming round to it. Moves the car and gives
// the angle its way turned by, clockwise, or null when the edge is headed at.
function glide(car, x0, z0, yaw0, env, grid, skip, most) {
  const x = car.x, z = car.z, yaw = car.yaw, dx = x - x0, dz = z - z0;
  const length = Math.hypot(dx, dz), way = Math.atan2(dx, -dz), half = CARS[car.kind].length / 2;
  if (!(length > 1e-6)) return null;
  const face = dx * Math.sin(yaw0) - dz * Math.cos(yaw0) >= 0 ? yaw0 : yaw0 + Math.PI; // the end that leads
  const free = (turned) => {
    const to = way + turned, far = length * Math.cos(turned);
    const nose = Math.max(-DRIVE.rail, Math.min(DRIVE.rail, wrap(to - face))) * DRIVE.scrape * DRIVE.step;
    // turned about its middle the car's other end swings out: where that is what is refused, it is shifted off the edge
    const off = Math.sign(turned) * Math.abs(nose) * half;
    // The way itself has to be open a little further, the car not turned: the nose coming round draws its corner back
    // and would make a way into any edge, and so would a gap still left before it.
    car.yaw = yaw0;
    car.x = x0 + Math.sin(to) * (far + ON);
    car.z = z0 - Math.cos(to) * (far + ON);
    if (entered(car, x0, z0, yaw0, env)) return false;
    for (const [dyaw, side] of [[nose, 0], [nose, off], [0, 0]]) {
      car.x = x0 + Math.sin(to) * far + Math.cos(to) * side;
      car.z = z0 - Math.cos(to) * far + Math.sin(to) * side;
      car.yaw = yaw0 + dyaw;
      if (!entered(car, x0, z0, yaw0, env) && sunk(car, env, grid, skip) <= most) return true;
    }
    return false;
  };
  // along the edge already, the least turn does: the common case of a car that is gliding, and soon answered
  for (const side of [1, -1]) if (free(side * RAIL[0])) return side * RAIL[0];
  // the far end of either side next: most often neither is open, and that is soon known
  const open = [1, -1].filter((side) => RAIL.slice(1).some((by) => free(side * by)));
  let high = Infinity, sign = 0;
  for (const side of open) {
    const by = RAIL.find((r) => r > RAIL[0] && r < high && free(side * r));
    if (by !== undefined) { high = by; sign = side; }
  }
  if (sign) {
    let low = RAIL[RAIL.indexOf(high) - 1];
    for (let n = 0; n < 3; n++) {
      const mid = (low + high) / 2;
      if (free(sign * mid)) high = mid; else low = mid;
    }
    free(sign * high);
    return sign * high;
  }
  car.x = x; car.z = z; car.yaw = yaw;
  return null;
}
const ON = 0.25; // m
const RAIL = [0.03, 0.1, 0.22, 0.4, 0.62, DRIVE.rail];

const CORNER = 0.35; // rad of turn past which a corner is looked for first

// A corner of kept ground that takes only part of the car's width: where the car would go on if it were a little to one
// side, it is moved that way, its way ahead given up for the step. Moves the car and answers whether it did.
function led(car, x0, z0, yaw0, env, grid, skip, most, way) {
  const x = car.x, z = car.z, yaw = car.yaw, dir = way < 0 ? -1 : 1;
  const fx = Math.sin(yaw0) * dir, fz = -Math.cos(yaw0) * dir, rx = Math.cos(yaw0), rz = Math.sin(yaw0);
  const fastest = Math.max(DRIVE.leadRate, DRIVE.leadShare * Math.abs(car.u)) * DRIVE.step;
  const step = Math.min(Math.max(Math.hypot(x - x0, z - z0), DRIVE.nudge), fastest);
  const free = (ax, az, by) => {
    car.x = x0 + ax; car.z = z0 + az; car.yaw = yaw0 + by;
    return !entered(car, x0, z0, yaw0, env) && sunk(car, env, grid, skip) <= most;
  };
  if (way) {
    for (let aside = 0.2; aside <= DRIVE.lead + 1e-9; aside += 0.2) {
      for (const side of [1, -1]) {
        const sx = rx * side, sz = rz * side;
        if (!free(sx * aside + fx * PAST, sz * aside + fz * PAST, 0)) continue;
        if (free(sx * step, sz * step, (side * dir * step) / CARS[car.kind].length) || free(sx * step, sz * step, 0)
          || free((sx - fx) * step, (sz - fz) * step, 0)) return true; // back off a little too, off the point of it
      }
    }
  }
  car.x = x; car.z = z; car.yaw = yaw;
  return false;
}
const PAST = 2.5; // m ahead that must be free beside the corner

// Whether the leading end, a along the car from its middle, meets kept ground within `stop` metres, and not at a slant,
// going straight on and a little to either side alike: where one of these ways is open, the driver has it to steer into.
function headsAt(car, a, dir, stop, near, env) {
  const x = car.x + Math.sin(car.yaw) * a, z = car.z - Math.cos(car.yaw) * a;
  return CONE.every((turn) => {
    const hx = Math.sin(car.yaw + turn) * dir, hz = -Math.cos(car.yaw + turn) * dir;
    for (let i = 1; i <= near; i++) {
      const d = (stop * i) / near / Math.cos(turn), px = x + hx * d, pz = z + hz * d; // as far ahead as straight on
      if (env.blocked(px, pz, car.gy, 0) === 'keep') return !glances(env, px, pz, hx, hz, stop / near, car.gy);
    }
    return false;
  });
}
const CONE = [0, 0.25, -0.25]; // rad

// Whether an end of the car that is to meet kept ground at (px, pz), going the way (hx, hz), meets it at less than
// DRIVE.rail to its edge, or only a corner of it: past where the middle of the end comes to it, one side is still clear.
function glances(env, px, pz, hx, hz, back, y) {
  let low = -back, high = 0; // where along the way, from (px, pz), the ground begins
  for (let n = 0; n < 6; n++) {
    const mid = (low + high) / 2;
    if (env.blocked(px + hx * mid, pz + hz * mid, y, 0)) high = mid; else low = mid;
  }
  const on = high + ASIDE / Math.tan(DRIVE.rail);
  return [1, -1].some((side) => !env.blocked(px + hx * on - hz * ASIDE * side, pz + hz * on + hx * ASIDE * side, y, 0));
}
const ASIDE = 0.8; // m

// What holds the car back on the way it is going, or null: the leading end is followed along the steering arc, as far as
// it takes to stop gently; a tile that is not loaded is also seen DRIVE.loadingTime seconds ahead. An end that stands on
// such ground already is let off it.
function lookAhead(car, dir, env) {
  const spec = CARS[car.kind], a = spec.offsets[dir > 0 ? 2 : 0];
  // A street may have such ground at its very edge, and a key or a thumb steers no finer than a few degrees: from a
  // street only what lies well off it is braked for, by the wheel's arc and by the nose alike: a tap of a key bends the
  // arc far off for a moment. No circle gets onto the rest either (entered).
  const street = !!env.beside?.(car.x, car.z, car.gy, 0);
  const v = Math.max(car.u * dir, 0), stop = (v * v) / (2 * DRIVE.softBrake) + DRIVE.softLead;
  const far = Math.max(stop, v * DRIVE.loadingTime), k = curvature(car, v);
  const near = Math.min(Math.ceil(stop / 2), 12);
  // before the line below: a car whose end stands on blocked ground still stops for people
  if (personAhead(car, dir, stop, k, env)) return 'person';
  if (env.blocked(car.x + Math.sin(car.yaw) * a, car.z - Math.cos(car.yaw) * a, car.gy, spec.radius)) return null;
  let at; // whether the car heads straight at kept ground, once asked
  for (let i = 1; i <= near + 4; i++) {
    const d = i <= near ? (stop * i) / near : stop + ((far - stop) * (i - near)) / 4;
    if (i > near && far <= stop) break;
    const s = d * dir, { x, z, yaw } = onArc(car, k, s);
    // the middle of the end only: a circle of the car's width would brake it on every bend of a road beside such ground
    const px = x + Math.sin(yaw) * a, pz = z - Math.cos(yaw) * a;
    const reason = env.blocked(px, pz, car.gy, 0);
    if (reason === 'keep' && street && (env.beside(px, pz, car.gy, DRIVE.verge)
      || env.beside(car.x + Math.sin(car.yaw) * (s + a), car.z - Math.cos(car.yaw) * (s + a), car.gy, DRIVE.verge))) continue;
    // Kept ground is braked for only where the car also heads straight at it, as its nose points now: a tap of a key bends
    // the arc far off for a moment, and what the car would only meet at a slant it glides along.
    if (reason === 'keep' && i <= near) {
      at ??= headsAt(car, a, dir, stop, near, env);
      if (!at) continue;
    }
    if (reason && (i <= near || reason === 'unloaded')) return reason;
  }
  return null;
}
const QUARTER = Math.PI / 2;

// The car s metres along the arc of curvature k from where it is, in a pose that the next call writes over.
function onArc(car, k, s) {
  const turned = Math.max(-QUARTER, Math.min(QUARTER, k * s)), yaw = car.yaw + turned;
  // past a quarter turn it is taken no further round
  if (Math.abs(turned) < 1e-6) return poseOf(car, car.x + Math.sin(car.yaw) * s, car.z - Math.cos(car.yaw) * s, yaw);
  const R = s / turned;
  return poseOf(car, car.x + (Math.cos(car.yaw) - Math.cos(yaw)) * R, car.z - (Math.sin(yaw) - Math.sin(car.yaw)) * R, yaw);
}
const AT = {};
function poseOf(car, x, z, yaw) {
  AT.kind = car.kind; AT.length = car.length; AT.width = car.width; AT.y = car.y; AT.gy = car.gy;
  AT.x = x; AT.z = z; AT.yaw = yaw;
  return AT;
}

// Whether someone is by the car's way within `stop` metres. The places tried are no more than the car's length apart, far
// closer than those for blocked ground: at speed those would step over a person.
function personAhead(car, dir, stop, k, env) {
  // from where it is: someone it is by already holds it only if it would come nearer them, so that it can leave
  if (!env.person) return false;
  const n = Math.ceil(stop / CARS[car.kind].length);
  for (let i = 1; i <= n; i++) if (env.person(onArc(car, k, ((stop * i) / n) * dir), car)) return true;
  return false;
}

// The reason a circle, or the body, that was clear before the step stands on blocked ground after it, or null.
function entered(car, x0, z0, yaw0, env) {
  const spec = CARS[car.kind], { offsets, radius } = spec;
  for (let k = 0; k < 3; k++) {
    const a = offsets[k];
    const reason = env.blocked(car.x + Math.sin(car.yaw) * a, car.z - Math.cos(car.yaw) * a, car.gy, radius);
    if (reason && !env.blocked(x0 + Math.sin(yaw0) * a, z0 - Math.cos(yaw0) * a, car.gy, radius)) return reason;
  }
  // a body that stands over such ground already may move, but not so that more of it is over
  if (env.over?.(car.x, car.z, car.yaw, car.gy, spec)) {
    if (!env.over(x0, z0, yaw0, car.gy, spec)) return 'keep';
    if (env.overBy?.(car.x, car.z, car.yaw, car.gy, spec) > env.overBy(x0, z0, yaw0, car.gy, spec)) return 'keep';
  }
  if (env.person?.(car, poseOf(car, x0, z0, yaw0))) return 'person';
  return null;
}

// A car that only brushes blocked ground goes along it: the same step is tried without its turn, then also eased to
// either side. Moves the car and answers true when one of these enters nothing.
function eased(car, x0, z0, yaw0, env) {
  const x = car.x, z = car.z, yaw = car.yaw, rx = Math.cos(yaw0), rz = Math.sin(yaw0);
  // (never so little that a sliver found at one place and not at the next leaves a slow car with no move at all)
  const by = Math.max(Math.hypot(x - x0, z - z0) * DRIVE.glance, DRIVE.nudge);
  for (const side of EASE) {
    car.x = x + rx * side * by;
    car.z = z + rz * side * by;
    car.yaw = yaw0 + (side * by) / CARS[car.kind].wheelbase;
    if (!entered(car, x0, z0, yaw0, env)) return true;
  }
  car.x = x; car.z = z; car.yaw = yaw;
  return false;
}
const EASE = [0, 1, -1];

// A car that such ground holds, perhaps with a wall on the other side, going back to where it has been: a step of the
// same length, or of DRIVE.nudge, is taken straight toward a place of its trail that lies the way it is driven (dir),
// turned as it was there, the latest first. Moves the car and answers true when one enters nothing and takes it no
// deeper into anything solid than `most`.
function backed(car, x0, z0, yaw0, env, dir, grid, skip, most) {
  const x = car.x, z = car.z, yaw = car.yaw, t = car.trail;
  const step = Math.max(Math.hypot(x - x0, z - z0), DRIVE.nudge);
  const fx = Math.sin(yaw0) * dir, fz = -Math.cos(yaw0) * dir;
  for (let i = t.length - 1; i >= 0; i--) {
    const dx = t[i][0] - x0, dz = t[i][1] - z0, far = Math.hypot(dx, dz);
    if (far > 2 * DRIVE.track) break;
    if (far < 0.02 || !(dx * fx + dz * fz > far / 2)) continue;
    const part = Math.min(step / far, 1);
    car.x = x0 + dx * part;
    car.z = z0 + dz * part;
    car.yaw = yaw0 + wrap(t[i][2] - yaw0) * part;
    if (!entered(car, x0, z0, yaw0, env) && sunk(car, env, grid, skip) <= most) return true;
  }
  car.x = x; car.z = z; car.yaw = yaw;
  return false;
}

// The walls that a car at (x, z, yaw) is let out of, because one runs through it from its rear circle to its front one.
function through(grid, x, z, yaw, { offsets, radius }) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), a = offsets[0], b = offsets[2];
  return crossed(grid, x + fx * a, z + fz * a, x + fx * b, z + fz * b, radius);
}

// How deep the circles are in what is solid.
function sunkAt(x, z, yaw, spec, env, grid, skip) {
  let most = 0;
  for (let k = 0; k < 3; k++) {
    const cx = x + Math.sin(yaw) * spec.offsets[k], cz = z - Math.cos(yaw) * spec.offsets[k];
    const p = push(grid, cx, cz, spec.radius, env.others, skip);
    most = Math.max(most, Math.hypot(p[0] - cx, p[1] - cz));
  }
  return most;
}
const sunk = (car, env, grid, skip) => sunkAt(car.x, car.z, car.yaw, CARS[car.kind], env, grid, skip);

// The ground under the four wheels of the car at (x, z, yaw), into `wheels`; car.gy becomes their height.
const wheels = { paved: 0, pitch: 0, roll: 0, slope: 0, h: [0, 0, 0, 0] };
function wheelsAt(car, x, z, yaw, env) {
  const { wheelbase, track } = CARS[car.kind], fx = Math.sin(yaw), fz = -Math.cos(yaw), from = car.gy + DRIVE.rayUp;
  const h = wheels.h;
  wheels.paved = 0;
  for (let i = 0; i < 4; i++) { // front left, front right, rear left, rear right
    const along = i < 2 ? wheelbase / 2 : -wheelbase / 2, across = i % 2 ? track / 2 : -track / 2;
    const g = env.ground(x + fx * along - fz * across, z + fz * along + fx * across, from);
    h[i] = Number.isFinite(g?.h) ? g.h : car.gy;
    if (g?.paved) wheels.paved++;
  }
  car.gy = (h[0] + h[1] + h[2] + h[3]) / 4;
  const rise = (h[0] + h[1] - h[2] - h[3]) / 2;
  wheels.pitch = Math.atan(rise / wheelbase);
  wheels.roll = Math.atan((h[1] + h[3] - h[0] - h[2]) / 2 / track);
  wheels.slope = Math.max(Math.abs(h[0] - h[2]), Math.abs(h[1] - h[3])) / wheelbase;
}

// Whether what is steep under the car is a short step down to paved ground (a carriageway or a car park), as from one
// side of a divided street to the lower one: no wheel that leads stands more than 0.1 m higher than the one behind it
// or more than DRIVE.stepDown under it, on the way it is going the ground stays within DRIVE.stepDown of the car's
// height, and it is paved DRIVE.stepReach on. `wheels` are the car's.
function stepsDown(car, x0, z0, env) {
  const mx = car.x - x0, mz = car.z - z0, far = Math.hypot(mx, mz), { h } = wheels;
  if (!(far > 1e-6)) return false;
  const dir = mx * Math.sin(car.yaw) - mz * Math.cos(car.yaw) < 0 ? -1 : 1;
  const left = (h[2] - h[0]) * dir, right = (h[3] - h[1]) * dir;
  if (Math.min(left, right) < -0.1 || Math.max(left, right) > DRIVE.stepDown) return false;
  let ground;
  for (let d = 0.5; d <= DRIVE.stepReach; d += 0.5) {
    ground = env.ground(car.x + (mx / far) * d, car.z + (mz / far) * d, car.gy + DRIVE.rayUp);
    if (!(car.gy - ground.h <= DRIVE.stepDown)) return false;
  }
  return ground.paved;
}

// The body on its critically damped spring over the wheels. Further off them than DRIVE.give it is drawn back, so it
// does not stay in the air after a fast crest or in the road on a ramp, but never at once: at an edge the ground under
// a wheel falls away in one step, and the body comes down after it.
function suspend(car) {
  const h = DRIVE.step, rate = DRIVE.spring;
  const shake = car.paved ? 0 : DRIVE.bump * Math.sin(car.x * 2.3) * Math.sin(car.z * 2.9) * Math.min(Math.abs(car.u) / 4, 1);
  const goal = car.gy + shake;
  // damped against the climb the ground asks for, not against standing still: on a hill the body does not lag
  const climb = car.u * Math.tan(wheels.pitch);
  car.vy += (rate * (goal - car.y) - 2 * (car.vy - climb)) * rate * h;
  car.y += car.vy * h;
  const off = car.y - goal;
  if (Math.abs(off) > DRIVE.give && Math.abs(off) < 1) car.y = toward(car.y, goal + Math.sign(off) * DRIVE.give, DRIVE.catchUp * h);
  car.vpitch += (rate * (wheels.pitch - car.pitch) - 2 * car.vpitch) * rate * h;
  car.pitch += car.vpitch * h;
  car.vroll += (rate * (wheels.roll + shake - car.roll) - 2 * car.vroll) * rate * h;
  car.roll += car.vroll * h;
}

// Where the driver gets out: beside the left door, else the right one, else behind; null when free(x, z) holds nowhere.
export function exitSpot(car, free) {
  const { width, length, eye } = CARS[car.kind], fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  const side = width / 2 + STAND, rear = length / 2 + STAND;
  for (const [along, across] of [[eye.forward, -side], [eye.forward, side], [-rear, 0]]) {
    const x = car.x + fx * along - fz * across, z = car.z + fz * along + fx * across;
    if (free(x, z)) return { x, z };
  }
  return null;
}
const STAND = 0.6; // m from the car's side to where the driver stands

// The place on a road a car is put back to: { x, y, z, yaw } in the right-hand lane, facing the way nearest `yaw` (a
// oneway: forward), or null when the edges have no road for it. edges: decoded road edges; driveways do not count. A
// road within DRIVE.resetRise of y comes first, else the nearest one that is not a bridge. free(x, z, yaw, y) says
// whether the car can stand there; where not, places DRIVE.resetStep apart along the road are tried.
export function roadSpot(edges, x, z, y, yaw, free) {
  const usable = edges.filter((e) => CLASSES[e.cls] !== 'driveway' && e.line.n > 1);
  return nearestSpot(usable, x, z, yaw, free, (h) => Math.abs(h - y) <= DRIVE.resetRise)
    ?? nearestSpot(usable.filter((e) => !(e.flags & FLAG.BRIDGE)), x, z, yaw, free, () => true);
}

// The free lane place nearest (x, z) on the parts of the edges whose height `level` takes.
function nearestSpot(edges, x, z, yaw, free, level) {
  let best = null, bestD = Infinity;
  const q = {};
  for (const edge of edges) {
    const { line } = edge;
    let s = null, d = Infinity;
    for (let i = 0; i + 1 < line.n; i++) {
      const ax = line.x[i], az = line.z[i], dx = line.x[i + 1] - ax, dz = line.z[i + 1] - az, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / l2, 0), 1) : 0;
      const away = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (away >= d || !level(line.y[i] + (line.y[i + 1] - line.y[i]) * t)) continue;
      d = away;
      s = line.s[i] + (line.s[i + 1] - line.s[i]) * t;
    }
    if (s === null || d > bestD + 2 * edge.nom) continue;
    const from = line.s[0], to = line.s[line.n - 1];
    // there, then 6 m further either way, and so on to both ends of the edge
    for (let n = 0, open = true; open; n++) {
      const at = s + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * DRIVE.resetStep;
      open = s + Math.ceil(n / 2) * DRIVE.resetStep <= to || s - Math.ceil(n / 2) * DRIVE.resetStep >= from;
      if (at < from || at > to) continue;
      sample(line, at, q);
      if (!level(q.y)) continue;
      const dirn = edge.flags & FLAG.ONEWAY || Math.sin(yaw) * q.tx - Math.cos(yaw) * q.tz >= 0 ? 1 : -1;
      const [px, pz] = offsetPoint(q, laneOffset(edge, 0, dirn));
      const far = Math.hypot(px - x, pz - z);
      if (far >= bestD) continue;
      const facing = Math.atan2(q.tx * dirn, -q.tz * dirn);
      if (!free(px, pz, facing, q.y)) continue;
      best = { x: px, y: q.y, z: pz, yaw: facing };
      bestD = far;
      break;
    }
  }
  return best;
}
