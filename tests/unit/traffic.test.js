// traffic.js: the cars driving, on a made-up grid of streets and on the shipped tiles round Main Street.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graphOf } from '../../tools/lib/roads/index.mjs';
import { createRoads } from '../../src/shared/lanes.js';
import { createJunctions } from '../../src/shared/junction.js';
import { CLASSES, decodeRoads, makeLine, netToRoads } from '../../src/shared/road.js';
import { parseKey, tileOf, updateLoaded } from '../../src/shared/tilegrid.js';
import { TRAFFIC, createTraffic } from '../../src/shared/traffic.js';

const DT = 1 / 30;

// -- a town made by hand: streets on a grid, `step` m apart, n crossings each way -------------------

function lineOf(ax, az, bx, bz, y, half = 3.6) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2) + 1, all = (f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
  return makeLine(all((t) => ax + (bx - ax) * t), all((t) => az + (bz - az) * t), all(y), all(() => half), all(() => half), 0);
}

// controls: (edge runs east, class) -> what stops an arm at a crossing
function town({ n = 5, step = 150, control = (east) => (east ? 0 : 1), type = 'tertiary' } = {}) {
  const nodes = new Map(), edges = [];
  const node = (i, j) => {
    const id = j * n + i + 1;
    if (!nodes.has(id)) nodes.set(id, { id, x: i * step, z: j * step, control: 0, arms: [] });
    return nodes.get(id);
  };
  const add = (a, b) => {
    const id = edges.length;
    const edge = {
      id, way: 100 + id, a: a.id, b: b.id, ids: [a.id, b.id], cls: CLASSES.indexOf(type), flags: 0, lanes: [1, 1], nom: 3.6, speed: 25,
      layer: 0, name: '', line: lineOf(a.x, a.z, b.x, b.z, () => 0), trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [],
    };
    a.arms.push({ edge, end: 0 });
    b.arms.push({ edge, end: 1 });
    edges.push(edge);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (i + 1 < n) add(node(i, j), node(i + 1, j));
    if (j + 1 < n) add(node(i, j), node(i, j + 1));
  }
  const net = { edges, nodes, paths: [], brickCrossings: new Set() };
  const graph = graphOf(net).graph;
  const j = [];
  const places = [...nodes.keys()].sort((a, b) => a - b);
  for (const v of nodes.values()) {
    if (v.arms.length < 3) continue;
    j.push({
      n: [places.indexOf(v.id)], i: [],
      a: v.arms.map(({ edge, end }) => {
        const east = nodes.get(edge.a).z === nodes.get(edge.b).z;
        return [edge.id, end, control(east, v), end ? Math.round((edge.line.s[edge.line.n - 1] - 7.7) * 10) : 77, 0];
      }),
    });
  }
  const traffic = { v: 1, off: [], j };
  return { graph, traffic, pieces: [['all', netToRoads(net, { list: [], fallbacks: [] }, []).edges]], mid: ((n - 1) * step) / 2 };
}

const json = (path) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'));
let shipped;
// the shipped town round (x, z)
function mainStreet(x = 650, z = -250, r = 500) {
  shipped ??= { graph: json('roads.graph.json'), traffic: json('traffic.json'), manifest: json('manifest.json') };
  const pieces = [];
  for (const key of Object.keys(shipped.manifest.tiles)) {
    const [tx, tz] = key.split('_').map(Number);
    if (Math.abs(tx * 256 + 128 - x) > r || Math.abs(tz * 256 + 128 - z) > r) continue;
    const record = json(`t/${key}.json`).r;
    if (record) pieces.push([key, decodeRoads(record, tx, tz).edges]);
  }
  return { graph: shipped.graph, traffic: shipped.traffic, pieces };
}

function make(t, { seed = 1, cap = 25, radius = 250, px = t.mid ?? 650, pz = t.mid ?? -250, fill = true } = {}) {
  const roads = createRoads(t.graph, t.traffic);
  for (const [key, edges] of t.pieces) roads.addPieces(key, edges);
  const junctions = createJunctions(t.traffic);
  const traffic = createTraffic({ roads, junctions, graph: t.graph, traffic: t.traffic, seed, cap, radius });
  const world = { px, pz, viewYaw: 0, halfFov: 0.6, obstacles: [] };
  if (fill) traffic.reset(px, pz);
  return { traffic, world, roads, junctions };
}

const on = (traffic) => traffic.cars.filter((c) => c.on);
const axes = (c) => [Math.sin(c.yaw), -Math.cos(c.yaw)];
// metres from a point to a car's rectangle, 0 inside
function toCar(c, x, z) {
  const [fx, fz] = axes(c), dx = x - c.x, dz = z - c.z;
  return Math.hypot(Math.max(Math.abs(dx * fx + dz * fz) - c.length / 2, 0), Math.max(Math.abs(dz * fx - dx * fz) - c.width / 2, 0));
}
function overlap(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, [ax, az] = axes(a), [bx, bz] = axes(b);
  for (const [ux, uz] of [[ax, az], [-az, ax], [bx, bz], [-bz, bx]]) {
    const half = (c, [fx, fz]) => (Math.abs(fx * ux + fz * uz) * c.length + Math.abs(fx * uz - fz * ux) * c.width) / 2;
    if (Math.abs(dx * ux + dz * uz) >= half(a, [ax, az]) + half(b, [bx, bz])) return false;
  }
  return true;
}
const overlapsNow = overlap;
function noOverlap(traffic, when) {
  const list = on(traffic);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      assert.ok(Math.abs(list[i].y - list[j].y) > 2.5 || !overlap(list[i], list[j]), `cars ${list[i].id} and ${list[j].id} overlap at ${when} s (${list[i].x.toFixed(1)}, ${list[i].z.toFixed(1)})`);
    }
  }
}
// seconds of simulated time, one step at a call of f(t)
function run({ traffic, world }, seconds, f) {
  for (let i = 1; i <= seconds * 30; i++) {
    traffic.step(DT, world);
    f?.(i * DT);
  }
}
const inView = (w, c) => ((c.x - w.px) * Math.sin(w.viewYaw) - (c.z - w.pz) * Math.cos(w.viewYaw)) / Math.hypot(c.x - w.px, c.z - w.pz) >= Math.cos(w.halfFov);
// the arms of the middle crossing: where a car going in stands, and the movement it makes
const armsInto = (t, roads, x, z) => {
  const out = [];
  for (let d = 0; d < (t.graph.e.length / 9) * 2; d++) {
    const to = 4 * t.graph.e[9 * (d >> 1) + 1 - (d & 1)];
    if (t.graph.n[to] / 10 === x && t.graph.n[to + 1] / 10 === z) out.push(d);
  }
  return out;
};

test('no two cars ever overlap', () => {
  const t = town({ control: (east) => (east ? 0 : 1) });
  const sim = make(t, { radius: 280 });
  run(sim, 240, (at) => noOverlap(sim.traffic, at));
  assert.ok(on(sim.traffic).length > 3, 'cars to overlap');
});

