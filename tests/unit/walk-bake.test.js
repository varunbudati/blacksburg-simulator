// The walk graph as the bake makes it, on a small made-up map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkGraph } from '../../tools/lib/walk.mjs';
import { decodeWalk, WALK_FLAG_BITS as F } from '../../src/shared/walk-graph.js';

const ZONES = { campus: 1, downtown: { at: [2000, 0], r: 100, weight: 0.8 }, near: { within: 400, weight: 0.3 }, rest: 0.15, parking: 0.1, wood: 0 };
const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];

// lines: [points, tags]; points at the same place are one node of the map
function bake(lines, more = {}) {
  const nodes = new Map(), ids = new Map();
  const node = ([x, z]) => {
    if (!ids.has(`${x} ${z}`)) { ids.set(`${x} ${z}`, ids.size + 1); nodes.set(ids.size, { x, z }); }
    return ids.get(`${x} ${z}`);
  };
  const ways = lines.map(([pts, tags], i) => ({ id: i + 1, nodes: pts.map(node), tags: { highway: 'footway', ...tags } }));
  const out = walkGraph({
    ways, nodes, walks: [], onRoad: () => false, buildings: [], areas: [], trunks: [], heightAt: () => 0,
    plain: [], still: [], campus: rect(-1000, -1000, 1000, 1000), zones: ZONES, ...more,
  });
  return { ...out, g: decodeWalk(out.graph) };
}

// every point of the graph, the ones half way between included
const points = (g) => g.edges.flatMap((e) => {
  const out = [];
  for (let i = 0; i < e.pts.length; i += 3) out.push({ e, x: e.pts[i], y: e.pts[i + 1], z: e.pts[i + 2] });
  for (let i = 3; i < e.pts.length; i += 3) out.push({ e, x: (e.pts[i] + e.pts[i - 3]) / 2, y: (e.pts[i + 1] + e.pts[i - 2]) / 2, z: (e.pts[i + 2] + e.pts[i - 1]) / 2 });
  return out;
});
const pieces = (g) => {
  const of = new Map();
  const root = (n) => { while (of.has(n)) n = of.get(n); return n; };
  for (const e of g.edges) if (root(e.a) !== root(e.b)) of.set(root(e.a), root(e.b));
  return new Set(g.edges.map((e) => root(e.a))).size;
};
const nearest = (g, x, z) => points(g).reduce((best, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(best.x - x, best.z - z) ? p : best));
const has = (g, x, z, d = 1) => g.near(x, z, d, []).length > 0;
const main = [[[-200, 0], [-100, 0], [0, 0], [100, 0], [200, 0]], {}]; // 400 m, a piece that stays
const road = (x, z) => Math.abs(z) < 4; // a carriageway along x

test('crossing ways join the two sidewalks', () => {
  const { g } = bake([
    [[[-200, -6], [0, -6], [200, -6]], { footway: 'sidewalk' }],
    [[[-200, 6], [0, 6], [200, 6]], { footway: 'sidewalk' }],
    [[[0, -6], [0, 6]], { footway: 'crossing' }],
  ], { onRoad: road });
  assert.equal(pieces(g), 1);
  const crossing = g.edges.filter((e) => e.flags & F.CROSSING);
  assert.equal(crossing.length, 1);
  // it starts and ends at a kerb
  assert.deepEqual([crossing[0].pts.at(0), crossing[0].pts.at(-3)], [0, 0]);
  assert.ok(Math.abs(Math.abs(crossing[0].pts[2]) - 4) < 0.2 && Math.abs(crossing[0].len - 8) < 0.3, `${crossing[0].pts[2]} ${crossing[0].len}`);
});

test('a sidewalk moves onto the drawn walk', () => {
  const line = { n: 2, x: [-200, 200], z: [7.5, 7.5], y: [2, 2] };
  const { g } = bake([[[[-200, 6], [0, 6], [200, 6]], { footway: 'sidewalk' }], [[[-200, -20], [200, -20]], {}]], { walks: [{ line, width: 2.4, flags: 0 }] });
  const p = nearest(g, 50, 7);
  assert.ok(Math.abs(p.z - 7.5) < 0.05 && Math.abs(p.y - 2) < 0.01, `${p.z} ${p.y}`);
  assert.ok(Math.abs(p.e.width - 2.4) < 0.01);
  assert.ok(Math.abs(nearest(g, 50, -20).z + 20) < 0.05, 'a path that is no sidewalk stays');
});

