// The cars at the lights: on a made-up grid, and at the busiest signal crossings of the town with walkers about.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoads } from '../../src/shared/lanes.js';
import { createJunctions } from '../../src/shared/junction.js';
import { createTraffic, TRAFFIC } from '../../src/shared/traffic.js';
import { arrowFor, lightAt } from '../../src/shared/signals.js';
import { STAGGER } from '../../src/shared/crossings.js';
import { plansOf } from '../../src/traffic.js';
import { SIGNS } from '../../src/world/street-signs.js';
import { town } from './hand-town.js';

const DT = 1 / 30, MPH = 0.44704;
const on = (traffic) => traffic.cars.filter((c) => c.on);

// a 3 x 3 grid, 150 m apart, with lights at the middle crossing
function lit({ cap = 1, seed = 1, left = false } = {}) {
  const t = town({ n: 3, control: (east, node) => (node.id === 5 ? 4 : east ? 0 : 1) });
  const j = t.traffic.j.find((c) => c.a[0][2] === 4);
  j.g = j.a.map(([edge]) => (t.graph.n[4 * t.graph.e[9 * edge] + 1] === t.graph.n[4 * t.graph.e[9 * edge + 1] + 1] ? 0 : 1));
  j.l = left ? [1, 1] : [0, 0];
  const plans = plansOf(t.graph, t.traffic), index = t.traffic.j.indexOf(j);
  const roads = createRoads(t.graph, t.traffic);
  for (const [key, edges] of t.pieces) roads.addPieces(key, edges);
  const traffic = createTraffic({ roads, junctions: createJunctions(t.traffic), graph: t.graph, traffic: t.traffic, seed, cap, radius: 250, plans });
  const world = { px: 150, pz: 180, viewYaw: 0, halfFov: 3.2, obstacles: [] };
  traffic.reset(5000, 5000);
  // the directed edges into the middle, and what group each is in
  const into = j.a.map(([edge, end], k) => ({ d: edge * 2 + (end ? 0 : 1), group: j.g[k] }));
  const light = (group, move) => lightAt(plans[index], traffic.time + STAGGER * index, group, move);
  const step = (seconds) => { for (let i = 0; i < Math.round(seconds / DT); i++) traffic.step(DT, world); };
  return { t, traffic, world, roads, plan: plans[index], into, light, step, index };
}
// runs on until the group's through light shows `is`, with the player away, so that no car has appeared meanwhile
function until(s, group, is, move = 'through') {
  let n = 0;
  s.world.px = s.world.pz = 5000;
  while (s.light(group, move) !== is && n++ < 3000) s.step(DT);
  s.world.px = 150; s.world.pz = 180;
  assert.ok(n < 3000, `no ${is}`);
}
const way = (s, group, turn) => {
  const a = s.into.find((v) => v.group === group && s.roads.next(v.d).some((d2) => s.roads.turn(v.d, d2) === turn));
  return { d: a.d, d2: s.roads.next(a.d).find((d2) => s.roads.turn(a.d, d2) === turn) };
};
const nearMiddle = (car) => Math.hypot(car.x - 150, car.z - 150);

test('the lamps and the cars go by the same offset', () => {
  assert.equal(SIGNS.stagger, STAGGER);
});

test('a car stops short of a red and goes at the green', () => {
  for (const turn of ['through', 'right', 'left']) {
    const s = lit();
    until(s, 0, 'red');
    until(s, 0, 'yellow'); // its turn to come
    until(s, 0, 'red');
    const { d, d2 } = way(s, 0, turn);
    const car = s.traffic.place(d, d2, 60, 8);
    let stood = 0, seen = false;
    while (s.light(0, turn) !== 'green') {
      if (car.v < 0.1) { stood += DT; seen ||= car.atLight; }
      s.step(DT);
      assert.ok(nearMiddle(car) > 7, `${turn}: in on red, ${nearMiddle(car)}`);
    }
    assert.ok(stood > 3 && seen, `${turn}: stood ${stood.toFixed(1)} s for the light`);
    s.step(12);
    assert.ok(nearMiddle(car) > 12 && car.v > 2, `${turn}: gone on`);
  }
});

test('a car that meets a green rolls through at over 80% of its speed', () => {
  const s = lit();
  until(s, 0, 'red');
  until(s, 0, 'green');
  const { d, d2 } = way(s, 0, 'through');
  const car = s.traffic.place(d, d2, 60, 10);
  let slowest = Infinity;
  for (let i = 0; i < 20 / DT; i++) {
    s.step(DT);
    if (nearMiddle(car) < 50) slowest = Math.min(slowest, car.v / (25 * MPH * 0.9));
  }
  assert.ok(slowest > 0.8, `slowest ${slowest}`);
});

