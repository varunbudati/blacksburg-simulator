import { test } from 'node:test';
import assert from 'node:assert/strict';
import { junctions, tidyPolys } from '../../tools/lib/roads/junctions.mjs';
import { offsetPoint, project, roadSurface, sample } from '../../src/shared/road.js';
import { pointInRing, ringArea } from '../../src/shared/poly.js';
import { handNet, roadCut } from './hand-roads.js';
import { netOfMap } from './cut-net.js';
import { buildNet } from '../../tools/lib/roads/net.mjs';
import { tinyNet } from './tiny-net.js';

const run = ({ net, tagged }) => junctions(net, tagged);
const points = (p) => Array.from({ length: p.p.length / 2 }, (_, i) => [p.p[2 * i], p.p[2 * i + 1]]);
const length = (e) => e.line.s[e.line.n - 1] - e.line.s[0];

// the two corners of the square end of an edge's ribbon
function mouthPoints(e, end) {
  const q = sample(e.line, end ? length(e) - e.trim[1] : e.trim[0]);
  return [offsetPoint(q, -q.hl), offsetPoint(q, q.hr)];
}
const has = (poly, [x, z]) => points(poly).some((p) => Math.hypot(p[0] - x, p[1] - z) < 1e-6);

function crosses(ring) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = ring[i], b = ring[i + 1], c = ring[j], d = ring[(j + 1) % n];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

// every polygon is a sound ring, wound as the contract says, and its triangles cover it
function checkPolys(list) {
  const polys = list.flatMap((j) => j.polys);
  assert.deepEqual(polys.map((p) => p.id), polys.map((_, i) => i));
  for (const p of polys) {
    const ring = points(p), area = ringArea(p.p);
    assert.ok(area < 0, `polygon ${p.id} is counter-clockwise from above`);
    assert.equal(crosses(ring), false, `polygon ${p.id} crosses itself`);
    let covered = 0;
    for (let i = 0; i < p.t.length; i += 3) {
      const tri = ringArea(p.t.slice(i, i + 3).flatMap((v) => ring[v]));
      assert.ok(tri <= 1e-9);
      covered += tri;
    }
    assert.ok(Math.abs(covered - area) < 1e-6 * Math.max(-area, 1), `triangles of ${p.id} cover its ring`);
    assert.equal(p.y.length, ring.length);
    assert.ok(p.free.every((v) => v >= 0 && v < ring.length));
  }
}

const tee = () => handNet('tee', { stage: 'net' });

test('a side road ends on the through road\'s edge', () => {
  const { net } = tee();
  const { list } = junctions(net);
  const [west, east, side] = net.edges;
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'mouth');
  assert.deepEqual([west.trim, east.trim], [[0, 0], [0, 0]]);
  assert.ok(side.trim[1] > 3.7 + 3 && side.trim[1] < 3.7 + 7, `trim ${side.trim[1]}`);
  const [poly] = list[0].polys, ring = points(poly);
  for (const p of mouthPoints(side, 1)) assert.ok(has(poly, p));
  // it reaches the edge and stops there
  assert.ok(Math.abs(Math.min(...ring.map((p) => p[1])) - 3.7) < 0.02);
  // neither the mouth nor the edge along the through road is free
  for (const v of poly.free) {
    const a = ring[v], b = ring[(v + 1) % ring.length];
    assert.ok(!(Math.abs(a[1] - 3.7) < 0.02 && Math.abs(b[1] - 3.7) < 0.02), 'along the road');
    assert.ok(!(Math.abs(a[1] - side.line.z[side.line.n - 1] - side.trim[1]) < 0.02 && Math.abs(b[1] - a[1]) < 0.02), 'mouth');
  }
  checkPolys(list);
});

test('a slip lane makes a gore, not a polygon over the road', () => {
  // a motorway's link leaves a primary road at 15 degrees
  const map = netOfMap({ 1: [-100, 0], 2: [0, 0], 3: [100, 0], 4: [97, 26] }, [
    { path: [1, 2, 3], highway: 'primary', oneway: 'yes' },
    { path: [2, 4], highway: 'motorway_link', oneway: 'yes' },
  ]);
  const { list } = run(map);
  assert.equal(list[0].kind, 'mouth');
  const link = map.net.edges.find((e) => e.way === 2);
  for (const e of map.net.edges) if (e !== link) assert.deepEqual(e.trim, [0, 0]);
  assert.ok(link.trim[0] > 15, `trim ${link.trim[0]}`);
  const half = map.net.edges[0].nom;
  for (const [, z] of points(list[0].polys[0])) assert.ok(z > half - 0.05, 'stays beside the road');
  checkPolys(list);
});

