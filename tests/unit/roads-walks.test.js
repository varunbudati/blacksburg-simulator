import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sidewalks } from '../../tools/lib/roads/walks.mjs';
import { treePlaces } from '../../tools/lib/roads/input.mjs';
import { KERB, SURFACE, WALK_FLAG, decodeRoads, netToRoads, project, roadTiles, sample, valueAt, walkDrop, walkSection, offsetPoint } from '../../src/shared/road.js';
import { pointInRing, ringArea } from '../../src/shared/poly.js';
import { handNet } from './hand-roads.js';
import { tinyInput, tinyNet } from './tiny-net.js';
import { buildNet } from '../../tools/lib/roads/net.mjs';
import { junctions } from '../../tools/lib/roads/junctions.mjs';
import { markings } from '../../tools/lib/roads/markings.mjs';
import { profiles } from '../../tools/lib/roads/profile.mjs';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ''} ${a} is not within ${tol} of ${b}`);
const footway = (id, pts, tags = { highway: 'footway', footway: 'sidewalk' }) => ({ id, tags, nodes: pts.map((_, i) => id * 100 + i), pts: pts.flat() });
const paths = (name, footways, options = {}) => {
  const hand = handNet(name, { stage: 'profiles', ...options });
  hand.footways = footways ?? handNet(name, { stage: 'walks' }).footways;
  return hand;
};
const build = (hand, extra = {}) => sidewalks(hand.net, hand.junctions, hand.footways, { buildings: hand.buildings, areas: hand.areas, ...extra });
const xs = (w) => [w.line.x[0], w.line.x[w.line.n - 1]].sort((a, b) => a - b);
const sections = (w) => {
  const out = [];
  for (let s = 0; s <= w.line.s[w.line.n - 1]; s += 0.5) out.push(walkSection(w, s));
  return out;
};

test('a footway beside a street becomes a walk 0.15 over its edge', () => {
  const hand = paths('walk', null, { slope: 0.04 });
  const { walks } = build(hand);
  assert.equal(walks.length, 1);
  const [w] = walks, [road] = hand.net.edges;
  assert.equal(w.edge, road.id);
  assert.equal(w.road, -1, 'the road is north of an eastward walk: on its left');
  assert.equal(w.width, 1.8);
  assert.equal(w.c, SURFACE.CONCRETE);
  assert.deepEqual(w.o, [0, w.line.s[w.line.n - 1]]);
  near(w.line.s[w.line.n - 1], 120, 0.5);
  for (let i = 0; i < w.line.n; i++) {
    near(w.line.z[i], 6.2, 0.05, 'where the footway is mapped');
    near(w.line.y[i], sample(road.line, w.line.x[i] - road.line.x[0]).y + KERB.high, 0.005, 'top');
  }
  for (let i = 1; i < w.line.n; i++) assert.ok(w.line.s[i] - w.line.s[i - 1] <= 2.5);
});

test('one far from any street is left, and so is a short path that is not tagged a sidewalk', () => {
  assert.equal(build(paths('straight', [footway(1, [[-60, 14], [60, 14]])])).walks.length, 0);
  assert.equal(build(paths('straight', [footway(2, [[-5, 6], [5, 6]], { highway: 'footway' })])).walks.length, 0);
  assert.equal(build(paths('straight', [footway(3, [[-5, 6], [5, 6]])])).walks.length, 1);
  assert.equal(build(paths('straight', [footway(4, [[0, 5], [0, 30]])])).walks.length, 0, 'it leaves the street');
});

test('two short paths end to end count as one', () => {
  const a = footway(1, [[-8, 6], [0, 6]], { highway: 'footway' }), b = footway(2, [[0, 6], [8, 6]], { highway: 'footway' });
  b.nodes[0] = a.nodes[1];
  assert.equal(build(paths('straight', [a, b])).walks.length, 1);
});

test('a narrow gap is paved, a wide one is grass, and the walk stands a kerb off the road', () => {
  const strip = (z) => build(paths('straight', [footway(1, [[-60, z], [60, z]])])).walks[0];
  const narrow = strip(5.5), wide = strip(7), tight = strip(3.9);
  near(valueAt(narrow.strip, 60), 0.8, 0.02);
  assert.equal(narrow.strip[0][2], 1);
  near(valueAt(wide.strip, 60), 2.3, 0.02);
  assert.equal(wide.strip[0][2], 0);
  near(valueAt(tight.strip, 60), KERB.top, 0.02);
  near(tight.line.z[10], 3.8 + KERB.top + 0.9, 0.02, 'pushed out of the road');
});

test('a wall behind paves to the wall', () => {
  const hand = paths('walk');
  hand.buildings = [{ id: 'w5', rings: [[-20, 10, 20, 10, 20, 20, -20, 20]] }];
  const [w] = build(hand).walks;
  const at = (x) => walkSection(w, x - w.line.x[0]);
  assert.equal(at(0).paved, 1);
  near(at(0).pave, 10 - 6.2 - 0.9, 0.05);
  assert.equal(at(-45).paved, 0, 'grass where nothing stands behind');
  assert.equal(at(-45).pave, 0);
  assert.equal(at(45).pave, 0);
});

test('mapped paving behind pulls the paving to it, and an override paves to the wall', () => {
  const hand = paths('walk');
  hand.areas = [{ id: 'w6', k: 'paving', rings: [[-20, 9, 20, 9, 20, 30, -20, 30]] }];
  const [w] = build(hand).walks;
  near(walkSection(w, 60).pave, 9 - 7.1, 0.05);
  const overrides = { v: 1, ways: { w100: { walk: { width: 2.4, surface: 'brick', toWall: true }, source: 'test' } } };
  const [b] = build(paths('walk'), { overrides }).walks;
  assert.equal(b.width, 2.4);
  assert.equal(b.c, SURFACE.BRICK);
  assert.equal(walkSection(b, 10).paved, 1);
});

test('the map surface and width win', () => {
  const tags = { highway: 'footway', footway: 'sidewalk', surface: 'paving_stones', width: '3' };
  const [w] = build(paths('straight', [footway(1, [[-60, 7], [60, 7]], tags)])).walks;
  assert.equal(w.c, SURFACE.BRICK);
  assert.equal(w.width, 3);
});

test('a short break is closed, a long one is not', () => {
  const gap = (d) => build(paths('straight', [footway(1, [[-60, 6], [-d / 2, 6]]), footway(2, [[d / 2, 6], [60, 6]])])).walks;
  assert.equal(gap(6).length, 1);
  assert.equal(gap(16).length, 2);
});

test('a driveway still cuts, with a ramp each side', () => {
  const walks = build(paths('tee', [footway(1, [[-40, 6.5], [40, 6.5]])])).walks.sort((a, b) => xs(a)[0] - xs(b)[0]);
  assert.equal(walks.length, 2);
  const [west, east] = walks;
  assert.ok(xs(west)[1] <= -3.6 && xs(west)[1] > -6, `west ends at ${xs(west)[1]}`);
  assert.ok(xs(east)[0] >= 3.6 && xs(east)[0] < 6, `east starts at ${xs(east)[0]}`);
  for (const w of walks) {
    const L = w.line.s[w.line.n - 1];
    const cut = Math.abs(w.line.x[0]) < Math.abs(w.line.x[w.line.n - 1]) ? 0 : L;
    near(walkDrop(w, cut), KERB.high - KERB.drop, 1e-6, 'lowered at the gap');
    near(walkDrop(w, L - cut), 0, 1e-6, 'but not where the walk just ends');
    near(walkDrop(w, Math.abs(cut - 2)), 0, 1e-6);
  }
});

test('the walk drops at a crossing', () => {
  const hand = paths('walk');
  const [w] = build(hand).walks;
  const s = -w.line.x[0]; // the ladder is at x = 0
  near(walkDrop(w, s), KERB.high - KERB.drop, 1e-6);
  near(walkDrop(w, s + 4), 0, 1e-6);
  near(walkDrop(w, s - 4), 0, 1e-6);
});

test('a crossing way without paint drops the walk too', () => {
  const hand = paths('straight', [footway(1, [[-60, 6], [60, 6]])]);
  hand.net.edges[0].marks = [];
  hand.net.edges[0].ids = [1, 555, 2];
  hand.footways.push({ id: 2, tags: { highway: 'footway', footway: 'crossing' }, nodes: [7, 555, 8], pts: [20, -5, 20, 0, 20, 5] });
  const [w] = build(hand).walks;
  near(walkDrop(w, 20 - w.line.x[0]), KERB.high - KERB.drop, 1e-6);
  near(walkDrop(w, 0 - w.line.x[0]), 0, 1e-6);
});

// the four-arm corner, with a walk along the north side of the west arm and the west side of the north arm
const corner = () => paths('cross', [
  footway(1, [[-50, -6], [-12, -6]]),
  footway(2, [[-6, -50], [-6, -12]]),
]);

test('a corner band joins two arms', () => {
  const hand = corner();
  const { walks } = build(hand);
  const bands = walks.filter((w) => w.flags & WALK_FLAG.CORNER);
  assert.equal(bands.length, 1);
  assert.equal(walks.length, 3);
  const [band] = bands, l = band.line;
  assert.equal(band.road, 1);
  for (const i of [0, l.n - 1]) {
    const meets = walks.some((w) => w !== band && [0, w.line.n - 1].some((k) => Math.hypot(w.line.x[k] - l.x[i], w.line.z[k] - l.z[i]) < 0.05 && Math.abs(w.line.y[k] - l.y[i]) < 0.01));
    assert.ok(meets, `end ${i} meets a walk`);
  }
  // round the corner, outside the junction, its strip reaching to the kerb
  const ring = hand.junctions.list[0].polys[0].p;
  for (let i = 1; i + 1 < l.n; i++) {
    assert.ok(!pointInRing(ring, l.x[i], l.z[i]));
    assert.ok(l.x[i] < -4.6 && l.z[i] < -4.6);
    const q = walkSection(band, l.s[i]);
    const x = q.x - q.tz * (q.roadEdge + 0.3), z = q.z + q.tx * (q.roadEdge + 0.3);
    assert.ok(pointInRing(ring, x, z) || Math.abs(x) < 3.6 || Math.abs(z) < 3.6, `the strip stops short of the road at ${x}, ${z}`);
  }
});

test('one walk at a corner gets no band', () => {
  const { walks } = build(paths('cross', [footway(1, [[-50, -6], [-12, -6]])]));
  assert.equal(walks.filter((w) => w.flags & WALK_FLAG.CORNER).length, 0);
});

// every point across every walk, and the paving behind, is off the carriageways and junctions
function assertOffTheRoad(hand, walks) {
  const polys = hand.junctions.list.flatMap((j) => j.polys);
  for (const w of walks) {
    for (const q of sections(w)) {
      for (let k = 0; k <= 8; k++) {
        // just inside the kerb, which itself runs along the road's edge
        const off = q.roadEdge - w.road * 0.15 + ((q.back - q.roadEdge + w.road * 0.15) * k) / 8;
        const x = q.x - q.tz * off, z = q.z + q.tx * off;
        for (const e of hand.net.edges) {
          if (!(e.flags & 8) !== !(w.flags & WALK_FLAG.DECK)) continue;
          const p = project(e.line, x, z), L = e.line.s[e.line.n - 1];
          if (p.s <= e.trim[0] + 0.3 || p.s >= L - e.trim[1] - 0.3) continue;
          assert.ok(p.dist >= sample(e.line, p.s).hl - 0.02, `walk of edge ${w.edge} on edge ${e.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
        for (const p of polys) assert.ok(!pointInRing(p.p, x, z), `walk in a junction at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
  }
}

test('no walk lies on a carriageway', () => {
  for (const [name, footways] of [
    ['cross', [footway(1, [[-50, -5], [50, -5]]), footway(2, [[5, -50], [5, 50]]), footway(3, [[-50, 4], [50, 4]])]],
    ['tee', [footway(1, [[-50, 4.5], [50, 4.5]]), footway(2, [[5, 50], [5, 4]]), footway(3, [[-50, -5], [50, -5]])]],
    ['carpark', [footway(1, [[-50, -5], [50, -5]]), footway(2, [[-4, -50], [-4, -8]])]],
  ]) {
    const hand = paths(name, footways);
    const { walks } = build(hand);
    assert.ok(walks.length, name);
    assertOffTheRoad(hand, walks);
  }
});

test('two walks do not lie on each other where a side road meets a street', () => {
  const { walks } = build(paths('tee', [footway(1, [[-50, 5.5], [50, 5.5]]), footway(2, [[5.5, 50], [5.5, 5]])]));
  for (const a of walks) {
    for (const q of sections(a)) {
      for (const b of walks) {
        if (a === b) continue;
        const p = project(b.line, q.x, q.z);
        assert.ok(p.s <= 0.1 || p.s >= b.line.s[b.line.n - 1] - 0.1 || p.dist > 1.5, `two walks at ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`);
      }
    }
  }
});

test('a bridge footway is the deck\'s walk, and a path under the bridge is not', () => {
  const hand = paths('bridge', [footway(1, [[-20, 5.5], [20, 5.5]], { highway: 'footway', bridge: 'yes' }), footway(2, [[-20, -5.5], [20, -5.5]])]);
  const { walks } = build(hand);
  const deck = walks.filter((w) => w.flags & WALK_FLAG.DECK);
  assert.equal(deck.length, 1);
  assert.equal(deck[0].edge, 2);
  near(deck[0].line.y[5], 6 + KERB.high, 0.01);
  assert.equal(deck[0].pave.length, 0);
  assert.equal(walks.length, 1, 'the ground footway beside the deck is left as a path');
});

test('used stretches are reported', () => {
  const long = footway(9, [[-70, 6], [0, 6], [0, 40]]);
  const { used } = build(paths('straight', [long, footway(10, [[-60, 20], [60, 20]])]));
  assert.deepEqual([...used.keys()], [9]);
  const [[a, b], ...rest] = used.get(9);
  assert.equal(rest.length, 0);
  assert.ok(a >= 7 && a <= 12.5, `from ${a}: west of x = -60 there is no road`);
  near(b, 70, 2.5);
});

test('a walk comes out of the record on the same side of its road', () => {
  const hand = paths('walk');
  hand.buildings = [{ id: 'w5', rings: [[-20, 10, 20, 10, 20, 20, -20, 20]] }];
  const { walks } = build(hand);
  const roads = netToRoads(hand.net, hand.junctions, walks);
  const found = [...roadTiles(roads)].flatMap(([key, r]) => decodeRoads(r, ...key.split('_').map(Number)).walks);
  assert.ok(found.length);
  for (const w of found) {
    assert.equal(w.road, -1);
    near(w.width, 1.8, 0.01);
  }
});

// the walks of a net made by the bake's own modules, on flat ground
function walked(specs, footways) {
  const made = tinyNet(specs);
  markings(made.net, made.junctions, made.tagged);
  profiles(made.net, made.junctions, made.grid, made.overrides);
  return sidewalks(made.net, made.junctions, footways, {}).walks;
}

test('a short piece of walk between two driveways is one dropped stretch', () => {
  const drive = (x) => ({ pts: [[x, 0], [x, 30]], tags: { highway: 'service', service: 'driveway' } });
  const walks = walked([{ pts: [[-60, 0], [0, 0], [7, 0], [60, 0]] }, drive(0), drive(7)], [footway(1, [[-60, 6], [60, 6]])]);
  const short = walks.filter((w) => w.line.x[0] > 0 && w.line.x[w.line.n - 1] < 7);
  assert.equal(short.length, 1);
  const [w] = short;
  for (let s = 0; s <= w.line.s[w.line.n - 1]; s += 0.25) assert.ok(walkDrop(w, s) > 0.12, `up again at ${s}`);
});

test('the walks of a road that changes half way meet end to end', () => {
  const walks = walked([
    { pts: [[-60, 0], [0, 0]] }, { pts: [[0, 0], [30, 8], [60, 16]], tags: { lanes: '3' } },
  ], [footway(1, [[-60, 8], [-1, 8], [29, 16.3], [59, 24]])]);
  const ends = walks.flatMap((w) => [0, w.line.n - 1].map((i) => ({ w, x: w.line.x[i], z: w.line.z[i] })));
  const middle = ends.filter((e) => Math.abs(e.x) < 6);
  assert.equal(middle.length, 2);
  assert.ok(Math.hypot(middle[0].x - middle[1].x, middle[0].z - middle[1].z) < 0.05, `a gap of ${Math.hypot(middle[0].x - middle[1].x, middle[0].z - middle[1].z)} m`);
});

// -- something to stand on at a crosswalk -----------------------------------------------

const landings = (hand) => hand.junctions.list.filter((j) => j.kind === 'landing').flatMap((j) => j.polys);
const box = (p) => {
  const of = (k) => p.p.filter((_, i) => (i & 1) === k);
  return { x0: Math.min(...of(0)), x1: Math.max(...of(0)), z0: Math.min(...of(1)), z1: Math.max(...of(1)) };
};

test('a crosswalk with nothing near ends on a small concrete landing at each end, flush with the road', () => {
  const hand = paths('straight', []);
  build(hand);
  const found = landings(hand).sort((a, b) => box(a).z0 - box(b).z0);
  assert.equal(found.length, 2);
  for (const p of found) {
    const b = box(p);
    near(b.x1 - b.x0, 3, 0.01, 'as wide as the crosswalk');
    near(b.z1 - b.z0, 1.5, 0.11, 'deep');
    assert.equal(p.c, SURFACE.CONCRETE);
    for (const y of p.y) near(y, KERB.drop, 0.006);
    assert.equal(p.free.length, p.p.length / 2 - 1, 'every side but the one on the road');
    assert.ok(ringArea(p.p) < 0, 'counter-clockwise from above');
  }
  near(box(found[1]).z0, 3.8, 0.11, 'at the paved edge');
});

test('no landing lies on plain ground or in a building', () => {
  const north = paths('straight', []);
  build(north, { plain: [[-10, -20, 10, -20, 10, -3.8, -10, -3.8]] });
  assert.equal(landings(north).length, 1);
  assert.ok(box(landings(north)[0]).z0 > 0);
  const both = paths('straight', []);
  both.buildings = [{ id: 'w1', rings: [[-10, -20, 10, -20, 10, -3.9, -10, -3.9]] }, { id: 'w2', rings: [[-10, 3.9, 10, 3.9, 10, 20, -10, 20]] }];
  build(both);
  assert.equal(landings(both).length, 0);
});

test('no landing is laid over water or a playing field', () => {
  const hand = paths('straight', []);
  build(hand, { open: [[-10, -20, 10, -20, 10, -3.9, -10, -3.9]] });
  assert.equal(landings(hand).length, 1);
  assert.ok(box(landings(hand)[0]).z0 > 0);
});

test('a walk behind a grass verge has its strip paved where a crosswalk meets it', () => {
  const hand = paths('straight', [footway(1, [[-60, 8], [60, 8]])]);
  const [w] = build(hand).walks;
  const at = (x) => walkSection(w, x - w.line.x[0]);
  assert.equal(at(0).paved, 1);
  assert.equal(at(1.6).paved, 1);
  assert.equal(at(8).paved, 0);
  assert.equal(landings(hand).length, 1, 'only the other end needs one');
});

test('a crosswalk is carried to a path close by, and the path gives way to what carries it', () => {
  const path = footway(1, [[0, 9], [0, 30]], { highway: 'footway' });
  const crossing = footway(2, [[0, -3], [0, 9]], { highway: 'footway', footway: 'crossing' });
  const hand = paths('straight', [path, crossing]);
  const { used } = build(hand);
  const south = landings(hand).find((p) => box(p).z1 > 0);
  near(box(south).z0, 3.8, 0.11);
  near(box(south).z1, 9, 0.11);
  assert.equal(used.get(1), undefined, 'the path is painted up to what meets it');
  assert.ok(used.get(2).some(([a, b]) => a < 8.5 && b > 10), 'no stub of the crossing way shows beside what covers it');
});

test('a walk passes outside the corner of a parking bay and is not cut there', () => {
  const hand = paths('straight', [footway(1, [[-60, 5], [60, 5]])]);
  const { line } = hand.net.edges[0];
  for (let i = 0; i < line.n; i++) if (line.x[i] > 10.7) line.hr[i] = Math.min(line.hr[i] + (line.x[i] - 10.7), 6);
  const { walks } = build(hand);
  assert.equal(walks.length, 1);
  near(xs(walks[0])[1], 60, 0.1);
});

test('two walks that stop short of each other and stand aside are eased into one line', () => {
  const walks = build(paths('straight', [footway(1, [[-60, 8], [-4.6, 8]]), footway(2, [[4.6, 9.5], [60, 9.5]])])).walks;
  const middle = walks.flatMap((w) => [0, w.line.n - 1].map((i) => ({ x: w.line.x[i], z: w.line.z[i] }))).filter((e) => Math.abs(e.x) < 15);
  assert.equal(middle.length, 2);
  assert.ok(Math.hypot(middle[0].x - middle[1].x, middle[0].z - middle[1].z) < 0.05, JSON.stringify(middle));
  // no jump: nowhere more than 0.35 m sideways in a metre
  for (const w of walks) for (let i = 1; i < w.line.n; i++) assert.ok(Math.abs(w.line.z[i] - w.line.z[i - 1]) <= 0.35 * Math.abs(w.line.x[i] - w.line.x[i - 1]) + 0.01);
});

// -- trees by the walks -----------------------------------------------------------------

test('a tree stands in a walk only where it can be passed, else beside it, and a verge keeps its trees', () => {
  const [w] = build(paths('straight', [footway(1, [[-60, 8], [60, 8]])])).walks;
  w.strip = [[0, 3.3, 0]]; // grass from the road to the walk
  const place = treePlaces([w]);
  assert.deepEqual(place(30, 5.5), [30, 5.5], 'in the verge');
  const moved = place(30, 8);
  assert.ok(moved && Math.abs(moved[1] - 8) > 0.9 + 0.2 - 1e-6, `${moved} is clear of the walk`);
  // paved 4 m behind: a street tree at the far edge stays
  w.pave = [[0, 4]];
  assert.deepEqual(place(30, 12.6), [30, 12.6]);
  // 2.8 m of paving: from the middle there is no room to pass on either side, at its edge there is
  w.pave = [[0, 1]];
  const inside = place(30, 8.5);
  assert.ok(inside && (Math.abs(inside[1] - 7.4) < 0.05 || Math.abs(inside[1] - 9.6) < 0.05), `${inside} leaves the way free`);
});

test('a walk stops at the walls of a building that stands on it, and carries on beyond', () => {
  const input = tinyInput([{ pts: [[-60, 0], [60, 0]], tags: { highway: 'tertiary', sidewalk: 'both' } }, { pts: [[-60, 6.5], [60, 6.5]], tags: { highway: 'footway', footway: 'sidewalk' } }],
    { buildings: [{ id: 'w1', rings: [[-5, 5, 5, 5, 5, 12, -5, 12]] }] });
  const net = buildNet(input);
  const { walks } = sidewalks(net, junctions(net, new Map()), [{ id: 7, tags: { highway: 'footway', footway: 'sidewalk' }, nodes: [3, 4], pts: [-60, 6.5, 60, 6.5] }], { buildings: input.buildings });
  assert.ok(walks.some((w) => w.line.x[0] < -20) && walks.some((w) => w.line.x[w.line.n - 1] > 20), 'walks on both sides of the house');
  for (const w of walks) {
    for (let s = w.line.s[0]; s <= w.line.s[w.line.n - 1]; s += 0.25) {
      const c = walkSection(w, s);
      for (const off of [c.inner, c.outer]) {
        const [x, z] = offsetPoint(c, off);
        assert.ok(!(x > -4.9 && x < 4.9 && z > 5.05 && z < 11.9), `a walk in the house at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
  }
});

