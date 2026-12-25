// vehicles.js: the two cars in the game: who sits where, what the keys do in each state of the game, where a car is set
// down, what is said about it, and what of all this a walker bumps into. The model of a car is shared/drive.js; this is
// its owner. No DOM: main.js shows what is asked for here.
import { CARS, DRIVE, createCar, stepCar, drawnPose, exitSpot, roadSpot } from './shared/drive.js';
import { kerbSpot } from './shared/parking.js';
import { driveEnv } from './world/drive-env.js';
import { push, outOfBox } from './shared/car-walls.js';
import { resolveCircle, recoverPoint } from './shared/collide.js';
import { pointInRing } from './shared/poly.js';
import { MOVE } from './shared/move.js';
import { PEOPLE } from './shared/crowd.js';
import { tileKey, TILE_SIZE } from './shared/tilegrid.js';
import { createDriveCamera, driveDeps } from './player/drive-camera.js';

export const HINT = 'A pickup is parked behind you on Drillfield Drive. Walk up and press E.';
export const HINT_TOUCH = 'A pickup is parked behind you on Drillfield Drive. Walk up and tap Enter.';
const LAWN = 'The Drillfield lawn is for walking.';
const CLOSED = 'Cars stop here.';
const EDGE = 'This is the edge of the map for now.';
const STUCK = 'Stuck? Press R';
const STUCK_TOUCH = 'Stuck? Tap Reset';
const NO_ROAD = 'No road near enough.';
const LEFT_BEHIND = 'There is no road here for your car, so it stayed behind.';

const AT_LAWN = 10;     // m from the lawn that what holds a car is the lawn
const BRING = 150;      // m: a car is left this near the arrival, else it stays
const BEHIND = 5;       // m behind the arrival, where the walking camera goes, that the car is kept out of
const QUIET = 5;        // s before the same words are said again
const MEANT = 0.25;     // s closed ground has to hold a car: a tap of the wheel looks over it for less
const HIDDEN = 1;       // s: a longer frame is a tab that was away, and no time passes for a car
const MPH = 2.23694;
const SAME_LEVEL = 2.5; // m: a car higher or lower than this is over or under the walker
const WHEEL_BACK = 1;    // rad/s: how fast a front wheel that kept ground held straighter is drawn turning out again
const NEAR_BODY = 0.02; // m a walker may be into a car or a wall where the two leave no room for him
const AWAY = 2;         // m a driver who got out can walk straight on in some direction
const BY = 1;           // m from a walker that no driver is set down, nor a car
const CORNER = 0.45;    // m past a car's circles that its corners are
const STEP_OFF = 0.7;   // m the ground may be off the road's height where a car is left beside it

// What each car is to people, m: what is drawn of it with the front wheels turned and the body leaning up to 0.2 rad,
// which is more than CARS says.
export const CHECKED = { pickup: { length: 5.64, width: 2.46 }, small: { length: 4.48, width: 2.2 } };
const newCar = (kind, x, y, z, yaw) => Object.assign(createCar(kind, x, y, z, yaw), CHECKED[kind]);

// What the keys may do, by where the player is ('foot' or 'car') and what holds the game: null, 'map', 'travel',
// 'loading', 'unstarted' or 'error'.
export function allowed(mode, hold) {
  const free = hold === null, loading = hold === 'loading';
  return {
    walk: mode === 'foot' && free,
    drive: mode === 'car' && free,
    use: free || loading,
    reset: mode === 'car' && free,
    view: free || loading || hold === 'unstarted',
    choose: free || loading || hold === 'map',
  };
}

function edgeDistance(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(Math.max(((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / l2, 0), 1) : 0;
    best = Math.min(best, Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t));
  }
  return best;
}

