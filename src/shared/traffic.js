// traffic.js: the cars that drive the town: where they appear and leave, the way they take, and how far each moves a
// step. Pure: no DOM, no three.js. Seeded, in fixed steps: the same roads, seed, worlds and dt give the same cars.
//
// Units and axes as in lanes.js (+x east, +z south, metres, seconds). yaw as in move.js: 0 faces -z, clockwise seen from
// above, so forward is (sin yaw, -cos yaw).
//
// Three rules keep it safe, each on its own:
// - a car never advances past the nearest thing on its way less 0.5 m, nor past a line it has no grant for;
// - a move that would lay its body over another car's, or bring it onto something else, is not made;
// - who may drive into a crossing is junction.js's.
//
// Where ways run into each other with no crossing to rule them (lanes that merge or cross over), a car looks along the
// body it will have: it yields to a car that body would touch. One whose own body gets by goes first, and of two that
// are level in the same direction, the one whose front is further on.
//
// At a signalled crossing with a plan a car asks only on its green, or its arrow to turn left; when that goes, one that
// can still stop gently gives its grant back and stops, and one that cannot goes on. One waiting for a light is not
// counted as jammed. The town bus is one of the cars (bus-car.js) and goes by the same lights.
//
// createTraffic({ roads, junctions, graph, traffic, seed, cap, radius, plans, buses }) -> the traffic. plans: signalPlan
// by crossing index, or null; without one a signal is an all-way stop. roads: lanes.js's createRoads;
// junctions: createJunctions(traffic); graph: roads.graph.json; traffic: traffic.json; cap: the most cars (25, phone 10);
// radius: R (250, phone 180); buses: how many town buses on traffic.json's loop (2, phone 1), over and above the cap.
//
// step(dt, world)     dt: the frame's seconds; runs the fixed steps that are due, at most mostFrame's worth.
//   world = {
//     px, pz          the player
//     viewYaw, halfFov   the camera: where it faces, and half its width of view, radians
//     obstacles       [x, y, z, r, vx, vz, ...]: the player on foot, both own cars' circles, walkers. y is the ground
//                     under the thing. r under 0.5 is a person (kept further from). A walker who is not on a crossing
//                     must be given with vx = vz = 0, so that nobody brakes for one about to stop at a kerb.
//     person(pose)    optional, -> boolean: somebody is inside pose { x, y, z, yaw, u, length, width } (crowd.nearCar)
//     waiting         optional: crowd.waiting's numbers, six a walker (ax, az, bx, bz, y, seconds)
//     nWaiting        optional: how many walkers `waiting` holds, else waiting.length / 6
//   }
// cars                `cap` + `buses` objects, always the same, the buses last (bus-car.js): { on, id, shape, colour, x, y, z, yaw, pitch, v, u, length, width,
//                     braking, fade, rolled }; x, z the middle, y the road under it. shape: TRAFFIC.shapes; colour:
//                     TRAFFIC.colours. Read them between steps only.
// circles(out, x, z, y) -> n   writes [x, z, r, ...] of the cars within 20 m and 2.5 m of height y into out (sets its
//                     length to 3 n)
// occupied(x, z, r, y) -> boolean   a car is within r of there now, or will be in the next 2 s
// forCrowd(out) -> out   appends the cars within 170 m of the player (the car objects themselves, their `way` filled)
// reset(px, pz, keepClear)   all gone and the streets filled at once, none within 30 m of the arrival or of a point of
//                     keepClear [x, z, ...]
// dropTile(key)       the cars on that tile go at once
// place(d, d2, s, v) -> car or null   puts a car on d (going on to d2) with its front at s of the path: for tests
// lastMs              the milliseconds of the last step() call

import { IDM, accel } from './idm.js';
import { conflicts } from './junction.js';
import { arrowFor, lightAt } from './signals.js';
import { STAGGER } from './crossings.js';
import { createBusCars } from './bus-car.js';
import { BUS } from './bus.js';
import { tileKey, tileOf } from './tilegrid.js';

export const TRAFFIC = {
  step: 1 / 30, mostFrame: 0.25,
  // small hatchback, pickup, sedan, family van, delivery van
  shapes: [
    { length: 4.2, width: 1.8 }, { length: 5.3, width: 2.0 }, { length: 4.8, width: 1.83 }, { length: 4.9, width: 1.95 }, { length: 5.9, width: 2.05 },
  ],
  shapeShare: [0.3, 0.14, 0.34, 0.16, 0.06],
  colours: ['white', 'grey', 'black', 'silver', 'blue', 'red', 'green'],
  colourShare: [0.24, 0.2, 0.2, 0.19, 0.07, 0.06, 0.04],
  // cars a km, both ways, by road class (road.js CLASSES)
  density: [22, 22, 30, 20, 7, 4, 1.5, 1],
  fade: 1,
  // m: how far off the people are told of a car. Past PEOPLE.gone: a walker not told of one walks into it.
  crowd: 170,
};

const MPH = 0.44704;
const STILL = 0.1;          // m/s
const NEAR = 1.1;           // m: what is this near the middle of the way is in the way of a car
const HALF = 1.0;           // m: the same, added to a circle's r
const PERSON = 0.6;         // m more for a person
const MARGIN = 0.5;         // m a car stops short of anything
const HEIGHT = 2.5;         // m: further apart in height than this, two things do not meet
const LEGS = 4;             // legs of its way a car keeps: each ends in a crossing
const LEG = { m: 300, parts: 12 }; // and is no longer than this where there is none
const BUILDS = 2;           // legs worked out a step, at most: a path through a crossing can cost several ms
const CURVE = 2.0;          // m/s2 sideways: a curve of radius R is taken at sqrt(CURVE * R)
const EASE = 1.8;           // m/s2 of braking for a curve
const KERB_WAIT = 5;        // s a walker has waited when a car stops for them
const KERB_HOLD = 10;       // s a car stands for walkers who do not set off
const KERB_REST = 15;       // m it then goes on before it stops for anyone else
const WAY = { step: 2, n: 70, s: 14 }; // the way ahead the people are told of: m apart, the most places, s of it
const SIDE = 0.15;          // m its circles stand out past a car's sides
const CORNER = { r: 0.5, in: 0.35 }; // and those at its corners, their middles this far in
const ANOTHER = 30;         // s first at a line, and another way is picked
const JAM = 30;             // s standing, and the car goes once nobody sees it
const SEEN = 120;           // m: further than this it may go in view
const NEVER = 100;          // m: nearer than this no car appears
const CONE = (15 * Math.PI) / 180;
const SPEC = { ...IDM, floor: -8 };
const HARD = 3.5;           // m/s2: IDM asks no more than this of a car that does not need more to stop in time
const SWEEP = { step: 0.5, n: 64, ahead: 30 }; // the body ahead: m between places, the most of them, m looked at
const SAME = 0.5;           // cosine: two cars head the same way

const dist = (dx, dz) => Math.sqrt(dx * dx + dz * dz); // Math.hypot allocates
// a place and way for a body, to be written over: a double in a field that began as one is stored without allocating
const blank = () => ({ x: 0.5, y: 0.5, z: 0.5, fx: 0.5, fz: 0.5, yaw: 0.5, pitch: 0.5, length: 0.5, width: 0.5, u: 0.5, rx: 0.5, rz: 0.5 });

const now = () => (typeof performance === 'undefined' ? 0 : performance.now());
const stopArm = (control) => control === 1 || control === 3 || control === 4;
// IDM is sharp when something comes up close all at once (a lane that joins, a grant taken back): no sharper than need be
const eased = (a, closing, gap) => Math.max(a, -Math.max(HARD, (Math.max(closing, 0) ** 2) / (2 * Math.max(gap - MARGIN, 0.1))));

