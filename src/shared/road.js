// road.js: the road record and the one reader of a road. The bake, the mesh and the collision sample roads here, so
// what is drawn is what is walked on. Pure: no DOM, no three.js, no Node.
//
// World axes as everywhere: +x east, +z south. Heights are metres above originElevM. A heading is atan2(tz, tx) of the
// direction of s, in radians: 0 is east, +pi/2 is south. `off` is metres beside a line, positive to the right of the
// direction of s. `s` is metres along the plan line from the start of the whole edge or walk.
import { TILE_SIZE, CLIP_MARGIN, tileKey, tileOrigin } from './tilegrid.js';
import { ringArea, ringCentroid } from './poly.js';

export const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'alley', 'aisle', 'driveway'];
export const FLAG = { ONEWAY: 1, RING: 2, LINK: 4, BRIDGE: 8, PASSAGE: 16, CENTRE: 32, DASHES: 64, EDGES: 128, CONCRETE: 256, BRICK: 512, GRAVEL: 1024 };
// metres: the kerb face, the width of the kerb stone, what is left of it at a crossing, and the length of the ramp to there
export const KERB = { high: 0.15, top: 0.15, drop: 0.02, ramp: 1.5 };
// A record's lines are simpler than the ones they were made from, so a walk's strip reaches this far over the road's edge:
// no crack opens between them.
const LAP = 0.1;
export const SURFACE = { ASPHALT: 0, CONCRETE: 1, BRICK: 2, GRAVEL: 3 };
export const MARK = { LADDER: 1, LINES: 2, BRICK: 3, STOP: 4, GIVE: 5, ARROW: 6 };
export const ARROW = { LEFT: 1, THROUGH: 2, RIGHT: 4 };
export const WALK_FLAG = { CORNER: 1, DECK: 2 };
export const CONTROL = { NONE: 0, SIGNAL: 1, STOP: 2, ALL_WAY: 3, GIVE_WAY: 4 };

const CELL = 8;        // metres, the grid of a surface
const PLAN_TOL = 0.15; // metres, how far the record's line may leave the line it was made from
// and within END_REACH of an edge's ends, where a junction's polygon has to meet it
const END_TOL = 0.02, END_REACH = 25;
const WALK_TOL = 0.07;
const Y_TOL = 0.05, Y_END_TOL = 0.02, W_TOL = 0.05;

// -- lines ----------------------------------------------------------------------------------

// A line: its vertices in typed arrays, with the paved half widths left and right of each. `s` runs from s0. `tx, tz`
// is the unit direction at a vertex: the given heading at the two ends, else between the two segments.
export function makeLine(x, z, y, hl, hr, s0 = 0, head0, head1) {
  const n = x.length;
  const line = {
    n,
    x: Float64Array.from(x), z: Float64Array.from(z), y: Float64Array.from(y), hl: Float64Array.from(hl), hr: Float64Array.from(hr),
    s: new Float64Array(n), tx: new Float64Array(n), tz: new Float64Array(n), head0: 0, head1: 0,
  };
  const ux = new Float64Array(n), uz = new Float64Array(n); // unit direction of the segment after each vertex
  line.s[0] = s0;
  for (let i = 0; i + 1 < n; i++) {
    const dx = line.x[i + 1] - line.x[i], dz = line.z[i + 1] - line.z[i], L = Math.hypot(dx, dz);
    line.s[i + 1] = line.s[i] + L;
    ux[i] = L > 0 ? dx / L : i ? ux[i - 1] : 1;
    uz[i] = L > 0 ? dz / L : i ? uz[i - 1] : 0;
  }
  if (n > 1) { ux[n - 1] = ux[n - 2]; uz[n - 1] = uz[n - 2]; } else ux[0] = 1;
  line.head0 = head0 ?? Math.atan2(uz[0], ux[0]);
  line.head1 = head1 ?? Math.atan2(uz[n - 1], ux[n - 1]);
  for (let i = 1; i + 1 < n; i++) {
    const ax = ux[i - 1] + ux[i], az = uz[i - 1] + uz[i], L = Math.hypot(ax, az);
    line.tx[i] = L > 1e-9 ? ax / L : ux[i];
    line.tz[i] = L > 1e-9 ? az / L : uz[i];
  }
  line.tx[0] = Math.cos(line.head0); line.tz[0] = Math.sin(line.head0);
  line.tx[n - 1] = Math.cos(line.head1); line.tz[n - 1] = Math.sin(line.head1);
  return line;
}

// The last vertex at or before s, never the very last one.
function segmentAt(S, s) {
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
  return lo;
}

export function sample(line, s, out = {}) {
  const S = line.s, last = line.n - 1;
  s = Math.min(Math.max(s, S[0]), S[last]);
  const i = segmentAt(S, s), j = Math.min(i + 1, last);
  const t = S[j] > S[i] ? (s - S[i]) / (S[j] - S[i]) : 0;
  out.x = line.x[i] + (line.x[j] - line.x[i]) * t;
  out.z = line.z[i] + (line.z[j] - line.z[i]) * t;
  out.y = line.y[i] + (line.y[j] - line.y[i]) * t;
  out.hl = line.hl[i] + (line.hl[j] - line.hl[i]) * t;
  out.hr = line.hr[i] + (line.hr[j] - line.hr[i]) * t;
  const tx = line.tx[i] + (line.tx[j] - line.tx[i]) * t, tz = line.tz[i] + (line.tz[j] - line.tz[i]) * t, L = Math.hypot(tx, tz) || 1;
  out.tx = tx / L; out.tz = tz / L;
  return out;
}

// The nearest point of the line to (x, z): its s, how far to the right of the line the point is, and how far away.
export function project(line, x, z, out = {}) {
  let best = Infinity;
  for (let i = 0; i + 1 < line.n; i++) {
    const ax = line.x[i], az = line.z[i], dx = line.x[i + 1] - ax, dz = line.z[i + 1] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / l2, 0), 1) : 0;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d >= best) continue;
    best = d;
    out.s = line.s[i] + Math.sqrt(l2) * t;
    out.off = (dx * (z - az) - dz * (x - ax)) / (Math.sqrt(l2) || 1);
  }
  out.dist = best;
  return out;
}

// The point `off` metres to the right of a sample.
export const offsetPoint = (q, off) => [q.x - q.tz * off, q.z + q.tx * off];

// Metres right of the centre line of the middle of a lane. dir 1 is the direction of s (right-hand traffic keeps right),
// -1 against it; lane 0 is next to the divider. A direction without lanes answers for the other one.
export function laneOffset(edge, lane, dir) {
  const [f, b] = edge.lanes;
  const w = (2 * edge.nom) / Math.max(f + b, 1), divider = -edge.nom + b * w;
  const d = (dir < 0 ? b : f) > 0 ? Math.sign(dir) : -Math.sign(dir);
  const k = Math.min(Math.max(lane, 0), Math.max((d < 0 ? b : f) - 1, 0));
  return divider + d * (k + 0.5) * w;
}

// Value i of a list of breakpoints [[s, v1, ...], ...] at s: linear between them, held beyond the ends, 0 when empty.
export function valueAt(list, s, i = 1) {
  if (!list || !list.length) return 0;
  if (s <= list[0][0]) return list[0][i];
  for (let k = 1; k < list.length; k++) {
    const a = list[k - 1], b = list[k];
    if (s <= b[0]) return b[0] > a[0] ? a[i] + (b[i] - a[i]) * ((s - a[0]) / (b[0] - a[0])) : b[i];
  }
  return list[list.length - 1][i];
}

// Where cross-sections stand between `from` and `to`: both ends, every vertex of the line and every s in `extra`.
export function sectionsOf(line, from, to, extra = []) {
  const inner = [];
  for (let i = 0; i < line.n; i++) if (line.s[i] > from + 1e-3 && line.s[i] < to - 1e-3) inner.push(line.s[i]);
  for (const s of extra) if (s > from + 1e-3 && s < to - 1e-3) inner.push(s);
  inner.sort((a, b) => a - b);
  const out = [from];
  for (const s of inner) if (s - out[out.length - 1] > 1e-3) out.push(s);
  out.push(to);
  return out;
}

// The stretches of an edge that have a ribbon: between its ends, outside lots, within the line at hand. A mesh also
// keeps to the edge's `o`.
export function edgeRuns(edge) {
  const line = edge.line;
  const a = Math.max(edge.ends ? edge.ends[0] : -Infinity, line.s[0]);
  const b = Math.min(edge.ends ? edge.ends[1] : Infinity, line.s[line.n - 1]);
  // two trims that all but meet leave a slice of ribbon a few centimetres long: a dark line across whatever is there
  const slice = b - a < 0.15 && a > line.s[0] + 0.01 && b < line.s[line.n - 1] - 0.01;
  let runs = b - a > 1e-3 && !slice ? [[a, b]] : [];
  for (const [l0, l1] of edge.lot ?? []) {
    runs = runs.flatMap(([p, q]) => [[p, Math.min(q, l0)], [Math.max(p, l1), q]].filter(([u, v]) => v - u > 1e-3));
  }
  return runs;
}

// -- cross-sections and skirts --------------------------------------------------------------

// How far the top of a walk is lowered at s: down to the crossing inside a drop, ramps beside it.
export function walkDrop(walk, s) {
  let f = 0;
  for (const [a, b] of walk.drops ?? []) f = Math.max(f, Math.min(1, 1 - Math.max(a - s, s - b, 0) / KERB.ramp));
  return Math.max(f, 0) * (KERB.high - KERB.drop);
}

// One cross-section of a walk. The four offsets run from the road's edge to the far side of the paving behind; `road`
// is the side the road is on, so the offsets fall (road 1) or rise (road -1) from roadEdge to back.
export function walkSection(walk, s) {
  const q = sample(walk.line, s);
  const half = walk.width / 2, strip = valueAt(walk.strip, s), pave = valueAt(walk.pave, s);
  let paved = walk.strip?.[0]?.[2] ?? 1;
  for (const b of walk.strip ?? []) if (b[0] <= s + 1e-6) paved = b[2];
  return {
    ...q, y: q.y - walkDrop(walk, s), strip, paved, pave,
    roadEdge: walk.road * (half + strip), inner: walk.road * half, outer: -walk.road * half, back: -walk.road * (half + pave),
  };
}

