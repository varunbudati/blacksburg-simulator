// The roads inside the bake: what leaves the paths, what the shaped ground moves, and what the checks count.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutLine, gridGround, roadInput, roadReport, shapeRoads } from '../../tools/lib/roads/input.mjs';
import { buildRoads } from '../../tools/lib/roads/index.mjs';
import { coverRoads, measureRoads } from '../../tools/lib/roads/check.mjs';
import { footing, latticeGround, mapPaths } from '../../tools/lib/world.mjs';
import { farHeights } from '../../tools/lib/far.mjs';
import { emitTiles } from '../../tools/lib/tiles.mjs';
import { assembleTrees } from '../../tools/lib/treelist.mjs';
import { G, config } from '../../tools/lib/terrain.mjs';
import { decodeRoads, netToRoads, offsetPoint, roadPaths, roadSurface, sample, walkSection } from '../../src/shared/road.js';
import { pointInRing, ringCentroid } from '../../src/shared/poly.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { handRoads, roadCut } from './hand-roads.js';

const cuts = new Map();
function built(name) {
  if (!cuts.has(name)) { const cut = roadCut(name); cuts.set(name, { cut, out: buildRoads(cut), roads: shapeRoads(cut) }); }
  return cuts.get(name);
}
const groundOf = ({ lattice: L }) => (x, z) => latticeHeight(L, L.nx, 4, x - L.minX, z - L.minZ, L.nz);
const flatOf = (cut) => (w) => w.nodes.flatMap((id) => (cut.nodes.has(id) ? [cut.nodes.get(id).x, cut.nodes.get(id).z] : []));
const lengthOf = (list) => list.reduce((sum, { pts }) => {
  for (let i = 0; i + 3 < pts.length; i += 2) sum += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
  return sum;
}, 0);
const decodeAll = (tiles) => {
  const all = { edges: [], polys: [], walks: [] };
  for (const [key, r] of tiles) {
    const d = decodeRoads(r, ...key.split('_').map(Number));
    for (const part of Object.keys(all)) all[part].push(...d[part]);
  }
  return all;
};

test('the build is handed the tagged nodes, the restrictions and the protected ground', () => {
  const extra = { elements: [{ type: 'node', id: 7, lat: 2, lon: 3, tags: { highway: 'crossing' } }, { type: 'relation', id: 8, members: [] }] };
  const input = roadInput({
    ways: [{ id: 1, nodes: [7], tags: { highway: 'service' } }, { id: 2, nodes: [7], tags: { building: 'yes' } }], nodes: new Map(), extra,
    toWorld: (lat, lon) => [lon * 10, lat * 10], buildings: [{ id: 'r1', name: 'Burruss Hall', rings: [[0, 0, 9, 0, 9, 9]] }], areas: [],
  });
  assert.deepEqual(input.ways.map((w) => w.id), [1]);
  assert.deepEqual(input.nodes.get(7), { x: 30, z: 20 });
  assert.equal(input.tagged.get(7).highway, 'crossing');
  assert.equal(input.restrictions.length, 1);
  assert.deepEqual(input.protect.map((p) => p.pad), [10, 4]);
  assert.deepEqual(input.protect[0].ring, [0, 0, 9, 0, 9, 9]);
});

test('the report says how far the map\'s edge was brought down onto the plain land', () => {
  const report = { edges: 0, km: 0, walkKm: 0, junctions: { mouth: 0, area: 0, plain: 0 }, folds: 0, restrictionsSkipped: 0 };
  for (const list of ['fallbacks', 'overlaps', 'under', 'clearance', 'clamped', 'moved', 'capped', 'poke', 'steepSkirts']) report[list] = [];
  assert.ok(roadReport({ ...report, rim: { lowered: 12, most: 3.456 } }).includes('nodes lowered at the edge beside plain land: 12, by 3.5 m at most'));
  assert.ok(!roadReport({ ...report, rim: null }).some((line) => /plain land/.test(line)));
});