test('no car ever touches a standing player or a player who steps out', () => {
  const sim = make(town(), { radius: 280 });
  const { traffic, world } = sim;
  let px = 0, pz = 0, since = 0, steps = 0, touched = 0;
  run(sim, 400, (now) => {
    since -= DT;
    const car = on(traffic).find((c) => c.v > 3);
    if (since <= 0 && car) {
      // somewhere in front of a moving car, one stopping distance or less
      const [fx, fz] = axes(car), far = car.length / 2 + 0.6 + ((steps * 7) % 11);
      px = car.x + fx * far; pz = car.z + fz * far;
      since = 8; steps++;
      if (on(traffic).some((c) => toCar(c, px, pz) < 0.4)) { since = 0; px = 1e5; }
      world.obstacles = [px, 0, pz, 0.35, 0, 0];
    }
    if (world.obstacles.length) for (const c of on(traffic)) if (toCar(c, px, pz) < 0.35) touched++;
  });
  assert.ok(steps > 20, `steps out: ${steps}`);
  assert.equal(touched, 0);
});

test('none appears or leaves in view inside 100 m', () => {
  const sim = make(town({ n: 6 }), { radius: 250 });
  const { traffic, world } = sim;
  let last = new Map(on(traffic).map((c) => [c.id, { x: c.x, z: c.z, fade: c.fade }])), seen = 0, left = 0;
  run(sim, 300, (now) => {
    // the player walks east and back, looking round
    world.px = 375 + 250 * Math.sin(now / 40);
    world.viewYaw = now / 7;
    const list = new Map(on(traffic).map((c) => [c.id, { x: c.x, z: c.z, fade: c.fade }]));
    for (const [id, c] of list) if (!last.has(id)) { seen++; assert.ok(Math.hypot(c.x - world.px, c.z - world.pz) >= 99 || !inView(world, c), 'appears'); assert.ok(c.fade < 0.1, 'comes with its fade'); }
    for (const [id, c] of last) if (!list.has(id)) { left++; assert.ok(Math.hypot(c.x - world.px, c.z - world.pz) >= 99 || !inView(world, c), 'leaves'); assert.ok(c.fade < 0.1, 'goes with its fade'); }
    last = list;
  });
  assert.ok(seen > 10 && left > 10, `came ${seen}, went ${left}`);
});

test('counts follow road class, within the cap', () => {
  const average = (type, cap) => {
    const sim = make(town({ n: 6, type }), { cap });
    let sum = 0, k = 0;
    run(sim, 120, () => { sum += on(sim.traffic).length; k++; assert.ok(on(sim.traffic).length <= cap); });
    return { mean: sum / k, target: sim.traffic.target };
  };
  const quiet = average('residential', 25), busy = average('tertiary', 25), main = average('primary', 25), phone = average('primary', 10);
  assert.ok(quiet.target < busy.target && busy.target < main.target + 1, JSON.stringify([quiet, busy, main]));
  assert.ok(quiet.mean < busy.mean);
  assert.equal(main.target, 25);
  assert.equal(phone.target, 10);
});

test('no car stands 60 s while the player is far', () => {
  const sim = make(town({ n: 6, control: () => 5 }), { radius: 300, px: 375, pz: 375 });
  const stood = new Map();
  let worst = 0;
  run(sim, 420, () => {
    for (const c of on(sim.traffic)) {
      const far = Math.hypot(c.x - sim.world.px, c.z - sim.world.pz) > 120;
      stood.set(c.id, c.v < 0.1 && far ? (stood.get(c.id) ?? 0) + DT : 0);
      worst = Math.max(worst, stood.get(c.id));
    }
  });
  assert.ok(stood.size > 20, `cars seen: ${stood.size}`);
  assert.ok(worst < 60, `stood ${worst.toFixed(0)} s`);
});

// one long street: the cars asked for are placed on it, from x = 0 eastward
const street = () => town({ n: 2, step: 500 });
const east = 0; // d of edge 0, a to b: east along z = 0

test('a blocked road queues and clears', () => {
  const t = street();
  const sim = make(t, { fill: false, px: 250, pz: 30, radius: 250, cap: 3 });
  const { traffic, world } = sim;
  sim.world.halfFov = 3.2; // all seen: nothing is taken away
  traffic.reset(5000, 5000);
  const cars = [traffic.place(east, undefined, 100, 10), traffic.place(east, undefined, 70, 10), traffic.place(east, undefined, 40, 10)];
  assert.ok(cars.every(Boolean));
  const lane = cars[0].z;
  world.obstacles = [250, 0, lane, 0.35, 0, 0];
  run(sim, 60, (at) => noOverlap(traffic, at));
  for (const c of cars) assert.ok(c.v < 0.05, `stands: ${c.v}`);
  const front = cars[0].x + cars[0].length / 2;
  assert.ok(250 - front > 0.5 && 250 - front < 4, `stops short by ${250 - front}`);
  for (let i = 1; i < 3; i++) {
    const gap = cars[i - 1].x - cars[i - 1].length / 2 - (cars[i].x + cars[i].length / 2);
    assert.ok(gap > 0.5 && gap < 4, `gap ${gap}`);
  }
  world.obstacles = [];
  const before = cars.map((c) => c.x);
  run(sim, 15);
  cars.forEach((c, i) => assert.ok(c.x > before[i] + 20, `drives off: ${c.x - before[i]}`));
});

test('a car passes a junction it is let through at over 80% of v0', () => {
  const t = town({ n: 3, control: (e) => (e ? 0 : 1) });
  const sim = make(t, { fill: false, cap: 1, px: 150, pz: 180 });
  const { traffic } = sim;
  sim.world.halfFov = 3.2;
  traffic.reset(5000, 5000);
  // edge from (0, 150) to (150, 150), and on to (300, 150): through the middle, which goes first
  const [a, b] = armsInto(t, sim.roads, 150, 150).filter((d) => d % 2 === 0).map((d) => d);
  const d = [a, b].find((v) => t.graph.n[4 * t.graph.e[9 * (v >> 1)] + 1] === 1500);
  const d2 = sim.roads.next(d).find((v) => sim.roads.turn(d, v) === 'through');
  const car = traffic.place(d, d2, 20, 10);
  let slowest = Infinity;
  run(sim, 30, () => { if (car.on && car.x > 100 && car.x < 200) slowest = Math.min(slowest, car.v / (25 * 0.44704 * 0.9)); });
  assert.ok(car.x > 200 || !car.on, `got through: ${car.x}`);
  assert.ok(slowest > 0.8, `slowest ${slowest}`);
});

test('the player on each exit of a crossroads in turn: the other movements keep flowing', () => {
  const t = town({ n: 5, control: () => 3 });
  const sim = make(t, { radius: 300 });
  const { traffic, world } = sim;
  const mid = 300;
  const through = new Map(); // car id -> it was in the middle
  let exits = 0;
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    let passed = 0;
    // standing on the way out, in the lane leaving
    const px = mid + dx * 14 - dz * 1.8, pz = mid + dz * 14 + dx * 1.8;
    world.obstacles = [px, 0, pz, 0.35, 0, 0];
    run(sim, 150, () => {
      for (const c of on(traffic)) {
        const inside = Math.hypot(c.x - mid, c.z - mid) < 6;
        if (inside) through.set(c.id, true);
        else if (through.get(c.id) && Math.hypot(c.x - mid, c.z - mid) > 20) { through.delete(c.id); passed++; }
      }
    });
    if (passed) exits++;
  }
  assert.equal(exits, 4, 'cars got through the crossroads with each exit blocked');
});

