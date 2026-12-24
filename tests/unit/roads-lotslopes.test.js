// The slopes of asphalt from a road's end down to a car park whose ground lies lower, and the landings that come down to a path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSides, lowerLandings, slopeToLots } from '../../tools/lib/roads/lotslopes.mjs';
import { skirts } from '../../tools/lib/roads/ground.mjs';
import { SURFACE, decodeRoads, makeLine, netToRoads, roadSurface, roadTiles } from '../../src/shared/road.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { pointInRing, ringArea } from '../../src/shared/poly.js';
import { handNet } from './hand-roads.js';

// The carpark's aisle, all of it car park, whose apron ends at z = -5.6 between x = -3 and 3, over ground at `ground`.
function mouth(ground, { paved = (x, z) => z < -5.6, up = 0.4 } = {}) {
  const h = handNet('carpark', { stage: 'walks' }), { minX, minZ, maxX, maxZ } = h.grid.bounds, nx = (maxX - minX) / 4 + 1, nz = (maxZ - minZ) / 4 + 1;
  h.net.edges[2].lot = [[0, 44.4]];
  h.net.paved = { at: paved };
  for (const j of h.junctions.list) for (const p of j.polys) p.y = p.y.map(() => up);
  const cm = Array.from({ length: nx * nz }, (_, k) => Math.round(ground(minX + (k % nx) * 4, minZ + Math.floor(k / nx) * 4) * 100));
  const lattice = Object.assign(Int16Array.from(cm), { minX, minZ, nx, nz });
  skirts(h.net, h.junctions, h.walks, lattice);
  const made = slopeToLots(h.net, h.junctions, h.walks, lattice);
  return { ...h, lattice, made, slopes: h.junctions.list.filter((j) => j.kind === 'slope').map((j) => j.polys[0]) };
}
const corners = (p) => p.y.map((y, v) => [p.p[2 * v], p.p[2 * v + 1], y]);

test('a mouth that stands over a car park gets a slope of asphalt whose foot is in the ground', () => {
  const { made, slopes: [poly] } = mouth(() => 0);
  assert.equal(made, 1);
  assert.equal(poly.c, SURFACE.ASPHALT);
  assert.ok(ringArea(poly.p) < 0, 'counter-clockwise from above');
  // from the mouth, 0.4 up, to under the ground at no more than 1 in 3
  const out = Math.min(...corners(poly).map(([, z]) => z));
  assert.ok(out < -5.6 - 1.2 && out > -5.6 - 1.5, `the foot is at ${out}`);
  for (const [, z, y] of corners(poly)) assert.ok(z < -5.7 ? y < 0 : y <= 0.4 && y > 0.35, `${y} at z ${z}`);
  let area = 0;
  for (let i = 0; i < poly.t.length; i += 3) area += ringArea(poly.t.slice(i, i + 3).flatMap((v) => corners(poly)[v].slice(0, 2)));
  assert.ok(Math.abs(area - ringArea(poly.p)) < 1e-6, 'its triangles cover it');
});

test('a side with a slope has no skirt under it, and the other sides keep theirs', () => {
  // the car park comes round the apron as far as z = -4.5
  const paved = (x, z) => z < -4.5, h = mouth(() => 0, { paved }), all = mouth(() => 0, { paved: () => false });
  const sides = ({ junctions: { list: [{ polys: [p] }] } }) => p.skirt.map(([v]) => [0, 1].map((k) => (p.p[2 * v + k] + p.p[2 * ((v + 1) % p.y.length) + k]) / 2));
  assert.ok(h.made > 1);
  assert.ok(sides(all).some(([x, z]) => paved(x, z)));
  assert.deepEqual(sides(h).filter(([x, z]) => paved(x, z)), []);
  // the mouth itself had none
  assert.equal(sides(h).length, sides(all).length - (h.made - 1));
});