// The s values a walk needs cross-sections at, besides its vertices. Its skirt has more of its own.
export function walkBreaks(walk) {
  const out = [];
  for (const list of [walk.strip, walk.pave]) for (const b of list ?? []) out.push(b[0]);
  for (const [a, b] of walk.drops ?? []) out.push(a - KERB.ramp, a, b, b + KERB.ramp);
  return out;
}

// no skirt on these two sections, or only the step where one begins or ends
const noQuad = (w0, w1, s0, s1) => Math.min(w0, w1) <= 0 && (Math.max(w0, w1) <= 0 || s1 - s0 < 0.01);
const at3 = (q, off, y) => { const [x, z] = offsetPoint(q, off); return [x, y, z]; };

// A skirt quad is { p: [inner0, inner1, outer1, outer0], s: [s0, s1] }, each point [x, y, z].
// The skirts of an edge between from and to, both sides.
export function edgeSkirts(edge, from, to) {
  const out = [];
  if (!edge.skirt?.length) return out;
  const S = sectionsOf(edge.line, from, to, edge.skirt.map((b) => b[0]));
  for (let k = 0; k + 1 < S.length; k++) {
    const q0 = sample(edge.line, S[k]), q1 = sample(edge.line, S[k + 1]);
    for (const [side, wi] of [[-1, 1], [1, 3]]) {
      const w0 = valueAt(edge.skirt, S[k], wi), w1 = valueAt(edge.skirt, S[k + 1], wi);
      if (noQuad(w0, w1, S[k], S[k + 1])) continue;
      const h0 = side < 0 ? q0.hl : q0.hr, h1 = side < 0 ? q1.hl : q1.hr;
      out.push({
        p: [at3(q0, side * h0, q0.y), at3(q1, side * h1, q1.y),
          at3(q1, side * (h1 + w1), valueAt(edge.skirt, S[k + 1], wi + 1)), at3(q0, side * (h0 + w0), valueAt(edge.skirt, S[k], wi + 1))],
        s: [S[k], S[k + 1]],
      });
    }
  }
  return out;
}

// The skirt behind a walk and its paving.
export function walkSkirts(walk, from, to) {
  const out = [];
  if (!walk.skirt?.length) return out;
  const S = sectionsOf(walk.line, from, to, [...walkBreaks(walk), ...walk.skirt.map((b) => b[0])]);
  for (let k = 0; k + 1 < S.length; k++) {
    const a = walkSection(walk, S[k]), b = walkSection(walk, S[k + 1]);
    const w0 = valueAt(walk.skirt, S[k]), w1 = valueAt(walk.skirt, S[k + 1]);
    if (noQuad(w0, w1, S[k], S[k + 1])) continue;
    out.push({
      p: [at3(a, a.back, a.y), at3(b, b.back, b.y), at3(b, b.back - walk.road * w1, valueAt(walk.skirt, S[k + 1], 2)), at3(a, a.back - walk.road * w0, valueAt(walk.skirt, S[k], 2))],
      s: [S[k], S[k + 1]],
    });
  }
  return out;
}

// The skirts on the free edges of a polygon: an entry [v, w0, y0, w1, y1] is for the ring edge from vertex v to the next.
export function polySkirts(poly) {
  if (!poly.skirt?.length) return [];
  const n = poly.p.length / 2, turn = ringArea(poly.p) <= 0 ? 1 : -1;
  const free = new Set(poly.skirt.map((e) => e[0]));
  const normal = (v) => {
    const w = (v + 1) % n, dx = poly.p[2 * w] - poly.p[2 * v], dz = poly.p[2 * w + 1] - poly.p[2 * v + 1], L = Math.hypot(dx, dz) || 1;
    return [(-dz / L) * turn, (dx / L) * turn];
  };
  // where two free edges meet they share the outer point
  const corner = (v, edge) => {
    const other = edge === v ? (v + n - 1) % n : v, a = normal(edge);
    if (!free.has(other)) return a;
    const b = normal(other), x = a[0] + b[0], z = a[1] + b[1], L = Math.hypot(x, z);
    return L > 1e-6 ? [x / L, z / L] : a;
  };
  return poly.skirt.map(([v, w0, y0, w1, y1]) => {
    const u = (v + 1) % n, a = corner(v, v), b = corner(u, v);
    const ax = poly.p[2 * v], az = poly.p[2 * v + 1], bx = poly.p[2 * u], bz = poly.p[2 * u + 1];
    return { p: [[ax, poly.y[v], az], [bx, poly.y[u], bz], [bx + b[0] * w1, y1, bz + b[1] * w1], [ax + a[0] * w0, y0, az + a[1] * w0]], s: [null, null] };
  });
}

// -- the surface ----------------------------------------------------------------------------

// What a generator returns in the end, run through in one go.
export function drain(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Triangles or items between two places where a long job can stop for the frame.
const PIECE = 200;

// Everything of a decoded record that can be stood on, as triangles in an 8 m grid. Heights are of the highest one
// that is at or under maxY. `surfacing` is the same in pieces.
export const roadSurface = (decoded) => drain(surfacing(decoded));

export function* surfacing(decoded) {
  const tris = []; // { p: 9 numbers, s: 3 or null, kind, edge }
  const cells = new Map();
  const box = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const key = (i, j) => i * 100003 + j;
  const add = (a, b, c, kind, edge, s) => {
    if (Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) < 1e-9) return;
    const tri = { a, b, c, kind, edge, s };
    tris.push(tri);
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]);
    box.minX = Math.min(box.minX, x0); box.maxX = Math.max(box.maxX, x1);
    box.minZ = Math.min(box.minZ, z0); box.maxZ = Math.max(box.maxZ, z1);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j);
        if (cells.has(k)) cells.get(k).push(tri); else cells.set(k, [tri]);
      }
    }
  };
  // corners as a skirt quad has them: two on one section's side, then back along the other
  const quad = ([a, b, c, d], kind, edge, s) => {
    add(a, b, c, kind, edge, s && [s[0], s[1], s[1]]);
    add(a, c, d, kind, edge, s && [s[0], s[1], s[0]]);
  };

  let next = PIECE;
  for (const e of decoded.edges ?? []) {
    if (tris.length >= next) { next = tris.length + PIECE; yield; }
    const kind = e.flags & FLAG.BRIDGE ? 'deck' : 'road';
    for (const [from, to] of edgeRuns(e)) {
      const S = sectionsOf(e.line, from, to);
      for (let k = 0; k + 1 < S.length; k++) {
        const q0 = sample(e.line, S[k]), q1 = sample(e.line, S[k + 1]);
        const l0 = at3(q0, -q0.hl, q0.y), r0 = at3(q0, q0.hr, q0.y), r1 = at3(q1, q1.hr, q1.y), l1 = at3(q1, -q1.hl, q1.y);
        add(l0, r0, r1, kind, e.id, [S[k], S[k], S[k + 1]]);
        add(l0, r1, l1, kind, e.id, [S[k], S[k + 1], S[k + 1]]);
      }
      for (const sk of edgeSkirts(e, from, to)) quad(sk.p, 'skirt', e.id, sk.s);
    }
  }
  for (const w of decoded.walks ?? []) {
    if (tris.length >= next) { next = tris.length + PIECE; yield; }
    const kind = w.flags & WALK_FLAG.DECK ? 'deck' : 'walk';
    const from = w.line.s[0], to = w.line.s[w.line.n - 1];
    const S = sectionsOf(w.line, from, to, walkBreaks(w));
    for (let k = 0; k + 1 < S.length; k++) {
      const a = walkSection(w, S[k]), b = walkSection(w, S[k + 1]);
      quad([at3(a, a.roadEdge, a.y), at3(b, b.roadEdge, b.y), at3(b, b.back, b.y), at3(a, a.back, a.y)], kind, null, [S[k], S[k + 1]]);
    }
    for (const sk of walkSkirts(w, from, to)) quad(sk.p, 'skirt', null, sk.s);
  }
  for (const p of decoded.polys ?? []) {
    if (tris.length >= next) { next = tris.length + PIECE; yield; }
    const v = (i) => [p.p[2 * i], p.y[i], p.p[2 * i + 1]];
    for (let i = 0; i + 2 < p.t.length; i += 3) add(v(p.t[i]), v(p.t[i + 1]), v(p.t[i + 2]), p.deck ? 'deck' : p.walk ? 'walk' : 'junction', null, null);
    for (const sk of polySkirts(p)) quad(sk.p, 'skirt', null, null);
  }

  const hit = { h: -Infinity, tri: null, u: 0, v: 0 };
  const find = (x, z, maxY) => {
    hit.h = -Infinity; hit.tri = null;
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return hit;
    for (const t of list) {
      const { a, b, c } = t;
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d;
      const v = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (h > hit.h && h <= maxY + 1e-9) { hit.h = h; hit.tri = t; hit.u = u; hit.v = v; }
    }
    return hit;
  };
  return {
    box,
    heightAt: (x, z, maxY = Infinity) => find(x, z, maxY).h,
    at(x, z, maxY = Infinity) {
      const { h, tri, u, v } = find(x, z, maxY);
      if (!tri) return null;
      return { h, kind: tri.kind, edge: tri.edge, s: tri.s ? tri.s[0] + u * (tri.s[1] - tri.s[0]) + v * (tri.s[2] - tri.s[0]) : null };
    },
  };
}

// -- rails ----------------------------------------------------------------------------------

// What a deck stops a walker with. A parapet holds the heights around its own stretch of deck, so it stops nobody
// underneath; a pier and a shore hold everything below the deck. Metres.
export const RAIL = { below: 0.5, above: 2, run: 8, step: 2 };
const PIER = { half: 0.45, under: 1 }; // half its side, and how far under the deck it ends
const SHORE = { pad: 0.5, under: 1 };  // the water's edge counts as under a deck this far to its sides
export const BESIDE = { out: 0.2, level: 0.6 }; // a deck this near outside an edge, about as high, leaves no edge there

