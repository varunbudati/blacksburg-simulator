// ground.mjs: shapes the ground just under the roads, banks it from their verges to the natural ground, and closes
// every free edge down to it. Where no bank fits, that face is a wall. Bake only.
import { latticeHeight } from '../../../src/shared/heightfield.js';
import { pointInRing } from '../../../src/shared/poly.js';
import {
  FLAG, KERB, WALK_FLAG, edgeRuns, netToRoads, offsetPoint, polySkirts, roadSurface, sample, sectionsOf, walkBreaks, walkSection, skirtWidth,
} from '../../../src/shared/road.js';
import { HIGHWAY_RAISE } from './grade.mjs';

const STEP = 4;          // metres between the lattice's nodes
const DROP = 0.09;       // the ground lies this far under a road, and so meets its edge with no step to speak of
const LOT_EASE = 6;      // and comes up to it over this before a car park, where the ground is the road
const INTO = 2;          // the ground keeps its road this far into one, as far as longer brings no more mouths up to level
const ROAD_REACH = 4;    // beyond the paved width, still at the road's height
const WALK_REACH = 4;    // and behind a walk: a verge
const BLEND = 6;         // and then, where no bank may be, back to the raw ground over this
const BANK = 1 / 1.5;    // a bank's rise or fall for each metre out from the verge
const BANK_REACH = 20;   // how far beyond the verge a bank may go
const TOP_VERGE = 2;     // metres of level verge kept beside the upper of two roads that no bank fits between
const SKIRT_WALL = 2;    // a skirt that drops further than this is more face than a bank would leave: the ground behind rises
const BUILDING_CLEAR = 6; // no bank this near a building,
const AREA_CLEAR = 3;    // a car park, water or a playing field,
const PATH_CLEAR = 4;    // or a path that is not beside a road
const POLY_REACH = 4;
const RAISE = 3;         // the most the ground is raised where no bank may be; a cut has no limit
const RISE = 12;         // and the most for a bank
const HIGHWAY = 1;       // the classes up to this (motorway, trunk) are banked higher, HIGHWAY_RAISE m
const ABUT = 8;          // m round the end of a bridge in which the road that leads to it is banked up as high
const LONG_MOVE = 3;     // moves over this are listed
const PLAIN_EDGE = 1;    // plain ground moves this close to a road
const PLAIN_NEAR = 20;   // this close to plain ground, the ground beyond a road's own reach stays as it was
// What the ground keeps under every surface, and how much wider than the surface this holds: a record's lines and heights
// are simpler than the net's, by up to 3 cm in height and 0.15 m in plan.
const CLEAR = 0.06;
const WIDEN = 0.25;
const LOT_CLEAR = 0.02;  // and at a car park, where the ground is the asphalt that carries on, a step of 3 cm at most
const MIN_FREE = 0.2;    // below this share of movable weight a point cannot be lowered: protected ground holds it

const SKIRT_MIN = 0.5, SKIRT_MAX = 4;
const FOOT_UNDER = 0.03; // a skirt's foot goes this far under the ground
const SECTION = 1.25;    // metres between a skirt's breakpoints at most: the ground bends between them
const PROBE = 0.12;      // a surface this close beside an edge means the edge is not free
const NEAR_Y = 1;        // and this close in height: a deck overhead is no neighbour
const LEVEL = 0.2;       // a surface this level under a skirt's least width would have the skirt lie across it
const STAND = 1.5;       // a skirt this far over a surface, or nearer to it, stands on it
const ALONG = 0.2;       // m between the looks down a skirt, from its edge to its foot
const UP = 0.45;         // m: a road's skirt is also the way up to it, and stays where the other surface is further down

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const smooth = (t) => t * t * (3 - 2 * t);
// centimetres, rounded down, forgiving the last bits of a float
const floorCm = (v) => Math.floor(v * 100 + 1e-6) / 100;

// -- shaping --------------------------------------------------------------------------------

// The ends of edges that run on into a junction's surface: Map(edge -> [start, end]). A junction inside a car park has none.
function apronsOf(junctions) {
  const out = new Map();
  for (const j of junctions.list) {
    for (const { edge, end } of j.arms) {
      const line = edge.line, d = Math.max(edge.trim[end] - 0.3, 0), q = sample(line, end ? line.s[line.n - 1] - d : line.s[0] + d);
      if (!j.polys.some((p) => pointInRing(p.p, q.x, q.z))) continue;
      if (!out.has(edge)) out.set(edge, [false, false]);
      out.get(edge)[end] = true;
    }
  }
  return out;
}

// The stretches of an edge's line that the ground is shaped to: all but what is car park, and INTO metres into that from
// where asphalt ends: that of the ribbon, or of the junction that lies where the line is trimmed off.
function shaping(edge, [apron0, apron1] = [false, false]) {
  const line = edge.line, from = line.s[0] + edge.trim[0], to = line.s[line.n - 1] - edge.trim[1];
  let runs = [[line.s[0], line.s[line.n - 1]]];
  for (const [l0, l1] of edge.lot ?? []) {
    const a = apron0 || from < l0 - 0.01 ? Math.max(l0, from) + INTO : l0;
    const b = apron1 || to > l1 + 0.01 ? Math.min(l1, to) - INTO : l1;
    if (b > a) runs = runs.flatMap(([p, q]) => [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([u, v]) => v - u > 1e-3));
  }
  return runs;
}

