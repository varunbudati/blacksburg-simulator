import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillGaps, standsOver } from '../../tools/lib/roads/gaps.mjs';
import { SURFACE, netToRoads, roadSurface } from '../../src/shared/road.js';
import { tinyNet } from './tiny-net.js';

// two one-way halves side by side, their paving `gap` metres apart (each is 4.8 m wide)
function halves(gap, more, lower = 0) {
  const z = 4.8 + gap;
  const made = tinyNet([
    { pts: [[-30, 0], [30, 0]], tags: { oneway: 'yes' } },
    { pts: [[30, z], [-30, z]], tags: { oneway: 'yes' } },
    // a junction to hang the fill on, well away
    { pts: [[60, 0], [90, 0]] }, { pts: [[60, 0], [60, 30]] }, { pts: [[60, 0], [60, -30]] },
  ]);
  if (lower) made.net.edges.find((e) => e.line.z[0] > 1).line.y.fill(-lower);
  const added = fillGaps(made.net, made.junctions, more);
  const surface = roadSurface(netToRoads(made.net, made.junctions, []));
  return { ...made, added, at: (x, v) => surface.heightAt(x, v) };
}

test('a strip of ground under 1.2 m between two carriageways is paved over its whole width and length', () => {
  const { at } = halves(0.8);
  for (let x = -29; x <= 29; x += 0.5) {
    for (let z = 2.35; z <= 3.25; z += 0.05) assert.ok(at(x, z) > -0.03, `ground at ${x}, ${z.toFixed(2)}`);
  }
});

test('a median of 2 m stays', () => {
  const { at, added } = halves(2);
  assert.equal(added, 0);
  assert.equal(at(0, 3.4), -Infinity);
});

test('plain ground between two carriageways stays', () => {
  const { added } = halves(0.8, { plain: [[-40, -10, 40, -10, 40, 15, -40, 15]] });
  assert.equal(added, 0);
});

test('a filled strip hardly laps the paving beside it, and lies just under it', () => {
  const { junctions } = halves(0.8);
  const fills = junctions.list.flatMap((j) => j.polys).filter((p) => p.fill);
  assert.ok(fills.length > 0);
  for (const p of fills) {
    for (let i = 0; i < p.y.length; i++) {
      assert.ok(p.p[2 * i + 1] > 2.4 - 0.2 && p.p[2 * i + 1] < 3.2 + 0.2, `corner at z ${p.p[2 * i + 1]}`);
      assert.ok(p.y[i] <= 0 && p.y[i] >= -0.02);
    }
  }
});

test('a hairline of ground between two edges is paved along its whole length', () => {
  const { at } = halves(0.12);
  for (let x = -29; x <= 29; x += 0.1) assert.ok(at(x, 2.46) > -0.03, `ground at ${x.toFixed(2)}`);
});

test('a fill that would stand over lower paving as a lip is told from one that lies on its own', () => {
  const square = (y) => [[[0, y, 0], [4, y, 0], [4, y, 4]], [[0, y, 0], [4, y, 4], [0, y, 4]]];
  const fill = { p: [1, 1, 3, 1, 3, 3], y: [0.5, 0.5, 0.5], t: [0, 1, 2] };
  assert.equal(standsOver(fill, square(0)), true);
  assert.equal(standsOver(fill, [...square(0), ...square(0.5)]), false);
  assert.equal(standsOver(fill, []), false);
});

test('where one paving lies a little below the edge of another, it is carried on under that edge', () => {
  // two carriageways that just overlap, the second 2 cm lower
  const { junctions } = halves(-0.01, undefined, 0.02);
  const under = junctions.list.flatMap((j) => j.polys).filter((p) => p.fill && Math.min(...p.p.filter((_, i) => i % 2)) < 2.35);
  assert.ok(under.length > 0, 'nothing under the higher edge');
  // at the lower height, so that it stands on neither
  for (const p of under) for (const y of p.y) assert.ok(y < -0.02 && y > -0.045, `a corner at ${y}`);
});

test('a long crack round a bend is paved with few long strips, not one for every stretch of an edge', () => {
  // two one-way halves round the same quarter circle, a few centimetres apart
  const arc = (r) => Array.from({ length: 13 }, (_, i) => [r * Math.cos((i * Math.PI) / 24), r * Math.sin((i * Math.PI) / 24)].map((v) => Math.round(v * 1000) / 1000));
  const made = tinyNet([
    { pts: arc(60), tags: { oneway: 'yes' } },
    { pts: arc(64.92).reverse(), tags: { oneway: 'yes' } },
    { pts: [[60, -60], [90, -60]] }, { pts: [[60, -60], [60, -30]] }, { pts: [[60, -60], [60, -90]] },
  ]);
  const added = fillGaps(made.net, made.junctions);
  assert.ok(added > 0 && added <= 14, `${added} pieces for 98 m`);
});

test('no fill stands over the paving under it, however the two sides differ in height', () => {
  for (const [gap, lower] of [[0.8, 0.3], [0.12, 0.3], [0.12, 0.05], [-0.01, 0.05], [-0.2, 0.07]]) {
    const { junctions, net } = halves(gap, undefined, lower);
    const older = roadSurface(netToRoads(net, { list: junctions.list.map((j) => ({ ...j, polys: j.polys.filter((p) => !p.fill) })) }, []));
    for (const p of junctions.list.flatMap((j) => j.polys).filter((q) => q.fill)) {
      for (let i = 0; i < p.t.length; i += 3) {
        for (const [u, v] of [[1 / 3, 1 / 3], [0.9, 0.05], [0.05, 0.9], [0.05, 0.05], [0.5, 0.48]]) {
          const [x, y, z] = [p.p[2 * p.t[i]], p.y[p.t[i]], p.p[2 * p.t[i] + 1]].map((a, k) => {
            const at = (n) => [p.p[2 * p.t[i + n]], p.y[p.t[i + n]], p.p[2 * p.t[i + n] + 1]][k];
            return a + (at(1) - a) * u + (at(2) - a) * v;
          });
          const h = older.heightAt(x, z, y + 0.4);
          assert.ok(h === -Infinity || y - h < 0.03, `gap ${gap}, step ${lower}: ${(y - h).toFixed(3)} m over the paving at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
      }
    }
  }
});

test('every fill has a surface there is, and between gravel roads it is gravel', () => {
  const gravel = { surface: 'gravel' };
  const made = tinyNet([
    { pts: [[-30, 0], [30, 0]], tags: { oneway: 'yes', ...gravel } },
    { pts: [[30, 5.6], [-30, 5.6]], tags: { oneway: 'yes', ...gravel } },
    // a gravel junction with a side road that runs close by, so that a fill takes corners off its polygon too
    { pts: [[60, 0], [90, 0]], tags: gravel }, { pts: [[60, 0], [60, 30]], tags: gravel }, { pts: [[60, 0], [60, -30]], tags: gravel },
    { pts: [[65.6, 30], [65.6, 2], [80, 5.6]], tags: gravel },
  ]);
  fillGaps(made.net, made.junctions);
  const fills = made.junctions.list.flatMap((j) => j.polys).filter((p) => p.fill);
  assert.ok(fills.length > 0);
  for (const p of fills) assert.equal(p.c, SURFACE.GRAVEL);
});