const isDeckEdge = (e) => (e.flags & FLAG.BRIDGE) !== 0;
const isDeckWalk = (w) => (w.flags & WALK_FLAG.DECK) !== 0;

// A junction on a bridge: the outer side of each of its free ring edges, `out` metres off it, as polySkirts lays one out:
// [{ v, p: [a, b, b out, a out] }], the edge from vertex v.
export function deckSides(poly, out) {
  const n = poly.y.length, free = poly.free ?? [];
  const skirt = free.map((v) => [v, out, poly.y[v], out, poly.y[(v + 1) % n]]);
  return polySkirts({ p: poly.p, y: poly.y, skirt }).map((q, k) => ({ v: free[k], p: q.p }));
}

// The stretches of a deck as rectangles along their chords: u runs from 0 to len, v (right of it) from lo to hi.
function deckRects(decoded) {
  const out = [];
  const add = (q0, q1, lo, hi) => {
    const dx = q1.x - q0.x, dz = q1.z - q0.z, len = Math.hypot(dx, dz);
    if (len > 1e-6) out.push({ x: q0.x, z: q0.z, ux: dx / len, uz: dz / len, len, lo, hi, y: Math.min(q0.y, q1.y) });
  };
  for (const e of (decoded.edges ?? []).filter(isDeckEdge)) {
    for (const [from, to] of edgeRuns(e)) {
      const S = sectionsOf(e.line, from, to);
      for (let k = 0; k + 1 < S.length; k++) {
        const a = sample(e.line, S[k]), b = sample(e.line, S[k + 1]);
        add(a, b, -Math.max(a.hl, b.hl), Math.max(a.hr, b.hr));
      }
    }
  }
  for (const w of (decoded.walks ?? []).filter(isDeckWalk)) {
    const S = sectionsOf(w.line, w.line.s[0], w.line.s[w.line.n - 1], walkBreaks(w));
    for (let k = 0; k + 1 < S.length; k++) {
      const a = walkSection(w, S[k]), b = walkSection(w, S[k + 1]);
      const offs = [a.roadEdge, a.back, b.roadEdge, b.back];
      add(a, b, Math.min(...offs), Math.max(...offs));
    }
  }
  return out;
}

// Where segments pass under the decks of a tile: null for a tile without one, else (ax, az, bx, bz) -> [[t0, t1, y]],
// the stretches as fractions of the segment in order, each with the lowest deck over it. The wall builder keeps the rest
// of a shore and roadRails takes these, so the two agree.
export function underDecks(decoded) {
  const rects = deckRects(decoded);
  // the triangles of a junction on a bridge, counter-clockwise as they are wound, each with its lowest corner
  const tris = [];
  for (const p of (decoded.polys ?? []).filter((q) => q.deck)) {
    for (let i = 0; i + 2 < p.t.length; i += 3) {
      const v = [p.t[i], p.t[i + 1], p.t[i + 2]];
      tris.push({ c: v.map((k) => [p.p[2 * k], p.p[2 * k + 1]]), y: Math.min(...v.map((k) => p.y[k])) });
    }
  }
  if (!rects.length && !tris.length) return null;
  return (ax, az, bx, bz) => {
    const found = [];
    for (const r of rects) {
      let t0 = 0, t1 = 1;
      const clip = (p, d, lo, hi) => {
        if (Math.abs(d) < 1e-12) { if (p < lo || p > hi) t1 = -1; return; }
        const a = (lo - p) / d, b = (hi - p) / d;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      };
      const px = ax - r.x, pz = az - r.z, dx = bx - ax, dz = bz - az;
      clip(px * r.ux + pz * r.uz, dx * r.ux + dz * r.uz, -SHORE.pad, r.len + SHORE.pad);
      clip(pz * r.ux - px * r.uz, dz * r.ux - dx * r.uz, r.lo - SHORE.pad, r.hi + SHORE.pad);
      if (t1 - t0 > 1e-6) found.push([t0, t1, r.y]);
    }
    for (const { c, y } of tris) {
      let t0 = 0, t1 = 1;
      for (let i = 0; i < 3; i++) {
        const [x0, z0] = c[i], [x1, z1] = c[(i + 1) % 3], L = Math.hypot(x1 - x0, z1 - z0) || 1;
        // how far inside this side each end of the segment is, the side moved out by the pad
        const inA = ((z1 - z0) * (ax - x0) - (x1 - x0) * (az - z0)) / L + SHORE.pad;
        const inB = ((z1 - z0) * (bx - x0) - (x1 - x0) * (bz - z0)) / L + SHORE.pad;
        if (inA < 0 && inB < 0) { t1 = -1; break; }
        if (inA < 0) t0 = Math.max(t0, inA / (inA - inB));
        if (inB < 0) t1 = Math.min(t1, inA / (inA - inB));
      }
      if (t1 - t0 > 1e-6) found.push([t0, t1, y]);
    }
    found.sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [t0, t1, y] of found) {
      const last = out[out.length - 1];
      if (last && t0 <= last[1] + 1e-6) { last[1] = Math.max(last[1], t1); last[2] = Math.min(last[2], y); } else out.push([t0, t1, y]);
    }
    return out;
  };
}

// Whether a deck or a deck walk carries on at (x, z) at about height y: there the edge beside it has no face of its own.
export const deckCover = (decoded) => drain(covering(decoded));

export function* covering(decoded) {
  const decks = yield* surfacing({
    edges: (decoded.edges ?? []).filter(isDeckEdge), walks: (decoded.walks ?? []).filter(isDeckWalk), polys: (decoded.polys ?? []).filter((p) => p.deck),
  });
  return (x, z, y) => decks.heightAt(x, z, y + BESIDE.level) >= y - BESIDE.level;
}

// Where a parapet may stand. It is as thick as its slot and stands outside the paving, so there is none where a
// carriageway or a deck walk near its height comes within the slot of the paved edge: else it would stand in or across
// that one. Near is up to `over` above, and `under` below, which takes in the face of the deck and the head of someone
// walking under it, and is still less than a road beneath a bridge lies. The edge is looked at every `look` metres, and
// `fine` is how well the place a parapet starts is found.
const WALL = { slot: 0.25, over: 2, under: 3, look: 1, fine: 0.05, short: 0.5 };

// -> { runs(from, to, at), poly(p) }. runs: the stretches of [from, to] of an edge that take a parapet, where at(s, out)
// is [x, z, y] of the point `out` metres outside the paved edge. poly: the same for the free edges of a junction on a
// bridge, [{ v, runs: [[t0, t1]] }] in shares of the ring edge from vertex v.
export function* walling(decoded) {
  if (!(decoded.edges ?? []).some(isDeckEdge) && !(decoded.walks ?? []).some(isDeckWalk) && !(decoded.polys ?? []).some((p) => p.deck)) return null;
  const bare = (list) => (list ?? []).map((v) => ({ ...v, skirt: [] }));
  const ways = yield* surfacing({ edges: bare(decoded.edges), walks: bare((decoded.walks ?? []).filter(isDeckWalk)), polys: bare(decoded.polys) });
  const runs = (from, to, at) => {
    const clear = (s) => [0.02, 0.13, WALL.slot].every((out) => {
      const [x, z, y] = at(s, out);
      return ways.heightAt(x, z, y + WALL.over) < y - WALL.under;
    });
    const n = Math.max(Math.ceil((to - from) / WALL.look), 1), inset = Math.min(0.02, (to - from) / 4);
    const found = [];
    let before = from + inset, was = clear(before), start = was ? from : null;
    for (let i = 1; i <= n; i++) {
      const s = i === n ? to - inset : from + ((to - from) * i) / n, is = clear(s);
      if (is !== was) {
        let a = before, b = s;
        while (b - a > WALL.fine) { const m = (a + b) / 2; if (clear(m) === was) a = m; else b = m; }
        if (is) start = b; else found.push([start, a]);
      }
      before = s; was = is;
    }
    if (was) found.push([start, to]);
    return found.filter(([a, b]) => b - a >= Math.min(WALL.short, to - from));
  };
  const poly = (p) => deckSides(p, 1).map(({ v, p: [a, b, bOut, aOut] }) => {
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const at = (s, out) => {
      const t = s / length, mix = (from, to) => from + (to - from) * t;
      const x = mix(a[0], b[0]), z = mix(a[2], b[2]);
      return [x + (mix(aOut[0], bOut[0]) - x) * out, z + (mix(aOut[2], bOut[2]) - z) * out, mix(a[1], b[1])];
    };
    return { v, runs: length > 1e-3 ? runs(0, length, at).map(([s0, s1]) => [s0 / length, s1 / length]) : [] };
  });
  return { runs, poly };
}