// 0 where the edge's line is in a car park, up to 1 from LOT_EASE away
const lotFar = (edge, s) => Math.min(LOT_EASE, ...(edge.lot ?? []).map(([a, b]) => Math.max(a - s, s - b, 0))) / LOT_EASE;

// How far under the road the ground lies at s: less and less towards a car park, so no step is left at its edge.
const dropAt = (edge, s) => LOT_CLEAR + (DROP - LOT_CLEAR) * lotFar(edge, s);

// A strand is a run of points { x, z, y (the road's height there), drop (the ground under it), l, r (paved width left
// and right of the line) }.
function strandsOf(net, junctions, walks) {
  const roads = [], paths = [], aprons = apronsOf(junctions);
  for (const e of net.edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    for (const [a, b] of shaping(e, aprons.get(e))) {
      roads.push({ reach: ROAD_REACH, raise: e.cls <= HIGHWAY ? HIGHWAY_RAISE : RAISE, pts: sectionsOf(e.line, a, b).map((s) => { const q = sample(e.line, s); return { x: q.x, z: q.z, y: q.y, drop: dropAt(e, s), l: q.hl, r: q.hr }; }) });
    }
  }
  for (const w of walks) {
    if (w.flags & WALK_FLAG.DECK) continue;
    const half = w.width / 2;
    paths.push({
      reach: WALK_REACH,
      pts: sectionsOf(w.line, w.line.s[0], w.line.s[w.line.n - 1], walkBreaks(w)).map((s) => {
        const q = walkSection(w, s), near = half + q.strip, far = half + q.pave;
        // a walk stands a kerb above its road; the drop at a crossing does not lower the ground
        return { x: q.x, z: q.z, y: sample(w.line, s).y - KERB.high, drop: DROP, l: w.road < 0 ? near : far, r: w.road < 0 ? far : near };
      }),
    });
  }
  return { roads, paths };
}

// The surfaces the ground may not reach, as triangles [x, y, z] * 3, a little wider than they are.
function eachSurface(net, junctions, walks, add) {
  const at = (q, off, y) => { const [x, z] = offsetPoint(q, off); return [x, y, z]; };
  const quad = (a, b, c, d) => { add(a, b, c); add(a, c, d); };
  for (const e of net.edges) {
    const line = e.line;
    const ends = [line.s[0] + e.trim[0], line.s[line.n - 1] - e.trim[1]];
    for (const [from, to] of edgeRuns({ line, ends, lot: e.lot })) {
      const S = sectionsOf(line, from, to);
      for (let k = 0; k + 1 < S.length; k++) {
        const a = sample(line, S[k]), b = sample(line, S[k + 1]);
        // by a car park the ground may come nearer than CLEAR: the difference is added to the height held here
        for (const [q, s] of [[a, S[k]], [b, S[k + 1]]]) q.y += (CLEAR - LOT_CLEAR) * (1 - lotFar(e, s));
        quad(at(a, -a.hl - WIDEN, a.y), at(a, a.hr + WIDEN, a.y), at(b, b.hr + WIDEN, b.y), at(b, -b.hl - WIDEN, b.y));
      }
    }
  }
  for (const w of walks) {
    const S = sectionsOf(w.line, w.line.s[0], w.line.s[w.line.n - 1], walkBreaks(w));
    for (let k = 0; k + 1 < S.length; k++) {
      const a = walkSection(w, S[k]), b = walkSection(w, S[k + 1]);
      const near = (q) => at(q, q.roadEdge + w.road * WIDEN, q.y), far = (q) => at(q, q.back - w.road * WIDEN, q.y);
      quad(near(a), near(b), far(b), far(a));
    }
  }
  for (const j of junctions.list) {
    for (const p of j.polys) {
      const v = (i) => [p.p[2 * i], p.y[i], p.p[2 * i + 1]];
      for (let i = 0; i + 2 < p.t.length; i += 3) add(v(p.t[i]), v(p.t[i + 1]), v(p.t[i + 2]));
    }
  }
}

// Clips a polygon of [u, v, y] to where side(point) >= 0.
function clip(pts, side) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], da = side(a), db = side(b);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    if (db >= 0) out.push(b);
  }
  return out;
}

// The two triangles of a lattice cell, as latticeHeight cuts it: the sides that bound each, its corners and the weight
// of each corner at (u, v).
const HALVES = [
  { sides: [(p) => p[0], (p) => p[1], (p) => 1 - p[0] - p[1]], corners: [[0, 0], [1, 0], [0, 1]], weights: (u, v) => [1 - u - v, u, v] },
  { sides: [(p) => 1 - p[0], (p) => 1 - p[1], (p) => p[0] + p[1] - 1], corners: [[1, 1], [0, 1], [1, 0]], weights: (u, v) => [u + v - 1, 1 - u, 1 - v] },
];

