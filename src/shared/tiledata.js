// tiledata.js: turns a tile's JSON into building records in world metres, and splits walls where a passage runs
// through them. No DOM, no three.js, so Node tests can load it.
import { BAND_REACH, passageReach, clipRing, splitSegmentByBand, pointInRings } from './poly.js';
import { tileOrigin } from './tilegrid.js';
import { decodeRoof, lowestRoofOver } from './roofs.js';

export { BAND_REACH };
const FOOT_BELOW = 0.6; // walls reach this far under the lowest ground along the outline
// Record: { id, name, kind, main, rings, gaps, base, foot, top, roof } in world metres. Rings stay open, outer first.
// `main` is { area, pitched } of the largest part, on a smaller part of the same relation, else null. `top` is the
// highest point; `roof` is what decodeRoof gives, or null for a flat roof at `top`. When `heightAt(x, z)` (ground
// height in metres) is given, each gap also gets `ceil`: see passageCeiling.
export function decodeBuildings(tileJson, tx, tz, heightAt) {
  const list = tileJson && tileJson.b;
  if (!list) return [];
  const [ox, oz] = tileOrigin(tx, tz);
  const toWorld = f => {
    const out = new Array(f.length);
    for (let i = 0; i < f.length; i += 2) { out[i] = ox + f[i] / 10; out[i + 1] = oz + f[i + 1] / 10; }
    return out;
  };
  return list.map(b => {
    const rings = b.r.map(toWorld), top = b.y + b.h;
    const gaps = (b.g || []).map(g => ({ ax: ox + g.a[0] / 10, az: oz + g.a[1] / 10, bx: ox + g.b[0] / 10, bz: oz + g.b[1] / 10, w: g.w, c: g.c }));
    const roof = b.f ? decodeRoof(b.f, ox, oz, b.y, b.r) : null;
    // under a roof the passage has to stay below its lowest part there, which can be far under the top
    if (heightAt) for (const g of gaps) g.ceil = passageCeiling(rings, g, heightAt, (roof && lowestRoofOver(roof, g)) ?? top);
    return { id: b.id, name: b.n ?? null, kind: b.k ?? 'yes', main: b.m ? { area: b.m[0], pitched: b.m[1] === 1 } : null, rings, gaps, base: b.y, foot: b.y0 - FOOT_BELOW, top, roof };
  });
}

// True when `id` is in the set, or is a later outer ring of a relation whose id is (r123_1 is skipped with r123).
export function isSkipped(id, skipIds) {
  if (!skipIds || skipIds.size === 0) return false;
  if (skipIds.has(id)) return true;
  for (let i = id.indexOf('_'); i > 0; i = id.indexOf('_', i + 1)) if (skipIds.has(id.slice(0, i))) return true;
  return false;
}

// The segment a-b cut at the edges of the passage bands: [{ x0, z0, x1, z1, raised }] from a to b. `raised` is true for
// the pieces inside a band: those stand on the passage ceiling.
export function segmentSpans(ax, az, bx, bz, gaps) {
  let pieces = [{ s: [ax, az, bx, bz], raised: false }];
  for (const g of gaps) {
    const band = { ...passageReach(g), halfW: g.w / 2 };
    const next = [];
    for (const p of pieces) {
      if (p.raised) { next.push(p); continue; }
      const { inside, outside } = splitSegmentByBand(p.s[0], p.s[1], p.s[2], p.s[3], band);
      for (const s of inside) next.push({ s, raised: true });
      for (const s of outside) next.push({ s, raised: false });
    }
    pieces = next;
  }
  const dx = bx - ax, dz = bz - az;
  pieces.sort((p, q) => (p.s[0] - ax) * dx + (p.s[1] - az) * dz - ((q.s[0] - ax) * dx + (q.s[1] - az) * dz));
  return pieces.map(({ s, raised }) => ({ x0: s[0], z0: s[1], x1: s[2], z1: s[3], raised }));
}

// Each edge of an open ring (the closing edge too) as segmentSpans gives it, in ring order.
export function wallSpans(ring, gaps) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i += 2) out.push(...segmentSpans(ring[i], ring[i + 1], ring[(i + 2) % n], ring[(i + 3) % n], gaps));
  return out;
}

// The ceiling height (`ceil`) of the highest passage whose band (reaching past its ends, as wallSpans does) holds the
// point; null if no band does. Gaps need `ceil`.
export function ceilingAt(gaps, x, z) {
  let best = null;
  for (const g of gaps) {
    const { ax, az, bx, bz } = passageReach(g), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    const u = ((x - ax) * dx + (z - az) * dz) / L, v = (-(x - ax) * dz + (z - az) * dx) / L;
    if (u >= -0.05 && u <= L + 0.05 && Math.abs(v) <= g.w / 2 + 0.05 && (best === null || g.ceil > best)) best = g.ceil;
  }
  return best;
}