// An edge of a water ring that only the bake's clipping made: it lies on the tile's clip rectangle and is no shore.
const onClip = (a, b) => {
  const m = ((a % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
  return Math.abs(a - b) < 1e-6 && (Math.abs(m - CLIP_MARGIN) < 1e-6 || Math.abs(m - (TILE_SIZE - CLIP_MARGIN)) < 1e-6);
};

// The stretch of [s0, s1] that o owns: rails are built once, by the tile that draws the road.
const owned = (o, s0, s1) => [Math.max(s0, o?.[0] ?? s0), Math.min(s1, o?.[1] ?? s1)];

// Deck parapets, piers and the water edges moved under a deck, as wall sets [{ walls, y0, y1 }] that stop a walker whose
// feet are from y0 to y1. `water` lists the tile's water rings, flat in world metres. buildTileWalls leaves out of the
// tile's walls what is returned here for them.
export const roadRails = (decoded, water = []) => drain(railing(decoded, water));

export function* railing(decoded, water = []) {
  const under = underDecks(decoded);
  if (!under) return [];
  const out = [];
  const edges = (decoded.edges ?? []).filter(isDeckEdge), walks = (decoded.walks ?? []).filter(isDeckWalk);
  const walled = yield* walling(decoded);

  // One side of a deck from s = `from` to `to`, in sets of at most RAIL.run. at(s, out) is the point of the rail at
  // out = 0, and a point that far beyond it, away from the deck.
  const parapet = (line, from, to, at) => {
    if (to - from < 1e-3) return;
    const extra = [];
    for (let s = from + RAIL.step; s < to; s += RAIL.step) extra.push(s);
    for (const [start, end] of walled.runs(from, to, at)) {
      const S = sectionsOf(line, start, end, extra);
      let run = -1, walls = [], low = Infinity, high = -Infinity;
      const close = () => {
        if (walls.length) out.push({ walls: Float32Array.from(walls), y0: low - RAIL.below, y1: high + RAIL.above });
        walls = []; low = Infinity; high = -Infinity;
      };
      for (let k = 0; k + 1 < S.length; k++) {
        const n = Math.floor(((S[k] + S[k + 1]) / 2 - from) / RAIL.run);
        if (n !== run) { close(); run = n; }
        const a = at(S[k], 0), b = at(S[k + 1], 0);
        walls.push(a[0], a[1], b[0], b[1]);
        low = Math.min(low, a[2], b[2]); high = Math.max(high, a[2], b[2]);
      }
      close();
    }
  };

  for (const e of edges) {
    for (const [s0, s1] of edgeRuns(e)) {
      const [from, to] = owned(e.o, s0, s1);
      for (const side of [-1, 1]) {
        parapet(e.line, from, to, (s, beyond) => {
          const q = sample(e.line, s);
          return [...offsetPoint(q, side * ((side < 0 ? q.hl : q.hr) + beyond)), q.y];
        });
        yield;
      }
    }
    for (const s of e.piers ?? []) {
      const q = sample(e.line, s);
      const corner = (along, across) => offsetPoint({ x: q.x + q.tx * along, z: q.z + q.tz * along, tx: q.tx, tz: q.tz }, across);
      const h = PIER.half, c = [corner(-h, -h), corner(h, -h), corner(h, h), corner(-h, h)];
      out.push({ walls: Float32Array.from(c.flatMap((p, i) => [...p, ...c[(i + 1) % 4]])), y0: -Infinity, y1: q.y - PIER.under });
    }
  }
  for (const p of (decoded.polys ?? []).filter((q) => q.deck)) {
    const sides = deckSides(p, BESIDE.out);
    walled.poly(p).forEach(({ runs }, k) => {
      const [a, b] = sides[k].p;
      const mix = (t) => a.map((c, i) => c + (b[i] - c) * t);
      for (const [t0, t1] of runs) {
        const c = mix(t0), d = mix(t1);
        out.push({ walls: Float32Array.of(c[0], c[2], d[0], d[2]), y0: Math.min(c[1], d[1]) - RAIL.below, y1: Math.max(c[1], d[1]) + RAIL.above });
      }
    });
    yield;
  }
  for (const w of walks) {
    const [from, to] = owned(w.o, w.line.s[0], w.line.s[w.line.n - 1]);
    parapet(w.line, from, to, (s, beyond) => {
      const q = walkSection(w, s);
      return [...offsetPoint(q, q.back - w.road * beyond), q.y];
    });
    yield;
  }

  for (const ring of water) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = ring[j], az = ring[j + 1], bx = ring[i], bz = ring[i + 1];
      if (onClip(ax, bx) || onClip(az, bz)) continue;
      for (const [t0, t1, y] of under(ax, az, bx, bz)) {
        const walls = Float32Array.of(ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1);
        out.push({ walls, y0: -Infinity, y1: y - SHORE.under });
      }
    }
  }
  return out;
}

// -- the record -----------------------------------------------------------------------------

const dm = (v) => Math.round(v * 10);
const cm = (v) => Math.round(v * 100);