test('no road or walk is made of a way that lies wholly on a plain lawn', () => {
  const nodes = new Map([[1, { x: 2, z: 2 }], [2, { x: 8, z: 8 }], [3, { x: 30, z: 8 }]]);
  const way = (id, ids) => ({ id, nodes: ids, tags: { highway: 'footway' } });
  const input = roadInput({ ways: [way(1, [1, 2]), way(2, [2, 3])], nodes, extra: { elements: [] }, buildings: [], areas: [], plain: [[0, 0, 10, 0, 10, 10, 0, 10]] });
  assert.deepEqual(input.ways.map((w) => w.id), [2]);
});

test('the ground grid is read between its samples, above the origin', () => {
  const g = gridGround(Float32Array.of(10, 12, 14, 16), { minX: 0, minZ: 0, maxX: 2, maxZ: 2, width: 2, height: 2 }, 10);
  assert.equal(g.at(1, 1), 3);
  assert.ok(Math.abs(g.at(2, 0) - 2) < 1e-4);
});

test('a line is cut by the stretches that became walks', () => {
  assert.deepEqual(cutLine([0, 0, 10, 0, 20, 0], [[4, 12]]), [[0, 0, 4, 0], [12, 0, 20, 0]]);
  assert.deepEqual(cutLine([0, 0, 10, 0], [[0, 9.5]]), []);
});

test('a road way is in r and not in p, and a cut walk leaves the rest in p', () => {
  const { cut, roads } = built('college-main');
  const flat = flatOf(cut);
  const { paths, whole } = mapPaths(cut.ways, flat, roads.used, []);
  assert.ok(![...paths, ...whole].some((p) => p.k === 'road'));
  assert.ok([...roads.tiles.values()].some((r) => roadPaths(r).some((p) => p.k === 'road')));
  const walked = cut.ways.filter((w) => roads.used.has(w.id) && w.tags.highway === 'footway' && !w.tags.footway);
  const all = cut.ways.filter((w) => roads.used.has(w.id));
  assert.ok(all.length > 0);
  const of = (list, ways) => list.filter((p) => ways.some((w) => `w${w.id}` === p.id));
  assert.ok(lengthOf(of(paths, all)) < lengthOf(of(whole, all)) - 20);
  for (const w of walked) assert.ok(lengthOf(of(paths, [w])) <= lengthOf(of(whole, [w])) + 0.1);
});

test('building bases come from the shaped lattice', () => {
  const rect = { minX: 0, minZ: 0, maxX: 16, maxZ: 16 };
  const cm = new Int16Array(25);
  cm.fill(100);
  const ring = [2, 2, 6, 2, 6, 6, 2, 6];
  assert.deepEqual(footing(latticeGround(cm, rect, 4), ring), { y: 1, y0: 1, top: 1 });
  cm.fill(80);
  assert.equal(footing(latticeGround(cm, rect, 4), ring).y, 0.8);
});

test('a wall reaches down to the lowest ground anywhere along its outline, not only at the sampled points', () => {
  const rect = { minX: 0, minZ: 0, maxX: 16, maxZ: 16 };
  const cm = new Int16Array(25).fill(100);
  cm[1 * 5 + 2] = 0; // one node low, at 8, 4: the outline passes it between two samples
  const at = latticeGround(cm, rect, 4);
  const outer = [2, 4, 14, 4, 14, 14, 2, 14];
  assert.equal(footing(at, outer).y0, 0);
  // a courtyard has walls of its own, and one crosses the slope of a triangle that no sample hits
  const hole = [7, 3, 7, 6, 9.5, 6, 9.5, 3];
  assert.ok(footing(at, [1, 9, 15, 9, 15, 15, 1, 15], [hole]).y0 < 0.3);
});