test('a car does not slow for a walker who stops at the kerb', () => {
  const sim = make(street(), { fill: false, cap: 1, px: 250, pz: 30 });
  sim.world.halfFov = 3.2;
  sim.traffic.reset(5000, 5000);
  const car = sim.traffic.place(east, undefined, 40, 9);
  // on the pavement 5 m right of the lane, walking to the road but not on a crossing: given standing
  sim.world.obstacles = [120, 0, car.z + 5, 0.25, 0, 0];
  let slowest = Infinity;
  run(sim, 15, () => { if (car.x < 150) slowest = Math.min(slowest, car.v); });
  assert.ok(car.on && car.x > 150, `went by: ${car.x}`);
  assert.ok(slowest > 8.5, `slowed to ${slowest}`);
});

test('a car stops before the crossing for a walker who has waited 5 s, and goes on when they have crossed', () => {
  const sim = make(street(), { fill: false, cap: 1, px: 250, pz: 30 });
  const { traffic, world } = sim;
  world.halfFov = 3.2;
  traffic.reset(5000, 5000);
  const car = traffic.place(east, undefined, 40, 9);
  world.waiting = [200, car.z + 4, 200, car.z - 6, 0, 8];
  let slowest = Infinity;
  run(sim, 24);
  assert.ok(car.v < 0.05 && car.x + car.length / 2 < 198.5 && car.x + car.length / 2 > 194, `waits at ${car.x + car.length / 2}, ${car.v}`);
  // they set off
  world.waiting = [];
  let z = car.z + 4;
  run(sim, 12, () => { z -= 1.3 * DT; world.obstacles = [200, 0, z, 0.25, 0, -1.3]; slowest = Math.min(slowest, toCar(car, 200, z)); });
  assert.ok(slowest > 0.3, `came within ${slowest}`);
  run(sim, 10, () => { world.obstacles = []; });
  assert.ok(car.x > 220, `went on: ${car.x}`);
});

test('no car stands in a crossing for walkers at its far side, and one before it is still waited for', () => {
  const t = town({ control: () => 0 });
  const go = (x) => {
    const sim = bare(t, { cap: 1, px: 300, pz: 330 });
    const d = armsInto(t, sim.roads, 300, 300).find((d) => !(d & 1) && t.graph.n[4 * t.graph.e[9 * (d >> 1)]] === 1500);
    const car = sim.traffic.place(d, sim.roads.next(d).find((d2) => sim.roads.turn(d, d2) === 'through'), 40, 9);
    sim.world.waiting = [x, car.z + 4, x, car.z - 6, 0, 8];
    run(sim, x > 300 ? 25 : 18);
    return car;
  };
  const far = go(309);
  assert.ok(far.x > 330, `stands for those beyond: ${far.x.toFixed(1)}, ${far.v.toFixed(1)}`);
  const near = go(294);
  assert.ok(near.v < 0.05 && near.x + near.length / 2 < 294, `waits before the box: ${near.x.toFixed(1)}`);
});

test('a car waits 10 s for walkers who do not set off, and then goes on', () => {
  const sim = bare(street(), { cap: 1 });
  const car = sim.traffic.place(east, undefined, 40, 9);
  sim.world.waiting = [200, car.z + 4, 200, car.z - 6, 0, 8];
  let stood = 0;
  run(sim, 45, () => { if (car.v < 0.1) stood += DT; });
  assert.ok(stood > 8 && stood < 11.5, `stood ${stood.toFixed(1)} s`);
  assert.ok(car.x > 220, `went on: ${car.x}`);
});

test('the far end of a queue behind you goes once nobody sees it', () => {
  const sim = bare(street(), { cap: 2, px: 100, pz: 40 });
  Object.assign(sim.world, { halfFov: 0.6, viewYaw: Math.PI });
  const front = sim.traffic.place(east, undefined, 250, 0), rear = sim.traffic.place(east, undefined, 242, 0);
  sim.world.obstacles = [front.x + 4, 0, front.z, 0.6, 0, 0];
  const ids = [front.id, rear.id];
  run(sim, 40);
  const there = ids.map((id) => sim.traffic.cars.some((c) => c.on && c.id === id));
  assert.deepEqual(there, [true, false]);
});

test('a car on a deck is no circle under it', () => {
  const sim = make(street(), { fill: false, cap: 1, px: 250, pz: 30 });
  sim.traffic.reset(5000, 5000);
  const car = sim.traffic.place(east, undefined, 100, 0);
  sim.world.halfFov = 3.2;
  run(sim, 0.1);
  const out = [];
  assert.equal(sim.traffic.circles(out, car.x, car.z, car.y), 10);
  // they are the outline: nowhere does it stick out of them, or they from it, by much
  const [fx, fz] = axes(car);
  for (let a = -1; a <= 1; a += 0.05) {
    for (const [u, v] of [[a, 1], [a, -1], [1, a], [-1, a]]) {
      const x = car.x + (fx * u * car.length - fz * v * car.width) / 2, z = car.z + (fz * u * car.length + fx * v * car.width) / 2;
      const gap = Math.min(...Array.from({ length: 10 }, (_, i) => Math.hypot(x - out[3 * i], z - out[3 * i + 1]) - out[3 * i + 2]));
      assert.ok(gap <= 0.01 && gap >= -0.3, `${gap.toFixed(2)} at ${u.toFixed(2)}, ${v.toFixed(2)}`);
    }
  }
  assert.equal(out.length % 3, 0);
  assert.equal(sim.traffic.circles(out, car.x, car.z, car.y - 4), 0);
  assert.equal(sim.traffic.circles(out, car.x, car.z, car.y + 4), 0);
  assert.equal(sim.traffic.occupied(car.x, car.z, 1, car.y - 4), false);
  assert.equal(sim.traffic.occupied(car.x, car.z, 1, car.y), true);
});

const states = (traffic) => on(traffic).map((c) => [c.id, c.shape, c.colour, c.x, c.z, c.v, c.fade]);

test('same seed, same run', () => {
  const t = town();
  const a = make(t, { seed: 7 }), b = make(t, { seed: 7 }), c = make(t, { seed: 8 });
  for (const sim of [a, b, c]) run(sim, 60);
  assert.ok(on(a.traffic).length > 0);
  assert.deepEqual(states(a.traffic), states(b.traffic));
  assert.notDeepEqual(states(a.traffic), states(c.traffic));
});

test('30 and 60 frames a second give the same states', () => {
  const t = town();
  const a = make(t), b = make(t);
  for (let i = 0; i < 900; i++) a.traffic.step(1 / 30, a.world);
  for (let i = 0; i < 1800; i++) b.traffic.step(1 / 60, b.world);
  assert.ok(on(a.traffic).length > 0);
  assert.deepEqual(states(a.traffic), states(b.traffic));
});