test('a four-arm corner is one polygon that does not cross itself', () => {
  const { net } = handNet('cross', { stage: 'net' });
  const { list, fallbacks } = junctions(net);
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'area');
  assert.equal(list[0].polys.length, 1);
  assert.equal(fallbacks.length, 0);
  for (const e of net.edges) {
    const end = e.trim[0] ? 0 : 1;
    assert.ok(e.trim[end] > 8 && e.trim[end] < 11, `trim ${e.trim[end]}`);
    for (const p of mouthPoints(e, end)) assert.ok(has(list[0].polys[0], p));
  }
  checkPolys(list);
});

test('two street corners a few metres apart become one', () => {
  const map = netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [12, 0], 4: [72, 0], 5: [0, -60], 6: [0, 60], 7: [12, -60], 8: [12, 60] }, [
    { path: [1, 2, 3, 4], highway: 'residential' },
    { path: [5, 2, 6], highway: 'residential' },
    { path: [7, 3, 8], highway: 'residential' },
  ]);
  const { list } = run(map);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].nodes.sort(), [2, 3]);
  const inner = map.net.edges.find((e) => e.a === 2 && e.b === 3);
  assert.equal(inner.trim[0] + inner.trim[1], length(inner), 'the piece between is not drawn');
  checkPolys(list);
});

test('driveway junctions do not chain into one', () => {
  const map = netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [9, 0], 4: [18, 0], 5: [60, 0], 6: [0, 40], 7: [9, 40], 8: [18, 40] }, [
    { path: [1, 2, 3, 4, 5], highway: 'residential' },
    { path: [2, 6], highway: 'service', service: 'driveway' },
    { path: [3, 7], highway: 'service', service: 'driveway' },
    { path: [4, 8], highway: 'service', service: 'driveway' },
  ]);
  const { list } = run(map);
  assert.deepEqual(list.map((j) => j.nodes.length), [1, 1, 1]);
  checkPolys(list);
});

test('a crossing polygon falls back with no lines within 10 m', () => {
  // two streets leave so close together that their ends cannot be told apart
  const map = netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [59.4, 8.4] }, [
    { path: [1, 2], highway: 'residential' },
    { path: [2, 3], highway: 'residential' },
    { path: [2, 4], highway: 'residential' },
  ]);
  const { list, fallbacks } = run(map);
  assert.equal(list[0].kind, 'plain');
  assert.equal(list[0].polys.length, 0);
  assert.deepEqual(fallbacks, [{ id: 0, x: 0, z: 0 }]);
  for (const { edge, end } of list[0].arms) {
    assert.equal(edge.trim[end], 0);
    const [a, b] = edge.gaps[0];
    assert.ok(Math.abs(b - a - 10) < 1e-6 && (end ? Math.abs(b - length(edge)) < 1e-6 : a === 0));
  }
});

test('a roundabout ring is uncut', () => {
  const ring = Array.from({ length: 12 }, (_, i) => [15 * Math.cos((-i * Math.PI) / 6), 15 * Math.sin((-i * Math.PI) / 6)]);
  const map = netOfMap({ ...Object.fromEntries(ring.map((p, i) => [i + 1, p])), 20: [60, 0], 21: [-60, 0] }, [
    { path: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1], highway: 'tertiary', junction: 'roundabout' },
    { path: [1, 20], highway: 'tertiary' },
    { path: [7, 21], highway: 'tertiary' },
  ]);
  const { list } = run(map);
  assert.deepEqual(list.map((j) => j.kind), ['mouth', 'mouth']);
  for (const e of map.net.edges) {
    if (e.way === 1) assert.deepEqual(e.trim, [0, 0]);
    else assert.ok(e.trim[0] > 4);
  }
  checkPolys(list);
});