export function createTraffic({ roads, junctions, graph, traffic, seed = 1, cap = 25, radius = 250, plans = [], buses = 0 }) {
  let state = seed >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = state;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
  const share = (list) => { let r = rand(); for (let i = 0; i < list.length; i++) { r -= list[i]; if (r < 0) return i; } return 0; };

  const E = graph.e;
  const controls = new Map(), crossingOf = new Map(); // d -> what stops it at the end, and the crossing there
  for (const j of traffic.j) {
    for (const [edge, end, control] of j.a) { const d = edge * 2 + (end ? 0 : 1); controls.set(d, control); crossingOf.set(d, j); }
  }
  const lights = new Map(); // d -> the light at its end
  traffic.j.forEach((c, j) => c.a.forEach(([edge, end], arm) => {
    const d = edge * 2 + (end ? 0 : 1);
    if (plans[j]) lights.set(d, { plan: plans[j], offset: STAGGER * j, group: c.g[arm], arrow: arrowFor(graph.u?.[`${edge}${d & 1 ? 'r' : ''}`]) });
  }));
  const classOf = (d) => E[9 * (d >> 1) + 3];
  const weightOf = (d) => TRAFFIC.density[classOf(d)] ?? 0;

  // every directed edge cars use: what some road leads on to
  const usable = [];
  {
    const seen = new Set();
    for (let d = 0; d < (E.length / 9) * 2; d++) for (const d2 of roads.next(d)) seen.add(d2);
    for (const d of seen) usable.push(d);
    usable.sort((a, b) => a - b);
  }
  const both = new Set(usable.filter((d) => d & 1).map((d) => d >> 1).filter((e) => usable.includes(2 * e)));

  // A leg is one or more of lanes.js's paths end to end, up to and through the next crossing, in the shape of one path:
  // { n, x, y, z, s, boxFrom, boxTo, hold, stopAt, move, control }, the box, the line and the move being the last one's.
  // start, startK: the road and lane it begins on; d, k: those of the arm it ends in; d2, k2: of the way out, and d3
  // the road after that; ids: the roads it takes. base, at: where the last part begins (metres, places).
  const newPath = () => ({
    n: 0, move: '', curveS: [], curveV: [], control: -1, x: new Float32Array(256), y: new Float32Array(256), z: new Float32Array(256),
    s: new Float32Array(256), light: null, turn: 'through', boxFrom: 0, boxTo: 0, hold: 0, stopAt: -1, start: 0, startK: 0, d: 0, k: 0, d2: 0, k2: 0, d3: undefined,
    ids: [], base: 0, at: 0, key: undefined, j0: 0, jn: 0, partJ: [], partBase: [], // the last five: a bus's
  });
  const part = {}; // lanes.js writes here
  const fleet = traffic.bus ? buses : 0;
  const cars = Array.from({ length: cap + fleet }, () => ({
    on: false, id: 0, shape: 0, colour: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, v: 0, u: 0, length: 4.2, width: 1.8, braking: false, fade: 0, rolled: 0,
    // for crowd.js: x and z of places on along its way from its front, the first wayN of them
    way: new Float32Array(2 * WAY.n), wayN: 0, kerbAfter: 0,
    // for junction.js
    path: null, next: null, s: 0, exitFree: true, nextExitFree: true,
    // the way: m legs of paths written; prev is the leg left, for the tail
    paths: Array.from({ length: LEGS }, newPath), prev: newPath(), hasPrev: false, m: 0,
    asked: [false, false], v0: 10, still: 0, jam: 0, atLine: 0, byYou: false, leaving: false, why: 'free', leader: null, fx: 0, fz: -1,
    kerb: [0, 0, 0, 0, 0], atKerb: false, atLight: false,
    // its body at the places ahead: x, y, z, fx, fz each, the first `swept` of them worked out this step
    sweep: new Float64Array(5 * SWEEP.n), swept: 0, bus: null,
  }));
  const town = fleet ? createBusCars({ roads, loop: traffic.bus, crossingOf, controls, overlap }) : null;
  for (let k = 0; k < fleet; k++) town.make(cars[cap + k], k, fleet);

  let acc = 0, time = 0, ids = 0, builds = 0, counted = 0, target = 0, world = null;
  // the roads cars may appear on now, and their weights
  const near = new Int32Array(usable.length), weights = new Float64Array(usable.length);
  let nears = 0, total = 0;

  // -- the way ---------------------------------------------------------------------------------

  // The roads a car may be sent along: those from which it can drive on, inside what is loaded, round again or so far
  // from the player that it is taken away first. The others end in a stand: a long road may reach past the loaded tiles,
  // and a car bound there would wait for good at the crossing before it.
  const open = new Uint8Array((E.length / 9) * 2);
  const beyond = (d) => {
    if (!world) return false;
    const a = 4 * E[9 * (d >> 1) + 1 - (d & 1)];
    return dist(graph.n[a] / 10 - world.px, graph.n[a + 1] / 10 - world.pz) > radius + 30;
  };
  // the road out goes on past where cars are taken away: it can be driven without knowing what comes after
  const leavesTown = (car) => car.m < 2 && beyond(car.paths[0].d2);
  const onward = (d) => {
    const list = roads.next(d);
    for (let i = 0; i < list.length; i++) if (open[list[i]]) return true;
    return false;
  };
  function survey() {
    open.fill(0);
    for (let i = 0; i < usable.length; i++) if (roads.loaded(usable[i])) open[usable[i]] = 1;
    for (let shut = true; shut;) {
      shut = false;
      for (let i = 0; i < usable.length; i++) {
        const d = usable[i];
        if (open[d] && !beyond(d) && !onward(d)) { open[d] = 0; shut = true; }
      }
    }
  }

  // A road from a crossing back into the same one is not taken while there is another: some are wholly within it, and a
  // car waiting there for the second time round stands on the way of whoever it waits for.
  const back = (d, d2) => crossingOf.has(d) && crossingOf.get(d2) === crossingOf.get(d);

  function choose(d, not) {
    const list = roads.next(d);
    let turns = false, others = false;
    for (let i = 0; i < list.length; i++) {
      if (back(d, list[i])) turns = true; else if (open[list[i]]) others = true;
    }
    let fits = false;
    for (let i = 0; i < list.length && !fits; i++) fits = list[i] !== not && open[list[i]] === 1 && !(turns && others && back(d, list[i])) && roads.fits(d, list[i]);
    // nor one the longest car cannot keep to the paving on, while there is one it can
    const skip = (d2) => d2 === not || !open[d2] || (turns && others && back(d, d2)) || (fits && !roads.fits(d, d2));
    let sum = 0;
    for (let i = 0; i < list.length; i++) if (!skip(list[i])) sum += Math.max(weightOf(list[i]), 0.5);
    if (!sum) return undefined;
    let r = rand() * sum, last;
    for (let i = 0; i < list.length; i++) {
      if (skip(list[i])) continue;
      last = list[i];
      r -= Math.max(weightOf(last), 0.5);
      if (r < 0) break;
    }
    return last;
  }

  // where a path bends: the speed it may be taken at, every 2.5 m over 5 m
  function curves(path) {
    const { n, x, z, s } = path, cs = path.curveS, cv = path.curveV;
    cs.length = 0; cv.length = 0;
    const end = s[n - 1];
    let i = 0, j = 0, k = 0;
    for (let a = 0; a + 2.5 < end; a += 2.5) {
      const m = a + 2.5, b = Math.min(a + 5, end);
      while (i < n - 2 && s[i + 1] <= a) i++;
      while (j < n - 2 && s[j + 1] < b) j++;
      while (k < n - 2 && s[k + 1] <= m) k++;
      const h0 = Math.atan2(z[i + 1] - z[i], x[i + 1] - x[i]), h1 = Math.atan2(z[j + 1] - z[j], x[j + 1] - x[j]);
      const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
      if (turn < 0.05) continue;
      const v = Math.sqrt((CURVE * (b - a)) / turn);
      if (v < 25) { cs.push(m); cv.push(Math.max(v, 1.5)); }
    }
  }

  // adds lanes.js's path of d towards d2 (with d3 after), lane k, at the end of the leg. -> false: it cannot be had yet
  function add(leg, d, d2, d3, k) {
    if (!roads.path(d, d2, d3, k, part)) return false;
    town?.setBack(d, part);
    append(leg, part, d, d2, d3, k);
    return true;
  }

  // part: a path of d towards d2, lane k, a car's or a bus's
  function append(leg, part, d, d2, d3, k) {
    // the part before ends where this one begins: at its boxTo
    let n = leg.n, base = 0;
    if (n) {
      base = leg.boxTo;
      while (n && leg.s[n - 1] > base - 0.02) n--;
    }
    const most = n + part.n;
    if (most > leg.s.length) {
      for (const key of ['x', 'y', 'z', 's']) {
        const room = new Float32Array(2 ** Math.ceil(Math.log2(most)));
        room.set(leg[key].subarray(0, n));
        leg[key] = room;
      }
    }
    leg.base = base; leg.at = n;
    for (let i = 0; i < part.n; i++, n++) { leg.x[n] = part.x[i]; leg.y[n] = part.y[i]; leg.z[n] = part.z[i]; leg.s[n] = base + part.s[i]; }
    leg.n = n;
    leg.boxFrom = base + part.boxFrom; leg.boxTo = base + part.boxTo; leg.hold = base + part.hold;
    leg.stopAt = part.stopAt < 0 ? -1 : base + part.stopAt;
    leg.move = part.move;
    leg.key = part.key; // a bus's: its movements are its own (junction.js)
    leg.control = controls.get(d) ?? -1;
    leg.light = lights.get(d) ?? null;
    if (leg.light) leg.turn = roads.turn(d, d2);
    leg.d = d; leg.k = k; leg.d2 = d2; leg.d3 = d3;
    leg.k2 = Number(part.move.slice(part.move.lastIndexOf('>') + 1));
  }

  // writes leg i of the car: from the road and lane given, to the crossing ahead. -> false: that road cannot be had yet
  function build(car, i, d, k, d2) {
    const leg = car.paths[i];
    leg.n = 0; leg.ids.length = 0;
    leg.start = d; leg.startK = k;
    for (let parts = 0; parts < LEG.parts; parts++) {
      d2 ??= choose(d);
      if (d2 === undefined) break;
      const d3 = choose(d2);
      if (!add(leg, d, d2, d3, k)) break;
      leg.ids.push(d);
      if (leg.control >= 0 || leg.boxTo > LEG.m || d3 === undefined) break;
      d = d2; k = leg.k2; d2 = d3;
    }
    if (!leg.n) return false;
    curves(leg);
    return true;
  }

  function busLeg(car, i, j) {
    if (!town.build(car.paths[i], j, append)) return false;
    curves(car.paths[i]);
    return true;
  }

  const link = (car) => { car.path = car.paths[0]; car.next = car.m > 1 ? car.paths[1] : null; };

  const aheadOf = (car) => {
    let sum = -car.s;
    for (let i = 0; i < car.m; i++) sum += car.paths[i].boxTo;
    return sum;
  };

  // more way where the car is running short of it
  function extend(car) {
    const want = Math.max((car.v * car.v) / 3 + 30, 70);
    while (car.m < LEGS && (car.m < 2 || (aheadOf(car) < want && builds < BUILDS))) {
      builds++;
      const last = car.paths[car.m - 1];
      if (!(car.bus ? busLeg(car, car.m, last.jn) : build(car, car.m, last.d2, last.k2, last.d3))) break;
      car.m++;
    }
    link(car);
  }

  // the place at u of the car's first path, on along the ones after and back along the one before
  function at(car, u, out) {
    let path = car.paths[0];
    if (u < 0 && car.hasPrev) { path = car.prev; u += path.boxTo; } else {
      for (let i = 0; i + 1 < car.m && u > path.boxTo; i++) { u -= path.boxTo; path = car.paths[i + 1]; }
    }
    const { n, x, y, z, s } = path;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid] <= u) lo = mid; else hi = mid; }
    // before the start it goes on straight; past the end it stops there
    const t = Math.min((u - s[lo]) / (s[hi] - s[lo] || 1), 1);
    out.x = x[lo] + (x[hi] - x[lo]) * t; out.y = y[lo] + (y[hi] - y[lo]) * Math.max(t, 0); out.z = z[lo] + (z[hi] - z[lo]) * t;
    return out;
  }

  // -- the body ----------------------------------------------------------------------------------

  const front = blank(), rear = blank();
  // out: the body of a car whose front is at u of its way
  function poseAt(car, u, out) {
    if (car.bus) return town.pose(car, u, out, at, front, rear);
    const inset = 0.18 * car.length;
    at(car, u - inset, front);
    at(car, u - car.length + inset, rear);
    let fx = front.x - rear.x, fz = front.z - rear.z;
    const base = dist(fx, fz) || 1;
    fx /= base; fz /= base;
    out.x = (front.x + rear.x) / 2; out.z = (front.z + rear.z) / 2; out.y = (front.y + rear.y) / 2;
    out.fx = fx; out.fz = fz; out.yaw = Math.atan2(fx, -fz); out.pitch = Math.atan2(front.y - rear.y, base);
    out.length = car.length; out.width = car.width; out.u = car.v;
    return out;
  }
  const take = (car, pose) => {
    car.x = pose.x; car.y = pose.y; car.z = pose.z; car.yaw = pose.yaw; car.pitch = pose.pitch; car.fx = pose.fx; car.fz = pose.fz;
    if (car.bus) { car.bus.rx = pose.rx; car.bus.rz = pose.rz; }
  };

  // metres from (x, z) to the rectangle of a car
  function toCar(o, x, z) {
    const dx = x - o.x, dz = z - o.z;
    const a = Math.abs(dx * o.fx + dz * o.fz) - o.length / 2, b = Math.abs(dz * o.fx - dx * o.fz) - o.width / 2;
    return dist(Math.max(a, 0), Math.max(b, 0));
  }

  // do two bodies lie over each other (separating axes, 5 cm between them)
  function overlap(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, al = a.length / 2, aw = a.width / 2, bl = b.length / 2, bw = b.width / 2;
    if (dx * dx + dz * dz > (al + bl + 2) ** 2) return false;
    const c = Math.abs(a.fx * b.fx + a.fz * b.fz), s = Math.abs(a.fx * b.fz - a.fz * b.fx), gap = 0.05;
    return Math.abs(dx * a.fx + dz * a.fz) < al + bl * c + bw * s + gap && Math.abs(dz * a.fx - dx * a.fz) < aw + bl * s + bw * c + gap
      && Math.abs(dx * b.fx + dz * b.fz) < bl + al * c + aw * s + gap && Math.abs(dz * b.fx - dx * b.fz) < bw + al * s + aw * c + gap;
  }

  // -- what is in the way --------------------------------------------------------------------------

  // places along the car's way from u0 to u1, u measured as car.s: 0.5 m apart for the first 8 m, then 1.5 m
  const places = () => new Float64Array(256);
  const line = { n: 0, u: places(), x: places(), y: places(), z: places(), hx: places(), hz: places() };
  const spot = {};
  function look(car, u0, u1) {
    let end = 0;
    for (let i = 0; i < car.m; i++) end += car.paths[i].boxTo;
    const last = car.m ? car.paths[car.m - 1] : null;
    end += last ? last.s[last.n - 1] - last.boxTo : 0;
    u1 = Math.min(u1, end);
    // as at() does, but walking on from each place to the next: most of a step's time is spent here
    let n = 0, l = 0, base = 0, j = 0, path = car.paths[0];
    // (u declared outside the loop: a double bound afresh every time round is allocated every time)
    let u = +u0;
    for (; u <= u1 && n < line.u.length; u += u - u0 < 8 ? 0.5 : 1.5) {
      while (l + 1 < car.m && u - base > path.boxTo) { base += path.boxTo; path = car.paths[++l]; j = 0; }
      const { x, y, z, s } = path, local = u - base;
      while (j < path.n - 2 && s[j + 1] <= local) j++;
      const t = Math.min((local - s[j]) / (s[j + 1] - s[j] || 1), 1);
      line.u[n] = u; line.x[n] = x[j] + (x[j + 1] - x[j]) * t; line.y[n] = y[j] + (y[j + 1] - y[j]) * Math.max(t, 0); line.z[n] = z[j] + (z[j + 1] - z[j]) * t;
      n++;
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1), L = dist(line.x[b] - line.x[a], line.z[b] - line.z[a]) || 1;
      line.hx[i] = (line.x[b] - line.x[a]) / L; line.hz[i] = (line.z[b] - line.z[a]) / L;
    }
    line.n = n;
  }

  // -- the body ahead ------------------------------------------------------------------------------

  const probe = blank(), other = blank(), pose = blank();
  // out: a's body i + 1 places ahead, or as it is now for i < 0
  function bodyAt(a, i, out) {
    out.length = a.length; out.width = a.width;
    if (i < 0 || (a.bus && !a.aheadN)) { out.x = a.x; out.y = a.y; out.z = a.z; out.fx = a.fx; out.fz = a.fz; return out; }
    if (a.bus) return town.body(a, i, out);
    const list = a.sweep;
    for (; a.swept <= i; a.swept++) {
      poseAt(a, a.s + (a.swept + 1) * SWEEP.step, pose);
      const j = 5 * a.swept;
      list[j] = pose.x; list[j + 1] = pose.y; list[j + 2] = pose.z; list[j + 3] = pose.fx; list[j + 4] = pose.fz;
    }
    const j = 5 * i;
    out.x = list[j]; out.y = list[j + 1]; out.z = list[j + 2]; out.fx = list[j + 3]; out.fz = list[j + 4];
    return out;
  }
  // -> the metres a can go before its body would lie over b, or -1 where it gets `far` without. b as it is now, or
  // (on) where b will have got to, both keeping their speed, when a is there, with s0 of room before a
  function sweeps(a, b, far, on) {
    const n = Math.min(Math.ceil(far / SWEEP.step), SWEEP.n), rate = on ? b.v / Math.max(a.v, 1) : 0;
    for (let i = 0; i < n; i++) {
      bodyAt(a, i, probe);
      if (on) probe.length += 2 * IDM.s0;
      bodyAt(b, Math.min(Math.round((i + 1) * rate), SWEEP.n) - 1, other);
      if (Math.abs(probe.y - other.y) <= HEIGHT && overlap(probe, other)) return (i + 1) * SWEEP.step;
    }
    return -1;
  }

  const alike = (a, b) => a.fx * b.fx + a.fz * b.fz > SAME;
  // one behind the other in the same lane all the way: plain following (a leg's last movement alone does not tell)
  const inLine = (a, b) => a.path.start === b.path.start && a.path.startK === b.path.startK && a.path.move === b.path.move;

  // is a's front the further on, of two that head the same way; level, the lower id
  function frontAhead(a, b) {
    const along = (a.x - b.x + (a.fx * a.length - b.fx * b.length) / 2) * (a.fx + b.fx)
      + (a.z - b.z + (a.fz * a.length - b.fz * b.length) / 2) * (a.fz + b.fz);
    return along > 0 || (along === 0 && a.id < b.id);
  }

  // o is on the line of car, `gap` metres on. -> car need not follow it: its own body gets by, and either its front is
  // the further on, or o could not get by it
  function goesFirst(car, o, gap) {
    if (!alike(car, o) || inLine(car, o) || gap > SWEEP.ahead - 8 || sweeps(car, o, gap + 8) >= 0) return false;
    return frontAhead(car, o) || sweeps(o, car, gap + 8) >= 0;
  }

  // the nearest car of `line` -> its index in it, or -1. slow: only those under 2 m/s. order: not those car goes before
  let hitCar = null;
  function carOnLine(car, from, slow, order) {
    let best = line.n;
    hitCar = null;
    const reach = line.n ? line.u[line.n - 1] - line.u[from] + 8 : 0;
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || o === car || (slow && o.v >= 2)) continue;
      const dx = o.x - line.x[from], dz = o.z - line.z[from];
      if (dx * dx + dz * dz > reach * reach) continue;
      for (let i = from; i < best; i++) {
        const ex = o.x - line.x[i], ez = o.z - line.z[i];
        // (the middle of a bus is further from its ends than a car's)
        if (ex * ex + ez * ez > (o.bus ? 64 : 25) || Math.abs(o.y - line.y[i]) > HEIGHT) continue;
        if (toCar(o, line.x[i], line.z[i]) < NEAR) {
          if (!order || !goesFirst(car, o, line.u[i] - car.s)) { best = i; hitCar = o; }
          break;
        }
      }
    }
    return hitCar ? best : -1;
  }

  // the nearest of world.obstacles on `line` within `far` metres of its start -> its index in line, or -1
  let hitAt = 0;
  function thingOnLine(from, far) {
    const list = world?.obstacles;
    if (!list) return -1;
    let best = line.n;
    hitAt = -1;
    for (let k = 0; k < list.length; k += 6) {
      const person = list[k + 3] < 0.5, reach = HALF + list[k + 3] + (person ? PERSON : 0), moves = list[k + 4] || list[k + 5];
      const ox = list[k], oz = list[k + 2], dx = ox - line.x[from], dz = oz - line.z[from];
      if (dx * dx + dz * dz > (far + reach + 30) ** 2) continue;
      for (let i = from; i < best && line.u[i] - line.u[from] <= far; i++) {
        if (Math.abs(list[k + 1] - line.y[i]) > HEIGHT) continue;
        if (dist(ox - line.x[i], oz - line.z[i]) < reach || (moves && dist(ox + list[k + 4] - line.x[i], oz + list[k + 5] - line.z[i]) < reach)) {
          best = i; hitAt = k;
          break;
        }
      }
    }
    return hitAt < 0 ? -1 : best;
  }

  // does the body reach into a thing further than it did
  function ontoThing(was, is) {
    const list = world?.obstacles;
    if (!list) return false;
    for (let k = 0; k < list.length; k += 6) {
      const r = list[k + 3];
      if (Math.abs(list[k + 1] - is.y) > HEIGHT) continue;
      const d = toCar(is, list[k], list[k + 2]);
      if (d < r + 0.05 && d < toCar(was, list[k], list[k + 2]) - 1e-6) return true;
    }
    return false;
  }

  // -- the crossing ------------------------------------------------------------------------------

  const lineOf = (path) => (path.stopAt >= 0 ? path.stopAt : path.hold);
  // the next crossing's line is so close behind this one's box that a car held there would still stand in it
  const short = (car) => car.m > 1 && car.paths[1].control >= 0 && lineOf(car.paths[1]) < car.length - 0.5;

  // junction.js goes by the middles of two ways. A turning body reaches further, and two let through on ways that do not
  // conflict could stop each other for good: whether the biggest bodies, anywhere on the two ways, would touch.
  const touching = new Map(); // move -> another move -> do they
  const big = TRAFFIC.shapes[TRAFFIC.shapes.length - 1];
  const sweep = (path) => {
    if (path.key) return town.through(path);
    const body = { paths: [path], m: 1, hasPrev: false, prev: null, v: 0, length: big.length, width: big.width }, out = [];
    for (let u = path.hold + 1; u < path.boxTo + big.length; u += 1) out.push(poseAt(body, u, {}));
    return out;
  };
  function touch(p, q) {
    const pn = p.key ?? p.move, qn = q.key ?? q.move;
    let of = touching.get(pn);
    if (!of) touching.set(pn, (of = new Map()));
    let v = of.get(qn);
    if (v === undefined) {
      // those that conflict are never let through together anyway
      v = !conflicts(p, q) && sweep(p).some((a) => sweep(q).some((b) => overlap(a, b)));
      of.set(qn, v);
    }
    return v;
  }

  // Does a bus standing short of a crossing lie across the way of this path? It stands for its light, or for this very
  // car's grant, while the car would come up against its side inside the box: neither would ever move again.
  const ways = new Map(); // move -> the bodies along it
  function beside(p) {
    let list = null;
    for (let i = cap; i < cars.length; i++) {
      const o = cars[i];
      if (!o.on || o.v >= STILL || o.s > o.path.hold) continue;
      if (!list && !(list = ways.get(p.move))) ways.set(p.move, (list = sweep(p)));
      for (let k = 0; k < list.length; k++) if (Math.abs(list[k].y - o.y) <= HEIGHT && overlap(list[k], o)) return true;
    }
    return false;
  }

  // may another car be on a way through the crossing of paths[i] that a body on that one would touch
  function crossed(car, i) {
    const p = car.paths[i], home = crossingOf.get(p.d);
    if (!car.bus && beside(p)) return true;
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || o === car) continue;
      // j -1: gone on to its next leg with its tail still in the box
      for (let j = o.hasPrev && o.s < o.length ? -1 : 0; j < Math.min(o.m, 2); j++) {
        const q = j < 0 ? o.prev : o.paths[j];
        if (q.control < 0 || crossingOf.get(q.d) !== home || (q.d === p.d && q.k === p.k)) continue;
        const in_ = j < 0 || (j === 0 && o.s > q.hold && o.s - o.length < q.boxTo);
        // let through, or asking too and first by its number
        const first = in_ || (o.asked[j] && (junctions.granted(o, q) || (o.id < car.id && (j ? o.nextExitFree : o.exitFree))));
        if (first && touch(p, q)) return true;
      }
    }
    return false;
  }

  // is there room for the car beyond the box of paths[i]
  function roomBeyond(car, i) {
    let base = 0;
    for (let j = 0; j < i; j++) base += car.paths[j].boxTo;
    const path = car.paths[i], out = base + path.boxTo, d2 = path.d2, k2 = path.k2;
    let need = car.length + 2;
    look(car, out, out + 40);
    if (!line.n) return true;
    let room = Infinity;
    const c = carOnLine(car, 0, true);
    if (c >= 0) room = line.u[c] - out;
    const t = thingOnLine(0, 30);
    if (t >= 0) room = Math.min(room, line.u[t] - out);
    // a way out that ends in a line a car may be held at (any arm but one that goes first) holds only so many
    const after = i + 1 < car.m ? car.paths[i + 1] : null;
    const ends = after && after.control > 0 && lineOf(after) >= car.length - 0.5;
    // (2.5: its own length may be half a metre over, as short() allows)
    if (ends) room = Math.min(room, lineOf(after) + 2.5);
    if (room === Infinity) return true;
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || o === car) continue;
      // in the box, or let into it, and bound for the same lane
      if (o.path.d2 === d2 && o.path.k2 === k2 && (o.s > o.path.hold || (o.asked[0] && junctions.granted(o)))) need += o.length + 2;
      else if (ends && o.path.start === d2 && o.path.startK === k2 && o.s - o.length < lineOf(after)) need += o.length + 2;
    }
    return room >= need;
  }

  // neither a green nor an arrow for the way of this path
  const dark = (path) => {
    const l = path.light;
    if (!l) return false;
    const is = lightAt(l.plan, time + l.offset, l.group, path.turn === 'left' && l.arrow ? 'left' : 'through');
    return is !== 'green' && is !== 'arrow';
  };
  // The line of paths[i] is so close behind the box of the lights before it that a car stopped there would stand in that
  // box: its light does not hold a car that comes through there, or the box would be shut for a whole cycle. Grants still
  // rule it.
  const through = (car, i) => (i ? !!car.paths[0].light && short(car) : car.hasPrev && !!car.prev.light && lineOf(car.paths[0]) < car.length - 0.5);
  // the car, `gap` short of the line of paths[i], is held by its light: it can still stop gently (the 3: one all but
  // standing always can)
  const barred = (car, i, gap) => dark(car.paths[i]) && !through(car, i) && car.v * car.v <= 6 * Math.max(gap, 0) + 3;

  // an arm a car stands at before it goes: a stop arm, or a signal that has no lights
  const halting = (path) => !path.light && stopArm(path.control);
  // a car stops at the line of paths[0]: such an arm, or one whose next crossing is one too close behind to stop at
  const halts = (car) => halting(car.paths[0]) || (short(car) && halting(car.paths[1]));

  // gives up what was asked for the crossing of paths[i]
  function unask(car, i) {
    if (!car.asked[i]) return;
    junctions.cancel(car, car.paths[i]);
    car.asked[i] = false;
  }

  // asks for the crossings the car is coming to
  function ask(car) {
    // with its stop still to come before the line, a bus asks when it has stood there
    if (car.bus && car.toStop < lineOf(car.paths[0]) - car.s - 1) return;
    const want = IDM.s0 + car.v * IDM.T + (car.v * car.v) / (2 * Math.sqrt(IDM.amax * IDM.b)) + 5;
    const early = Math.max(5 * car.v, want);
    let ahead = true;
    const p = car.paths[0];
    if (p.control >= 0 && car.s <= p.hold) {
      const dist = lineOf(p) - car.s;
      // one behind a car that has not been let through waits its turn. Standing, it keeps no grant either: where the
      // next crossing is the same one over again, its grant would be what the car in front waits for
      const o = car.leader;
      const behind = o && o.path.d === p.d && o.path.k === p.k && o.s <= o.path.hold
        && !(o.asked[0] && junctions.granted(o) && (!short(o) || (o.asked[1] && junctions.granted(o, o.next))));
      if (behind && car.asked[0] && car.still > 0) {
        junctions.release(car);
        car.asked[0] = car.asked[1] = false;
      }
      if (barred(car, 0, dist)) {
        unask(car, 0);
        unask(car, 1);
      } else if (car.asked[0] || (!behind && (halts(car) ? dist <= 3 && car.still >= 1 : dist <= early))) {
        car.exitFree = (car.m > 1 || leavesTown(car)) && !crossed(car, 0) && roomBeyond(car, 0);
        junctions.request(car, time);
        car.asked[0] = true;
      }
      ahead = car.asked[0] && junctions.granted(car);
    }
    const q = car.next;
    if (!q || q.control < 0) return;
    const dist = p.boxTo + lineOf(q) - car.s;
    if (barred(car, 1, dist)) { unask(car, 1); return; }
    if (car.asked[1] || (ahead && ((short(car) && car.asked[0]) || (halting(q) ? dist <= 3 && car.still >= 1 : dist <= early)))) {
      car.nextExitFree = !crossed(car, 1) && roomBeyond(car, 1);
      junctions.request(car, time, q);
      car.asked[1] = true;
    }
  }

  // -- the walkers at a kerb -----------------------------------------------------------------------

  const crosses = (ax, az, bx, bz, cx, cz, dx, dz) => ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) * ((bx - ax) * (dz - az) - (bz - az) * (dx - ax)) <= 0
    && ((dx - cx) * (az - cz) - (dz - cz) * (ax - cx)) * ((dx - cx) * (bz - cz) - (dz - cz) * (bx - cx)) <= 0;

  // -> the u of `line` where it goes over the crossing a to b, or -1
  function meets(ax, az, bx, bz, y) {
    for (let i = 1; i < line.n; i++) {
      if (Math.abs(line.y[i] - y) <= HEIGHT && crosses(line.x[i - 1], line.z[i - 1], line.x[i], line.z[i], ax, az, bx, bz)) return line.u[i - 1];
    }
    return -1;
  }

  // -> the metres a car may go before it waits for walkers at a crossing its way meets at u (2 m short of it), or
  // Infinity where it would stand in the box of a junction there: walkers at its far side are not waited for (nobody is
  // run at all the same), and those at its near side are waited for at the holding place
  function waitAt(car, u) {
    const stop = u - 2;
    let base = car.hasPrev ? -car.prev.boxTo : 0;
    for (let i = car.hasPrev ? -1 : 0; i < car.m; i++) {
      const p = i < 0 ? car.prev : car.paths[i];
      const hold = base + p.hold, to = base + p.boxTo;
      if (p.control >= 0 && stop > hold && stop - car.length < to) {
        return u < base + (p.boxFrom + p.boxTo) / 2 && car.s <= hold + 0.05 ? Math.max(hold - car.s, 0) : Infinity;
      }
      base = to;
    }
    return stop - car.s;
  }

  // the gap to the place before a crossing where the car waits for walkers, or Infinity
  function kerb(car) {
    const list = world?.waiting, count = list ? world.nWaiting ?? list.length / 6 : 0;
    const k = car.kerb;
    let gap = Infinity;
    if (car.atKerb) {
      const u = meets(k[0], k[1], k[2], k[3], k[4]);
      let still = false;
      for (let i = 0; i < count && !still; i++) {
        const o = 6 * i;
        still = (dist(list[o] - k[0], list[o + 1] - k[1]) < 1 && dist(list[o + 2] - k[2], list[o + 3] - k[3]) < 1)
          || (dist(list[o] - k[2], list[o + 1] - k[3]) < 1 && dist(list[o + 2] - k[0], list[o + 3] - k[1]) < 1);
      }
      const things = world?.obstacles;
      const dx = k[2] - k[0], dz = k[3] - k[1], L = dx * dx + dz * dz || 1;
      for (let o = 0; o < things?.length && !still; o += 6) {
        if (things[o + 3] >= 0.5 || Math.abs(things[o + 1] - k[4]) > HEIGHT) continue;
        const t = Math.min(Math.max(((things[o] - k[0]) * dx + (things[o + 2] - k[1]) * dz) / L, 0), 1);
        still = dist(things[o] - k[0] - dx * t, things[o + 2] - k[1] - dz * t) < 1.2;
      }
      // waited long, with nobody but those waiting at its ends: on
      let over = false;
      for (let o = 0; o < things?.length && car.still >= KERB_HOLD && !over; o += 6) {
        if (things[o + 3] >= 0.5 || Math.abs(things[o + 1] - k[4]) > HEIGHT) continue;
        const t = ((things[o] - k[0]) * dx + (things[o + 2] - k[1]) * dz) / L;
        over = t > 0.02 && t < 0.98 && dist(things[o] - k[0] - dx * t, things[o + 2] - k[1] - dz * t) < 1.2;
      }
      const tired = car.still >= KERB_HOLD && !over;
      if (tired) car.kerbAfter = car.rolled + KERB_REST;
      const left = u < 0 || !still || tired ? Infinity : waitAt(car, u);
      if (left === Infinity) car.atKerb = false; else return Math.max(left, 0);
    }
    if (car.rolled < car.kerbAfter) return gap;
    for (let i = 0; i < count; i++) {
      const o = 6 * i;
      if (list[o + 5] < KERB_WAIT) continue;
      const u = meets(list[o], list[o + 1], list[o + 2], list[o + 3], list[o + 4]);
      if (u < 0) continue;
      const left = waitAt(car, u);
      if (left < 0 || (car.v * car.v) / 6 > left || left >= gap) continue;
      gap = left;
      k[0] = list[o]; k[1] = list[o + 1]; k[2] = list[o + 2]; k[3] = list[o + 3]; k[4] = list[o + 4];
      car.atKerb = true;
    }
    return gap;
  }

  // -- a step of one car ---------------------------------------------------------------------------

  const was = blank(), is = blank();
  const inView = (x, z) => {
    const dx = x - world.px, dz = z - world.pz, d = dist(dx, dz) || 1;
    return (dx * Math.sin(world.viewYaw) - dz * Math.cos(world.viewYaw)) / d >= Math.cos(Math.min(world.halfFov + CONE, Math.PI));
  };
  const faded = (car) => !inView(car.x, car.z) || dist(car.x - world.px, car.z - world.pz) > SEEN;

  function release(car) {
    junctions.release(car);
    car.on = false; car.leader = null;
  }

  // the hardest slowing asked of the car being driven, and what asks it
  const pull = new Float64Array(1); // (a double in a plain variable of this closure would be allocated at every write)
  let asks = 'free';
  const lead = (a, reason) => { if (a < pull[0]) { pull[0] = a; asks = reason; } };

  // the clamp for another car. One going our way and faster is leaving the room: nobody stops dead behind it (the
  // overlap test below still holds)
  const room = (most, on, v, dt) => (on > v ? Math.max(most, (v + SPEC.floor * dt) * dt) : most);

  function drive(car, dt) {
    const v = car.v;
    // further than it needs: IDM starts to brake for a standing queue well before the comfortable distance
    look(car, car.s, car.s + (v * v) / 3 + 24);
    let limit = Infinity, leader = null, nearest = Infinity;
    pull[0] = accel(v, car.v0, Infinity, 0, SPEC); asks = 'free';

    const bus = car.bus;
    const c = carOnLine(car, 0, false, true);
    if (c >= 0) {
      const gap = line.u[c] - car.s;
      leader = hitCar; nearest = gap;
      const on = Math.max(hitCar.v * (hitCar.fx * line.hx[c] + hitCar.fz * line.hz[c]), 0);
      lead(eased(accel(v, car.v0, gap, on, SPEC), v - on, gap), 'car');
      limit = room(gap - MARGIN, on, v, dt);
    }
    // One beside, which the body would run into before the middle of the way comes to it. One further on is followed
    // from where the two will come together, so that nobody has to stop short beside it.
    const ahead = Math.min(2 * v + 4, SWEEP.ahead);
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || o === car || !alike(car, o) || inLine(car, o) || Math.abs(o.y - car.y) > HEIGHT) continue;
      const dx = o.x - car.x, dz = o.z - car.z, far = ahead + (car.length + o.length) / 2 + 1;
      if (dx * dx + dz * dz > far * far) continue;
      const on = Math.max(o.v * (o.fx * car.fx + o.fz * car.fz), 0);
      const beside = o === leader ? -1 : sweeps(car, o, ahead);
      if (beside >= 0 && beside < nearest) {
        leader = o; nearest = beside;
        lead(eased(accel(v, car.v0, beside + IDM.s0, on, SPEC), v - on, beside + MARGIN), 'car');
        limit = Math.min(limit, room(beside - SWEEP.step, on, v, dt));
      }
      if (o.v < STILL || frontAhead(car, o)) continue;
      const then = sweeps(car, o, ahead, true);
      if (then >= 0) lead(eased(accel(v, car.v0, then, on, SPEC), v - on, then), 'car');
    }
    // (a bus looks with its whole outline instead: below)
    const t = bus ? -1 : thingOnLine(0, (v * v) / 4 + 12);
    if (t >= 0) {
      const gap = line.u[t] - car.s, o = world.obstacles, person = o[hitAt + 3] < 0.5;
      lead(accel(v, car.v0, gap, Math.max(o[hitAt + 4] * line.hx[t] + o[hitAt + 5] * line.hz[t], 0), SPEC), person ? 'person' : 'thing');
      if (gap - MARGIN < limit) limit = gap - MARGIN;
    }
    const k = kerb(car);
    if (k < Infinity) {
      lead(eased(accel(v, car.v0, k + IDM.s0, 0, SPEC), v, k + MARGIN), 'kerb');
      limit = Math.min(limit, k);
    }

    // curves: never faster than lets the car brake gently for what is ahead
    let base = 0;
    const far = car.s + (v * v) / (2 * EASE) + 10;
    for (let i = 0; i < car.m && base < far; i++) {
      const p = car.paths[i];
      for (let j = 0; j < p.curveS.length; j++) {
        const u = base + p.curveS[j];
        if (u < car.s - 2.5 || u > far || p.curveS[j] > p.boxTo) continue;
        const most = Math.sqrt(p.curveV[j] ** 2 + 2 * EASE * Math.max(u - 2.5 - car.s, 0));
        if (most < car.v0) lead(Math.max(IDM.amax * (1 - (v / most) ** 4), -3), 'curve');
      }
      base += p.boxTo;
    }

    if (bus) {
      const stop = town.stand(car, dt);
      car.free = Math.min(stop, BUS.ahead);
      if (stop < Infinity) {
        lead(eased(accel(v, car.v0, stop + IDM.s0, 0, SPEC), v, stop + MARGIN), 'stop');
        limit = Math.min(limit, stop);
      }
      const gap = town.gap(car, cars, world?.obstacles);
      if (gap < Infinity) {
        lead(eased(accel(v, car.v0, gap + IDM.s0 - MARGIN, 0, SPEC), v, gap), 'way');
        limit = Math.min(limit, Math.max(gap - MARGIN, 0));
      }
    } else {
      // a car stops clear of where a bus coming the other way is about to be, while it still can
      for (let i = cap; i < cars.length; i++) {
        const gap = cars[i].on ? town.inWay(car, cars[i], line) - MARGIN : Infinity;
        if (gap === Infinity || v * v > 2 * HARD * Math.max(gap, 0)) continue;
        lead(eased(accel(v, car.v0, gap + IDM.s0, 0, SPEC), v, gap + MARGIN), 'bus');
        limit = Math.min(limit, Math.max(gap, 0));
      }
    }

    // lines the car may not pass
    base = 0;
    const askAt = IDM.s0 + v * IDM.T + (v * v) / (2 * Math.sqrt(IDM.amax * IDM.b)) + 5;
    let lineHeld = false, atLight = false;
    for (let i = 0; i < car.m; i++) {
      const p = car.paths[i], here = car.s - base;
      base += p.boxTo;
      if (p.control < 0 || (i === 0 && here > p.hold)) continue;
      // arms that yield, and equal ones, are come up to slowly, let through or not: 4 m/s at the line
      if (p.control === 2 || p.control === 5) {
        const most = Math.sqrt(16 + 2 * EASE * Math.max(lineOf(p) - here, 0));
        if (most < car.v0) lead(Math.max(IDM.amax * (1 - (v / most) ** 4), -3), 'curve');
      }
      let ok = i < 2 && car.asked[i] && junctions.granted(car, p);
      // (the one after may come to light too late to stop for both: then on, and stop at that one)
      if (ok && i === 0 && short(car) && !junctions.granted(car, car.next) && v * v <= 2 * HARD * Math.max(lineOf(p) - here, 0)) ok = false;
      if (ok) continue;
      const stop = lineOf(p);
      const red = barred(car, i, stop - here);
      const held = red || (i ? halting(p) : halts(car)) || (i < 2 && car.asked[i]) || (i > 0 && stop - here < askAt);
      // past its line and not yet in the crossing, it may still draw up to where it is clear
      const end = here <= stop + 0.05 ? stop : p.hold;
      if (held) {
        const gap = Math.max(end - here, 0);
        lead(eased(accel(v, car.v0, gap + IDM.s0, 0, SPEC), v, gap + MARGIN), 'line');
        if (gap < limit) limit = gap;
        if (bus) car.free = Math.min(car.free, gap);
        if (i === 0 && gap < 1) { lineHeld = true; atLight = dark(p) || (short(car) && dark(car.paths[1])); }
      } else {
        // not asked yet: it still does not go in
        limit = Math.min(limit, Math.max(p.hold - here, 0));
        if (bus) car.free = Math.min(car.free, Math.max(p.hold - here, 0));
      }
      break;
    }
    // no way on yet
    if (car.m < 2) {
      const p = car.paths[0];
      const gap = Math.max((leavesTown(car) ? p.s[p.n - 1] : p.hold) - car.s, 0);
      lead(eased(accel(v, car.v0, gap + IDM.s0, 0, SPEC), v, gap + MARGIN), 'end');
      limit = Math.min(limit, gap);
    }

    // and where it has got to
    let why = asks, speed = Math.max(v + pull[0] * dt, 0);
    if (bus) speed = Math.min(speed, v + BUS.amax * dt);
    // where a bus swings wide its front goes further than its s does
    const pace = bus ? town.api.pace(car.path, car.s) : 1;
    let move = (speed * dt) / pace;
    if (move > limit) { move = Math.max(limit, 0); speed = (move * pace) / dt; }
    if (move > 0) {
      poseAt(car, car.s, was);
      poseAt(car, car.s + move, is);
      let blocked = null;
      for (let ci = 0; ci < cars.length; ci++) {
        const o = cars[ci];
        if (!o.on || o === car || Math.abs(o.y - is.y) > HEIGHT || !overlap(is, o)) continue;
        blocked = o;
        break;
      }
      if (blocked) { why = 'car'; leader = blocked; move = 0; speed = 0; }
      else if (ontoThing(was, is)) { why = 'thing'; move = 0; speed = 0; }
      else if (world?.person && world.person(is) && !world.person(was)) { why = 'person'; move = 0; speed = 0; }
      else take(car, is);
    }
    if (move < 1e-4) speed = 0;
    car.braking = speed < STILL || (speed - v) / dt < -0.7;
    car.v = car.u = speed;
    car.s += move;
    car.rolled += move * pace;
    car.why = why;
    car.leader = why === 'car' || (leader && nearest - move < 30) ? leader : null;
    car.swept = 0;
    car.byYou = why === 'person' || why === 'thing' || why === 'kerb' || (why === 'car' && !!leader?.byYou);

    // at a red, or behind one who is: that wait is not a jam, and no other way is picked for it
    car.atLight = speed < STILL && ((why === 'line' && atLight) || (why === 'car' && !!leader?.atLight));
    if (speed < STILL) {
      car.still += dt;
      if (!car.atLight) {
        // one held by you stays, but not the far end of the queue behind it
        car.jam = bus?.wait > 0 || (car.byYou && !(why === 'car' && faded(car))) ? 0 : car.jam + dt;
        car.atLine = (why === 'line' && lineHeld) || why === 'end' ? car.atLine + dt : 0;
      }
    } else {
      car.still = 0; car.jam = 0; car.atLine = 0;
    }

    // on to the next path
    if (car.m > 1 && car.s >= car.path.boxTo) {
      car.s -= car.path.boxTo;
      const old = car.prev;
      car.prev = car.paths.shift();
      car.paths.push(old);
      car.hasPrev = true;
      car.m--;
      car.asked[0] = car.asked[1]; car.asked[1] = false;
      link(car);
    }
    // one with no next leg never goes on to it: its crossing is given up by hand
    if (car.m < 2 && car.s - car.length > car.path.boxTo) junctions.release(car);
    else if (car.s >= car.length) junctions.passed(car);
  }

  // first at its line too long: another way on, if there is one
  function another(car) {
    const leg = car.paths[0], old = leg.d2;
    car.atLine = 0;
    const d2 = choose(leg.d, old);
    if (d2 === undefined) return;
    // the parts before stay, and the last is written again with the new way out
    leg.n = leg.at; leg.boxTo = leg.base;
    const d3 = choose(d2);
    if (!add(leg, leg.d, d2, d3, leg.k)) add(leg, leg.d, old, leg.d3, leg.k);
    curves(leg);
    car.m = 1;
    // asking again for the new way drops the old asking and keeps its time
    car.asked[0] = car.asked[1] = false;
    link(car);
  }

  // -- coming and going ----------------------------------------------------------------------------

  // the roads within R, and how many cars they should have
  function count() {
    survey();
    nears = 0;
    let want = 0, sum = 0;
    const G = graph.n, R = radius;
    for (const d of usable) {
      const e = d >> 1, a = 4 * E[9 * e], b = 4 * E[9 * e + 1], length = E[9 * e + 2] / 10;
      const ax = G[a] / 10 - world.px, az = G[a + 1] / 10 - world.pz, bx = G[b] / 10 - world.px, bz = G[b + 1] / 10 - world.pz;
      if (Math.min(dist(ax, az), dist(bx, bz)) > R + length) continue;
      const parts = Math.max(Math.ceil(length / 25), 1);
      let inside = 0;
      for (let i = 0; i < parts; i++) {
        const t = (i + 0.5) / parts;
        if (dist(ax + (bx - ax) * t, az + (bz - az) * t) <= R) inside++;
      }
      if (!inside || !open[d]) continue;
      const w = (weightOf(d) * length * inside) / parts / 1000 / (both.has(e) ? 2 : 1);
      if (w <= 0) continue;
      want += w;
      near[nears] = d;
      weights[nears++] = sum += w;
    }
    total = sum;
    target = Math.min(Math.round(want), cap);
  }

  const free = () => { for (let i = 0; i < cap; i++) if (!cars[i].on) return cars[i]; return null; };

  // Writes a car onto d, on to d2 (or any), at s of the first path. -> it, or null where it cannot stand there
  function put(car, d, d2, s, speed, k) {
    car.shape = share(TRAFFIC.shapeShare);
    car.colour = share(TRAFFIC.colourShare);
    const size = TRAFFIC.shapes[car.shape];
    car.length = size.length; car.width = size.width;
    d2 ??= choose(d);
    if (d2 === undefined) return null;
    if (!build(car, 0, d, k ?? roads.lane(d, d2, rand()), d2)) return null;
    car.m = 1; car.hasPrev = false;
    car.s = Math.max(s, car.length);
    car.asked[0] = car.asked[1] = false;
    link(car);
    car.v0 = E[9 * (d >> 1) + 7] * MPH * (0.9 + 0.15 * rand());
    car.v = car.u = speed ?? car.v0;
    car.still = 0; car.jam = 0; car.atLine = 0; car.byYou = false; car.leaving = false; car.leader = null; car.atKerb = car.atLight = false;
    car.why = 'free'; car.braking = false; car.rolled = 0; car.fade = 0; car.exitFree = car.nextExitFree = true;
    car.kerbAfter = 0; car.wayN = 0;
    take(car, poseAt(car, car.s, is));
    return car;
  }

  const admit = (car) => { car.on = true; car.id = ++ids; return car; };

  // the places an own car or the arrival keeps clear
  const clearOf = (x, z, keep) => {
    const list = world.obstacles ?? [];
    for (let k = 0; k < list.length; k += 6) if (list[k + 3] >= 0.5 && dist(list[k] - x, list[k + 2] - z) < 30) return false;
    for (let k = 0; k < (keep?.length ?? 0); k += 2) if (dist(keep[k] - x, keep[k + 1] - z) < 30) return false;
    return true;
  };

  // is anything, or anybody, where the body is (with a little to spare)
  const taken = (body) => {
    const list = world.obstacles;
    for (let k = 0; k < list?.length; k += 6) {
      if (Math.abs(list[k + 1] - body.y) <= HEIGHT && toCar(body, list[k], list[k + 2]) < list[k + 3] + 0.3) return true;
    }
    return !!world.person?.(body);
  };
  const standsOn = (e) => {
    for (const o of cars) if (o.on && o.still > 1) for (let i = 0; i < o.path.ids.length; i++) if (o.path.ids[i] >> 1 === e) return true;
    return false;
  };

  // one try to put a new car on a road. filling: anywhere, seen or not, but 30 m from the arrival
  function appear(filling, keep) {
    const car = free();
    if (!car || !total) return false;
    let r = rand() * total, lo = 0, hi = nears - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (weights[mid] > r) hi = mid; else lo = mid + 1; }
    const d = near[lo], d2 = choose(d);
    if (d2 === undefined) return false;
    // no car goes onto a road that holds a standing one
    if (standsOn(d >> 1)) return false;
    if (!put(car, d, d2, 0, 0)) return false;
    const path = car.path, end = path.control >= 0 ? path.hold : path.boxFrom;
    if (end - 1 < car.length) return false;
    car.s = car.length + rand() * (end - 1 - car.length);
    // no faster than lets it stop at a line ahead, or take the bends there
    let speed = car.v0;
    if (path.control >= 0) speed = Math.min(speed, Math.sqrt(2 * 1.2 * Math.max(lineOf(path) - car.s - 1, 0)));
    if (path.control >= 0 && stopArm(path.control) && car.s > lineOf(path)) return false;
    for (let j = 0; j < path.curveS.length; j++) {
      if (path.curveS[j] > car.s - 2.5) speed = Math.min(speed, Math.sqrt(path.curveV[j] ** 2 + 2 * EASE * Math.max(path.curveS[j] - 2.5 - car.s, 0)));
    }
    car.v = car.u = speed;
    take(car, poseAt(car, car.s, is));
    const off = dist(car.x - world.px, car.z - world.pz);
    if (filling) {
      if (off > radius || off < 30 || !clearOf(car.x, car.z, keep)) return false;
    } else {
      if (off < Math.max(0.6 * radius, NEVER) || off > radius) return false;
      if (inView(car.x, car.z) && off <= (radius < 200 ? 170 : 220)) return false;
      if (!clearOf(car.x, car.z, keep)) return false;
    }
    if (taken(is)) return false;
    // two seconds clear both ways
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || Math.abs(o.y - car.y) > HEIGHT) continue;
      const gap = dist(o.x - car.x, o.z - car.z);
      if (gap < 12 || (o.fx * car.fx + o.fz * car.fz > 0.3 && gap < 2 * Math.max(o.v, speed) + car.length + 4)) return false;
    }
    // nothing standing within what it takes to stop, nor a line it could not stop at gently
    builds = 0;
    extend(car);
    if (car.m < 2) return false;
    let base = 0;
    for (let i = 0; i < car.m; i++) {
      const p = car.paths[i];
      if (i && p.control >= 0) speed = Math.min(speed, Math.sqrt(2 * 1.2 * Math.max(base + lineOf(p) - car.s - 1, 0)));
      for (let j = 0; i && j < p.curveS.length; j++) speed = Math.min(speed, Math.sqrt(p.curveV[j] ** 2 + 2 * EASE * Math.max(base + p.curveS[j] - 2.5 - car.s, 0)));
      base += p.boxTo;
    }
    car.v = car.u = speed;
    look(car, car.s - 1, car.s + (speed * speed) / 3 + 15);
    if (carOnLine(car, 0, false) >= 0 || thingOnLine(0, (speed * speed) / 3 + 15) >= 0) return false;
    admit(car);
    car.fade = filling ? 1 : 0;
    return true;
  }

  // -- the buses, coming and going -------------------------------------------------------------------

  // Puts a bus where it has got to on its loop, if it may be there. filling: as appear()'s
  function show(car, filling, keep) {
    const { i, s } = car.bus;
    // about where that is, before any path is made
    const d = town.api.next(i - 1), e = 9 * (d >> 1), a = 4 * E[e + (d & 1)], b = 4 * E[e + 1 - (d & 1)], t = s / (town.api.lengthOf(i) || 1);
    const gx = (graph.n[a] + (graph.n[b] - graph.n[a]) * t) / 10, gz = (graph.n[a + 1] + (graph.n[b + 1] - graph.n[a + 1]) * t) / 10;
    if (dist(gx - world.px, gz - world.pz) > radius + 60) return false;
    // its tail is clear of the crossing behind
    if (town.clear(i, s, BUS.length) < BUS.length || !busLeg(car, 0, i)) return false;
    car.m = 1; car.hasPrev = false; car.s = s;
    car.asked[0] = car.asked[1] = false;
    link(car);
    const path = car.path;
    if (path.control >= 0 && car.s > lineOf(path) - 1) return false;
    car.v0 = E[9 * (path.start >> 1) + 7] * MPH * 0.9;
    car.still = 0; car.jam = 0; car.atLine = 0; car.byYou = false; car.leaving = false; car.jumping = false; car.leader = null; car.atKerb = false;
    car.why = 'free'; car.braking = false; car.rolled = 0; car.fade = 0; car.exitFree = car.nextExitFree = true;
    car.v = car.u = 0; car.toStop = Infinity;
    car.bus.rx = car.bus.rz = NaN;
    poseAt(car, car.s, is);
    if (Number.isNaN(is.rx)) return false; // the roads behind it are not all there
    take(car, is);
    const off = dist(car.x - world.px, car.z - world.pz);
    if (filling) {
      if (off > radius + 30 || off < 30) return false;
    } else {
      if (off < Math.max(0.6 * radius, NEVER) || off > radius) return false;
      if (inView(car.x, car.z) && off <= (radius < 200 ? 170 : 220)) return false;
    }
    if (!clearOf(car.x, car.z, keep) || taken(is)) return false;
    builds = 0;
    extend(car);
    if (car.m < 2 && !leavesTown(car)) return false;
    // no faster than lets it stop at its stop and at the lines
    let speed = car.bus.wait > 0 ? 0 : car.v0, base = 0;
    for (let l = 0; l < car.m; l++) {
      const p = car.paths[l];
      if (p.control >= 0) speed = Math.min(speed, Math.sqrt(2 * Math.max(base + lineOf(p) - car.s - 1, 0)));
      for (let k = 0; k < p.partJ.length; k++) {
        const to = town.api.stopAt(p.partJ[k]);
        if (to !== null && base + p.partBase[k] + to > car.s) speed = Math.min(speed, Math.sqrt(2 * (base + p.partBase[k] + to - car.s)));
      }
      for (let j = 0; j < p.curveS.length; j++) {
        const u = base + p.curveS[j];
        if (u > car.s - 2.5) speed = Math.min(speed, Math.sqrt(p.curveV[j] ** 2 + 2 * EASE * Math.max(u - 2.5 - car.s, 0)));
      }
      base += p.boxTo;
    }
    car.v = car.u = speed;
    town.sweep(car);
    // clear of every car, with two seconds both ways, and of whatever it could not stop for
    for (let ci = 0; ci < cars.length; ci++) {
      const o = cars[ci];
      if (!o.on || o === car || Math.abs(o.y - car.y) > HEIGHT) continue;
      const gap = dist(o.x - car.x, o.z - car.z), along = o.fx * car.fx + o.fz * car.fz > 0.3;
      if (gap < (car.length + o.length) / 2 + 4 + (along ? 2 * Math.max(o.v, speed) : 0)) return false;
    }
    if (town.gap(car, cars, world.obstacles) < (speed * speed) / 3 + 3) return false;
    admit(car);
    car.fade = filling ? 1 : 0;
    return true;
  }

  // gone from sight; it keeps its place on the loop
  function hide(car) {
    town.leave(car);
    release(car);
  }

  // a bus is never taken away: unseen it goes on round the loop, and out of a jam it is put 100 m on
  function roam(car, dt) {
    if (!car.on) {
      town.api.advance(car.bus, dt);
      // (a path is several ms: not every step)
      if (--car.retry < 0) { car.retry = 14; show(car, false); }
      return;
    }
    const off = dist(car.x - world.px, car.z - world.pz);
    if (car.leaving && off < NEVER && inView(car.x, car.z)) car.leaving = car.jumping = false;
    if (!car.leaving) {
      const stuck = car.jam >= JAM && faded(car);
      if (stuck || off > radius + 30 || (car.m < 2 && car.still > 1 && faded(car))) { car.leaving = true; car.jumping = stuck; }
    }
    car.fade = Math.min(Math.max(car.fade + (car.leaving ? -dt : dt) / TRAFFIC.fade, 0), 1);
    if (!car.leaving || car.fade > 0) return;
    hide(car);
    if (car.jumping) town.api.skip(car.bus, 100);
  }

  function tick() {
    const dt = TRAFFIC.step;
    time += dt;
    builds = 0;
    if (--counted < 0) { counted = 29; count(); }

    let live = 0;
    for (let ci = 0; ci < cars.length; ci++) {
      const car = cars[ci];
      if (car.bus) { roam(car, dt); continue; }
      if (!car.on) continue;
      const off = dist(car.x - world.px, car.z - world.pz);
      // turned on before it had gone: it stays
      if (car.leaving && off < NEVER && inView(car.x, car.z)) car.leaving = false;
      if (!car.leaving) {
        if (off > radius + 30 || (car.jam >= JAM && faded(car)) || (car.m < 2 && car.still > 1 && faded(car))) car.leaving = true;
        else live++;
      }
      car.fade = Math.min(Math.max(car.fade + (car.leaving ? -dt : dt) / TRAFFIC.fade, 0), 1);
      if (car.leaving && car.fade <= 0) release(car);
    }
    // one try a step: a path through a crossing is not free
    if (live < target) { if (appear(false)) live++; }

    for (let ci = 0; ci < cars.length; ci++) {
      const car = cars[ci];
      if (!car.on) continue;
      if (car.atLine >= ANOTHER && !car.bus) another(car);
      extend(car);
      ask(car);
    }
    junctions.tick(time);
    for (const car of cars) car.swept = 0;
    for (let i = cap; i < cars.length; i++) if (cars[i].on) town.sweep(cars[i]);
    for (const car of cars) if (car.on) drive(car, dt);
  }

  const traffic_ = {
    cars,
    lastMs: 0,
    get target() { return target; },
    get time() { return time; },
    step(dt, w) {
      const t0 = now();
      world = w;
      acc = Math.min(acc + dt, TRAFFIC.mostFrame);
      while (acc >= TRAFFIC.step - 1e-9) { acc -= TRAFFIC.step; tick(); }
      this.lastMs = now() - t0;
    },
    reset(px, pz, keepClear) {
      for (const car of cars) if (car.on) (car.bus ? hide : release)(car);
      world = { px, pz, viewYaw: 0, halfFov: 0.6, obstacles: world?.obstacles, person: world?.person };
      acc = 0;
      count();
      counted = 29;
      const keep = [px, pz, ...(keepClear ?? [])];
      for (let i = cap; i < cars.length; i++) { builds = 0; show(cars[i], true, keep); }
      for (let tries = 0, live = 0; tries < 40 * cap && live < target; tries++) {
        builds = 0;
        if (appear(true, keep)) live++;
      }
    },
    place(d, d2, s, v, k) {
      survey();
      const car = free();
      if (!car || !put(car, d, d2, s, v, k)) return null;
      car.fade = 1;
      return admit(car);
    },
    dropTile(key) {
      for (const car of cars) if (car.on && tileKey(...tileOf(car.x, car.z)) === key) (car.bus ? hide : release)(car);
      counted = 0;
    },
    circles(out, x, z, y) {
      let n = 0;
      for (let ci = 0; ci < cars.length; ci++) {
        const car = cars[ci];
        if (!car.on || Math.abs(car.y - y) > HEIGHT || dist(car.x - x, car.z - z) > 20 + car.length / 2) continue;
        if (car.bus) { n = town.api.circles(car, out, 3 * n) / 3; continue; }
        // six along its middle, close enough to leave no notch in its sides, and one in each corner
        const reach = car.length / 2 - car.width / 2;
        for (let i = 0; i < 6; i++) {
          const o = -reach + (2 * reach * i) / 5;
          out[3 * n] = car.x + car.fx * o; out[3 * n + 1] = car.z + car.fz * o; out[3 * n + 2] = car.width / 2 + SIDE;
          n++;
        }
        for (let i = 0; i < 4; i++) {
          const a = (i & 1 ? -1 : 1) * (car.length / 2 - CORNER.in), b = (i & 2 ? -1 : 1) * (car.width / 2 - CORNER.in);
          out[3 * n] = car.x + car.fx * a - car.fz * b; out[3 * n + 1] = car.z + car.fz * a + car.fx * b; out[3 * n + 2] = CORNER.r;
          n++;
        }
      }
      out.length = 3 * n;
      return n;
    },
    occupied(x, z, r, y) {
      for (let ci = 0; ci < cars.length; ci++) {
        const car = cars[ci];
        if (!car.on || Math.abs(car.y - y) > HEIGHT) continue;
        if (toCar(car, x, z) < r) return true;
        if (car.v < STILL || dist(car.x - x, car.z - z) > 2 * car.v + car.length + r) continue;
        if (car.bus) {
          for (let i = 0; i < car.aheadN && car.ahead[6 * i + 5] <= 2 * car.v; i++) {
            if (toCar(town.body(car, i - 1, probe), x, z) < r) return true;
          }
          continue;
        }
        for (let u = car.s; u <= car.s + 2 * car.v; u += 0.5) {
          at(car, u, spot);
          if (dist(spot.x - x, spot.z - z) < r + car.width / 2) return true;
        }
      }
      return false;
    },
    forCrowd(out) {
      for (const car of cars) {
        if (!car.on || !world || dist(car.x - world.px, car.z - world.pz) > TRAFFIC.crowd) continue;
        car.wayN = 0;
        const to = car.v > 0.5 ? car.s + Math.min(3 + car.v * WAY.s, WAY.step * (WAY.n - 1)) : -1;
        for (let u = car.s; u <= to; u += WAY.step) {
          at(car, u, spot);
          car.way[2 * car.wayN] = spot.x; car.way[2 * car.wayN + 1] = spot.z;
          car.wayN++;
        }
        out.push(car);
      }
      return out;
    },
  };
  return traffic_;
}