// keep: rings of car parks, water and playing fields. paths: [{ id, pts }] that are walked; used: Map(path id -> the
// stretches of it that became walks).
export function shapeGround(net, junctions, walks, grid, { protect = [], plain = [], buildings = [], keep = [], paths = net.paths ?? [], used = new Map() } = {}) {
  const { minX, minZ, maxX, maxZ } = grid.bounds;
  const nx = Math.round((maxX - minX) / STEP) + 1, nz = Math.round((maxZ - minZ) / STEP) + 1, N = nx * nz;
  const raw = new Float64Array(N);
  const lattice = new Int16Array(N);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) { const k = j * nx + i; raw[k] = grid.at(minX + i * STEP, minZ + j * STEP); lattice[k] = Math.round(raw[k] * 100); }
  }

  // every node of a rectangle of the world
  const nodesIn = (x0, z0, x1, z1, fn) => {
    const i1 = Math.min(nx - 1, Math.floor((x1 - minX) / STEP)), j1 = Math.min(nz - 1, Math.floor((z1 - minZ) / STEP));
    for (let j = Math.max(0, Math.ceil((z0 - minZ) / STEP)); j <= j1; j++) {
      for (let i = Math.max(0, Math.ceil((x0 - minX) / STEP)); i <= i1; i++) fn(j * nx + i, minX + i * STEP, minZ + j * STEP);
    }
  };

  const best = new Float64Array(N).fill(Infinity); // how far outside the full-height zone of the nearest road
  const bestY = new Float64Array(N);
  const held = new Float64Array(N).fill(Infinity); // the lowest road whose paved width holds the node
  const byRoad = new Uint8Array(N);                // within PLAIN_EDGE of a road: plain ground may move there
  const low = new Float64Array(N).fill(-Infinity); // the banks: no lower than the fill from a road above,
  const high = new Float64Array(N).fill(Infinity); // no higher than the cut to a road below
  // the road that holds the ground up most at a node and the one that holds it down most: height, and metres beyond
  const upY = new Float64Array(N), upD = new Float64Array(N), up = new Float64Array(N).fill(-Infinity);
  const downY = new Float64Array(N), downD = new Float64Array(N), down = new Float64Array(N).fill(Infinity);
  const stamp = new Int32Array(N), dist = new Float64Array(N), near = new Float64Array(N), nearY = new Float64Array(N), holds = new Uint8Array(N);
  const most = new Float64Array(N).fill(RAISE);    // how far the ground at the node may be raised
  let strand = 0;
  const lay = ({ pts, reach, raise = RAISE }, isRoad) => {
    strand++;
    const touched = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
      if (!(L > 1e-9)) continue;
      const R = Math.max(a.l, a.r, b.l, b.r) + reach + BANK_REACH;
      nodesIn(Math.min(a.x, b.x) - R, Math.min(a.z, b.z) - R, Math.max(a.x, b.x) + R, Math.max(a.z, b.z) + R, (k, x, z) => {
        const free = ((x - a.x) * dx + (z - a.z) * dz) / L2, t = clamp(free, 0, 1);
        const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
        if (d > R) return;
        if (stamp[k] !== strand) { stamp[k] = strand; dist[k] = Infinity; touched.push(k); }
        if (d >= dist[k]) return;
        const right = dx * (z - a.z) - dz * (x - a.x) > 0;
        const h = right ? a.r + (b.r - a.r) * t : a.l + (b.l - a.l) * t;
        dist[k] = d;
        near[k] = d - h;
        nearY[k] = a.y + (b.y - a.y) * t - (a.drop + (b.drop - a.drop) * t);
        // past the last point the strand is over: the road that carries on says how high the ground is there
        holds[k] = d <= h && !(i === 0 && free < -1e-9) && !(i + 2 === pts.length && free > 1 + 1e-9) ? 1 : 0;
      });
    }
    for (const k of touched) {
      const out = near[k] - reach;
      if (out < BLEND) most[k] = Math.max(most[k], raise);
      if (out < best[k]) { best[k] = out; bestY[k] = nearY[k]; }
      if (holds[k]) held[k] = Math.min(held[k], nearY[k]);
      if (out < BANK_REACH) {
        const d = Math.max(near[k], 0);
        if (nearY[k] - d * BANK > up[k]) { up[k] = nearY[k] - d * BANK; upY[k] = nearY[k]; upD[k] = d; }
        if (nearY[k] + d * BANK < down[k]) { down[k] = nearY[k] + d * BANK; downY[k] = nearY[k]; downD[k] = d; }
      }
      if (out > 0 && out < BANK_REACH) { low[k] = Math.max(low[k], nearY[k] - out * BANK); high[k] = Math.min(high[k], nearY[k] + out * BANK); }
      if (isRoad && near[k] <= PLAIN_EDGE) byRoad[k] = 1;
    }
  };
  const strands = strandsOf(net, junctions, walks);
  for (const s of strands.roads) lay(s, true);
  for (const s of strands.paths) lay(s, false);
  // where a road meets the end of a bridge, the land has often fallen away already: the bank holds the road up to it
  const onDeck = new Set(net.edges.filter((e) => e.flags & FLAG.BRIDGE).flatMap((e) => [e.a, e.b]));
  for (const e of net.edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    for (const [id, i] of [[e.a, 0], [e.b, e.line.n - 1]]) {
      if (!onDeck.has(id)) continue;
      const x = e.line.x[i], z = e.line.z[i], reach = Math.max(e.line.hl[i], e.line.hr[i]) + ABUT;
      nodesIn(x - reach, z - reach, x + reach, z + reach, (k, px, pz) => { if (Math.hypot(px - x, pz - z) <= reach) most[k] = Math.max(most[k], HIGHWAY_RAISE); });
    }
  }

  // every node inside a ring or within pad metres of it
  const around = (ring, pad, fn) => {
    const xs = ring.filter((_, i) => !(i & 1)), zs = ring.filter((_, i) => i & 1);
    nodesIn(Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad, (k, x, z) => {
      if (pointInRing(ring, x, z)) { fn(k); return; }
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], L2 = dx * dx + dz * dz;
        const t = L2 > 0 ? clamp(((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / L2, 0, 1) : 0;
        if (Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t) <= pad) { fn(k); return; }
      }
    });
  };
  // a junction's surface is banked up to as a road is: the cut to a lower road beside it does not take its bank away
  for (const j of junctions.list) {
    for (const p of j.polys) {
      if (p.deck) continue;
      const n = p.p.length / 2;
      around(p.p, BANK_REACH, (k) => {
        const x = minX + (k % nx) * STEP, z = minZ + Math.floor(k / nx) * STEP;
        let least = Infinity, y = 0;
        for (let v = 0; v < n; v++) {
          const w = (v + 1) % n, ax = p.p[2 * v], az = p.p[2 * v + 1], dx = p.p[2 * w] - ax, dz = p.p[2 * w + 1] - az, L2 = dx * dx + dz * dz;
          const t = L2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1) : 0, d = Math.hypot(x - ax - dx * t, z - az - dz * t);
          if (d < least) { least = d; y = p.y[v] + (p.y[w] - p.y[v]) * t - DROP; }
        }
        if (pointInRing(p.p, x, z)) least = 0;
        const out = Math.max(least - POLY_REACH, 0);
        low[k] = Math.max(low[k], y - out * BANK);
        if (y - least * BANK > up[k]) { up[k] = y - least * BANK; upY[k] = y; upD[k] = least; }
      });
    }
  }
  // round plain ground the ground is not eased back from a road's height: its banks are as they are
  const kept = new Uint8Array(N);
  for (const ring of plain) around(ring, PLAIN_NEAR, (k) => { kept[k] = 1; });

  // where no bank may be thrown
  const tight = new Uint8Array(N);
  const mark = (k) => { tight[k] = 1; };
  for (const b of buildings) around(b.rings[0], BUILDING_CLEAR, mark);
  for (const ring of keep) around(ring, AREA_CLEAR, mark);
  // the nodes within pad of a line, from s0 to s1 along it
  const beside = (pts, pad, wanted = () => true) => {
    for (let i = 0, d = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az, L = Math.hypot(dx, dz);
      for (let n = 0, m = Math.max(1, Math.ceil(L / 2)); n < m; n++) {
        const t = (n + 0.5) / m, x = ax + dx * t, z = az + dz * t, half = L / m / 2;
        if (wanted(d + L * t)) nodesIn(x - pad - half, z - pad - half, x + pad + half, z + pad + half, (k, nx_, nz_) => { if (Math.hypot(nx_ - x, nz_ - z) <= pad + half) mark(k); });
      }
      d += L;
    }
  };
  for (const p of paths) beside(p.pts, PATH_CLEAR, (d) => !(used.get(p.id) ?? []).some(([a, b]) => d >= a && d <= b));
  // nor under a bridge, away from its ends
  for (const e of net.edges) {
    if (!(e.flags & FLAG.BRIDGE)) continue;
    const L = e.line.s[e.line.n - 1];
    beside(Array.from(e.line.x, (x, i) => [x, e.line.z[i]]).flat(), Math.max(...e.line.hl, ...e.line.hr) + 2, (d) => d > 6 && d < L - 6);
  }

  const want = Float64Array.from(raw);
  for (let k = 0; k < N; k++) {
    if (held[k] < Infinity) want[k] = held[k];
    else if (best[k] > 0 && kept[k]) continue;
    // Two roads too far apart in height for a bank between them: past a short verge beside the upper one the ground runs
    // evenly to the lower one's edge, so that no face stands up in teeth where the 4 m triangles cross it.
    else if (up[k] > down[k]) {
      const off = Math.max(upD[k] - TOP_VERGE, 0);
      want[k] = upY[k] + ((downY[k] - upY[k]) * off) / Math.max(off + downD[k], 1e-9);
    }
    else if (best[k] <= 0) want[k] = bestY[k];
    else if (tight[k]) { if (best[k] < BLEND) want[k] = raw[k] + (bestY[k] - raw[k]) * smooth(1 - best[k] / BLEND); }
    // where two roads ask for both, the cut wins: ground must not stand over the lower one
    else want[k] = Math.min(high[k], Math.max(low[k], raw[k]));
  }

  // A junction's surface holds the ground up to itself, even beside a lower road: past its mouth into a car park there may
  // be no road to aim at. Round it, only ground that no road is over is pulled down under its edge, or an apron would take
  // the ground from under a higher road beside it. A deck stands over the ground, whatever it does.
  const inside = new Float64Array(N).fill(Infinity), round = new Float64Array(N).fill(Infinity);
  for (const j of junctions.list) {
    for (const p of j.polys) {
      if (p.deck) continue;
      const n = p.p.length / 2, xs = p.p.filter((_, i) => !(i & 1)), zs = p.p.filter((_, i) => i & 1);
      nodesIn(Math.min(...xs) - POLY_REACH, Math.min(...zs) - POLY_REACH, Math.max(...xs) + POLY_REACH, Math.max(...zs) + POLY_REACH, (k, x, z) => {
        let y = null;
        for (let i = 0; i + 2 < p.t.length && y === null; i += 3) {
          const [a, b, c] = [p.t[i], p.t[i + 1], p.t[i + 2]];
          const ax = p.p[2 * a], az = p.p[2 * a + 1], bx = p.p[2 * b] - ax, bz = p.p[2 * b + 1] - az, cx = p.p[2 * c] - ax, cz = p.p[2 * c + 1] - az;
          const d = bx * cz - cx * bz;
          if (Math.abs(d) < 1e-9) continue;
          const u = ((x - ax) * cz - (z - az) * cx) / d, v = (bx * (z - az) - bz * (x - ax)) / d;
          if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) y = p.y[a] + u * (p.y[b] - p.y[a]) + v * (p.y[c] - p.y[a]);
        }
        if (y !== null) { inside[k] = Math.min(inside[k], y - DROP); return; }
        let least = POLY_REACH;
        for (let v = 0; v < n; v++) {
          const w = (v + 1) % n, ax = p.p[2 * v], az = p.p[2 * v + 1], dx = p.p[2 * w] - ax, dz = p.p[2 * w + 1] - az, L2 = dx * dx + dz * dz;
          const t = L2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1) : 0, d = Math.hypot(x - ax - dx * t, z - az - dz * t);
          if (d <= least) { least = d; y = p.y[v] + (p.y[w] - p.y[v]) * t; }
        }
        if (y !== null) round[k] = Math.min(round[k], y - DROP);
      });
    }
  }
  for (let k = 0; k < N; k++) {
    if (inside[k] < Infinity) want[k] = Math.min(inside[k], held[k]);
    else if (held[k] === Infinity) want[k] = Math.min(want[k], round[k]);
  }

  // protected ground never moves
  const fixed = new Uint8Array(N);
  for (const { ring, pad = 0 } of protect) around(ring, pad, (k) => { fixed[k] = 1; });
  for (const ring of plain) {
    const xs = ring.filter((_, i) => !(i & 1)), zs = ring.filter((_, i) => i & 1);
    nodesIn(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), (k, x, z) => { if (!byRoad[k] && pointInRing(ring, x, z)) fixed[k] = 1; });
  }

  const capped = [];
  for (let k = 0; k < N; k++) {
    if (fixed[k] || want[k] === raw[k]) continue;
    let h = want[k];
    const cap = tight[k] ? most[k] : RISE;
    if (h - raw[k] > cap) {
      capped.push({ x: minX + (k % nx) * STEP, z: minZ + Math.floor(k / nx) * STEP, wanted: h - raw[k] });
      h = raw[k] + cap;
    }
    lattice[k] = clamp(Math.round(h * 100), -32768, 32767);
  }

  // The nodes above only aim under the roads. Between them the ground is flat triangles, so hold each against every
  // surface over it: the difference of two flat pieces is greatest at a corner of their overlap. Lowering only, so
  // what has been held stays held.
  const poke = [];
  // Brings a point of the ground down by `over` m. The highest of its movable corners come down first, to one level, so a
  // node that already lies deep is not dug deeper. corners: [node, weight]
  const lower = (corners, over, stuck) => {
    if (corners.reduce((s, c) => s + c[1], 0) < MIN_FREE) { if (over > CLEAR) stuck(); return; }
    corners.sort((a, b) => lattice[b[0]] - lattice[a[0]]);
    let need = over * 100, weight = 0, level = 0;
    for (let n = 0; n < corners.length; n++) {
      weight += corners[n][1];
      const here = lattice[corners[n][0]], next = n + 1 < corners.length ? lattice[corners[n + 1][0]] : -Infinity;
      level = here - need / weight;
      if (level >= next) break;
      need -= weight * (here - next);
    }
    const to = Math.max(-32768, Math.floor(level + 1e-6));
    for (const [k] of corners) if (lattice[k] > to) lattice[k] = to;
  };
  eachSurface(net, junctions, walks, (a, b, c) => {
    const uv = [a, b, c].map((p) => [(p[0] - minX) / STEP, (p[2] - minZ) / STEP, p[1]]);
    if (Math.abs((uv[1][0] - uv[0][0]) * (uv[2][1] - uv[0][1]) - (uv[2][0] - uv[0][0]) * (uv[1][1] - uv[0][1])) < 1e-9) return;
    const i0 = Math.max(0, Math.floor(Math.min(uv[0][0], uv[1][0], uv[2][0]))), i1 = Math.min(nx - 2, Math.floor(Math.max(uv[0][0], uv[1][0], uv[2][0])));
    const j0 = Math.max(0, Math.floor(Math.min(uv[0][1], uv[1][1], uv[2][1]))), j1 = Math.min(nz - 2, Math.floor(Math.max(uv[0][1], uv[1][1], uv[2][1])));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const cell = uv.map((p) => [p[0] - i, p[1] - j, p[2]]);
        for (const half of HALVES) {
          const ids = half.corners.map(([du, dv]) => (j + dv) * nx + i + du);
          // nothing to hold where the whole triangle of ground is under the whole surface
          if (Math.max(...ids.map((k) => lattice[k])) / 100 <= Math.min(a[1], b[1], c[1]) - CLEAR) continue;
          let pts = cell;
          for (const side of half.sides) pts = pts.length ? clip(pts, side) : pts;
          for (const [u, v, y] of pts) {
            const w = half.weights(u, v);
            const over = w[0] * lattice[ids[0]] / 100 + w[1] * lattice[ids[1]] / 100 + w[2] * lattice[ids[2]] / 100 - (y - CLEAR);
            if (over <= 1e-6) continue;
            lower([0, 1, 2].filter((n) => !fixed[ids[n]] && w[n] > 1e-9).map((n) => [ids[n], w[n]]), over, () => poke.push({ x: minX + (i + u) * STEP, z: minZ + (j + v) * STEP, by: over - CLEAR }));
          }
        }
      }
    }
  });

  const moved = [];
  for (let k = 0; k < N; k++) {
    const by = lattice[k] / 100 - raw[k];
    if (Math.abs(by) > LONG_MOVE + 0.01) moved.push({ x: minX + (k % nx) * STEP, z: minZ + Math.floor(k / nx) * STEP, by });
  }
  // where the lattice lies, for those who are handed only the array
  Object.assign(lattice, { minX, minZ, nx, nz, fixed });
  return { lattice, moved, report: { capped, poke } };
}