test('the kerb of a walk follows the road in at the end of a parking bay', () => {
  const footway = { id: 7, tags: { highway: 'footway', footway: 'sidewalk' }, nodes: [3, 4], pts: [-60, 9.5, 60, 9.5] };
  const input = tinyInput([{ pts: [[-60, 0], [60, 0]], tags: { highway: 'tertiary', 'parking:right': 'lane' } }]);
  const net = buildNet(input), joins = junctions(net, new Map());
  // the bay ends here
  const edge = net.edges[0];
  for (let i = 0; i < edge.line.n; i++) edge.line.hr[i] = edge.nom + 2.2 * Math.max(0, Math.min(1, (3 - edge.line.x[i]) / 3));
  const { walks } = sidewalks(net, joins, [footway], {});
  for (const w of walks.filter((v) => v.line.z[0] > 0)) {
    for (let s = w.line.s[0]; s <= w.line.s[w.line.n - 1]; s += 0.25) {
      const c = walkSection(w, s), [x, z] = offsetPoint(c, c.roadEdge);
      if (x < -55 || x > 55) continue;
      const half = sample(edge.line, x - edge.line.x[0]).hr;
      assert.ok(z - half < 0.25, `${(z - half).toFixed(2)} m of ground between the kerb and the road at x ${x.toFixed(1)}`);
    }
  }
});
