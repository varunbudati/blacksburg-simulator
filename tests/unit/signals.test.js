import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CROSSWALK, signalPlan, lightAt, walkAt, walkGroup } from '../../src/shared/signals.js';
import { WALK_FLAG_BITS, crosswalkOf, decodeWalk } from '../../src/shared/walk-graph.js';
import { crossedBy, crosswalks, lanesOf, signalWalks } from '../../tools/lib/roads/traffic.mjs';

const MOVES = ['left', 'through', 'right'];
const STEP = 0.1;
const near = (a, b) => assert.ok(Math.abs(a - b) <= STEP + 1e-6, `${a} is not ${b}`);
const arm = (rank = 3, width = 7, speed = 11, left = false) => ({ axis: 0, rank, left, width, speed });
// two arms a group, group 0 first
const cross = (l = [0, 0]) => ({ a: [[], [], [], []], g: [0, 0, 1, 1], l });
const plain = () => [arm(), arm(), arm(), arm()];
const red = (plan, t, g) => MOVES.every((m) => lightAt(plan, t, g, m) === 'red');

// The states of one group over a cycle as runs, [state, seconds], started where the other group has just ended.
function runs(plan, g, move) {
  const out = [];
  for (let i = 0; i < Math.round(plan.cycle / STEP); i++) {
    const t = (i + 0.5) * STEP + (g ? plan.from : 0), s = lightAt(plan, t, g, move);
    if (out.at(-1)?.[0] === s) out.at(-1)[1] += STEP; else out.push([s, STEP]);
  }
  return out;
}
const lasts = (plan, g, move, state) => runs(plan, g, move).filter(([s]) => s === state).reduce((sum, [, d]) => sum + d, 0);
const walks = (plan, g, state) => {
  let n = 0;
  for (let i = 0; i < Math.round(plan.cycle / STEP); i++) if (walkAt(plan, (i + 0.5) * STEP, g) === state) n++;
  return n * STEP;
};

// What holds at every crossing, over three whole cycles.
function sound(plan, crossing, approaches, name) {
  let dark = 0, last = -1;
  for (let i = 0; i < Math.round((3 * plan.cycle) / STEP); i++) {
    const t = (i + 0.5) * STEP, on = [0, 1].filter((g) => !red(plan, t, g));
    assert.ok(on.length < 2, `${name}: both groups go at ${t}`);
    for (const g of [0, 1]) {
      const through = lightAt(plan, t, g, 'through'), left = lightAt(plan, t, g, 'left');
      if (left === 'arrow') assert.ok(crossing.l[g], `${name}: an arrow with no left lane at ${t}`);
      assert.notEqual(through, 'arrow');
      if (walkAt(plan, t, g) !== 'wait') assert.equal(through, 'green', `${name}: walkers go with no green at ${t}`);
      for (const move of MOVES) assert.equal(lightAt(plan, t + plan.cycle, g, move), lightAt(plan, t, g, move));
    }
    if (!on.length) { dark++; continue; }
    // the other group goes on only after 2 s of all red
    if (last >= 0 && dark) near(dark * STEP, 2);
    else if (last >= 0) assert.equal(on[0], last, `${name}: no all red at ${t}`);
    last = on[0];
    dark = 0;
  }
  for (const g of [0, 1]) {
    const width = Math.max(7, (crossing.w?.[g] ?? 0) / 10, ...approaches.filter((_, i) => crossing.g[i] !== g).map((a) => a.width));
    assert.ok(lasts(plan, g, 'through', 'green') >= 7 + width / 1.07 - STEP, `${name}: a short green`);
    near(walks(plan, g, 'flash'), width / 1.07);
    assert.ok(walks(plan, g, 'walk') >= 7 - STEP, `${name}: a short walk`);
    const yellow = runs(plan, g, 'through').filter(([s]) => s === 'yellow');
    assert.equal(yellow.length, 1);
    assert.ok(yellow[0][1] >= 3 - STEP && yellow[0][1] <= 5 + STEP);
  }
}

test('equal roads get 22 s each, one group after the other with 2 s of all red', () => {
  const plan = signalPlan(cross(), plain());
  const yellow = 1 + 11 / 6.1;
  near(plan.cycle, 2 * (22 + Math.max(yellow, 3) + 2));
  near(lasts(plan, 0, 'through', 'green'), 22);
  near(lasts(plan, 1, 'through', 'green'), 22);
  assert.equal(lightAt(plan, 0, 0, 'through'), 'green');
  assert.equal(lightAt(plan, 0, 1, 'through'), 'red');
  sound(plan, cross(), plain(), 'equal');
});