test('no slope where the road ends level with the car park, over grass, or at another road', () => {
  assert.equal(mouth(() => 0.35).made, 0);
  assert.equal(mouth(() => 0, { paved: () => false }).made, 0);
  const h = handNet('carpark', { stage: 'walks' });
  h.net.paved = null;
  assert.equal(slopeToLots(h.net, h.junctions, h.walks, h.lattice ?? { minX: 0, minZ: 0, nx: 2, nz: 2 }), 0);
  // the aisle's own ribbon starts at the mouth
  const joined = mouth(() => 0);
  joined.net.edges[2].lot = [];
  joined.junctions.list = joined.junctions.list.filter((j) => j.kind !== 'slope');
  joined.net.edges[2].line.y.fill(0.4);
  assert.equal(slopeToLots(joined.net, joined.junctions, joined.walks, joined.lattice), 0);
});

test('a slope goes round the sides of the mouth only where the car park does', () => {
  const both = mouth(() => 0).slopes[0], one = mouth(() => 0, { paved: (x, z) => z < -5.6 && x < 3 }).slopes[0];
  assert.ok(Math.max(...corners(both).map(([x]) => x)) > 3.5);
  assert.ok(Math.max(...corners(one).map(([x]) => x)) < 3.05);
  assert.ok(Math.min(...corners(one).map(([x]) => x)) < -3.5);
});

test('on uneven ground little shows through the slopes', () => {
  let worst = 0, sum = 0, seen = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const wave = (k) => Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453 % 1;
    const { slopes, lattice: L } = mouth((x, z) => 0.3 * wave(x / 4 + 37 * (z / 4)), { up: 0.5 });
    const surface = roadSurface({ edges: [], polys: slopes, walks: [] });
    for (let x = -3; x <= 3; x += 0.25) {
      for (let z = -5.7; z > -8; z -= 0.1) {
        const over = latticeHeight(L, L.nx, 4, x - L.minX, z - L.minZ, L.nz) - surface.heightAt(x, z);
        if (over === Infinity) continue;
        seen++;
        worst = Math.max(worst, over);
        sum += Math.max(over - 0.04, 0);
      }
    }
  }
  assert.ok(seen > 4000 && worst < 0.11 && sum / seen < 0.0001, `${seen} samples, ${worst} m at most, ${sum / seen} on average`);
});

test('a slope is the same surface once it is read back from its record', () => {
  const h = mouth((x) => 0.02 * x), built = roadSurface({ edges: [], polys: h.slopes, walks: [] });
  const polys = [...roadTiles(netToRoads(h.net, h.junctions, h.walks))].flatMap(([key, r]) => decodeRoads(r, ...key.split('_').map(Number)).polys);
  const kept = roadSurface({ edges: [], polys, walks: [] });
  let seen = 0;
  for (let x = -4; x <= 4; x += 0.2) {
    for (let z = -5.7; z > -7.5; z -= 0.1) {
      if (!h.slopes.some((p) => pointInRing(p.p, x, z))) continue;
      seen++;
      assert.ok(Math.abs(kept.heightAt(x, z) - built.heightAt(x, z)) < 0.06, `at ${x}, ${z}`);
    }
  }
  assert.ok(seen > 100);
});

// A landing 3 m wide and 6 m deep beside a road whose edge runs along z = 0 at 0.2, on ground at `ground`.
function landing(ground, walks = []) {
  const lattice = Object.assign(new Int16Array(17 * 17), { minX: -32, minZ: -32, nx: 17, nz: 17 });
  for (let k = 0; k < lattice.length; k++) lattice[k] = Math.round(ground(-32 + (k % 17) * 4, -32 + Math.floor(k / 17) * 4) * 100);
  const poly = { id: 0, c: 1, p: [-1.5, 0, -1.5, 6, 1.5, 6, 1.5, 0], y: [0.2, 0.2, 0.2, 0.2], t: [0, 1, 2, 0, 2, 3], free: [0, 1, 2], skirt: [] };
  return { lattice, poly, count: lowerLandings({ list: [{ kind: 'landing', arms: [], polys: [poly] }] }, walks, lattice) };
}