test('a turning circle has radius 9', () => {
  const map = netOfMap({ 1: [0, 0], 2: [50, 0] }, [{ path: [1, 2], highway: 'residential' }], { 2: { highway: 'turning_circle' } });
  const { list } = run(map);
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'area');
  const [e] = map.net.edges, [poly] = list[0].polys;
  assert.equal(e.trim[0], 0);
  for (const p of mouthPoints(e, 1)) assert.ok(has(poly, p));
  for (const [x, z] of points(poly)) assert.ok(Math.abs(Math.hypot(x - 50, z) - 9) < 0.05);
  assert.ok(Math.max(...points(poly).map((p) => p[0])) > 58.5);
  checkPolys(list);
});

test('parking stops 8 m short of a junction', () => {
  const { net } = tee();
  const [west, east, side] = net.edges;
  west.parking = [[0, 60, 1]];
  east.parking = [[0, 60, -1]];
  side.parking = [[0, 60, 1]];
  const { list } = junctions(net);
  const reach = Math.max(...points(list[0].polys[0]).map((p) => Math.abs(p[0])));
  assert.ok(Math.abs(west.parking[0][1] - (60 - reach - 8)) < 0.05, `${west.parking[0][1]}`);
  assert.ok(Math.abs(east.parking[0][0] - (reach + 8)) < 0.05);
  assert.ok(Math.abs(side.parking[0][1] - (60 - side.trim[1] - 8)) < 0.05);
});

test('carriageways that run over each other away from a junction lose their lines there', () => {
  const map = netOfMap({ 1: [-50, 0], 2: [50, 0], 3: [-20, 3], 4: [20, 3] }, [
    { path: [1, 2], highway: 'secondary' },
    { path: [3, 4], highway: 'secondary' },
  ]);
  const { overlaps } = run(map);
  assert.equal(overlaps.length, 1);
  for (const e of map.net.edges) assert.ok(e.gaps.length === 1 && e.gaps[0][1] - e.gaps[0][0] > 30);
});

const CUTS = ['college-main', 'prices-fork-460', 'southgate-roundabout', 'drillfield-west-campus', 'drillfield-east',
  'highland-circle', 'southgate-bridges', 'crossing-polygon', 'overlap', 'tight-curve'];

for (const name of CUTS) {
  test(`the junctions of ${name} are sound`, () => {
    const cut = roadCut(name), map = { net: buildNet(cut), tagged: cut.tagged };
    const { list, fallbacks } = run(map);
    // a road cut off at the map cut's edge has lost its neighbours there
    const b = cut.grid.bounds, inside = fallbacks.filter((f) => f.x > b.minX + 10 && f.x < b.maxX - 10 && f.z > b.minZ + 10 && f.z < b.maxZ - 10);
    assert.deepEqual(inside, []);
    checkPolys(list);
    const rounded = structuredClone(list.map((j) => ({ polys: j.polys })));
    tidyPolys(rounded);
    checkPolys(rounded);
    for (const e of map.net.edges) {
      assert.ok(e.trim[0] >= 0 && e.trim[1] >= 0 && e.trim[0] + e.trim[1] <= length(e) + 1e-6);
    }
    // every cut end of a ribbon that is left meets a polygon, unless it ends in a car park
    for (const j of list) {
      for (const { edge, end } of j.arms) {
        if (!edge.trim[end] || length(edge) - edge.trim[0] - edge.trim[1] < 0.01) continue;
        const at = end ? edge.line.s[edge.line.n - 1] - edge.trim[end] : edge.line.s[0] + edge.trim[end];
        if (edge.lot.some(([from, to]) => at >= from - 0.1 && at <= to + 0.1)) continue;
        for (const p of mouthPoints(edge, end)) assert.ok(j.polys.some((poly) => has(poly, p)), `edge ${edge.id} end ${end}`);
      }
    }
  });
}

// the whole of every edge that `which` picks lies in a car park
const park = (net, which) => { for (const e of net.edges) if (which(e)) e.lot = [[e.line.s[0], e.line.s[e.line.n - 1]]]; };