// Douglas-Peucker over indices 0..n-1: which to keep so that dist(i, a, b) stays within tol.
function keep(n, tol, dist) {
  const on = new Uint8Array(n);
  on[0] = on[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, most = tol;
    for (let i = a + 1; i < b; i++) { const d = dist(i, a, b); if (d > most) { most = d; far = i; } }
    if (far >= 0) { on[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (on[i]) out.push(i);
  return out;
}

// `weight(i)` makes the tolerance stricter at some vertices.
const planKeep = (line, tol, weight = () => 1) => keep(line.n, tol, (i, a, b) => {
  const dx = line.x[b] - line.x[a], dz = line.z[b] - line.z[a], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(Math.max(((line.x[i] - line.x[a]) * dx + (line.z[i] - line.z[a]) * dz) / l2, 0), 1) : 0;
  return Math.hypot(line.x[i] - line.x[a] - dx * t, line.z[i] - line.z[a] - dz * t) * weight(i);
});

// Breakpoints [[s, ...values]] thinned: each value stays within its tolerance of the straight run.
function thinList(list, tols) {
  if (list.length < 3) return list;
  const idx = keep(list.length, 1, (i, a, b) => {
    const t = list[b][0] > list[a][0] ? (list[i][0] - list[a][0]) / (list[b][0] - list[a][0]) : 0;
    let worst = 0;
    for (let k = 0; k < tols.length; k++) worst = Math.max(worst, Math.abs(list[i][k + 1] - list[a][k + 1] - (list[b][k + 1] - list[a][k + 1]) * t) / tols[k]);
    return worst;
  });
  return idx.map((i) => list[i]);
}

// -- skirts ---------------------------------------------------------------------------------

// A skirt is as wide as it drops, within these, so the record holds only the drop: how far the foot lies under the edge
// beside it. Metres.
export const skirtWidth = (drop) => Math.min(Math.max(drop, 0.5), 4);
// the drop the record leaves out, cm: the ground lies 0.09 under a road, and a walk stands 0.15 above the road beside it
const DROP = { edge: 12, walk: 27 };
// How far a thinned foot may move. The bake puts it 2 cm under the ground: it may sink 10 cm more, where nothing shows,
// but rise only 3 cm, so that it never stands more than a centimetre over the ground. A skirt sunk deeper is that much wider too, which
// keeps it under a bank that falls no steeper than the skirt does.
const FOOT = { over: 0.03, under: 0.09 };
const TAPER = 0.002;      // metres of s over which a decoded skirt begins and ends
const SKIRT_REACH = 0.15; // metres of a run's end that a skirt may fall short of it and still count as all of it

const clampTo = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// The stretches of one side of a skirt list [s, ..., width, foot, ...] that have a skirt: each a run of [s, drop]. A run
// reaches half way to the breakpoint without a skirt beside it.
function sideRuns(list, wi, yAt) {
  const runs = [];
  let run = null;
  for (let k = 0; k < list.length; k++) {
    const s = list[k][0];
    if (list[k][wi] <= 0) { run = null; continue; }
    const drop = yAt(s) - list[k][wi + 1];
    if (!run) {
      runs.push(run = []);
      const half = k ? Math.min((s - list[k - 1][0]) / 2, 0.1) : 0;
      if (half > 2 * TAPER) run.push([s - half, drop]);
    }
    run.push([s, drop]);
    const next = list[k + 1];
    if (next && next[wi] <= 0) {
      const half = Math.min((next[0] - s) / 2, 0.1);
      if (half > 2 * TAPER) run.push([s + half, drop]);
    }
  }
  return runs;
}

// A skirt list from the runs of each side: [s, width, foot's y] for every side. It has a breakpoint wherever a run has
// one and at every s of `also` (where the edge's height bends, so that the foot follows it).
function skirtList(sides, yAt, also, def) {
  const at = [];
  for (const runs of sides) {
    for (const run of runs) {
      const from = run[0][0], to = run[run.length - 1][0];
      at.push(from - TAPER, to + TAPER);
      for (const [s] of run) at.push(s);
      for (const s of also) if (s > from && s < to) at.push(s);
    }
  }
  at.sort((a, b) => a - b);
  const lo = also[0], hi = also[also.length - 1];
  const out = [];
  let last = -Infinity;
  for (const s of at) {
    if (s - last <= 1.5e-3 || s < lo - 1e-6 || s > hi + 1e-6) continue;
    last = s;
    const y = yAt(s), entry = [s];
    for (const runs of sides) {
      const run = runs.find((r) => s >= r[0][0] - 1e-6 && s <= r[r.length - 1][0] + 1e-6);
      if (run) { const drop = valueAt(run, s); entry.push(skirtWidth(drop), y - drop); } else entry.push(0, y - def / 100);
    }
    out.push(entry);
  }
  return out;
}

// A skirt list with a breakpoint added, between two of its own, at every s of `also`.
function withAlso(list, also) {
  const out = [list[0]];
  let k = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    while (k < also.length && also[k] <= a[0] + 0.01) k++;
    for (; k < also.length && also[k] < b[0] - 0.01; k++) {
      const t = (also[k] - a[0]) / (b[0] - a[0]);
      // a side that begins or ends between the two keeps doing so where it did
      out.push(a.map((v, c) => (!c ? also[k] : c % 2 && (v <= 0) !== (b[c] <= 0) ? (t < 0.5 ? v : b[c]) : v + (b[c] - v) * t)));
    }
    out.push(b);
  }
  return out;
}

// The fewest straight stretches, taken greedily, that stay between each point's lowest and highest drop. band(drop) gives
// those two.
function fitRun(run, band, def) {
  const bands = run.map(([, drop]) => band(drop));
  const first = run[0][0];
  if (bands.every(([lo, hi]) => lo <= def && def <= hi)) return [[first, def], [run[run.length - 1][0], def]];
  const out = [];
  // it starts in the middle of what the longest stretch from the first point has in common
  let [low, high] = bands[0];
  for (let i = 1; i < bands.length && Math.max(low, bands[i][0]) <= Math.min(high, bands[i][1]); i++) { low = Math.max(low, bands[i][0]); high = Math.min(high, bands[i][1]); }
  let s0 = first, v0 = Math.round(clampTo((low + high) / 2, bands[0][0], bands[0][1]) * 100) / 100;
  out.push([s0, v0]);
  let lo = -Infinity, hi = Infinity;
  for (let i = 1; i < run.length; i++) {
    const ds = run[i][0] - s0;
    if (ds <= 1e-6) continue;
    const a = (bands[i][0] - v0) / ds, b = (bands[i][1] - v0) / ds;
    if (Math.max(a, lo) <= Math.min(b, hi)) { lo = Math.max(a, lo); hi = Math.min(b, hi); continue; }
    const s = run[i - 1][0], v = Math.round((v0 + clampTo(0, lo, hi) * (s - s0)) * 100) / 100;
    if (s > s0 + 1e-6) { out.push([s, v]); s0 = s; v0 = v; lo = -Infinity; hi = Infinity; i--; continue; }
    // two points at one place that no one value holds: a step
    s0 = run[i][0]; v0 = Math.round(clampTo(v0, bands[i][0], bands[i][1]) * 100) / 100; out.push([s0, v0]);
  }
  const end = run[run.length - 1][0];
  if (end > s0 + 1e-6 || out.length < 2) out.push([end, Math.round((v0 + clampTo(0, lo, hi) * (end - s0)) * 100) / 100]);
  return out;
}

// One that has reached its widest moves no further out as it sinks, so it is held deep: the ground under it bends.
const footBand = (drop) => [drop > 4 ? drop + FOOT.over : drop - FOOT.over, drop + FOOT.under];

// Skirt breakpoints [s, width, foot's y] or [s, left width, y, right width, y] thinned, each side for itself. `yAt` is
// the edge's height and `also` the s where it bends. A side stays without a skirt where it had none; the widths of the
// result follow from the drops.
export function thinSkirt(list, yAt = () => 0, also = list.map((b) => b[0])) {
  if (!list.length) return list;
  list = withAlso(list, also);
  const walk = list[0].length === 3, def = walk ? DROP.walk : DROP.edge;
  const sides = (walk ? [1] : [1, 3]).map((wi) => sideRuns(list, wi, yAt).map((run) => fitRun(run, footBand, def / 100)));
  return skirtList(sides, yAt, also, def);
}

// One side of a skirt in the record: 0 where it covers all of `spans` at the usual drop (left out), [] for none, else a
// list of runs, s in dm and drops in cm: [s, length] at the usual drop, [s, length, drop] at another, and
// [s, drop, ds, drop, ...] where it changes.
function encodeSide(list, wi, yAt, spans, def) {
  const runs = sideRuns(list, wi, yAt).map((run) => {
    const pts = run.map(([s, d]) => [dm(s), cm(d)]);
    return keep(pts.length, 0.8, (i, a, b) => {
      const t = pts[b][0] > pts[a][0] ? (pts[i][0] - pts[a][0]) / (pts[b][0] - pts[a][0]) : 0;
      return Math.abs(pts[i][1] - pts[a][1] - (pts[b][1] - pts[a][1]) * t);
    }).map((i) => pts[i]);
  });
  const usual = runs.every((r) => r.every((p) => p[1] === def));
  const reach = dm(SKIRT_REACH);
  if (usual && spans.every(([a, b]) => runs.some((r) => r[0][0] <= dm(a) + reach && r[r.length - 1][0] >= dm(b) - reach))) return 0;
  return runs.map((r) => {
    const [s0, d0] = r[0];
    if (r.every((p) => p[1] === d0)) return d0 === def ? [s0, r[r.length - 1][0] - s0] : [s0, r[r.length - 1][0] - s0, d0];
    return r.flatMap(([s, d], i) => [i ? s - r[i - 1][0] : s, d]);
  });
}

function decodeSide(code, def, from, to) {
  if (!code) return [[[from, def / 100], [to, def / 100]]];
  return code.map((r) => {
    if (r.length < 4) {
      const d = (r[2] ?? def) / 100;
      return [[r[0] / 10, d], [(r[0] + r[1]) / 10, d]];
    }
    const out = [];
    for (let i = 0, s = 0; i < r.length; i += 2) { s += r[i]; out.push([s / 10, r[i + 1] / 100]); }
    return out;
  });
}

const heightOn = (line) => { const q = {}; return (s) => sample(line, s, q).y; };

// the s of the vertices that a line's height needs, to 2 mm, and of its two ends
function bends(line) {
  return keep(line.n, 0.002, (i, a, b) => {
    const t = (line.s[i] - line.s[a]) / (line.s[b] - line.s[a]);
    return Math.abs(line.y[i] - line.y[a] - (line.y[b] - line.y[a]) * t);
  }).map((i) => line.s[i]);
}

// How far a walk's widths may move when its breakpoints are thinned. A kerb laps 0.1 m over its road's edge, so the
// strip may lose a little less than that.
const STRIP_UP = 0.08, STRIP_DOWN = 0.08, PAVE_TOL = 0.2;

// Breakpoints [s, width, flag?] thinned: each width stays within `up` over and `down` under the straight run, a flag
// holds from its entry to the next, and there is a width where and only where there was one.
export function thinWidths(list, up, down) {
  if (list.length < 3) return list;
  const idx = keep(list.length, 1, (i, a, b) => {
    const t = list[b][0] > list[a][0] ? (list[i][0] - list[a][0]) / (list[b][0] - list[a][0]) : 0;
    const is = list[i][1], run = list[a][1] + (list[b][1] - list[a][1]) * t, off = run - is;
    if (list[i][2] !== list[a][2] || (run > 1e-9) !== (is > 1e-9)) return 2;
    return off > 0 ? off / up : -off / down;
  });
  return idx.map((i) => list[i]);
}

// A line from plan points with their s, a height list, a width list and the two end headings. Every breakpoint of a
// list becomes a vertex.
function buildLine(plan, ys, hs, head0, head1) {
  const s0 = plan[0][2], s1 = plan[plan.length - 1][2];
  const breaks = [];
  for (const list of [ys, hs]) for (const b of list) if (b[0] > s0 && b[0] < s1) breaks.push(b[0]);
  breaks.sort((a, b) => a - b);
  const pts = [plan[0]];
  let k = 0;
  for (let i = 1; i < plan.length; i++) {
    const [ax, az, as] = plan[i - 1], [bx, bz, bs] = plan[i];
    for (; k < breaks.length && breaks[k] < bs; k++) {
      const s = breaks[k];
      if (s - pts[pts.length - 1][2] < 0.06 || bs - s < 0.06) continue;
      const t = (s - as) / (bs - as);
      pts.push([ax + (bx - ax) * t, az + (bz - az) * t, s]);
    }
    pts.push(plan[i]);
  }
  const line = makeLine(pts.map((p) => p[0]), pts.map((p) => p[1]), pts.map((p) => valueAt(ys, p[2])),
    pts.map((p) => valueAt(hs, p[2], 1)), pts.map((p) => valueAt(hs, p[2], 2)), s0, head0, head1);
  return line;
}

const lists = (line, idx, tols, ...values) => thinList(idx.map((i) => [line.s[i], ...values.map((v) => v[i])]), tols);

// The line of a whole edge or walk as its record will hold it: plan points simplified and to 0.1 m, heights to 1 cm,
// widths to 0.1 m. `map` takes an s of the old line to the new one.
function thinLine(line, tol, weight, ends = () => false) {
  const idx = planKeep(line, tol, weight);
  const pts = idx.map((i) => [dm(line.x[i]) / 10, dm(line.z[i]) / 10]);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const table = idx.map((i, k) => [line.s[i], S[k]]);
  const map = (s) => valueAt(table, s);
  const all = Array.from({ length: line.n }, (_, i) => i);
  const ys = keep(line.n, Y_TOL, (i, a, b) => {
    const t = (line.s[i] - line.s[a]) / (line.s[b] - line.s[a]);
    return Math.abs(line.y[i] - line.y[a] - (line.y[b] - line.y[a]) * t) * (ends(i) ? Y_TOL / Y_END_TOL : 1);
  }).map((i) => [map(line.s[i]), cm(line.y[i]) / 100]);
  const hs = lists(line, all, [W_TOL, W_TOL], line.hl, line.hr).map(([s, l, r]) => [map(s), dm(l) / 10, dm(r) / 10]);
  return { line: buildLine(pts.map((p, i) => [...p, S[i]]), ys, hs, line.head0, line.head1), map, length: S[S.length - 1] };
}

function thinEdge(e) {
  const s0 = e.line.s[0], s1 = e.line.s[e.line.n - 1];
  const nearEnd = (i) => Math.min(e.line.s[i] - s0, s1 - e.line.s[i]) < END_REACH;
  const { line, map, length } = thinLine(e.line, PLAN_TOL, (i) => (nearEnd(i) ? PLAN_TOL / END_TOL : 1), nearEnd);
  const span = ([a, b, ...rest]) => [map(a), map(b), ...rest];
  const point = ([s, ...rest]) => [map(s), ...rest];
  return {
    ...e, line, s: 0, o: [0, length],
    ends: (e.ends ?? [e.line.s[0], e.line.s[e.line.n - 1]]).map(map),
    parking: (e.parking ?? []).map(span), gaps: (e.gaps ?? []).map(span), lot: (e.lot ?? []).map(span),
    marks: (e.marks ?? []).map(point), piers: (e.piers ?? []).map(map), ...(e.ease && { ease: e.ease.map(point) }),
    skirt: thinSkirt((e.skirt ?? []).map(point), heightOn(line), bends(line)),
  };
}

function thinWalk(w) {
  const { line, map, length } = thinLine(w.line, WALK_TOL);
  const point = ([s, ...rest]) => [map(s), ...rest];
  return {
    ...w, line, o: [0, length],
    strip: thinWidths(w.strip ?? [], STRIP_UP, STRIP_DOWN).map(([s, m, paved]) => [map(s), m > 0 ? m + LAP : 0, paved]),
    pave: thinWidths(w.pave ?? [], PAVE_TOL, PAVE_TOL).map(point), drops: (w.drops ?? []).map(([a, b]) => [map(a), map(b)]),
    skirt: thinSkirt((w.skirt ?? []).map(point), heightOn(line), bends(line)),
  };
}

// The stretches [a, b] of s where the line is inside the rectangle.
function inRect(line, x0, z0, x1, z1) {
  const out = [];
  for (let i = 0; i + 1 < line.n; i++) {
    let t0 = 0, t1 = 1;
    for (const [p, d, lo, hi] of [[line.x[i], line.x[i + 1] - line.x[i], x0, x1], [line.z[i], line.z[i + 1] - line.z[i], z0, z1]]) {
      if (d === 0) { if (p < lo || p > hi) t1 = -1; continue; }
      const a = (lo - p) / d, b = (hi - p) / d;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t1 <= t0) continue;
    const L = line.s[i + 1] - line.s[i];
    out.push([line.s[i] + L * t0, line.s[i] + L * t1]);
  }
  return out;
}

const merged = (runs) => {
  const out = [];
  for (const [a, b] of runs.slice().sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

// Which tile owns which stretch of a line: Map(key -> [[s0, s1], ...]).
function owners(line) {
  const cuts = [line.s[0], line.s[line.n - 1]];
  for (let i = 0; i + 1 < line.n; i++) {
    for (const p of [line.x, line.z]) {
      const a = p[i], b = p[i + 1];
      for (let k = Math.floor(Math.min(a, b) / TILE_SIZE) + 1; k * TILE_SIZE < Math.max(a, b); k++) cuts.push(line.s[i] + ((k * TILE_SIZE - a) / (b - a)) * (line.s[i + 1] - line.s[i]));
    }
  }
  cuts.sort((a, b) => a - b);
  const out = new Map();
  for (let i = 0; i + 1 < cuts.length; i++) {
    if (cuts[i + 1] - cuts[i] < 0.01) continue;
    const q = sample(line, (cuts[i] + cuts[i + 1]) / 2);
    const k = tileKey(Math.floor(q.x / TILE_SIZE), Math.floor(q.z / TILE_SIZE));
    if (!out.has(k)) out.set(k, []);
    const runs = out.get(k), last = runs[runs.length - 1];
    if (last && cuts[i] - last[1] < 0.02) last[1] = cuts[i + 1]; else runs.push([cuts[i], cuts[i + 1]]);
  }
  return out;
}

// The pieces of one thinned line, a tile each: { key, o, i, j }. A piece runs from vertex i to vertex j, which are plan
// points, and reaches CLIP_MARGIN past its tile, so paint, doors and the map have the road up to the tile's edge.
function piecesOf(line) {
  const plan = planKeep(line, 1e-6), owned = owners(line);
  const near = new Set(owned.keys());
  const length = line.s[line.n - 1] - line.s[0];
  for (let k = 0, n = Math.ceil(length / CLIP_MARGIN); k <= n; k++) {
    const q = sample(line, line.s[0] + (length * k) / Math.max(n, 1));
    for (const dx of [-CLIP_MARGIN, CLIP_MARGIN]) for (const dz of [-CLIP_MARGIN, CLIP_MARGIN]) near.add(tileKey(Math.floor((q.x + dx) / TILE_SIZE), Math.floor((q.z + dz) / TILE_SIZE)));
  }
  const out = [];
  for (const key of near) {
    const [tx, tz] = key.split('_').map(Number), [ox, oz] = tileOrigin(tx, tz), mine = owned.get(key) ?? [];
    const reach = merged([
      ...inRect(line, ox - CLIP_MARGIN, oz - CLIP_MARGIN, ox + TILE_SIZE + CLIP_MARGIN, oz + TILE_SIZE + CLIP_MARGIN),
      ...mine.map(([a, b]) => [a - CLIP_MARGIN, b + CLIP_MARGIN]),
    ]);
    for (const [lo, hi] of reach) {
      const own = mine.filter(([a, b]) => a >= lo - 0.01 && b <= hi + 0.01);
      const parts = own.length ? own : [null];
      parts.forEach((o, n) => {
        const a = n ? (parts[n - 1][1] + o[0]) / 2 : lo, b = n + 1 < parts.length ? (o[1] + parts[n + 1][0]) / 2 : hi;
        let i = 0, j = plan.length - 1;
        while (i + 2 < plan.length && line.s[plan[i + 1]] <= a) i++;
        while (j > i + 1 && line.s[plan[j - 1]] >= b) j--;
        const start = Math.max(a, line.s[0]);
        out.push({ key, o: o ?? [start, start], i: plan[i], j: plan[j] });
      });
    }
  }
  return out;
}

function sliceLine(l, i, j) {
  const cut = (a) => a.subarray(i, j + 1);
  return makeLine(cut(l.x), cut(l.z), cut(l.y), cut(l.hl), cut(l.hr), l.s[i], Math.atan2(l.tz[i], l.tx[i]), Math.atan2(l.tz[j], l.tx[j]));
}

// The breakpoints a piece from a to b needs: those inside, and one beyond each end.
const points = (list, a, b) => list.filter((e, k) => (k + 1 >= list.length || list[k + 1][0] >= a) && (k === 0 || list[k - 1][0] <= b));
// A skirt from a to b, with a breakpoint at each: its record measures every foot from the edge beside it, and there is no
// edge beyond the piece.
function clipSkirt(list, a, b) {
  if (!list.length) return list;
  const at = (s) => list[0].map((_, c) => (c ? valueAt(list, s, c) : s));
  const inner = list.filter((e) => e[0] > a + 1e-3 && e[0] < b - 1e-3);
  return [at(a), ...inner, at(b)];
}
const spans = (list, a, b) => list.filter(([p, q]) => q >= a - 1 && p <= b + 1);

// A polygon's skirt with every foot that is near the usual drop put at it, so the record can leave it out.
function thinPoly(p) {
  if (!p.skirt?.length) return p;
  const n = p.p.length / 2, usual = DROP.edge / 100;
  const foot = (v, y) => {
    const [lo, hi] = footBand(p.y[v] - y);
    const drop = lo <= usual && usual <= hi ? usual : Math.round((p.y[v] - y) * 100) / 100;
    return [skirtWidth(drop), p.y[v] - drop];
  };
  return { ...p, skirt: p.skirt.map(([v, , y0, , y1]) => [v, ...foot(v, y0), ...foot((v + 1) % n, y1)]) };
}

// Whole roads, as netToRoads gives them, thinned and cut: Map(tile key -> { edges, polys, walks }). A junction goes to
// the tile that holds its centre.
export function cutByTile(roads) {
  const tiles = new Map();
  const tile = (key) => tiles.get(key) ?? tiles.set(key, { edges: [], polys: [], walks: [] }).get(key);
  for (const whole of roads.edges ?? []) {
    const e = thinEdge(whole);
    for (const { key, o, i, j } of piecesOf(e.line)) {
      const line = sliceLine(e.line, i, j), a = line.s[0], b = line.s[line.n - 1];
      tile(key).edges.push({
        ...e, line, s: a, o,
        parking: spans(e.parking, a, b), gaps: spans(e.gaps, a, b), lot: spans(e.lot, a, b),
        marks: e.marks.filter(([s]) => s >= a - 3 && s <= b + 3),
        piers: e.piers.filter((s) => s >= o[0] && s < o[1]), // one tile draws a pier
        skirt: clipSkirt(e.skirt, a, b),
      });
    }
  }
  for (const whole of roads.walks ?? []) {
    const w = thinWalk(whole);
    for (const { key, o, i, j } of piecesOf(w.line)) {
      const line = sliceLine(w.line, i, j), a = line.s[0], b = line.s[line.n - 1];
      tile(key).walks.push({ ...w, line, o, strip: points(w.strip, a, b), pave: points(w.pave, a, b), drops: spans(w.drops, a - KERB.ramp, b + KERB.ramp), skirt: clipSkirt(w.skirt, a, b) });
    }
  }
  for (const p of roads.polys ?? []) {
    const [x, z] = ringCentroid(p.p);
    tile(tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))).polys.push(thinPoly(p));
  }
  return tiles;
}

// Whole roads to the `r` of every tile that holds any: Map(key -> r).
export function roadTiles(roads) {
  const out = new Map();
  for (const [key, tile] of cutByTile(roads)) {
    const [tx, tz] = key.split('_').map(Number);
    out.set(key, encodeRoads(tile, tx, tz));
  }
  return out;
}

// The bake's network as whole roads of the decoded shape.
export function netToRoads(net, junctions, walks = []) {
  return {
    edges: net.edges.map((e) => ({
      id: e.id, s: e.line.s[0], o: [e.line.s[0], e.line.s[e.line.n - 1]], cls: e.cls, flags: e.flags, lanes: e.lanes, nom: e.nom,
      line: e.line, ends: [e.line.s[0] + e.trim[0], e.line.s[e.line.n - 1] - e.trim[1]],
      parking: e.parking ?? [], gaps: e.gaps ?? [], lot: e.lot ?? [], marks: e.marks ?? [], piers: e.piers ?? [], skirt: e.skirt ?? [],
      ...(e.ease && { ease: e.ease }),
    })),
    // a landing at a crosswalk is walked on, not driven on
    polys: (junctions?.list ?? []).flatMap((j) => (j.kind === 'landing' ? j.polys.map((p) => ({ ...p, walk: true })) : j.polys)),
    walks,
  };
}

const deltas = (flat, ox, oz) => {
  const out = [];
  let px = 0, pz = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const x = dm(flat[i] - ox), z = dm(flat[i + 1] - oz);
    out.push(x - px, z - pz);
    px = x; pz = z;
  }
  return out;
};
const undelta = (d, ox, oz) => {
  const out = new Array(d.length);
  let x = 0, z = 0;
  for (let i = 0; i < d.length; i += 2) {
    x += d[i]; z += d[i + 1];
    out[i] = ox + x / 10; out[i + 1] = oz + z / 10;
  }
  return out;
};

// -- what the record leaves out, and what it works out again ---------------------------------

// a two-lane service road 6 m wide is what most edges are
const USUAL = { cls: CLASSES.indexOf('service'), nom: 30, lanes: [1, 1], walkC: SURFACE.CONCRETE, walkH: 18 };
const TURN_TOL = 0.0035; // radians: an end heading this near its end segment's is left out
const SAME = 0.05;      // metres, how far the surfaces of two triangulations may differ for the record to hold none

const toCm = (v) => Math.round(v * 100) / 10; // decimetres to the centimetre, so both pieces of a cut agree

// each number as its step from the one before, the first as it is
const steps = (list) => list.map((v, i) => (i ? v - list[i - 1] : v));
const summed = (list) => { let t = 0; return list.map((v) => (t += v)); };

// Ears of a ring (flat [x, z, ...], counter-clockwise seen from above): the triangles the record need not hold.
function earclip(p) {
  const n = p.length / 2, left = Array.from({ length: n }, (_, i) => i), out = [];
  const turn = ringArea(p) <= 0 ? 1 : -1;
  const cross = (a, b, c) => turn * ((p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]));
  while (left.length > 3) {
    let cut = -1;
    for (let k = 0; k < left.length && cut < 0; k++) {
      const a = left[(k + left.length - 1) % left.length], b = left[k], c = left[(k + 1) % left.length];
      if (cross(a, b, c) >= -1e-9) continue;
      if (left.every((v) => v === a || v === b || v === c || cross(a, b, v) > -1e-9 || cross(b, c, v) > -1e-9 || cross(c, a, v) > -1e-9)) cut = k;
    }
    if (cut < 0) return null;
    out.push(left[(cut + left.length - 1) % left.length], left[cut], left[(cut + 1) % left.length]);
    left.splice(cut, 1);
  }
  out.push(...left);
  return out;
}

