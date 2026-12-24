import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLASSES, FLAG, KERB, makeLine, sample, project, laneOffset, encodeRoads, decodeRoads, roadPaths, roadSurface, roadTiles, netToRoads, edgeRuns, cutByTile, thinSkirt, thinWidths, valueAt } from '../../src/shared/road.js';
import { handNet, handRoads, roadCut, STAGES } from './hand-roads.js';

const close = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const line = (pts, half = 3, s0 = 0) => makeLine(pts.map((p) => p[0]), pts.map((p) => p[1]), pts.map((p) => p[2] ?? 0), pts.map(() => half), pts.map(() => half), s0);
const edge = (l, more = {}) => ({ id: 0, s: l.s[0], o: [l.s[0], l.s[l.n - 1]], cls: 6, flags: 0, lanes: [1, 1], nom: 3, line: l, ...more });

test('sample follows the line and clamps at both ends', () => {
  const l = line([[0, 0, 1], [10, 0, 2], [10, 10, 2]], 3, 100);
  assert.deepEqual([...l.s], [100, 110, 120]);
  const q = sample(l, 105);
  close(q.x, 5); close(q.z, 0); close(q.y, 1.5); close(q.hl, 3);
  close(Math.hypot(q.tx, q.tz), 1);
  close(sample(l, 0).x, 0);
  close(sample(l, 999).z, 10);
  close(sample(l, 110).tx, Math.SQRT1_2);
  const ends = makeLine([0, 10], [0, 0], [0, 0], [3, 3], [3, 3], 0, 0.1, -0.1);
  close(sample(ends, 0).tz, Math.sin(0.1)); close(sample(ends, 10).tz, -Math.sin(0.1));
});

test('off is positive to the right', () => {
  // heading east, south is to the right
  const l = line([[0, 0], [10, 0]]);
  close(project(l, 4, 2).off, 2);
  close(project(l, 4, 2).s, 4);
  close(project(l, 4, -2).off, -2);
  close(project(l, 13, 4).s, 10);
  close(project(l, 13, 4).dist, 5);
});

test('forward lanes keep right and lane 0 is next to the divider', () => {
  const two = { lanes: [2, 2], nom: 6 };
  assert.deepEqual([laneOffset(two, 0, 1), laneOffset(two, 1, 1), laneOffset(two, 0, -1), laneOffset(two, 1, -1)], [1.5, 4.5, -1.5, -4.5]);
  const oneway = { lanes: [2, 0], nom: 3 };
  assert.deepEqual([laneOffset(oneway, 0, 1), laneOffset(oneway, 1, 1), laneOffset(oneway, 5, 1)], [-1.5, 1.5, 1.5]);
});

const sameEdge = (a, b) => {
  assert.equal(b.id, a.id); assert.equal(b.cls, a.cls); assert.equal(b.flags, a.flags);
  assert.deepEqual(b.lanes, a.lanes);
  close(b.nom, a.nom, 0.05);
  for (let s = a.line.s[0]; s <= a.line.s[a.line.n - 1]; s += 1.7) {
    const p = sample(a.line, s), q = project(b.line, p.x, p.z), r = sample(b.line, q.s);
    close(q.dist, 0, 0.2, 'plan'); close(r.y, p.y, 0.1, 'height'); close(r.hl, p.hl, 0.1, 'left'); close(r.hr, p.hr, 0.1, 'right');
  }
};