test('a hidden-tab frame makes no jump', () => {
  const sim = make(town());
  run(sim, 5);
  const before = new Map(on(sim.traffic).map((c) => [c.id, [c.x, c.z]]));
  assert.ok(before.size > 0);
  sim.traffic.step(120, sim.world);
  for (const c of on(sim.traffic)) {
    const p = before.get(c.id);
    if (p) assert.ok(Math.hypot(c.x - p[0], c.z - p[1]) <= 0.25 * c.v + 1, 'moved too far');
  }
  assert.ok(TRAFFIC.mostFrame <= 0.25);
});

test('10 simulated minutes round Main Street: no overlap, nobody stands long far off', () => {
  const sim = make(mainStreet(), { px: 650, pz: -250 });
  const { traffic, world } = sim;
  const stood = new Map();
  let worst = 0, most = 0, moving = 0, samples = 0;
  const speed = new Map();
  let sharp = 0;
  run(sim, 600, (at) => {
    noOverlap(traffic, at);
    // braking harder than 4 m/s2 for a line, a bend or the end of a way: nobody is there to be in the way
    for (const c of on(traffic)) {
      if (['line', 'curve', 'end'].includes(c.why) && (c.v - (speed.get(c.id) ?? c.v)) / DT < -4) sharp++;
      speed.set(c.id, c.v);
    }
    most = Math.max(most, on(traffic).length);
    for (const c of on(traffic)) {
      samples++;
      if (c.v > 1) moving++;
      const far = Math.hypot(c.x - world.px, c.z - world.pz) > 120;
      stood.set(c.id, c.v < 0.1 && far ? (stood.get(c.id) ?? 0) + DT : 0);
      worst = Math.max(worst, stood.get(c.id));
    }
  });
  assert.ok(most >= 8, `cars: ${most}`);
  assert.ok(moving > samples / 2, `moving ${(moving / samples).toFixed(2)}`);
  assert.ok(worst < 60, `stood ${worst.toFixed(0)} s`);
  assert.equal(sharp, 0, 'sharp braking with nobody in the way');
});

test('25 cars and 60 people step under 1 ms in Node', () => {
  const sim = make(town({ n: 6, type: 'primary' }), { radius: 280 });
  const obstacles = [];
  for (let i = 0; i < 60; i++) obstacles.push(375 + (i % 10) * 8, 0, 381 + Math.floor(i / 10) * 8, 0.25, 0, 0);
  sim.world.obstacles = obstacles;
  run(sim, 20);
  const ms = [];
  run(sim, 30, () => ms.push(sim.traffic.lastMs));
  ms.sort((a, b) => a - b);
  assert.ok(on(sim.traffic).length >= 20, `cars ${on(sim.traffic).length}`);
  assert.ok(ms[ms.length >> 1] < 1, `median ${ms[ms.length >> 1]} ms`);
});

test('on Main Street nobody waits much over 30 s to cross', () => {
  const t = mainStreet();
  // across the middle of the longest primary road within 250 m
  let best = null;
  for (const [, edges] of t.pieces) {
    for (const e of edges) {
      const l = e.line, i = l.n >> 1, L = l.s[l.n - 1] - l.s[0];
      if (CLASSES[e.cls] === 'primary' && Math.hypot(l.x[i] - 650, l.z[i] + 250) < 250 && !(best?.L > L)) {
        const dx = l.x[i + 1] - l.x[i - 1], dz = l.z[i + 1] - l.z[i - 1], n = Math.hypot(dx, dz);
        best = { L, x: l.x[i], z: l.z[i], y: l.y[i], nx: -dz / n, nz: dx / n };
      }
    }
  }
  const { x, z, y, nx, nz } = best;
  const sim = make(t, { px: x + 12 * nx, pz: z + 12 * nz });
  const { traffic, world } = sim;
  let waited = 0, worst = 0, crossed = 0, across = 0, came = 0;
  run(sim, 600, () => {
    if (across > 0) {
      // on the way over, 1.3 m/s
      across += 1.3 * DT;
      world.obstacles = [x + (across - 8) * nx, y, z + (across - 8) * nz, 0.25, 1.3 * nx, 1.3 * nz];
      if (across >= 16) { across = 0; waited = 0; crossed++; world.obstacles = []; }
      return;
    }
    waited += DT;
    worst = Math.max(worst, waited);
    world.waiting = [x - 7 * nx, z - 7 * nz, x + 7 * nx, z + 7 * nz, y, waited];
    // nobody coming who could not stop, or everybody stands
    const coming = on(traffic).filter((c) => {
      const along = (x - c.x) * Math.sin(c.yaw) - (z - c.z) * Math.cos(c.yaw), off = Math.abs((x - c.x) * Math.cos(c.yaw) + (z - c.z) * Math.sin(c.yaw));
      return off < 8 && along > -c.length / 2 - 1.5 && c.v > 0.1 && along < 5 * c.v + c.length;
    });
    came += coming.length ? 1 : 0;
    if (waited > 1 && !coming.length) { across = 1e-3; world.waiting = []; }
  });
  assert.ok(crossed > 10 && came > 0, `crossed ${crossed}, cars came ${came}`);
  assert.ok(worst < 40, `waited ${worst.toFixed(0)} s`);
});

// Two places where an arm lies wholly within its crossing, and a road leads from that crossing back into it. The player
// stands there and sees all round, so nothing near is ever taken away.
test('the two crossings that could lock go on flowing', () => {
  for (const [x, z] of [[252, -53], [155, -1207]]) {
    for (const seed of [4, 10]) {
      const sim = make(mainStreet(x, z), { px: x, pz: z, seed });
      sim.world.halfFov = 3.2;
      const stood = new Map();
      let worst = 0;
      run(sim, 450, () => {
        for (const c of on(sim.traffic)) {
          if (Math.hypot(c.x - x, c.z - z) > 100) continue;
          stood.set(c.id, c.v < 0.1 ? (stood.get(c.id) ?? 0) + DT : 0);
          worst = Math.max(worst, stood.get(c.id));
        }
      });
      assert.ok(stood.size > 20, `cars seen: ${stood.size}`);
      assert.ok(worst < 60, `at ${x}, ${z} seed ${seed} a car stood ${worst.toFixed(0)} s`);
    }
  }
});

// the tiles a player standing at (x, z) has loaded
function loadedAt(x, z) {
  const { manifest } = (mainStreet(x, z, 0), shipped);
  const have = new Map();
  for (const key of Object.keys(manifest.tiles)) {
    const record = json(`t/${key}.json`).r;
    if (record) have.set(key, record);
  }
  const { load } = updateLoaded(new Set(), ...tileOf(x, z), 2, manifest.tileRange, (key) => have.has(key));
  return { graph: shipped.graph, traffic: shipped.traffic, pieces: load.map((key) => [key, decodeRoads(have.get(key), ...parseKey(key)).edges]) };
}