// Whether two triangulations of a ring make the same surface. Between them it is furthest apart where a side that only one
// of them has crosses one of the other's, or passes a corner.
function sameSurface(p, y, s, t) {
  const n = y.length, key = (a, b) => (a < b ? a * n + b : b * n + a);
  const sides = (list) => {
    const out = new Map();
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[i - (i % 3) + ((i + 1) % 3)];
      if ((a + 1) % n !== b && (b + 1) % n !== a) out.set(key(a, b), [a, b]);
    }
    return out;
  };
  const S = sides(s), T = sides(t);
  const only = (of, not) => [...of].filter(([k]) => !not.has(k)).map(([, side]) => side);
  const inS = only(S, T), inT = only(T, S);
  const cross = (ax, az, bx, bz) => ax * bz - az * bx;
  for (const [a, b] of [...inS, ...inT]) {
    const dx = p[2 * b] - p[2 * a], dz = p[2 * b + 1] - p[2 * a + 1], L2 = dx * dx + dz * dz;
    for (let v = 0; v < n; v++) {
      if (v === a || v === b) continue;
      const ex = p[2 * v] - p[2 * a], ez = p[2 * v + 1] - p[2 * a + 1], u = (ex * dx + ez * dz) / L2;
      if (u > 0 && u < 1 && Math.abs(cross(dx, dz, ex, ez)) < 1e-3 * Math.sqrt(L2) && Math.abs(y[a] + (y[b] - y[a]) * u - y[v]) > SAME) return false;
    }
  }
  for (const [a, b] of inS) {
    const dx = p[2 * b] - p[2 * a], dz = p[2 * b + 1] - p[2 * a + 1];
    for (const [c, d] of inT) {
      const ex = p[2 * d] - p[2 * c], ez = p[2 * d + 1] - p[2 * c + 1], by = cross(dx, dz, ex, ez);
      if (Math.abs(by) < 1e-9) continue;
      const fx = p[2 * c] - p[2 * a], fz = p[2 * c + 1] - p[2 * a + 1], u = cross(fx, fz, ex, ez) / by, v = cross(fx, fz, dx, dz) / by;
      if (u > 0 && u < 1 && v > 0 && v < 1 && Math.abs(y[a] + (y[b] - y[a]) * u - y[c] - (y[d] - y[c]) * v) > SAME) return false;
    }
  }
  return true;
}

