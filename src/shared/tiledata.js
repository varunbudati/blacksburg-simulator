// tiledata.js: turns a tile's JSON into building records in world metres, and splits walls where a passage runs
// through them. No DOM, no three.js, so Node tests can load it.
import { splitSegmentByBand, pointInRings } from './poly.js';
import { tileOrigin } from './tilegrid.js';

const FOOT_BELOW = 0.6; // walls reach this far under the lowest ground along the outline
// The bake puts a passage's ends exactly on the outline, so a wall that crosses the band square-on would only touch the
// band's end line. Reaching this far past each end makes the band cut the wall cleanly.
const BAND_REACH = 0.5;

function reach(g) {
  const dx = g.bx - g.ax, dz = g.bz - g.az, L = Math.hypot(dx, dz);
  if (L < 1e-6) return { ax: g.ax, az: g.az, bx: g.bx, bz: g.bz };
  const k = BAND_REACH / L;
  return { ax: g.ax - dx * k, az: g.az - dz * k, bx: g.bx + dx * k, bz: g.bz + dz * k };
}

// Record: { id, name, kind, rings, gaps, base, foot, top } in world metres. Rings stay open, outer first.
export function decodeBuildings(tileJson, tx, tz) {
  const list = tileJson && tileJson.b;
  if (!list) return [];
  const [ox, oz] = tileOrigin(tx, tz);
  const toWorld = f => {
    const out = new Array(f.length);
    for (let i = 0; i < f.length; i += 2) { out[i] = ox + f[i] / 10; out[i + 1] = oz + f[i + 1] / 10; }
    return out;
  };
  return list.map(b => ({
    id: b.id,
    name: b.n ?? null,
    kind: b.k ?? 'yes',
    rings: b.r.map(toWorld),
    gaps: (b.g || []).map(g => ({ ax: ox + g.a[0] / 10, az: oz + g.a[1] / 10, bx: ox + g.b[0] / 10, bz: oz + g.b[1] / 10, w: g.w, c: g.c })),
    base: b.y,
    foot: b.y0 - FOOT_BELOW,
    top: b.y + b.h,
  }));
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

// The clearance of the highest passage whose band (reaching past its ends, as wallSpans does) holds the point; 0 if none.
export function clearanceAt(gaps, x, z) {
  let c = 0;
  for (const g of gaps) {
    const { ax, az, bx, bz } = reach(g), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    const u = ((x - ax) * dx + (z - az) * dz) / L, v = (-(x - ax) * dz + (z - az) * dx) / L;
    if (u >= -0.05 && u <= L + 0.05 && Math.abs(v) <= g.w / 2 + 0.05) c = Math.max(c, g.c);
  }
  return c;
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

// What a passage adds inside a footprint: `sides`, two walls along the edges of its band ({ x0, z0, x1, z1 } each), and
// `ceilings`, flat quads over the part of the band that is inside, each as [x, z] x 4 in a loop.
export function passageParts(rings, gap) {
  const { ax, az, bx, bz } = reach(gap), dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  const sides = [], ceilings = [];
  if (L < 1e-6) return { sides, ceilings };
  const hw = gap.w / 2, nx = (dz / L) * hw, nz = (-dx / L) * hw;
  for (const s of [1, -1]) {
    const px = ax + nx * s, pz = az + nz * s, qx = bx + nx * s, qz = bz + nz * s;
    for (const [t0, t1] of insideIntervals(rings, px, pz, qx, qz)) {
      sides.push({ x0: px + (qx - px) * t0, z0: pz + (qz - pz) * t0, x1: px + (qx - px) * t1, z1: pz + (qz - pz) * t1 });
    }
  }
  for (const [t0, t1] of insideIntervals(rings, ax, az, bx, bz)) {
    const cx0 = ax + dx * t0, cz0 = az + dz * t0, cx1 = ax + dx * t1, cz1 = az + dz * t1;
    ceilings.push([cx0 + nx, cz0 + nz, cx1 + nx, cz1 + nz, cx1 - nx, cz1 - nz, cx0 - nx, cz0 - nz]);
  }
  return { sides, ceilings };
}