test('a record survives encode and decode within 0.1 m', () => {
  const pts = Array.from({ length: 40 }, (_, i) => { const t = i / 39; return [10 + 90 * t, 20 + 20 * Math.sin(t * 3), 5 + 3 * t * t]; });
  const l = line(pts), y = (s) => sample(l, s).y;
  const e = edge(l, {
    flags: FLAG.CENTRE, ends: [4, 90], parking: [[10, 30, 1]], gaps: [[50, 55]], lot: [[70, 80]],
    marks: [[52.5, 1, 0, 0]], piers: [20],
    // no skirt on the right until s 40, and a bank on the left that drops 1.2 at s 60
    skirt: [[0, 0.5, y(0) - 0.12, 0, y(0) - 0.12], [40, 0.5, y(40) - 0.12, 0, y(40) - 0.12], [40.1, 0.5, y(40.1) - 0.12, 0.5, y(40.1) - 0.12],
      [60, 1.2, y(60) - 1.2, 0.5, y(60) - 0.12]],
  });
  const tile = {
    edges: [e],
    polys: [{ id: 7, c: 1, p: [20, 20, 30, 20, 30, 10], y: [1, 2, 3], t: [0, 1, 2], skirt: [[0, 0.5, 0.8, 0.6, 1.8]] }],
    walks: [{
      o: [0, 30], c: 2, width: 1.8, flags: 1, road: 1, line: line([[10, 50, 1], [40, 50, 1.5]], 0.9),
      strip: [[0, 0.2, 1], [15, 1.5, 0]], pave: [[0, 0], [30, 2]], drops: [[10, 14]], skirt: [[0, 0.5, 0.63], [30, 0.5, 1.13]],
    }],
  };
  const r = JSON.parse(JSON.stringify(encodeRoads(tile, 0, 0)));
  assert.equal(r.v, 1);
  const back = decodeRoads(r, 0, 0);
  sameEdge(e, back.edges[0]);
  const b = back.edges[0];
  close(b.ends[0], 4, 0.01); close(b.ends[1], 90, 0.01); assert.deepEqual(b.parking, [[10, 30, 1]]); assert.deepEqual(b.gaps, [[50, 55]]);
  assert.deepEqual(b.lot, [[70, 80]]); assert.deepEqual(b.marks, [[52.5, 1, 0, 0]]); assert.deepEqual(b.piers, [20]);
  for (const [s, wl, yl, wr, yr] of e.skirt) {
    for (const [i, v, tol] of [[1, wl, 0.03], [2, yl, 0.03], [3, wr, 0.03], [4, yr, 0.03]]) close(valueAt(b.skirt, s, i), v, tol, `skirt ${i} at ${s}`);
  }
  assert.equal(valueAt(b.skirt, 20, 3), 0);
  // a polygon takes its place in the tile as its id, and its skirt's widths follow from how far the feet drop
  const [p] = back.polys;
  assert.deepEqual({ ...p, skirt: [] }, { ...tile.polys[0], id: 0, skirt: [] });
  assert.deepEqual(p.skirt, [[0, 0.5, 0.8, 0.5, 1.8]]);
  const w = back.walks[0];
  assert.deepEqual([w.o, w.c, w.width, w.flags, w.road], [[0, 30], 2, 1.8, 1, 1]);
  assert.deepEqual([w.strip, w.pave, w.drops], [tile.walks[0].strip, tile.walks[0].pave, tile.walks[0].drops]);
  for (const [s, width, foot] of tile.walks[0].skirt) { close(valueAt(w.skirt, s), width, 0.01); close(valueAt(w.skirt, s, 2), foot, 0.01); }
  // and a second round stays there
  sameEdge(e, decodeRoads(encodeRoads(back, 0, 0), 0, 0).edges[0]);
});

test('a tile without roads has no record', () => {
  assert.equal(encodeRoads({ edges: [], polys: [], walks: [] }, 0, 0), undefined);
  assert.deepEqual(decodeRoads(undefined, 0, 0), { edges: [], polys: [], walks: [] });
});

test('a polygon keeps its own triangles in the record where others would bend its surface', () => {
  const poly = { id: 0, c: 0, p: [10, 10, 10, 14, 20, 14, 20, 10], y: [0, 0.07, 0, 0.07], t: [0, 1, 2, 0, 2, 3], free: [], skirt: [] };
  const middle = (y) => roadSurface(decodeRoads(encodeRoads({ edges: [], polys: [{ ...poly, y }], walks: [] }, 0, 0), 0, 0)).heightAt(15, 12);
  close(middle([0, 0.07, 0, 0.07]), 0, 0.011);
  const plain = encodeRoads({ edges: [], polys: [{ ...poly, y: [0, 0.03, 0, 0.03] }], walks: [] }, 0, 0);
  assert.equal(plain.j[0].t, undefined, 'a few centimetres are not worth its bytes');
});