// -- skirts ---------------------------------------------------------------------------------

// The list with no two neighbours further apart than SECTION.
function fill(S) {
  const out = [S[0]];
  for (let i = 1; i < S.length; i++) {
    const n = Math.ceil((S[i] - S[i - 1]) / SECTION - 1e-9);
    for (let k = 1; k < n; k++) out.push(S[i - 1] + ((S[i] - S[i - 1]) * k) / n);
    out.push(S[i]);
  }
  return out;
}

// Adds the two sides of every place between a and b where `state` changes, 0.1 to 0.2 m apart, so a skirt stops short.
function withSteps(S, state) {
  const out = [S[0]];
  for (let i = 1; i < S.length; i++) {
    let lo = S[i - 1], hi = S[i];
    const first = state(lo);
    if (state(hi) !== first && hi - lo > 0.2) {
      while (hi - lo > 0.2) { const mid = (lo + hi) / 2; if (state(mid) === first) lo = mid; else hi = mid; }
      if (lo - out[out.length - 1] > 0.05) out.push(lo);
      if (S[i] - hi > 0.05) out.push(hi);
    }
    out.push(S[i]);
  }
  return out;
}

// A foot moved down takes its skirt that much further out: a skirt is as wide as it drops.
function widen(p) {
  if (!(p.width > 0)) return;
  p.width = skirtWidth(p.top - p.foot);
  p.x = p.from[0] + p.out[0] * p.width;
  p.z = p.from[1] + p.out[1] * p.width;
}

