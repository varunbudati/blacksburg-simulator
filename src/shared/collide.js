// collide.js: walls and circles. Pure: no DOM, no three.js. A wall set is a flat Float32Array of x0, z0, x1, z1 in world
// metres, four numbers per wall. The functions here read those arrays and allocate nothing but their result.
import { wallSpans, passageParts } from './tiledata.js';
import { pointInRings } from './poly.js';
import { tileOrigin, TILE_SIZE, CLIP_MARGIN } from './tilegrid.js';
import { FLAG, WALK_FLAG, decodeRoads, underDecks } from './road.js';

const PASSES = 2;        // resolveCircle sweeps the walls this many times, so a corner of two walls settles
const RING_STEP = 0.75;  // findOpenGround: spacing of its search rings, and of its steps toward the target
const SEARCH_MAX = 12;   // findOpenGround: how far its ring search goes
const WALK_MAX = 5000;   // findOpenGround: cap on steps toward the target, so it always ends

// Push a circle of radius r out of every wall, and out of every circle of `circleSets`, flat arrays of x, z, r (tree
// trunks, cars). Two passes over all of them, the walls having the last word in each. A centre exactly on a wall is
// pushed to the wall's left, and one on a circle's centre toward +x, which is arbitrary but rare.
export function resolveCircle(x, z, r, wallSets, circleSets = []) {
  const r2 = r * r;
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (let s = 0; s < circleSets.length; s++) {
      const c = circleSets[s];
      for (let i = 0; i + 2 < c.length; i += 3) {
        const dx = x - c[i], dz = z - c[i + 1], reach = r + c[i + 2], d2 = dx * dx + dz * dz;
        if (d2 >= reach * reach) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-9) { const k = (reach - d) / d; x += dx * k; z += dz * k; } else x += reach;
        moved = true;
      }
    }
    for (let s = 0; s < wallSets.length; s++) {
      const w = wallSets[s];
      for (let i = 0; i + 3 < w.length; i += 4) {
        const ax = w[i], az = w[i + 1], bx = w[i + 2], bz = w[i + 3];
        if ((x + r < ax && x + r < bx) || (x - r > ax && x - r > bx) || (z + r < az && z + r < bz) || (z - r > az && z - r > bz)) continue;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x - (ax + dx * t), pz = z - (az + dz * t), d2 = px * px + pz * pz;
        if (d2 >= r2) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-9) { const k = (r - d) / d; x += px * k; z += pz * k; }
        else { const l = Math.sqrt(l2) || 1; x += (dz / l) * r; z += (-dx / l) * r; }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, z];
}

// The fraction (0..1) along a-b of the first wall it crosses, or null.
export function segmentHit(ax, az, bx, bz, wallSets) {
  const dx = bx - ax, dz = bz - az;
  let best = null;
  for (let s = 0; s < wallSets.length; s++) {
    const w = wallSets[s];
    for (let i = 0; i + 3 < w.length; i += 4) {
      const cx = w[i], cz = w[i + 1], ex = w[i + 2] - cx, ez = w[i + 3] - cz;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue; // parallel
      const t = ((cx - ax) * ez - (cz - az) * ex) / den;
      const u = ((cx - ax) * dz - (cz - az) * dx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
    }
  }
  return best;
}

// Move a point that is inside a footprint to just outside its nearest edge (r beyond it). The rings are open, outer first.
export function pushOutside(x, z, r, rings) {
  let bestD2 = Infinity, bx = x, bz = z;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], az = f[j + 1], dx = f[i] - ax, dz = f[i + 1] - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t, qz = az + dz * t, d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
      if (d2 < bestD2) { bestD2 = d2; bx = qx; bz = qz; }
    }
  }
  if (bestD2 === Infinity) return [x, z];
  const d = Math.sqrt(bestD2);
  if (d < 1e-9) return [bx + r, bz]; // exactly on an edge: any way out will do
  const k = (d + r) / d;
  return [x + (bx - x) * k, z + (bz - z) * k];
}

// A point near (x, z) where isBlocked is false. The point itself if it is open; else the first open point on rings
// RING_STEP apart out to SEARCH_MAX (trying the side toward the target first); else steps toward the target until open,
// then one metre further. Always returns a point.
export function findOpenGround(x, z, isBlocked, towardX, towardZ) {
  if (!isBlocked(x, z)) return [x, z];
  let dirX = towardX - x, dirZ = towardZ - z;
  const dist = Math.hypot(dirX, dirZ);
  if (dist < 1e-9) { dirX = -1; dirZ = 0; } else { dirX /= dist; dirZ /= dist; }
  const base = Math.atan2(dirZ, dirX);
  for (let r = RING_STEP; r <= SEARCH_MAX + 1e-9; r += RING_STEP) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * r) / RING_STEP));
    for (let k = 0; k < n; k++) {
      const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((2 * Math.PI) / n); // alternate either side of the target
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!isBlocked(px, pz)) return [px, pz];
    }
  }
  const steps = Math.min(WALK_MAX, Math.ceil(Math.max(dist, 1) / RING_STEP));
  for (let i = 1; i <= steps; i++) {
    const px = x + dirX * RING_STEP * i, pz = z + dirZ * RING_STEP * i;
    if (!isBlocked(px, pz)) return [px + dirX, pz + dirZ];
  }
  return [x + dirX * RING_STEP * steps, z + dirZ * RING_STEP * steps];
}