test('the group with the bigger road gets 25 s and the other 18', () => {
  const approaches = [arm(3), arm(2), arm(5), arm(3)];
  const plan = signalPlan(cross(), approaches);
  near(lasts(plan, 0, 'through', 'green'), 18);
  near(lasts(plan, 1, 'through', 'green'), 25);
  sound(plan, cross(), approaches, 'ranked');
});

test('a green is long enough to walk over the other road', () => {
  const approaches = [arm(5, 7), arm(5, 7), arm(2, 24), arm(2, 24)];
  const plan = signalPlan(cross(), approaches);
  near(lasts(plan, 0, 'through', 'green'), 7 + 24 / 1.07);
  near(lasts(plan, 1, 'through', 'green'), 18);
  sound(plan, cross(), approaches, 'wide');
});

test('yellow is 1 + v / 6.1 s, held to 3 to 5', () => {
  for (const [speed, want] of [[5, 3], [18, 1 + 18 / 6.1], [31, 5]]) {
    near(lasts(signalPlan(cross(), [arm(3, 7, speed), arm(3, 7, 2), arm(), arm()]), 0, 'through', 'yellow'), want);
  }
});

test('a group with a left lane first gets 10 s of arrow for its lefts', () => {
  const crossing = cross([0, 1]), plan = signalPlan(crossing, plain());
  const seen = runs(plan, 1, 'left').filter(([s]) => s !== 'red');
  assert.deepEqual(seen.map(([s]) => s), ['arrow', 'yellow', 'green', 'yellow']);
  near(seen[0][1], 10);
  near(lasts(plan, 1, 'right', 'green'), 22);
  assert.ok(!runs(plan, 0, 'left').some(([s]) => s === 'arrow'));
  // during the arrow the others of the group stand, and nobody walks
  const t = plan.from + 5;
  assert.equal(lightAt(plan, t, 1, 'left'), 'arrow');
  assert.equal(lightAt(plan, t, 1, 'through'), 'red');
  assert.equal(walkAt(plan, t, 1), 'wait');
  sound(plan, crossing, plain(), 'arrow');
  sound(signalPlan(cross([1, 1]), plain()), cross([1, 1]), plain(), 'two arrows');
});

test('a group with no arm is the walkers’ time over the other road', () => {
  const crossing = { a: [[], []], g: [0, 0], l: [0, 0] }, approaches = [arm(5, 12), arm(5, 12)];
  const plan = signalPlan(crossing, approaches);
  near(walks(plan, 1, 'walk') + walks(plan, 1, 'flash'), lasts(plan, 1, 'through', 'green'));
  near(walks(plan, 1, 'flash'), 12 / 1.07);
  // the group with no arm is crossed by no road it knows: still a two-lane road's time
  near(walks(plan, 0, 'flash'), 7 / 1.07);
  sound(plan, crossing, approaches, 'one group');
});

test('a crosswalk longer than one carriageway sets the time to get over', () => {
  const crossing = { ...cross(), w: [0, 225] }, plan = signalPlan(crossing, plain());
  near(walks(plan, 0, 'flash'), 7 / 1.07);
  near(walks(plan, 1, 'flash'), 22.5 / 1.07);
  near(lasts(plan, 1, 'through', 'green'), 7 + 22.5 / 1.07);
  sound(plan, crossing, plain(), 'long walk');
});