// Where the ground under a straight outer edge bends below the line between its two feet, lower the feet. a, b: the
// two ends.
function holdFeet(a, b, lattice, ground) {
  // the feet move out as they go down, so the ground under the edge between them is looked at again
  for (let pass = 0; pass < 12; pass++) if (!lowerFeet(a, b, lattice, ground)) return;
}

function lowerFeet(a, b, lattice, ground) {
  const { minX, minZ } = lattice;
  const u0 = (a.x - minX) / STEP, v0 = (a.z - minZ) / STEP, u1 = (b.x - minX) / STEP, v1 = (b.z - minZ) / STEP;
  const ts = [];
  for (const [p, q] of [[u0, u1], [v0, v1], [u0 + v0, u1 + v1]]) {
    for (let k = Math.floor(Math.min(p, q)) + 1; k < Math.max(p, q); k++) ts.push((k - p) / (q - p));
  }
  let lowered = false;
  // a foot that moved out over falling ground goes down to it
  for (const p of [a, b]) {
    const low = p.width > 0 ? floorCm(ground(p.x, p.z) - FOOT_UNDER) : p.foot;
    if (p.foot > low + 0.01) { p.foot = low; lowered = true; }
  }
  for (const t of ts) {
    const over = a.foot + (b.foot - a.foot) * t - ground(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (over <= 0) continue;
    const squares = (1 - t) * (1 - t) + t * t;
    a.foot = floorCm(a.foot - (over * (1 - t)) / squares);
    b.foot = floorCm(b.foot - (over * t) / squares);
    lowered = true;
  }
  if (lowered) { widen(a); widen(b); }
  return lowered;
}

// Sets edge.skirt, polygon.skirt and walk.skirt. lattice: as shapeGround returns it. -> { capped: [{ x, z, drop }] },
// the places where a skirt is as wide as it may be and so steeper than 45 degrees.
export function skirts(net, junctions, walks, lattice) {
  const { minX, minZ, nx, nz } = lattice;
  const ground = (x, z) => latticeHeight(lattice, nx, STEP, x - minX, z - minZ, nz);
  const polys = junctions.list.flatMap((j) => j.polys);
  for (const o of [...net.edges, ...polys, ...walks]) o.skirt = [];
  const surface = roadSurface(netToRoads(net, junctions, walks));
  const taken = (x, z, y) => surface.heightAt(x, z, y + NEAR_Y) >= y - NEAR_Y;
  // whether the edge at (x, z), (ox, oz) the way out, has no room for a skirt
  const hemmed = (x, z, y, ox, oz) => taken(x + ox * PROBE, z + oz * PROBE, y)
    || surface.heightAt(x + ox * SKIRT_MIN, z + oz * SKIRT_MIN, y + LEVEL) >= y - LEVEL;
  const capped = [];

  // The skirt at one point of an edge: (x, z) of the edge, height y, (ox, oz) the way out. x, z of the result: its foot
  // As wide as it drops, so that a record need hold only the drop: the first place 0.1 m on where the ground is no
  // further down than the skirt is wide, and then the place between where the two are equal.
  const ramp = (x, z, y, ox, oz) => {
    const drop = (w) => y - (ground(x + ox * w, z + oz * w) - FOOT_UNDER);
    let width = SKIRT_MIN, n = Math.round(SKIRT_MIN * 10);
    for (; n <= SKIRT_MAX * 10; n++) {
      width = n / 10;
      if (drop(width) <= width + 1e-9) break;
    }
    if (width > SKIRT_MIN && drop(width) <= width + 1e-9) {
      for (let lo = width - 0.1, i = 0; i < 6; i++) {
        const mid = (lo + width) / 2;
        if (drop(mid) <= mid) width = mid; else lo = mid;
      }
    }
    const foot = floorCm(y - drop(width));
    const p = { width, x, z, foot, top: y, from: [x, z], out: [ox, oz] };
    widen(p);
    return p;
  };
  // whether a skirt lies on a paved surface or stands over it anywhere between its edge and its foot
  const covers = ({ width, from: [x, z], out: [ox, oz], top, foot }, down = UP) => {
    for (let d = PROBE; d < width + ALONG; d += ALONG) {
      const t = Math.min(d / width, 1), y = top + (foot - top) * t;
      // under a surface by more than a hair it is hidden
      if (surface.heightAt(x + ox * t * width, z + oz * t * width, y + 0.02) >= Math.max(y - STAND, top - down)) return true;
    }
    return false;
  };
  // lists a skirt that drops further than it may be wide: it is steeper than 45 degrees
  const note = (p) => { if (p.width > 0 && p.top - p.foot > SKIRT_MAX + 0.02) capped.push({ x: p.from[0], z: p.from[1], drop: p.top - p.foot }); };
  // no skirt here: no width, and a foot in the ground under the edge for the last piece of a skirt that ends here
  const none = (x, z) => ({ width: 0, x, z, foot: floorCm(ground(x, z) - FOOT_UNDER) });

  // one side of a line: `edgeAt(s)` gives the edge's point, its height and the way out
  const side = (edgeAt, from, to, down) => {
    const free = (s) => {
      // a little way in from the run's ends, where a junction's polygon begins
      const e = edgeAt(clamp(s, from + 0.06, Math.max(from + 0.06, to - 0.06)));
      return !hemmed(e.x, e.z, e.y, e.ox, e.oz) && !covers(ramp(e.x, e.z, e.y, e.ox, e.oz), down);
    };
    return { free, at: (s) => { const e = edgeAt(s); return free(s) ? ramp(e.x, e.z, e.y, e.ox, e.oz) : none(e.x, e.z); } };
  };
  // the values of each side at every breakpoint, with the outer edge held to the ground
  const along = (S, sides) => sides.map((one) => {
    const feet = S.map((s) => one.at(s));
    // twice round, as moving a foot for one stretch moves the stretch before it
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i + 1 < feet.length; i++) if (feet[i].width > 0 || feet[i + 1].width > 0) holdFeet(feet[i], feet[i + 1], lattice, ground);
    }
    feet.forEach(note);
    return feet;
  });
  // Where an edge stands further over the ground than a bank would leave it, its skirt is a wall. The lattice would show
  // through it in teeth, so the ground is taken down behind the face first.
  const behind = (a, b) => {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      for (let k = 0; k <= 8; k++) {
        const u = k / 10; // not to the foot, which is in the ground
        const edge = [a.from[0] + (b.from[0] - a.from[0]) * t, a.from[1] + (b.from[1] - a.from[1]) * t];
        const x = edge[0] + (a.x - a.from[0] + (b.x - b.from[0] - a.x + a.from[0]) * t) * u;
        const z = edge[1] + (a.z - a.from[1] + (b.z - b.from[1] - a.z + a.from[1]) * t) * u;
        const top = a.top + (b.top - a.top) * t, y = top + (a.foot + (b.foot - a.foot) * t - top) * u;
        lower(x, z, y - CLEAR);
      }
    }
  };
  // the ground at (x, z) down to y, by the three nodes of its triangle
  const lower = (x, z, y) => {
    const over = ground(x, z) - y;
    if (over <= 0) return;
    const u = (x - minX) / STEP, v = (z - minZ) / STEP, i = Math.min(Math.max(Math.floor(u), 0), nx - 2), j = Math.min(Math.max(Math.floor(v), 0), nz - 2);
    const lowerHalf = u - i + (v - j) <= 1;
    const nodes = (lowerHalf ? [[0, 0], [1, 0], [0, 1]] : [[1, 1], [0, 1], [1, 0]]).map(([du, dv]) => (j + dv) * nx + i + du);
    for (const k of nodes) if (!lattice.fixed?.[k] && !lattice.held?.has(k)) lattice[k] = Math.max(-32768, lattice[k] - Math.ceil(over * 100));
  };
  const runsOf = (e) => edgeRuns({ line: e.line, ends: [e.line.s[0] + e.trim[0], e.line.s[e.line.n - 1] - e.trim[1]], lot: e.lot });
  const sidesOf = (line, from, to) => [-1, 1].map((sign) => side((s) => {
    const q = sample(line, s), h = sign < 0 ? q.hl : q.hr, [x, z] = offsetPoint(q, sign * h);
    return { x, z, y: q.y, ox: -q.tz * sign, oz: q.tx * sign };
  }, from, to));
  const walls = [];
  for (const e of net.edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    for (const [from, to] of runsOf(e)) {
      const S = fill(sectionsOf(e.line, from, to));
      for (const one of sidesOf(e.line, from, to)) {
        const feet = S.map((s) => one.at(s));
        for (let i = 0; i + 1 < feet.length; i++) {
          const a = feet[i], b = feet[i + 1];
          if (a.width > 0 && b.width > 0 && Math.max(a.top - a.foot, b.top - b.foot) > SKIRT_MAX) walls.push([a, b]);
        }
      }
    }
  }
  for (const [a, b] of walls) behind(a, b);

  for (const e of net.edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    const line = e.line;
    for (const [from, to] of runsOf(e)) {
      const sides = sidesOf(line, from, to);
      let S = fill(sectionsOf(line, from, to));
      for (const one of sides) S = withSteps(S, one.free);
      const [left, right] = along(S, sides);
      if (![...left, ...right].some((p) => p.width > 0)) continue;
      S.forEach((s, i) => e.skirt.push([s, left[i].width, left[i].foot, right[i].width, right[i].foot]));
    }
  }

  for (const w of walks) {
    if (w.flags & WALK_FLAG.DECK) continue;
    const from = w.line.s[0], to = w.line.s[w.line.n - 1];
    const back = side((s) => {
      const q = walkSection(w, s), [x, z] = offsetPoint(q, q.back);
      return { x, z, y: q.y, ox: q.tz * w.road, oz: -q.tx * w.road };
    }, from, to, Infinity);
    const S = withSteps(fill(sectionsOf(w.line, from, to, walkBreaks(w))), back.free);
    const [list] = along(S, [back]);
    if (list.some((p) => p.width > 0)) w.skirt = S.map((s, i) => [s, list[i].width, list[i].foot]);
  }

  for (const p of polys) {
    if (p.deck) continue; // on a bridge: it has sides and parapets instead
    const n = p.p.length / 2;
    // the way out of each end of each free ring edge, from the one that draws them
    const ways = (list) => polySkirts({ ...p, skirt: list.map((v) => [v, 1, 0, 1, 0]) }).map((q) => [[q.p[3][0] - q.p[0][0], q.p[3][2] - q.p[0][2]], [q.p[2][0] - q.p[1][0], q.p[2][2] - q.p[1][2]]]);
    const kept = (p.free ?? []).filter((v) => {
      const [[o0, o1]] = ways([v]), u = (v + 1) % n;
      let hits = 0;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = p.p[2 * v] + (p.p[2 * u] - p.p[2 * v]) * t, z = p.p[2 * v + 1] + (p.p[2 * u + 1] - p.p[2 * v + 1]) * t;
        const y = p.y[v] + (p.y[u] - p.y[v]) * t;
        if (hemmed(x, z, y, o0[0] + (o1[0] - o0[0]) * t, o0[1] + (o1[1] - o0[1]) * t)) hits++;
      }
      return hits < 2;
    });
    // one value a vertex, so two skirts that meet there share their outer point
    const at = new Map();
    const out = ways(kept);
    kept.forEach((v, i) => {
      [v, (v + 1) % n].forEach((u, end) => {
        if (!at.has(u)) at.set(u, ramp(p.p[2 * u], p.p[2 * u + 1], p.y[u], out[i][end][0], out[i][end][1]));
      });
    });
    // twice round: holding one edge moves a corner its neighbour has already been held by
    for (const v of [...kept, ...kept]) holdFeet(at.get(v), at.get((v + 1) % n), lattice, ground);
    at.forEach(note);
    // the whole foot, not its corners only
    const open = kept.filter((v) => {
      const a = at.get(v), b = at.get((v + 1) % n);
      return [0, 0.25, 0.5, 0.75, 1].every((t) => !covers({
        width: a.width + (b.width - a.width) * t, top: a.top + (b.top - a.top) * t, foot: a.foot + (b.foot - a.foot) * t,
        from: [a.from[0] + (b.from[0] - a.from[0]) * t, a.from[1] + (b.from[1] - a.from[1]) * t],
        out: [a.out[0] + (b.out[0] - a.out[0]) * t, a.out[1] + (b.out[1] - a.out[1]) * t],
      }));
    });
    p.skirt = open.map((v) => { const a = at.get(v), b = at.get((v + 1) % n); return [v, a.width, a.foot, b.width, b.foot]; });
  }
  return { capped };
}