// a polygon's skirted ring edges as runs: [first vertex, edges] at the usual drop, else with a drop (cm) per vertex
function encodePolySkirt(poly, skirt) {
  const out = [];
  // a junction on a bridge has no skirt: its free ring edges, where its parapets stand, are all there is
  if (poly.deck) {
    for (const v of (poly.free ?? []).slice().sort((a, b) => a - b)) {
      const run = out[out.length - 1];
      if (run && v === run[0] + run[1]) run[1]++; else out.push([v, 1]);
    }
    return out;
  }
  let run = null;
  for (const [v, , y0, , y1] of skirt.slice().sort((a, b) => a[0] - b[0])) {
    const d0 = cm(poly.y[v] - y0), d1 = cm(poly.y[(v + 1) % poly.y.length] - y1);
    if (run && v === run.v + run.drops.length - 1) run.drops.push(d1);
    else out.push(run = { v, drops: [d0, d1] });
  }
  return out.map(({ v, drops }) => (drops.every((d) => d === DROP.edge) ? [v, drops.length - 1] : [v, drops.length - 1, ...drops]));
}

// The lot stretches of a piece. One that reaches an end of the ribbon takes the whole piece beyond it: the record holds
// a stretch to the decimetre and the line ends between two, which would leave a sliver of road in a car park.
const LOT_SNAP = 0.15;
function lotsOf(code, [from, to], s0, s1) {
  return (code ?? []).map(([a, b]) => [a / 10 <= from + LOT_SNAP ? s0 : a / 10, b / 10 >= to - LOT_SNAP ? s1 : b / 10]);
}

function decodePolySkirt(code, y) {
  return code.flatMap(([v, n, ...drops]) => Array.from({ length: n }, (_, k) => {
    const a = (v + k) % y.length, b = (v + k + 1) % y.length;
    const d0 = (drops[k] ?? DROP.edge) / 100, d1 = (drops[k + 1] ?? DROP.edge) / 100;
    return [a, skirtWidth(d0), y[a] - d0, skirtWidth(d1), y[b] - d1];
  }));
}

// p, d and y of a line. The vertices a breakpoint added lie on their segment and drop out again.
function encodeLine(rec, line, ox, oz) {
  const plan = planKeep(line, 1e-6);
  const all = Array.from({ length: line.n }, (_, i) => i);
  rec.p = deltas(plan.flatMap((i) => [line.x[i], line.z[i]]), ox, oz);
  // headings: left out where they are the end segments' own
  const n = plan.length, along = (i, j) => Math.atan2(dm(line.z[j] - oz) - dm(line.z[i] - oz), dm(line.x[j] - ox) - dm(line.x[i] - ox));
  const off = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const d = [off(line.head0, along(plan[0], plan[1])), off(line.head1, along(plan[n - 2], plan[n - 1]))];
  if (d.some((v) => Math.abs(v) > TURN_TOL)) rec.d = d.map((v) => Math.round(v * 1000));
  // y: the first height, then steps of s and height
  let s = base(line), y = 0;
  rec.y = lists(line, all, [0.004], line.y).flatMap(([at, h], i) => {
    const out = i ? [dm(at) - s, cm(h) - y] : [cm(h)];
    s = i ? dm(at) : s; y = cm(h);
    return out;
  });
}

// `hs` is [[s, left, right]] or empty for one width; s0 and s1 are the line's ends as they come out of p.
function decodeLine(rec, half, ox, oz) {
  const flat = undelta(rec.p, ox, oz), from = (rec.s ?? 0) / 10;
  const plan = [[flat[0], flat[1], from]];
  for (let i = 2; i < flat.length; i += 2) {
    const [x, z, s] = plan[plan.length - 1];
    plan.push([flat[i], flat[i + 1], s + Math.hypot(flat[i] - x, flat[i + 1] - z)]);
  }
  const ys = [[from, rec.y[0] / 100]];
  for (let i = 1, s = dm(from), y = rec.y[0]; i + 1 < rec.y.length; i += 2) {
    s += rec.y[i]; y += rec.y[i + 1];
    ys.push([s / 10, y / 100]);
  }
  const hs = [[from, (rec.h ?? half)[0] / 10, (rec.h ?? half)[1] / 10]];
  if (rec.h) for (let i = 2, s = dm(from); i + 2 < rec.h.length; i += 3) { s += rec.h[i]; hs.push([s / 10, rec.h[i + 1] / 10, rec.h[i + 2] / 10]); }
  const n = plan.length, along = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const head = (k, a, b) => (rec.d ? along(a, b) + rec.d[k] / 1000 : undefined);
  return buildLine(plan, ys, hs, head(0, plan[0], plan[1]), head(1, plan[n - 2], plan[n - 1]));
}

// flat record arrays to rows of n, and back
const rows = (flat, n) => Array.from({ length: (flat?.length ?? 0) / n }, (_, k) => flat.slice(k * n, k * n + n));
const put = (rec, key, value) => { if (value.length) rec[key] = value; };

// the whole dm that the steps of a piece's lists start from, as its reader has it too
const base = (line) => dm(toCm(line.s[0]) / 10);

// s and o of a piece: s left out at 0, o where the tile draws the whole piece
function place(rec, line, o) {
  const s0 = line.s[0], s1 = line.s[line.n - 1];
  if (toCm(s0)) rec.s = toCm(s0);
  if (o[0] > s0 + 0.01 || o[1] < s1 - 0.01) rec.o = o.map(toCm);
}
const placed = (rec, line) => (rec.o ? rec.o.map((v) => v / 10) : [line.s[0], line.s[line.n - 1]]);

// Breakpoints [s, values...] with their s in dm steps, or one entry where every value is the same.
function encodeSteps(list) {
  if (!list.length) return [];
  const same = list.every((e) => e.every((v, k) => !k || v === list[0][k]));
  const used = same ? list.slice(0, 1) : list;
  return used.flatMap(([s, ...v], i) => [dm(s) - (i ? dm(used[i - 1][0]) : 0), ...v]);
}
const decodeSteps = (flat, n) => {
  let s = 0;
  return rows(flat, n).map(([ds, ...v]) => [(s += ds) / 10, ...v]);
};

