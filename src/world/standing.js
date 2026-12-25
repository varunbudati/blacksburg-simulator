// standing.js: may a post stand here? What of a tile a post keeps clear of, asked by the signs and, when their places
// are worked out, by the street lamps (tools/lib/lamps.mjs). Pure.
import { sample, project, edgeRuns } from '../shared/road.js';
import { trunksOf } from '../shared/trunks.js';
import { blockedAt, RIM } from '../shared/nodrive.js';
import { pointInRing, pointInRings } from '../shared/poly.js';
import { tileOrigin } from '../shared/tilegrid.js';

const WIDE = 1.5, PAST = 1.2;    // m: the narrowest paving a post may stand on, and what it leaves to pass by

const boxOf = (xs, zs, pad = 0) => [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad];
const outside = (b, x, z, r) => x + r < b[0] || z + r < b[1] || x - r > b[2] || z - r > b[3];
const inPoly = (p, x, z) => {
  for (let i = 0; i + 2 < p.t.length; i += 3) {
    const a = p.t[i], b = p.t[i + 1], c = p.t[i + 2], ax = p.p[2 * a], az = p.p[2 * a + 1];
    const bx = p.p[2 * b] - ax, bz = p.p[2 * b + 1] - az, cx = p.p[2 * c] - ax, cz = p.p[2 * c + 1] - az;
    const area = bx * cz - bz * cx, u = ((x - ax) * cz - (z - az) * cx) / area, v = (bx * (z - az) - bz * (x - ax)) / area;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return true;
  }
  return false;
};

// what of a tile a post must keep clear of
export function groundOf(data) {
  const { tx, tz, json, records = [], roads = {}, roadSurface = null } = data, [ox, oz] = tileOrigin(tx, tz);
  const world = (pts, o) => pts.map((v, i) => o[i % 2] + v / 10);
  const byId = new Map(); // edge -> its pieces
  for (const p of roads.edges ?? []) byId.set(p.id, [...(byId.get(p.id) ?? []), p]);
  return {
    byId,
    surface: roadSurface,
    edges: (roads.edges ?? []).map((p) => ({ p, box: boxOf(p.line.x, p.line.z, 12), runs: edgeRuns(p) })),
    polys: (roads.polys ?? []).filter((p) => !p.walk).map((p) => ({ p, box: boxOf(p.p.filter((_, i) => !(i % 2)), p.p.filter((_, i) => i % 2)) })),
    walks: (roads.walks ?? []).map((w) => ({ w, box: boxOf(w.line.x, w.line.z, 8) })),
    paths: (json?.p ?? []).map((v) => ({ w: v.w ?? 1.8, pts: world(v.pts, [ox, oz]) })),
    water: (json?.a ?? []).filter((a) => a.k === 'water' && a.r?.[0]).map((a) => world(a.r[0], [ox, oz])),
    houses: records.filter((v) => v.rings?.length).map((v) => ({ rings: v.rings, box: boxOf(v.rings[0].filter((_, i) => !(i % 2)), v.rings[0].filter((_, i) => i % 2)) })),
    trunks: trunksOf(json, tx, tz),
  };
}

