// treelist.mjs: the bake's whole tree list, as a pure function: the mapped OpenStreetMap trees that survive the
// data-error rules, plus the trees scattered through the woods, with at most `cap` trees in any tile (a number, or one for each tile).
import { pointInRings } from '../../src/shared/poly.js';
import { scatterTrees, treeHeight } from './scatter.mjs';

// Path kinds whose drawn strip must stay clear of mapped trunks. A town street loses only the trunks well inside it; wider
// roads keep their median and verge trees.
const CLEAR_KINDS = new Set(['walk', 'steps']);
const NARROW_ROAD = 6; // metres
const STREET = 8;      // metres: the widest road that has no median
const VERGE = 0.75;    // metres in from a street's edge where a mapped tree is taken to be beside it

function distToLine(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const dx = pts[i + 2] - pts[i], dz = pts[i + 3] - pts[i + 1], len2 = dx * dx + dz * dz;
    const t = len2 ? Math.max(0, Math.min(1, ((x - pts[i]) * dx + (z - pts[i + 1]) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - pts[i] - dx * t, z - pts[i + 1] - dz * t));
  }
  return best;
}

// How far from the middle of a path a mapped trunk is dropped; below zero where none is.
const clearOf = (p) => {
  if (CLEAR_KINDS.has(p.k) || (p.k === 'road' && p.w < NARROW_ROAD)) return p.w / 2;
  return p.k === 'road' && p.w <= STREET ? p.w / 2 - VERGE - 0.05 : -1;
};
const inStrip = (x, z, paths) => paths.some((p) => distToLine(x, z, p.pts) <= clearOf(p));

// mapped:    [{ x, z, kind }] world metres.
// woods:     [{ rings, leaf? }] (see scatterTrees).
// buildings: [[ring, ...holes]] footprints, flat world-metre rings.
// blockAreas: [[ring, ...holes]] water, pitch, paving and parking areas: scattered trees stay out of them.
// paths:     [{ k, w, pts }].
// taken:     (x, z) => true where no trunk may stand: on a carriageway or a junction.
// Returns { trees, stats } where each tree is { x, z, tx, tz, xdm, zdm, h, kind, mapped } and `trees` is sorted by tile,
// then position. A mapped tree is dropped when its trunk is inside a building footprint, or inside the drawn strip of a
// walk, steps, or a road narrower than 6 m, or more than 0.75 m inside a road of up to 8 m. Scattered trees fill what is
// left of each tile's cap, thinned evenly.
export function assembleTrees({ mapped, woods, buildings, blockAreas = [], paths, taken = () => false, tileRange, keys, size, seed = 1, cap = 1200 }) {
  const { tx0, tz0, tx1, tz1 } = tileRange;
  const boxes = buildings.map((rings) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < rings[0].length; i += 2) { x0 = Math.min(x0, rings[0][i]); x1 = Math.max(x1, rings[0][i]); z0 = Math.min(z0, rings[0][i + 1]); z1 = Math.max(z1, rings[0][i + 1]); }
    return { rings, x0, x1, z0, z1 };
  });
  const stats = { mapped: 0, droppedInBuildings: 0, droppedOnPaths: 0, scattered: 0, busiest: 0 };
  const out = [];
  const perTile = new Map();
  const place = (x, z, kind, isMapped) => {
    const gx = Math.round(x * 10), gz = Math.round(z * 10);
    const tx = Math.floor(gx / (size * 10)), tz = Math.floor(gz / (size * 10));
    if (tx < tx0 || tx > tx1 || tz < tz0 || tz > tz1 || (keys && !keys.has(`${tx}_${tz}`))) return;
    const xdm = gx - tx * size * 10, zdm = gz - tz * size * 10;
    out.push({ x, z, tx, tz, xdm, zdm, h: treeHeight(xdm, zdm), kind, mapped: isMapped });
    const k = `${tx}_${tz}`;
    perTile.set(k, (perTile.get(k) || 0) + 1);
  };
  for (const m of mapped) {
    if (boxes.some((b) => m.x >= b.x0 && m.x <= b.x1 && m.z >= b.z0 && m.z <= b.z1 && pointInRings(b.rings, m.x, m.z))) { stats.droppedInBuildings++; continue; }
    if (taken(m.x, m.z) || inStrip(m.x, m.z, paths)) { stats.droppedOnPaths++; continue; }
    place(m.x, m.z, m.kind, true);
  }
  stats.mapped = out.length;
  const blockers = {
    taken,
    rings: [...buildings.map((r) => r[0]), ...blockAreas],
    lines: paths.map((p) => ({ pts: p.pts, w: p.w })),
    points: out.map((t) => [t.x, t.z]), // the mapped trees that stayed
  };
  for (const [x, z, , kind] of scatterTrees(woods, blockers, seed, { cap, reserved: perTile, size })) place(x, z, kind, false);
  stats.scattered = out.length - stats.mapped;
  stats.busiest = Math.max(0, ...perTile.values());
  out.sort((a, b) => a.tx - b.tx || a.tz - b.tz || a.xdm - b.xdm || a.zdm - b.zdm);
  return { trees: out, stats };
}