test('a junction inside a car park makes no polygon, an entrance from the street keeps its apron', () => {
  const inside = tee().net;
  park(inside, () => true);
  assert.equal(junctions(inside).list.flatMap((j) => j.polys).length, 0);
  const entrance = tee().net;
  park(entrance, (e) => e === entrance.edges[2]);
  assert.equal(junctions(entrance).list.flatMap((j) => j.polys).length, 1);
});

test('a cut whose last metres only the ground tells to be car park makes no polygon', () => {
  const polys = (paved) => {
    const { net } = tee();
    park(net, (e) => e !== net.edges[2]);
    net.edges[2].lot = [[0, length(net.edges[2]) - 6]];
    net.paved = { at: () => paved };
    return junctions(net).list.flatMap((j) => j.polys).length;
  };
  assert.equal(polys(true), 0);
  assert.equal(polys(false), 1);
});

test('a polygon on the record\'s decimetre grid does not cross itself', () => {
  // a notch whose tip is just above a slanting side, and falls below it when both are rounded
  let ring = [[0, 0.06], [10, 0.04], [10, 10], [8.3, 10], [8, 0.049], [7.7, 10], [5, 10.02], [0, 10]];
  if (ringArea(ring.flat()) > 0) ring = ring.reverse();
  const poly = { id: 0, c: 0, p: ring.flat(), y: ring.map(() => 1), t: [], free: ring.map((_, i) => i), skirt: [] };
  tidyPolys([{ polys: [poly] }]);
  for (const v of poly.p) assert.ok(Math.abs(v * 10 - Math.round(v * 10)) < 1e-9);
  assert.equal(crosses(points(poly)), false);
  assert.ok(!points(poly).some(([x, z]) => x === 5 && z === 10), 'a vertex in the middle of a straight side goes');
  checkPolys([{ polys: [poly] }]);
});

test('a corner that lands on another side of its polygon goes', () => {
  let ring = [[0, 0], [10, 0], [10, 10], [8.3, 10], [8, 0.04], [7.7, 10], [0, 10]];
  if (ringArea(ring.flat()) > 0) ring = ring.reverse();
  const poly = { id: 0, c: 0, p: ring.flat(), y: ring.map(() => 1), t: [], free: [], skirt: [] };
  tidyPolys([{ polys: [poly] }]);
  assert.ok(!points(poly).some(([x, z]) => x === 8 && z === 0));
  checkPolys([{ polys: [poly] }]);
});

const trimsOf = (net, way) => net.edges.filter((e) => e.way === way).flatMap((e) => [e.trim[0], e.trim[1]]);
const street = { pts: [[-80, 0], [-7, 0], [7, 0], [80, 0]] };

test('an apron stops where its drive enters a car park', () => {
  const lot = { id: 'w9', k: 'parking', rings: [[-30, 7, 30, 7, 30, 40, -30, 40]] };
  const { net } = tinyNet([street, { pts: [[-7, 0], [13, 14], [20, 30]], tags: { highway: 'service' } }], { areas: [lot] });
  const e = net.edges.find((x) => x.way === 101);
  assert.ok(e.lot.length, 'the drive runs into the car park');
  assert.ok(e.trim[0] <= e.lot[0][0] + 0.5, `trim ${e.trim[0]}, the car park from ${e.lot[0][0]}`);
});

test('the two halves of a divided road part without a long slab between them', () => {
  const half = { highway: 'tertiary', oneway: 'yes', name: 'The Drive' };
  const { net } = tinyNet([
    { pts: [[-80, 0], [0, 0]], tags: { highway: 'tertiary', name: 'The Drive' } },
    { pts: [[0, 0], [40, -8], [80, -10]], tags: half },
    { pts: [[80, 10], [40, 8], [0, 0]], tags: half },
    { pts: [[0, 0], [0, 60]], tags: { highway: 'tertiary', name: 'Side Street' } },
  ]);
  for (const way of [101, 102]) assert.ok(Math.max(...trimsOf(net, way)) < 18, `${trimsOf(net, way)}`);
});

test('drives that meet at a narrow angle are not cut far back', () => {
  const drive = { highway: 'service', service: 'driveway' };
  const { net } = tinyNet([
    { pts: [[0, 0], [-40, 0]], tags: drive }, { pts: [[0, 0], [40, 7]], tags: drive }, { pts: [[0, 0], [40, -7]], tags: drive },
  ]);
  for (const e of net.edges) assert.ok(Math.max(...e.trim) <= 9, `${e.trim}`);
});