test('the tiles hold the shaped lattice and the roads, and far.bin equals the tile heights', () => {
  const step = config.nearStep, side = config.tileSize / step;
  const nx = (G.maxX - G.minX) / step + 1, nz = (G.maxZ - G.minZ) / step + 1;
  const lattice = new Int16Array(nx * nz);
  for (let i = 0; i < lattice.length; i++) lattice[i] = i % 3001;
  const r = { v: 1, e: [], j: [], w: [] };
  const { tiles } = emitTiles({ buildings: [], paths: [], areas: [], trees: [], lattice, roadTiles: new Map([['0_0', r]]) });
  const t = tiles.get('0_0');
  assert.equal(t.r, r);
  assert.equal(tiles.get('1_0').r, undefined);
  assert.equal(t.h.length, (side + 1) ** 2);
  const at = (x, z) => lattice[((z - G.minZ) / step) * nx + (x - G.minX) / step];
  assert.equal(t.h[0], at(0, 0));
  assert.equal(t.h[t.h.length - 1], at(config.tileSize, config.tileSize));
  const far = farHeights(null, new Float32Array(G.farNx * G.farNz), 0, config, lattice);
  const node = (x, z) => far.h[((z - far.z0) / config.farStep) * far.nx + (x - far.x0) / config.farStep];
  assert.equal(node(16, 32), at(16, 32));
  assert.equal(node(config.tileSize, 0), at(config.tileSize, 0));
});

test('no tree inside a road or a junction', () => {
  const { out, roads } = built('college-main');
  const edge = out.net.edges.reduce((a, b) => (b.line.s[b.line.n - 1] > a.line.s[a.line.n - 1] ? b : a));
  const q = sample(edge.line, edge.line.s[edge.line.n - 1] / 2);
  const inRoad = offsetPoint(q, q.hr * 0.8);
  const junction = out.junctions.list.find((j) => j.kind === 'area' && j.polys.length);
  const inJunction = ringCentroid(junction.polys[0].p);
  for (const [x, z] of [[q.x, q.z], inRoad, inJunction]) assert.ok(roads.onRoad(x, z), `${x}, ${z}`);
  const wood = { rings: [[512, -432, 712, -432, 712, -232, 512, -232]] };
  const { trees, stats } = assembleTrees({
    mapped: [{ x: q.x, z: q.z, kind: 0 }], woods: [wood], buildings: [], paths: roads.lines, taken: roads.onRoad,
    tileRange: { tx0: -4, tz0: -4, tx1: 4, tz1: 4 }, size: 256, cap: 1e6,
  });
  assert.equal(stats.droppedOnPaths, 1);
  assert.ok(trees.length > 100);
  assert.ok(!trees.some((t) => roads.onRoad(t.x, t.z)));
});

test('the graph has every edge a tile names', () => {
  const { roads } = built('college-main');
  const edges = roads.graph.e.length / 9;
  const named = decodeAll(roads.tiles).edges.map((e) => e.id);
  assert.ok(named.length > 0 && named.every((id) => id >= 0 && id < edges));
});

test('College and Main is one polygon', () => {
  const { out } = built('college-main');
  const here = out.junctions.list.filter((j) => {
    const names = j.arms.map((a) => a.edge.name);
    return names.includes('College Avenue') && names.includes('North Main Street');
  });
  assert.equal(here.length, 1);
  // and beside it only the pieces that pave the slivers its arms leave
  assert.equal(here[0].polys.filter((p) => !p.fill).length, 1);
});

test('Main Street stays on its ground where its two carriageways come together', () => {
  const { cut, out } = built('college-main');
  // The two part just above College Avenue and are made level with each other there. That must not tilt the rest of
  // either: the roads that carry on from them, and their own ends, lie on the ground.
  for (const way of [622422657, 622422660]) {
    for (const { line } of out.net.edges.filter((e) => e.way === way)) {
      for (let i = 0; i < line.n; i++) {
        const off = line.y[i] - cut.grid.at(line.x[i], line.z[i]);
        assert.ok(Math.abs(off) < 0.3, `${off.toFixed(2)} m off the ground at ${line.x[i].toFixed(0)},${line.z[i].toFixed(0)}`);
      }
    }
  }
});