test('two cars with leave to go never stop each other in a skewed crossing', () => {
  // at (153, -1207) two turns that the rules let go together take the same ground with the longer cars
  const px = 200, pz = -1350;
  const sim = make(loadedAt(px, pz), { px, pz, seed: 3 });
  sim.world.halfFov = 3.2;
  const stood = new Map();
  let worst = 0;
  run(sim, 300, () => {
    for (const c of on(sim.traffic)) {
      c.jam = 0; // nobody is taken away, so a lock would stay
      stood.set(c.id, c.v < 0.1 ? (stood.get(c.id) ?? 0) + DT : 0);
      worst = Math.max(worst, stood.get(c.id));
    }
  });
  assert.ok(stood.size > 20, `cars seen: ${stood.size}`);
  assert.ok(worst < 60, `a car stood ${worst.toFixed(0)} s`);
});

test('a car let through does not brake hard when the crossing after turns out to be close behind', () => {
  // round (-64, 714) a leg of 20 m ends at another crossing's line
  const x = -64, z = 714;
  for (const seed of [1, 2]) {
    const sim = make(loadedAt(x - 30, z - 40), { px: x - 30, pz: z - 40, seed });
    sim.world.halfFov = 3.2;
    const was = new Map();
    let near = 0, hard = 0;
    run(sim, 600, () => {
      for (const c of on(sim.traffic)) {
        if (c.why === 'line' && (c.v - was.get(c.id)) / DT < -4) hard++;
        if (Math.hypot(c.x - x, c.z - z) < 20) near++;
        was.set(c.id, c.v);
      }
    });
    assert.ok(near > 100, 'cars by the crossing');
    assert.equal(hard, 0, `seed ${seed}: ${hard} steps of hard braking for a line`);
  }
});

// -- cars put by hand ----------------------------------------------------------------------------

// an empty town, all of it seen: only the cars placed are on it
function bare(t, { cap, px = 250, pz = 30, seed = 1 }) {
  const sim = make(t, { fill: false, cap, px, pz, seed });
  sim.world.halfFov = 3.2;
  sim.traffic.reset(5000, 5000);
  return sim;
}

test('where two lanes merge one car goes first and the other follows it', () => {
  // south of (303, -4916) both lanes of edge 974 run into the one lane of 17250, with nothing to say who goes first
  const t = loadedAt(315, -4863);
  const a = 422.1, b = 418.4; // where lane 0 and lane 1 end
  for (const back of [6, 9, 12, 18, 25]) {
    for (const off of [-2, -0.5, 0, 0.5, 2]) {
      const sim = bare(t, { cap: 2, px: 315, pz: -4863 });
      const cars = [sim.traffic.place(974, 17250, a - back, 3, 0), sim.traffic.place(974, 17250, b - back - off, 3, 1)];
      assert.ok(cars.every(Boolean));
      if (overlapsNow(...cars)) continue;
      run(sim, 12, (at) => noOverlap(sim.traffic, at));
      for (const c of cars) assert.ok(c.rolled > back + 20, `${back} m back, ${off} m apart: went ${c.rolled.toFixed(1)} m and ${c.v.toFixed(1)} m/s, ${c.why}`);
    }
  }
});

test('a car eases for one that crosses into the next lane: it never stops dead', () => {
  // past (-163, -671) the way from lane 2 of edge 9728 to lane 0 goes over lane 1, where a van comes up a little ahead
  const sim = bare(loadedAt(-163, -671), { cap: 2, px: -163, pz: -640 });
  const car = sim.traffic.place(9718, 9724, 9.8, 9.1, 1), van = sim.traffic.place(9718, 9724, 15.45, 8.34, 0);
  assert.deepEqual([car.path.move, van.path.move], ['9728>8616:2>0', '9728>6816:1>1'], 'the two ways');
  Object.assign(car, { length: 5.3, width: 2, v0: 11.03 });
  Object.assign(van, { length: 4.9, width: 1.95, v0: 10.63 });
  let was = car.v, worst = 0;
  run(sim, 5, () => {
    noOverlap(sim.traffic, 0);
    worst = Math.min(worst, (car.v - was) / DT);
    was = car.v;
  });
  assert.ok(car.rolled > 24, `went on: ${car.rolled.toFixed(1)} m`);
  assert.ok(worst >= -4, `${worst.toFixed(0)} m/s2`);
});

test('a car does not go into a crossing with no room up to the give-way line beyond', () => {
  // crossings 30 m apart, every arm a give way
  const t = town({ n: 3, step: 30, control: () => 2 });
  const sim = bare(t, { cap: 3, px: 30, pz: 90 });
  const { traffic, world } = sim;
  const d = 2 * t.graph.e.length / 9;
  const along = (x0, x1) => { for (let k = 0; k < d; k++) { const a = 4 * t.graph.e[9 * (k >> 1) + (k & 1)], b = 4 * t.graph.e[9 * (k >> 1) + 1 - (k & 1)]; if (t.graph.n[a] === x0 * 10 && t.graph.n[b] === x1 * 10 && t.graph.n[a + 1] === 300 && t.graph.n[b + 1] === 300) return k; } };
  const first = along(0, 30), second = along(30, 60);
  // a car held short of the second crossing by somebody in front of it, and one coming behind
  const front = traffic.place(second, undefined, 12, 0);
  world.obstacles = [30 + 21, 0, front.z, 0.25, 0, 0];
  run(sim, 2);
  const car = traffic.place(first, second, 8, 4);
  run(sim, 25);
  assert.ok(front.v < 0.1 && car.v < 0.1, 'both stand');
  assert.ok(car.x + car.length / 2 < 30 - 3, `stands in the box, its front at x = ${(car.x + car.length / 2).toFixed(1)}`);
});

test('a person who is suddenly there is not run at', () => {
  const sim = bare(street(), { cap: 1 });
  const car = sim.traffic.place(east, undefined, 60, 10);
  run(sim, 0.5);
  const px = car.x + car.length / 2 + 3.5;
  sim.world.obstacles = [px, 0, car.z, 0.25, 0, 0];
  run(sim, 5);
  // half a metre short of where the person's circle counts, though the car could not brake so hard
  assert.ok(px - (car.x + car.length / 2) > 1.9, `front ${(px - car.x - car.length / 2).toFixed(2)} m from them`);
});

test('a car does not drive into what the crowd says is there', () => {
  const sim = bare(street(), { cap: 1 });
  const car = sim.traffic.place(east, undefined, 60, 8);
  sim.world.person = (pose) => pose.x + pose.length / 2 > 100;
  run(sim, 10);
  assert.ok(car.x + car.length / 2 <= 100 && car.x > 90, `front at ${car.x + car.length / 2}`);
});

test('people are given more room than things, and what moves is seen a second ahead', () => {
  const past = (thing) => {
    const sim = bare(street(), { cap: 1 });
    const car = sim.traffic.place(east, undefined, 40, 9);
    sim.world.obstacles = thing(car.z);
    run(sim, 15);
    return car.x > 150;
  };
  assert.equal(past((z) => [120, 0, z + 1.6, 0.6, 0, 0]), true, 'a thing 1.6 m beside is passed');
  assert.equal(past((z) => [120, 0, z + 1.6, 0.25, 0, 0]), false, 'a person there is not');
  assert.equal(past((z) => [120, 0, z + 4, 0.6, 0, -3]), false, 'a thing coming from 4 m');
});