test('a drive that leaves the street and comes back has short aprons', () => {
  // a turnout off a slanting street, as mapped: each side of the drive meets the street's edge again at its other end
  const u = [[0, 0], [5, 10], [8, 15], [11, 16], [14, 15], [17, 12], [17, 9], [15, 4], [10, -6]];
  const { net } = tinyNet([{ pts: [[-50, 30], [-2, 1], [0, 0], [10, -6], [17, -10], [60, -35]] }, { pts: u, tags: { highway: 'service' } }]);
  for (const t of trimsOf(net, 101)) assert.ok(t < 11, `an apron ${t} m long`);
});

test('a junction keeps off a building that stands in its corner', () => {
  const house = [1, 2, 7, 2, 7, 8, 1, 8];
  const made = tinyNet([
    { pts: [[0, 0], [40, 0]] }, { pts: [[0, 0], [-40, 0]] }, { pts: [[0, 0], [0, 40]] }, { pts: [[0, 0], [0, -40]] },
  ], { buildings: [{ id: 'w1', rings: [house] }] });
  const polys = made.junctions.list.flatMap((j) => j.polys);
  assert.ok(polys.length > 0);
  for (const p of polys) {
    for (let i = 0; i < p.t.length; i += 3) {
      const at = (k, c) => p.p[2 * p.t[i + k] + c];
      for (let u = 0; u <= 20; u++) {
        for (let v = 0; u + v <= 20; v++) {
          const x = at(0, 0) + ((at(1, 0) - at(0, 0)) * u + (at(2, 0) - at(0, 0)) * v) / 20, z = at(0, 1) + ((at(1, 1) - at(0, 1)) * u + (at(2, 1) - at(0, 1)) * v) / 20;
          assert.ok(!(x > 1.05 && x < 6.95 && z > 2.05 && z < 7.95), `paving in the house at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
      }
    }
  }
});

test('a corner on a straight side keeps its height in the triangles', () => {
  // (2, 0) lies on the side from (0, 0) to (4, 0) and is lower than the line between them
  const poly = { c: 0, p: [0, 0, 0, 3, 4, 3, 4, 0, 2, 0], y: [1, 1, 1, 1, 0.8], free: [], t: [] };
  tidyPolys([{ polys: [poly] }]);
  assert.equal(new Set(poly.t).size, poly.y.length, 'a corner is in no triangle');
  let area = 0;
  for (let i = 0; i < poly.t.length; i += 3) area += Math.abs(ringArea([0, 1, 2].flatMap((k) => [poly.p[2 * poly.t[i + k]], poly.p[2 * poly.t[i + k] + 1]])));
  assert.ok(Math.abs(area - 12) < 1e-6, `area ${area}`);
});

test('a low corner on a straight side that ear cutting put in a triangle of no width keeps its height', () => {
  // (249, -52.9) lies on the side from (250.3, -55.9) to (247, -48.3), 17 cm under the line between them
  const p = [237.8, -67.1, 238.5, -64.7, 238.7, -62.4, 238.2, -60.2, 237.1, -58.1, 235.4, -56.1, 233.1, -54.2, 230.2, -52.5,
    232.4, -48.2, 234.1, -49, 235.8, -49.6, 237.6, -49.9, 239.4, -50, 241.2, -49.9, 243.1, -49.6, 245, -49.1, 247, -48.3,
    249, -52.9, 250.3, -55.9, 253.3, -59.7, 247, -65.1, 242.4, -69.7, 240.4, -72.3, 236.4, -69.7];
  const y = [5.34, 5.22, 5.1, 4.98, 4.87, 4.76, 4.66, 4.55, 4.55, 4.59, 4.62, 4.63, 4.64, 4.64, 4.63, 4.6, 4.57, 4.57, 4.89, 4.89, 5.14, 5.35, 5.47, 5.47];
  const poly = { id: 0, c: 0, p, y, t: [], free: [], skirt: [] };
  tidyPolys([{ polys: [poly] }]);
  const h = roadSurface({ edges: [], polys: [poly], walks: [] }).heightAt(248.85, -52.75);
  assert.ok(Math.abs(h - 4.57) < 0.02, `the surface is at ${h} beside a corner at 4.57`);
});

test('the triangles of a polygon join its near corners: a crest goes across it', () => {
  // 20 m long and 4 m wide, each long side a little curved, 1 m higher half way along both
  const side = [0, 5, 10, 15, 20], bulge = [0, 0.3, 0.4, 0.3, 0];
  const ring = [...side.map((x, i) => [x, 4 + bulge[i]]), ...side.map((x, i) => [x, -bulge[i]]).reverse()];
  const poly = { id: 0, c: 0, p: ring.flat(), y: ring.map(([x]) => (x === 10 ? 1 : 0)), t: [], free: [], skirt: [] };
  tidyPolys([{ polys: [poly] }]);
  checkPolys([{ polys: [poly] }]);
  const surface = roadSurface({ edges: [], polys: [poly], walks: [] });
  for (const z of [0.5, 1.5, 2.5, 3.5]) assert.ok(Math.abs(surface.heightAt(10, z) - 1) < 0.01, `${surface.heightAt(10, z)} at z ${z}`);
});

// metres of the centre lines, from each node to its cut, that lie on no polygon and on no road between its trims
function bare({ net, junctions }) {
  const polys = junctions.list.flatMap((j) => j.polys), out = [];
  const onRoad = (x, z) => net.edges.some((e) => {
    const q = project(e.line, x, z), d = q.s - e.line.s[0];
    return d > e.trim[0] + 0.05 && d < length(e) - e.trim[1] - 0.05 && q.dist < sample(e.line, q.s).hl - 0.05;
  });
  for (const e of net.edges) {
    let m = 0;
    for (let d = 0.125; d < length(e); d += 0.25) {
      if (d > e.trim[0] && d < length(e) - e.trim[1]) continue;
      const q = sample(e.line, e.line.s[0] + d);
      if (!polys.some((p) => pointInRing(p.p, q.x, q.z)) && !onRoad(q.x, q.z)) m += 0.25;
    }
    if (m > 1) out.push([e.id, m]);
  }
  return out;
}

const round = (cx, cz, r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
  const a = from + ((to - from) * i) / n;
  return [Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cz + r * Math.sin(a)) * 10) / 10];
});

test('a loop at the end of a road keeps its road all the way round', () => {
  const loop = [[0, 0], ...round(9, 0, 8, Math.PI * 1.2, Math.PI * 2.8, 12), [0, 0]];
  const made = tinyNet([{ pts: [[-60, 0], [0, 0]] }, { pts: loop, tags: { highway: 'service', oneway: 'yes' } }]);
  assert.deepEqual(bare(made), []);
  assert.equal(made.junctions.fallbacks.length, 0);
  checkPolys(made.junctions.list);
});

test('two loops at one node keep their roads', () => {
  const side = (k) => [[0, 0], ...round(k * 10, 9, 7, Math.PI * (k > 0 ? 1.1 : -0.1), Math.PI * (k > 0 ? 2.9 : -1.9), 12), [0, 0]];
  const made = tinyNet([{ pts: [[0, -60], [0, 0]] }, { pts: side(1), tags: { highway: 'service' } }, { pts: side(-1), tags: { highway: 'service' } }]);
  assert.deepEqual(bare(made), []);
});

test('two ways round an island keep their roads', () => {
  const at = (a) => [Math.round((14 + 14 * Math.cos(a)) * 10) / 10, Math.round(14 * Math.sin(a) * 10) / 10];
  const way = (s) => [[0, 0], ...Array.from({ length: 7 }, (_, i) => at(Math.PI + (s * Math.PI * (i + 1)) / 8)), [28, 0]];
  const made = tinyNet([{ pts: [[-60, 0], [0, 0]] }, { pts: way(1), tags: { highway: 'service' } }, { pts: way(-1), tags: { highway: 'service' } }, { pts: [[28, 0], [58, 0]] }]);
  assert.deepEqual(bare(made), []);
  assert.equal(made.junctions.fallbacks.length, 0);
  checkPolys(made.junctions.list);
});
