// area.mjs: which tiles the bake makes. Without an `area` in world.config.json that is every tile of tileRange; with
// one it is the tiles within `buffer` metres of a boundary. The far range is tileRange grown by farMargin tiles.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeProjector } from '../../src/shared/geo.js';
import { pointInRing } from '../../src/shared/poly.js';
import { tileKey } from '../../src/shared/tilegrid.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function farRange(cfg) {
  const { tx0, tz0, tx1, tz1 } = cfg.tileRange;
  const m = cfg.farMargin ?? 0;
  return { tx0: tx0 - m, tz0: tz0 - m, tx1: tx1 + m, tz1: tz1 + m };
}

function toRect(x, z, x0, z0, x1, z1) {
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}
function toSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
// True when some part of the segment is inside the rectangle: what is left of it after clipping to each side.
function crosses(ax, az, bx, bz, x0, z0, x1, z1) {
  let lo = 0, hi = 1;
  for (const [d, room] of [[ax - bx, ax - x0], [bx - ax, x1 - ax], [az - bz, az - z0], [bz - az, z1 - az]]) {
    if (d === 0) { if (room < 0) return false; continue; }
    if (d < 0) lo = Math.max(lo, room / d); else hi = Math.min(hi, room / d);
    if (lo > hi) return false;
  }
  return true;
}

// True when the rectangle is within `buffer` of the polygon; a rectangle that touches or lies inside it is at 0.
function near(ring, buffer, x0, z0, x1, z1) {
  if (pointInRing(ring, (x0 + x1) / 2, (z0 + z1) / 2)) return true;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j], az = ring[j + 1], bx = ring[i], bz = ring[i + 1];
    if (crosses(ax, az, bx, bz, x0, z0, x1, z1)) return true;
    // apart, so the shortest way runs from an end of the edge or a corner of the rectangle
    if (toRect(ax, az, x0, z0, x1, z1) <= buffer || toRect(bx, bz, x0, z0, x1, z1) <= buffer) return true;
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) if (toSegment(x, z, ax, az, bx, bz) <= buffer) return true;
  }
  return false;
}

// The keys of the tiles to bake, row by row.
export function bakedKeys(cfg) {
  const { tx0, tz0, tx1, tz1 } = cfg.tileRange;
  let ring = null;
  if (cfg.area) {
    const { toWorld } = makeProjector(cfg);
    ring = JSON.parse(readFileSync(resolve(ROOT, cfg.area.boundary), 'utf8')).ring.flatMap(([lat, lon]) => toWorld(lat, lon));
  }
  const size = cfg.tileSize, keys = [];
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!ring || near(ring, cfg.area.buffer, tx * size, tz * size, (tx + 1) * size, (tz + 1) * size)) keys.push(tileKey(tx, tz));
    }
  }
  return keys;
}