test('a thing under a deck does not hold a car', () => {
  const sim = bare(street(), { cap: 1 });
  const car = sim.traffic.place(east, undefined, 40, 9);
  sim.world.obstacles = [120, -4, car.z, 0.6, 0, 0];
  run(sim, 15);
  assert.ok(car.x > 150, `went by: ${car.x}`);
});

test('a car halts a second at a stop arm', () => {
  const t = town({ n: 3, control: () => 1 });
  const sim = bare(t, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
  const car = sim.traffic.place(d, undefined, 80, 8);
  let stood = 0, near = 0;
  run(sim, 30, () => { if (car.v < 0.1 && car.x < 150) { stood += DT; near = car.x + car.length / 2; } });
  assert.ok(stood > 0.9 && near > 135, `stood ${stood.toFixed(2)} s at ${near.toFixed(1)}`);
  assert.ok(car.x > 160 || !car.on, `went on: ${car.x}`);
});

test('a car takes a bend slowly', () => {
  const t = town({ n: 3, control: () => 0 });
  const sim = bare(t, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
  const d2 = sim.roads.next(d).find((k) => sim.roads.turn(d, k) === 'right');
  const car = sim.traffic.place(d, d2, 80, 9);
  let turning = Infinity;
  run(sim, 20, () => { if (car.on && Math.abs(Math.cos(car.yaw)) > 0.5 && Math.abs(Math.sin(car.yaw)) > 0.5) turning = Math.min(turning, car.v); });
  assert.ok(turning < 7, `${turning.toFixed(1)} m/s halfway round`);
});

test('a car first at its line for 30 s picks another way', () => {
  const t = town({ n: 3, control: () => 3 });
  const sim = bare(t, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
  const d2 = sim.roads.next(d).find((k) => sim.roads.turn(d, k) === 'through');
  const car = sim.traffic.place(d, d2, 80, 8);
  sim.world.obstacles = [164, 0, car.z, 0.6, 0, 0];
  run(sim, 28);
  assert.ok(car.x < 145, `held: ${car.x}`);
  run(sim, 30);
  assert.ok(car.rolled > 100 && Math.abs(car.z - 150) > 20, `another way: ${car.x}, ${car.z}`);
});

test('a car stuck 30 s goes once nobody sees it, and one held by you stays', () => {
  const gone = (thing) => {
    const sim = bare(street(), { cap: 1, px: 100, pz: 40 });
    const car = sim.traffic.place(east, undefined, 100, 0);
    // behind the player
    Object.assign(sim.world, { halfFov: 0.6, viewYaw: Math.PI });
    if (thing) sim.world.obstacles = [car.x + 6, 0, car.z, 0.6, 0, 0];
    else sim.world.person = () => false;
    run(sim, 2);
    const id = car.id;
    car.jam = car.byYou ? 29 : 29.9;
    if (!thing) { car.v = 0; car.v0 = 0.01; }
    run(sim, 3);
    return !car.on || car.id !== id;
  };
  assert.equal(gone(false), true);
  assert.equal(gone(true), false);
});

test('new cars keep 30 m from your car, stand on nobody and have room round them', () => {
  const t = town({ n: 6, type: 'primary' });
  let later = 0;
  const people = [];
  for (let x = 200; x <= 550; x += 2.5) {
    for (const z of [300, 450]) people.push(x, 0, z + 1.8, 0.25, 0, 0, x, 0, z - 1.8, 0.25, 0, 0);
  }
  let filled = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const sim = make(t, { fill: false, seed });
    // your car, left on a street
    const own = [150, 0, 375, 1, 0, 0];
    sim.world.obstacles = [...own, ...people];
    sim.world.person = () => false;
    sim.traffic.step(DT, sim.world);
    sim.traffic.reset(375, 375);
    for (const c of on(sim.traffic)) {
      filled++;
      assert.ok(Math.hypot(c.x - 150, c.z - 375) >= 30, 'by your car');
      for (let k = 0; k < people.length; k += 6) assert.ok(toCar(c, people[k], people[k + 2]) > 0.25, `seed ${seed}: a car on somebody at ${people[k]}, ${people[k + 2]}`);
      // nor anybody close enough ahead to brake hard for
      const [fx, fz] = axes(c);
      for (let k = 0; k < people.length; k += 6) {
        const dx = people[k] - c.x, dz = people[k + 2] - c.z, along = dx * fx + dz * fz - c.length / 2;
        assert.ok(!(along > 0 && along < (c.v * c.v) / 3 && Math.abs(dz * fx - dx * fz) < 1.5), `seed ${seed}: ${c.v.toFixed(1)} m/s, somebody ${along.toFixed(1)} m ahead`);
      }
      for (const o of on(sim.traffic)) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) >= 12, 'two cars on top of each other');
    }
  }
  assert.ok(filled > 100, `cars: ${filled}`);
  // and those that come later, with the player walking about
  for (let seed = 1; seed <= 4; seed++) {
    const sim = make(t, { seed });
    sim.world.obstacles = [150, 0, 375, 1, 0, 0];
    const had = new Set(on(sim.traffic).map((c) => c.id));
    run(sim, 200, (now) => {
      sim.world.px = 375 + 200 * Math.sin(now / 15);
      for (const c of on(sim.traffic)) {
        if (had.has(c.id)) continue;
        had.add(c.id);
        later++;
        assert.ok(Math.hypot(c.x - 150, c.z - 375) >= 29, 'comes by your car');
      }
    });
  }
  assert.ok(later > 50, `came later: ${later}`);
});

test('a car is followed from the next lane though it stands: no hard stop beside it', () => {
  const sim = bare(loadedAt(-163, -671), { cap: 2, px: -163, pz: -640 });
  // a van standing in lane 1, where the way from lane 2 to lane 0 goes over it
  const van = sim.traffic.place(9718, 9724, 27, 0, 0), car = sim.traffic.place(9718, 9724, 6, 6, 1);
  van.v0 = 1e-9;
  let was = car.v, worst = 0;
  run(sim, 8, () => {
    noOverlap(sim.traffic, 0);
    worst = Math.min(worst, (car.v - was) / DT);
    was = car.v;
  });
  assert.ok(car.v < 0.1 && worst >= -4, `${car.v.toFixed(1)} m/s, ${worst.toFixed(0)} m/s2`);
});