test('the far end of a landing comes down to the path it leads to, and its end at the road stays', () => {
  const { poly, count } = landing(() => 0);
  assert.equal(count, 1);
  assert.deepEqual(poly.y, [0.2, 0.02, 0.02, 0.2]);
});

test('a landing comes down only as far as no ground shows through it', () => {
  // the ground rises to 0.16 beside the road, and lies at 0 from z = 4 on
  const { poly, lattice } = landing((x, z) => (z <= 0 ? 0.16 : 0));
  assert.ok(poly.y[1] < 0.2 && poly.y[2] < 0.2);
  const surface = roadSurface({ edges: [], polys: [poly], walks: [] });
  for (let z = 0.1; z < 6; z += 0.1) assert.ok(latticeHeight(lattice, 17, 4, 32, z + 32, 17) <= surface.heightAt(0, z) + 1e-6, `at z ${z}`);
  const hump = landing((x, z) => (z === 4 ? 0.19 : 0)).poly;
  assert.ok(hump.y[1] > 0.15, `${hump.y}`);
});

test('a landing that leads to a raised walk stays level with it', () => {
  const line = makeLine([-20, 20], [6.5, 6.5], [0.2, 0.2], [0.9, 0.9], [0.9, 0.9]);
  const walk = { edge: 0, o: [0, 40], c: 1, width: 1.8, flags: 0, road: 1, line, strip: [], pave: [], drops: [], skirt: [] };
  const { poly, count } = landing(() => 0, [walk]);
  assert.equal(count, 0);
  assert.deepEqual(poly.y, [0.2, 0.2, 0.2, 0.2]);
});

test('a mouth that stands open over grass gets a skirt down to the ground, and one that a slope closes gets none', () => {
  const grass = mouth(() => 0, { paved: () => false }), [apron] = grass.junctions.list[0].polys;
  const across = (p) => p.y.map((_, v) => v).find((v) => p.p[2 * v + 1] === -5.6 && p.p[2 * ((v + 1) % p.y.length) + 1] === -5.6);
  assert.ok(!apron.skirt.some(([v]) => v === across(apron)));
  assert.ok(closeSides(grass.net, grass.junctions, grass.walks, grass.lattice) >= 1);
  const [, w0, y0, w1, y1] = apron.skirt.find(([v]) => v === across(apron));
  for (const v of [y0, y1]) assert.ok(v < 0 && v > -0.05, `a foot at ${v}`);
  for (const w of [w0, w1]) assert.equal(w, 0.5);
  const sloped = mouth(() => 0), closed = sloped.junctions.list[0].polys[0];
  closeSides(sloped.net, sloped.junctions, sloped.walks, sloped.lattice);
  assert.ok(!closed.skirt.some(([v]) => v === across(closed)));
});

test('an open side of a slope is closed as well, but not over a road just below it', () => {
  const h = mouth(() => 0, { paved: (x, z) => z < -5.6 && Math.abs(x) < 3 }), [slope] = h.slopes;
  assert.equal(slope.skirt.length, 0);
  closeSides(h.net, h.junctions, h.walks, h.lattice);
  assert.equal(slope.skirt.length, 2, 'its two sides, not its head or its foot');
  const beside = mouth(() => 0, { paved: () => false }), [e] = beside.net.edges;
  // a street 0.2 under the mouth, right in front of it
  beside.net.edges.push({ ...e, id: 9, lot: [], parking: [], skirt: [], trim: [0, 0], line: makeLine([-20, 20], [-9.6, -9.6], [0.2, 0.2], [4, 4], [4, 4]) });
  const [apron] = beside.junctions.list[0].polys, was = apron.skirt.length;
  closeSides(beside.net, beside.junctions, beside.walks, beside.lattice);
  assert.equal(apron.skirt.length, was);
});
