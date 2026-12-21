// collide.js: walls and circles. Pure: no DOM, no three.js. A wall set is a flat Float32Array of x0, z0, x1, z1 in world
// metres, four numbers per wall. The functions here read those arrays and allocate nothing but their result.
import { wallSpans, passageParts } from './tiledata.js';
import { tileOrigin } from './tilegrid.js';

const PASSES = 2;        // resolveCircle sweeps the walls this many times, so a corner of two walls settles
const RING_STEP = 0.75;  // findOpenGround: spacing of its search rings, and of its steps toward the target
const SEARCH_MAX = 12;   // findOpenGround: how far its ring search goes
const WALK_MAX = 5000;   // findOpenGround: cap on steps toward the target, so it always ends

// Push a circle of radius r out of every wall. Two passes over all the walls. A centre exactly on a wall is pushed to
// the wall's left, which is arbitrary but rare.
export function resolveCircle(x, z, r, wallSets) {
  const r2 = r * r;
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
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

// The wall array of one tile, from its building records and its JSON. Buildings: every ring's un-raised spans plus the
// two side walls of each passage. Water: the outer ring's edges, except those that lie on the tile's clip rectangle, which
// clipping made and which are not shores. Water coordinates are decimetres from the tile corner; the clip is 0..CLIP.
const CLIP = 2560;
export function buildTileWalls(records, json, tx, tz) {
  const out = [];
  const add = (x0, z0, x1, z1) => { if (x0 !== x1 || z0 !== z1) out.push(x0, z0, x1, z1); };
  for (const rec of records || []) {
    for (const ring of rec.rings) for (const s of wallSpans(ring, rec.gaps)) if (!s.raised) add(s.x0, s.z0, s.x1, s.z1);
    for (let g = 0; g < rec.gaps.length; g++) {
      const others = rec.gaps.filter((_, i) => i !== g);
      for (const s of passageParts(rec.rings, rec.gaps[g], others).sides) add(s.x0, s.z0, s.x1, s.z1);
    }
  }
  const [ox, oz] = tileOrigin(tx, tz);
  for (const area of (json && json.a) || []) {
    if (area.k !== 'water' || !area.r || !area.r[0]) continue;
    const f = area.r[0];
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], az = f[j + 1], bx = f[i], bz = f[i + 1];
      const onClip = (ax === 0 && bx === 0) || (ax === CLIP && bx === CLIP) || (az === 0 && bz === 0) || (az === CLIP && bz === CLIP);
      if (!onClip) add(ox + ax / 10, oz + az / 10, ox + bx / 10, oz + bz / 10);
    }
  }
  return Float32Array.from(out);
}