test('cars on the way out count against the room, moving or not', () => {
  const t = town({ n: 3, step: 27, control: () => 2 });
  const sim = bare(t, { cap: 3, px: 27, pz: 80 });
  const { traffic, world } = sim;
  const at = (k) => t.graph.n.slice(4 * k, 4 * k + 2).map((v) => v / 10);
  const along = (x0, x1) => [...Array((2 * t.graph.e.length) / 9).keys()].find((k) => String(at(t.graph.e[9 * (k >> 1) + (k & 1)])) === `${x0},27` && String(at(t.graph.e[9 * (k >> 1) + 1 - (k & 1)])) === `${x1},27`);
  // somebody stands past the second crossing's line; one car is on its way there, and a second comes behind
  world.obstacles = [27 + 22, 0, 28.8, 0.25, 0, 0];
  const front = traffic.place(along(27, 54), undefined, 6, 6);
  const car = traffic.place(along(0, 27), along(27, 54), 5, 4);
  assert.ok(front && car && front.v > 2);
  // two of the longest do not fit up to that line
  front.length = car.length = 5.9;
  run(sim, 25);
  assert.ok(front.v < 0.1 && car.v < 0.1, 'both stand');
  assert.ok(car.x + car.length / 2 < 24, `stands in the box, its front at x = ${(car.x + car.length / 2).toFixed(1)}`);
});

test('a car a little longer than the way up to the next give-way line still gets there', () => {
  // the second line is 3.9 m past the first box
  const t = town({ n: 3, step: 18.6, control: () => 2 });
  const sim = bare(t, { cap: 1, px: 19, pz: 60 });
  const at = (k) => t.graph.n.slice(4 * k, 4 * k + 2).map((v) => v / 10);
  const along = (x0, x1) => [...Array((2 * t.graph.e.length) / 9).keys()].find((k) => String(at(t.graph.e[9 * (k >> 1) + (k & 1)])) === `${x0},18.6` && String(at(t.graph.e[9 * (k >> 1) + 1 - (k & 1)])) === `${x1},18.6`);
  const car = sim.traffic.place(along(0, 18.6), along(18.6, 37.2), 4.2, 2);
  // (put by hand: it may have been placed longer, and so further on)
  Object.assign(car, { length: 4.2, s: 4.2 });
  run(sim, 20);
  assert.ok(car.rolled > 20, `went ${car.rolled.toFixed(1)} m, ${car.why}`);
});

test('a car comes up slowly to a give-way arm', () => {
  const t = town({ n: 3, control: () => 2 });
  const sim = bare(t, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
  const d2 = sim.roads.next(d).find((k) => sim.roads.turn(d, k) === 'through');
  const car = sim.traffic.place(d, d2, 60, 10);
  let atLine = 0;
  run(sim, 20, () => { if (!atLine && car.x + car.length / 2 > 141) atLine = car.v; });
  assert.ok(atLine > 2 && atLine < 7, `${atLine.toFixed(1)} m/s by the line`);
});


test('no new car is put on a road that holds a standing one', () => {
  const sim = bare(street(), { cap: 5 });
  const car = sim.traffic.place(east, undefined, 300, 0);
  sim.world.obstacles = [car.x + 5, 0, car.z, 0.25, 0, 0];
  run(sim, 2);
  const had = new Set(on(sim.traffic).map((o) => o.id));
  let came = 0;
  run(sim, 60, () => { for (const o of on(sim.traffic)) if (!had.has(o.id)) { had.add(o.id); came++; } });
  // the street's other lane is the same road
  assert.ok(sim.traffic.target > 0 && came === 0, `target ${sim.traffic.target}, came ${came}`);
});

test('a walker just come to the kerb is not stopped for', () => {
  const sim = bare(street(), { cap: 1 });
  const { traffic, world } = sim;
  const car = traffic.place(east, undefined, 40, 9);
  world.waiting = [200, car.z + 4, 200, car.z - 6, 0, 3];
  run(sim, 30);
  assert.ok(car.x > 220, `did not wait for one just come: ${car.x}`);
});

test('a car holds for a walker who is on the crossing', () => {
  const sim = bare(street(), { cap: 1 });
  const { traffic, world } = sim;
  const car = traffic.place(east, undefined, 40, 9);
  world.waiting = [200, car.z + 4, 200, car.z - 6, 0, 8];
  run(sim, 24);
  // on the crossing, not yet in the car's way
  world.waiting = [];
  world.obstacles = [200, 0, car.z + 3.5, 0.25, 0, 0];
  run(sim, 10);
  assert.ok(car.v < 0.05 && car.x < 200, `held: ${car.x}`);
});

test('a way that does not fit is not taken while another does', () => {
  const t = town({ n: 3, control: () => 0 });
  const sim = bare(t, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(t, sim.roads, 150, 150)[0];
  const [first, ...rest] = sim.roads.next(d);
  const taken = (fits) => {
    sim.roads.fits = (a, b) => a !== d || fits(b);
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      sim.traffic.reset(5000, 5000);
      seen.add(sim.traffic.place(d, undefined, 80, 8).path.d2);
    }
    return [...seen].sort((a, b) => a - b);
  };
  assert.ok(rest.length >= 2);
  assert.deepEqual(taken((b) => b !== first), [...rest].sort((a, b) => a - b));
  // and where none does, any is better than a car that waits for ever
  assert.equal(taken(() => false).length, rest.length + 1);
});

// -- the rules that only now and then are the ones that hold ------------------------------------------

// the outline of a car, a place every few centimetres
function outline(c) {
  const [fx, fz] = axes(c), out = [];
  for (let a = -1; a <= 1; a += 0.05) for (const b of [-1, 1]) out.push([c.x + (a * fx * c.length - b * fz * c.width) / 2, c.z + (a * fz * c.length + b * fx * c.width) / 2]);
  return out;
}

test('a move that would lay a body over another is not made, where the way ahead shows nothing', () => {
  // a right turn swings the body further inside than the way's own line
  const t = town({ n: 3, control: () => 0 });
  const turning = () => {
    const sim = bare(t, { cap: 2, px: 150, pz: 180 });
    const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
    const car = sim.traffic.place(d, sim.roads.next(d).find((k) => sim.roads.turn(d, k) === 'right'), 90, 4);
    Object.assign(car, { length: 5.9, width: 2.05 });
    return { sim, car, d };
  };
  // the place any of its outline comes to that is furthest from the line it drives
  const first = turning(), p = first.car.path;
  const off = ([x, z]) => Math.min(...Array.from({ length: p.n }, (_, i) => Math.hypot(p.x[i] - x, p.z[i] - z)));
  let best = null, far = 0;
  run(first.sim, 12, () => {
    if (first.car.x < 135 || first.car.z > 165) return;
    for (const q of outline(first.car)) if (off(q) > far) { far = off(q); best = q; }
  });
  assert.ok(far > 1.25, `the body swings ${far.toFixed(2)} m from the line`);
  const { sim, car, d } = turning();
  const other = sim.traffic.place(d ^ 1, undefined, 30, 0);
  // a mark there, clear of the line by more than the look ahead takes for in the way (the clear 1.1 m)
  // (facing back, so that it is no car going the same way, which would be looked out for beside)
  const put = () => Object.assign(other, { x: best[0], z: best[1], y: car.y, fx: -1, fz: 0, yaw: -Math.PI / 2, length: 0.1, width: 0.1, v: 0, v0: 1e-9 });
  put();
  run(sim, 15, () => {
    put();
    assert.ok(!overlap(car, other), `over it at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}`);
  });
  assert.ok(car.v < 0.1 && car.why === 'car', `stands at it: ${car.v}, ${car.why}`);
});

test('a car does not move further into a thing that the way ahead shows clear', () => {
  // 1.65 m beside the middle of the lane: past the 1.6 that looking ahead takes, short of the side of the widest car
  const sim = bare(street(), { cap: 1 });
  const car = sim.traffic.place(east, undefined, 60, 8);
  Object.assign(car, { length: 5.9, width: 2.05 });
  sim.world.obstacles = [120, 0, car.z + 1.65, 0.65, 0, 0];
  run(sim, 15);
  assert.ok(toCar(car, 120, car.z + 1.65) >= 0.65, `reaches ${(0.65 - toCar(car, 120, car.z + 1.65)).toFixed(2)} m into it`);
  assert.ok(car.x < 120 && car.v < 0.1, `stands short of it: ${car.x}, ${car.v}`);
});

test('a road back into the same crossing is taken only when there is no other', () => {
  const t = town({ n: 3, control: () => 3 });
  const places = [...t.graph.e.keys()].filter((i) => i % 9 === 0).map((i) => i / 9);
  const at = (node) => t.graph.n[4 * node] / 10 + ',' + t.graph.n[4 * node + 1] / 10;
  const e = places.find((i) => [at(t.graph.e[9 * i]), at(t.graph.e[9 * i + 1])].join(' ') === '150,150 300,150');
  // one crossing over both ends of edge e
  const [p, q] = t.traffic.j.filter((j) => j.a.some(([edge]) => edge === e));
  const one = { n: [...p.n, ...q.n], i: [], a: [...p.a, ...q.a] };
  const joined = { ...t, traffic: { ...t.traffic, j: [...t.traffic.j.filter((j) => j !== p && j !== q), one] } };
  const sim = bare(joined, { cap: 1, px: 150, pz: 180 });
  const d = armsInto(joined, sim.roads, 150, 150).find((k) => k >> 1 !== e);
  const took = () => {
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      sim.traffic.reset(5000, 5000);
      seen.add(sim.traffic.place(d, undefined, 80, 8).path.d2 >> 1);
    }
    return seen;
  };
  assert.ok(sim.roads.next(d).some((k) => k >> 1 === e) && !took().has(e), 'not while there are others');
  const next = sim.roads.next;
  sim.roads.next = (k) => (k === d ? next(k).filter((k2) => k2 >> 1 === e) : next(k));
  assert.deepEqual([...took()], [e]);
});

