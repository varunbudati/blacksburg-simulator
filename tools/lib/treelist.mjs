// treelist.mjs: the bake's whole tree list, as a pure function: the mapped OpenStreetMap trees that survive the
// data-error rules, then the trees the laser scan shows (tools/trees.json), then the trees scattered through the woods,
// with at most `cap` trees in any tile (a number, or one for each tile).
import { pointInRings } from '../../src/shared/poly.js';
import { scatterTrees, segmentIndex, treeHeight } from './scatter.mjs';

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

// The scan's trees beside all this.
const WIN = 5;      // metres: a scan tree this near a mapped tree is that tree
const PEAK = 3;     // metres: a mapped tree takes the height of a peak this near
const MOVE = 1.7;   // metres a scan tree is moved off paving at most: 1.5 into the strip and its trunk
const TRUNK = 0.2;  // metres round a tree's middle that its trunk takes
const WALL = 1.3;   // metres: a moved trunk stays this far off a building, as the finder's do
const APART = 1.1;  // metres: and this far from another scan tree
const PLAIN = 6;    // metres round ground kept plain
const THIN = 16;    // metres: the squares over-full tiles are thinned by
const CELL = 16;

// Points { x, z } by place: (x, z, reach) => the nearest within reach, or null.
function nearest(points) {
  const cells = new Map();
  const add = (p) => {
    const k = `${Math.floor(p.x / CELL)} ${Math.floor(p.z / CELL)}`;
    (cells.get(k) || cells.set(k, []).get(k)).push(p);
  };
  points.forEach(add);
  const find = (x, z, reach) => {
    let best = null, d = reach;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        for (const p of cells.get(`${i} ${j}`) || []) if (Math.hypot(p.x - x, p.z - z) <= d) { best = p; d = Math.hypot(p.x - x, p.z - z); }
      }
    }
    return best;
  };
  find.add = add;
  return find;
}

// Polygons [[ring, ...holes]] by place: (x, z) => true inside one.
function insideOf(polys) {
  const cells = new Map();
  for (const rings of polys) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < rings[0].length; i += 2) { x0 = Math.min(x0, rings[0][i]); x1 = Math.max(x1, rings[0][i]); z0 = Math.min(z0, rings[0][i + 1]); z1 = Math.max(z1, rings[0][i + 1]); }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = `${i} ${j}`;
        (cells.get(k) || cells.set(k, []).get(k)).push(rings);
      }
    }
  }
  return (x, z) => (cells.get(`${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`) || []).some((rings) => pointInRings(rings, x, z));
}

// (x, z) => true on one of these flat rings of ground kept plain, or within 6 m of it.
function keptPlain(plain) {
  const inside = insideOf(plain.map((ring) => [ring]));
  const edge = segmentIndex(plain.flatMap((ring) => {
    const out = [];
    for (let i = 0; i < ring.length; i += 2) out.push({ ax: ring[i], az: ring[i + 1], bx: ring[(i + 2) % ring.length], bz: ring[(i + 3) % ring.length], r: PLAIN });
    return out;
  }));
  return (x, z) => inside(x, z) || edge(x, z);
}

// The mapped trees, each with `h`, the height of the scan's peak beside it, where there is one. A tree on or by ground
// kept plain keeps the height it had.
export function scanHeights(mapped, scan, plain = []) {
  const near = nearest(scan), kept = keptPlain(plain);
  return mapped.map((m) => { const p = !kept(m.x, m.z) && near(m.x, m.z, PEAK); return p ? { ...m, h: p.h } : m; });
}

