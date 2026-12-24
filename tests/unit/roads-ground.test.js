import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeGround, skirts } from '../../tools/lib/roads/ground.mjs';
import { slopeToLots } from '../../tools/lib/roads/lotslopes.mjs';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { FLAG, decodeRoads, edgeRuns, edgeSkirts, makeLine, netToRoads, polySkirts, roadSurface, roadTiles, sample, walkSkirts } from '../../src/shared/road.js';
import { handNet } from './hand-roads.js';

const shape = (h, opts = {}) => shapeGround(h.net, h.junctions, h.walks, h.grid, { protect: [], plain: [], ...opts });
const groundOf = (g, lattice) => (x, z) => latticeHeight(lattice, lattice.nx, 4, x - g.bounds.minX, z - g.bounds.minZ, lattice.nz);
const polysOf = (junctions) => junctions.list.flatMap((j) => j.polys);
const nodesOf = (grid) => {
  const out = [], { minX, minZ, maxX, maxZ } = grid.bounds, nx = (maxX - minX) / 4 + 1;
  for (let z = minZ; z <= maxZ; z += 4) for (let x = minX; x <= maxX; x += 4) out.push({ x, z, k: ((z - minZ) / 4) * nx + (x - minX) / 4 });
  return out;
};
const moved = (grid, lattice, n) => lattice[n.k] !== Math.round(grid.at(n.x, n.z) * 100);

// -- made-up nets ---------------------------------------------------------------------------

function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Rough ground, curving roads of changing width that cross each other at their own heights, walks beside some, and
// polygons of free edges on some of them.
function randomNet(seed) {
  const r = random(seed), between = (a, b) => a + (b - a) * r();
  const waves = Array.from({ length: 4 }, () => ({ a: between(0.2, 2.5), kx: between(-0.12, 0.12), kz: between(-0.12, 0.12), p: between(0, 6) }));
  const at = (x, z) => waves.reduce((s, w) => s + w.a * Math.sin(w.kx * x + w.kz * z + w.p), 0);
  const grid = { at, bounds: { minX: -96, minZ: -96, maxX: 96, maxZ: 96 } };
  const edges = [], walks = [], list = [];
  for (let id = 0; id < 4; id++) {
    let x = between(-50, 50), z = between(-50, 50), heading = between(0, 2 * Math.PI);
    const bend = between(-0.04, 0.04), base = at(x, z) + between(-1.5, 1.5), rise = between(-0.1, 0.1), hl = between(2, 5), hr = between(2, 7);
    const xs = [], zs = [], ys = [], l = [], rr = [];
    for (let i = 0; i <= 30; i++) {
      xs.push(x); zs.push(z); ys.push(base + rise * i * 2); l.push(hl); rr.push(i > 10 && i < 20 ? hr + 2 : hr);
      x += 2 * Math.cos(heading); z += 2 * Math.sin(heading); heading += bend;
    }
    const line = makeLine(xs, zs, ys, l, rr);
    edges.push({ id, way: id, a: 2 * id, b: 2 * id + 1, cls: 6, flags: 0, lanes: [1, 1], nom: 3, line, trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [] });
    if (id % 2 === 0) {
      const strip = between(0.2, 2), off = hr + 2 + strip + 0.9, pts = [];
      for (let i = 0; i < line.n; i++) pts.push([line.x[i] - line.tz[i] * off, line.z[i] + line.tx[i] * off, line.y[i] + 0.15]);
      const half = pts.map(() => 0.9);
      walks.push({
        edge: id, o: [0, 60], c: 1, width: 1.8, flags: 0, road: -1, line: makeLine(pts.map((p) => p[0]), pts.map((p) => p[1]), pts.map((p) => p[2]), half, half),
        strip: [[0, strip, 0]], pave: [[0, between(0, 1.5)]], drops: [[20, 23]], skirt: [],
      });
    } else {
      const q = sample(line, 30), radius = between(7, 12), n = 9;
      const p = [], y = [], t = [];
      // counter-clockwise seen from above
      for (let v = 0; v < n; v++) {
        const angle = (-2 * Math.PI * v) / n;
        p.push(q.x + radius * Math.cos(angle), q.z + radius * Math.sin(angle)); y.push(q.y + 0.03 * radius * Math.cos(angle));
      }
      for (let v = 1; v + 1 < n; v++) t.push(0, v, v + 1);
      list.push({ id: list.length, kind: 'area', nodes: [], arms: [], polys: [{ id: list.length, c: 0, p, y, t, free: Array.from({ length: n }, (_, v) => v), skirt: [] }] });
    }
  }
  return { net: { edges, nodes: new Map(), paths: [], brickCrossings: new Set() }, junctions: { list, fallbacks: [] }, walks, grid };
}

