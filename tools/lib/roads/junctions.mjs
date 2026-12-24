// junctions.mjs: where roads meet: trims every arm and makes the polygons between them. Bake only.
//
// Two shapes. A "mouth" leaves the more important road whole and fills from the square end of each side road to its
// edge. An "area" trims every arm and fills the middle with one polygon. A ring that crosses itself is not made: the
// roads then simply overlap, without lines.
import { ShapeUtils, Vector2 } from 'three';
import { CLASSES, CONTROL, FLAG, SURFACE, offsetPoint, project, sample } from '../../../src/shared/road.js';
import { pointInRing, ringArea } from '../../../src/shared/poly.js';

// by class, as CLASSES: which road carries on through, and the corner radius in metres
const RANK = [9, 8, 7, 6, 5, 4, 4, 4, 2, 1.5, 1, 1];
const RADIUS = [12, 10, 8, 8, 7, 6, 6, 6, 3, 2, 2, 2];
export const rankOf = (e) => RANK[e.cls] - (e.flags & FLAG.LINK ? 0.5 : 0);

const STREET = 4;            // the rank from which a road is a street
const THROUGH = (145 * Math.PI) / 180;
const SEARCH = 45;           // metres along a side road to find the edge of the through road
const BACK = 8;              // side lines run on this far past the node: the sides of a bend cross behind it
const TRIM_MIN = 0.5, TRIM_MAX = 22.5;
const DRIVE = 1.5;           // the rank up to which a road is a drive: its corners never cut it far back
const DRIVE_TRIM = 9, LOT_TRIM = 3;
const SPLIT = 0.7;           // radians: the two one-way halves of a road part at less than this
const NOSE = 1;              // m, the rounding where they do
const LEFT = 4;              // m off the through road's edge from which a side road has left it
const OUTER = 2.8;           // radians between arms from which a side has no corner
const THETA_MIN = 0.35, THETA_FLAT = 0.02, TANGENT = 2.6;
const CURVE_REACH = 25, CURVE_PARTS = 8, CONTROL_DRIFT = 4;
const MERGE_LENGTH = 22, MERGE_GAP = 2.5, CLUSTER_SPAN = 45;
const CIRCLE = 9;            // radius of a turning circle
const PARKING_CLEAR = 8;     // on-street parking stops this far short of a junction
const PLAIN_GAP = 10;        // no lines this far along the arms of a junction that has no polygon
const ROUNDS = 10;
const BARE = 0.6;            // m of a centre line a cut may leave with nothing on it
const SHRINKS = 5;           // times a cut is brought in before a ribbon is run on under the polygon

const lengthOf = (e) => e.line.s[e.line.n - 1] - e.line.s[0];
const otherNode = (a) => (a.end ? a.edge.a : a.edge.b);
const wrap = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
const between = (a, b) => { const d = wrap(a - b); return d > Math.PI ? 2 * Math.PI - d : d; };

// -- arms -----------------------------------------------------------------------------------

// The sample `d` metres from the node along an arm, turned so that it looks away from the node.
function armAt({ edge, end }, d) {
  const s0 = edge.line.s[0];
  const q = sample(edge.line, s0 + (end ? lengthOf(edge) - d : d));
  return end ? { x: q.x, z: q.z, tx: -q.tx, tz: -q.tz, hl: q.hr, hr: q.hl } : q;
}

// The vertices of an arm from the node out, with their distance d, as armAt turns them.
function armVertices(arm, to) {
  const { line } = arm.edge, L = lengthOf(arm.edge), out = [];
  for (let k = 0; k < line.n; k++) {
    const i = arm.end ? line.n - 1 - k : k;
    const d = arm.end ? L - (line.s[i] - line.s[0]) : line.s[i] - line.s[0];
    if (d > to - 0.05) break;
    out.push(arm.end
      ? { d, x: line.x[i], z: line.z[i], tx: -line.tx[i], tz: -line.tz[i], hl: line.hr[i], hr: line.hl[i] }
      : { d, x: line.x[i], z: line.z[i], tx: line.tx[i], tz: line.tz[i], hl: line.hl[i], hr: line.hr[i] });
  }
  const last = Math.min(to, L);
  out.push({ d: last, ...armAt(arm, last) });
  return out;
}

// side -1 left, 1 right of a sample
const sidePoint = (q, side) => offsetPoint(q, side < 0 ? -q.hl : q.hr);

// The side line of an arm, run on behind the node: [{ d, p }].
function sideLine(arm, side, reach, back = BACK) {
  const v = armVertices(arm, reach);
  const q = v[0];
  return [{ d: -back, p: sidePoint({ ...q, x: q.x - q.tx * back, z: q.z - q.tz * back }, side) }, ...v.map((u) => ({ d: u.d, p: sidePoint(u, side) }))];
}

const direction = (arm) => {
  const a = armAt(arm, 0), b = armAt(arm, Math.min(6, lengthOf(arm.edge)));
  return Math.atan2(b.z - a.z, b.x - a.x);
};

// -- plane geometry -------------------------------------------------------------------------

// where segments ab and cd cross, as fractions [t, u], or null
function crossing(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const bezier = (a, c, b, t) => mix(mix(a, c, t), mix(c, b, t), t);
// the points of the curve between its two ends
const curvePoints = (a, c, b) => Array.from({ length: CURVE_PARTS - 1 }, (_, i) => bezier(a, c, b, (i + 1) / CURVE_PARTS));

function selfCrosses(ring) {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const h = crossing(ring[i], ring[i + 1], ring[j], ring[(j + 1) % n]);
      if (h && h.every((t) => t > 1e-6 && t < 1 - 1e-6)) return true;
    }
  }
  return false;
}

const overlapping = (a, b) => a.some((p, i) => b.some((q, k) => {
  const h = crossing(p, a[(i + 1) % a.length], q, b[(k + 1) % b.length]);
  return h && h.every((t) => t > 1e-4 && t < 1 - 1e-4);
}));

// -- buildings ------------------------------------------------------------------------------

const WALL_SPARE = 0.12; // m a polygon keeps off a wall, more than the record's grid moves it

// The outline `by` metres further out.
function grown(flat, by) {
  const n = flat.length / 2, turn = ringArea(flat) < 0 ? 1 : -1;
  const pts = Array.from({ length: n }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n];
    const [ux, uz] = unit(p[0] - a[0], p[1] - a[1]), [vx, vz] = unit(c[0] - p[0], c[1] - p[1]);
    // the two sides' outward normals, and the corner where their offsets meet
    const nx = -uz * turn - vz * turn, nz = ux * turn + vx * turn, k = by / Math.max(1 + ux * vx + uz * vz, 0.5);
    return [p[0] + nx * k, p[1] + nz * k];
  });
}