// Where each scan tree stands: -> [{ x, z, h, kind }], counting in `dropped` why the others do not.
function standScan(scan, { stayed, woods, buildings, blockAreas, paved, plain, paths, taken }, dropped) {
  const mapped = nearest(stayed);
  const inBuilding = insideOf(buildings), inWood = insideOf(woods.map((w) => w.rings));
  const inWater = insideOf(blockAreas), inPaved = insideOf(paved), onPlain = keptPlain(plain);
  const edges = (lines, r) => lines.flatMap(([pts, reach]) => {
    const out = [];
    for (let i = 0; i + 3 < pts.length; i += 2) out.push({ ax: pts[i], az: pts[i + 1], bx: pts[i + 2], bz: pts[i + 3], r: reach ?? r });
    return out;
  });
  const onStrip = segmentIndex(edges(paths.map((p) => [p.pts, p.w / 2 + TRUNK])));
  const byWall = segmentIndex(edges(buildings.flatMap((rings) => rings.map((r) => [[...r, r[0], r[1]]])), WALL));
  const onPaving = (x, z) => onStrip(x, z) || [[0, 0], [TRUNK, 0], [-TRUNK, 0], [0, TRUNK], [0, -TRUNK]].some(([a, b]) => taken(x + a, z + b));
  // why no tree may stand here, paving apart
  const barred = (x, z, sure) => (inBuilding(x, z) ? 'building' : inWater(x, z) ? 'water' : inWood(x, z) ? 'wood'
    : onPlain(x, z) ? 'plain' : !sure && inPaved(x, z) ? 'paved' : mapped(x, z, WIN) ? 'mapped' : null);
  const out = [], inStripStill = [];
  const placed = nearest([]);
  const stand = (t, x, z) => {
    const tree = { x, z, h: t.h, kind: t.needle ? 1 : 0 };
    out.push(tree);
    placed.add(tree);
  };
  // the nearest place off the paving, clear of walls and the other scan trees, or null; in whole decimetres, as stored
  const offPaving = (x, z, sure) => {
    for (let d = 0.25; d <= MOVE; d += 0.25) {
      for (let k = 0; k < 16; k++) {
        const px = Math.round((x + d * Math.cos((k * Math.PI) / 8)) * 10) / 10;
        const pz = Math.round((z + d * Math.sin((k * Math.PI) / 8)) * 10) / 10;
        if (!onPaving(px, pz) && !byWall(px, pz) && !placed(px, pz, APART) && !barred(px, pz, sure)) return [px, pz];
      }
    }
    return null;
  };
  for (const t of scan) {
    const why = barred(t.x, t.z, t.sure);
    if (why) dropped[why]++;
    else if (onPaving(t.x, t.z)) inStripStill.push(t);
    else stand(t, t.x, t.z);
  }
  // the moved ones last, so that each knows where all the others stand
  for (const t of inStripStill) {
    const at = offPaving(t.x, t.z, t.sure);
    if (at) stand(t, ...at);
    else dropped.strip++;
  }
  return out;
}

// The order an over-full tile takes scan trees in: the highest of every square first, then the next of each.
function evenly(trees) {
  const squares = new Map();
  for (const t of [...trees].sort((a, b) => b.h - a.h || a.x - b.x || a.z - b.z)) {
    const k = `${Math.floor(t.x / THIN)} ${Math.floor(t.z / THIN)}`;
    const list = squares.get(k) || squares.set(k, []).get(k);
    t.turn = list.push(t);
  }
  return [...trees].sort((a, b) => a.turn - b.turn || b.h - a.h || a.x - b.x || a.z - b.z);
}