// The questions asked of the tiles round a place.
export function around(tiles, keys, keep, heightAt) {
  const near = keys.map((k) => tiles.get(k));
  const hit = {};
  // carriageway; with `across`, only road that runs across the way (fx, fz)
  const onRoad = (x, z, across) => {
    for (const t of near) {
      for (const { p, box, runs } of t.edges) {
        if (outside(box, x, z, 0)) continue;
        project(p.line, x, z, hit);
        if (hit.dist > 15 || !runs.some(([a, b]) => hit.s >= a - 1e-3 && hit.s <= b + 1e-3)) continue;
        const q = sample(p.line, hit.s);
        if (hit.dist > (hit.off > 0 ? q.hr : q.hl)) continue;
        if (!across || Math.abs(q.tx * across[0] + q.tz * across[1]) < 0.8) return true;
      }
      if (across) continue;
      for (const { p, box } of t.polys) if (!outside(box, x, z, 0) && inPoly(p, x, z)) return true;
    }
    return false;
  };
  const rim = (x, z, r, f) => f(x, z) || RIM.some(([c, s]) => f(x + c * r, z + s * r));
  // room on the paving: false where the post would stand in a way it narrows too much, or in a kerb's drop
  const walkable = (x, z, r) => {
    for (const t of near) {
      for (const { w, box } of t.walks) {
        if (outside(box, x, z, r)) continue;
        project(w.line, x, z, hit);
        const s = hit.s;
        if (s <= w.line.s[0] + 1e-3 || s >= w.line.s[w.line.n - 1] - 1e-3) continue;
        const half = w.width / 2, value = (list) => (list.length ? list.reduce((v, b) => (b[0] <= s ? b : v), list[0]) : null);
        const strip = value(w.strip), pave = value(w.pave)?.[1] ?? 0;
        // offsets along the line, positive to its right: from the road's side of the paving to its back
        const front = w.road * (half + (strip?.[2] ? strip[1] : 0)), back = -w.road * (half + pave);
        const lo = Math.min(front, back), hi = Math.max(front, back), off = hit.off;
        if (off < lo - r || off > hi + r) continue;
        if (hi - lo < WIDE || Math.max(off - r - lo, hi - off - r) < PAST) return false;
        if (w.drops.some(([a, b]) => s > a - 1 && s < b + 1)) return false;
      }
      for (const { w, pts } of t.paths) {
        for (let i = 2; i < pts.length; i += 2) {
          const ax = pts[i - 2], az = pts[i - 1], dx = pts[i] - ax, dz = pts[i + 1] - az;
          const k = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
          const d = Math.hypot(x - ax - dx * k, z - az - dz * k);
          if (d < w / 2 + r && (w < WIDE || w / 2 + d - r < PAST)) return false;
        }
      }
    }
    return true;
  };
  const height = (x, z, roadY) => {
    let best = -Infinity;
    for (const t of near) {
      const h = t.surface?.heightAt(x, z, roadY + 1.5) ?? -Infinity;
      if (h > best) best = h;
    }
    return best > -Infinity ? best : heightAt(x, z);
  };
  // may a post of radius r stand here, beside a road at height roadY: its ground's height, or null
  const spot = (x, z, r, roadY) => {
    if (rim(x, z, r + 0.15, (a, b) => onRoad(a, b)) || blockedAt(x, z, r + 0.3, keep, () => false)) return null;
    for (const t of near) {
      if (t.water.some((ring) => pointInRing(ring, x, z))) return null;
      for (const { rings, box } of t.houses) if (!outside(box, x, z, r + 0.25) && rim(x, z, r + 0.25, (a, b) => pointInRings(rings, a, b))) return null;
      for (let i = 0; i < t.trunks.length; i += 3) if (Math.hypot(t.trunks[i] - x, t.trunks[i + 1] - z) < t.trunks[i + 2] + r + 0.15) return null;
    }
    if (!walkable(x, z, r)) return null;
    const y = height(x, z, roadY);
    return Math.abs(y - roadY) < 1.5 ? y : null;
  };
  // does a trunk come within `room` of the straight way from a to b
  const trunkIn = ([ax, az], [bx, bz], room) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    return near.some(({ trunks }) => {
      for (let i = 0; i < trunks.length; i += 3) {
        const k = Math.min(Math.max(((trunks[i] - ax) * dx + (trunks[i + 1] - az) * dz) / l2, 0), 1);
        if (Math.hypot(trunks[i] - ax - dx * k, trunks[i + 1] - az - dz * k) < trunks[i + 2] + room) return true;
      }
      return false;
    });
  };
  return { onRoad, walkable, spot, height, trunkIn };
}
