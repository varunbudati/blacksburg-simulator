import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLAG, project, sample } from '../../src/shared/road.js';
import { profiles } from '../../tools/lib/roads/profile.mjs';
import { tinyNet } from './tiny-net.js';

const L = (e) => e.line.s[e.line.n - 1];
const y = (e, s) => sample(e.line, s).y;
const build = (specs, ground) => {
  const made = tinyNet(specs, { ground });
  profiles(made.net, made.junctions, made.grid, { v: 1, ways: {} });
  return made;
};
const steepest = (e) => Math.max(...Array.from({ length: Math.floor(L(e) - 4) }, (_, s) => Math.abs(y(e, s + 4) - y(e, s)) / 4));
// the sharpest crest and sag over 10 m windows, as curvature
const curves = (e) => {
  let crest = 0, sag = 0;
  for (let s = 5; s <= L(e) - 5; s++) {
    const k = (y(e, s - 5) - 2 * y(e, s) + y(e, s + 5)) / 25;
    crest = Math.max(crest, -k); sag = Math.max(sag, k);
  }
  return { crest, sag };
};
const motorway = { highway: 'motorway', oneway: 'yes', maxspeed: '65 mph' };

test('a highway changes grade softly where the ground drops off', () => {
  // flat, 3 m down at 15 %, flat again
  const [e] = build([{ pts: [[-120, 0], [120, 0]], tags: motorway }], (x) => -3 * Math.min(Math.max(x / 20, 0), 1)).net.edges;
  assert.ok(steepest(e) <= 0.062, `grade ${steepest(e)}`);
  const v = 65 * 0.447, { crest, sag } = curves(e);
  assert.ok(crest * v * v <= 2.45, `crest ${1 / crest} m`);
  assert.ok(sag * v * v <= 3, `sag ${1 / sag} m`);
});

test('a highway on a long steady climb of 7 % stays on the ground, in long pieces and in short ones', () => {
  for (const piece of [100, 600]) {
    const specs = [];
    for (let x = -600; x < 600; x += piece) {
      specs.push({ pts: [[x, 0], [x + piece, 0]], tags: { ...motorway, highway: 'trunk' } });
      if (x > -600) specs.push({ pts: [[x, 0], [x, 60]], tags: { highway: 'residential' } }); // so that the pieces stay apart
    }
    const made = tinyNet(specs, { ground: (x) => 0.07 * x });
    made.grid.bounds = { minX: -700, minZ: -200, maxX: 700, maxZ: 200 };
    profiles(made.net, made.junctions, made.grid, { v: 1, ways: {} });
    const main = made.net.edges.filter((e) => e.cls === 1);
    assert.equal(main.length, 1200 / piece);
    for (const e of main) for (let s = 0; s <= L(e); s += 5) { const q = sample(e.line, s), off = q.y - 0.07 * q.x; assert.ok(Math.abs(off) < 0.15, `pieces of ${piece} m: ${off} m off at ${q.x}`); }
  }
});

test('a ramp is level with the road it parts from until their paved sides are apart', () => {
  // the ramp leaves at a shallow angle, over ground that falls away to the south
  const made = build([
    { pts: [[-100, 0], [0, 0]], tags: motorway },
    { pts: [[0, 0], [100, 0]], tags: motorway },
    { pts: [[0, 0], [40, 4], [100, 22]], tags: { highway: 'motorway_link', oneway: 'yes' } },
  ], (x, z) => (z > 1 ? -Math.min(z, 6) * 0.5 : 0));
  const main = made.net.edges[1], ramp = made.net.edges[2];
  let level = 0;
  for (let s = ramp.trim[0]; s <= L(ramp); s += 2) {
    const q = sample(ramp.line, s), p = project(main.line, q.x, q.z), m = sample(main.line, p.s);
    if (p.dist > q.hl + m.hr) continue;
    assert.ok(Math.abs(q.y - m.y) < 0.05, `a step of ${q.y - m.y} m at ${s}`);
    level++;
  }
  assert.ok(level > 5, `${level}`);
  assert.ok(steepest(ramp) <= 0.085, `grade ${steepest(ramp)}`);
});

test('a short link beside a bridge, over ground that falls away, is part of the bridge', () => {
  const deck = { highway: 'motorway', oneway: 'yes', bridge: 'yes', layer: '1' };
  const link = { highway: 'motorway_link', oneway: 'yes' };
  const made = build([
    { pts: [[-60, 0], [-20, 0]], tags: motorway },
    { pts: [[-20, 0], [20, 0]], tags: deck },
    { pts: [[20, 0], [60, 0]], tags: motorway },
    { pts: [[-60, 20], [-20, 4]], tags: link },
    { pts: [[-20, 4], [4, 2]], tags: { ...link, bridge: 'yes', layer: '1' } },
    { pts: [[4, 2], [20, 0]], tags: link },
  ], (x) => (Math.abs(x) < 17 ? -6 : 0));
  const [, main, , , , end] = made.net.edges;
  assert.ok(end.flags & FLAG.BRIDGE, 'the link is a deck');
  for (let s = 0; s <= L(end); s += 2) {
    const q = sample(end.line, s), m = sample(main.line, project(main.line, q.x, q.z).s);
    assert.ok(Math.abs(q.y - m.y) < 0.05, `a step of ${q.y - m.y} m at ${s}`);
  }
});

test('a street that meets a highway moves with it, without a step at the node', () => {
  const made = build([
    { pts: [[-120, 0], [0, 0]], tags: motorway },
    { pts: [[0, 0], [120, 0]], tags: motorway },
    { pts: [[0, 0], [0, 40]], tags: { highway: 'service' } },
  ], (x) => -3 * Math.min(Math.max((x + 10) / 20, 0), 1));
  const [west, east, street] = made.net.edges;
  const at = (e, node) => y(e, e.a === node ? 0 : L(e));
  const node = street.a;
  assert.ok(Math.abs(at(west, node) - at(street, node)) < 0.005);
  assert.ok(Math.abs(at(east, node) - at(street, node)) < 0.005);
  assert.ok(steepest(street) <= 0.22, `grade ${steepest(street)}`);
});

test('a level neighbour of a highway moves with it', () => {
  // the ground drops 6 m over 30 m; a street lies against the motorway, its paved side on the highway's
  for (const drop of [-6, 6]) {
    const made = build([
      { pts: [[-100, 0], [100, 0]], tags: motorway },
      { pts: [[-100, 9.2], [100, 9.2]], tags: { highway: 'residential' } },
    ], (x) => drop * Math.min(Math.max(x / 30, 0), 1));
    const [a, b] = made.net.edges;
    for (let s = 10; s <= L(a) - 10; s += 2) assert.ok(Math.abs(y(a, s) - y(b, s)) < 0.15, `${drop}: ${y(a, s) - y(b, s)} m at ${s}`);
  }
});

test('a highway that leaves the ground data still climbs with the land up to its edge', () => {
  for (const g of [0.075, 0.085]) {
    const made = tinyNet([{ pts: [[-600, 0], [320, 0]], tags: { ...motorway, highway: 'trunk' } }], { ground: (x) => g * Math.min(x, 200) });
    made.grid.bounds = { minX: -700, minZ: -200, maxX: 200, maxZ: 200 };
    profiles(made.net, made.junctions, made.grid, { v: 1, ways: {} });
    const [e] = made.net.edges;
    for (let s = 0; s <= L(e); s += 5) { const q = sample(e.line, s); if (q.x <= 200) assert.ok(Math.abs(q.y - g * q.x) < 0.2, `${g}: ${q.y - g * q.x} m off at ${q.x}`); }
  }
});