// Points over every paved surface, one surface at a time: [x, height, z]
function pavedPoints({ net, junctions, walks }) {
  const out = [];
  const whole = netToRoads(net, junctions, walks);
  const each = [
    ...whole.edges.map((e) => ({ edges: [{ ...e, skirt: [] }] })),
    ...whole.walks.map((w) => ({ walks: [{ ...w, skirt: [] }] })),
    ...whole.polys.map((p) => ({ polys: [{ ...p, skirt: [] }] })),
  ];
  for (const one of each) {
    const surface = roadSurface(one), { minX, minZ, maxX, maxZ } = surface.box;
    for (let x = minX + 0.013; x < maxX; x += 0.37) {
      for (let z = minZ + 0.029; z < maxZ; z += 0.37) {
        const h = surface.heightAt(x, z);
        // past the baked rectangle there is no ground to hold
        if (h > -Infinity && Math.abs(x) <= 96 && Math.abs(z) <= 96) out.push([x, h, z]);
      }
    }
  }
  return out;
}

const skirtQuads = ({ net, junctions, walks }) => [
  ...net.edges.flatMap((e) => edgeSkirts({ ...e, ends: [e.line.s[0] + e.trim[0], e.line.s[e.line.n - 1] - e.trim[1]] }, e.line.s[0] + e.trim[0], e.line.s[e.line.n - 1] - e.trim[1])),
  ...walks.flatMap((w) => walkSkirts(w, w.line.s[0], w.line.s[w.line.n - 1])),
  ...polysOf(junctions).flatMap((p) => polySkirts(p)),
];

// the most an outer edge of a skirt stands over the ground
function worstFoot(quads, ground) {
  let worst = -Infinity;
  for (const { p: [, , b, a] } of quads) {
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      worst = Math.max(worst, a[1] + (b[1] - a[1]) * t - ground(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t));
    }
  }
  return worst;
}

// -- the two promises -----------------------------------------------------------------------

const SEEDS = Array.from({ length: 12 }, (_, i) => 1000 + 37 * i);

test('on made-up nets no ground stands over a road, a walk or a junction', () => {
  for (const seed of SEEDS) {
    const h = randomNet(seed), { lattice, report } = shape(h), ground = groundOf(h.grid, lattice);
    const points = pavedPoints(h);
    assert.ok(points.length > 3000);
    for (const [x, y, z] of points) assert.ok(ground(x, z) < y, `seed ${seed}: ground ${ground(x, z)} over ${y} at ${x}, ${z}`);
    assert.deepEqual(report.poke, []);
  }
});

test('on made-up nets every skirt meets the ground, and a capped one is listed', () => {
  let capped = 0, quads = 0;
  for (const seed of SEEDS) {
    const h = randomNet(seed), { lattice } = shape(h), ground = groundOf(h.grid, lattice);
    const report = skirts(h.net, h.junctions, h.walks, lattice);
    const list = skirtQuads(h);
    quads += list.length;
    capped += report.capped.length;
    assert.ok(worstFoot(list, ground) <= 0.02, `seed ${seed}: ${worstFoot(list, ground)}`);
    // a skirt wider than the cap allows would be a different promise: none is
    for (const { p: [a, , , d] } of list) assert.ok(Math.hypot(d[0] - a[0], d[2] - a[2]) <= 4 + 1e-6);
    // a skirt that drops more than 4 m is in the report
    for (const { p: [a, , , d] } of list) {
      if (a[1] - d[1] > 4.1 && Math.hypot(d[0] - a[0], d[2] - a[2]) > 0.4) assert.ok(report.capped.some((c) => Math.hypot(c.x - a[0], c.z - a[2]) < 3), `seed ${seed}: unlisted drop ${a[1] - d[1]}`);
    }
  }
  assert.ok(quads > 2000);
  assert.ok(capped > 0, 'no seed reaches the cap: the listing is untested');
});

// -- the single rules -----------------------------------------------------------------------