// Ceiling of a passage in world metres: the highest ground along its band inside the footprint plus its clear height
// `c`, and never above top - 0.5 (`top`: the lowest roof over the passage). The clear height is measured from the ground, so a sloping site does not bury the
// opening. `heightAt(x, z)` is the ground height.
export function passageCeiling(rings, gap, heightAt, top) {
  const { ax, az, bx, bz } = passageReach(gap), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  let hi = -Infinity;
  if (L > 1e-6) {
    const hw = gap.w / 2, nx = (dz / L) * hw, nz = (-dx / L) * hw;
    for (const s of [0, 1, -1]) {
      const px = ax + nx * s, pz = az + nz * s;
      for (const [t0, t1] of insideIntervals(rings, px, pz, px + dx, pz + dz)) {
        const n = Math.max(1, Math.ceil(((t1 - t0) * L) / 1));
        for (let k = 0; k <= n; k++) { const t = t0 + ((t1 - t0) * k) / n; hi = Math.max(hi, heightAt(px + dx * t, pz + dz * t)); }
      }
    }
  }
  if (hi === -Infinity) hi = heightAt((gap.ax + gap.bx) / 2, (gap.az + gap.bz) / 2);
  return Math.min(hi + gap.c, top - 0.5);
}

// Pieces of segment s = [x0, z0, x1, z1] outside every band of `others`.
function outsideBands(s, others) {
  let pieces = [s];
  for (const o of others) {
    const band = { ...passageReach(o), halfW: o.w / 2 }, next = [];
    for (const p of pieces) next.push(...splitSegmentByBand(p[0], p[1], p[2], p[3], band).outside);
    pieces = next;
  }
  return pieces.filter(p => Math.hypot(p[2] - p[0], p[3] - p[1]) > 0.05);
}

// The parts of the segment p-q (as parameters 0..1) that lie inside the rings (even-odd).
function insideIntervals(rings, px, pz, qx, qz) {
  const dx = qx - px, dz = qz - pz;
  const ts = [0, 1];
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ex = f[i] - f[j], ez = f[i + 1] - f[j + 1];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((f[j] - px) * ez - (f[j + 1] - pz) * ex) / den;
      const u = ((f[j] - px) * dz - (f[j + 1] - pz) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u < 1) ts.push(t);
    }
  }
  ts.sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    const a = ts[k], b = ts[k + 1];
    if (b - a < 1e-9) continue;
    const m = (a + b) / 2;
    if (!pointInRings(rings, px + dx * m, pz + dz * m)) continue;
    if (out.length && Math.abs(out[out.length - 1][1] - a) < 1e-9) out[out.length - 1][1] = b;
    else out.push([a, b]);
  }
  return out;
}

// What a passage adds inside a footprint: `sides`, walls along the two edges of its band ({ x0, z0, x1, z1 } each, minus
// the bands of `others`, the building's other passages, which cross it); `ends`, the same for the line across each end of the
// band (`end` is 'a' or 'b'): only the part inside the footprint, so an end that lies inside the building is closed, and
// an oblique mouth leaves no slot; and `ceilings`: the band rectangle clipped to
// the footprint, as a list of one polygon with holes, [outer, ...holes] (flat [x, z, ...] rings), or an empty list.
export function passageParts(rings, gap, others = []) {
  const { ax, az, bx, bz } = passageReach(gap), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  const sides = [], ends = [], ceilings = [];
  if (L < 1e-6) return { sides, ends, ceilings };
  const hw = gap.w / 2, nx = (dz / L) * hw, nz = (-dx / L) * hw;
  for (const s of [1, -1]) {
    const px = ax + nx * s, pz = az + nz * s, qx = bx + nx * s, qz = bz + nz * s;
    for (const [t0, t1] of insideIntervals(rings, px, pz, qx, qz)) {
      const seg = [px + (qx - px) * t0, pz + (qz - pz) * t0, px + (qx - px) * t1, pz + (qz - pz) * t1];
      for (const o of outsideBands(seg, others)) sides.push({ x0: o[0], z0: o[1], x1: o[2], z1: o[3] });
    }
  }
  for (const [end, ex, ez] of [['a', ax, az], ['b', bx, bz]]) {
    const px = ex + nx, pz = ez + nz, qx = ex - nx, qz = ez - nz;
    for (const [t0, t1] of insideIntervals(rings, px, pz, qx, qz)) {
      const seg = [px + (qx - px) * t0, pz + (qz - pz) * t0, px + (qx - px) * t1, pz + (qz - pz) * t1];
      for (const o of outsideBands(seg, others)) ends.push({ x0: o[0], z0: o[1], x1: o[2], z1: o[3], end });
    }
  }
  const band = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
  const outer = clipRing(rings[0], band);
  if (outer) {
    const poly = [outer];
    for (let k = 1; k < rings.length; k++) { const h = clipRing(rings[k], band); if (h) poly.push(h); }
    ceilings.push(poly);
  }
  return { sides, ends, ceilings };
}