test('at yellow a car that can stop gently stops, and one that cannot goes on', () => {
  for (const [short, goes] of [[40, false], [6, true]]) {
    const s = lit();
    until(s, 0, 'red');
    until(s, 0, 'green');
    until(s, 0, 'yellow');
    const { d, d2 } = way(s, 0, 'through');
    const car = s.traffic.place(d, d2, 0, 10);
    const line = car.path.stopAt >= 0 ? car.path.stopAt : car.path.hold;
    car.s = line - short;
    let hardest = 0, v = car.v;
    for (let i = 0; i < 6 / DT; i++) {
      s.step(DT);
      hardest = Math.max(hardest, (v - car.v) / DT);
      v = car.v;
    }
    assert.equal(car.path.d === d && car.s <= line + 0.1, !goes, `${short} m short: at ${car.s} of ${line}`);
    if (!goes) assert.ok(hardest < 4, `braked at ${hardest}`);
  }
});

test('a left on green yields to the car coming the other way', () => {
  const s = lit({ cap: 2 });
  until(s, 0, 'red');
  until(s, 0, 'green');
  const [a, b] = s.into.filter((v) => v.group === 0);
  const turn = (v, is) => s.roads.next(v.d).find((d2) => s.roads.turn(v.d, d2) === is);
  // the left turner is the first at its line, and asks first
  const left = s.traffic.place(a.d, turn(a, 'left'), 100, 8), through = s.traffic.place(b.d, turn(b, 'through'), 95, 10);
  let first = null;
  for (let i = 0; i < 20 / DT && !first; i++) {
    s.step(DT);
    first = [left, through].find((c) => nearMiddle(c) < 4) ?? null;
    assert.ok(!(nearMiddle(left) < 6 && nearMiddle(through) < 6), 'both in the middle');
  }
  assert.ok(first, 'one got through');
});

test('an arrow is shown only where the leftmost lane may turn left', () => {
  assert.ok(arrowFor(undefined) && arrowFor('') && arrowFor('left|through') && arrowFor('left;through|right') && arrowFor('none|right'));
  assert.ok(!arrowFor('through|right') && !arrowFor('through;right'));
  const json = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
  const graph = json('roads.graph.json'), traffic = json('traffic.json'), without = [];
  traffic.j.forEach((c, j) => c.a.forEach(([edge, end], arm) => {
    if (c.g && c.l[c.g[arm]] && !arrowFor(graph.u[`${edge}${end ? '' : 'r'}`])) without.push([j, edge]);
  }));
  assert.deepEqual(without, [[64, 4898], [187, 4910], [375, 4311]]);
});

test('ten minutes at the grid crossing: nobody enters on a red, so nobody on a conflicting green', () => {
  for (const left of [false, true]) {
    const s = lit({ cap: 16, left, seed: 3 });
    s.world.px = s.world.pz = 150;
    s.traffic.reset(150, 150);
    const before = new Map(), stood = new Map();
    let entries = 0, worst = 0;
    for (let i = 0; i < 600 / DT; i++) {
      s.step(DT);
      for (const c of on(s.traffic)) {
        const a = s.into.find((v) => v.d === c.path.d), line = c.path.stopAt >= 0 ? c.path.stopAt : c.path.hold;
        const was = before.get(c.id);
        if (a && was && was.d === c.path.d && was.s <= line + 0.1 && c.s > line + 0.1) {
          entries++;
          const is = s.light(a.group, s.roads.turn(c.path.d, c.path.d2) === 'left' ? 'left' : 'through');
          assert.notEqual(is, 'red', `car ${c.id} over the line on red at ${(i * DT).toFixed(1)} s`);
        }
        before.set(c.id, { d: c.path.d, s: c.s });
        stood.set(c.id, c.v < 0.1 ? (stood.get(c.id) ?? 0) + DT : 0);
        worst = Math.max(worst, stood.get(c.id));
      }
    }
    assert.ok(entries > 40, `${entries} through the lights`);
    assert.ok(worst < s.plan.cycle + 60, `stood ${worst}`);
  }
});

test('a car waiting at a red is not counted as jammed', () => {
  const s = lit();
  until(s, 0, 'yellow');
  until(s, 0, 'red');
  const { d, d2 } = way(s, 0, 'through');
  const car = s.traffic.place(d, d2, 100, 6);
  s.step(25);
  assert.ok(car.v < 0.1 && car.atLight);
  assert.ok(car.still > 5 && car.jam < 3 && car.atLine < 3, `jam ${car.jam}, at the line ${car.atLine}`);
});

test('without plans a signal is an all-way stop, as before', () => {
  assert.ok(TRAFFIC);
  const t = town({ n: 3, control: () => 4 });
  const roads = createRoads(t.graph, t.traffic);
  for (const [key, edges] of t.pieces) roads.addPieces(key, edges);
  const traffic = createTraffic({ roads, junctions: createJunctions(t.traffic), graph: t.graph, traffic: t.traffic, seed: 1, cap: 8 });
  const world = { px: 150, pz: 150, viewYaw: 0, halfFov: 3.2, obstacles: [] };
  traffic.reset(150, 150);
  let moved = 0;
  for (let i = 0; i < 60 / DT; i++) { traffic.step(DT, world); moved += on(traffic).filter((c) => c.v > 1).length; }
  assert.ok(moved > 500);
});