test('nothing inside a building but a passage', () => {
  const hall = { rings: [rect(40, -10, 60, 10)], gaps: [] };
  const through = { rings: [rect(-60, -10, -40, 10)], gaps: [{ ax: -61, az: 0, bx: -39, bz: 0, w: 4 }] };
  const long = [[[-500, 0], [500, 0]], {}]; // each part over 300 m
  const { g } = bake([long], { buildings: [hall, through] });
  for (const p of points(g)) assert.ok(!(p.x > 40 && p.x < 60 && Math.abs(p.z) < 10), `${p.x}, ${p.z}`);
  assert.ok(has(g, -50, 0), 'the passage is kept');
  assert.ok(g.edges.some((e) => e.flags & F.PASSAGE && e.len < 21));
});

test('no point on ground kept plain, and stretches in water or through a trunk go', () => {
  const { g, report } = bake([main], {
    plain: [rect(-50, -5, -30, 5)], areas: [{ k: 'water', rings: [rect(30, -5, 50, 5)] }], trunks: [100, 0.1],
  });
  for (const p of points(g)) {
    assert.ok(!(p.x > -50 && p.x < -30) && !(p.x > 30 && p.x < 50), `${p.x}`);
    assert.ok(Math.abs(p.x - 100) > 0.5, `${p.x}`);
  }
  assert.ok(report.cut.plain > 19 && report.cut.water > 19 && report.cut.trunk > 0);
});

test('every carriageway stretch is a crossing under 25 m', () => {
  const along = [[[-200, 20], [-100, 20], [-100, 2], [100, 2], [100, 20], [200, 20]], {}]; // 200 m down the road
  const across = [[[-200, -20], [0, -20], [0, 20]], {}];
  const { g, report } = bake([along, across, [[[-200, 20], [0, 20], [200, 20]], {}]], { onRoad: road });
  assert.equal(report.road.count, 1);
  assert.ok(Math.abs(report.road.m - 204) < 1, `${report.road.m}`);
  for (const p of points(g)) assert.ok(Math.abs(p.z) >= 3.9 || p.e.flags & F.CROSSING, `${p.x}, ${p.z}`);
  const crossings = g.edges.filter((e) => e.flags & F.CROSSING);
  assert.ok(crossings.length && crossings.every((e) => e.len <= 25));
});

test('a short spur and a small piece go, a door spur stays', () => {
  const { g } = bake([
    main,
    [[[-100, 0], [-100, 20]], {}],          // 20 m to nowhere
    [[[0, 0], [0, 20], [0, 30]], {}],       // to a wall
    [[[100, 0], [100, 50]], {}],            // 50 m to nowhere
    [[[0, 200], [50, 200]], {}],            // a piece of its own
  ], { buildings: [{ rings: [rect(-10, 15, 10, 40)], gaps: [] }] });
  assert.equal(pieces(g), 1);
  assert.ok(!has(g, -100, 15));
  assert.ok(has(g, 0, 14) && !has(g, 0, 17));
  assert.ok(has(g, 100, 45));
  const doors = g.edges.filter((e) => e.flags & (F.DOOR_A | F.DOOR_B));
  assert.equal(doors.length, 1);
  const end = doors[0].flags & F.DOOR_A ? doors[0].pts.slice(0, 3) : doors[0].pts.slice(-3);
  assert.ok(end[2] < 15 && end[2] > 14.7, `just short of the wall: ${end[2]}`);
});

test("a campus hall's door is flagged, none beside plain ground", () => {
  const spur = (x) => [[[x, 0], [x, 30]], {}];
  const at = (x, w) => ({ rings: [rect(x - w, 20, x + w, 60)], gaps: [] });
  const { g } = bake([main, spur(-100), spur(0), spur(100), [[[200, 0], [1150, 0], [1200, 0]], {}], spur(1150)], {
    buildings: [at(-100, 10), at(0, 5), at(100, 10), at(1150, 10)], plain: [rect(106, 10, 120, 22)],
  });
  const flags = (x) => nearest(g, x, 19).e.flags;
  for (const x of [-100, 0, 100, 1150]) assert.ok(flags(x) & (F.DOOR_A | F.DOOR_B), `${x} has a door`);
  assert.ok(flags(-100) & F.HALL);
  assert.ok(!(flags(0) & F.HALL), 'under 500 m2');
  assert.ok(!(flags(100) & F.HALL), 'beside plain ground');
  assert.ok(!(flags(1150) & F.HALL), 'off campus');
});

