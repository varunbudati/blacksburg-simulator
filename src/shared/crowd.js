// crowd.js: the people on the walk graph: where they are, where they go and how they give way. Pure: no DOM, no three.js.
// Seeded, in fixed steps: the same graph, seed, worlds and dt give the same crowd.
//
// A walker is a place `u` along an edge and an offset to the right of the way they go. The offset stays within limits
// checked once an edge ("settling" it), so nobody is tested against walls as they walk. Every move goes through one test
// (`free`): into a car's rectangle, into you or into another body, it is not made.
//
// Units: metres, seconds, radians. +x east, +z south. yaw is the view's (move.js): 0 faces -z (north), clockwise seen
// from above, so forward is (sin yaw, -cos yaw) and right is (cos yaw, sin yaw). y is the height of the feet.

// step: the fixed step; mostFrame: the most of a frame that is made up; radius: the edges within it set the target; gone:
// walkers beyond it are removed; body: a walker's radius; carGap: what a car's rectangle is grown by; reach: how far
// ahead others are seen; stepLen: a step, in shares of the height (a cycle of `phase` is two); duty: the share of a
// cycle a foot is down; full: the metres of weighted walk within `radius` that give the full `cap`.
import { segmentHit } from './collide.js';
import { STATE, LOOK } from './people-look.js';
import { WALK_FLAG_BITS as F, crosswalkOf, straightOn } from './walk-graph.js';

export const PEOPLE = { step: 1 / 30, mostFrame: 0.25, radius: 120, gone: 160, body: 0.25, carGap: 0.45, reach: 5, stepLen: 0.40, duty: 0.56, full: 800 };
// every: s from the start of one change to the next, at least and at most; lasts: s; between: the share of the number
// outside one; halls: the most doors walked between, `apart` m or more from each other and `near` m or less from you; reach:
// m, the walks a way to a door is looked for on; out: s from one walker out of a hall to the next; lost: s without
// getting nearer after which one gives its door up
// behind: m a door out of view counts further off than it is; turn: m, those this near you set off for one too
export const CLASSES = { every: [480, 600], lasts: 120, between: 0.8, halls: 3, apart: 40, near: 150, reach: 150, out: 0.5, lost: 150, behind: 80, turn: 100 };

// createCrowd(graph, { cap, seed, fill, classes }) -> crowd. graph: decodeWalk's (walk-graph.js). cap: the most walkers.
// fill false (tests): nobody appears, leaves or stops to stand by themselves; walkers are placed with put().
//
// classes true: the target is 0.8 of the above, but for a class change every 8 to 10 minutes of stepped time, for 2, when it
// is all of it. Those who come then, more and in the place of any who leave, come out at hall doors, seen or not, each
// bound for another hall's door.
//
// The crowd owns every array below; others only read them, and only between calls. All have `cap` places (look 6 * cap),
// of which the first `count` are in use. A walker's place can change from one step to the next (a removed one is filled
// from the end), so nobody keeps a number across step() or reset().
//
//   crowd.count    walkers in use
//   crowd.target   how many there should be here
//   crowd.changing a class change is on
//   crowd.alpha    0..1, how far the frame is past the last step: draw at p + (now - p) * alpha
//   Float32Array:
//     x, y, z      place; y is the feet
//     yaw          where the body faces; turns are taken the short way round
//     v            speed over the ground, m/s
//     phase        0..1, wraps: one cycle is two steps, and 0 is the left heel's strike (the right leg is at phase + 0.5).
//                  It advances by the distance moved in plan, d / (2 * stepLen * height), never by time, so a drawer may
//                  take it back with the place: phase - (1 - alpha) * d / (2 * stepLen * height)
//     amp          0..1, how much of the walk's swing shows: eases to 0 in 0.3 s under 0.2 m/s
//     fade         0..1, how much of the walker is drawn: 0 none
//     height       m, 1.55..1.92
//     width        0.88..1.15, a factor on the figure's x
//     px py pz pyaw  x, y, z, yaw as they were a step before (the same as them for one just placed)
//     wait         s spent waiting at a kerb, else 0
//   look           Uint8Array, six a walker (people-look.js)
//   state          Uint8Array, STATE
//   edge           Int32Array, the graph edge the walker is on
//   cross          Int32Array, the CROSSING edge waited for or walked, else -1
//
// crowd.step(dt, world)   dt: the frame's seconds. Runs the fixed steps that are due, at most mostFrame's worth.
// crowd.reset(world)      empties and fills at once; only while nothing is being looked at.
// crowd.classChange()     starts a class change now (with classes).
//
// world = {
//   player: { x, y, z, vx, vz, onFoot },     in a car, onFoot is false and the car is among `cars`
//   cars: [{ x, y, z, yaw, u, length, width, kind, gy? }],   x, z the middle, u m/s along yaw (negative backing), gy the
//                                            ground under it where y is not that. Without length and width: a pickup,
//                                            5.3 by 2
//   view: { x, z, dx, dz, cosHalf },         the camera, its unit direction in plan, the cosine of half its width of view
//   env,
//   signal?(midX, midZ, dirX, dirZ) -> 'walk' | 'wait' | 'shut' | null    of a crosswalk, by its middle and its way from
//                                            end to end (crossings.js). At 'walk' they set off, at 'wait' they stand, at
//                                            'shut' they never set off; null, or no
//                                            signal at all: they look for cars.
// }
// env = {
//   ready(x, z) -> boolean          the ground there is loaded
//   ground(x, z, y) -> height       what feet at y stand on there, with decks and steps no more than a step over y
//   walls(x, z, y) -> [Float32Array x0, z0, x1, z1 ...]   the walls round there, water's edges too; the list may be
//                                   reused: read it before the next call (segmentHit and resolveCircle take it)
//   trunks(x, z) -> [x, z, r, ...]  the trunks (and whatever else stands) round there; may be reused likewise
//   surfaces(x, z) -> [{ ring: [x, z, ...] }]             landmark surfaces; nobody stands on a ring of these
//   road(x, z, y) -> boolean        on a carriageway: what a side offset must keep off, but on a crossing
// }
//
// crowd.put({ edge, s, dir, speed, next, stand }) -> place   one walker, s metres along the edge from the end they set off
//                                            from (dir 1: a to b), taking edge `next` at the far node; stand: seconds
// crowd.edgeAt(e) -> { closed, keep: [right, left], aside: [right, left] }   a settled edge's offset limits, seen from a
//                                            to b; settles it with the env of the last step or reset
// crowd.circles(x, z, y) -> [x, z, r, ...]   the walkers within 6 m of (x, z) and 2.5 m of height y, r = body; a plain
//                                            array, reused by the next call
// crowd.waiting(out) -> n                    out[0 .. 6n - 1] = ax, az, bx, bz (the crossing's ends, from the side waited
//                                            at), y, seconds, for each walker waiting at a kerb, but not for a light
// crowd.nearCar(car, from) -> boolean        any walker's middle inside the car's rectangle grown by carGap, within 2 m of
//                                            height (car.gy, else car.y); car as in world.cars. With from, a pose of the
//                                            car: only a walker who is deeper in at car than at from
const DT = PEOPLE.step;
const YOU = 0.45;        // your radius: you never give way
const PAST_YOU = 0.75;   // how far from your middle a walker goes by
const ACCEL = 1;         // the most a speed changes, m/s2
const TURN = (150 * Math.PI) / 180; // the most a body turns, rad/s
const SWING = 2.5;       // how fast the offset's direction comes round a corner, rad/s
const DRIFT = 0.5, ASIDE = 0.8; // how fast the offset changes, m/s: ordinary, and stepping aside
const PIECE = 2;         // m: an edge is settled at points this far apart
const BUDGET = 60;       // points settled a step: about 0.3 ms
const SETTLE_NEAR = 150; // reset settles every edge this near
const CAR_LENGTH = 5.3, CAR_WIDTH = 2; // a car that does not say: a pickup
const KERB = 0.5;        // where they wait, short of a crossing
// m from the line of a crossing to a car's way, over the first WAY_SOON seconds of it: they walk to a side of the line,
// and a car brakes for one this near its way, too late to do it gently when the car is close
const WAY_GAP = 2.4, WAY_SOON = 3;
const DOOR_EASE = 1.5;   // m before a door end over which the side offset comes in to nothing
const KERB_MOST = 3, KERB_WAIT = 20;
// a knot: two or more within 1 m of one that has not got KNOT_GAIN m along its way in KNOT_AFTER s. It then edges
// through them for KNOT_FOR s, as on a kept path. (Its speed will not tell: shuffling about in a knot is not getting on.)
const KNOT_GAIN = 0.5, KNOT_AFTER = 2, KNOT_FOR = 3;
const VIEW_MORE = (15 * Math.PI) / 180;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// The least distance in plan between two segments.
function segGap(ax, az, bx, bz, cx, cz, dx, dz) {
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, den = ux * vz - uz * vx;
  if (Math.abs(den) > 1e-12) {
    const t = ((cx - ax) * vz - (cz - az) * vx) / den, s = ((cx - ax) * uz - (cz - az) * ux) / den;
    if (t >= 0 && t <= 1 && s >= 0 && s <= 1) return 0;
  }
  return Math.min(pointGap(ax, az, cx, cz, dx, dz), pointGap(bx, bz, cx, cz, dx, dz), pointGap(cx, cz, ax, az, bx, bz), pointGap(dx, dz, ax, az, bx, bz));
}
function pointGap(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
function inRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if (ring[i + 1] > z !== ring[j + 1] > z && x < ring[i] + ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1])) inside = !inside;
  }
  return inside;
}

// How deep (x, y, z) is inside the car's rectangle grown by carGap: more than 0 is inside, 0 is clear.
function carDepth(car, x, y, z) {
  if (Math.abs(y - (car.gy ?? car.y)) > 2) return 0;
  const hx = Math.sin(car.yaw), hz = -Math.cos(car.yaw), rx = x - car.x, rz = z - car.z;
  const a = (car.length || CAR_LENGTH) / 2 + PEOPLE.carGap - Math.abs(rx * hx + rz * hz);
  const c = (car.width || CAR_WIDTH) / 2 + PEOPLE.carGap - Math.abs(rz * hx - rx * hz);
  return a > 0 && c > 0 ? Math.min(a, c) : 0;
}