test('no ground over the road or a junction', () => {
  for (const name of ['highland-circle', 'college-main', 'prices-fork-460']) {
    const { out } = built(name);
    const ground = groundOf(out), B = built(name).cut.grid.bounds;
    const inside = (x, z) => x > B.minX && x < B.maxX && z > B.minZ && z < B.maxZ;
    // a slope down to a car park lies between that and the road, and the car park may show through it a little
    const [slopes, others] = [true, false].map((is) => ({ list: out.junctions.list.filter((j) => (j.kind === 'slope') === is) }));
    const surface = roadSurface(netToRoads(out.net, others, [])), slope = roadSurface(netToRoads({ edges: [] }, slopes, []));
    let samples = 0;
    for (let z = B.minZ + 0.5; z < B.maxZ; z += 1) {
      for (let x = B.minX + 0.5; x < B.maxX; x += 1) {
        const hit = surface.at(x, z);
        if (inside(x, z) && !hit) assert.ok(!(ground(x, z) > slope.heightAt(x, z) + 0.05) || slope.heightAt(x, z) === -Infinity, `${name}: ground over a slope at ${x}, ${z}`);
        if (!hit || (hit.kind !== 'road' && hit.kind !== 'junction') || !inside(x, z)) continue;
        samples++;
        assert.ok(ground(x, z) <= hit.h, `${name}: ground ${(ground(x, z) - hit.h).toFixed(2)} m over the ${hit.kind} at ${x}, ${z}`);
      }
    }
    assert.ok(samples > 500, `${name}: ${samples} samples`);
  }
});

test('no step over 0.45 from the ground to a road or a walk', () => {
  // one place at College and Main, where Wilson Avenue meets the College Avenue Extension, is a few centimetres over
  const most = { 'college-main': 1, 'highland-circle': 0, 'prices-fork-460': 0 };
  for (const [name, road] of Object.entries(most)) {
    const { out, roads } = built(name);
    const B = built(name).cut.grid.bounds, ground = groundOf(out), tiles = new Map();
    for (const key of roads.tiles.keys()) {
      const [tx, tz] = key.split('_').map(Number);
      const h = new Int16Array(65 * 65);
      for (let j = 0; j < 65; j++) {
        for (let i = 0; i < 65; i++) {
          const x = tx * 256 + i * 4, z = tz * 256 + j * 4;
          h[j * 65 + i] = x >= B.minX && x <= B.maxX && z >= B.minZ && z <= B.maxZ ? Math.round(ground(x, z) * 100) : Math.round(built(name).cut.grid.at(x, z) * 100);
        }
      }
      tiles.set(key, h);
    }
    const found = measureRoads(decodeAll(roads.tiles), tiles, config);
    // (outside the cut the ground is not the roads')
    assert.deepEqual(found.polys.filter((p) => p.x > B.minX && p.x < B.maxX && p.z > B.minZ && p.z < B.maxZ), [], name);
    assert.ok(found.road.length <= road, `${name}: ${JSON.stringify(found.road)}`);
    assert.deepEqual([...found.walk, ...found.junction], [], name);
  }
});