test('no ground over the road inside its paved width, on a slope too', () => {
  for (const name of ['straight', 'walk', 'tee', 'cross', 'carpark']) {
    const h = handNet(name, { slope: 0.12, stage: 'walks' }), { lattice } = shape(h), ground = groundOf(h.grid, lattice);
    for (const [x, y, z] of pavedPoints(h)) assert.ok(ground(x, z) < y, `${name} at ${x}, ${z}`);
  }
});

test('the ground lies 0.09 under a flat road and its verge, then rises in a bank of 1 in 1.5 to the natural ground', () => {
  const h = handNet('straight', { stage: 'profiles' });
  for (const [raw, sign] of [[6, 1], [-6, -1]]) {
    const { lattice } = shape({ ...h, grid: { ...h.grid, at: () => raw } }), ground = groundOf(h.grid, lattice);
    assert.ok(Math.abs(ground(0, 0) + 0.09) < 0.02);
    assert.ok(Math.abs(ground(0, 4) + 0.09) < 0.02);
    // the verge ends 4 m beyond the paved 3.8; the lattice's nodes are on the 4 m grid
    for (const z of [12, 16, -12, -16]) assert.ok(Math.abs(ground(0, z) - (-0.09 + (sign * (Math.abs(z) - 7.8)) / 1.5)) < 0.02, `${raw} at ${z}: ${ground(0, z)}`);
    assert.equal(ground(0, 20), raw);
  }
});

test('a bank is not thrown over buildings, water and the like, or over a path, and reaches 20 m at most', () => {
  const h = handNet('straight', { stage: 'profiles' }), grid = { ...h.grid, at: () => -9 };
  const plainly = shape({ ...h, grid }).lattice;
  const near = (x, z) => x >= -10 && x <= 10 && z >= 18 && z <= 24;
  const ring = [-4, 20, 4, 20, 4, 22, -4, 22];
  for (const opts of [{ buildings: [{ id: 'w1', rings: [ring] }] }, { keep: [ring] }]) {
    const { lattice } = shape({ ...h, grid }, opts);
    for (const n of nodesOf(grid)) if (near(n.x, n.z) && n.x >= -4 && n.x <= 4 && n.z <= 20) assert.equal(lattice[n.k], -900, `${n.x}, ${n.z}`);
    assert.equal(groundOf(grid, lattice)(40, 20), groundOf(grid, plainly)(40, 20), 'away from it the bank is whole');
  }
  h.net.paths = [{ id: 1, pts: [-20, 16, 20, 16] }];
  assert.equal(groundOf(grid, shape({ ...h, grid }).lattice)(0, 16), -9);
  for (const n of nodesOf(grid)) if (Math.abs(n.z) > 3.8 + 4 + 20) assert.ok(!moved(grid, plainly, n), `${n.x}, ${n.z}`);
});

test('no ground over a junction polygon that reaches past its roads', () => {
  const h = handNet('cross', { stage: 'profiles' });
  for (const p of polysOf(h.junctions)) p.y = p.y.map(() => -0.8);
  const { lattice } = shape(h), ground = groundOf(h.grid, lattice);
  for (const [x, y, z] of pavedPoints({ net: { edges: [] }, junctions: h.junctions, walks: [] })) assert.ok(ground(x, z) < y);
});

test('the lower of two covering roads wins', () => {
  const h = handNet('straight', { stage: 'profiles' });
  const [e] = h.net.edges;
  const other = { ...e, id: 1, line: makeLine([0, 0, 0], [-40, 0, 40], [-1, -1, -1], [3, 3, 3], [3, 3, 3]) };
  h.net.edges.push(other);
  const { lattice } = shape(h);
  assert.ok(Math.abs(groundOf(h.grid, lattice)(0, 0) + 1.09) < 0.02);
});

test('a road that carries on up a hill does not pull the ground down past its joint', () => {
  const piece = (id, x0, x1) => {
    const xs = [], zs = [];
    for (let x = x0; x <= x1; x += 2) { xs.push(x); zs.push(0); }
    const w = xs.map(() => 3.6);
    return { id, flags: 0, trim: [0, 0], lot: [], line: makeLine(xs, zs, xs.map((x) => 0.2 * x), w, w) };
  };
  const net = { edges: [piece(0, -40, 0), piece(1, 0, 40)] };
  const grid = { at: () => 0, bounds: { minX: -64, minZ: -64, maxX: 64, maxZ: 64 } };
  const { lattice } = shapeGround(net, { list: [] }, [], grid, { protect: [], plain: [] });
  assert.ok(Math.abs(groundOf(grid, lattice)(4, 0) - 0.71) < 0.05);
});