// config: { cars: [[kind, x, z, yaw], ...], noDrive, plainGround }. say(text) shows a message; hasKeys() is false on a
// device with no keyboard; release() lets every held key go; people() gives the crowd (shared/crowd.js), or null while
// there is none, and is asked each time, as the crowd comes after the start. traffic() is asked the same way and gives
// the moving cars (shared/traffic.js: their circles() and occupied()), or null.
export function createVehicles({ store, config, player, say = () => {}, hasKeys = () => true, release = () => {}, people = () => null, traffic = () => null, tileSize = TILE_SIZE }) {
  const env = driveEnv(store, { noDrive: config.noDrive, plain: config.plainGround, tileSize });
  env.person = (pose, from) => people()?.nearCar(pose, from) ?? false;
  // whether a walker on foot at (x, z) would be by another
  const byWalker = (x, z, y) => {
    const at = people()?.circles(x, z, y) ?? [];
    for (let i = 0; i < at.length; i += 3) if (Math.hypot(at[i] - x, at[i + 1] - z) < BY) return true;
    return false;
  };
  // whether a car set down at (x, z, yaw) would have someone within BY of it
  const crowded = (kind, x, y, z, yaw) => {
    const crowd = people(), { length, width } = CHECKED[kind], more = 2 * (BY - PEOPLE.carGap);
    return !!crowd && crowd.nearCar({ kind, x, y, z, yaw, length: length + more, width: width + more });
  };
  // whether a moving car is within r of (x, z), or will be there in a moment
  const taken = (x, z, r, y) => traffic()?.occupied(x, z, r, y) ?? false;
  const lawn = config.noDrive[0];
  const cars = config.cars.map(([kind, x, z, yaw]) => newCar(kind, x, store.heightAt(x, z), z, yaw));
  // of each car: whether it stands on its ground, the height to look for that from, and the circles it is solid as
  const state = cars.map(() => ({ settled: false, from: Infinity, circles: new Float32Array(9) }));
  const driver = createDriveCamera();
  const seen = cars.map(() => ({})); // of each car, as it is drawn this frame
  const pose = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, fov: 0 };

  let active = null;   // the car the player sits in
  let last = 0;        // the one last sat in
  let deps = null, depsOf = null, posed = false;
  let atCar = false; // a car is within reach of the walker: what the prompt and the Enter button show for
  let prompt = null, stuck = 0, warned = false, hinted = false, useHeld = false, resetHeld = false;
  let was = null, held = 0, clock = 0;
  let leaving = false, keys = [0, 0, 0]; // braking to let the driver out; the drive keys as they were last frame
  const quiet = new Map();

  const tell = (text) => {
    if (clock < (quiet.get(text) ?? -Infinity)) return;
    quiet.set(text, clock + QUIET);
    say(text);
  };
  const ready = (car) => {
    const key = tileKey(Math.floor(car.x / tileSize), Math.floor(car.z / tileSize));
    return !store.has(key) || !!store.tile(key)?.ready;
  };
  const indexOf = (kind) => cars.findIndex((c) => c.kind === kind);
  const circles = (i) => {
    const car = cars[i], out = state[i].circles, { offsets, radius } = CARS[car.kind];
    for (let k = 0; k < 3; k++) {
      out[3 * k] = car.x + Math.sin(car.yaw) * offsets[k];
      out[3 * k + 1] = car.z - Math.cos(car.yaw) * offsets[k];
      out[3 * k + 2] = radius;
    }
    return out;
  };
  // the other car, for the one at i
  const others = (i) => {
    const j = cars.findIndex((_, n) => n !== i);
    return j >= 0 && Math.abs(cars[j].y - cars[i].y) < SAME_LEVEL ? circles(j) : undefined;
  };

  // what the car sat in is pushed off, the other car and the traffic round it, in one list that is used again. The
  // circles of the traffic leave its corners open to yours, so its outlines go too.
  const round = [], outlines = [], spare = [];
  const around = (i) => {
    const car = cars[i], other = others(i), moving = traffic();
    outlines.length = 0;
    if (!moving) return other;
    for (const c of moving.cars ?? []) {
      if (!c.on || Math.abs(c.y - car.y) >= SAME_LEVEL || Math.hypot(c.x - car.x, c.z - car.z) > 20) continue;
      const box = (spare[outlines.length] ??= [0, 0, 0, 0, 0]);
      box[0] = c.x; box[1] = c.z; box[2] = c.yaw; box[3] = c.length / 2; box[4] = c.width / 2;
      outlines.push(box);
    }
    moving.circles(round, car.x, car.z, car.y);
    if (other) for (let n = 0; n < other.length; n++) round.push(other[n]);
    return round;
  };

  // A second of standing on its springs: the body takes the ground's height and tilt.
  const stand = (i) => {
    env.others = others(i);
    env.boxes = undefined;
    for (let n = 0; n < 4; n++) stepCar(cars[i], {}, 0.25, env);
    const car = cars[i];
    car.u = car.w = car.vy = car.vpitch = car.vroll = car.acc = 0;
    car.blocked = null;
    car.braking = car.reversing = false;
  };
  const setDown = (i, x, y, z, yaw) => {
    cars[i] = newCar(cars[i].kind, x, y, z, yaw);
    state[i].settled = false;
    state[i].from = y + DRIVE.rayUp;
    if (active === null || last !== i) return;
    active = cars[i];
  };
  // Cars stand once their tile is there, and again after it has been away.
  const ground = () => {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (!ready(car)) {
        if (car !== active && state[i].settled) { state[i].settled = false; state[i].from = car.y + DRIVE.rayUp; }
        continue;
      }
      if (state[i].settled || car === active) continue;
      car.y = env.ground(car.x, car.z, state[i].from).h;
      car.gy = car.y;
      stand(i);
      state[i].settled = true;
    }
  };

  // ---- What a walker bumps into: the walls, the trunks, the parked cars and the outline of each car nobody sits in.
  const outOf = (car, x, z, r) => {
    const { length, width } = CARS[car.kind];
    return outOfBox(x, z, r, car.x, car.z, car.yaw, length / 2, width / 2);
  };
  const solidFor = (car, y) => car !== active && ready(car) && Math.abs(car.y - y) < SAME_LEVEL;
  // the outlines that are solid to a walker near (x, z): the player's cars and the parked ones, as outOfBox takes them
  const boxes = [];
  const boxesNear = (x, z, y) => {
    boxes.length = 0;
    for (const car of cars) if (solidFor(car, y)) boxes.push([car.x, car.z, car.yaw, CARS[car.kind].length / 2, CARS[car.kind].width / 2]);
    for (const c of store.parkedNear(x, z)) if (Math.abs(c.y - y) < SAME_LEVEL) boxes.push([c.x, c.z, c.yaw, c.halfLength, c.halfWidth]);
    return boxes;
  };
  const inCar = (x, z, r) => boxes.some((box) => outOfBox(x, z, r - NEAR_BODY, ...box) !== null);
  // Where a walker with feet at y comes to from (x, z), on the way from (fromX, fromZ). The walls have the last word, so
  // where a wall leaves no room beside a car the step is not taken.
  const resolve = (x, z, r, y, fromX = x, fromZ = z) => {
    const walls = store.wallsNear(x, z, y), trunks = store.trunksNear(x, z);
    boxesNear(x, z, y);
    let at = resolveCircle(x, z, r, walls, trunks);
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const box of boxes) {
        const out = outOfBox(at[0], at[1], r, ...box);
        if (out) { at = out; moved = true; }
      }
      if (!moved) return at;
      at = resolveCircle(at[0], at[1], r, walls, trunks);
    }
    if (!inCar(at[0], at[1], r)) return at;
    if (!inCar(fromX, fromZ, r)) return [fromX, fromZ];
    // he is in it already, where he stands: out of the car comes first
    for (const box of boxes) at = outOfBox(at[0], at[1], r, ...box) ?? at;
    return at;
  };

  const parkedAt = (x, z, r, y) => store.parkedNear(x, z).some((c) => Math.abs(c.y - y) < SAME_LEVEL && outOfBox(x, z, r, c.x, c.z, c.yaw, c.halfLength, c.halfWidth) !== null);

  // ---- Where the walker stands beside a car: { x, y, z, yaw }, found from the car's height.
  const standBeside = (i) => {
    const car = cars[i];
    const clear = (x, z) => {
      if (store.inside(x, z, car.y) || byWalker(x, z, car.y) || taken(x, z, MOVE.RADIUS + DRIVE.doorClear, car.y)) return false;
      if (cars.some((c, n) => n !== i && Math.abs(c.y - car.y) < SAME_LEVEL && outOf(c, x, z, MOVE.RADIUS + DRIVE.doorClear))) return false;
      if (parkedAt(x, z, MOVE.RADIUS + DRIVE.doorClear, car.y)) return false;
      const [cx, cz] = resolveCircle(x, z, MOVE.RADIUS + DRIVE.doorClear, store.wallsNear(x, z, car.y), store.trunksNear(x, z));
      return Math.hypot(cx - x, cz - z) < 1e-6;
    };
    // Whether he can walk away from there: AWAY straight on, in one of sixteen directions.
    const open = (x, z) => {
      const r = MOVE.RADIUS - NEAR_BODY;
      return Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).some((a) => {
        for (let d = 0.25; d <= AWAY; d += 0.25) {
          const px = x + Math.sin(a) * d, pz = z - Math.cos(a) * d;
          if (store.inside(px, pz, car.y) || parkedAt(px, pz, r, car.y)) return false;
          if (cars.some((c) => Math.abs(c.y - car.y) < SAME_LEVEL && outOf(c, px, pz, r))) return false;
          const [cx, cz] = resolveCircle(px, pz, r, store.wallsNear(px, pz, car.y), store.trunksNear(px, pz));
          if (Math.hypot(cx - px, cz - pz) > 1e-6) return false;
        }
        return true;
      });
    };
    // a pocket between the car and walls only where no door has better
    let spot = exitSpot(car, (x, z) => clear(x, z) && open(x, z)) ?? exitSpot(car, clear);
    if (!spot) {
      const full = (x, z) => store.inside(x, z, car.y) || byWalker(x, z, car.y) || taken(x, z, MOVE.RADIUS, car.y) || outOf(car, x, z, MOVE.RADIUS) !== null || parkedAt(x, z, MOVE.RADIUS, car.y);
      const [x, z] = recoverPoint(car.x, car.z, MOVE.RADIUS, { inside: full, wallSets: store.wallsNear(car.x, car.z, car.y) });
      spot = { x, z };
    }
    return { x: spot.x, y: car.y, z: spot.z, yaw: car.yaw };
  };

  // ---- Where a car may be set down: out of the kept rings even on a road, clear of closed ground, walls, the other car and the walker at `keep`, and, where
  // `facing` says the way he looks, of the line behind him that the camera is on.
  const room = (i, keep, facing) => (x, z, yaw, y) => {
    const { offsets, radius } = CARS[cars[i].kind], grid = env.solids(x, z, y), other = others(i);
    const { length, width } = CARS[cars[i].kind];
    if (keep && outOfBox(keep.x, keep.z, MOVE.RADIUS + DRIVE.doorClear, x, z, yaw, length / 2, width / 2)) return false;
    if (env.ringed(x, z, yaw, CARS[cars[i].kind]) || env.over(x, z, yaw, y, CARS[cars[i].kind])) return false;
    if (crowded(cars[i].kind, x, y, z, yaw)) return false;
    if (facing !== undefined) {
      for (let d = 0; d <= BEHIND; d += 0.5) {
        if (outOfBox(keep.x - Math.sin(facing) * d, keep.z + Math.cos(facing) * d, 0.5, x, z, yaw, length / 2, width / 2)) return false;
      }
    }
    for (const a of offsets) {
      const cx = x + Math.sin(yaw) * a, cz = z - Math.cos(yaw) * a;
      if (env.blocked(cx, cz, y, radius) !== null || taken(cx, cz, radius + CORNER, y)) return false;
      const [px, pz] = push(grid, cx, cz, radius, other);
      if (Math.hypot(px - cx, pz - cz) > 1e-6) return false;
    }
    return true;
  };

  // The car at i as it is drawn and as the camera sees it: between two substeps, so that it moves in every frame of a
  // screen that is faster or slower than they are. Where that would put a part of it over kept ground that the car itself
  // is not over, as it may by a corner, the car is drawn where it is.
  const drawn = (i) => {
    const car = cars[i], out = drawnPose(car, seen[i]), size = CARS[car.kind];
    if ((out.x !== car.x || out.z !== car.z || out.yaw !== car.yaw)
      && env.over(out.x, out.z, out.yaw, out.gy, size) && !env.over(car.x, car.z, car.yaw, car.gy, size)) Object.assign(out, car);
    return out;
  };

  // What the front wheels are drawn at: no further than keeps their tyres clear (env.wheelAngle). By a corner that answer
  // jumps from frame to frame, so a wheel comes in at once and turns out again only at WHEEL_BACK.
  const wheelAngle = (car, dt = 0) => {
    const own = state[cars.findIndex((c) => c.kind === car.kind)], clear = env.wheelAngle(car);
    const was = own.wheel ?? clear;
    let out = clear;
    if (clear * was >= 0 && Math.abs(clear) > Math.abs(was)) {
      const eased = was + Math.sign(clear) * Math.min(Math.abs(clear - was), WHEEL_BACK * dt);
      // (a wheel that nothing held is not slowed: it follows the steering)
      if (own.clipped && env.wheelClear(car, eased)) out = eased;
    }
    own.wheel = out;
    own.clipped = out !== car.steer;
    return out;
  };

  const follow = () => {
    player.ride(active);
  };
  const seat = (i) => {
    active = cars[i];
    last = i;
    active.u = active.w = active.acc = 0;
    driver.reset();
    posed = false;
    stuck = 0;
    was = null;
    held = 0;
    leaving = false;
    release();
    follow();
  };
  // Out of the car, which stays; the walker is not moved.
  const dismount = () => {
    if (!active) return;
    active.u = active.w = active.acc = 0;
    active.braking = active.reversing = false;
    state[last].settled = true;
    active = null;
    leaving = false;
    release();
  };
  // Out at once when slow enough; a car that rolls is braked first (leaving).
  const leave = () => {
    leaving = Math.hypot(active.u, active.w) >= DRIVE.leaveUnder || !ready(active);
    if (leaving) return;
    const spot = standBeside(last);
    dismount();
    player.place(spot.x, spot.z, spot.yaw, spot.y);
    player.setView(spot.yaw, 0);
  };
  // The car within reach of a walker: 3 m from its long axis, at about its height, with its tile there.
  const near = () => {
    const s = player.state;
    let best = -1, bestD = DRIVE.enterWithin;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (!ready(car) || Math.abs(car.y - s.y) > 2) continue;
      const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw), half = CARS[car.kind].length / 2;
      const t = Math.min(Math.max((s.x - car.x) * fx + (s.z - car.z) * fz, -half), half);
      const d = Math.hypot(s.x - car.x - fx * t, s.z - car.z - fz * t);
      if (d <= bestD) { best = i; bestD = d; }
    }
    return best;
  };

  const backToRoad = () => {
    const i = last, car = active;
    const spot = roadSpot(store.roadsNear(car.x, car.z), car.x, car.z, car.y, car.yaw, room(i, null));
    if (!spot) { tell(NO_ROAD); return; }
    setDown(i, spot.x, spot.y, spot.z, spot.yaw);
    stand(i);
    driver.reset();
    posed = false;
    stuck = 0;
    leaving = false;
  };

  // What the car was just held back by, in words.
  const report = (throttle, dt) => {
    const car = active;
    held = car.blocked === 'keep' ? held + dt : 0;
    const now = car.blocked === 'keep' && held < MEANT ? null : car.blocked;
    if (now !== was) {
      if (now === 'keep') {
        // by where the leading end is: the car is held before it gets there, on a bend as on a straight
        const a = CARS[car.kind].offsets[car.u < 0 || throttle < 0 ? 0 : 2];
        const x = car.x + Math.sin(car.yaw) * a, z = car.z - Math.cos(car.yaw) * a;
        tell(pointInRing(lawn, x, z) || edgeDistance(lawn, x, z) < AT_LAWN ? LAWN : CLOSED);
      } else if (now === 'edge') tell(EDGE);
      was = now;
    }
    const going = throttle !== 0 && Math.abs(car.u) < DRIVE.stuckUnder && !['keep', 'edge', 'unloaded', 'person'].includes(car.blocked);
    stuck = going ? stuck + dt : 0;
    if (!going) warned = false;
    if (stuck >= DRIVE.stuckAfter && !warned) { warned = true; tell(hasKeys() ? STUCK : STUCK_TOUCH); }
  };

  return {
    get mode() { return active ? 'car' : 'foot'; },
    get active() { return active; },
    get cars() { return cars; },
    get prompt() { return prompt; },
    get atCar() { return atCar; },
    get mph() { return active ? Math.round(Math.hypot(active.u, active.w) * MPH) : null; },
    // the car is held by a tile that is not there
    get waiting() { return active?.blocked === 'unloaded'; },
    car: (kind) => cars[indexOf(kind)],
    drawn,
    wheelAngle,
    shown: (kind) => ready(cars[indexOf(kind)]),
    resolve,

    // One frame: intent { moveX, moveZ, handbrake, useCount, resetCount, use, reset } of the keys (`use` and `reset` are
    // held debug flags), dt seconds, and what holds the game.
    frame(intent, dt, hold) {
      clock += dt;
      if (dt > HIDDEN) dt = 0;
      ground();
      const can = allowed(active ? 'car' : 'foot', hold);
      const use = (intent?.useCount ?? 0) > 0 || (!!intent?.use && !useHeld);
      const reset = (intent?.resetCount ?? 0) > 0 || (!!intent?.reset && !resetHeld);
      useHeld = !!intent?.use;
      resetHeld = !!intent?.reset;
      // a drive key that goes down, or over to the other side, calls off a stop that is being made
      const now = [Math.sign(intent?.moveZ ?? 0), Math.sign(intent?.moveX ?? 0), intent?.handbrake ? 1 : 0];
      if (now.some((k, n) => k !== 0 && k !== keys[n]) || hold !== null) leaving = false;
      keys = now;
      const sat = active;
      if (use && can.use) {
        if (active) leave();
        else { const i = near(); if (i >= 0) seat(i); }
      } else if (reset && active && can.reset) backToRoad();

      if (active) {
        // the keys of the frame the player got in with were walking keys
        if (allowed('car', hold).drive && sat) {
          env.others = around(last);
          env.boxes = outlines;
          const throttle = leaving ? (Math.abs(active.u) > 0.5 ? -Math.sign(active.u) : 0) : intent.moveZ;
          stepCar(active, leaving ? { throttle } : { throttle, steer: intent.moveX, handbrake: intent.handbrake }, dt, env);
          report(leaving ? 0 : throttle, dt);
          if (leaving) leave();
        } else if (sat) {
          active.u = active.w = active.acc = 0;
          stuck = 0;
        }
        if (active) follow(); // not where the driver has just got out
      }
      atCar = !active && hold === null && near() >= 0;
      prompt = atCar && hasKeys() ? 'Press E to drive' : null;
    },

    // The camera of the car sat in, after this frame: { x, y, z, px, py, pz, fov }, or null on foot.
    view(look, mode, aspect, dt, short = false) {
      if (!active) return null;
      const car = drawn(last);
      if (depsOf !== car) { deps = driveDeps(store, car); depsOf = car; }
      driver.update(pose, car, look, deps, { mode, aspect, dt: dt > HIDDEN ? 0 : dt, short });
      posed = true;
      return pose;
    },
    get pose() { return active && posed ? pose : null; },

    hint() {
      if (hinted) return null;
      hinted = true;
      return hasKeys() ? HINT : HINT_TOUCH;
    },

    dismount,
    beside(kind) {
      const i = indexOf(kind), spot = standBeside(i), car = cars[i];
      return { ...spot, yaw: Math.atan2(car.x - spot.x, spot.z - car.z) };
    },
    // After a jump to (x, z): the car is left near the arrival, out of every lane.
    bring(kind, x, z, yaw) {
      const i = indexOf(kind), free = room(i, player.state, yaw), { offsets } = CARS[kind];
      // on level ground beside its road, and not on the paving of a crossing
      const level = (px, pz, facing, py) => offsets.every((a) => {
        const cx = px + Math.sin(facing) * a, cz = pz - Math.cos(facing) * a;
        return Math.abs(env.ground(cx, cz, py + DRIVE.rayUp).h - py) < STEP_OFF && store.roadAt(cx, cz, py + DRIVE.rayUp)?.kind !== 'junction';
      });
      const spot = kerbSpot({ edges: store.roadsNear(x, z), cover: store.coverAt, height: store.heightAt }, CARS[kind], x, z, yaw, BRING,
        (px, pz, facing, py) => level(px, pz, facing, py) && free(px, pz, facing, py));
      if (!spot) { tell(LEFT_BEHIND); return false; }
      setDown(i, spot.x, spot.y, spot.z, spot.yaw);
      stand(i);
      state[i].settled = true;
      return true;
    },

    // ---- for window.__sim
    enter(kind) {
      const i = indexOf(kind);
      ground();
      if (i < 0 || !ready(cars[i])) return false;
      seat(i);
      return true;
    },
    put(kind, x, z, yaw, fromY = Infinity) {
      const i = indexOf(kind);
      if (i < 0) return false;
      const y = env.ground(x, z, fromY).h, car = newCar(kind, x, y, z, yaw), { offsets, radius } = CARS[kind];
      if (!ready(car)) return false;
      if (offsets.some((a) => env.blocked(x + Math.sin(yaw) * a, z - Math.cos(yaw) * a, y, radius) === 'keep')) return false;
      if (env.over(x, z, yaw, y, CARS[kind]) || crowded(kind, x, y, z, yaw)) return false;
      const sat = active === cars[i];
      cars[i] = car;
      if (sat) active = car;
      stand(i);
      state[i].settled = true;
      if (sat) { driver.reset(); posed = false; follow(); }
      return true;
    },
    info() {
      const car = active ?? cars[last];
      const { kind, x, y, z, yaw, u, w, paved, blocked } = car;
      return { mode: active ? 'car' : 'foot', kind, x, y, z, yaw, u, w, paved, blocked };
    },
  };
}