export function createCrowd(graph, { cap, seed, fill = true, classes = false }) {
  const E = graph.edges;
  const floats = () => new Float32Array(cap), doubles = () => new Float64Array(cap), bytes = () => new Uint8Array(cap), ints = () => new Int32Array(cap);

  // what others read
  const x = floats(), y = floats(), z = floats(), yaw = floats(), v = floats(), phase = floats(), amp = floats(), fade = floats();
  const height = floats(), width = floats(), px = floats(), py = floats(), pz = floats(), pyaw = floats(), wait = floats();
  const look = new Uint8Array(6 * cap), state = bytes(), edge = ints(), cross = ints();

  // the walker's own
  const U = doubles(), dir = new Int8Array(cap), off = doubles(), rx = doubles(), rz = doubles(), w = doubles(), base = doubles();
  const next = ints(), partner = ints(), follows = bytes(), turning = bytes(), committed = bytes(), back = bytes(), leaving = bytes(), brush = bytes();
  // each walker's own number, and that of the one brushed past: places are filled anew, numbers are not
  const uid = ints(), mate = ints();
  const holdT = doubles(), side = doubles(), stuck = doubles(), stand = doubles(), onIt = doubles(), youT = doubles(), parked = doubles();
  const kerb = ints(), slot = bytes(), planNode = ints(), planEdge = ints(), cool = doubles();
  const byLight = bytes(), goal = ints(), best = doubles(), since = doubles(), through = doubles(), mark = doubles(), held = doubles();
  const all = [x, y, z, yaw, v, phase, amp, fade, height, width, px, py, pz, pyaw, wait, state, edge, cross, U, dir, off, rx, rz, w, base,
    next, partner, follows, turning, committed, back, leaving, brush, uid, mate, holdT, side, stuck, stand, onIt, youT, parked, kerb, slot, planNode, planEdge, cool, byLight, goal, best, since, through, mark, held];

  const crowd = { count: 0, target: 0, changing: false, alpha: 0, x, y, z, yaw, v, phase, amp, fade, height, width, px, py, pz, pyaw, wait, look, state, edge, cross };

  let rs = (seed >>> 0) || 1;
  const rand = () => { // mulberry32
    rs = (rs + 0x6d2b79f5) | 0;
    let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

  let world = null, env = null, made = 0;

  // ---- Settled edges.
  const settled = new Array(E.length).fill(null);
  const nearWalls = [], nearTrunks = []; // scratch of settle

  // What an edge allows: its points at most PIECE apart with the ground's height, and the offsets on each side.
  function settle(id) {
    const e = E[id], src = e.pts;
    let n = 1;
    for (let i = 3; i < src.length; i += 3) n += Math.max(1, Math.ceil(Math.hypot(src[i] - src[i - 3], src[i + 2] - src[i - 1]) / PIECE));
    const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), S = new Float32Array(n);
    let k = 0;
    const point = (bx, by, bz, s) => {
      const g = env.ground(bx, bz, by + 0.6);
      X[k] = bx; Z[k] = bz; Y[k] = Math.abs(g - by) <= 1 ? g : by; S[k] = s; k++;
    };
    point(src[0], src[1], src[2], 0);
    let s = 0;
    for (let i = 3; i < src.length; i += 3) {
      const ax = src[i - 3], ay = src[i - 2], az = src[i - 1], dx = src[i] - ax, dy = src[i + 1] - ay, dz = src[i + 2] - az;
      const l = Math.hypot(dx, dz), m = Math.max(1, Math.ceil(l / PIECE));
      for (let j = 1; j <= m; j++) point(ax + (dx * j) / m, ay + (dy * j) / m, az + (dz * j) / m, s + (l * j) / m);
      s += l;
    }

    const flags = e.flags, crossing = (flags & F.CROSSING) !== 0, plain = (flags & F.KEEP) !== 0;
    // by ground that is kept, inside a ring too, nobody steps off the path
    const held = (flags & (F.KEEP | F.NOSTAND)) !== 0;
    let keep = e.width < 1.2 ? 0 : clamp(e.width / 2 - 0.3, 0, 0.45);
    if (plain) keep = Math.min(keep, 0.2);
    const aside = held ? clamp(e.width / 2 - 0.25, 0, 1.2) : 1.2;
    // right and left of the way from a to b
    let ar = aside, al = aside, closed = s < 0.05;

    // the walls and trunks round the edge's middle, and its ends where it climbs
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) { minX = Math.min(minX, X[i]); maxX = Math.max(maxX, X[i]); minZ = Math.min(minZ, Z[i]); maxZ = Math.max(maxZ, Z[i]); }
    const reach = aside + 1;
    nearWalls.length = 0; nearTrunks.length = 0;
    const climbs = Math.abs(Y[0] - Y[n - 1]) > 1, mid = n >> 1;
    for (let c = 0; c < (climbs ? 3 : 1); c++) {
      const at = c === 0 ? mid : c === 1 ? 0 : n - 1;
      for (const set of env.walls(X[at], Z[at], Y[at])) {
        for (let i = 0; i + 3 < set.length; i += 4) {
          const ax = set[i], az = set[i + 1], bx = set[i + 2], bz = set[i + 3];
          if ((ax < minX - reach && bx < minX - reach) || (ax > maxX + reach && bx > maxX + reach) || (az < minZ - reach && bz < minZ - reach) || (az > maxZ + reach && bz > maxZ + reach)) continue;
          nearWalls.push(ax, az, bx, bz);
        }
      }
    }
    for (let c = 0; c < 3; c++) {
      const at = c === 0 ? mid : c === 1 ? 0 : n - 1, t = env.trunks(X[at], Z[at]);
      for (let i = 0; i + 2 < t.length; i += 3) {
        const r = t[i + 2], m = reach + r;
        if (t[i] > minX - m && t[i] < maxX + m && t[i + 1] > minZ - m && t[i + 1] < maxZ + m) nearTrunks.push(t[i], t[i + 1], r);
      }
      if (maxX - minX < 8 && maxZ - minZ < 8) break;
    }

    const doorA = (flags & F.DOOR_A) !== 0, doorB = (flags & F.DOOR_B) !== 0;
    for (let i = 1; i < n && !closed; i++) {
      const L = S[i] - S[i - 1];
      if (L < 1e-6) continue;
      const ax = X[i - 1], az = Z[i - 1], hx = (X[i] - ax) / L, hz = (Z[i] - az) / L;
      // a door end lies on its wall: that end is left out
      const lo = doorA ? Math.max(0, 0.5 - S[i - 1]) : 0, hi = doorB ? Math.min(L, s - 0.5 - S[i - 1]) : L;
      if (hi <= lo) continue;
      for (let j = 0; j < nearWalls.length; j += 4) {
        let u0 = (nearWalls[j] - ax) * hx + (nearWalls[j + 1] - az) * hz, v0 = (nearWalls[j + 1] - az) * hx - (nearWalls[j] - ax) * hz;
        let u1 = (nearWalls[j + 2] - ax) * hx + (nearWalls[j + 3] - az) * hz, v1 = (nearWalls[j + 3] - az) * hx - (nearWalls[j + 2] - ax) * hz;
        if (u0 > u1) { let t = u0; u0 = u1; u1 = t; t = v0; v0 = v1; v1 = t; }
        const from = lo > 0 ? lo : -PEOPLE.body, to = hi < L ? hi : L + PEOPLE.body;
        if (u1 < from || u0 > to) continue;
        const slope = u1 - u0 > 1e-9 ? (v1 - v0) / (u1 - u0) : 0;
        const c0 = u0 < from ? v0 + slope * (from - u0) : v0, c1 = u1 > to ? v1 - slope * (u1 - to) : v1;
        // across the centre line between the piece's own ends
        const m0 = u0 < lo ? v0 + slope * (lo - u0) : v0, m1 = u1 > hi ? v1 - slope * (u1 - hi) : v1;
        if (u1 >= lo && u0 <= hi && m0 * m1 <= 0) { closed = true; break; }
        if (c0 >= 0 && c1 >= 0) ar = Math.min(ar, Math.max(0, Math.min(c0, c1) - PEOPLE.body));
        else if (c0 <= 0 && c1 <= 0) al = Math.min(al, Math.max(0, -Math.max(c0, c1) - PEOPLE.body));
      }
      for (let j = 0; j < nearTrunks.length; j += 3) {
        const u = (nearTrunks[j] - ax) * hx + (nearTrunks[j + 1] - az) * hz, c = (nearTrunks[j + 1] - az) * hx - (nearTrunks[j] - ax) * hz, r = nearTrunks[j + 2];
        const m = r + PEOPLE.body;
        if (u < -m || u > L + m) continue;
        if (pointGap(nearTrunks[j], nearTrunks[j + 1], ax, az, X[i], Z[i]) - r < 0.4) closed = true;
        else if (c > 0) ar = Math.min(ar, Math.max(0, c - m));
        else al = Math.min(al, Math.max(0, -c - m));
      }
      // where the walk itself is on it, keeping to the middle would clear nothing
      const mx = ax + (hx * L) / 2, mz = az + (hz * L) / 2, my = (Y[i - 1] + Y[i]) / 2;
      if (!crossing && !env.road(mx, mz, my)) {
        while (ar > 0 && env.road(mx - hz * ar, mz + hx * ar, my)) ar = Math.max(0, ar - 0.15);
        while (al > 0 && env.road(mx + hz * al, mz - hx * al, my)) al = Math.max(0, al - 0.15);
      }
    }
    settled[id] = { n, x: X, y: Y, z: Z, s: S, len: s, closed, kr: Math.min(keep, ar), kl: Math.min(keep, al), ar, al };
    keepTrack(id);
    return n;
  }
  const settledEdge = (id) => settled[id] ?? (settle(id), settled[id]);

  // The point `u` metres along a settled edge, and the way from a to b there, into P.
  const P = new Float64Array(5); // x, y, z, hx, hz
  function along(S, u) {
    const s = S.s;
    let i = 1;
    while (i < S.n - 1 && s[i] < u) i++;
    const L = s[i] - s[i - 1], t = L > 0 ? clamp((u - s[i - 1]) / L, 0, 1) : 0;
    P[0] = S.x[i - 1] + (S.x[i] - S.x[i - 1]) * t;
    P[1] = S.y[i - 1] + (S.y[i] - S.y[i - 1]) * t;
    P[2] = S.z[i - 1] + (S.z[i] - S.z[i - 1]) * t;
    P[3] = L > 0 ? (S.x[i] - S.x[i - 1]) / L : 1;
    P[4] = L > 0 ? (S.z[i] - S.z[i - 1]) / L : 0;
  }

  const open = (id) => {
    const S = settledEdge(id);
    return !S.closed && env.ready(S.x[0], S.z[0]) && env.ready(S.x[S.n - 1], S.z[S.n - 1]);
  };
  const farNode = (id, d) => (d > 0 ? E[id].b : E[id].a);
  const dirFrom = (id, node) => (E[id].a === node ? 1 : -1);

  // The heading in plan of an edge as it leaves `node` (into P[3], P[4]).
  function leaveHeading(id, node) {
    const d = dirFrom(id, node), S = settledEdge(id);
    along(S, d > 0 ? 0 : S.len);
    P[3] *= d; P[4] *= d;
  }

  // ---- Lights. A crosswalk is the straight run of crossings, over islands too, as the bake times it.
  const lamps = new Float64Array(4 * E.length), known = new Uint8Array(E.length); // middle x, z and way x, z an edge
  const other = (id, node) => (E[id].a === node ? E[id].b : E[id].a);

  const atKerbside = (node) => graph.at(node).some((k) => !(E[k].flags & F.CROSSING));

  // What the lights say of the crosswalk that crossing `id` is part of: 'walk', 'wait' or null.
  function light(id) {
    if (!world.signal) return null;
    if (!known[id]) {
      const c = crosswalkOf(graph, id), at = 4 * id;
      lamps[at] = c.x; lamps[at + 1] = c.z; lamps[at + 2] = c.dx; lamps[at + 3] = c.dz;
      known[id] = atKerbside(c.a) && atKerbside(c.b) ? 1 : 2;
    }
    const at = 4 * id;
    return world.signal(lamps[at], lamps[at + 1], lamps[at + 2], lamps[at + 3]);
  }

  // A lit crosswalk that ends in the road, at a fork (no light is right for what comes after), or that the lights never
  // give: nobody sets off on it.
  const forked = (id) => {
    if (!(E[id].flags & F.CROSSING)) return false;
    const lamp = light(id);
    return lamp !== null && (lamp === 'shut' || known[id] === 2);
  };

  // Whether two crosswalks run much the same way, so that one light does for both (each asked of light() before).
  function aligned(a, b) {
    const i = 4 * a + 2, j = 4 * b + 2, dot = lamps[i] * lamps[j] + lamps[i + 1] * lamps[j + 1];
    return Math.abs(dot) > Math.SQRT1_2 * Math.hypot(lamps[i], lamps[i + 1]) * Math.hypot(lamps[j], lamps[j + 1]);
  }

  // ---- Class changes. A hall's door is an edge and its end at the wall; `ways` holds the metres from every node to each
  // of the doors walked between, worked out one a step when a change starts.
  const halls = [];
  for (let id = 0; classes && id < E.length; id++) {
    if (!(E[id].flags & F.HALL)) continue;
    if (E[id].flags & F.DOOR_A) halls.push({ edge: id, node: E[id].a, dir: 1 });
    if (E[id].flags & F.DOOR_B) halls.push({ edge: id, node: E[id].b, dir: -1 });
  }
  const NODES = graph.nodes.length / 3;
  const ways = Array.from({ length: classes ? CLASSES.halls : 0 }, () => new Float32Array(NODES));
  const between = [], found = new Int32Array(halls.length), around = [], within = new Uint8Array(classes ? E.length : 0);
  const heapAt = new Int32Array(classes ? 2 * E.length + 1 : 0), heapD = new Float64Array(heapAt.length);
  const linked = new Uint8Array(classes ? CLASSES.halls : 0); // whether there is a way from a door to another of them
  let waysDone = 0, links = 0, clock = 0, left = 0, nextAt = 0, outAt = 0;
  const nextGap = () => Math.round((CLASSES.every[0] + (CLASSES.every[1] - CLASSES.every[0]) * rand()) / DT);
  if (classes) nextAt = nextGap();

  const doorFar = (hall, qx, qz) => Math.hypot(graph.nodes[3 * hall.node] - qx, graph.nodes[3 * hall.node + 2] - qz);

  // The doors walked between, round where you are now.
  function pickHalls() {
    const you = world.player;
    between.length = 0;
    waysDone = links = 0;
    for (let i = 0; i < crowd.count; i++) goal[i] = -1;
    let n = 0;
    for (let k = 0; k < halls.length; k++) if (doorFar(halls[k], you.x, you.z) < CLASSES.near && edgeReady(halls[k].edge)) found[n++] = k;
    // the nearest, and those you are looking towards before those behind you: a few busy ways are seen, many thin ones not
    const view = world.view;
    const how = (k) => {
      const node = 3 * halls[k].node, dx = graph.nodes[node] - view.x, dz = graph.nodes[node + 2] - view.z;
      return doorFar(halls[k], you.x, you.z) + (dx * view.dx + dz * view.dz < view.cosHalf * Math.hypot(dx, dz) ? CLASSES.behind : 0);
    };
    while (n > 0 && between.length < CLASSES.halls) {
      let at = 0;
      for (let k = 1; k < n; k++) if (how(found[k]) < how(found[at])) at = k;
      const hall = halls[found[at]];
      found[at] = found[--n];
      let apart = !settledEdge(hall.edge).closed;
      for (let k = 0; apart && k < between.length; k++) apart = doorFar(between[k], graph.nodes[3 * hall.node], graph.nodes[3 * hall.node + 2]) >= CLASSES.apart;
      if (apart) between.push(hall);
    }
    graph.near(you.x, you.z, CLASSES.reach, around);
    within.fill(0);
    for (let k = 0; k < around.length; k++) within[around[k]] = 1;
  }

  // The metres from every node to `from`, over the walks round you (Dijkstra).
  function measure(dist, from) {
    dist.fill(Infinity);
    dist[from] = 0;
    let n = 1;
    heapAt[0] = from; heapD[0] = 0;
    while (n > 0) {
      const node = heapAt[0], d = heapD[0];
      n--;
      // the last goes to the top and sinks
      const lastAt = heapAt[n], lastD = heapD[n];
      let i = 0;
      for (let c = 1; c < n; c = 2 * i + 1) {
        if (c + 1 < n && heapD[c + 1] < heapD[c]) c++;
        if (heapD[c] >= lastD) break;
        heapAt[i] = heapAt[c]; heapD[i] = heapD[c]; i = c;
      }
      heapAt[i] = lastAt; heapD[i] = lastD;
      if (d > dist[node]) continue;
      const list = graph.at(node);
      for (let k = 0; k < list.length; k++) {
        const id = list[k];
        if (!within[id] || (settled[id] && settled[id].closed) || forked(id)) continue;
        const to = other(id, node), far = Math.fround(d + E[id].len);
        if (far >= dist[to]) continue;
        dist[to] = far;
        let j = n++;
        while (j > 0 && heapD[(j - 1) >> 1] > far) { heapAt[j] = heapAt[(j - 1) >> 1]; heapD[j] = heapD[(j - 1) >> 1]; j = (j - 1) >> 1; }
        heapAt[j] = to; heapD[j] = far;
      }
    }
  }

  function startChange() {
    left = Math.round(CLASSES.lasts / DT);
    nextAt = clock + nextGap(); // the next is timed from this one, however it began
    crowd.changing = true;
    pickHalls();
  }

  // A step of the clock: stepped time only.
  function classStep() {
    clock++;
    if (left > 0) {
      if (--left === 0) crowd.changing = false;
    } else if (clock >= nextAt) startChange();
    if (waysDone < between.length) {
      measure(ways[waysDone], between[waysDone].node);
      if (++waysDone === between.length) {
        for (let k = 0; k < between.length; k++) {
          linked[k] = 0;
          for (let to = 0; to < between.length; to++) if (to !== k && ways[to][between[k].node] < Infinity) linked[k] = 1;
          links += linked[k];
        }
        turnOut();
      }
    }
  }

  // Those already out and near you set off for one of the doors too, so that the change is seen at once.
  function turnOut() {
    const you = world.player, n = between.length;
    for (let i = 0; links && i < crowd.count; i++) {
      if (leaving[i] || stand[i] > 0 || (x[i] - you.x) ** 2 + (z[i] - you.z) ** 2 > CLASSES.turn * CLASSES.turn) continue;
      const node = farNode(edge[i], dir[i]);
      // the further of those there is a way to, so that they are a while on it
      let to = -1;
      for (let k = 0; k < n; k++) if (ways[k][node] < Infinity && (to < 0 || (ways[k][node] > ways[to][node] && rand() < 0.7))) to = k;
      if (to < 0) continue;
      goal[i] = to; best[i] = Infinity; since[i] = clock;
      planNode[i] = -1;
      plan(i);
    }
  }

  // One walker out of a hall, bound for another. -> false where no door walked between is near any more
  function fromHall() {
    const you = world.player, n = between.length, first = (rand() * n) | 0;
    let nearBy = false;
    for (let t = 0; t < n; t++) {
      const k = (first + t) % n, hall = between[k];
      if (!linked[k] || doorFar(hall, you.x, you.z) > CLASSES.near) continue;
      nearBy = true;
      const S = settled[hall.edge];
      if (!S || !open(hall.edge)) continue;
      along(S, hall.dir > 0 ? 0 : S.len);
      if (!roomAt(P[0], P[1], P[2], 8)) continue;
      let to = (rand() * n) | 0;
      while (to === k || !(ways[to][hall.node] < Infinity)) to = (to + 1) % n;
      const i = crowd.count++;
      make(i, hall.edge, hall.dir > 0 ? 0 : S.len, hall.dir);
      stands(i);
      w[i] = base[i];
      goal[i] = to; best[i] = Infinity;
      plan(i);
      return true;
    }
    return nearBy;
  }

  // ---- Choosing the way on.
  const choices = [], weights = new Float64Array(64);
  function choose(from, d, noCrossing, way) {
    const node = farNode(from, d), list = graph.at(node), S = settledEdge(from);
    along(S, d > 0 ? S.len : 0);
    const hx = P[3] * d, hz = P[4] * d, onCrossing = (E[from].flags & F.CROSSING) !== 0;
    choices.length = 0;
    let sum = 0, kerbHere = false;
    for (let i = 0; i < list.length; i++) if (list[i] !== from && !(E[list[i]].flags & F.CROSSING) && open(list[i])) kerbHere = true;
    // From a crosswalk with lights the only other crossing taken is the rest of it: to another one waits at a kerb. Where
    // the walks fork in the road and none goes straight on, one that runs the same way.
    const lit = onCrossing && light(from) !== null, straight = lit ? straightOn(graph, from, node) : -1;
    let same = false;
    for (let i = 0; lit && !kerbHere && straight < 0 && i < list.length; i++) {
      const id = list[i];
      if (id !== from && E[id].flags & F.CROSSING && open(id) && light(id) !== null && aligned(from, id)) same = true;
    }
    for (let i = 0; i < list.length && choices.length < 64; i++) {
      const id = list[i];
      if (id === from || !open(id)) continue;
      const crossing = (E[id].flags & F.CROSSING) !== 0;
      // in the middle of a run of crossings there is only on
      if (noCrossing && crossing && !(onCrossing && !kerbHere)) continue;
      if (!onCrossing && forked(id)) continue;
      if (onCrossing && !kerbHere && !crossing) continue;
      if (onCrossing && crossing && id !== straight) {
        if (kerbHere ? light(id) !== null : straight >= 0) continue;
        if (same && (light(id) === null || !aligned(from, id))) continue;
      }
      leaveHeading(id, node);
      let weight = 1.5 + hx * P[3] + hz * P[4];
      if (onCrossing && !kerbHere) weight **= 8;
      weights[choices.length] = weight;
      sum += weight;
      choices.push(id);
    }
    // bound for a door: the way that brings it nearest
    if (way) {
      let pick = -1, least = Infinity;
      for (let i = 0; i < choices.length; i++) {
        const far = E[choices[i]].len + way[other(choices[i], node)];
        if (far < least) { least = far; pick = choices[i]; }
      }
      if (pick >= 0) return pick;
    }
    let r = rand() * sum;
    for (let i = 0; i < choices.length; i++) { r -= weights[i]; if (r <= 0) return choices[i]; }
    return choices.length ? choices[choices.length - 1] : -1;
  }

  // The way on for walker i from the edge it is on; a pair takes the same.
  function plan(i) {
    const node = farNode(edge[i], dir[i]);
    let n = -1;
    if (planNode[i] === node && planEdge[i] !== edge[i] && graph.at(node).includes(planEdge[i]) && open(planEdge[i])) n = planEdge[i];
    else {
      let way = null;
      if (goal[i] >= 0) {
        // one that has got no nearer for long gives its door up
        const far = ways[goal[i]][node];
        if (far < best[i] - 0.5) { best[i] = far; since[i] = clock; }
        else if (clock - since[i] > CLASSES.lost / DT) goal[i] = -1;
        if (goal[i] >= 0) way = ways[goal[i]];
      }
      n = choose(edge[i], dir[i], back[i] === 1, way);
    }
    next[i] = n;
    const j = partner[i];
    if (j >= 0 && n >= 0) { planNode[j] = node; planEdge[j] = n; }
  }

  // The crossing at `node` if, but for the edge come by, there is no way on there but over the road; else -1.
  function onlyCrossing(node, from) {
    const list = graph.at(node);
    let found = -1;
    for (let i = 0; i < list.length; i++) {
      if (list[i] === from) continue;
      if (!(E[list[i]].flags & F.CROSSING)) return -1;
      found = list[i];
    }
    return found >= 0 && open(found) && !forked(found) ? found : -1;
  }

  // ---- A run of crossings from the kerb at `node` along edge `first`: its edges, its length and its far end.
  const run = new Int32Array(8);
  let runCount = 0, runLength = 0, runEnd = 0;
  function runFrom(first, node) {
    runCount = 0; runLength = 0;
    let id = first, at = node;
    while (runCount < run.length) {
      run[runCount++] = id;
      runLength += E[id].len;
      at = E[id].a === at ? E[id].b : E[id].a;
      const list = graph.at(at);
      let on = -1, off_ = false;
      for (let i = 0; i < list.length; i++) {
        if (!(E[list[i]].flags & F.CROSSING)) off_ = true;
        else if (list[i] !== id) on = list[i];
      }
      if (off_ || on < 0) break;
      id = on;
    }
    runEnd = at;
  }

  // Whether no car is toward the crossing of the run, seen from height `h`, and none stands on it.
  function clear(h) {
    const cars = world.cars;
    for (let c = 0; c < cars.length; c++) {
      const car = cars[c], speed = Math.abs(car.u), length = car.length || CAR_LENGTH, wide = car.width || CAR_WIDTH;
      if (Math.abs((car.gy ?? car.y) - h) > 2.5) continue;
      const hx = Math.sin(car.yaw), hz = -Math.cos(car.yaw), moving = speed > 0.5;
      const s = moving && car.u < 0 ? -1 : 1;
      const ahead = moving ? speed * (runLength / 1.5 + 2) + 3 : length / 2 + PEOPLE.carGap;
      const behind = moving ? length / 2 : length / 2 + PEOPLE.carGap;
      const x0 = car.x - hx * s * behind, z0 = car.z - hz * s * behind, x1 = car.x + hx * s * ahead, z1 = car.z + hz * s * ahead;
      const near = wide / 2 + (moving ? 0.3 : PEOPLE.carGap);
      if (onRun(x0, z0, x1, z1, near)) return false;
      // one that says where it is going (shared/traffic.js: way, x and z of places on from its front) may turn onto it
      if (!moving || !car.wayN) continue;
      let ax = car.x, az = car.z;
      for (let i = 0, far = length / 2; i < car.wayN && far < ahead; i++) {
        const bx = car.way[2 * i], bz = car.way[2 * i + 1];
        if (onRun(ax, az, bx, bz, far < speed * WAY_SOON + 6 ? WAY_GAP : near)) return false;
        if (i) far += Math.hypot(bx - ax, bz - az);
        ax = bx; az = bz;
      }
    }
    return true;
  }
  function onRun(x0, z0, x1, z1, near) {
    for (let k = 0; k < runCount; k++) {
      const q = E[run[k]].pts;
      for (let i = 3; i < q.length; i += 3) if (segGap(x0, z0, x1, z1, q[i - 3], q[i - 1], q[i], q[i + 2]) < near) return true;
    }
    return false;
  }

  // ---- The one test of a move from (M[0], M[1]) at height M[5] to (M[2], M[3]) at height M[4]. (Numbers go through M,
  // so that a step makes no garbage.) The place tested is the one that will be kept: x, y, z are Float32, and rounding
  // one that is just clear of a car could put it inside.
  const M = new Float64Array(6);
  function free(i) {
    const ax = M[0], az = M[1], bx = Math.fround(M[2]), bz = Math.fround(M[3]), h = Math.fround(M[4]);
    const cars = world.cars;
    for (let c = 0; c < cars.length; c++) {
      const now = carDepth(cars[c], bx, h, bz);
      if (now > 0) {
        const was = carDepth(cars[c], ax, M[5], az);
        if (!(was > 0 && now < was)) return false;
      }
    }
    const you = world.player;
    if (you.onFoot && Math.abs(you.y - h) < 2) {
      const r = YOU + PEOPLE.body, d2 = (bx - you.x) ** 2 + (bz - you.z) ** 2;
      if (d2 < r * r && d2 < (ax - you.x) ** 2 + (az - you.z) ** 2) return false;
    }
    for (let j = 0; j < crowd.count; j++) {
      if (j === i) continue;
      const dx = bx - x[j], dz = bz - z[j];
      if (dx > 0.6 || dx < -0.6 || dz > 0.6 || dz < -0.6 || Math.abs(y[j] - h) >= 2 || leaving[j]) continue;
      // those who must get by overlap: on a path kept to, and a walker on a crossing past one waiting
      const kept_ = i >= 0 && (E[edge[i]].flags | E[edge[j]].flags) & F.NOSTAND;
      if (kept_ || (brush[i] && mate[i] === uid[j])) continue;
      if (committed[i] && state[j] === STATE.wait) continue;
      if (i >= 0 && through[i] > 0) continue;
      let r = (stuck[i] > 3 ? 0.2 : PEOPLE.body) + (stuck[j] > 3 ? 0.2 : PEOPLE.body);
      if (partner[i] === j) r = 0.3;
      // nobody walks or stands into one waiting at a kerb, however long held up
      if (state[j] === STATE.wait) r = 2 * PEOPLE.body;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r && d2 < (ax - x[j]) ** 2 + (az - z[j]) ** 2 - 1e-12) return false;
    }
    return true;
  }

  // ---- Where the path ahead of walker i (this edge, then the next) comes nearest to (qx, qz):
  // Q[0] metres ahead (less than 0: behind), Q[1] to the right of it, Q[2] the edge, Q[3] how far past an end of what was
  // looked at it lies.
  const Q = new Float64Array(4);
  function onPath(i, qx, qz) {
    let best = Infinity, id = edge[i], d = dir[i], S = settled[id], from = U[i], done = 0;
    for (let hop = 0; hop < 2; hop++) {
      for (let k = 1; k < S.n; k++) {
        const a = d > 0 ? k : S.n - k, b = a - 1; // the piece, from the far point (a or b) in the way walked
        const p0 = d > 0 ? b : a, p1 = d > 0 ? a : b;
        const s0 = d > 0 ? S.s[p0] - from : from - S.s[p0], s1 = d > 0 ? S.s[p1] - from : from - S.s[p1];
        if (s1 < 0) continue;
        const L = s1 - s0;
        if (L < 1e-6) continue;
        const hx = (S.x[p1] - S.x[p0]) / L, hz = (S.z[p1] - S.z[p0]) / L, along_ = (qx - S.x[p0]) * hx + (qz - S.z[p0]) * hz;
        const t = clamp(along_, Math.max(0, -s0), L), ex = qx - S.x[p0] - hx * t, ez = qz - S.z[p0] - hz * t, d2 = ex * ex + ez * ez;
        if (d2 < best) {
          best = d2;
          // behind the walker, the metres are those along the heading
          Q[0] = done + s0 + (t <= Math.max(0, -s0) + 1e-9 && hop === 0 && s0 <= 0 ? along_ : t);
          Q[1] = (qz - S.z[p0]) * hx - (qx - S.x[p0]) * hz;
          Q[2] = id;
          Q[3] = Math.sqrt(Math.max(0, d2 - Q[1] * Q[1]));
        }
        if (done + s1 > 8) break;
      }
      const n = next[i];
      if (hop > 0 || n < 0 || !settled[n]) break;
      done = d > 0 ? S.len - U[i] : U[i];
      d = dirFrom(n, farNode(id, d));
      id = n; S = settled[n]; from = d > 0 ? 0 : S.len;
    }
  }

  // The share of its side offset a walker may have `u` metres along edge `id`: all, but for the last way to a door.
  function doorShare(id, u) {
    const flags = E[id].flags;
    let near = DOOR_EASE;
    if (flags & F.DOOR_A) near = Math.min(near, u);
    if (flags & F.DOOR_B) near = Math.min(near, settled[id].len - u);
    return Math.max(0, near) / DOOR_EASE;
  }

  // ---- Making and removing.
  function make(i, id, u, d) {
    for (const a of all) a[i] = 0;
    partner[i] = next[i] = cross[i] = kerb[i] = planNode[i] = goal[i] = -1;
    uid[i] = ++made;
    edge[i] = id; U[i] = u; dir[i] = d;
    base[i] = clamp(1.35 + 0.15 * normal(), 1.0, 1.7);
    height[i] = clamp(1.71 + 0.075 * normal(), 1.55, 1.92);
    width[i] = 0.88 + 0.27 * rand();
    phase[i] = rand();
    const at = 6 * i;
    look[at] = rand() * LOOK.skin;
    look[at + 1] = rand() * LOOK.hair;
    look[at + 2] = rand() * LOOK.head;
    look[at + 3] = rand() * LOOK.top;
    look[at + 4] = rand() * LOOK.trousers;
    look[at + 5] = (rand() < (E[id].weight >= 1 ? 0.55 : 0.2) ? 1 : 0) | (rand() < 0.25 ? 2 : 0) | (((rand() * LOOK.cut) | 0) << 2);
  }

  // Puts walker i where its edge, place and offset say, at once.
  function stands(i) {
    const S = settled[edge[i]];
    along(S, U[i]);
    const hx = P[3] * dir[i], hz = P[4] * dir[i];
    rx[i] = -hz; rz[i] = hx;
    x[i] = px[i] = P[0] + rx[i] * off[i];
    y[i] = py[i] = P[1];
    z[i] = pz[i] = P[2] + rz[i] * off[i];
    yaw[i] = pyaw[i] = Math.atan2(hx, -hz);
  }

  function remove(i) {
    const last = --crowd.count, j = partner[i];
    if (j >= 0) { partner[j] = -1; follows[j] = 0; }
    if (i === last) return;
    for (const a of all) a[i] = a[last];
    for (let k = 0; k < 6; k++) look[6 * i + k] = look[6 * last + k];
    if (partner[i] >= 0) partner[partner[i]] = i;
  }

  crowd.put = ({ edge: id, s, dir: d = 1, speed, next: n, stand: seconds }) => {
    const S = settledEdge(id), i = crowd.count++;
    make(i, id, d > 0 ? s : S.len - s, d);
    if (speed !== undefined) base[i] = speed;
    w[i] = base[i];
    fade[i] = 1;
    off[i] = (d > 0 ? S.kr : S.kl) * doorShare(id, U[i]);
    if (seconds) { stand[i] = seconds; state[i] = STATE.stand; w[i] = 0; }
    stands(i);
    if (n !== undefined) next[i] = n; else plan(i);
    return i;
  };

  crowd.edgeAt = (id) => {
    const S = settledEdge(id);
    return { closed: S.closed, keep: [S.kr, S.kl], aside: [S.ar, S.al] };
  };

  // ---- Who is near, and how many there should be.
  const near = [], queue = [];
  const cum = new Float64Array(E.length);
  const kept = []; // edges that have been settled, to be dropped when a tile under them leaves
  let queued = new Uint8Array(E.length), keptAt = 0, total = 0, ticks = 0;
  const isKept = new Uint8Array(E.length);

  const ready = (S) => env.ready(S.x[0], S.z[0]) && env.ready(S.x[S.n - 1], S.z[S.n - 1]) && env.ready(S.x[S.n >> 1], S.z[S.n >> 1]);
  const edgeReady = (id) => {
    const q = E[id].pts, n = q.length;
    return env.ready(q[0], q[2]) && env.ready(q[n - 3], q[n - 1]);
  };
  function drop(id) {
    settled[id] = null;
    for (let i = crowd.count - 1; i >= 0; i--) {
      if (edge[i] === id) remove(i);
      else if (next[i] === id) next[i] = -1;
    }
  }

  function refresh() {
    const you = world.player;
    graph.near(you.x, you.z, PEOPLE.radius, near);
    total = 0;
    let weighted = 0;
    for (let k = 0; k < near.length; k++) {
      const id = near[k], e = E[id], S = settled[id];
      if (!S && !queued[id] && edgeReady(id)) { queued[id] = 1; queue.push(id); }
      const counts = !(S && S.closed) && edgeReady(id);
      if (counts) weighted += e.len * e.weight;
      if (counts && !(e.flags & F.CROSSING)) total += e.len * e.weight;
      cum[k] = total;
    }
    const share = classes && !crowd.changing ? CLASSES.between : 1;
    crowd.target = fill ? Math.round(share * cap * Math.min(1, weighted / PEOPLE.full)) : 0;
    for (let k = Math.min(200, kept.length); k > 0 && kept.length; k--) {
      keptAt = (keptAt + 1) % kept.length;
      const id = kept[keptAt], S = settled[id];
      if (S && !ready(S)) drop(id);
      if (!settled[id]) { isKept[id] = 0; kept[keptAt] = kept[kept.length - 1]; kept.pop(); }
    }
  }
  function keepTrack(id) {
    if (!isKept[id]) { isKept[id] = 1; kept.push(id); }
  }
  function settleSome(budget) {
    while (queue.length && budget > 0) {
      const id = queue.pop();
      queued[id] = 0;
      if (!settled[id] && edgeReady(id)) budget -= settle(id);
    }
  }

  // ---- Appearing.
  const doors = new Int32Array(8);
  let doorCount = 0, tries = 0, looked = 0;

  // Whether (qx, qz) is where nobody sees someone come or go. `walls`: whether to look for a wall between.
  function unseen(qx, qy, qz, walls) {
    const view = world.view, you = world.player;
    const vx = qx - view.x, vz = qz - view.z, d = Math.min(Math.hypot(vx, vz), Math.hypot(qx - you.x, qz - you.z));
    if (d > 100) return true;
    if (d > 40) {
      const cos = Math.cos(Math.min(Math.PI, Math.acos(view.cosHalf) + VIEW_MORE));
      if (vx * view.dx + vz * view.dz < cos * Math.hypot(vx, vz)) return true;
    }
    if (d > 25 && walls && tries < 4) {
      tries++;
      return segmentHit(view.x, view.z, qx, qz, env.walls(view.x, view.z, qy)) !== null;
    }
    return false;
  }

  function roomAt(qx, qy, qz, fromYou) {
    const you = world.player;
    if (Math.hypot(qx - you.x, qz - you.z) < fromYou) return false;
    for (let j = 0; j < crowd.count; j++) if ((qx - x[j]) ** 2 + (qz - z[j]) ** 2 < 9 && Math.abs(qy - y[j]) < 2) return false;
    for (let c = 0; c < world.cars.length; c++) {
      const car = world.cars[c];
      if (Math.abs(qy - (car.gy ?? car.y)) > 2) continue;
      const hx = Math.sin(car.yaw), hz = -Math.cos(car.yaw), cx = qx - car.x, cz = qz - car.z;
      if (Math.abs(cx * hx + cz * hz) < (car.length || CAR_LENGTH) / 2 + 3 && Math.abs(cz * hx - cx * hz) < (car.width || CAR_WIDTH) / 2 + 3) return false;
    }
    return true;
  }

  const standing = () => {
    let n = 0;
    for (let i = 0; i < crowd.count; i++) if (stand[i] > 0) n++;
    return n;
  };
  function mayStand(i) {
    const e = E[edge[i]], S = settled[edge[i]];
    if (partner[i] >= 0 || goal[i] >= 0 || (e.flags & (F.NOSTAND | F.CROSSING | F.STEPS)) || (dir[i] > 0 ? S.kr : S.kl) < 0.4 - 1e-6) return false;
    if (S.len > 6 && (U[i] < 3 || U[i] > S.len - 3)) return false;
    along(S, U[i]);
    const sx = P[0] - P[4] * dir[i] * off[i], sz = P[2] + P[3] * dir[i] * off[i];
    for (const f of env.surfaces(sx, sz)) if (f.ring && inRing(f.ring, sx, sz)) return false;
    return standing() < Math.floor(0.08 * crowd.count);
  }

  // One more walker, or a pair. `seen`: at the start, when nothing is being looked at.
  function spawn(atOnce) {
    if (total <= 0) return false;
    let id = -1, u = 0, d = 1, door = false;
    const you = world.player;
    if (!atOnce && doorCount > 0 && rand() < 0.5) {
      const code = doors[--doorCount];
      id = code >> 1; door = true;
      if (!settled[id] || !open(id)) return false;
      d = code & 1 ? -1 : 1;
      u = d > 0 ? 0 : settled[id].len;
    } else {
      const r = rand() * total;
      let lo = 0, hi = near.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] > r) hi = m; else lo = m + 1; }
      id = near[lo];
      if ((E[id].flags & F.CROSSING) || !settled[id] || !open(id)) return false;
      u = rand() * settled[id].len;
      d = rand() < 0.5 ? 1 : -1;
    }
    const S = settled[id], e = E[id];
    along(S, u);
    let qx = P[0], qy = P[1], qz = P[2];
    if (!atOnce && !door && !unseen(qx, qy, qz, true)) {
      // or out of one of its doors, seen or not
      const a = (e.flags & F.DOOR_A) !== 0, b = (e.flags & F.DOOR_B) !== 0;
      if (!a && !b) return false;
      door = true;
      d = a ? 1 : -1;
      u = d > 0 ? 0 : S.len;
      along(S, u);
      qx = P[0]; qy = P[1]; qz = P[2];
    }
    if (door && !roomAt(qx, qy, qz, 8)) return false;
    const o = (d > 0 ? S.kr : S.kl) * doorShare(id, u);
    const hx = P[3] * d, hz = P[4] * d;
    qx -= hz * o; qz += hx * o;
    if (!roomAt(qx, qy, qz, atOnce ? 3 : 8) || Math.hypot(qx - you.x, qz - you.z) > PEOPLE.gone) return false;

    const i = crowd.count++;
    make(i, id, u, d);
    off[i] = o;
    stands(i);
    w[i] = base[i];
    fade[i] = atOnce ? 1 : 0;
    plan(i);
    // one walker in three is in a pair
    if (!door && crowd.count < Math.min(cap, crowd.target) && rand() < 0.2) {
      const limit = o, behind = limit < 0.3, fu = behind ? u - 0.9 * d : u;
      if (fu >= 0 && fu <= S.len) {
        const fo = behind ? o : Math.max(o - 0.65, -(d > 0 ? S.kl : S.kr));
        along(S, fu);
        const fx = P[0] - P[4] * d * fo, fz = P[2] + P[3] * d * fo;
        M[0] = M[2] = fx; M[1] = M[3] = fz; M[4] = M[5] = P[1];
        // the second too only where nobody sees them come
        if (free(-1) && (atOnce || (unseen(fx, P[1], fz, true) && Math.hypot(fx - you.x, fz - you.z) >= 8))) {
          const j = crowd.count++;
          make(j, id, fu, d);
          off[j] = fo;
          stands(j);
          base[i] *= 0.9;
          base[j] = base[i];
          w[i] = w[j] = base[i];
          fade[j] = fade[i];
          phase[j] = (phase[i] + 0.2 * rand()) % 1;
          partner[i] = j; partner[j] = i; follows[j] = 1;
          next[j] = next[i];
          return true;
        }
      }
    }
    if (rand() < (atOnce ? 0.08 : 0.04) && mayStand(i)) {
      stand[i] = 5 + 25 * rand();
      state[i] = STATE.stand;
      w[i] = 0;
    }
    return true;
  }

  function turnRound(i) {
    turning[i] = 1;
    const j = partner[i];
    if (j >= 0 && dir[j] * dir[i] > 0 && edge[j] === edge[i]) turning[j] = 1;
  }
  function flip(i) {
    turning[i] = 0;
    dir[i] = -dir[i];
    off[i] = -off[i]; rx[i] = -rx[i]; rz[i] = -rz[i];
    side[i] = -side[i];
    if (committed[i]) back[i] = 1;
    else { cross[i] = -1; kerb[i] = -1; }
    stand[i] = onIt[i] = youT[i] = parked[i] = stuck[i] = wait[i] = 0;
    state[i] = committed[i] ? STATE.back : STATE.walk;
    w[i] = Math.max(w[i], 0.15);
    cool[i] = 1;
    planNode[i] = -1;
    plan(i);
  }

  // ---- One walker, one step. The numbers its parts share are in C.
  const C = new Float64Array(12);
  const HX = 0, HZ = 1, KR = 2, KL = 3, AR = 4, AL = 5, TARGET = 6, RATE = 7, VDES = 8, SPEED = 9, BX = 10, BZ = 11;

  // Where the walker is, what its edge allows it and the pace it would go.
  function start(i) {
    let id = edge[i], S = settled[id];
    const e = E[id], flags = e.flags, d = dir[i], crossing = (flags & F.CROSSING) !== 0, noStand = (flags & F.NOSTAND) !== 0;
    const left = d > 0 ? S.len - U[i] : U[i]; // to the end of the edge
    along(S, U[i]);
    C[HX] = P[3] * d; C[HZ] = P[4] * d; C[BX] = P[0]; C[BZ] = P[2];
    const doorAhead = (flags & (d > 0 ? F.DOOR_B : F.DOOR_A)) !== 0;

    C[KR] = d > 0 ? S.kr : S.kl; C[KL] = d > 0 ? S.kl : S.kr;
    C[AR] = d > 0 ? S.ar : S.al; C[AL] = d > 0 ? S.al : S.ar;
    // near the end, within what the next edge allows too
    let n = next[i];
    if (n >= 0 && !settled[n]) { if (edgeReady(n)) settle(n); else n = next[i] = -1; }
    if (n >= 0 && left < 1.5) {
      const N = settled[n], nd = dirFrom(n, farNode(id, d));
      C[KR] = Math.min(C[KR], nd > 0 ? N.kr : N.kl); C[KL] = Math.min(C[KL], nd > 0 ? N.kl : N.kr);
      C[AR] = Math.min(C[AR], nd > 0 ? N.ar : N.al); C[AL] = Math.min(C[AL], nd > 0 ? N.al : N.ar);
    }

    const j = partner[i];
    if (j >= 0 && (x[j] - x[i]) ** 2 + (z[j] - z[i]) ** 2 > 16) { partner[j] = -1; follows[j] = 0; partner[i] = -1; follows[i] = 0; }

    const share = doorShare(id, U[i]);
    if (share < 1) { C[KR] *= share; C[KL] *= share; C[AR] *= share; C[AL] *= share; }

    C[TARGET] = C[KR]; C[RATE] = DRIFT;
    let speed = base[i];
    if (crossing) speed = Math.max(speed, 1.5);
    if (partner[i] >= 0 && follows[i]) {
      const p = partner[i], single = C[KR] < 0.3;
      if (!single) C[TARGET] = Math.max(-C[KL], C[KR] - 0.65);
      // one behind the other too where, on a path kept to, the two have come to walk in one line
      const behind = single || (noStand && Math.abs((z[p] - z[i]) * C[HX] - (x[p] - x[i]) * C[HZ]) < 0.4);
      let gap = (x[p] - x[i]) * C[HX] + (z[p] - z[i]) * C[HZ] - (behind ? 0.9 : 0);
      // whoever is in front leads
      if (behind && gap < -1.2) { follows[i] = 0; follows[p] = 1; gap = 0; }
      speed = Math.max(noStand ? 0.7 : 0, w[p] + clamp(gap, -0.5, 0.4));
      if (crossing) speed = Math.max(speed, 1.5);
    }
    C[SPEED] = C[VDES] = speed;
    if (brush[i]) brush[i]--;
    if (cool[i] > 0) cool[i] -= DT;
  }

  // Standing about, and the kerb.
  function atKerb(i) {
    const id = edge[i], S = settled[id];
    const e = E[id], flags = e.flags;
    const d = dir[i];
    const crossing = (flags & F.CROSSING) !== 0;
    const noStand = (flags & F.NOSTAND) !== 0;
    const left = d > 0 ? S.len - U[i] : U[i]; // to the end of the edge
    const h = y[i];
    let n = next[i];
    const mayTurn = !turning[i] && cool[i] <= 0;
    // ---- standing
    if (stand[i] > 0) {
      C[VDES] = 0;
      state[i] = STATE.stand;
      if (w[i] < 0.05) stand[i] -= DT;
      if (stand[i] <= 0) { stand[i] = 0; state[i] = STATE.walk; }
    } else if (fill && !committed[i] && !leaving[i] && rand() < DT / 90 && mayStand(i)) stand[i] = 5 + 25 * rand();

    // one that set off at walk and has not reached the road when it is over, and can still stop, waits after all
    if (committed[i] && byLight[i] && !crossing && !back[i] && cross[i] >= 0 && (w[i] * w[i]) / (2 * ACCEL) <= left && light(cross[i]) === 'wait') {
      committed[i] = 0; cross[i] = kerb[i] = -1; state[i] = STATE.walk;
    }

    // ---- the kerb: stop short of a run of crossings until no car is toward it
    let over = -1, node = -1, to = 0; // the crossing ahead, its kerb, and the way to where they wait
    if (!committed[i] && !crossing && !turning[i] && n >= 0 && stand[i] === 0) {
      if (E[n].flags & F.CROSSING) { over = n; node = farNode(id, d); to = left - KERB; }
      else if (E[n].len < 3) {
        node = farNode(n, dirFrom(n, farNode(id, d)));
        over = onlyCrossing(node, n);
        to = left + E[n].len - KERB;
      }
    }
    if (over >= 0) {
      const short = noStand || (E[over].flags & F.NOSTAND) !== 0;
      runFrom(over, node);
      const lamp = light(over), go = lamp === null ? clear(h) : lamp === 'walk';
      byLight[i] = lamp === null ? 0 : 1;
      // they set off only where they could still have stopped
      if (go && (to <= (w[i] * w[i]) / (2 * ACCEL) + 0.05 || state[i] === STATE.wait)) {
        committed[i] = 1; cross[i] = over; kerb[i] = node; state[i] = STATE.cross; wait[i] = 0;
        if (over !== n) { planNode[i] = node; planEdge[i] = over; }
      } else if (!go) {
        let waiting = 0, taken = 0;
        for (let k = 0; k < crowd.count; k++) if (k !== i && state[k] === STATE.wait && kerb[k] === node) { waiting++; taken |= 1 << slot[k]; }
        if (short) {
          // nobody halts here: back before the kerb
          if (to < 3 && mayTurn) turnRound(i);
        } else if (state[i] !== STATE.wait && to < 2 && waiting >= KERB_MOST) {
          // no room at this kerb: off before it
          const other = over === n ? choose(id, d, true) : -1;
          if (other >= 0) next[i] = other; else if (mayTurn) turnRound(i);
        } else {
          C[VDES] = Math.min(C[VDES], Math.sqrt(2 * ACCEL * Math.max(0, to)));
          if ((to < 0.1 && w[i] < 0.3) || (to < 1.5 && v[i] < 0.05 && w[i] < 0.1)) {
            if (state[i] !== STATE.wait) {
              state[i] = STATE.wait; kerb[i] = node; cross[i] = over;
              slot[i] = !(taken & 1) ? 0 : !(taken & 2) ? 1 : 2;
            }
            C[VDES] = 0;
          }
        }
      }
    }
    if (state[i] === STATE.wait) {
      wait[i] += DT;
      C[VDES] = 0;
      // side by side
      C[TARGET] = clamp(slot[i] === 0 ? 0 : slot[i] === 1 ? -0.6 : 0.6, -C[AL], C[AR]);
      // one waiting for a light stays for it
      if (wait[i] > KERB_WAIT && !(byLight[i] && over >= 0) && !turning[i]) turnRound(i);
    }
    if (crossing && committed[i]) {
      state[i] = back[i] ? STATE.back : STATE.cross;
      onIt[i] = w[i] < 0.2 ? onIt[i] + DT : 0;
      if (onIt[i] > 1 && mayTurn) turnRound(i);
    }
  }

  // The others ahead.
  function others(i) {
    const id = edge[i], S = settled[id];
    const d = dir[i];
    const e = E[id], flags = e.flags;
    const crossing = (flags & F.CROSSING) !== 0;
    const noStand = (flags & F.NOSTAND) !== 0;
    const h = y[i];
    const still = stand[i] > 0 || state[i] === STATE.wait;
    // ---- the others ahead
    if (holdT[i] > 0) { holdT[i] -= DT; C[TARGET] = side[i]; C[RATE] = ASIDE; }
    let by = Infinity, byAcross = 0; // the nearest body close enough to be holding this one up
    let knot = 0;
    if (through[i] > 0) through[i] -= DT;
    let met = Infinity; // and the nearest of those brushed past
    for (let k = 0; k < crowd.count; k++) {
      if (k === i || k === partner[i] || leaving[k]) continue;
      const qx = x[k] - x[i], qz = z[k] - z[i];
      if (qx > PEOPLE.reach || qx < -PEOPLE.reach || qz > PEOPLE.reach || qz < -PEOPLE.reach || Math.abs(y[k] - h) >= 2) continue;
      const ahead = qx * C[HX] + qz * C[HZ], across = qz * C[HX] - qx * C[HZ];
      // on a path kept to, where bodies may overlap, the one behind drops back out of the one ahead
      if (noStand && !still && ahead < 0.55 && (ahead > 0 || (ahead === 0 && k > i)) && Math.abs(across) < 0.4
        && Math.sin(yaw[k]) * C[HX] - Math.cos(yaw[k]) * C[HZ] > 0) C[VDES] = Math.min(C[VDES], 0.55);
      const gap2 = qx * qx + qz * qz;
      if (gap2 < by) { by = gap2; byAcross = across; }
      if (gap2 < 1) knot++;
      if (ahead <= 0 || ahead > PEOPLE.reach || Math.abs(across) > 2.5) continue;
      const kx = Math.sin(yaw[k]), kz = -Math.cos(yaw[k]), kw = v[k], oncoming = kx * C[HX] + kz * C[HZ] < 0 && state[k] !== STATE.stand && state[k] !== STATE.wait;
      const dvx = kx * kw - C[HX] * w[i], dvz = kz * kw - C[HZ] * w[i], dv2 = dvx * dvx + dvz * dvz;
      const t = dv2 > 1e-6 ? clamp(-(qx * dvx + qz * dvz) / dv2, 0, 3) : 0;
      const cx = qx + dvx * t, cz = qz + dvz * t;
      if (cx * cx + cz * cz >= 0.55 * 0.55) continue;
      if (still) continue;
      if (through[i] > 0) { brush[i] = 1; continue; }
      // the other's offset, in this walker's frame, and what each side could give
      const theirs = off[i] + across;
      if (oncoming) {
        // face to face and held up: shoulders turned, they go by
        if (stuck[i] > 1) brush[i] = 45;
        // it goes through the nearest of those it meets like this and through nobody else; once by, through the next one
        if (brush[i] && gap2 < met) { met = gap2; mate[i] = uid[k]; }
        const other = settled[edge[k]], ko = dir[k] > 0 ? other.ar : other.al;
        if (C[AR] + ko < 0.52) {
          if (noStand) {
            // they turn their shoulders and brush past
            brush[i] ||= 1;
            continue;
          }
        }
        side[i] = clamp(Math.max(C[KR], 0.33, 0.6 - ko), -C[AL], C[AR]);
        C[TARGET] = side[i]; holdT[i] = 1; C[RATE] = ASIDE;
      } else if (kw < C[SPEED] - 0.05 || state[k] === STATE.stand || state[k] === STATE.wait) {
        const pass = theirs - 0.6, right = theirs + 0.6;
        if (pass >= -C[KL]) { side[i] = pass; C[TARGET] = pass; holdT[i] = 1; }
        else if ((state[k] === STATE.stand || state[k] === STATE.wait) && right <= C[AR]) { side[i] = right; C[TARGET] = right; holdT[i] = 1; C[RATE] = ASIDE; }
        else if (Math.abs(theirs - off[i]) < 0.55) {
          let follow = Math.max(0, ahead - 0.6);
          if (noStand) follow = Math.max(follow, Math.max(0.6, Math.min(kw, C[SPEED])));
          // a crossing is not stopped on
          if (crossing && ahead > 0.6) follow = Math.max(follow, 0.6);
          C[VDES] = Math.min(C[VDES], follow);
        }
      }
    }
    if (still || Math.abs(U[i] - mark[i]) > KNOT_GAIN) { mark[i] = U[i]; held[i] = 0; }
    else if ((held[i] += DT) > KNOT_AFTER && knot > 1) through[i] = KNOT_FOR;
    // held up for a second: out of whoever's way, as far as there is room
    if (stuck[i] > 1 && !still && by < 0.7 * 0.7) { C[TARGET] = byAcross > 0.05 ? -C[AL] : C[AR]; C[RATE] = ASIDE; side[i] = C[TARGET]; holdT[i] = 1; }
  }

  // You, who never give way.
  function player(i) {
    const you = world.player;
    const id = edge[i], S = settled[id];
    const d = dir[i];
    const e = E[id], flags = e.flags;
    const noStand = (flags & F.NOSTAND) !== 0;
    const h = y[i];
    const mayTurn = !turning[i] && cool[i] <= 0;
    // ---- you, who never give way
    if (you.onFoot && Math.abs(you.y - h) < 2 && (you.x - x[i]) ** 2 + (you.z - z[i]) ** 2 < 49) {
      onPath(i, you.x, you.z);
      let ahead = Q[0], theirs = Q[1];
      const about = E[Q[2]], S2 = settled[Q[2]];
      // where you will be when the two meet
      const closing = w[i] - (you.vx * C[HX] + you.vz * C[HZ]), t = closing > 0.3 ? clamp(ahead / closing, 0, 3) : 0;
      theirs += (you.vz * C[HX] - you.vx * C[HZ]) * t;
      const comingUp = ahead < 0 && closing < -0.3 && ahead / closing < 3;
      const normally = stand[i] > 0 ? (d > 0 ? S.kr : S.kl) : C[TARGET];
      if (Q[3] < 1 && ((ahead > -0.8 && ahead < PEOPLE.reach) || (comingUp && ahead > -PEOPLE.reach)) && (Math.abs(theirs - normally) < PAST_YOU || Math.abs(theirs - off[i]) < 0.7)) {
        const room = Q[2] === id ? C[AR] : Math.min(C[AR], d > 0 ? S2.ar : S2.al), roomL = Q[2] === id ? C[AL] : Math.min(C[AL], d > 0 ? S2.al : S2.ar);
        const right = theirs + PAST_YOU, leftOf = theirs - PAST_YOU, canR = right <= room + 1e-6, canL = leftOf >= -roomL - 1e-6;
        if (canR || canL) {
          C[TARGET] = canR && (!canL || Math.abs(right - off[i]) <= Math.abs(leftOf - off[i]) + 0.2) ? right : leftOf;
          C[RATE] = ASIDE; side[i] = C[TARGET]; holdT[i] = 0.3; youT[i] = 0;
        } else if (ahead > 0) {
          if (noStand || (about.flags & F.NOSTAND)) {
            if (ahead < 3 && mayTurn) turnRound(i);
          } else {
            C[VDES] = Math.min(C[VDES], Math.sqrt(2 * ACCEL * Math.max(0, ahead - 0.8)));
            if (w[i] < 0.1) {
              youT[i] += DT;
              if (youT[i] > 2 && mayTurn) turnRound(i);
            }
          }
        }
      } else youT[i] = 0;
    }
  }

  function cars(i) {
    const id = edge[i], S = settled[id];
    const d = dir[i];
    const e = E[id], flags = e.flags;
    const crossing = (flags & F.CROSSING) !== 0;
    const noStand = (flags & F.NOSTAND) !== 0;
    const h = y[i];
    const still = stand[i] > 0 || state[i] === STATE.wait;
    const mayTurn = !turning[i] && cool[i] <= 0;
    // ---- cars
    for (let c = 0; c < world.cars.length; c++) {
      const car = world.cars[c];
      if (Math.abs((car.gy ?? car.y) - h) > 2) continue;
      const qx = x[i] - car.x, qz = z[i] - car.z, length = car.length || CAR_LENGTH, wide = car.width || CAR_WIDTH, speed_ = Math.abs(car.u);
      const reach = length / 2 + speed_ * 3 + 3;
      if (qx * qx + qz * qz > (reach + 4) * (reach + 4)) continue;
      const s = car.u < 0 ? -1 : 1, fx = Math.sin(car.yaw) * s, fz = -Math.cos(car.yaw) * s;
      if (speed_ > 0.3) {
        // coming at them: aside, or on ahead of it, or stand
        if (committed[i] || state[i] === STATE.wait) continue;
        const a = qx * fx + qz * fz, b = qz * fx - qx * fz, clearBy = wide / 2 + PEOPLE.carGap + 0.1;
        if (a < -length / 2 || a - length / 2 > speed_ * 3 || Math.abs(b) >= clearBy) continue;
        // how far sideways of the car a metre of offset takes them
        const per = C[HX] * fx + C[HZ] * fz; // (-hz, hx) . (-fz, fx)
        const want = Math.abs(per) > 0.3 ? off[i] + ((b >= 0 ? clearBy : -clearBy) - b) / per : NaN;
        if (want <= C[AR] + 1e-6 && want >= -C[AL] - 1e-6) { C[TARGET] = want; C[RATE] = ASIDE; side[i] = want; holdT[i] = 1; }
        else if (per < -0.3) { if (mayTurn) turnRound(i); }
        else if (per < 0.3 && a - length / 2 > 0) {
          // it crosses their way
          if (noStand) { if (mayTurn) turnRound(i); }
          else if (Math.abs(b) >= wide / 2 + PEOPLE.carGap) C[VDES] = 0;
        }
        if (stand[i] > 0 && !(want <= C[AR] && want >= -C[AL])) { stand[i] = 0; state[i] = STATE.walk; }
      } else if (!still && qx * C[HX] + qz * C[HZ] < 0) { // one already past its middle just goes on
        // standing across the way: round it, or stop short and turn
        onPath(i, car.x, car.z);
        // one on a crossing ahead is the kerb rule's to judge
        if (Q[0] < -length || Q[0] > 6 || (!crossing && (E[Q[2]].flags & F.CROSSING))) continue;
        const ex = Math.abs(fx * C[HX] + fz * C[HZ]), ac = Math.abs(fz * C[HX] - fx * C[HZ]);
        const halfAlong = (length / 2) * ex + (wide / 2) * ac, halfAcross = (length / 2) * ac + (wide / 2) * ex;
        const gap = halfAcross + PEOPLE.carGap + 0.05, theirs = Q[1], to = Q[0] - halfAlong - PEOPLE.carGap - 0.05;
        if (Q[3] > halfAlong + PEOPLE.carGap || to < -2 * halfAlong || (Math.abs(theirs - C[TARGET]) >= gap && Math.abs(theirs - off[i]) >= gap)) continue;
        const right = theirs + gap, leftOf = theirs - gap;
        if (right <= C[AR]) { C[TARGET] = right; C[RATE] = ASIDE; side[i] = right; holdT[i] = 0.5; }
        else if (leftOf >= -C[AL]) { C[TARGET] = leftOf; C[RATE] = ASIDE; side[i] = leftOf; holdT[i] = 0.5; }
        else if (noStand) { if (to < 3 && to > -0.5 && mayTurn) turnRound(i); }
        else {
          C[VDES] = Math.min(C[VDES], Math.sqrt(2 * ACCEL * Math.max(0, to)));
          if (w[i] < 0.1 && to < 0.5) {
            parked[i] += DT;
            if (parked[i] > 2 && mayTurn) turnRound(i);
          }
        }
      }
    }
  }

  // The end of the way, and being held up.
  function ahead(i) {
    const id = edge[i], S = settled[id];
    const e = E[id], flags = e.flags;
    const d = dir[i];
    const left = d > 0 ? S.len - U[i] : U[i]; // to the end of the edge
    let n = next[i];
    const doorAhead = (flags & (d > 0 ? F.DOOR_B : F.DOOR_A)) !== 0;
    // ---- the end of the way
    if (n < 0 && !doorAhead && !turning[i] && left <= (w[i] * w[i]) / (2 * ACCEL) + 0.05) {
      plan(i);
      n = next[i];
      if (n < 0) turnRound(i);
    }
    if (n < 0 && doorAhead && left < 1.35 && !leaving[i]) {
      leaving[i] = 2; // by a door: it is given to the next once they are gone
    }

    // ---- held up
    if (stand[i] === 0 && state[i] !== STATE.wait && v[i] < 0.2 && !leaving[i]) stuck[i] += DT; else stuck[i] = 0;
    // on a path kept to, nobody stops long
    if (stuck[i] > (flags & F.NOSTAND ? 0.6 : 8) && !turning[i]) turnRound(i);
  }

  // Speed, offset and the move itself, and what of it shows.
  function move(i) {
    const id = edge[i], S = settled[id];
    const e = E[id], flags = e.flags;
    const d = dir[i];
    let n = next[i];
    const noStand = (flags & F.NOSTAND) !== 0;
    // ---- speed and offset
    if (turning[i]) C[VDES] = 0;
    w[i] += clamp(C[VDES] - w[i], -ACCEL * DT, ACCEL * DT);
    if (turning[i] && w[i] < 0.15) { flip(i); return; }
    C[TARGET] = clamp(C[TARGET], -C[AL], C[AR]);
    const out = off[i] > C[AR] + 0.01 || off[i] < -C[AL] - 0.01; // the edge turned into allows less
    const newOff = off[i] + clamp(C[TARGET] - off[i], -(out ? 1.5 : C[RATE]) * DT, (out ? 1.5 : C[RATE]) * DT);

    // the offset's direction comes round a corner, not at once
    const have = Math.atan2(rz[i], rx[i]), turn = wrap(Math.atan2(C[HX], -C[HZ]) - have);
    const angle = have + clamp(turn, -SWING * DT, SWING * DT), newRx = Math.cos(angle), newRz = Math.sin(angle);

    // ---- the move, whole, or only along, or only across
    let u = U[i] + d * w[i] * DT, on = id, onDir = d, T = S, arrived = false;
    if (d > 0 ? u > S.len : u < 0) {
      const over = d > 0 ? u - S.len : -u;
      // too near to have stopped for a light: they stand at its end
      const held = n >= 0 && !committed[i] && (E[n].flags & F.CROSSING) !== 0 && light(n) === 'wait';
      if (held) { byLight[i] = 1; w[i] = 0; }
      if (n >= 0 && !held && settled[n] && open(n)) {
        const node = farNode(id, d);
        on = n; onDir = dirFrom(n, node); T = settled[n];
        u = onDir > 0 ? Math.min(over, T.len) : Math.max(T.len - over, 0);
        arrived = true;
      } else u = d > 0 ? S.len : 0;
    }
    along(T, u);
    const tx = P[0], ty = P[1], tz = P[2], ox = x[i], oz = z[i];
    let nx = tx + newRx * newOff, ny = ty, nz = tz + newRz * newOff;
    M[0] = ox; M[1] = oz; M[2] = nx; M[3] = nz; M[4] = ny; M[5] = y[i];
    if (free(i)) {
      off[i] = newOff; rx[i] = newRx; rz[i] = newRz;
    } else {
      // only along
      nx = tx + rx[i] * off[i]; nz = tz + rz[i] * off[i];
      M[2] = nx; M[3] = nz;
      if (!free(i)) {
        // only across
        nx = C[BX] + newRx * newOff; nz = C[BZ] + newRz * newOff; ny = y[i];
        arrived = false; on = id; onDir = d; u = U[i]; w[i] = 0;
        M[2] = nx; M[3] = nz; M[4] = ny;
        if (free(i)) { off[i] = newOff; rx[i] = newRx; rz[i] = newRz; }
        else { nx = ox; nz = oz; }
      }
    }
    U[i] = u; x[i] = nx; y[i] = ny; z[i] = nz;
    if (arrived) {
      edge[i] = on; dir[i] = onDir;
      // one stopping to stand has coasted onto where nobody does
      if (stand[i] > 0 && E[on].flags & (F.NOSTAND | F.CROSSING | F.STEPS)) { stand[i] = 0; state[i] = STATE.walk; }
      if (!(E[on].flags & F.CROSSING)) {
        // off the crossing (a link up to its kerb is not yet off it)
        if (committed[i] && onlyCrossing(farNode(on, onDir), on) !== cross[i]) { committed[i] = back[i] = 0; cross[i] = kerb[i] = -1; state[i] = STATE.walk; onIt[i] = 0; }
      } else if (!committed[i]) { committed[i] = 1; cross[i] = on; state[i] = STATE.cross; }
      plan(i);
    }

    // ---- what shows
    const mx = x[i] - ox, mz = z[i] - oz, moved = Math.sqrt(mx * mx + mz * mz);
    v[i] = moved / DT;
    phase[i] = (phase[i] + moved / (2 * PEOPLE.stepLen * height[i])) % 1;
    amp[i] = clamp(amp[i] + (v[i] >= 0.2 ? DT / 0.3 : -DT / 0.3), 0, 1);
    let face = yaw[i];
    if (state[i] === STATE.wait && cross[i] >= 0) {
      const q = E[cross[i]].pts, end = E[cross[i]].a === kerb[i] ? q.length - 3 : 0;
      face = Math.atan2(q[end] - x[i], -(q[end + 2] - z[i]));
    } else if (w[i] > 0.3 && v[i] > 0.3) face = Math.atan2(mx, -mz);
    else if (stand[i] === 0) face = Math.atan2(C[HX], -C[HZ]);
    if (brush[i]) face = Math.atan2(C[HX], -C[HZ]) + 0.8;
    yaw[i] = wrap(yaw[i] + clamp(wrap(face - yaw[i]), -TURN * DT, TURN * DT));
  }

  function walk(i) {
    start(i);
    atKerb(i);
    others(i);
    if (world.player.onFoot) player(i);
    if (world.cars.length) cars(i);
    ahead(i);
    move(i);
  }

  function tick() {
    const you = world.player;
    for (let i = 0; i < crowd.count; i++) { px[i] = x[i]; py[i] = y[i]; pz[i] = z[i]; pyaw[i] = yaw[i]; }
    if (classes) classStep();
    if (ticks % 15 === 0) refresh();
    ticks++;
    settleSome(BUDGET);
    tries = 0;

    let goingAway = 0;
    for (let i = crowd.count - 1; i >= 0; i--) {
      if ((x[i] - you.x) ** 2 + (z[i] - you.z) ** 2 > PEOPLE.gone * PEOPLE.gone || !settled[edge[i]] || !env.ready(x[i], z[i])) remove(i);
      else if (leaving[i]) goingAway++;
    }
    if (fill) {
      // too many here: one at a time, those nobody sees
      if (crowd.count - goingAway > crowd.target && crowd.count) {
        looked = (looked + 1) % crowd.count;
        // those bound for a hall are left to get there
        if (!leaving[looked] && goal[looked] < 0 && unseen(x[looked], y[looked], z[looked], true)) leaving[looked] = 1;
      }
      // in a change those who come are from the halls, one at a time, so that they stream
      // (where no door has a way to another, they come as ever, and so they do while there are fewer than between
      // changes: doors give one at a time, and you can leave them behind faster than that)
      const thin = crowd.count - goingAway < Math.floor(CLASSES.between * crowd.target);
      const halled = !thin && crowd.changing && between.length > 1 && (waysDone < between.length || links > 0);
      if (crowd.changing && between.length > 1 && crowd.count - goingAway < crowd.target && crowd.count < cap && links > 0 && clock >= outAt) {
        outAt = clock + Math.round(CLASSES.out / DT);
        if (!fromHall()) pickHalls(); // you have walked away from them all
      }
      for (let k = 0; !halled && k < 2 && crowd.count - goingAway < crowd.target && crowd.count < cap; k++) spawn(false);
    }

    for (let i = 0; i < crowd.count; i++) walk(i);

    for (let i = crowd.count - 1; i >= 0; i--) {
      if (!leaving[i]) fade[i] = Math.min(1, fade[i] + DT);
      else if ((fade[i] -= DT) <= 0) {
        if (leaving[i] === 2 && doorCount < doors.length) doors[doorCount++] = 2 * edge[i] + (dir[i] > 0 ? 1 : 0);
        remove(i);
      }
    }
  }

  let owed = 0;
  crowd.step = (dt, w_) => {
    world = w_; env = w_.env;
    owed += Math.min(dt, PEOPLE.mostFrame);
    while (owed >= DT - 1e-9) { tick(); owed -= DT; }
    crowd.alpha = clamp(owed / DT, 0, 1);
  };

  crowd.reset = (w_) => {
    world = w_; env = w_.env;
    crowd.count = 0;
    owed = 0; crowd.alpha = 0; ticks = 0; doorCount = 0;
    refresh();
    graph.near(world.player.x, world.player.z, SETTLE_NEAR, choices);
    for (let k = 0; k < choices.length; k++) if (!settled[choices[k]] && edgeReady(choices[k])) settle(choices[k]);
    refresh();
    if (crowd.changing) pickHalls(); // of the place come to
    for (let k = 0; fill && k < 40 * cap && crowd.count < crowd.target; k++) spawn(true);
  };

  // ---- What others ask.
  const circles = [];
  crowd.circles = (qx, qz, qy) => {
    circles.length = 0;
    for (let i = 0; i < crowd.count; i++) if ((x[i] - qx) ** 2 + (z[i] - qz) ** 2 <= 36 && Math.abs(y[i] - qy) <= 2.5) circles.push(x[i], z[i], PEOPLE.body);
    return circles;
  };

  crowd.waiting = (out) => {
    let n = 0;
    for (let i = 0; i < crowd.count; i++) {
      // cars at lights go by the lights: none stops for these
      if (state[i] !== STATE.wait || cross[i] < 0 || byLight[i]) continue;
      runFrom(cross[i], kerb[i]);
      const at = 6 * n++;
      out[at] = graph.nodes[3 * kerb[i]]; out[at + 1] = graph.nodes[3 * kerb[i] + 2];
      out[at + 2] = graph.nodes[3 * runEnd]; out[at + 3] = graph.nodes[3 * runEnd + 2];
      out[at + 4] = y[i]; out[at + 5] = wait[i];
    }
    return n;
  };

  crowd.classChange = () => { if (classes && world) startChange(); };

  crowd.nearCar = (car, from) => {
    for (let i = 0; i < crowd.count; i++) {
      const depth = carDepth(car, x[i], y[i], z[i]);
      if (depth > 0 && (!from || depth > carDepth(from, x[i], y[i], z[i]) + 1e-9)) return true;
    }
    return false;
  };

  return crowd;
}