test('ground covers a joined parking width', () => {
  const h = handNet('straight', { stage: 'profiles' });
  const [e] = h.net.edges;
  e.line.hr.fill(9);
  const { lattice } = shape({ ...h, grid: { ...h.grid, at: () => 2 } }), ground = groundOf(h.grid, lattice);
  assert.ok(Math.abs(ground(0, 12) + 0.09) < 0.02); // within 9 + 4 m on the parking side
  assert.ok(ground(0, -12) > 0);                   // past 3.8 + 4 m on the other
});

test('where the natural ground is near the road\'s height, nodes beyond the verge and its bank are untouched', () => {
  const h = handNet('straight', { stage: 'profiles' }), grid = { ...h.grid, at: (x, z) => 1 + 0.01 * x + 0.02 * z };
  const { lattice } = shape({ ...h, grid });
  for (const n of nodesOf(grid)) if (Math.abs(n.z) > 3.8 + 4 + 4 || Math.abs(n.x) > 60 + 3.8 + 4 + 4) assert.ok(!moved(grid, lattice, n), `${n.x}, ${n.z}`);
});

test('protected nodes are untouched, and plain ground moves only close to a road', () => {
  const h = handNet('straight', { stage: 'profiles' }), grid = { ...h.grid, at: () => 2 };
  const ring = [-30, 6, 30, 6, 30, 40, -30, 40];
  const kept = shape({ ...h, grid }, { protect: [{ ring, pad: 10 }] }).lattice;
  for (const n of nodesOf(grid)) if (n.x >= -30 && n.x <= 30 && n.z >= -4 && n.z <= 40) assert.ok(!moved(grid, kept, n), `${n.x}, ${n.z}`);
  assert.ok(Math.abs(groundOf(grid, kept)(0, -8) - (-0.09 + 0.2 / 1.5)) < 0.02);
  const whole = [-60, -40, 60, -40, 60, 40, -60, 40];
  const lawn = shape({ ...h, grid }, { plain: [whole] }).lattice;
  for (const n of nodesOf(grid)) if (Math.abs(n.x) < 60 && Math.abs(n.z) < 40 && Math.abs(n.z) > 3.8 + 1) assert.ok(!moved(grid, lawn, n), `${n.x}, ${n.z}`);
  assert.ok(Math.abs(groundOf(grid, lawn)(0, 0) + 0.09) < 0.02);
});

test('a raise is capped, a cut is not, and both long moves are told', () => {
  const h = handNet('straight', { stage: 'profiles' });
  const low = shape({ ...h, grid: { ...h.grid, at: () => -20 } });
  assert.equal(groundOf(h.grid, low.lattice)(0, 0), -8);
  assert.ok(low.report.capped.some((c) => c.x === 0 && c.z === 0 && Math.abs(c.wanted - 19.91) < 0.01));
  const high = shape({ ...h, grid: { ...h.grid, at: () => 10 } });
  assert.ok(Math.abs(groundOf(h.grid, high.lattice)(0, 0) + 0.09) < 0.02);
  assert.ok(high.moved.some((m) => m.x === 0 && m.z === 0 && Math.abs(m.by + 10.09) < 0.01));
  // beside a building no bank is thrown up: the ground there goes up 3 m at most
  const held = shape({ ...h, grid: { ...h.grid, at: () => -10 } }, { keep: [[-60, -20, 60, -20, 60, 20, -60, 20]] });
  assert.equal(groundOf(h.grid, held.lattice)(0, 0), -7);
});

test('ground under a bridge stays', () => {
  const h = handNet('bridge', { stage: 'profiles' }), { lattice } = shape(h);
  // under the deck, away from the street below and from the two approaches
  for (const n of nodesOf(h.grid)) if (Math.abs(n.x) === 16 && Math.abs(n.z) >= 16) assert.ok(!moved(h.grid, lattice, n));
  const ground = groundOf(h.grid, lattice);
  assert.ok(ground(0, 0) < -0.05 && ground(6, 0) < 1, 'the cut under the deck is not filled to the deck');
});

test('a car park stretch does not shape the ground', () => {
  const h = handNet('carpark', { stage: 'junctions' }), grid = { ...h.grid, at: () => 2 };
  const { lattice } = shape({ ...h, grid });
  for (const n of nodesOf(grid)) if (n.z <= -24 && Math.abs(n.x) < 8) assert.ok(!moved(grid, lattice, n), `${n.x}, ${n.z}`);
});