// One tile's pieces, in world metres, as the tile's `r`; undefined for a tile without roads. What is missing from a
// piece is its usual value: see decodeRoads.
export function encodeRoads(tile, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz);
  let before = -1;
  const e = (tile.edges ?? []).map((edge) => {
    const line = edge.line, s0 = line.s[0], s1 = line.s[line.n - 1];
    const all = Array.from({ length: line.n }, (_, i) => i);
    // the id as its step from the piece before, left out where that is 1
    const rec = edge.id === before + 1 ? {} : { i: edge.id - before - 1 };
    before = edge.id;
    if (edge.cls !== USUAL.cls) rec.c = edge.cls;
    place(rec, line, edge.o);
    if (edge.flags) rec.f = edge.flags;
    if (edge.lanes[0] !== USUAL.lanes[0] || edge.lanes[1] !== USUAL.lanes[1]) rec.l = [...edge.lanes];
    encodeLine(rec, line, ox, oz);
    const nom = dm(edge.nom);
    if (nom !== USUAL.nom) rec.n = nom;
    // half widths: [left, right] at the start, then [ds, left, right]
    let hs = lists(line, all, [0.004, 0.004], line.hl, line.hr).map(([s, l, r]) => [s, dm(l), dm(r)]);
    if (hs.every(([, l, r]) => l === hs[0][1] && r === hs[0][2])) hs = hs.slice(0, 1);
    if (hs.length > 1 || hs[0][1] !== nom || hs[0][2] !== nom) {
      rec.h = hs.flatMap(([s, l, r], i) => (i ? [dm(s) - (i > 1 ? dm(hs[i - 1][0]) : base(line)), l, r] : [l, r]));
    }
    // what the ends of the ribbon cut off this piece, from each of its own ends
    const ends = edge.ends ?? [s0, s1], trim = [dm(Math.max(ends[0] - s0, 0)), dm(Math.max(s1 - ends[1], 0))];
    if (trim[0] || trim[1]) rec.t = trim;
    put(rec, 'g', (edge.gaps ?? []).map(([a, b, ...side]) => [dm(a), dm(b), ...side]));
    // where the lines shift: the half width and the divider they are laid out from, cm
    put(rec, 'z', (edge.ease ?? []).map(([s, half, divider]) => [dm(s), cm(half), cm(divider)]));
    put(rec, 'm', (edge.marks ?? []).map(([s, kind, side, arg]) => [dm(s), kind, side, arg]));
    put(rec, 'k', (edge.piers ?? []).map(dm));
    put(rec, 'q', (edge.parking ?? []).map(([a, b, side]) => [dm(a), dm(b), side]));
    // 1 for a piece that lies in a car park from end to end
    if (edge.lot?.some(([a, b]) => a <= s0 + 0.05 && b >= s1 - 0.05)) rec.lot = 1;
    else put(rec, 'lot', (edge.lot ?? []).map(([a, b]) => [dm(a), dm(b)]));
    // a deck has no skirt
    if (!(edge.flags & FLAG.BRIDGE)) {
      const spans = edgeRuns(edge), yAt = heightOn(line);
      const sides = [1, 3].map((wi) => encodeSide(edge.skirt ?? [], wi, yAt, spans, DROP.edge));
      if (sides[0] !== 0 || sides[1] !== 0) rec.x = sides;
    }
    return rec;
  });
  const j = (tile.polys ?? []).map((poly) => {
    const rec = { p: deltas(poly.p, ox, oz), y: steps(Array.from(poly.y, cm)) };
    if (poly.c) rec.c = poly.c;
    if (poly.walk) rec.w = 1;
    const t = Array.from(poly.t), ears = earclip(poly.p);
    if (!ears || !sameSurface(poly.p, poly.y, t, ears)) rec.t = t;
    if (poly.deck) rec.d = 1;
    put(rec, 'x', encodePolySkirt(poly, poly.skirt ?? []));
    return rec;
  });
  const w = (tile.walks ?? []).map((walk) => {
    const line = walk.line, rec = {};
    place(rec, line, walk.o);
    encodeLine(rec, line, ox, oz);
    if (walk.c !== USUAL.walkC) rec.c = walk.c;
    if (dm(walk.width) !== USUAL.walkH) rec.h = dm(walk.width);
    // the sign of the strip's width says which side the road is on: positive, on the left
    put(rec, 'b', encodeSteps((walk.strip ?? []).map(([s, m, paved]) => [s, -walk.road * dm(m) || 0, paved])));
    const pave = (walk.pave ?? []).map(([s, m]) => [s, dm(m)]);
    if (pave.some((p) => p[1])) rec.a = encodeSteps(pave);
    put(rec, 'u', (walk.drops ?? []).map(([a, b]) => [dm(a), dm(b)]));
    if (!(walk.flags & WALK_FLAG.DECK)) {
      const side = encodeSide(walk.skirt ?? [], 1, heightOn(line), [[line.s[0], line.s[line.n - 1]]], DROP.walk);
      if (side !== 0) rec.x = side;
    }
    if (walk.flags) rec.f = walk.flags;
    return rec;
  });
  return e.length || j.length || w.length ? { v: RECORD_VERSION, e, j, w } : undefined;
}

// The version of `r` that is written here, and the only one that is read.
const RECORD_VERSION = 1;
export const knownRoads = (r) => !r || r.v === RECORD_VERSION;

// The `r` of a tile back in world metres.
export const decodeRoads = (r, tx, tz) => drain(decodingRoads(r, tx, tz));

export function* decodingRoads(r, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz);
  const metres = (v) => v / 10;
  let id = -1;
  const edge = (rec) => {
    const n = rec.n ?? USUAL.nom, flags = rec.f ?? 0, trim = rec.t ?? [0, 0];
    const line = decodeLine(rec, [n, n], ox, oz), s0 = line.s[0], s1 = line.s[line.n - 1];
    let skirt = [];
    if (!(flags & FLAG.BRIDGE)) {
      const sides = [0, 1].map((k) => decodeSide(rec.x?.[k] ?? 0, DROP.edge, s0, s1));
      skirt = skirtList(sides, heightOn(line), bends(line), DROP.edge);
    }
    return {
      id: (id += 1 + (rec.i ?? 0)), s: (rec.s ?? 0) / 10, o: placed(rec, line), cls: rec.c ?? USUAL.cls, flags, lanes: [...(rec.l ?? USUAL.lanes)], nom: n / 10,
      line, ends: [s0 + trim[0] / 10, s1 - trim[1] / 10],
      parking: (rec.q ?? []).map(([a, b, side]) => [a / 10, b / 10, side]),
      gaps: (rec.g ?? []).map(([a, b, ...side]) => [a / 10, b / 10, ...side]), lot: rec.lot === 1 ? [[s0, s1]] : lotsOf(rec.lot, [s0 + trim[0] / 10, s1 - trim[1] / 10], s0, s1),
      marks: (rec.m ?? []).map(([s, kind, side, arg]) => [s / 10, kind, side, arg]),
      piers: (rec.k ?? []).map(metres),
      skirt,
      ...(rec.z && { ease: rec.z.map(([s, half, divider]) => [s / 10, half / 100, divider / 100]) }),
    };
  };
  const polygon = (rec, id) => {
    const p = undelta(rec.p, ox, oz), y = summed(rec.y).map((v) => v / 100);
    const poly = { id, c: rec.c ?? 0, p, y, t: rec.t ? [...rec.t] : earclip(p), skirt: [], ...(rec.w && { walk: true }) };
    if (!rec.d) return { ...poly, skirt: decodePolySkirt(rec.x ?? [], y) };
    const free = (rec.x ?? []).flatMap(([v, n]) => Array.from({ length: n }, (_, k) => (v + k) % y.length));
    return { ...poly, deck: true, free };
  };
  const walk = (rec) => {
    const h = rec.h ?? USUAL.walkH, width = h / 10, flags = rec.f ?? 0;
    const line = decodeLine({ ...rec, h: null }, [h / 2, h / 2], ox, oz), s0 = line.s[0], s1 = line.s[line.n - 1];
    const b = decodeSteps(rec.b, 3);
    const skirt = flags & WALK_FLAG.DECK ? [] : skirtList([decodeSide(rec.x ?? 0, DROP.walk, s0, s1)], heightOn(line), bends(line), DROP.walk);
    return {
      o: placed(rec, line), c: rec.c ?? USUAL.walkC, width, flags, line,
      road: b.some((t) => t[1] < 0) ? 1 : -1,
      strip: b.map(([s, m, paved]) => [s, Math.abs(m) / 10, paved]),
      pave: decodeSteps(rec.a, 2).map(([s, m]) => [s, m / 10]),
      drops: (rec.u ?? []).map((u) => u.map(metres)),
      skirt,
    };
  };
  const out = { edges: [], polys: [], walks: [] };
  if (!knownRoads(r)) return out;
  for (const [list, recs, make] of [[out.edges, r?.e, edge], [out.polys, r?.j, polygon], [out.walks, r?.w, walk]]) {
    for (let i = 0; i < (recs?.length ?? 0); i++) { list.push(make(recs[i], i)); yield; }
  }
  return out;
}

// A line [x, z, ...] without its first `head` and last `tail`, or null when nothing is left.
function between(p, head, tail) {
  const at = [0];
  for (let i = 2; i < p.length; i += 2) at.push(at[at.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const from = head, to = at[at.length - 1] - tail;
  if (to - from < 1) return null;
  const point = (s) => {
    let i = 0;
    while (i + 2 < at.length && at[i + 1] < s) i++;
    const t = at[i + 1] > at[i] ? (s - at[i]) / (at[i + 1] - at[i]) : 0;
    return [0, 1].map((k) => Math.round(p[2 * i + k] + (p[2 * i + 2 + k] - p[2 * i + k]) * t));
  };
  const out = point(from);
  at.forEach((s, i) => { if (s > from + 0.5 && s < to - 0.5) out.push(p[2 * i], p[2 * i + 1]); });
  out.push(...point(to));
  return out;
}

// The centre lines of a tile's roads and walks for the ground paint and the maps, like json.p: { k, w (metres), pts }
// with pts in decimetres from the tile's corner. With `cut` a road's line stops where its ribbon does: paint that runs
// on past a junction shows as asphalt beyond the grass of its corners.
export function roadPaths(r, { cut: trimmed = false } = {}) {
  const pts = (d) => undelta(d, 0, 0).map(dm);
  return [
    ...(r?.e ?? []).flatMap((e) => {
      const cut = trimmed && e.t ? between(pts(e.p), e.t[0], e.t[1]) : pts(e.p);
      return cut ? [{ k: 'road', w: (2 * (e.n ?? USUAL.nom)) / 10, pts: cut }] : [];
    }),
    ...(r?.w ?? []).map((w) => ({ k: 'walk', w: (w.h ?? USUAL.walkH) / 10, pts: pts(w.p) })),
  ];
}
