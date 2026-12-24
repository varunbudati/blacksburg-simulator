// The drawn shell of a building with a roof is closed: along every edge of its roof faces a wall runs exactly from
// what is below to the roof line (a parapet may stand higher), facing out or down to the lower part, and no wall
// stands anywhere else. Checked on the triangles that are drawn, for the hand-made roofs and every shipped building.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTileBuildings, hash } from '../../src/world/buildings.js';
import { palette } from '../../src/world/look.js';
import { rgb } from '../../src/world/batch.js';
import { PARAPET_H } from '../../src/world/roofs.js';
import { decodeBuildings, ceilingAt, wallSpans } from '../../src/shared/tiledata.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { lowestRoofOver } from '../../src/shared/roofs.js';
import { HAND, Y, Y0 } from './hand-roofs.js';

const TOL = 0.003; // m: positions are 32-bit floats
const trim = rgb(palette.trim);

// The triangles of one building, sorted: walls (upright, not trim) and roof (facing up, not trim).
function parts(rec, json) {
  const g = buildTileBuildings({ records: [rec], json }).geometry;
  const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, I = g.index.array;
  const walls = [], roof = [];
  for (let k = 0; k < I.length; k += 3) {
    const a = 3 * I[k];
    if (Math.abs(C[a] - trim[0]) < 1e-5 && Math.abs(C[a + 1] - trim[1]) < 1e-5 && Math.abs(C[a + 2] - trim[2]) < 1e-5) continue;
    const p = [0, 1, 2].map((i) => [P[3 * I[k + i]], P[3 * I[k + i] + 1], P[3 * I[k + i] + 2]]);
    const n = [N[a], N[a + 1], N[a + 2]];
    if (Math.abs(n[1]) < 1e-6) walls.push({ p, n });
    else if (n[1] > 0) roof.push({ p, n });
  }
  return { walls, roof };
}

// The heights a wall triangle covers on the vertical line at (x, z), or null. (dx, dz) is the direction of the line in
// plan that the triangle has to lie on.
function cover({ p }, x, z, dx, dz) {
  const at = [];
  for (const q of p) {
    if (Math.abs((q[0] - x) * dz - (q[2] - z) * dx) > TOL) return null;
    at.push([(q[0] - x) * dx + (q[2] - z) * dz, q[1]]);
  }
  const ys = [];
  for (let i = 0; i < 3; i++) {
    const [s0, y0] = at[i], [s1, y1] = at[(i + 1) % 3];
    if ((s0 <= 0 && s1 >= 0) || (s1 <= 0 && s0 >= 0)) {
      if (s0 === s1) ys.push(y0, y1);
      else ys.push(y0 + ((y1 - y0) * (0 - s0)) / (s1 - s0));
    }
  }
  if (!ys.length) return null;
  const lo = Math.min(...ys), hi = Math.max(...ys);
  return hi - lo > 1e-4 ? [lo, hi] : null;
}