// Where to put a player who stands inside a building or water: the nearest open point just outside a wall. The candidates
// are the points r + 0.1 m off each wall on both sides, at the foot of the perpendicular from (x, z) (kept 0.1 m inside the
// wall's ends), tried nearest first. A candidate is blocked when `inside` holds, when it is within r of any wall, or when it
// lies in `ring`, the outer ring of the building the player stood in (so a closed courtyard is never chosen). When all are
// blocked: findOpenGround toward the world origin with the same test. wallSets are the walls near the player.
export function recoverPoint(x, z, r, { inside, wallSets, ring = null }) {
  const blocked = (px, pz) => {
    if (inside(px, pz)) return true;
    if (ring && pointInRings([ring], px, pz)) return true;
    const r2 = r * r;
    for (let s = 0; s < wallSets.length; s++) {
      const w = wallSets[s];
      for (let i = 0; i + 3 < w.length; i += 4) {
        const ax = w[i], az = w[i + 1], dx = w[i + 2] - ax, dz = w[i + 3] - az, l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - ax - dx * t, ez = pz - az - dz * t;
        if (ex * ex + ez * ez < r2) return true;
      }
    }
    return false;
  };
  const cand = []; // flat: px, pz, distance
  const off = r + 0.1;
  for (let s = 0; s < wallSets.length; s++) {
    const w = wallSets[s];
    for (let i = 0; i + 3 < w.length; i += 4) {
      const ax = w[i], az = w[i + 1], dx = w[i + 2] - ax, dz = w[i + 3] - az, L = Math.hypot(dx, dz);
      if (L < 1e-6) continue;
      let t = ((x - ax) * dx + (z - az) * dz) / (L * L);
      const m = 0.1 / L;
      t = m >= 0.5 ? 0.5 : Math.min(Math.max(t, m), 1 - m);
      const fx = ax + dx * t, fz = az + dz * t, nx = (dz / L) * off, nz = (-dx / L) * off;
      cand.push(fx + nx, fz + nz, Math.hypot(fx + nx - x, fz + nz - z), fx - nx, fz - nz, Math.hypot(fx - nx - x, fz - nz - z));
    }
  }
  const order = [];
  for (let i = 0; i < cand.length; i += 3) order.push(i);
  order.sort((p, q) => cand[p + 2] - cand[q + 2]);
  for (const i of order) if (!blocked(cand[i], cand[i + 1])) return [cand[i], cand[i + 1]];
  return findOpenGround(x, z, blocked, 0, 0);
}

// The underDecks of a tile's `r`, or false where it has no deck, which is told without decoding.
function decksOf(r, tx, tz) {
  const some = r?.e?.some((e) => e.f & FLAG.BRIDGE) || r?.w?.some((w) => w.f & WALK_FLAG.DECK) || r?.j?.some((j) => j.d);
  return some ? underDecks(decodeRoads(r, tx, tz)) : false;
}

// The wall array of one tile, from its building records and its JSON. Buildings: every ring's un-raised spans plus the
// side walls and end walls of each passage. Water: the outer ring's edges, except those that lie on the tile's clip rectangle, which
// clipping made and which are not shores. Water coordinates are decimetres from the tile corner; the clip rectangle is the
// tile plus the bake's margin: CLIP_LO..CLIP_HI. Where a shore runs under a deck of the tile's roads it is left out too:
// roadRails has it, for walkers below the deck only.
const CLIP_LO = -CLIP_MARGIN * 10, CLIP_HI = (TILE_SIZE + CLIP_MARGIN) * 10;
// With `boom`, rings marked `low` (waist-high walls) are left out: those are the walls the camera's boom meets.
export function buildTileWalls(records, json, tx, tz, { boom = false } = {}) {
  const out = [];
  const add = (x0, z0, x1, z1) => { if (x0 !== x1 || z0 !== z1) out.push(x0, z0, x1, z1); };
  for (const record of records || []) {
    const rec = record.solid || record; // a landmark's own outline, when it gives one
    for (const ring of rec.rings) {
      if (boom && ring.low) continue;
      for (const s of wallSpans(ring, rec.gaps)) if (!s.raised) add(s.x0, s.z0, s.x1, s.z1);
    }
    for (let g = 0; g < rec.gaps.length; g++) {
      const others = rec.gaps.filter((_, i) => i !== g);
      const parts = passageParts(rec.rings, rec.gaps[g], others);
      for (const s of parts.sides) add(s.x0, s.z0, s.x1, s.z1);
      for (const s of parts.ends) add(s.x0, s.z0, s.x1, s.z1);
    }
  }
  const [ox, oz] = tileOrigin(tx, tz);
  let under; // of the tile's decks, looked up only when there is water
  for (const area of (json && json.a) || []) {
    if (area.k !== 'water' || !area.r || !area.r[0]) continue;
    const f = area.r[0];
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], az = f[j + 1], bx = f[i], bz = f[i + 1];
      const onClip = (ax === CLIP_LO && bx === CLIP_LO) || (ax === CLIP_HI && bx === CLIP_HI) || (az === CLIP_LO && bz === CLIP_LO) || (az === CLIP_HI && bz === CLIP_HI);
      if (onClip) continue;
      const x0 = ox + ax / 10, z0 = oz + az / 10, x1 = ox + bx / 10, z1 = oz + bz / 10;
      under ??= decksOf(json.r, tx, tz);
      let t = 0;
      for (const [t0, t1] of under ? under(x0, z0, x1, z1) : []) {
        if (t0 > t) add(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, x0 + (x1 - x0) * t0, z0 + (z1 - z0) * t0);
        t = t1;
      }
      if (t === 0) add(x0, z0, x1, z1);
      else if (t < 1) add(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, x1, z1);
    }
  }
  return Float32Array.from(out);
}