test('a road cut back at a junction inside a car park, which has no polygon there, does not shape the ground either', () => {
  const h = handNet('carpark', { stage: 'walks' }), grid = { ...h.grid, at: () => 2 };
  for (const e of h.net.edges) e.lot = [[0, e.line.s[e.line.n - 1]]];
  for (const j of h.junctions.list) j.polys = [];
  const { lattice } = shape({ ...h, grid });
  for (const n of nodesOf(grid)) assert.ok(!moved(grid, lattice, n), `${n.x}, ${n.z}`);
});

test('every free edge of a road and junction has a skirt that meets the ground', () => {
  const h = handNet('cross', { slope: 0.1, stage: 'walks' }), { lattice } = shape(h), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  for (const e of h.net.edges) {
    assert.ok(e.skirt.length > 2);
    for (const [s, wl, , wr] of e.skirt) if (s > e.trim[0] + 1 && s < e.line.s[e.line.n - 1] - e.trim[1] - 1) assert.ok(wl >= 0.5 && wr >= 0.5, `edge ${e.id} at ${s}`);
  }
  const [poly] = polysOf(h.junctions);
  assert.equal(poly.skirt.length, poly.free.length);
  assert.ok(worstFoot(skirtQuads(h), ground) <= 0.02);
});

test('a skirt stops against a walk, and the back of the walk meets the ground', () => {
  const h = handNet('walk', { stage: 'walks' }), grid = { ...h.grid, at: () => -1.5 };
  const { lattice } = shape({ ...h, grid }), ground = groundOf(grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  const [e] = h.net.edges, [w] = h.walks;
  for (const [, wl, , wr] of e.skirt) { assert.ok(wl >= 0.5); assert.equal(wr, 0); }
  assert.ok(w.skirt.length > 2);
  for (const [, width, foot] of w.skirt) { assert.ok(width >= 0.5 && width <= 4); assert.ok(foot < 0); }
  assert.ok(worstFoot(skirtQuads(h), ground) <= 0.02);
});

test('a skirt is as wide as its drop, at least 0.5 m, and stops where a neighbour begins', () => {
  const h = handNet('straight', { stage: 'profiles' }), { lattice } = shape(h);
  skirts(h.net, h.junctions, h.walks, lattice);
  for (const [, wl, yl] of h.net.edges[0].skirt) { assert.equal(wl, 0.5); assert.ok(Math.abs(yl + 0.12) < 0.011); }
  // a second road touching the right side from x = 0 on
  const [e] = h.net.edges;
  h.net.edges.push({ ...e, id: 1, line: makeLine([0, 30, 60], [7.6, 7.6, 7.6], [0, 0, 0], [3.8, 3.8, 3.8], [3.8, 3.8, 3.8]) });
  skirts(h.net, h.junctions, h.walks, shape(h).lattice);
  const right = (s) => edgeSkirts(e, 0, 120).filter((q) => q.p[3][2] > 0 && q.s[0] <= s && q.s[1] >= s);
  assert.equal(right(30.3).length, 1);
  assert.equal(right(90.3).length, 0);
  assert.equal(right(60.5).length, 0);
});

test('no skirt on a deck or in a car park', () => {
  const b = handNet('bridge', { stage: 'walks' });
  skirts(b.net, b.junctions, b.walks, shape(b).lattice);
  assert.deepEqual(b.net.edges[2].skirt, []);
  const c = handNet('carpark', { stage: 'walks' });
  skirts(c.net, c.junctions, c.walks, shape(c).lattice);
  // the car park is the first 44 m of the aisle: only the bit between it and the street may have one
  for (const [s] of c.net.edges[2].skirt) assert.ok(s >= 44);
});

test('the record keeps both promises within its own rounding', () => {
  const h = randomNet(SEEDS[3]), { lattice } = shape(h), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  let worst = -Infinity, poke = -Infinity;
  for (const [key, r] of roadTiles(netToRoads(h.net, h.junctions, h.walks))) {
    const decoded = decodeRoads(r, ...key.split('_').map(Number));
    const surface = roadSurface(decoded);
    const { minX, minZ, maxX, maxZ } = surface.box;
    for (let x = Math.max(minX, -90); x < Math.min(maxX, 90); x += 0.53) {
      for (let z = Math.max(minZ, -90); z < Math.min(maxZ, 90); z += 0.53) {
        const at = surface.at(x, z);
        if (at && at.kind !== 'skirt') poke = Math.max(poke, ground(x, z) - at.h);
      }
    }
    const quads = [
      ...decoded.polys.flatMap((p) => polySkirts(p)),
      ...decoded.edges.flatMap((e) => edgeRuns(e).flatMap(([from, to]) => edgeSkirts(e, from, to))),
      ...decoded.walks.flatMap((w) => walkSkirts(w, w.line.s[0], w.line.s[w.line.n - 1])),
    ].filter((q) => q.p.every(([x, , z]) => Math.abs(x) < 90 && Math.abs(z) < 90));
    worst = Math.max(worst, worstFoot(quads, ground));
  }
  assert.ok(poke < 0, `ground ${poke} over the record's surface`);
  assert.ok(worst <= 0.03, `${worst}`);
});

test('the ground is not shaped to a junction that is a deck', () => {
  // a deck junction a metre under flat ground: only the ground over it gives way
  const poly = { id: 0, c: 0, p: [-8, -8, -8, 8, 8, 8, 8, -8], y: [-1, -1, -1, -1], t: [0, 1, 2, 0, 2, 3], free: [], skirt: [] };
  const net = { edges: [], nodes: new Map(), paths: [] }, grid = { at: () => 0, bounds: { minX: -48, minZ: -48, maxX: 48, maxZ: 48 } };
  const height = (deck) => {
    const { lattice } = shapeGround(net, { list: [{ id: 0, arms: [], polys: [{ ...poly, deck }] }] }, [], grid, {});
    return latticeHeight(lattice, lattice.nx, 4, 60, 48, lattice.nz); // 4 m east of the ring
  };
  assert.ok(height(false) < -1, 'a junction on land pulls the ground round it down');
  assert.equal(height(true), 0);
});

test('a road comes up to the car park it runs into, with no step at the edge', () => {
  const h = handNet('carpark', { stage: 'walks' });
  h.net.edges[2].lot = [[0, 20]]; // the aisle is part of the car park as far as z = -30
  const ground = groundOf(h.grid, shape(h).lattice);
  for (const x of [-2.5, 0, 2.5]) {
    assert.ok(-ground(x, -30) <= 0.09, `at the edge the ground is ${-ground(x, -30)} m under the road`);
    assert.ok(Math.abs(ground(x, -18) + 0.1) < 0.02, 'and 0.1 m under it further on');
  }
});

test('no skirt where another road lies a short way off at about the same height', () => {
  const h = handNet('straight', { stage: 'profiles' });
  const [e] = h.net.edges; // 3.8 m a side
  // a second road on the right, 0.3 m of ground between the two
  h.net.edges.push({ ...e, id: 1, line: makeLine([-60, 0, 60], [7.9, 7.9, 7.9], [0, 0, 0], [3.8, 3.8, 3.8], [3.8, 3.8, 3.8]) });
  skirts(h.net, h.junctions, h.walks, shape(h).lattice);
  for (const [s, wl, , wr] of e.skirt) if (s > 1 && s < 119) assert.ok(wl > 0 && wr === 0, `at ${s}: ${wl}, ${wr}`);
  for (const [s, wl, , wr] of h.net.edges[1].skirt) if (s > 1 && s < 119) assert.ok(wl === 0 && wr > 0, `at ${s}: ${wl}, ${wr}`);
});

test('beside plain ground the ground beyond a road\'s reach keeps its height', () => {
  const h = handNet('straight', { stage: 'profiles' }), grid = { ...h.grid, at: () => 2 };
  const free = shape({ ...h, grid }).lattice;
  const beside = shape({ ...h, grid }, { plain: [[-60, 12, 60, 12, 60, 60, -60, 60]] }).lattice;
  const far = nodesOf(grid).filter((n) => Math.abs(n.x) < 40 && n.z === 8);
  assert.ok(far.some((n) => moved(grid, free, n)), 'without plain ground the bank is eased');
  for (const n of far) assert.ok(!moved(grid, beside, n), `${n.x}, ${n.z}`);
});

test('no skirt lies over a road a little lower beside it: a road that is a full step down leaves the skirt as the way up', () => {
  const h = handNet('straight', { stage: 'profiles' });
  const [e] = h.net.edges; // 3.8 m a side
  h.net.edges.push({ ...e, id: 1, line: makeLine([-60, 0, 60], [7.9, 7.9, 7.9], [-0.4, -0.4, -0.4], [3.8, 3.8, 3.8], [3.8, 3.8, 3.8]) });
  skirts(h.net, h.junctions, h.walks, shape(h).lattice);
  for (const [s, , , wr] of e.skirt) if (s > 1 && s < 119) assert.equal(wr, 0, `at ${s}`);
});

test('where an edge drops further than a skirt is wide, the ground lies behind the face', () => {
  const h = handNet('straight', { stage: 'profiles' });
  h.grid = { ...h.grid, at: (x, z) => (z > 3.9 ? -9 : 0) };
  // something beside the road that no bank may be thrown over
  const { lattice } = shape(h, { keep: [[-60, 6, 180, 6, 180, 20, -60, 20]] }), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  const e = h.net.edges[0];
  const walls = edgeSkirts({ ...e, ends: [0, 120] }, 1, 119).filter((q) => q.p[0][1] - q.p[3][1] > 2);
  assert.ok(walls.length > 10);
  for (const { p: [a, b, c, d] } of walls) {
    for (let t = 0; t <= 1; t += 0.25) {
      for (let u = 0.1; u < 0.8; u += 0.1) {
        const at = (k) => (a[k] + (b[k] - a[k]) * t) * (1 - u) + (d[k] + (c[k] - d[k]) * t) * u;
        assert.ok(ground(at(0), at(2)) <= at(1) + 0.02, `ground ${ground(at(0), at(2))} through the face at ${at(0)}, ${at(2)}, ${at(1)}`);
      }
    }
  }
});

test('a road on a bank holds the ground up to the end of the bridge it leads to', () => {
  // the land is cut away from a little before the bridge's end, which stands on the node at x = 0
  const grid = { at: (x) => (x < -6 ? 0 : -8), bounds: { minX: -96, minZ: -96, maxX: 96, maxZ: 96 } };
  const road = (id, x0, x1, flags, a, b) => {
    const xs = [], zs = [], ys = [], w = [];
    for (let x = x0; x <= x1; x += 2) { xs.push(x); zs.push(0); ys.push(0); w.push(4); }
    return { id, way: id, a, b, cls: 6, flags, lanes: [1, 1], nom: 4, line: makeLine(xs, zs, ys, w, w), trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [] };
  };
  const edges = [road(0, -60, 0, 0, 1, 2), road(1, 0, 40, FLAG.BRIDGE, 2, 3)];
  const net = { edges, nodes: new Map(), paths: [] };
  const { lattice } = shape({ net, junctions: { list: [] }, walks: [], grid });
  const ground = groundOf(grid, lattice);
  for (let x = -6; x <= -0.5; x += 0.5) {
    for (const z of [-4.3, 4.3]) assert.ok(ground(x, z) > -0.45, `a drop of ${-ground(x, z)} m beside the road at ${x}`);
  }
});

test('where no bank fits and the ground is rough, the foot of the face is buried all along', () => {
  const h = handNet('straight', { stage: 'profiles' });
  // rough ground well below the road, and nowhere to throw a bank
  h.grid = { ...h.grid, at: (x, z) => -8 + 1.5 * Math.sin(x * 0.9) + Math.cos(x * 0.37 + z) };
  const { lattice } = shape(h, { keep: [[-70, -40, 190, -40, 190, 40, -70, 40]] }), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  const inside = h.net.edges[0].skirt.filter(([s]) => s > 6 && s < 114);
  assert.ok(inside.length > 40);
  assert.ok(worstFoot(skirtQuads(h), ground) <= 0.02);
});

// The carpark's aisle climbs from the street, at 0, to a lot that lies `lotY` up: the apron takes it up. `street` is the
// ground on the street's side.
function raisedLot(lotY, lot = [0, 44]) {
  const h = handNet('carpark', { stage: 'walks' });
  h.net.paved = { at: (x, z) => z < lot[1] - 50 };
  const up = (z) => lotY * Math.min(Math.max((-z - 2) / 3.6, 0), 1);
  const [, , aisle] = h.net.edges;
  aisle.lot = [lot];
  for (let i = 0; i < aisle.line.n; i++) aisle.line.y[i] = up(aisle.line.z[i]);
  for (const p of polysOf(h.junctions)) p.y = p.y.map((_, v) => up(p.p[2 * v + 1]));
  return { ...h, grid: { ...h.grid, at: (x, z) => up(z) } };
}
// The worst step between the asphalt and the painted lot, walking north across the line z = at.
function mouthStep(h, at) {
  const { lattice } = shape(h), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  slopeToLots(h.net, h.junctions, h.walks, lattice);
  const surface = roadSurface(netToRoads(h.net, h.junctions, h.walks));
  let worst = 0;
  for (let x = -2.5; x <= 2.5; x += 0.25) {
    let was = null;
    for (let z = at + 0.5; z >= at - 1.5; z -= 0.02) {
      const y = Math.max(ground(x, z), surface.heightAt(x, z));
      if (was !== null) worst = Math.max(worst, Math.abs(y - was));
      was = y;
    }
  }
  return worst;
}

test('a junction apron that ends at a car park meets it with no step to speak of', () => {
  // the aisle's ribbon is all car park: its mouth, at z = -5.6, is the edge of the asphalt
  const h = raisedLot(0.6, [0, 44.4]);
  const step = mouthStep(h, -5.6);
  assert.ok(step <= 0.06, `${step}`);
});

test('a ribbon that ends at a car park meets it with no step over 3 cm', () => {
  const h = raisedLot(0.6, [0, 30]); // the aisle's asphalt ends at z = -20
  assert.ok(mouthStep(h, -20) <= 0.03, `${mouthStep(h, -20)}`);
});

test('a slope closes the mouth of an apron that the ground cannot come up to', () => {
  const h = raisedLot(0, [0, 44.4]);
  for (const p of polysOf(h.junctions)) p.y = p.y.map(() => 0.4);
  // protected ground, which never moves
  const protect = [{ ring: [-10, -16, -10, -6, 10, -6, 10, -16], pad: 2 }];
  const { lattice } = shape(h, { protect }), ground = groundOf(h.grid, lattice);
  skirts(h.net, h.junctions, h.walks, lattice);
  assert.equal(slopeToLots(h.net, h.junctions, h.walks, lattice), 1);
  const surface = roadSurface(netToRoads(h.net, h.junctions, h.walks));
  let was = null;
  for (let z = -5; z >= -7; z -= 0.02) {
    const y = Math.max(ground(0, z), surface.heightAt(0, z));
    if (was !== null) assert.ok(Math.abs(y - was) <= 0.06, `a step of ${was - y} at z ${z}`);
    was = y;
  }
});

test('a junction near by does not pull the ground from under a road that stands higher', () => {
  const line = makeLine([-30, 0, 30], [0, 0, 0], [0, 0, 0], [3, 3, 3], [3, 3, 3]);
  const net = { edges: [{ id: 0, way: 1, a: 1, b: 2, cls: 8, flags: 0, lanes: [1, 1], nom: 3, line, trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [] }], nodes: new Map(), paths: [] };
  // an apron a metre under it, 4 m off its centre line
  const poly = { id: 0, c: 0, p: [-6, 4, -6, 9, 6, 9, 6, 4], y: [-1, -1, -1, -1], t: [0, 1, 2, 0, 2, 3], free: [], skirt: [] };
  const grid = { at: () => 0, bounds: { minX: -48, minZ: -48, maxX: 48, maxZ: 48 } };
  const { lattice } = shapeGround(net, { list: [{ id: 0, kind: 'area', nodes: [], arms: [], polys: [poly] }] }, [], grid, {});
  const ground = groundOf(grid, lattice);
  assert.ok(ground(0, -2) > -0.1, `${ground(0, -2)}`);
});

test('a skirt does not lower what the rim has set, however far it drops', () => {
  const h = handNet('straight', { stage: 'profiles' });
  h.grid = { ...h.grid, at: (x, z) => (z > 3.9 ? -9 : 0) };
  const keep = [[-60, 6, 180, 6, 180, 20, -60, 20]];
  const free = shape(h, { keep }).lattice, lattice = shape(h, { keep }).lattice;
  // ground standing under the face of the wall, as the rim may leave it beside plain land
  for (const l of [free, lattice]) for (const n of nodesOf(h.grid)) if (n.z === 4 || n.z === 8) l[n.k] = n.z === 4 ? -9 : -700;
  const before = lattice.slice();
  lattice.held = new Set(before.keys());
  skirts(h.net, h.junctions, h.walks, free);
  assert.ok(free.some((v, k) => v < before[k]), 'the wall takes the ground down behind it');
  skirts(h.net, h.junctions, h.walks, lattice);
  assert.deepEqual([...lattice], [...before]);
});