test('two pieces cut at a tile edge give the same point and heading', () => {
  // a wavy line that leaves tile 0_0 and enters 1_0 and 1_1
  const pts = Array.from({ length: 200 }, (_, i) => [180 + i * 1.3, 200 + 40 * Math.sin(i / 25) + i * 0.3, i * 0.02]);
  const tiles = roadTiles({ edges: [edge(line(pts), { marks: [[76, 1, 0, 0]] })] });
  const pieces = [];
  for (const [key, r] of tiles) {
    const [tx, tz] = key.split('_').map(Number);
    for (const e of decodeRoads(JSON.parse(JSON.stringify(r)), tx, tz).edges) pieces.push({ key, ...e });
  }
  const owned = pieces.filter((p) => p.o[1] > p.o[0]).sort((a, b) => a.o[0] - b.o[0]);
  assert.ok(owned.length >= 3);
  close(owned[0].o[0], 0, 1e-9);
  for (let k = 0; k + 1 < owned.length; k++) {
    const a = owned[k], b = owned[k + 1], s = a.o[1];
    assert.equal(b.o[0], s);
    const p = sample(a.line, s), q = sample(b.line, s);
    close(p.x, q.x, 0.01); close(p.z, q.z, 0.01); close(p.y, q.y, 0.02); close(p.tx, q.tx, 2e-3); close(p.tz, q.tz, 2e-3);
    close(Math.max(p.x % 256, 0) * Math.max(p.z % 256, 0) === 0 ? 0 : Math.min(Math.abs(p.x - 256), Math.abs(p.z - 256)), 0, 0.01, 'the cut is on a tile edge');
    // and each reaches 8 m past it
    assert.ok(a.line.s[a.line.n - 1] >= s + 8 && b.line.s[0] <= s - 8);
  }
});

test('near its ends a thinned road stays where it was, and a strip laps over the road', () => {
  // a gentle curve: 0.15 m of play in the middle, next to none where a junction meets it
  const pts = Array.from({ length: 101 }, (_, i) => [20 + i * 2, 100 + ((i - 50) * 2) ** 2 / 800]);
  const roads = { edges: [edge(line(pts))], walks: [{ o: [0, 200], c: 1, width: 1.8, flags: 0, road: -1, line: line(pts.map(([x, z]) => [x, z + 5]), 0.9), strip: [[0, 1.1, 1]] }] };
  const tile = cutByTile(roads).get('0_0');
  const e = tile.edges[0];
  for (const s of [2, 9.4, 17, 23]) {
    const p = sample(roads.edges[0].line, s);
    close(project(e.line, p.x, p.z).dist, 0, 0.08, `at ${s}`);
  }
  close(tile.walks[0].strip[0][1], 1.2, 1e-9);
});

test('a road that only runs past a tile is in it for the paint, and owns nothing there', () => {
  const tiles = roadTiles({ edges: [edge(line([[20, -3], [200, -3]]))] });
  const [r] = [tiles.get('0_0')];
  const [e] = decodeRoads(r, 0, 0).edges;
  assert.equal(e.o[0], e.o[1]);
  assert.ok(tiles.get('0_-1'));
});

test('road paths are the centre lines in tile decimetres', () => {
  const r = encodeRoads(handRoads('walk'), 0, 0);
  const paths = roadPaths(r);
  assert.deepEqual(paths.map((p) => [p.k, p.w]), [['road', 7.6], ['walk', 1.8]]);
  assert.deepEqual(paths[0].pts.slice(0, 2), [-600, 0]);
  assert.deepEqual(paths[0].pts.slice(-2), [600, 0]);
  assert.deepEqual(paths[1].pts.slice(-2), [600, 62]);
});

test('surface answers the highest height under maxY', () => {
  const s = roadSurface(handRoads('bridge'));
  close(s.heightAt(0, 0), 6);
  close(s.heightAt(0, 0, 0.45), 0);
  close(s.heightAt(0, 30), 0);
  assert.equal(s.heightAt(0, 0, -1), -Infinity);
  assert.equal(s.heightAt(70, 40), -Infinity);
  const top = s.at(5, 1, 100);
  assert.deepEqual([top.kind, top.edge], ['deck', 2]);
  close(top.s, 25, 1e-6);
  assert.equal(s.at(1, 30, 100).kind, 'road');
  assert.equal(s.at(70, 40, 100), null);
  assert.ok(s.box.minX <= -100 && s.box.maxX >= 100);
});

test('a kerb step is in the surface', () => {
  const s = roadSurface(handRoads('walk'));
  close(s.heightAt(-20, 3.7, 0.45), 0);
  close(s.heightAt(-20, 3.9, 0.45), 0.15);
  close(s.heightAt(-20, 6.2, 0.45), 0.15);
  assert.equal(s.at(-20, 6.2).kind, 'walk');
  // and the walk drops to the crossing, with a ramp beside it
  close(s.heightAt(0, 6.2), KERB.drop);
  close(s.heightAt(-2.25, 6.2), (0.15 + KERB.drop) / 2);
});