test('the walk along the Main Street block is one continuous walk', () => {
  const { out } = built('college-main');
  const surface = roadSurface(netToRoads(out.net, out.junctions, out.walks));
  const main = out.walks.filter((w) => w.road === 1 && out.net.edges[w.edge].name === 'North Main Street');
  // from the south end of the block to College Avenue, piece by piece; a driveway or a mouth may break it
  const ends = main.map((w) => [walkSection(w, w.line.s[0]), walkSection(w, w.line.s[w.line.n - 1])])
    .filter(([a, b]) => Math.min(a.z, b.z) > -335 && Math.max(a.z, b.z) < -235)
    .map(([a, b]) => (a.z > b.z ? [a, b] : [b, a])).sort((p, q) => q[0].z - p[0].z);
  assert.ok(ends.length >= 3 && ends[0][0].z > -250 && ends[ends.length - 1][1].z < -320, JSON.stringify(ends.map(([a, b]) => [a.z, b.z])));
  for (let i = 1; i < ends.length; i++) {
    const a = ends[i - 1][1], b = ends[i][0], gap = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(gap < 12, `a break of ${gap.toFixed(1)} m at ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);
    for (let t = 0; t <= 1; t += 1 / Math.max(1, Math.ceil(gap))) {
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      assert.ok(gap < 1.5 || surface.at(x, z), `nothing to walk on at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('no grass between the kerb and a wall at College and Main', () => {
  const { out } = built('college-main');
  let walled = 0;
  for (const w of out.walks) {
    for (let s = w.line.s[0]; s <= w.line.s[w.line.n - 1]; s += 1) {
      const c = walkSection(w, s);
      // where a wall's paving begins or ends it runs in over a couple of metres: judged where the wall is beside all of them
      if (c.strip <= 0.3 || [-4, -3, -2, -1, 0, 1, 2, 3, 4].some((d) => walkSection(w, s + d / 2).pave <= 0.5)) continue;
      walled++;
      assert.ok(c.paved, `grass at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
    }
  }
  assert.ok(walled > 0);
});

test('no skirt inside a car park, and nothing of an aisle stands over its lot', () => {
  let inLots = 0;
  for (const name of ['college-main', 'drillfield-west-campus']) {
    const { out } = built(name);
    const ground = groundOf(out);
    const surface = roadSurface(netToRoads(out.net, out.junctions, []));
    for (const e of out.net.edges) {
      for (const [a, b] of e.lot) {
        for (let s = Math.max(a + 6, e.line.s[0]); s <= Math.min(b - 6, e.line.s[e.line.n - 1]); s += 2) {
          const q = sample(e.line, s), hit = surface.at(q.x, q.z);
          inLots++;
          if (!hit) continue;
          // another road may cross the lot; the aisle itself has no surface and no skirt
          assert.ok(hit.edge !== e.id, `${name}: surface on the aisle at ${q.x.toFixed(0)}, ${q.z.toFixed(0)}`);
          assert.ok(hit.kind !== 'skirt' || hit.h - ground(q.x, q.z) <= 0.03, `${name}: a skirt stands in the lot at ${q.x.toFixed(0)}, ${q.z.toFixed(0)}`);
        }
      }
    }
  }
  assert.ok(inLots > 100);
});

test('the check counts ground that comes through a junction', () => {
  const poly = { p: [0, 0, 0, 8, 8, 8, 8, 0], y: [0, 0, 0, 0], t: [0, 1, 2, 0, 2, 3], skirt: [] };
  const h = new Int16Array(65 * 65);
  const run = () => measureRoads({ edges: [], walks: [], polys: [poly] }, new Map([['0_0', h]]), config).polys.length;
  assert.equal(run(), 0);
  h.fill(20);
  assert.ok(run() > 30);
});

// flat ground, `cm` high, under the four tiles round the origin
const flat = (cm = 0) => new Map(['-1_-1', '0_-1', '-1_0', '0_0'].map((k) => [k, new Int16Array(65 * 65).fill(cm)]));
// the hand-made straight road, 120 m from x -60 to 60, as two records that meet at s 50
const halves = (first, second) => {
  const roads = handRoads('straight'), [e] = roads.edges;
  return { ...roads, edges: [{ ...e, o: [0, 50], ends: [0, 50], ...first }, { ...e, o: [50, 120], ends: [50, 120], ...second }] };
};

test('the check counts a stretch of road with nothing under it', () => {
  const run = (roads) => measureRoads(roads, flat(-20), config);
  assert.deepEqual(run(halves()).bare, []);
  assert.deepEqual(run(halves({}, { ends: [50.8, 120] })).bare, []); // a metre or less is let be
  const [hole, ...more] = run(halves({}, { ends: [52, 120] })).bare;
  assert.equal(more.length, 0);
  assert.ok(hole.by > 1.5 && hole.by < 2.5 && Math.abs(hole.x + 9) < 1, JSON.stringify(hole));
});

test('the check counts a step along the road', () => {
  const [e] = handRoads('straight').edges, raised = { ...e.line, y: e.line.y.map((y) => y + 0.3) };
  const found = measureRoads(halves({}, { line: raised }), flat(-20), config);
  assert.equal(found.roadSteps.length, 1, JSON.stringify(found.roadSteps));
  assert.ok(Math.abs(found.roadSteps[0].by - 0.3) < 0.01 && Math.abs(found.roadSteps[0].x + 10) < 1);
  assert.deepEqual(found.lotSteps, []);
});

test('the check counts a step where a street ends at a car park', () => {
  const run = (cm) => measureRoads(handRoads('carpark'), flat(cm), config);
  assert.deepEqual([...run(0).lotSteps, ...run(0).bare], []);
  const found = run(-40); // the car park is its ground, here 0.4 under the street
  assert.equal(found.lotSteps.length, 1, JSON.stringify(found.lotSteps));
  assert.ok(Math.abs(found.lotSteps[0].z + 6) < 1 && found.lotSteps[0].by > 0.35);
  assert.deepEqual([...found.roadSteps, ...found.bare], []);
});

test('the check counts a step off a junction that has no skirt', () => {
  const poly = { p: [0, 0, 0, 8, 8, 8, 8, 0], y: [1, 1, 1, 1], t: [0, 1, 2, 0, 2, 3], skirt: [] };
  const run = (over) => measureRoads({ edges: [], walks: [], polys: [{ ...poly, ...over }] }, flat(), config).junction.length;
  assert.equal(run(), 16); // four sides of 8 m, a sample every 2 m
  assert.equal(run({ y: [0, 0, 0, 0] }), 0);
  assert.equal(run({ deck: true }), 0); // a bridge has parapets there
});

test('the check finds an edge of the graph that the records leave out', () => {
  const keys = new Set(flat().keys());
  const graph = { n: [-600, 0, 0, 0, 600, 0, 0, 0], e: [0, 1, 1200, 4, 0, 1, 1, 25, 38] };
  const run = (roads, here = keys) => coverRoads(roads, graph, here, 256);
  assert.deepEqual(run(halves()), []);
  assert.equal(run({ edges: [] })[0].by, 120);
  for (const damaged of [halves({}, { o: [60, 120] }), halves({}, { o: [50, 100] }), halves({ o: [20, 50] })]) assert.equal(run(damaged).length, 1);
  // east of x 0 is not baked: the record stops at the area's edge, and may
  const west = new Set(['-1_-1', '-1_0']);
  assert.deepEqual(run(halves({}, { o: [50, 60] }), west), []);
  assert.equal(run(halves({}, { o: [50, 50] }), west).length, 1);
});

// -- compare-data ----------------------------------------------------------------------------

const folder = mkdtempSync(join(tmpdir(), 'bs-compare-'));
after(() => rmSync(folder, { recursive: true, force: true }));

// A data folder of one tile with flat ground, `change`d heights and no roads but what `r` says.
function data(name, change = () => {}, r) {
  const dir = join(folder, name);
  mkdirSync(join(dir, 't'), { recursive: true });
  const h = new Int16Array(65 * 65);
  change(h);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ originElevM: 600, tiles: { '3_3': {} } }));
  writeFileSync(join(dir, 't/3_3.h.bin'), new Uint8Array(h.buffer));
  writeFileSync(join(dir, 't/3_3.json'), JSON.stringify({ v: 1, b: [], p: [], a: [], t: [], ...(r ? { r } : {}) }));
  return dir;
}
const compare = (a, b) => spawnSync(process.execPath, [fileURLToPath(new URL('../../tools/compare-data.mjs', import.meta.url)), a, b], { encoding: 'utf8' });
const node = (x, z) => z / 4 * 65 + x / 4;

test('compare-data fails on a node moved far from any road, and not on one beside a road', () => {
  // a road 100 m long across the middle of the tile
  const r = { v: 1, e: [{ i: 0, p: [500, 1280, 1000, 0], y: [0] }] };
  assert.ok(decodeRoads(r, 3, 3).edges.length === 1);
  const old = data('old');
  const beside = compare(old, data('beside', (h) => { h[node(100, 136)] = -20; }, r));
  assert.equal(beside.status, 0, beside.stderr);
  assert.match(beside.stdout, /1 nodes moved/);
  const far = compare(old, data('far', (h) => { h[node(100, 200)] = -20; }, r));
  assert.equal(far.status, 1, far.stdout);
  assert.match(far.stderr, /farther than their reach/);
});