test('a crosswalk is one straight run of the walk graph, and is walked with the group that runs its way', () => {
  // two halves of a crosswalk over a median, and one round the corner from its end
  const walk = decodeWalk({ v: 1, n: [0, 0, 0, 100, 0, 0, 200, 0, 0, 200, 80, 0], e: [0, 1, 20, 2, 100, 0, 0, 1, 2, 20, 2, 100, 0, 0, 2, 3, 20, 2, 100, 0, 0], p: [] });
  const found = crosswalks(walk).map((c) => [c.len, Math.abs(c.dx) > Math.abs(c.dz)]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(found, [[8, false], [20, true]]);
  const crossing = { n: [0], g: [0, 1], x: 90 }; // group 0 runs north and south
  assert.equal(walkGroup(crossing, 0, -1), 0);
  assert.equal(walkGroup(crossing, 1, 0.2), 1);
  const traffic = { j: [{ ...crossing }] };
  signalWalks(traffic, { n: [100, 40, 0, 0] }, walk);
  assert.deepEqual(traffic.j[0].w, [80, 200]);
});

test('the town: no crosswalk is walked across a road that has its green', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
  const graph = read('roads.graph.json'), town = read('traffic.json'), walk = decodeWalk(read('walk.graph.json'));
  const roads = lanesOf(graph, town, new URL('../../public/data/', import.meta.url));
  const set = [];
  let n = 0;
  for (let id = 0; id < walk.edges.length; id++) {
    if (!(walk.edges[id].flags & WALK_FLAG_BITS.CROSSING)) continue;
    const c = crosswalkOf(walk, id);
    let best = CROSSWALK, j = null;
    for (const at of town.j) {
      if (!at.g) continue;
      for (const k of at.n) {
        const d = Math.hypot(graph.n[4 * k] / 10 - c.x, graph.n[4 * k + 1] / 10 - c.z);
        if (d <= best) [best, j] = [d, at];
      }
    }
    if (!j) continue;
    n++;
    const own = j.c?.find(([x, z]) => Math.abs(x / 10 - c.x) < 0.2 && Math.abs(z / 10 - c.z) < 0.2);
    const g = own ? own[2] : walkGroup(j, c.dx, c.dz), cut = crossedBy(roads, j, walk, c.ids);
    if (own) set.push(`${town.j.indexOf(j)} ${id} ${g}`);
    if (g < 0) assert.ok(cut.has(0) && cut.has(1), `walk edge ${id} is shut for nothing`);
    else assert.ok(!cut.has(g), `walk edge ${id} is walked across a road on green`);
  }
  assert.ok(n > 100, `${n} signalled crosswalks`);
  // the diagonal ones of the crossing where three roads meet at a slant
  for (const want of ['441 4976 1', '441 4871 -1', '441 6755 -1']) assert.ok(set.includes(want), `${want} in ${set}`);
});

test('the same time gives the same state, before zero too', () => {
  const a = signalPlan(cross([1, 0]), plain()), b = signalPlan(cross([1, 0]), plain());
  for (let t = -200.05; t < 200; t += 0.7) {
    for (const g of [0, 1]) {
      assert.equal(lightAt(a, t, g, 'left'), lightAt(b, t, g, 'left'));
      assert.equal(walkAt(a, t, g), walkAt(b, t, g));
      assert.equal(lightAt(a, t, g, 'left'), lightAt(a, t + 3 * a.cycle, g, 'left'));
    }
  }
});

test('every signal crossing of the town is sound', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
  const E = read('roads.graph.json').e;
  let n = 0;
  read('traffic.json').j.forEach((j, at) => {
    if (!j.g) return;
    n++;
    // of the graph's edge: the class (0 is the biggest), the speed in mph, half the width in decimetres
    const approaches = j.a.map(([e]) => ({ axis: 0, rank: -E[9 * e + 3], left: false, width: E[9 * e + 8] / 5, speed: E[9 * e + 7] * 0.44704 }));
    sound(signalPlan(j, approaches), j, approaches, `crossing ${at}`);
  });
  assert.ok(n > 30, `${n} signal crossings`);
});

test('nobody who starts at walk is still on a signalled crosswalk when it is over', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
  const graph = read('roads.graph.json'), E = graph.e, lit = read('traffic.json').j.filter((j) => j.g);
  const plans = lit.map((j) => signalPlan(j, j.a.map(([e]) => ({ rank: -E[9 * e + 3], width: E[9 * e + 8] / 5, speed: E[9 * e + 7] * 0.44704 }))));
  const walk = decodeWalk(read('walk.graph.json'));
  let n = 0;
  // every crosswalk as walkers ask about it, and as it is walked
  for (let id = 0; id < walk.edges.length; id++) {
    if (!(walk.edges[id].flags & WALK_FLAG_BITS.CROSSING)) continue;
    const c = crosswalkOf(walk, id);
    let best = CROSSWALK, at = -1;
    lit.forEach((j, i) => {
      for (const k of j.n) {
        const d = Math.hypot(graph.n[4 * k] / 10 - c.x, graph.n[4 * k + 1] / 10 - c.z);
        if (d <= best) [best, at] = [d, i];
      }
    });
    if (at < 0) continue;
    const own = lit[at].c?.find(([x, z]) => Math.abs(x / 10 - c.x) < 0.2 && Math.abs(z / 10 - c.z) < 0.2);
    if (own?.[2] === -1) continue;
    n++;
    const turn = plans[at].turns[own ? own[2] : walkGroup(lit[at], c.dx, c.dz)];
    assert.ok(turn.amber - turn.flash >= c.len / 1.07 - 0.1, `${c.len.toFixed(1)} m at ${c.x.toFixed(0)}, ${c.z.toFixed(0)}: ${(turn.amber - turn.flash).toFixed(1)} s`);
  }
  assert.ok(n > 60, `${n} signalled crosswalks`);
});