// Cuts a building's outline out of a ring of points { p, free, keep }: where the ring runs into it, it goes round the
// walls instead. The ring as it was when that would lose a mouth, or leave a hole in the middle.
function without(points, flat) {
  let house = null;
  for (const by of [WALL_SPARE, 0]) {
    const h = grown(flat, by);
    if (!points.some((q) => q.keep && pointInRing(h.flat(), ...q.p))) { house = h; break; }
  }
  if (!house) return points;
  // counter-clockwise like the ring, which is walked the same way whichever it is: so the house goes the other way round
  const turn = (ring) => Math.sign(ringArea(ring.flat()));
  if (turn(house) === turn(points.map((q) => q.p))) house.reverse();
  const A = points.map((q) => ({ ...q, cuts: [] })), B = house.map((p) => ({ p, cuts: [] })), met = [];
  A.forEach((a, i) => B.forEach((b, k) => {
    const h = crossing(a.p, A[(i + 1) % A.length].p, b.p, B[(k + 1) % B.length].p);
    if (!h) return;
    const x = { p: mix(a.p, A[(i + 1) % A.length].p, h[0]), i, k };
    a.cuts.push([h[0], x]); b.cuts.push([h[1], x]); met.push(x);
  }));
  if (met.length < 2 || met.length % 2) return points;
  const list = (V) => V.flatMap((v) => [v, ...v.cuts.sort((p, q) => p[0] - q[0]).map(([, x]) => ({ x, p: x.p, free: v.free }))]);
  const ring = list(A), wall = list(B), flatHouse = house.flat();
  const start = ring.findIndex((v) => !v.x && !pointInRing(flatHouse, ...v.p));
  if (start < 0) return points;
  const out = [];
  let on = ring, i = start;
  for (let steps = 0; steps < ring.length + wall.length; steps++) {
    const v = on[i];
    if (v.x) {
      // over to the other outline, which carries on from this crossing
      on = on === ring ? wall : ring;
      i = on.findIndex((w) => w.x === v.x);
      out.push({ p: v.p, free: on === ring && on[i].free });
    } else out.push({ p: v.p, free: on === ring && v.free, keep: v.keep });
    i = (i + 1) % on.length;
    if (on === ring && i === start) break;
  }
  return points.filter((q) => q.keep).every((q) => out.some((v) => v.keep && distance(v.p, q.p) < 1e-6)) ? out : points;
}

function offWalls(points, walls) {
  if (!walls) return points;
  const xs = points.map((q) => q.p[0]), zs = points.map((q) => q.p[1]);
  let out = points;
  for (const b of walls.near(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) out = without(out, b.rings[0]);
  return out;
}

// -- rings ----------------------------------------------------------------------------------

// A ring is built as points { p, free (the edge to the next point), keep (a mouth vertex) }. Points on top of each
// other are dropped, never a mouth vertex for another point. The result runs counter-clockwise seen from above.
function makeRing(points, walls) {
  const out = [];
  for (const q of offWalls(points, walls)) {
    const last = out[out.length - 1];
    if (last && distance(last.p, q.p) < 0.05 && !(last.keep && q.keep)) {
      if (last.keep) last.free = q.free; else out[out.length - 1] = q;
    } else out.push(q);
  }
  while (out.length > 2 && distance(out[0].p, out[out.length - 1].p) < 0.05) {
    const last = out.pop();
    if (last.keep && !out[0].keep) out[0] = last;
  }
  const n = out.length;
  if (n < 3) return null;
  const ring = out.map((q) => q.p), flat = ring.flat();
  if (Math.abs(ringArea(flat)) < 0.5 || selfCrosses(ring)) return null;
  let free = out.flatMap((q, i) => (q.free ? [i] : []));
  if (ringArea(flat) < 0) return { ring, free };
  ring.reverse();
  free = free.map((i) => (2 * n - 2 - i) % n).sort((a, b) => a - b);
  return { ring, free };
}

function makePoly(surface, { ring, free }) {
  const t = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), []).flatMap(([a, b, c]) =>
    (ringArea([...ring[a], ...ring[b], ...ring[c]]) < 0 ? [a, b, c] : [a, c, b]));
  return { id: 0, c: surface, p: ring.flat(), y: ring.map(() => 0), t, free, skirt: [] };
}

const surfaceOf = (arms) => {
  const main = arms.reduce((best, a) => (rankOf(a.edge) > rankOf(best.edge) ? a : best));
  return main.edge.flags & FLAG.GRAVEL ? SURFACE.GRAVEL : main.edge.flags & FLAG.CONCRETE ? SURFACE.CONCRETE : main.edge.flags & FLAG.BRICK ? SURFACE.BRICK : SURFACE.ASPHALT;
};

// how far from the node an arm enters a car park, or Infinity
function lotFrom({ edge, end }) {
  const s0 = edge.line.s[0], s1 = edge.line.s[edge.line.n - 1];
  return Math.min(Infinity, ...(edge.lot ?? []).map(([a, b]) => Math.max(end ? s1 - b : a - s0, 0)));
}

// -- mouths ---------------------------------------------------------------------------------

// the two arms that carry on through, when they outrank all the others. A link never holds up the road it leaves,
// whatever its class: a motorway's slip road off a primary road is still the side road.
function throughPair(arms) {
  const ring = arms.filter((a) => a.edge.flags & FLAG.RING);
  if (ring.length === 2) return ring;
  let best = null, most = THROUGH;
  for (let i = 0; i < arms.length; i++) {
    for (let j = i + 1; j < arms.length; j++) {
      const a = arms[i], b = arms[j], low = Math.min(rankOf(a.edge), rankOf(b.edge));
      const name = a.edge.name && a.edge.name === b.edge.name ? a.edge.name : null;
      // a named drive carries on past service roads of its own rank
      const road = !((a.edge.flags | b.edge.flags) & FLAG.LINK) && low >= STREET;
      const beats = arms.every((x) => x === a || x === b || rankOf(x.edge) < low || (road && x.edge.flags & FLAG.LINK) || (name && x.edge.name !== name && rankOf(x.edge) <= low && low <= 2));
      const angle = between(direction(a), direction(b));
      if (beats && angle > most) { best = [a, b]; most = angle; }
    }
  }
  return best;
}

// The vertices of the through road from the junction on, following it past further nodes to `reach` metres.
function follow(net, arm, reach) {
  const out = [];
  let at = arm, left = reach;
  const seen = new Set();
  while (at && left > 0 && !seen.has(at.edge)) {
    seen.add(at.edge);
    const v = armVertices(at, Math.min(left, lengthOf(at.edge)));
    out.push(...(out.length ? v.slice(1) : v));
    left -= lengthOf(at.edge);
    const here = at, node = net.nodes.get(otherNode(here));
    const heading = direction({ edge: here.edge, end: 1 - here.end }) + Math.PI;
    let next = null, most = THROUGH;
    for (const a of node?.arms ?? []) {
      if (a.edge === here.edge) continue;
      const ring = here.edge.flags & a.edge.flags & FLAG.RING;
      const angle = ring ? 2 * Math.PI : Math.PI - between(direction(a), heading);
      if (angle > most) { next = a; most = angle; }
    }
    at = next;
  }
  return out;
}