test('one that stands behind a car not let through gives its leave back', () => {
  const t = town({ n: 3, control: () => 2 });
  // in the middle of the town, so that no new car comes
  const sim = bare(t, { cap: 2, px: 150, pz: 150 });
  const { traffic, world, junctions } = sim;
  const d = armsInto(t, sim.roads, 150, 150).find((k) => k % 2 === 0 && t.graph.n[4 * t.graph.e[9 * (k >> 1)] + 1] === 1500);
  const way = (turn) => sim.roads.next(d).find((k) => sim.roads.turn(d, k) === turn);
  const car = traffic.place(d, way('right'), 60, 8);
  run(sim, 5);
  assert.ok(junctions.granted(car) && car.x < 130, 'let through, on its way there');
  // another comes to stand ahead of it on the same arm, and its way out is full
  const front = traffic.place(d, way('through'), 135, 0);
  world.obstacles = [160, 0, front.z, 0.6, 0, 0];
  // at once: junction.js on its own takes a leave back only from one that has stood 3 s
  let stood = 0;
  run(sim, 20, () => {
    stood = car.v < 0.1 ? stood + DT : 0;
    if (stood > 0.5 && stood < 2.5) assert.ok(!junctions.granted(car), `still let through after ${stood.toFixed(1)} s`);
  });
  assert.ok(stood > 3 && front.v < 0.1 && !junctions.granted(front), 'both stand');
});

test('of two turns that would touch side by side, one is let in at a time', () => {
  // the two lanes through (284, -1450) turn close enough for the bodies to meet, though their middles keep apart
  const t = loadedAt(200, -1350);
  const sim = bare(t, { cap: 2, px: 200, pz: -1350 });
  const next = sim.roads.next;
  sim.roads.next = (d) => (d === 15374 ? [15376] : d === 15372 ? [15374] : next(d));
  const cars = [sim.traffic.place(15372, 15374, 1, 2, 0), sim.traffic.place(15372, 15374, 5, 2, 1)];
  const inIt = (c) => (c.path.move.startsWith('15374>15376') ? c.s > c.path.hold + 0.05 && c.s - c.length < c.path.boxTo
    : !!c.next?.move.startsWith('15374>15376') && c.s - c.path.boxTo > c.next.hold + 0.05);
  const been = new Set();
  run(sim, 30, (at) => {
    noOverlap(sim.traffic, at);
    assert.ok(!cars.every(inIt), `both in at ${at.toFixed(1)} s`);
    for (const c of cars) if (inIt(c)) been.add(c);
  });
  assert.equal(been.size, 2, 'and the other after it');
});

test('a car on its way out that you turn to before it has faded stays', () => {
  const sim = bare(street(), { cap: 1, px: 100, pz: 40 });
  const { traffic, world } = sim;
  const car = traffic.place(east, undefined, 100, 0);
  Object.assign(world, { halfFov: 0.6, viewYaw: Math.PI });
  run(sim, 2);
  const id = car.id;
  Object.assign(car, { jam: 29.9, v: 0, v0: 0.01 });
  run(sim, 0.5);
  assert.ok(car.on && car.fade > 0 && car.fade < 0.9, `fading: ${car.fade}`);
  world.viewYaw = 0;
  run(sim, 3);
  assert.ok(car.on && car.id === id && car.fade === 1, `${car.on} ${car.fade}`);
});

test('and a second at the stop arm close after it', () => {
  // crossings 30 m apart: the second line is near enough to have been asked for from the road before
  const t = town({ n: 3, step: 30, control: () => 1 });
  const sim = bare(t, { cap: 1, px: 30, pz: 90 });
  const at = (k) => t.graph.n.slice(4 * k, 4 * k + 2).map((v) => v / 10);
  const along = (x0, x1) => [...Array((2 * t.graph.e.length) / 9).keys()].find((k) => String(at(t.graph.e[9 * (k >> 1) + (k & 1)])) === `${x0},30` && String(at(t.graph.e[9 * (k >> 1) + 1 - (k & 1)])) === `${x1},30`);
  const car = sim.traffic.place(along(0, 30), along(30, 60), 6, 4);
  const halts = [];
  let still = 0;
  run(sim, 30, () => {
    if (!car.on) return;
    if (car.v < 0.1) still += DT;
    else { if (still > 0.9) halts.push(car.x + car.length / 2); still = 0; }
  });
  assert.ok(halts.length >= 2 && halts[0] < 30 && halts[1] > 40 && halts[1] < 60, `halted at ${halts.map((v) => v.toFixed(1))}`);
});
