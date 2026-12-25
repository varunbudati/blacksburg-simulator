import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { STAGGER, createCrossings } from '../../src/shared/crossings.js';
import { PEOPLE, createCrowd } from '../../src/shared/crowd.js';
import { CROSSWALK, signalPlan, walkAt, walkGroup } from '../../src/shared/signals.js';
import { WALK_FLAG_BITS } from '../../src/shared/walk-graph.js';
import { SIGNS } from '../../src/world/street-signs.js';
import { handEnv, handWorld, walkGraphOf } from './hand-walk.js';

const arm = () => ({ axis: 0, rank: 1, left: false, width: 8, speed: 10 });
// two signal crossings 100 m apart, group 0 running north and south, and one with a stop sign between them
const traffic = {
  j: [
    { n: [0], g: [0, 1], l: [0, 0], x: 90 },
    { n: [1], a: [] },
    { n: [2, 3], g: [0, 1], l: [0, 0], x: 90 },
  ],
};
const nodes = [[0, 0], [50, 0], [100, 0], [110, 0]];
const plans = traffic.j.map((j) => (j.g ? signalPlan(j, [arm(), arm()]) : null));

// First in the file: V8 compiles a crowd's step best while it has seen only one.
test('a step of 60 in a change, with lights, takes under 0.3 ms and allocates nothing', async () => {
  // denseWalk's grid with six hall doors on short spurs
  const lines = [];
  for (let a = -80; a <= 80; a += 20) for (let c = -80; c < 80; c += 20) lines.push({ pts: [[c, a], [c + 20, a]] }, { pts: [[a, c], [a, c + 20]] });
  for (const [x, z] of [[-70, -70], [10, -70], [70, -30], [-70, 30], [-10, 70], [70, 70]]) lines.push({ pts: [[x + 10, z + 10], [x + 4, z + 4]], flags: WALK_FLAG_BITS.DOOR_B | WALK_FLAG_BITS.HALL });
  const graph = walkGraphOf(lines), env = handEnv();
  const lit = { j: [{ n: [0], g: [0, 1], l: [0, 0], x: 90 }] };
  const crossings = createCrossings(lit, [signalPlan(lit.j[0], [arm(), arm()])], () => [0, 0]);
  const world = handWorld(env, { player: { x: 0, y: 0, z: 0, vx: 0, vz: 0, onFoot: true } });
  const crowd = createCrowd(graph, { cap: 60, seed: 5, classes: true });
  let t = 0;
  world.signal = (x, z, dx, dz) => crossings.signal(x, z, dx, dz, t);
  const step = (n) => { for (let j = 0; j < n; j++) { t += PEOPLE.step; crowd.step(PEOPLE.step, world); } };
  crowd.reset(world);
  step(6000); // warm
  crowd.classChange();
  step(600);
  let best = Infinity;
  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    step(200);
    best = Math.min(best, (performance.now() - t0) / 200);
  }
  assert.ok(crowd.changing);
  assert.ok(best < 0.3, `${best} ms a step`);
  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.enable');
  await session.post('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  step(1500);
  const { profile } = await session.post('HeapProfiler.stopSampling');
  session.disconnect();
  let bytes = 0;
  const add = (node) => {
    if (/(crowd|crossings|signals|walk-graph|collide)\.js$/.test(node.callFrame.url)) bytes += node.selfSize;
    node.children.forEach(add);
  };
  add(profile.head);
  assert.ok(bytes / 1500 < 1200, `${(bytes / 1500).toFixed(0)} bytes a step`);
});

test('a crosswalk is lit by the signal crossing whose node is nearest, within CROSSWALK of it', () => {
  const crossings = createCrossings(traffic, plans, (n) => nodes[n]);
  assert.ok(crossings.signal(0, 8, 1, 0, 0));
  assert.ok(crossings.signal(110 + CROSSWALK - 0.1, 0, 1, 0, 0), 'by its second node');
  assert.equal(crossings.signal(50, 0, 1, 0, 0), null);
  assert.equal(crossings.signal(0, CROSSWALK + 0.1, 1, 0, 0), null);
});

test('a crosswalk the bake has set apart is walked with the group it names, or never', () => {
  // its middle in dm and the group, -1 for none, as traffic.json has them
  const lit = { j: [{ n: [0], g: [0, 1], l: [0, 0], x: 90, c: [[10, 80, 1], [-55, 0, -1]] }] };
  const crossings = createCrossings(lit, [plans[0]], (n) => nodes[n]);
  for (let t = 0; t < 2 * plans[0].cycle; t += 0.5) {
    // runs north and south, as group 0's road does, but is walked with group 1
    assert.equal(crossings.signal(1.04, 8, 0, 1, t), walkAt(plans[0], t, 1) === 'walk' ? 'walk' : 'wait', `t ${t}`);
    assert.equal(crossings.signal(1.04, 6, 0, 1, t), walkAt(plans[0], t, 0) === 'walk' ? 'walk' : 'wait', 'another one there');
    assert.equal(crossings.signal(-5.46, 0.03, 1, 0, t), 'shut', `t ${t}`);
  }
});

test('walk with the green of the road that runs its way, 7 s later in the cycle a crossing', () => {
  const crossings = createCrossings(traffic, plans, (n) => nodes[n]);
  assert.equal(STAGGER, SIGNS.stagger, 'the lamps show the same');
  for (const [j, x] of [[0, 0], [2, 100]]) {
    for (const [dx, dz] of [[0, 1], [1, 0.1]]) {
      const g = walkGroup(traffic.j[j], dx, dz);
      let walks = 0;
      for (let t = 0; t < 2 * plans[j].cycle; t += 0.5) {
        const want = walkAt(plans[j], t + STAGGER * j, g) === 'walk' ? 'walk' : 'wait';
        assert.equal(crossings.signal(x, 5, dx, dz, t), want, `crossing ${j}, group ${g}, t ${t}`);
        if (want === 'walk') walks++;
      }
      assert.ok(walks > 0);
    }
  }
});

test('the town: every signal crossing has crosswalks that get their turn', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
  const graph = read('roads.graph.json'), E = graph.e, town = read('traffic.json');
  const lit = town.j.map((j) => (j.g ? signalPlan(j, j.a.map(([e]) => ({ rank: -E[9 * e + 3], width: E[9 * e + 8] / 5, speed: E[9 * e + 7] * 0.44704 }))) : null));
  const crossings = createCrossings(town, lit, (n) => [graph.n[4 * n] / 10, graph.n[4 * n + 1] / 10]);
  town.j.forEach((j, at) => {
    if (!j.g) return;
    const x = graph.n[4 * j.n[0]] / 10, z = graph.n[4 * j.n[0] + 1] / 10, seen = new Set();
    for (let t = 0; t < lit[at].cycle; t += 0.5) seen.add(crossings.signal(x, z, 1, 0, t));
    assert.deepEqual([...seen].sort(), ['wait', 'walk'], `crossing ${at}`);
  });
});