// What is wrong with the shell of one record, as a list of sentences.
function holes(rec, json) {
  const problems = [], { walls, roof: tops } = parts(rec, json), lift = hash(rec.id) * 0.05;
  const edges = new Map();
  const name = (a, b) => `${a[0].toFixed(1)},${a[1].toFixed(1)},${b[0].toFixed(1)},${b[1].toFixed(1)}`;
  for (const { xz, y } of rec.roof.faces) {
    for (let i = 0; i < y.length; i++) {
      const j = (i + 1) % y.length, a = [xz[2 * i], xz[2 * i + 1]], b = [xz[2 * j], xz[2 * j + 1]];
      edges.set(name(a, b), { a, b, ya: y[i], yb: y[j] });
    }
  }
  const gaps = rec.gaps;
  for (const { a, b, ya, yb } of edges.values()) {
    const other = edges.get(name(b, a)), L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    const out = [dz, -dx];
    for (const t of [0.5, 0.15, 0.85]) {
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, h = ya + (yb - ya) * t;
      const below = other ? other.yb + (other.ya - other.yb) * t : null;
      if (other && h < below - TOL) continue; // the other face's wall: checked from its side
      let low = below === null ? rec.foot : below + lift, high = h + lift;
      if (below === null) {
        const spans = wallSpans([a[0], a[1], b[0], b[1]], gaps).slice(0);
        if (spans.some((s) => s.raised && (x - s.x0) * (x - s.x1) + (z - s.z0) * (z - s.z1) <= 0)) low = Math.min(ceilingAt(gaps, x, z), high);
      }
      const here = [], behind = [];
      for (const w of walls) {
        const c = cover(w, x, z, dx, dz);
        if (c) (w.n[0] * out[0] + w.n[2] * out[1] > 0 ? here : behind).push(c);
      }
      const where = `${rec.id} at ${x.toFixed(2)},${z.toFixed(2)}`;
      const tall = ([lo, hi]) => hi - lo > TOL;
      if (behind.some(tall)) problems.push(`${where}: a wall faces the wrong way`);
      if (other && h - below < TOL) {
        if (here.some(tall)) problems.push(`${where}: a wall where the two roofs meet`);
        continue;
      }
      if (high - low < TOL) continue;
      here.sort((p, q) => p[0] - q[0]);
      let from = here[0]?.[0], to = here[0]?.[1];
      let gap = false;
      for (const [lo, hi] of here.slice(1)) { gap ||= lo > to + TOL; to = Math.max(to, hi); }
      const meets = Math.abs(to - high) < TOL || Math.abs(to - high - PARAPET_H) < TOL;
      if (!here.length) problems.push(`${where}: no wall from ${low.toFixed(2)} to ${high.toFixed(2)}`);
      else if (gap || Math.abs(from - low) > TOL || !meets) problems.push(`${where}: wall ${from.toFixed(4)} to ${to.toFixed(4)}, expected ${low.toFixed(4)} to ${high.toFixed(4)}${other ? " step" : ""}`);
    }
  }
  // no wall anywhere but on a roof edge (a passage has walls of its own inside the outline)
  if (!gaps.length) {
    for (const { p } of walls) {
      const x = (p[0][0] + p[1][0] + p[2][0]) / 3, z = (p[0][2] + p[1][2] + p[2][2]) / 3;
      const on = [...edges.values()].some(({ a, b }) => {
        const ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez)));
        return Math.hypot(x - a[0] - t * ex, z - a[1] - t * ez) < TOL;
      });
      if (!on) problems.push(`${rec.id}: a wall away from every roof edge at ${x.toFixed(2)},${z.toFixed(2)}`);
    }
  }
  // every face is covered by roof triangles that use its corners
  const key = (x, y, z) => `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
  const drawn = new Set();
  let area = 0;
  for (const { p } of tops) {
    area += Math.abs((p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) - (p[2][0] - p[0][0]) * (p[1][2] - p[0][2])) / 2;
    for (let i = 0; i < 3; i++) {
      const q = p[i], r = p[(i + 1) % 3];
      drawn.add(`${key(...q)} ${key(...r)}`).add(`${key(...r)} ${key(...q)}`);
    }
  }
  let faces = 0;
  for (const { xz, y } of rec.roof.faces) {
    for (let i = 0; i < y.length; i++) {
      const j = (i + 1) % y.length, k = (i + y.length - 1) % y.length;
      faces += (xz[2 * i] * (xz[2 * j + 1] - xz[2 * k + 1])) / 2;
      const at = (n) => key(Math.fround(xz[2 * n]), Math.fround(y[n] + lift), Math.fround(xz[2 * n + 1]));
      if (!drawn.has(`${at(i)} ${at(j)}`)) problems.push(`${rec.id}: no roof triangle along the edge at ${at(i)}`);
    }
  }
  if (Math.abs(area - Math.abs(faces)) > 0.5) problems.push(`${rec.id}: roof triangles cover ${area.toFixed(1)} of ${faces.toFixed(1)} m2`);
  return problems;
}

test('the shell of each hand-made roof is closed', () => {
  for (const [name, r] of Object.entries(HAND)) {
    const json = { v: 1, b: [{ id: 'w1', k: 'yes', h: 6, y: Y, y0: Y0, r: r.rings, f: r.f }] };
    assert.deepEqual(holes(decodeBuildings(json, 0, 0)[0], json), [], name);
  }
});

test('the shell of every shipped building with a roof is closed', () => {
  const dir = fileURLToPath(new URL('../../public/data/t/', import.meta.url));
  const problems = [];
  let count = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(readFileSync(dir + file, 'utf8')), [tx, tz] = parseKey(file.slice(0, -5));
    for (const rec of decodeBuildings(json, tx, tz)) {
      if (!rec.roof) continue;
      count++;
      // no ground here: the ceilings the drawing falls back to, the clear height above the pad
      rec.gaps = rec.gaps.map((g) => ({ ...g, ceil: Math.min(rec.base + g.c, (lowestRoofOver(rec.roof, g) ?? rec.top) - 0.5) }));
      problems.push(...holes(rec, json));
    }
  }
  assert.ok(count >= 900, `${count} roofs`);
  assert.equal(problems.length, 0, `${problems.length} problems, the first: ${problems.slice(0, 8).join('; ')}`);
});
