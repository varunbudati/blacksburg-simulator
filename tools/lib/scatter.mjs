// scatter.mjs: trees for the wooded areas of the map, about 200 per hectare. Candidate points sit one per 4 m grid cell,
// anchored at the world origin, each at a random place inside its cell, so the pattern has no rows. A candidate is kept
// with a chance set by low-frequency noise (140 to 260 trees per hectare), and the kept ones are then accepted in rank
// order with a 3 m exclusion (a hard-core point pattern), so trees are never closer than 3 m. Candidates are kept clear
// of buildings, water, pitches, paving, parking, paths and mapped trees.
//
// Pure and deterministic: the same woods, blockers and seed give the same list. Every position comes from a grid cell,
// so a wood cut by a tile edge still agrees on both sides, and two woods that overlap never double a tree.

const CELL = 4;          // metres: one candidate per grid cell
const MIN_GAP = 3.1;     // metres between trees (3 m, plus the 0.1 m the tile data rounds to)
const DENSITY_LO = 140, DENSITY_HI = 260; // trees per hectare, varied by noise
const CALIBRATION = 1.25; // candidates are kept at this multiple of the target, because the exclusion removes some
const NOISE_SCALE = 80;  // metres between noise lattice points
const TILE = 256;
const BUILDING_CLEAR = 1;  // metres kept clear around a building wall
const PATH_CLEAR = 1;      // metres kept clear beyond half a path's width
const INDEX_CELL = 16;

// 0..1 from two cell numbers and a seed.
function cellHash(i, j, seed) {
  let h = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// The tree hash used for mapped trees too: from whole decimetres in the tile.
export function treeHash(xdm, zdm) {
  let h = Math.imul(xdm | 0, 374761393) + Math.imul(zdm | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const treeHeight = (xdm, zdm) => Math.round((7 + treeHash(xdm, zdm) * 7) * 10) / 10;

// Smooth value noise, 0..1.
function noise(x, z, seed) {
  const gx = x / NOISE_SCALE, gz = z / NOISE_SCALE;
  const i = Math.floor(gx), j = Math.floor(gz);
  const fx = gx - i, fz = gz - j;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = cellHash(i, j, seed + 101), b = cellHash(i + 1, j, seed + 101);
  const c = cellHash(i, j + 1, seed + 101), d = cellHash(i + 1, j + 1, seed + 101);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

const bboxOf = (f) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    if (f[i] < x0) x0 = f[i]; if (f[i] > x1) x1 = f[i];
    if (f[i + 1] < z0) z0 = f[i + 1]; if (f[i + 1] > z1) z1 = f[i + 1];
  }
  return { x0, x1, z0, z1 };
};

// Uniform grid of segments, each with the distance within which a point is blocked.
export function segmentIndex(segs) {
  const cells = new Map();
  for (const s of segs) {
    const i0 = Math.floor((Math.min(s.ax, s.bx) - s.r) / INDEX_CELL), i1 = Math.floor((Math.max(s.ax, s.bx) + s.r) / INDEX_CELL);
    const j0 = Math.floor((Math.min(s.az, s.bz) - s.r) / INDEX_CELL), j1 = Math.floor((Math.max(s.az, s.bz) + s.r) / INDEX_CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = `${i},${j}`;
      (cells.get(k) || cells.set(k, []).get(k)).push(s);
    }
  }
  return (x, z) => {
    for (const s of cells.get(`${Math.floor(x / INDEX_CELL)},${Math.floor(z / INDEX_CELL)}`) || []) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, len2 = dx * dx + dz * dz;
      const t = len2 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0;
      const ex = x - (s.ax + dx * t), ez = z - (s.az + dz * t);
      if (ex * ex + ez * ez <= s.r * s.r) return true;
    }
    return false;
  };
}

function insideAny(rings, x, z) {
  let inside = false;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const zi = f[i + 1], zj = f[j + 1];
      if ((zi > z) !== (zj > z) && x < ((f[j] - f[i]) * (z - zi)) / (zj - zi) + f[i]) inside = !inside;
    }
  }
  return inside;
}