test('a skirt is a ramp from the edge to its foot', () => {
  const roads = handRoads('straight');
  const s = roadSurface(roads);
  close(s.heightAt(10, 3.8), 0);
  close(s.heightAt(10, 4.05), -0.11);
  close(s.heightAt(10, 4.29), -0.2156);
  assert.equal(s.at(10, 4.05).kind, 'skirt');
  assert.equal(s.heightAt(10, 4.4), -Infinity);
  // behind a walk, and on the free edges of a polygon
  close(roadSurface(handRoads('walk')).heightAt(-20, 7.35), 0.15 - 0.185);
  const cross = roadSurface(handRoads('cross'));
  assert.equal(cross.at(0, 0).kind, 'junction');
  assert.equal(cross.at(5.1, 5.1).kind, 'skirt');
});

test('a lot stretch has no surface, and a mouth fills from the arm to the through road', () => {
  const roads = handRoads('carpark');
  assert.deepEqual(edgeRuns(roads.edges[2]), [[44, 44.4]]);
  const s = roadSurface(roads);
  assert.equal(s.heightAt(0, -30), -Infinity);
  assert.equal(s.at(0, -5).kind, 'junction');
});

test('no gap is left anywhere on the made-up nets, flat or sloping', () => {
  for (const name of ['straight', 'tee', 'cross', 'walk', 'bridge']) {
    for (const slope of [0, 0.08]) {
      const { net, junctions, walks, grid } = handNet(name, { slope });
      const roads = netToRoads(net, junctions, walks), s = roadSurface(roads);
      for (const e of roads.edges) {
        for (const [a, b] of edgeRuns(e)) {
          for (let d = a; d <= b; d += 0.9) {
            const q = sample(e.line, d);
            const h = s.heightAt(q.x, q.z, q.y + 0.01);
            close(h, q.y, 0.05, `${name} ${e.id} at ${d}`);
          }
        }
      }
      for (const p of roads.polys) for (let i = 0; i < p.t.length; i += 3) {
        const at = (k) => (p.p[2 * p.t[i] + k] + p.p[2 * p.t[i + 1] + k] + p.p[2 * p.t[i + 2] + k]) / 3;
        close(s.heightAt(at(0), at(1), 100), grid.at(at(0), at(1)), 0.05, `${name} polygon`);
      }
    }
  }
});

test('the made-up nets can stop after any stage', () => {
  for (const name of ['straight', 'tee', 'cross', 'walk', 'bridge', 'carpark']) {
    for (const stage of STAGES) assert.ok(handNet(name, { stage }).net.edges.length, `${name} ${stage}`);
  }
  assert.equal(handNet('cross', { stage: 'net' }).junctions.list.length, 0);
  assert.equal(handNet('cross', { stage: 'net' }).net.edges[0].trim[1], 0);
  assert.equal(CLASSES.length, 12);
});

const FIXTURES = fileURLToPath(new URL('../fixtures/roads/', import.meta.url));

test('the map cuts are small and hold what the network reads', () => {
  const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.json'));
  assert.equal(files.length, 10);
  let bytes = 0;
  for (const f of files) {
    bytes += statSync(FIXTURES + f).size;
    const cut = JSON.parse(readFileSync(FIXTURES + f, 'utf8'));
    assert.ok(cut.ways.some((w) => w.tags.highway), f);
    for (const w of cut.ways) for (const n of w.nodes) assert.ok(cut.nodes[n], `${f} node ${n}`);
    for (const w of cut.ways) assert.ok(!w.tags['addr:housenumber'] && !w.tags.operator, f);
    assert.equal(cut.heights.d.length, cut.heights.width * cut.heights.height);
    const loaded = roadCut(f.slice(0, -5));
    const { minX, minZ, maxX, maxZ } = loaded.grid.bounds;
    assert.deepEqual([maxX - minX, maxZ - minZ, minX % 4, minZ % 4].map(Math.abs), [200, 200, 0, 0]);
    // most of the nodes lie in or near the square that was cut
    const inside = [...loaded.nodes.values()].filter((n) => n.x > minX - 60 && n.x < maxX + 60 && n.z > minZ - 60 && n.z < maxZ + 60);
    assert.ok(inside.length > 0.8 * loaded.nodes.size, f);
    assert.ok(Math.abs(loaded.grid.at((minX + maxX) / 2, (minZ + maxZ) / 2)) < 120, f);
  }
  assert.ok(bytes < 1e6, `${bytes} bytes`);
});