test('weights by zone', () => {
  const long = (z) => [[[-200, z], [200, z]], {}];
  const { g } = bake(
    [long(0), long(100), long(200), [[[1100, 0], [1500, 0]], {}], [[[1800, 0], [2200, 0]], {}], [[[3000, 0], [3400, 0]], {}]],
    { areas: [{ k: 'parking', rings: [rect(-210, 90, 210, 110)] }, { k: 'wood', rings: [rect(-210, 190, 210, 210)] }] },
  );
  const weight = (x, z) => +nearest(g, x, z).e.weight.toFixed(2);
  assert.equal(weight(0, 0), 1);
  assert.equal(weight(0, 100), 0.1);
  assert.ok(!has(g, 0, 200, 20), 'left out in woods');
  assert.equal(weight(2000, 0), 0.8);
  assert.equal(weight(1300, 0), 0.3);
  assert.equal(weight(3200, 0), 0.15);
});

test('flags by distance', () => {
  const { g } = bake([main, [[[-200, 0], [-200, 100]], { highway: 'steps' }]], { plain: [rect(-10, 5, 10, 25)], still: [rect(90, 5, 110, 25)] });
  const flags = (x) => nearest(g, x, 0).e.flags;
  assert.ok(flags(0) & F.NOSTAND && flags(0) & F.KEEP);
  assert.ok(flags(22) & F.KEEP && !(flags(22) & F.NOSTAND), '12 m off');
  assert.ok(flags(100) & F.NOSTAND && !(flags(100) & F.KEEP), 'another ring');
  assert.equal(flags(60), 0);
  assert.equal(flags(-60), 0);
  assert.ok(nearest(g, -200, 50).e.flags & F.STEPS);
});

test('the ground is followed between the points of a way', () => {
  // one straight way over a hump and a hollow
  const heightAt = (x) => (Math.abs(x) < 60 ? 3 * Math.cos((x * Math.PI) / 120) ** 2 : x > 100 && x < 140 ? -2 * Math.sin(((x - 100) * Math.PI) / 40) : 0);
  const { g } = bake([[[[-200, 0], [200, 0]], {}]], { heightAt });
  for (const e of g.edges) {
    for (let i = 3; i < e.pts.length; i += 3) {
      for (let t = 0; t <= 1; t += 0.05) {
        const x = e.pts[i - 3] + (e.pts[i] - e.pts[i - 3]) * t, y = e.pts[i - 2] + (e.pts[i + 1] - e.pts[i - 2]) * t;
        assert.ok(Math.abs(y - heightAt(x)) < 0.25, `at ${x.toFixed(1)}: ${y.toFixed(2)}, ground ${heightAt(x).toFixed(2)}`);
      }
    }
  }
});

test('a bridge is on its deck, and with none drawn it has no walker in the air', () => {
  const ways = [[[[-200, 0], [-10, 0]], {}], [[[-10, 0], [0, 0]], { bridge: 'yes' }], [[[0, 0], [10, 0]], { bridge: 'yes' }], [[[10, 0], [200, 0]], {}]];
  const heightAt = (x) => (Math.abs(x) < 9 ? -6 : x > 0 ? 2 : 0);
  const deck = bake(ways, { heightAt, deckAt: (x, z, y) => (Math.abs(x) <= 10 && 1 + x / 10 <= y ? 1 + x / 10 : -Infinity) }).g;
  for (const [x, y] of [[-5, 0.5], [0, 1], [5, 1.5]]) assert.ok(Math.abs(nearest(deck, x, 0).y - y) < 0.3, `${x}: ${nearest(deck, x, 0).y}`);
  assert.ok(nearest(deck, 0, 0).e.flags & F.BRIDGE);
  assert.ok(Math.abs(nearest(bake(ways, { heightAt }).g, 0, 0).y + 6) < 0.15);
});

test('private, indoor and tunnelled ways and streets are left out; edges stay short', () => {
  const { g } = bake([
    [[[0, 0], [500, 0]], {}],
    [[[0, 10], [500, 10]], { access: 'private' }], [[[0, 20], [500, 20]], { indoor: 'yes' }], [[[0, 30], [500, 30]], { tunnel: 'yes' }],
    [[[0, 40], [500, 40]], { highway: 'service' }],
  ]);
  assert.ok(!has(g, 250, 25, 16));
  assert.ok(g.edges.every((e) => e.len <= 100));
  for (const e of g.edges) for (let i = 3; i < e.pts.length; i += 3) assert.ok(Math.hypot(e.pts[i] - e.pts[i - 3], e.pts[i + 2] - e.pts[i - 1]) <= 8 + 1e-5);
});