// mapped:    [{ x, z, kind, h? }] world metres.
// woods:     [{ rings, leaf? }] (see scatterTrees).
// buildings: [[ring, ...holes]] footprints, flat world-metre rings.
// blockAreas: [[ring, ...holes]] water and pitches: no scanned or scattered tree stands in them.
// paved:     [[ring, ...holes]] paving and parking: no scattered tree, and a scanned one only where the scan is sure.
// plain:     flat rings of ground kept plain: no scanned tree on one or within 6 m.
// scan:      [{ x, z, h, sure, needle }] the trees of tools/trees.json, in world metres.
// paths:     [{ k, w, pts }].
// taken:     (x, z) => true where no trunk may stand: on a carriageway or a junction.
// Returns { trees, stats } where each tree is { x, z, tx, tz, xdm, zdm, h, kind, mapped } and `trees` is sorted by tile,
// then position. A mapped tree is dropped when its trunk is inside a building footprint, or inside the drawn strip of a
// walk, steps, or a road narrower than 6 m, or more than 0.75 m inside a road of up to 8 m. Each tile's cap is filled
// in this order: the mapped trees; the scan's (none within 5 m of a mapped one, none in a mapped wood, one just inside a
// paved strip moved off it), thinned evenly where there are too many; then the scattered ones.
export function assembleTrees({ mapped, woods, buildings, blockAreas = [], paved = [], plain = [], scan = [], paths, taken = () => false, tileRange, keys, size, seed = 1, cap = 1200 }) {
  const { tx0, tz0, tx1, tz1 } = tileRange;
  const boxes = buildings.map((rings) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < rings[0].length; i += 2) { x0 = Math.min(x0, rings[0][i]); x1 = Math.max(x1, rings[0][i]); z0 = Math.min(z0, rings[0][i + 1]); z1 = Math.max(z1, rings[0][i + 1]); }
    return { rings, x0, x1, z0, z1 };
  });
  const stats = { mapped: 0, droppedInBuildings: 0, droppedOnPaths: 0, scan: 0, scanDropped: { building: 0, water: 0, wood: 0, plain: 0, paved: 0, mapped: 0, strip: 0, cap: 0 }, scattered: 0, busiest: 0 };
  const out = [];
  const perTile = new Map();
  // the tile a place falls in, or null where no tile is baked
  const tileAt = (x, z) => {
    const gx = Math.round(x * 10), gz = Math.round(z * 10);
    const tx = Math.floor(gx / (size * 10)), tz = Math.floor(gz / (size * 10));
    if (tx < tx0 || tx > tx1 || tz < tz0 || tz > tz1 || (keys && !keys.has(`${tx}_${tz}`))) return null;
    return { key: `${tx}_${tz}`, tx, tz, xdm: gx - tx * size * 10, zdm: gz - tz * size * 10 };
  };
  const place = (x, z, kind, from, h) => {
    const t = tileAt(x, z);
    if (!t) return;
    const { key, tx, tz, xdm, zdm } = t;
    out.push({ x, z, tx, tz, xdm, zdm, h: h ?? treeHeight(xdm, zdm), kind, mapped: from === 'mapped', ...(from === 'scan' ? { scan: true } : {}) });
    perTile.set(key, (perTile.get(key) || 0) + 1);
  };
  for (const m of mapped) {
    if (boxes.some((b) => m.x >= b.x0 && m.x <= b.x1 && m.z >= b.z0 && m.z <= b.z1 && pointInRings(b.rings, m.x, m.z))) { stats.droppedInBuildings++; continue; }
    if (taken(m.x, m.z) || inStrip(m.x, m.z, paths)) { stats.droppedOnPaths++; continue; }
    place(m.x, m.z, m.kind, 'mapped', m.h);
  }
  stats.mapped = out.length;
  const byTile = new Map();
  for (const t of standScan(scan, { stayed: out, woods, buildings, blockAreas, paved, plain, paths, taken }, stats.scanDropped)) {
    const key = tileAt(t.x, t.z)?.key;
    if (key) (byTile.get(key) || byTile.set(key, []).get(key)).push(t);
  }
  for (const [key, list] of byTile) {
    const room = Math.max(0, (typeof cap === 'function' ? cap(key) : cap) - (perTile.get(key) || 0));
    const take = list.length > room ? evenly(list).slice(0, room) : list;
    stats.scanDropped.cap += list.length - take.length;
    for (const t of take) place(t.x, t.z, t.kind, 'scan', t.h);
  }
  stats.scan = out.length - stats.mapped;
  const blockers = {
    taken,
    rings: [...buildings.map((r) => r[0]), ...blockAreas, ...paved],
    lines: paths.map((p) => ({ pts: p.pts, w: p.w })),
    points: out.map((t) => [t.x, t.z]), // the mapped and scanned trees that stayed
  };
  for (const [x, z, , kind] of scatterTrees(woods, blockers, seed, { cap, reserved: perTile, size })) place(x, z, kind, 'scatter');
  stats.scattered = out.length - stats.mapped - stats.scan;
  stats.busiest = Math.max(0, ...perTile.values());
  out.sort((a, b) => a.tx - b.tx || a.tz - b.tz || a.xdm - b.xdm || a.zdm - b.zdm);
  return { trees: out, stats };
}