test('thinning leaves a skirt\'s foot under the ground, or hardly over it', () => {
  // an edge that climbs, over ground that bends a few centimetres, a breakpoint every 1.25 m; on the left a bank from s 25
  const y = (s) => 0.08 * s;
  const full = Array.from({ length: 41 }, (_, i) => {
    const s = i * 1.25, left = 0.22 + 0.025 * Math.sin(i) + Math.max(s - 25, 0) / 20, right = 0.22 + 0.03 * Math.sin(i * 0.9);
    return [s, Math.max(0.5, left), y(s) - left, i < 20 ? 0 : 0.5, y(s) - right];
  });
  const thin = thinSkirt(full, y, [0, 50]); // the edge climbs evenly: it bends nowhere
  assert.ok(thin.length < full.length / 3, `${thin.length} left`);
  for (const b of full) {
    for (const k of [2, 4]) {
      if (b[k - 1] <= 0) continue;
      const off = valueAt(thin, b[0], k) - b[k];
      assert.ok(off <= 0.035 && off >= -0.095, `foot ${off} m off at ${b[0]}`);
    }
    assert.equal(valueAt(thin, b[0], 3) > 0, b[3] > 0, `side at ${b[0]}`);
  }
});

test('thinning keeps a kerb on its road, its grass and paving where they were', () => {
  const full = Array.from({ length: 81 }, (_, i) => [i, i < 50 ? 0.9 + 0.03 * Math.sin(i) + i / 400 : 0, i < 30 ? 1 : 0]);
  const thin = thinWidths(full, 0.05, 0.08);
  assert.ok(thin.length < 12, `${thin.length} left`);
  for (const [s, m, paved] of full) {
    const run = valueAt(thin, s);
    assert.ok(run - m <= 0.05 + 1e-9 && m - run <= 0.08 + 1e-9, `strip ${run} for ${m} at ${s}`);
    assert.equal(run > 1e-9, m > 1e-9, `strip at ${s}`);
    assert.equal(thin.findLast((b) => b[0] <= s)[2], paved, `paved at ${s}`);
  }
});

test('a lot that reaches the end of a ribbon leaves no sliver of it after the record', () => {
  // the record rounds a stretch to a decimetre; a slanting line between decimetre points ends between two
  for (const [x, z] of [[8.8, 11.8], [8.9, 11.8], [23.9, 31.9]]) {
    const L = Math.hypot(x, z);
    const line = makeLine([10, 10 + x], [20, 20 + z], [0, 0], [3, 3], [3, 3]);
    const edge = { id: 0, o: [0, L], cls: 8, flags: 0, lanes: [1, 1], nom: 3, line, ends: [3.44, L], lot: [[3.44, L]] };
    const [decoded] = decodeRoads(encodeRoads({ edges: [edge] }, 0, 0), 0, 0).edges;
    assert.deepEqual(edgeRuns(decoded), [], `length ${L}`);
  }
});

test('a road path stops where the ribbon is cut back for a junction', () => {
  const [road] = roadPaths({ v: 1, e: [{ p: [0, 0, 1000, 0], t: [50, 100] }] }, { cut: true });
  assert.deepEqual(road.pts, [50, 0, 900, 0]);
  assert.deepEqual(roadPaths({ v: 1, e: [{ p: [0, 0, 100, 0], t: [50, 50] }] }, { cut: true }), []);
  assert.deepEqual(roadPaths({ v: 1, e: [{ p: [0, 0, 100, 0], t: [50, 50] }] })[0].pts, [0, 0, 100, 0]);
});

test('no ribbon is drawn of the few centimetres two trims leave between them', () => {
  const line = makeLine([0, 10], [0, 0], [0, 0], [2.4, 2.4], [2.4, 2.4]);
  assert.deepEqual(edgeRuns({ line, ends: [5, 5.03] }), []);
  assert.deepEqual(edgeRuns({ line, ends: [5, 5.5] }), [[5, 5.5]]);
});

test('a record of a version this page does not know decodes to no roads', () => {
  assert.deepEqual(decodeRoads({ v: 2, e: [{ i: 0 }] }, 0, 0), { edges: [], polys: [], walks: [] });
});