// woods:    [{ rings: [outer, ...holes], leaf? }] flat [x, z, ...] rings in world metres; leaf 0 broadleaf, 1 conifer,
//           absent means about 1 in 4 conifer by position.
// blockers: { rings, lines, points, taken }. taken: (x, z) => true where no tree may stand.
// rings: flat rings, or polygons given as an array of flat rings (outer first, then
//           holes), for buildings and for water, pitch, paving and parking areas; lines: [{ pts, w }] path lines with
//           their width in metres; points: [[x, z], ...] mapped trees, each keeping 3 m clear.
// Returns [[x, z, h, kind], ...] sorted by x then z. At most `cap` trees (or `cap("tx_tz")`) per tile of `size` metres, counting the
// `reserved` trees already there (a Map of "tx_tz" -> count, for mapped trees): when a tile is over, the ones that
// ranked thinnest go first, so the thinning is even across the tile.
export function scatterTrees(woods, blockers, seed = 1, { cap = 1200, reserved = new Map(), size = TILE } = {}) {
  const segs = [];
  const polyBoxes = new Map(); // index cell -> polygons whose box touches it
  for (const entry of blockers.rings || []) {
    const poly = typeof entry[0] === 'number' ? [entry] : entry;
    for (const f of poly) for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) segs.push({ ax: f[j], az: f[j + 1], bx: f[i], bz: f[i + 1], r: BUILDING_CLEAR });
    const b = bboxOf(poly[0]);
    for (let j = Math.floor(b.z0 / INDEX_CELL); j <= Math.floor(b.z1 / INDEX_CELL); j++) for (let i = Math.floor(b.x0 / INDEX_CELL); i <= Math.floor(b.x1 / INDEX_CELL); i++) {
      const k = `${i},${j}`;
      (polyBoxes.get(k) || polyBoxes.set(k, []).get(k)).push(poly);
    }
  }
  for (const l of blockers.lines || []) {
    const r = l.w / 2 + PATH_CLEAR;
    for (let i = 0; i + 3 < l.pts.length; i += 2) segs.push({ ax: l.pts[i], az: l.pts[i + 1], bx: l.pts[i + 2], bz: l.pts[i + 3], r });
  }
  for (const [x, z] of blockers.points || []) segs.push({ ax: x, az: z, bx: x, bz: z, r: MIN_GAP });
  const nearSegment = segmentIndex(segs);
  const blocked = (x, z) => {
    for (const poly of polyBoxes.get(`${Math.floor(x / INDEX_CELL)},${Math.floor(z / INDEX_CELL)}`) || []) if (insideAny(poly, x, z)) return true;
    return nearSegment(x, z) || (blockers.taken?.(x, z) ?? false);
  };

  // candidates: one per cell, deduplicated across overlapping woods
  const cands = new Map();
  for (const wood of woods) {
    const b = bboxOf(wood.rings[0]);
    for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
      for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) {
        const key = `${i},${j}`;
        if (cands.has(key)) continue;
        const x = (i + cellHash(i, j, seed)) * CELL, z = (j + cellHash(i, j, seed + 1)) * CELL;
        if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || !insideAny(wood.rings, x, z)) continue;
        const perHa = DENSITY_LO + (DENSITY_HI - DENSITY_LO) * noise(x, z, seed);
        const keep = Math.min(1, (perHa * CALIBRATION * CELL * CELL) / 10000);
        const u = cellHash(i, j, seed + 2);
        if (u >= keep || blocked(x, z)) continue;
        const kind = wood.leaf === 0 || wood.leaf === 1 ? wood.leaf : cellHash(i, j, seed + 3) < 0.25 ? 1 : 0;
        cands.set(key, { x, z, kind, rank: u / keep, i, j });
      }
    }
  }

  // hard-core thinning: best rank first, a candidate is dropped if an accepted tree is within MIN_GAP
  const order = [...cands.values()].sort((p, q) => p.rank - q.rank || p.i - q.i || p.j - q.j);
  const accepted = new Map(); // 4 m cell -> accepted trees in it
  const found = [];
  for (const c of order) {
    let clash = false;
    for (let dj = -1; dj <= 1 && !clash; dj++) {
      for (let di = -1; di <= 1 && !clash; di++) {
        for (const t of accepted.get(`${c.i + di},${c.j + dj}`) || []) if (Math.hypot(t.x - c.x, t.z - c.z) < MIN_GAP) { clash = true; break; }
      }
    }
    if (clash) continue;
    (accepted.get(`${c.i},${c.j}`) || accepted.set(`${c.i},${c.j}`, []).get(`${c.i},${c.j}`)).push(c);
    found.push(c);
  }

  const perTile = new Map();
  for (const t of found) {
    const k = `${Math.floor(Math.round(t.x * 10) / (size * 10))}_${Math.floor(Math.round(t.z * 10) / (size * 10))}`;
    (perTile.get(k) || perTile.set(k, []).get(k)).push(t);
  }
  const kept = [];
  for (const [k, list] of perTile) {
    const room = Math.max(0, (typeof cap === 'function' ? cap(k) : cap) - (reserved.get(k) || 0));
    if (list.length > room) list.sort((p, q) => p.rank - q.rank || p.x - q.x || p.z - q.z);
    kept.push(...list.slice(0, room));
  }
  kept.sort((p, q) => p.x - q.x || p.z - q.z);
  return kept.map((t) => {
    const xdm = Math.round(t.x * 10), zdm = Math.round(t.z * 10);
    return [t.x, t.z, treeHeight(((xdm % 2560) + 2560) % 2560, ((zdm % 2560) + 2560) % 2560), t.kind];
  });
}
