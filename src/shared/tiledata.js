// tiledata.js: turns a tile's JSON into building records in world metres, and splits walls where a passage runs
// through them. No DOM, no three.js, so Node tests can load it.
import { splitSegmentByBand, pointInRings } from './poly.js';
import { tileOrigin } from './tilegrid.js';

const FOOT_BELOW = 0.6; // walls reach this far under the lowest ground along the outline
// A passage's baked ends lie near the outline, on either side of it (measured over the whole map: 0.26 to 11.5 m from the
// outer ring; an end lies at most 0.54 m outside it, and some lie about 1.1 m inside). The band reaches this far beyond each end along its line, so the wall it
// crosses is always cut. wallSpans, passageParts, ceilingAt and passageCeiling all use this one value; collision does too.
export const BAND_REACH = 1.5;

function reach(g) {
  const dx = g.bx - g.ax, dz = g.bz - g.az, L = Math.hypot(dx, dz);
  if (L < 1e-6) return { ax: g.ax, az: g.az, bx: g.bx, bz: g.bz };
  const k = BAND_REACH / L;
  return { ax: g.ax - dx * k, az: g.az - dz * k, bx: g.bx + dx * k, bz: g.bz + dz * k };
}

// Record: { id, name, kind, rings, gaps, base, foot, top } in world metres. Rings stay open, outer first. When
// `heightAt(x, z)` (ground height in metres) is given, each gap also gets `ceil`: see passageCeiling.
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
    if (heightAt) for (const g of gaps) g.ceil = passageCeiling(rings, g, heightAt, top);
    return { id: b.id, name: b.n ?? null, kind: b.k ?? 'yes', rings, gaps, base: b.y, foot: b.y0 - FOOT_BELOW, top };
  });
}

// True when `id` is in the set, or is a later outer ring of a relation whose id is (r123_1 is skipped with r123).
export function isSkipped(id, skipIds) {
  if (!skipIds || skipIds.size === 0) return false;
  if (skipIds.has(id)) return true;
  for (let i = id.indexOf('_'); i > 0; i = id.indexOf('_', i + 1)) if (skipIds.has(id.slice(0, i))) return true;
  return false;
}

// Each edge of an open ring (the closing edge too) as { x0, z0, x1, z1, raised }, in ring order and, within an edge, from
// its start to its end. `raised` is true for the pieces inside a passage band: those stand on the passage ceiling.
export function wallSpans(ring, gaps) {
  const out = [];
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n];
    let pieces = [{ s: [ax, az, bx, bz], raised: false }];
    for (const g of gaps) {
      const band = { ...reach(g), halfW: g.w / 2 };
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
    for (const p of pieces) out.push({ x0: p.s[0], z0: p.s[1], x1: p.s[2], z1: p.s[3], raised: p.raised });
  }
  return out;
}

// The ceiling height (`ceil`) of the highest passage whose band (reaching past its ends, as wallSpans does) holds the
// point; null if no band does. Gaps need `ceil`.
export function ceilingAt(gaps, x, z) {
  let best = null;
  for (const g of gaps) {
    const { ax, az, bx, bz } = reach(g), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    const u = ((x - ax) * dx + (z - az) * dz) / L, v = (-(x - ax) * dz + (z - az) * dx) / L;
    if (u >= -0.05 && u <= L + 0.05 && Math.abs(v) <= g.w / 2 + 0.05 && (best === null || g.ceil > best)) best = g.ceil;
  }
  return best;
}

// Ceiling of a passage in world metres: the highest ground along its band inside the footprint plus its clear height
// `c`, and never above top - 0.5. The clear height is measured from the ground, so a sloping site does not bury the
// opening. `heightAt(x, z)` is the ground height.
export function passageCeiling(rings, gap, heightAt, top) {
  const { ax, az, bx, bz } = reach(gap), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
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
    const band = { ...reach(o), halfW: o.w / 2 }, next = [];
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

// Sutherland-Hodgman: the flat ring clipped to the convex polygon `clip` ([x, z] corners, any orientation). The result
// can be empty, and for a concave ring it may carry zero-width bridges along the clip edges, which cost no area.
function clipRing(ring, clip) {
  let area = 0;
  for (let i = 0, j = clip.length - 1; i < clip.length; j = i++) area += clip[j][0] * clip[i][1] - clip[i][0] * clip[j][1];
  const sign = area >= 0 ? 1 : -1;
  let out = [];
  for (let i = 0; i < ring.length; i += 2) out.push([ring[i], ring[i + 1]]);
  for (let e = 0; e < clip.length && out.length; e++) {
    const a = clip[e], b = clip[(e + 1) % clip.length];
    const side = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = out[(i + 1) % out.length], sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    out = next;
  }
  return out.length >= 3 ? out.flat() : null;
}

// What a passage adds inside a footprint: `sides`, walls along the two edges of its band ({ x0, z0, x1, z1 } each, minus
// the bands of `others`, the building's other passages, which cross it); `ends`, the same for the line across each end of the
// band (`end` is 'a' or 'b'): only the part inside the footprint, so an end that lies inside the building is closed, and
// an oblique mouth leaves no slot; and `ceilings`: the band rectangle clipped to
// the footprint, as a list of one polygon with holes, [outer, ...holes] (flat [x, z, ...] rings), or an empty list.
export function passageParts(rings, gap, others = []) {
  const { ax, az, bx, bz } = reach(gap), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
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