// how far a point is from a line of points
function offEdge(p, line) {
  let least = Infinity;
  for (let k = 0; k + 1 < line.length; k++) {
    const dx = line[k + 1][0] - line[k][0], dz = line[k + 1][1] - line[k][1];
    const t = Math.min(Math.max(((p[0] - line[k][0]) * dx + (p[1] - line[k][1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
    least = Math.min(least, Math.hypot(p[0] - line[k][0] - dx * t, p[1] - line[k][1] - dz * t));
  }
  return least;
}

// Where each side of a side road meets the edge of the through road, and how far its ribbon is cut back.
// null when a side never leaves the through road.
function planMouth(net, through, arm) {
  const [p, q] = through, reach = SEARCH + 25;
  const flip = (v) => ({ ...v, tx: -v.tx, tz: -v.tz, hl: v.hr, hr: v.hl });
  const road = [...follow(net, p, reach).slice(1).reverse().map(flip), ...follow(net, q, reach)];
  const L = lengthOf(arm.edge);
  // which side of the road the arm leaves on: where it is some way out
  const far = armAt(arm, Math.min(L, 30));
  let side = 1, best = Infinity;
  for (const v of road) {
    const d = Math.hypot(far.x - v.x, far.z - v.z);
    if (d < best) { best = d; side = v.tx * (far.z - v.z) - v.tz * (far.x - v.x) >= 0 ? 1 : -1; }
  }
  const edge = road.map((v) => sidePoint(v, side));
  const along = [0];
  for (let i = 1; i < edge.length; i++) along.push(along[i - 1] + distance(edge[i - 1], edge[i]));
  const main = rankOf(p.edge) >= rankOf(q.edge) ? p.edge : q.edge;
  const R = Math.min(RADIUS[arm.edge.cls], RADIUS[main.cls]);
  const corners = [];
  for (const armSide of [-1, 1]) {
    const line = sideLine(arm, armSide, Math.min(SEARCH, L));
    let hit = null;
    for (let i = 0; i + 1 < line.length; i++) {
      // a side that has left the road and comes back to it further on meets it at another mouth
      if (hit && line[i].d > hit.d && offEdge(line[i].p, edge) > LEFT) break;
      for (let k = 0; k + 1 < edge.length; k++) {
        const h = crossing(line[i].p, line[i + 1].p, edge[k], edge[k + 1]);
        if (!h) continue;
        const d = line[i].d + (line[i + 1].d - line[i].d) * h[0];
        if (!hit || d > hit.d) hit = { d, p: mix(line[i].p, line[i + 1].p, h[0]), u: along[k] + (along[k + 1] - along[k]) * h[1], dir: unit(line[i + 1].p[0] - line[i].p[0], line[i + 1].p[1] - line[i].p[1]), road: unit(edge[k + 1][0] - edge[k][0], edge[k + 1][1] - edge[k][1]) };
      }
    }
    if (!hit) return null;
    corners.push({ ...hit, side: armSide });
  }
  // along the road each corner turns away from the other one
  corners.forEach((c, i) => {
    c.away = Math.sign(c.u - corners[1 - i].u) || 1;
    const cos = c.away * (c.dir[0] * c.road[0] + c.dir[1] * c.road[1]);
    const theta = Math.max(Math.acos(Math.min(Math.max(cos, -1), 1)), THETA_MIN);
    // a side that leaves the road almost in line with it has no corner to round
    c.t = theta > TANGENT ? 0 : Math.min(R / Math.tan(theta / 2), R);
  });
  const least = Math.min(Math.max(corners[0].d, corners[1].d, TRIM_MIN), L);
  // in a car park the ground is the road, so the apron of a way in ends where it gets there
  const want = Math.min(Math.max(...corners.map((c) => c.d + c.t), TRIM_MIN), Math.max(lotFrom(arm), least), L);
  return { arm, corners, edge, along, least, want };
}

const pointAlong = (pts, along, u) => {
  let k = 0;
  while (k + 2 < pts.length && along[k + 1] < u) k++;
  const t = along[k + 1] > along[k] ? (u - along[k]) / (along[k + 1] - along[k]) : 0;
  return mix(pts[k], pts[k + 1], Math.min(Math.max(t, 0), 1));
};

// Where the tangents of a rounded corner meet: the side road's at its start, the through road's at its end, so that
// the curve leaves a bending road along it. `corner` when they are as good as parallel.
function control(from, dir, on, edge, along, u, corner) {
  const a = pointAlong(edge, along, u - 0.5), b = pointAlong(edge, along, u + 0.5), road = unit(b[0] - a[0], b[1] - a[1]);
  const den = dir[0] * road[1] - dir[1] * road[0];
  if (Math.abs(den) < 0.15) return corner;
  const s = ((on[0] - from[0]) * road[1] - (on[1] - from[1]) * road[0]) / den;
  const at = [from[0] + dir[0] * s, from[1] + dir[1] * s];
  // behind the start of the curve it would hook
  return s <= 0 && distance(at, corner) < CONTROL_DRIFT ? at : corner;
}

// The apron from the square end of a side road to the through road's edge, its corners rounded.
function apron({ arm, corners, edge, along }, rounded, walls) {
  const trim = arm.edge.trim[arm.end], end = armAt(arm, trim), total = along[along.length - 1];
  const [left, right] = corners.map((c) => {
    const mouth = sidePoint(end, c.side);
    let { p, u, d } = c;
    // a ribbon cut shorter than its corner goes straight to the road from its end
    if (d > trim) { d = trim; p = mouth; u = c.u - c.away * (c.d - trim) * (c.dir[0] * c.road[0] + c.dir[1] * c.road[1]); }
    const r = rounded ? c.t : 0, top = Math.min(d + r, trim);
    const from = sidePoint(armAt(arm, top), c.side);
    const to = Math.min(Math.max(u + c.away * r, 0), total), on = pointAlong(edge, along, to);
    const inner = armVertices(arm, trim).filter((v) => v.d > top + 0.3 && v.d < trim - 0.3).map((v) => sidePoint(v, c.side));
    return { mouth, inner, from, curve: r > 0 ? curvePoints(from, control(from, c.dir, on, edge, along, to, p), on) : [], on, u: to };
  });
  const lo = Math.min(left.u, right.u), hi = Math.max(left.u, right.u);
  const road = edge.filter((_, k) => along[k] > lo + 0.05 && along[k] < hi - 0.05);
  if (left.u > right.u) road.reverse();
  const free = (list) => list.map((p) => ({ p, free: true }));
  return makeRing([
    { p: right.mouth, keep: true },
    { p: left.mouth, keep: true, free: true },
    ...free([...left.inner.reverse(), left.from, ...left.curve]),
    { p: left.on }, ...road.map((p) => ({ p })),
    ...free([right.on, ...right.curve.reverse(), right.from, ...right.inner]),
  ], walls);
}

// -- areas ----------------------------------------------------------------------------------

// where the facing side lines of two neighbouring arms cross: how far along each arm, and the angle between them.
// The furthest crossing, or with `near` the first: the sides of a loop or a hairpin cross again round the far side
function sideCross(a, b, back, near = false) {
  const A = sideLine(a, 1, Math.min(60, lengthOf(a.edge)), back), B = sideLine(b, -1, Math.min(60, lengthOf(b.edge)), back);
  let best = null;
  for (let i = 0; i + 1 < A.length; i++) {
    for (let k = 0; k + 1 < B.length; k++) {
      const h = crossing(A[i].p, A[i + 1].p, B[k].p, B[k + 1].p);
      if (!h) continue;
      const sa = A[i].d + (A[i + 1].d - A[i].d) * h[0], sb = B[k].d + (B[k + 1].d - B[k].d) * h[1];
      if (best && (near ? sa + sb >= best.sa + best.sb : sa + sb <= best.sa + best.sb)) continue;
      const u = unit(A[i + 1].p[0] - A[i].p[0], A[i + 1].p[1] - A[i].p[1]), v = unit(B[k + 1].p[0] - B[k].p[0], B[k + 1].p[1] - B[k].p[1]);
      best = { sa, sb, theta: Math.acos(Math.min(Math.max(u[0] * v[0] + u[1] * v[1], -1), 1)) };
    }
  }
  return best;
}

// the arms in order round the junction, clockwise on a north-up map
function around(j) {
  const angle = (a) => { const q = armAt(a, Math.min(10, lengthOf(a.edge))); return Math.atan2(q.z - j.z, q.x - j.x); };
  return j.arms.map((a) => [angle(a), a]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
}

// how far each arm of an area junction is cut back, so that its corners fit
function planArea(j, short, near = false) {
  const want = new Map(j.arms.map((a) => [a, TRIM_MIN]));
  // the arms of a cluster start at different nodes, so their sides can cross that much further back
  const back = BACK + Math.max(...j.nodes.map((n) => 2 * Math.hypot(n.x - j.x, n.z - j.z)));
  const corners = (arms, own) => arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length];
    if (wrap(direction(b) - direction(a)) > OUTER) return;
    const x = sideCross(a, b, back, near);
    if (!x || x.theta < THETA_FLAT) return;
    const R = Math.min(RADIUS[a.edge.cls], RADIUS[b.edge.cls]);
    // where a road parts into its two halves there is no corner, only the nose between them
    const halves = short && a.edge.flags & b.edge.flags & FLAG.ONEWAY && a.edge.name && a.edge.name === b.edge.name && x.theta < SPLIT;
    const t = halves ? NOSE : Math.min(R / Math.tan(Math.max(x.theta, THETA_MIN) / 2), 2 * R);
    for (const [arm, s] of [[own(a), x.sa], [own(b), x.sb]]) if (arm) want.set(arm, Math.max(want.get(arm), s + t));
  });
  corners(around(j), (a) => a);
  // inside a cluster an arm also has to clear the short pieces that meet it at its own node
  if (j.nodes.length > 1) {
    for (const node of j.nodes) {
      const here = node.arms.map((a) => ({ edge: a.edge, end: a.end })).sort((p, q) => direction(p) - direction(q));
      corners(here, (a) => j.arms.find((b) => b.edge === a.edge && b.end === a.end));
    }
  }
  const most = (arm) => Math.min(rankOf(arm.edge) <= DRIVE ? DRIVE_TRIM : TRIM_MAX, Math.max(lotFrom(arm), LOT_TRIM), lengthOf(arm.edge));
  return j.arms.map((arm) => ({ arm, want: Math.min(want.get(arm), short ? most(arm) : Math.min(TRIM_MAX, lengthOf(arm.edge))), least: 0 }));
}

// arm ends in order, joined by curves whose control point is where the two side tangents meet
function areaRing(j, walls) {
  const ends = around(j).map((arm) => {
    const q = armAt(arm, arm.edge.trim[arm.end]);
    return { l: sidePoint(q, -1), r: sidePoint(q, 1), d: [q.tx, q.tz] };
  });
  const points = [];
  ends.forEach((a, i) => {
    const b = ends[(i + 1) % ends.length];
    points.push({ p: a.l, keep: true }, { p: a.r, keep: true, free: true });
    const den = a.d[0] * b.d[1] - a.d[1] * b.d[0];
    if (Math.abs(den) <= 0.15) return;
    const s = ((b.l[0] - a.r[0]) * b.d[1] - (b.l[1] - a.r[1]) * b.d[0]) / den;
    const c = [a.r[0] + a.d[0] * s, a.r[1] + a.d[1] * s];
    const t = (c[0] - b.l[0]) * b.d[0] + (c[1] - b.l[1]) * b.d[1];
    if (s < 0 && t < 0 && distance(c, a.r) < CURVE_REACH && distance(c, b.l) < CURVE_REACH) {
      points.push(...curvePoints(a.r, c, b.l).map((p) => ({ p, free: true })));
    }
  });
  return makeRing(points, walls);
}

// The same outline, but along the sides of the arms from each mouth in to the corner: for arms that bend away from the
// straight line between their cuts
function followRing(j, walls) {
  const arms = around(j), points = [];
  const back = BACK + Math.max(...j.nodes.map((n) => 2 * Math.hypot(n.x - j.x, n.z - j.z)));
  arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length], ta = a.edge.trim[a.end], tb = b.edge.trim[b.end];
    const A = sideLine(a, 1, ta, back), B = sideLine(b, -1, tb, back);
    // the crossing nearest the node, if the two sides meet at all
    let x = null;
    for (let m = 0; m + 1 < A.length; m++) {
      for (let k = 0; k + 1 < B.length; k++) {
        const h = crossing(A[m].p, A[m + 1].p, B[k].p, B[k + 1].p);
        if (!h) continue;
        const sa = A[m].d + (A[m + 1].d - A[m].d) * h[0], sb = B[k].d + (B[k + 1].d - B[k].d) * h[1];
        if (!x || sa + sb < x.sa + x.sb) x = { sa, sb, p: mix(A[m].p, A[m + 1].p, h[0]) };
      }
    }
    // rounded as far as both sides have room
    const R = Math.min(RADIUS[a.edge.cls], RADIUS[b.edge.cls]);
    const da = x ? Math.min(x.sa + R, ta) : 0, db = x ? Math.min(x.sb + R, tb) : 0;
    const ea = sidePoint(armAt(a, Math.max(da, 0)), 1), eb = sidePoint(armAt(b, Math.max(db, 0)), -1);
    const out = (list, from, to) => list.filter((v) => v.d > from + 0.3 && v.d < to - 0.3).map((v) => v.p);
    const mouth = armAt(a, ta);
    const corner = x ? [ea, ...(distance(ea, x.p) > 0.3 && distance(eb, x.p) > 0.3 ? curvePoints(ea, x.p, eb) : [x.p]), eb] : [ea, eb];
    points.push({ p: sidePoint(mouth, -1), keep: true }, { p: sidePoint(mouth, 1), keep: true, free: true });
    points.push(...[...out(A, da, ta).reverse(), ...corner, ...out(B, db, tb)].map((p) => ({ p, free: true })));
  });
  return makeRing(points, walls);
}

// -- turning circles ------------------------------------------------------------------------

const circleTrim = (arm) => {
  const q = armAt(arm, 0), half = Math.max(q.hl, q.hr);
  return half < CIRCLE - 1 ? Math.min(Math.sqrt(CIRCLE * CIRCLE - half * half), lengthOf(arm.edge)) : 0;
};

function circleRing(j, walls) {
  const [arm] = j.arms, q = armAt(arm, arm.edge.trim[arm.end]);
  const l = sidePoint(q, -1), r = sidePoint(q, 1);
  const from = Math.atan2(r[1] - j.z, r[0] - j.x), sweep = wrap(Math.atan2(l[1] - j.z, l[0] - j.x) - from);
  const parts = Math.max(Math.ceil(sweep / (Math.PI / 12)), 2);
  const arc = Array.from({ length: parts - 1 }, (_, i) => {
    const a = from + (sweep * (i + 1)) / parts;
    return { p: [j.x + CIRCLE * Math.cos(a), j.z + CIRCLE * Math.sin(a)], free: true };
  });
  return makeRing([{ p: l, keep: true }, { p: r, keep: true, free: true }, ...arc], walls);
}

// -- the whole net --------------------------------------------------------------------------

// The junctions as the merged clusters stand, without trims: kind, arms and the plan of each cut.
function group(net, tagged, find, forced, long) {
  const groups = new Map();
  for (const node of net.nodes.values()) {
    if (!node.arms.length) continue;
    const root = find(node.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(node);
  }
  const out = [];
  for (const nodes of groups.values()) {
    const ids = new Set(nodes.map((n) => n.id)), arms = [], inner = [];
    for (const n of nodes) {
      for (const a of n.arms) {
        // a short edge between two nodes of one cluster lies inside its polygon
        if (nodes.length > 1 && ids.has(otherNode(a)) && lengthOf(a.edge) <= MERGE_LENGTH) { if (!inner.includes(a.edge)) inner.push(a.edge); }
        else arms.push({ edge: a.edge, end: a.end });
      }
    }
    const circle = nodes.length === 1 && arms.length === 1 && tagged?.get(nodes[0].id)?.highway === 'turning_circle' && nodes[0].circle !== false && circleTrim(arms[0]) > 0;
    if (arms.length < 3 && !circle) continue;
    const j = {
      nodes, arms, inner, circle,
      x: nodes.reduce((s, n) => s + n.x, 0) / nodes.length, z: nodes.reduce((s, n) => s + n.z, 0) / nodes.length,
      kind: 'area', through: null, cuts: null,
    };
    const stops = nodes.some((n) => n.control === CONTROL.SIGNAL || n.control === CONTROL.ALL_WAY);
    const pair = !circle && nodes.length === 1 && !stops && !forced.has(nodes[0].id) && throughPair(arms);
    if (pair) {
      const mouths = arms.filter((a) => !pair.some((b) => b.edge === a.edge && b.end === a.end)).map((a) => planMouth(net, pair, a));
      if (mouths.every(Boolean)) { j.kind = 'mouth'; j.through = pair; j.cuts = mouths; }
    }
    j.cuts ??= circle ? [{ arm: arms[0], want: circleTrim(arms[0]), least: 0 }] : planArea(j, !long.has(nodes[0].id));
    out.push(j);
  }
  return out;
}

// Gives every edge its trims. Two trims longer than the edge give up what they can spare first, then scale.
function applyTrims(net, list) {
  for (const e of net.edges) e.trim = [0, 0];
  const least = new Map(net.edges.map((e) => [e, [0, 0]]));
  for (const j of list) {
    for (const c of j.cuts) { c.arm.edge.trim[c.arm.end] = c.want; least.get(c.arm.edge)[c.arm.end] = c.least; }
  }
  for (const e of net.edges) {
    const L = lengthOf(e), sum = e.trim[0] + e.trim[1], floor = least.get(e)[0] + least.get(e)[1];
    if (sum <= L) continue;
    e.trim = floor < L ? e.trim.map((t, i) => least.get(e)[i] + ((t - least.get(e)[i]) * (L - floor)) / (sum - floor)) : e.trim.map((t) => (t * L) / sum);
  }
  for (const j of list) for (const e of j.inner) e.trim = [lengthOf(e) / 2, lengthOf(e) / 2];
}

// Joins two junctions that a short piece of street holds apart too little for two polygons.
function merge(net, list, parent, find) {
  const byNode = new Map(list.flatMap((j) => j.nodes.map((n) => [n.id, j])));
  const streets = (j) => j.arms.filter((a) => rankOf(a.edge) >= STREET).length >= 3;
  let changed = false;
  for (const e of net.edges) {
    const L = lengthOf(e), A = byNode.get(e.a), B = byNode.get(e.b);
    if (!A || !B || A === B || L > MERGE_LENGTH || find(e.a) === find(e.b)) continue;
    if (e.flags & (FLAG.RING | FLAG.BRIDGE) || rankOf(e) < STREET || !streets(A) || !streets(B)) continue;
    const sum = e.trim[0] + e.trim[1];
    if (A.kind === 'mouth' && B.kind === 'mouth') continue;
    if (L >= sum + (A.kind === 'area' && B.kind === 'area' ? MERGE_GAP : 0.2)) continue;
    // the whole of both clusters, as they are by now
    const roots = [find(e.a), find(e.b)];
    const nodes = list.flatMap((j) => j.nodes).filter((n) => roots.includes(find(n.id)));
    if (nodes.some((p) => nodes.some((q) => Math.hypot(p.x - q.x, p.z - q.z) > CLUSTER_SPAN))) continue;
    parent.set(roots[1], roots[0]);
    changed = true;
  }
  return changed;
}

// the polygons of a junction, or null when one of them crosses itself or two of them overlap
function polygons(j, walls) {
  if (j.kind === 'area') {
    const ring = j.circle ? circleRing(j, walls) : areaRing(j, walls);
    return ring && [makePoly(surfaceOf(j.arms), ring)];
  }
  const rings = [];
  for (const cut of j.cuts) {
    // rounded corners where they fit, else sharp ones
    const ring = apron(cut, true, walls) ?? apron(cut, false, walls);
    if (!ring || rings.some((r) => overlapping(r.ring, ring.ring))) return null;
    rings.push(ring);
  }
  return rings.map((ring, i) => makePoly(surfaceOf([j.cuts[i].arm]), ring));
}

// whether an edge lies in a car park `d` metres from one of its ends
function parked(edge, end, d) {
  const s = end ? edge.line.s[edge.line.n - 1] - d : edge.line.s[0] + d;
  return !!edge.lot?.some(([a, b]) => s >= a - 0.1 && s <= b + 0.1);
}

// metres of an edge between `from` and `to` metres from one of its ends that lie in no car park. Its own stretches leave
// out the short ones, and a street has none where only its middle is in one, so the ground is asked as well.
function outside(edge, end, from, to, paved) {
  const s0 = edge.line.s[0], s1 = edge.line.s[edge.line.n - 1], n = Math.ceil((to - from) / 0.25);
  let out = 0;
  for (let i = 0; i < n; i++) {
    const d = from + ((to - from) * (i + 0.5)) / n, s = end ? s1 - d : s0 + d;
    if (edge.lot?.some(([a, b]) => s >= a && s <= b)) continue;
    const q = sample(edge.line, s);
    if (!paved?.at(q.x, q.z)) out += (to - from) / n;
  }
  return out;
}

// Inside a car park the ground is the road, so no polygon lies on it. A way in from a street keeps its apron, and so
// does any cut that takes in ground outside the car park.
function outsideLots(j, paved) {
  const cut = (a, from = 0) => parked(a.edge, a.end, a.edge.trim[a.end]) && outside(a.edge, a.end, from, a.edge.trim[a.end], paved) < BARE;
  if (j.kind === 'mouth') {
    const through = j.through.every((a) => parked(a.edge, a.end, 0));
    return j.polys.filter((_, i) => !(through && cut(j.cuts[i].arm, j.cuts[i].least)));
  }
  return j.arms.every((a) => cut(a)) ? [] : j.polys;
}

// -- what a cut leaves bare ----------------------------------------------------------------

const GRID = 16;

// Whether a point lies on the ribbon of any road, as the trims stand when it is asked.
function ribbons(net) {
  const cells = new Map();
  for (const e of net.edges) {
    const l = e.line;
    for (let i = 0; i + 1 < l.n; i++) {
      const at = (k) => ({ x: l.x[k], z: l.z[k], tx: l.tx[k], tz: l.tz[k] });
      const quad = [offsetPoint(at(i), -l.hl[i]), offsetPoint(at(i), l.hr[i]), offsetPoint(at(i + 1), l.hr[i + 1]), offsetPoint(at(i + 1), -l.hl[i + 1])];
      const xs = quad.map((p) => p[0]), zs = quad.map((p) => p[1]);
      for (let u = Math.floor(Math.min(...xs) / GRID); u <= Math.floor(Math.max(...xs) / GRID); u++) {
        for (let v = Math.floor(Math.min(...zs) / GRID); v <= Math.floor(Math.max(...zs) / GRID); v++) {
          const key = `${u},${v}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push({ e, i, flat: quad.flat() });
        }
      }
    }
  }
  return (x, z) => (cells.get(`${Math.floor(x / GRID)},${Math.floor(z / GRID)}`) ?? []).some(({ e, i, flat }) => {
    if (!pointInRing(flat, x, z)) return false;
    const l = e.line, dx = l.x[i + 1] - l.x[i], dz = l.z[i + 1] - l.z[i];
    const t = ((x - l.x[i]) * dx + (z - l.z[i]) * dz) / (dx * dx + dz * dz || 1);
    const d = l.s[i] + (l.s[i + 1] - l.s[i]) * t - l.s[0];
    return d >= e.trim[0] - 0.1 && d <= lengthOf(e) - e.trim[1] + 0.1;
  });
}

// The stretch [from, to] of d between `a` and `b` along an edge (d from its start) that lies on no polygon, no ribbon and
// in no car park, or null.
function bare(edge, a, b, polys, onRoad) {
  const s0 = edge.line.s[0];
  let first = null, last = 0, run = 0, worst = 0;
  for (let d = a + 0.125; d < b; d += 0.25) {
    const q = sample(edge.line, s0 + d);
    const covered = edge.lot?.some(([u, v]) => s0 + d >= u - 0.5 && s0 + d <= v + 0.5)
      || polys.some((p) => pointInRing(p.p, q.x, q.z) || offEdge([q.x, q.z], ringLine(p)) < 0.02) || onRoad(q.x, q.z);
    run = covered ? 0 : run + 0.25;
    worst = Math.max(worst, run);
    if (!covered) { first ??= d - 0.125; last = d + 0.125; }
  }
  return worst > BARE ? [first, last] : null;
}
const ringLine = (p) => Array.from({ length: p.p.length / 2 + 1 }, (_, i) => [p.p[(2 * i) % p.p.length], p.p[(2 * i + 1) % p.p.length]]);

// the arms of an area junction whose cut takes away more than its polygon covers: Map(arm -> metres from the node to
// where the bare stretch begins)
function bareArms(j, polys, onRoad) {
  const out = new Map();
  for (const arm of j.arms) {
    const L = lengthOf(arm.edge), t = arm.edge.trim[arm.end];
    const hole = bare(arm.edge, arm.end ? L - t : 0, arm.end ? L : t, polys, onRoad);
    if (hole) out.set(arm, arm.end ? L - hole[1] : hole[0]);
  }
  return out;
}

// A junction's surface may never take away more of an arm than it covers. An area that does is tried again: cut at the
// first crossing of the sides, then along the sides themselves, then ever shorter. What is still bare after that is
// given back to the ribbon, which then runs on under the polygon.
function cover(net, list, walls, long) {
  const onRoad = ribbons(net);
  for (const j of list) {
    if (j.kind !== 'area' || !j.polys.length || !bareArms(j, j.polys, onRoad).size) continue;
    const trims = () => j.arms.map((a) => a.edge.trim[a.end]);
    const set = (t) => j.arms.forEach((a, i) => { a.edge.trim[a.end] = t[i]; });
    const given = trims();
    const near = new Map(planArea(j, !long.has(j.nodes[0].id), true).map((c) => [c.arm, c.want]));
    let want = j.circle ? given : j.arms.map((a, i) => Math.min(given[i], near.get(a)));
    const shapes = j.circle ? [circleRing] : [areaRing, followRing];
    const tried = (t, shape) => {
      set(t);
      const ring = shape(j, walls);
      if (!ring) return null;
      const poly = makePoly(surfaceOf(j.arms), ring);
      return { t, poly, bare: bareArms(j, [poly], onRoad) };
    };
    // the best so far: the one that leaves the fewest arms bare
    let best = { t: given, poly: j.polys[0], bare: null };
    const count = (c) => (c.bare ?? (set(c.t), c.bare = bareArms(j, [c.poly], onRoad))).size;
    const offer = (c) => { if (c && count(c) < count(best)) best = c; return c && !c.bare.size; };
    const all = () => shapes.some((shape) => offer(tried(want, shape)));
    let done = all() || (!j.circle && offer(tried(given, followRing)));
    for (let n = 0; n < SHRINKS && !done; n++) {
      set(want);
      const holes = bareArms(j, [best.poly], onRoad);
      want = j.arms.map((a, i) => Math.max(holes.has(a) ? Math.min(holes.get(a), want[i] * 0.7) : want[i], Math.min(TRIM_MIN, want[i])));
      done = all();
    }
    set(best.t);
    best.poly.id = j.polys[0].id;
    j.polys = [best.poly];
    for (const [arm, d] of bareArms(j, j.polys, onRoad)) {
      arm.edge.trim[arm.end] = d;
      arm.edge.gaps = addStretch(arm.edge.gaps ?? [], ...fromEnd(arm.edge, arm.end, best.t[j.arms.indexOf(arm)]));
    }
  }
  // a short piece inside a cluster that bends out of its polygon is drawn where it does
  for (const j of list) {
    if (!j.polys.length) continue;
    for (const e of j.inner) {
      const L = lengthOf(e), hole = bare(e, 0, L, j.polys, onRoad);
      if (!hole) continue;
      e.trim = [hole[0], L - hole[1]];
      e.gaps = addStretch(e.gaps ?? [], ...fromEnd(e, 0, L));
    }
  }
}

// adds [a, b] to a list of stretches, joining the ones that touch
function addStretch(list, a, b) {
  const all = [...list, [a, b]].sort((p, q) => p[0] - q[0]);
  const out = [all[0].slice()];
  for (const [p, q] of all.slice(1)) {
    const last = out[out.length - 1];
    if (p <= last[1]) last[1] = Math.max(last[1], q); else out.push([p, q]);
  }
  return out;
}

// `d` metres of an edge from one of its ends, as a stretch of s
const fromEnd = (e, end, d) => {
  const s0 = e.line.s[0], s1 = e.line.s[e.line.n - 1];
  return end ? [Math.max(s1 - d, s0), s1] : [s0, Math.min(s0 + d, s1)];
};

// On-street parking stops short of every junction, past the joints on the way.
function clearParking(net, arm, reach, seen = new Set()) {
  const { edge, end } = arm;
  if (seen.has(edge)) return;
  seen.add(edge);
  const [a, b] = fromEnd(edge, end, reach);
  edge.parking = (edge.parking ?? []).flatMap(([p, q, side]) => [[p, Math.min(q, a), side], [Math.max(p, b), q, side]].filter(([u, v]) => v - u > 0.5));
  const rest = reach - lengthOf(edge);
  if (rest <= 0) return;
  const node = net.nodes.get(end ? edge.a : edge.b);
  if (node?.arms.length === 2) for (const next of node.arms) if (next.edge !== edge) clearParking(net, next, rest, seen);
}

// how far along an arm of the through road the aprons of its junction reach
function reachOf(arm, polys) {
  let most = 0;
  const s0 = arm.edge.line.s[0], L = lengthOf(arm.edge);
  for (const poly of polys) {
    for (let i = 0; i < poly.p.length; i += 2) {
      const q = project(arm.edge.line, poly.p[i], poly.p[i + 1]);
      const d = arm.end ? s0 + L - q.s : q.s - s0;
      if (d > 0.05 && d < L - 0.05 && q.dist < 25) most = Math.max(most, d);
    }
  }
  return most;
}

// Two carriageways that run over each other away from any junction keep their shape and lose their lines there.
function overlaps(net, list) {
  const STEP = 2, CELL = 16, NEAR = 30;
  const ends = new Map(net.edges.map((e) => [e, [new Set([e.a]), new Set([e.b])]]));
  for (const j of list) for (const a of j.arms) for (const n of j.nodes) ends.get(a.edge)[a.end].add(n.id);
  const cells = new Map(), found = new Map();
  for (const e of net.edges) {
    const s0 = e.line.s[0], L = lengthOf(e);
    for (let d = e.trim[0]; d <= L - e.trim[1]; d += STEP) {
      const s = s0 + d;
      if (e.lot?.some(([a, b]) => s >= a && s <= b)) continue;
      const q = sample(e.line, s), half = Math.max(q.hl, q.hr);
      const near = [d < NEAR ? ends.get(e)[0] : null, L - d < NEAR ? ends.get(e)[1] : null].filter(Boolean);
      const here = { e, s, x: q.x, z: q.z, tx: q.tx, tz: q.tz, half, near };
      const ci = Math.floor(q.x / CELL), cj = Math.floor(q.z / CELL);
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (let k = cj - 1; k <= cj + 1; k++) {
          for (const o of cells.get(`${i},${k}`) ?? []) {
            if (o.e === e || o.e.layer !== e.layer) continue;
            const dx = o.x - q.x, dz = o.z - q.z;
            // side by side: one end of a road running on from another is not over it
            if (Math.abs(dx * q.tx + dz * q.tz) > STEP / 2 || Math.abs(dz * q.tx - dx * q.tz) > half + o.half - 1) continue;
            // carriageways that come together at a junction belong to it
            const joins = (ns, others) => ns.some((m) => others.some((t) => [...t].some((id) => m.has(id))));
            if (joins(here.near, ends.get(o.e)) || joins(o.near, ends.get(e))) continue;
            const key = o.e.id < e.id ? `${o.e.id} ${e.id}` : `${e.id} ${o.e.id}`;
            const hit = found.get(key) ?? found.set(key, { a: o.e.id, b: e.id, x: q.x, z: q.z, at: [] }).get(key);
            hit.at.push(here, o);
          }
        }
      }
      const key = `${ci},${cj}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(here);
    }
  }
  const out = [];
  for (const { a, b, x, z, at } of found.values()) {
    if (at.length < 6) continue; // a touch of a few metres
    for (const { e, s } of at) e.gaps = addStretch(e.gaps ?? [], Math.max(s - STEP, e.line.s[0]), Math.min(s + STEP, e.line.s[e.line.n - 1]));
    out.push({ a, b, x, z });
  }
  return out;
}

// -- rounding -------------------------------------------------------------------------------

const ROUND_FLAT = 0.08, ROUND_Y = 0.03; // a vertex this near the line past it, in plan and height, says nothing

// A record holds a polygon in whole decimetres, where a thin part can fold over itself. So a polygon is brought onto
// that grid here: vertices that then say nothing go, and so do those where its sides cross.
export function tidyPolys(list) {
  for (const poly of list.flatMap((j) => j.polys)) {
    const free = new Set(poly.free);
    const v = poly.y.map((y, i) => ({ p: [Math.round(poly.p[2 * i] * 10) / 10, Math.round(poly.p[2 * i + 1] * 10) / 10], y, free: free.has(i) }));
    const at = (i) => v[(i + v.length) % v.length];
    const needless = (i) => {
      const a = at(i - 1), b = at(i), c = at(i + 1);
      if (distance(b.p, c.p) < 0.01) return true;
      const dx = c.p[0] - a.p[0], dz = c.p[1] - a.p[1], L = Math.hypot(dx, dz);
      if (L < 0.01) return true; // a spike
      // the ends of a mouth stay
      if (a.free !== b.free) return false;
      const t = ((b.p[0] - a.p[0]) * dx + (b.p[1] - a.p[1]) * dz) / (L * L);
      return t > 0 && t < 1 && Math.abs((b.p[0] - a.p[0]) * dz - (b.p[1] - a.p[1]) * dx) / L < ROUND_FLAT && Math.abs(a.y + (c.y - a.y) * t - b.y) < ROUND_Y;
    };
    const drop = (i) => {
      const gone = (i + v.length) % v.length, before = at(gone - 1);
      if (distance(v[gone].p, at(gone + 1).p) < 0.01) v[gone].y = at(gone + 1).y;
      else before.free = before.free || v[gone].free;
      v.splice(gone, 1);
    };
    for (let i = 0; i < v.length && v.length > 3; i++) if (needless(i)) { drop(i); i = Math.max(i - 2, -1); }
    // where two sides cross, the end of them that takes the least area with it goes
    const corner = (i) => Math.abs(ringArea([...at(i - 1).p, ...at(i).p, ...at(i + 1).p]));
    const lies = (p, a, b) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-6 * distance(a, b)
      && (p[0] - a[0]) * (p[0] - b[0]) + (p[1] - a[1]) * (p[1] - b[1]) <= 1e-9;
    const crossed = () => {
      for (let i = 0; i < v.length; i++) {
        for (let j = i + 2; j < v.length; j++) {
          if (i === 0 && j === v.length - 1) continue;
          const a = v[i].p, b = v[i + 1].p, c = v[j].p, d = at(j + 1).p;
          const h = crossing(a, b, c, d);
          // a corner that only touches a side pinches the polygon to nothing there
          if ((h && h.every((t) => t > 1e-6 && t < 1 - 1e-6)) || lies(c, a, b) || lies(d, a, b) || lies(a, c, d) || lies(b, c, d)) return [i, i + 1, j, (j + 1) % v.length];
        }
      }
      return null;
    };
    for (let ends = crossed(); ends && v.length > 3; ends = crossed()) drop(ends.reduce((best, i) => (corner(i) < corner(best) ? i : best)));
    const done = makePoly(poly.c, { ring: v.map((q) => q.p), free: v.flatMap((q, i) => (q.free ? [i] : [])) });
    Object.assign(poly, { p: done.p, t: done.t, free: done.free, y: v.map((q) => q.y) });
    takeAll(poly);
    shortest(poly);
  }
}

// Ear cutting leaves long thin triangles, whose surface may stand well over or under a corner they pass close by: a ledge
// behind a road's mouth. Two triangles that make a convex shape are cut along its other diagonal where that is the one
// that keeps the nearer corners together.
function shortest(poly) {
  const at = (i) => [poly.p[2 * i], poly.p[2 * i + 1]], t = poly.t;
  const area = (a, b, c) => ringArea([...at(a), ...at(b), ...at(c)]);
  // the cosine of the angle at c of the triangle a, b, c, over its sine
  const cot = (a, b, c) => { const [A, B, C] = [a, b, c].map(at), ux = A[0] - C[0], uz = A[1] - C[1], vx = B[0] - C[0], vz = B[1] - C[1]; return (ux * vx + uz * vz) / Math.max(Math.abs(ux * vz - uz * vx), 1e-9); };
  for (let left = 4 * t.length, again = true; again && left > 0;) {
    again = false;
    const side = new Map();
    for (let i = 0; i < t.length; i++) side.set(`${t[i]},${t[i - (i % 3) + ((i + 1) % 3)]}`, i);
    for (const [key, i] of side) {
      const [a, b] = key.split(',').map(Number), j = side.get(`${b},${a}`);
      if (j === undefined || a > b) continue;
      const i0 = i - (i % 3), j0 = j - (j % 3), c = t[i0 + ((i + 2) % 3)], d = t[j0 + ((j + 2) % 3)];
      if (cot(a, b, c) + cot(a, b, d) >= -1e-6 || area(a, d, c) > -0.02 || area(d, b, c) > -0.02) continue;
      t.splice(i0, 3, a, d, c);
      t.splice(j0, 3, d, b, c);
      left--;
      again = true;
      break;
    }
  }
}

// Ear cutting passes over a corner that lies on a straight side, but such a corner has a height of its own, shared with
// the polygon beside: without it the surface runs past, and a wedge opens between the two. The triangle on whose side it
// lies is cut in two there.
function takeAll(poly) {
  const at = (i) => [poly.p[2 * i], poly.p[2 * i + 1]];
  // ear cutting may also take such a corner into a triangle of no width, which covers nothing: that one and its
  // neighbour across the long side are cut again, through the corner
  for (let i = 0; i < poly.t.length; i += 3) {
    const three = poly.t.slice(i, i + 3), sides = [0, 1, 2].map((k) => Math.hypot(...at(three[(k + 1) % 3]).map((q, n) => q - at(three[k])[n])));
    const k = sides.indexOf(Math.max(...sides)), [a, b, m] = [0, 1, 2].map((n) => three[(k + n) % 3]);
    const [A, B, M] = [a, b, m].map(at), twice = Math.abs((B[0] - A[0]) * (M[1] - A[1]) - (M[0] - A[0]) * (B[1] - A[1]));
    if (twice > 0.02 * sides[k]) continue;
    for (let j = 0; j < poly.t.length; j += 3) {
      const n = [0, 1, 2].find((n) => poly.t[j + n] === b && poly.t[j + ((n + 1) % 3)] === a);
      if (j === i || n === undefined) continue;
      const d = poly.t[j + ((n + 2) % 3)];
      // only where both new triangles are wound as the others are
      if ([[b, m, d], [m, a, d]].some((t) => ringArea(t.flatMap(at)) > 1e-9)) continue;
      poly.t.splice(i, 3, b, m, d);
      poly.t.splice(j, 3, m, a, d);
      break;
    }
  }
  const used = new Set(poly.t);
  for (let v = 0; v < poly.y.length; v++) {
    if (used.has(v)) continue;
    const p = at(v);
    for (let i = 0, found = false; i < poly.t.length && !found; i += 3) {
      for (let k = 0; k < 3 && !found; k++) {
        const [a, b, c] = [0, 1, 2].map((n) => poly.t[i + ((k + n) % 3)]);
        const A = at(a), B = at(b), dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz || 1;
        const along = ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / L2;
        if (along <= 0 || along >= 1 || Math.abs((p[0] - A[0]) * dz - (p[1] - A[1]) * dx) / Math.sqrt(L2) > 0.02) continue;
        poly.t.splice(i, 3, a, v, c);
        poly.t.push(v, b, c);
        used.add(v);
        found = true;
      }
    }
  }
}

// -> { list: [{ id, kind: 'mouth' | 'area' | 'plain', nodes, arms, polys }], fallbacks, overlaps }. Sets edge.trim,
// cuts edge.parking back and adds edge.gaps where a junction falls back or two carriageways overlap. `tagged` tells
// which dead ends are turning circles.
export function junctions(net, tagged) {
  // forced: mouths that are tried as areas; long: areas whose ring does not close with arms cut short
  const parent = new Map(), forced = new Set(), long = new Set();
  const find = (id) => { while (parent.has(id)) id = parent.get(id); return id; };
  let list;
  for (let round = 0; ; round++) {
    list = group(net, tagged, find, forced, long);
    applyTrims(net, list);
    const last = round >= ROUNDS;
    if (!last && merge(net, list, parent, find)) continue;
    // a mouth that does not come out is tried again as an area
    let again = false;
    for (const j of list) {
      j.polys = polygons(j, net.solid);
      if (j.polys || last) continue;
      const set = j.kind === 'mouth' ? forced : long;
      if (!set.has(j.nodes[0].id)) { set.add(j.nodes[0].id); again = true; }
    }
    if (!again) break;
  }
  const fallbacks = [];
  let polyId = 0;
  list.forEach((j, id) => {
    if (!j.polys) {
      j.kind = 'plain';
      j.polys = [];
      fallbacks.push({ id, x: j.x, z: j.z });
      for (const { edge, end } of j.arms) {
        edge.trim[end] = 0;
        edge.gaps = addStretch(edge.gaps ?? [], ...fromEnd(edge, end, PLAIN_GAP));
      }
      for (const e of j.inner) {
        e.trim = [0, 0];
        e.gaps = addStretch(e.gaps ?? [], ...fromEnd(e, 0, lengthOf(e)));
      }
    }
    else j.polys = outsideLots(j, net.paved);
    for (const p of j.polys) p.id = polyId++;
  });
  cover(net, list, net.solid, long);
  for (const j of list) {
    if (j.circle) continue;
    for (const arm of j.arms) {
      const through = j.through?.some((a) => a.edge === arm.edge && a.end === arm.end);
      clearParking(net, arm, PARKING_CLEAR + (through ? reachOf(arm, j.polys) : arm.edge.trim[arm.end]));
    }
  }
  return {
    list: list.map((j, id) => ({ id, kind: j.kind, nodes: j.nodes.map((n) => n.id), arms: j.arms, polys: j.polys })),
    fallbacks,
    overlaps: overlaps(net, list),
  };
}
