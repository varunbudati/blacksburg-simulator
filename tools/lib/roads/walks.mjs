// walks.mjs: footways beside a street become its raised sidewalk. Bake only.
//
// A walk is not the footway's own line. It is the road's line moved sideways by how far the footway is mapped from it,
// so that kerb, strip and walk stay parallel to the road however roughly the path was drawn. Footways only say where
// there is a sidewalk and how far out.
import { CLASSES, FLAG, KERB, MARK, SURFACE, WALK_FLAG, makeLine, offsetPoint, project, sample, sectionsOf, valueAt, walkSection } from '../../../src/shared/road.js';
import { pointInRing, ringArea } from '../../../src/shared/poly.js';

const WIDTH = 1.8;
const STEP = 2;            // metres between samples of a footway and between vertices of a walk
const FINE = 0.25;         // metres between the places a walk is tried for lying on a road
const MAX_GAP = 6, MIN_GAP = -1; // metres from the road's edge to where the footway is mapped
const RUN = 12, RUN_TAGGED = 2;  // metres of footway that must follow a street
const COS = Math.cos((25 * Math.PI) / 180), COS_TAGGED = Math.cos((45 * Math.PI) / 180);
const BREAK = 8;           // metres: a shorter break in a walk is closed
const GRASS = 1.2;         // metres: a strip this wide is grass
const BEHIND = 6;          // metres behind a walk in which a wall or paving pulls the paving to it
const CLEAR = 0.1;         // metres a walk keeps from another carriageway
const DROP = 1.5;          // metres each side of a crossing's middle that are fully lowered
const CROSSING_REACH = 6;  // metres from a crossing road's edge in which a walk drops
const JOIN = 5;            // metres from an arm's trim in which a walk can turn the corner
const PIECE = 4;           // metres: a shorter piece between two cuts is all ramp, so it stays down
const MEET = 9;            // metres between two walk ends that may be one walk
const ASIDE = 2.5;         // and sideways between them
const EASE = 7;            // metres over which one walk's offset becomes the other's
const MOUTH = 1.5;         // metres each side of a crosswalk's middle that its landing is wide
const LANDING = 1.5;       // metres a landing is deep
const CARRY = 8;           // metres from a crosswalk's end in which a walk or path is carried to it
const TOOTH = 6;           // metres: a shorter gap in the paving behind a walk is paved too
const WALL_STUB = 8;            // metres: a shorter rest of a footway beside a walk is not left over
const PAST = 0.5;          // metres a path runs on under the end of what replaces it
const AXIS = 2.2;          // metres from the middle of such a piece in which a path gives way to it
const LINK_END = 1;        // metres to each side of the far end of what carries it there
const TAPER = 2;           // metres each way over which a walk keeps outside the road's widest
const BEND = 0.3;          // metres a segment reaches past its own ends for a kerb: the gap at a bend
const REACH_ON = 1.2;      // metres further than it is measured that a strip looks for the kerb
const RAMP = 0.12;         // the steepest a walk climbs to another it lies on
const STEP_MOST = 0.3;     // metres of height between a landing and a walk under it
const OWN = 0.3;           // metres a walk's kerb may reach over its own road, as it does inside a bend
const WALKABLE = new Set(['footway', 'path', 'cycleway', 'pedestrian']);
const RANK = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 4, residential: 4, living_street: 4 };
const BRICKS = new Set(['brick', 'bricks', 'paving_stones']);

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const lengthOf = (edge) => edge.line.s[edge.line.n - 1];
const inStretch = (list, s) => (list ?? []).some(([a, b]) => s >= a && s <= b);

// items by the cells their box touches
function makeGrid(size = 16) {
  const cells = new Map(), key = (i, j) => i * 100003 + j;
  return {
    add(x0, z0, x1, z1, item) {
      for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++) {
        for (let j = Math.floor(z0 / size); j <= Math.floor(z1 / size); j++) {
          if (cells.has(key(i, j))) cells.get(key(i, j)).push(item); else cells.set(key(i, j), [item]);
        }
      }
    },
    near(x, z, reach = 0) {
      if (!reach) return cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? [];
      const out = new Set();
      for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) {
        for (let j = Math.floor((z - reach) / size); j <= Math.floor((z + reach) / size); j++) for (const item of cells.get(key(i, j)) ?? []) out.add(item);
      }
      return out;
    },
  };
}
const addSegment = (grid, g, reach) => grid.add(Math.min(g.ax, g.bx) - reach, Math.min(g.az, g.bz) - reach, Math.max(g.ax, g.bx) + reach, Math.max(g.az, g.bz) + reach, g);

// where (x, z) falls on a segment: t along it (clamped and not), distance, and > 0 right of its direction
function onSegment(g, x, z) {
  const dx = g.bx - g.ax, dz = g.bz - g.az, l2 = dx * dx + dz * dz || 1;
  const raw = ((x - g.ax) * dx + (z - g.az) * dz) / l2, t = clamp(raw, 0, 1);
  return { t, raw, dist: Math.hypot(x - g.ax - dx * t, z - g.az - dz * t), right: dx * (z - g.az) - dz * (x - g.ax) >= 0, len: Math.sqrt(l2), dx, dz };
}

// -- the roads a walk runs beside and must keep off -----------------------------------------

function roadIndex(net, junctions) {
  const segments = makeGrid(), polys = makeGrid();
  for (const edge of net.edges) {
    const l = edge.line;
    for (let i = 0; i + 1 < l.n; i++) {
      const g = { edge, i, ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1] };
      addSegment(segments, g, Math.max(l.hl[i], l.hr[i], l.hl[i + 1], l.hr[i + 1]) + 1);
    }
  }
  for (const junction of junctions.list) {
    for (const p of junction.polys) {
      const xs = p.p.filter((_, i) => i % 2 === 0), zs = p.p.filter((_, i) => i % 2 === 1);
      polys.add(Math.min(...xs) - 1, Math.min(...zs) - 1, Math.max(...xs) + 1, Math.max(...zs) + 1, p);
    }
  }
  return { segments, polys };
}

function polyHeight(poly, x, z) {
  for (let k = 0; k + 2 < poly.t.length; k += 3) {
    const [a, b, c] = [poly.t[k], poly.t[k + 1], poly.t[k + 2]];
    const ax = poly.p[2 * a], az = poly.p[2 * a + 1];
    const bx = poly.p[2 * b] - ax, bz = poly.p[2 * b + 1] - az, cx = poly.p[2 * c] - ax, cz = poly.p[2 * c + 1] - az;
    const d = bx * cz - bz * cx;
    if (!d) continue;
    const u = ((x - ax) * cz - (z - az) * cx) / d, v = (bx * (z - az) - bz * (x - ax)) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return poly.y[a] + u * (poly.y[b] - poly.y[a]) + v * (poly.y[c] - poly.y[a]);
  }
  return poly.y[0];
}

// The road at (x, z): { h } its height there, or null. `deck` picks decks or the ground. `own` is the edge a walk
// runs beside: it counts only where a tight curve brings the walk back onto it.
// square: a segment counts only abreast of itself. The round ends of its pieces would carry the wide end of a taper on
// along the narrow one.
function roadAt(index, x, z, deck, own = null, margin = CLEAR, square = false) {
  for (const g of index.segments.near(x, z)) {
    const e = g.edge;
    if (!(e.flags & FLAG.BRIDGE) !== !deck) continue;
    const q = onSegment(g, x, z);
    if (square && Math.max(-q.raw, q.raw - 1) * q.len > BEND) continue;
    const l = e.line, i = g.i;
    const half = q.right ? l.hr[i] + (l.hr[i + 1] - l.hr[i]) * q.t : l.hl[i] + (l.hl[i + 1] - l.hl[i]) * q.t;
    if (q.dist >= half + (e === own ? -Math.max(OWN, 0.05 * half) : margin)) continue;
    const s = l.s[i] + q.len * q.t;
    if (s < e.trim[0] - 1e-3 || s > lengthOf(e) - e.trim[1] + 1e-3) continue;
    return { h: l.y[i] + (l.y[i + 1] - l.y[i]) * q.t, edge: e };
  }
  if (!deck) {
    for (const p of index.polys.near(x, z)) if (pointInRing(p.p, x, z)) return { h: polyHeight(p, x, z), edge: null };
  }
  return null;
}

// -- footways -------------------------------------------------------------------------------

const eligible = (w) => {
  const t = w.tags;
  return WALKABLE.has(t.highway) && t.footway !== 'crossing' && !(t.tunnel && t.tunnel !== 'no') && t.area !== 'yes' && w.pts.length >= 4;
};
const isBridge = (t) => !!t.bridge && t.bridge !== 'no';

// points every 2 m along a way, with their distance along it and its direction there
function samplesOf(way) {
  const out = [];
  let d = 0;
  for (let i = 0; i + 3 < way.pts.length; i += 2) {
    const ax = way.pts[i], az = way.pts[i + 1], dx = way.pts[i + 2] - ax, dz = way.pts[i + 3] - az, L = Math.hypot(dx, dz);
    if (!L) continue;
    const n = Math.ceil(L / STEP);
    for (let k = out.length ? 1 : 0; k <= n; k++) out.push({ way, d: d + (L * k) / n, x: ax + (dx * k) / n, z: az + (dz * k) / n, tx: dx / L, tz: dz / L, hit: null });
    d += L;
  }
  return out;
}

// Ways joined end to end, straightest first where several meet: [[sample, ...], ...]. A path split into short ways is
// then measured as one.
function chains(ways) {
  const ends = new Map();
  const endsOf = (w) => [w.nodes[0], w.nodes[w.nodes.length - 1]];
  // the direction out of the node, into the way
  const away = (w, end) => {
    const p = w.pts, n = p.length;
    const [ax, az, bx, bz] = end ? [p[n - 2], p[n - 1], p[n - 4], p[n - 3]] : [p[0], p[1], p[2], p[3]];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    return [(bx - ax) / L, (bz - az) / L];
  };
  for (const way of ways) endsOf(way).forEach((node, end) => (ends.get(node) ?? ends.set(node, []).get(node)).push({ way, end }));
  const mate = new Map();
  for (const list of ends.values()) {
    const pairs = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = away(list[i].way, list[i].end), b = away(list[j].way, list[j].end);
        const straight = -(a[0] * b[0] + a[1] * b[1]);
        if (list[i].way !== list[j].way && (list.length === 2 || straight > Math.SQRT1_2)) pairs.push([straight, list[i], list[j]]);
      }
    }
    for (const [, a, b] of pairs.sort((p, q) => q[0] - p[0])) {
      const ka = `${a.way.id}:${a.end}`, kb = `${b.way.id}:${b.end}`;
      if (!mate.has(ka) && !mate.has(kb)) { mate.set(ka, b); mate.set(kb, a); }
    }
  }
  const done = new Set(), out = [];
  const follow = (way, from) => {
    const chain = [];
    while (way && !done.has(way)) {
      done.add(way);
      const s = samplesOf(way);
      if (from) { s.reverse(); for (const p of s) { p.tx = -p.tx; p.tz = -p.tz; } }
      chain.push(...s);
      const next = mate.get(`${way.id}:${1 - from}`);
      way = next?.way; from = next?.end;
    }
    if (chain.length > 1) out.push(chain);
  };
  for (const way of ways) for (const end of [0, 1]) if (!done.has(way) && !mate.has(`${way.id}:${end}`)) follow(way, end);
  for (const way of ways) if (!done.has(way)) follow(way, 0); // rings
  return out;
}

// the street a footway sample runs beside, the nearest edge to edge
function streetBeside(index, p, deck, tagged) {
  let best = null;
  for (const g of index.segments.near(p.x, p.z, MAX_GAP + 8)) {
    const e = g.edge, name = CLASSES[e.cls];
    if (!(e.flags & FLAG.BRIDGE) !== !deck || e.flags & FLAG.LINK) continue;
    if (!(RANK[name] >= 4) || name === 'motorway' || (name === 'trunk' && !tagged)) continue;
    const q = onSegment(g, p.x, p.z);
    // abreast of this segment, not beyond the end of the edge
    if ((g.i === 0 && q.raw <= 1e-6) || (g.i === e.line.n - 2 && q.raw >= 1 - 1e-6)) continue;
    if (Math.max(-q.raw, q.raw - 1) * q.len > 0.5) continue;
    if (Math.abs(q.dx * p.tx + q.dz * p.tz) / q.len < (tagged ? COS_TAGGED : COS)) continue;
    const s = e.line.s[g.i] + q.len * q.t;
    const half = sample(e.line, s)[q.right ? 'hr' : 'hl'], gap = q.dist - half;
    if (gap < MIN_GAP || gap > MAX_GAP || inStretch(e.lot, s)) continue;
    if (!best || gap < best.gap) best = { edge: e, side: q.right ? 1 : -1, s, gap, off: q.dist };
  }
  return best;
}

// -- where each side of each edge has a walk ------------------------------------------------

// The arm a road carries on into at the end of an edge, or null: the only other one, or the straightest.
function carriesOn(net, edge, end) {
  const node = net.nodes.get(end ? edge.b : edge.a);
  if (!node) return null;
  const others = node.arms.filter((a) => a.edge !== edge || a.end !== end);
  if (others.length === 1) return others[0];
  const out = (e, at) => {
    const q = sample(e.line, at ? lengthOf(e) : 0);
    return at ? [-q.tx, -q.tz] : [q.tx, q.tz];
  };
  const a = out(edge, end);
  let best = null, most = Math.cos((35 * Math.PI) / 180);
  for (const arm of others) {
    const b = out(arm.edge, arm.end), straight = -(a[0] * b[0] + a[1] * b[1]);
    if (straight > most) { most = straight; best = arm; }
  }
  return best;
}

// One side of one edge: how far out the footways are at every 2 m of it.
function makeSide(edge, side) {
  const L = lengthOf(edge), n = Math.max(1, Math.ceil(L / STEP));
  return { edge, side, L, n, ds: L / n, off: new Array(n + 1).fill(null), width: null, hits: [], smooth: null };
}

function fill(sides, net) {
  const set = (t, k, v) => { if (t.off[k] === null || v < t.off[k]) t.off[k] = v; };
  for (const t of sides.values()) {
    // short breaks close; whether one crosses a road is seen when the walk is tried
    let last = -1;
    for (let k = 0; k <= t.n; k++) {
      if (t.off[k] === null) continue;
      if (last >= 0 && k - last > 1 && (k - last) * t.ds < BREAK) {
        for (let m = last + 1; m < k; m++) t.off[m] = t.off[last] + ((t.off[k] - t.off[last]) * (m - last)) / (k - last);
      }
      last = k;
    }
  }
  // and across the node where a road carries on
  const atEnd = (t, end) => {
    for (let k = 0; k <= t.n && k * t.ds < BREAK; k++) if (t.off[end ? t.n - k : k] !== null) return { k, gap: k * t.ds };
    return null;
  };
  for (const t of sides.values()) {
    for (const end of [0, 1]) {
      const mine = atEnd(t, end);
      if (!mine) continue;
      const arm = carriesOn(net, t.edge, end);
      const other = arm && sides.get(`${arm.edge.id}:${arm.end === end ? -t.side : t.side}`);
      const theirs = other && atEnd(other, arm.end);
      if (!(mine.gap <= STEP + 0.5 || (theirs && mine.gap + theirs.gap < BREAK))) continue;
      for (let k = 0; k < mine.k; k++) set(t, end ? t.n - k : k, t.off[end ? t.n - mine.k : mine.k]);
    }
  }
}

// The offset averaged over 7 samples, over the node too where the road carries on.
function smooth(sides, net) {
  for (const t of sides.values()) {
    const beyond = [0, 1].map((end) => {
      const arm = carriesOn(net, t.edge, end);
      const o = arm && sides.get(`${arm.edge.id}:${arm.end === end ? -t.side : t.side}`);
      return o ? { o, end: arm.end } : null;
    });
    const value = (k) => {
      if (k >= 0 && k <= t.n) return t.off[k];
      const end = k < 0 ? 0 : 1, b = beyond[end];
      if (!b) return null;
      const past = k < 0 ? -k : k - t.n;
      return past <= b.o.n ? b.o.off[b.end ? b.o.n - past : past] : null;
    };
    t.smooth = t.off.map((v, k) => {
      if (v === null) return null;
      let sum = v, count = 1;
      // as far each way as both have a value, so the end of a walk is not pulled to one side
      for (let m = 1; m <= 3; m++) {
        const a = value(k - m), b = value(k + m);
        if (a === null || b === null) break;
        sum += a + b; count += 2;
      }
      return sum / count;
    });
  }
}

function runsOf(t) {
  const out = [];
  for (let k = 0; k <= t.n; k++) {
    if (t.off[k] === null) continue;
    const a = k;
    while (k < t.n && t.off[k + 1] !== null) k++;
    if (k > a) out.push([a * t.ds, k * t.ds]);
  }
  return out;
}

// -- one walk beside a road -----------------------------------------------------------------

// The walk's centre abreast of s: a point `off` right or left of the road, never nearer than a kerb to its edge.
function abreast(t, width, s) {
  const q = sample(t.edge.line, s);
  const k = clamp(Math.floor(s / t.ds), 0, t.n - 1), f = clamp(s / t.ds - k, 0, 1);
  const a = t.smooth[k] ?? t.smooth[k + 1], b = t.smooth[k + 1] ?? a;
  // the widest the road is within 2 m, so that a walk passes outside the corner of a parking bay and is not cut there
  const half = Math.max(...[-TAPER, 0, TAPER].map((d) => sample(t.edge.line, clamp(s + d, 0, t.L))[t.side > 0 ? 'hr' : 'hl']));
  const off = Math.max(a + (b - a) * f, half + KERB.top + width / 2);
  const nx = -q.tz * t.side, nz = q.tx * t.side; // out from the road
  return { x: q.x + nx * off, z: q.z + nz * off, y: q.y + KERB.high, tx: q.tx, tz: q.tz, nx, nz, off, strip: off - q[t.side > 0 ? 'hr' : 'hl'] - width / 2 };
}

// whether the walk abreast of s, with a kerb's width on its road side, lies on a road
function blockedAt(index, piece, s) {
  const { t, width } = piece, q = abreast(t, width, s);
  const deck = t.edge.flags & FLAG.BRIDGE;
  const far = q.off + width / 2, near = q.off - width / 2 - KERB.top;
  const n = Math.max(1, Math.ceil((far - near) / 0.6));
  for (let i = 0; i <= n; i++) {
    const d = near + ((far - near) * i) / n - q.off;
    if (roadAt(index, q.x + q.nx * d, q.z + q.nz * d, deck, t.edge)) return true;
  }
  return false;
}

// The stretches of [from, to] where `blocked` is false: { a, b, cutA, cutB }, cut saying that end was blocked.
function clearStretches(from, to, blocked) {
  const n = Math.max(1, Math.ceil((to - from) / FINE)), out = [];
  let open = null;
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    if (blocked(s)) { if (open) { open.cutB = true; out.push(open); open = null; } continue; }
    if (open) open.b = s; else open = { a: s, b: s, cutA: i > 0, cutB: false };
  }
  if (open) out.push(open);
  return out;
}

// Breakpoints without the ones a straight run between their neighbours answers for.
function thin(list, tol = 0.04) {
  const out = [list[0]];
  let from = 0;
  for (let i = 2; i < list.length; i++) {
    const a = list[from], b = list[i];
    for (let k = from + 1; k < i; k++) {
      const f = (list[k][0] - a[0]) / (b[0] - a[0]);
      if (list[k].slice(1).every((v, j) => Math.abs(a[j + 1] + (b[j + 1] - a[j + 1]) * f - v) <= tol) && list[k][2] === a[2]) continue;
      from = i - 1; out.push(list[from]); break;
    }
  }
  if (list.length > 1) out.push(list[list.length - 1]);
  return out;
}

// The strip from a walk to the road: up to the first road on that side, which at a corner comes before the edge of the
// road the walk runs beside. It is measured more often than the walk has vertices, to follow a rounded kerb. Each
// vertex says how far the kerb can be at most, and a strip that is asked to be paved stays so.
function stripOf(index, line, points, fields, slack) {
  const deck = fields.flags & WALK_FLAG.DECK, list = [];
  let i = 0;
  const n = Math.max(1, Math.ceil(line.s[line.n - 1] / 0.5));
  for (let k = 0; k <= n; k++) {
    const q = sample(line, (line.s[line.n - 1] * k) / n), s = (line.s[line.n - 1] * k) / n;
    while (i + 2 < line.n && line.s[i + 1] < s) i++;
    const f = clamp((s - line.s[i]) / (line.s[i + 1] - line.s[i] || 1), 0, 1);
    const most = points[i].strip + (points[i + 1].strip - points[i].strip) * f + slack;
    // towards the road
    const rx = -q.tz * fields.road, rz = q.tx * fields.road;
    let d = KERB.top, found = false;
    while (d < most + REACH_ON && !found) {
      const next = d < most ? Math.min(d + 0.1, most) : d + 0.1; // to where it is measured, then on
      if (roadAt(index, q.x + rx * (fields.width / 2 + next), q.z + rz * (fields.width / 2 + next), deck, null, -0.01, true)) found = true;
      else d = next;
    }
    // a kerb that turns in, at the corner of a parking bay, is followed; where there is no road the strip is as asked
    if (!found) d = most;
    list.push([s, d, d < GRASS || points[f < 0.5 ? i : i + 1].paved ? 1 : 0]);
  }
  return thin(list);
}

// A walk from its vertices [{ x, z, y, strip, paved }], no more than 2.5 m apart.
function makeWalk(index, vertices, fields, slack = 0) {
  const points = [vertices[0]];
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1], b = vertices[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2.4));
    for (let k = 1; k < n; k++) {
      const mix = (key) => a[key] + ((b[key] - a[key]) * k) / n;
      points.push({ x: mix('x'), z: mix('z'), y: mix('y'), strip: mix('strip'), paved: a.paved });
    }
    points.push(b);
  }
  const half = points.map(() => fields.width / 2);
  const line = makeLine(points.map((p) => p.x), points.map((p) => p.z), points.map((p) => p.y), half, half);
  return {
    ...fields, o: [0, line.s[line.n - 1]], line,
    strip: stripOf(index, line, points, fields, slack), pave: [], drops: [], skirt: [],
  };
}

function besideWalk(index, piece, a, b) {
  const { t, width } = piece, n = Math.max(1, Math.ceil((b - a) / STEP));
  const points = [];
  for (let i = 0; i <= n; i++) {
    const q = abreast(t, width, a + ((b - a) * i) / n), last = points[points.length - 1];
    // on the inside of a tight curve the offset runs backwards: leave those out
    if (last && (q.x - last.x) * q.tx + (q.z - last.z) * q.tz < 0.05) continue;
    points.push({ ...q, paved: piece.paved ? 1 : 0 });
  }
  if (points.length < 2) return null;
  const deck = t.edge.flags & FLAG.BRIDGE;
  return makeWalk(index, points, { edge: t.edge.id, c: piece.c, width, flags: deck ? WALK_FLAG.DECK : 0, road: -t.side });
}

// -- corners --------------------------------------------------------------------------------

// The arms of a junction in order of bearing, each with the next one and the angle between.
function corners(junction) {
  const arms = junction.arms.map((arm) => {
    const L = lengthOf(arm.edge), trim = arm.edge.trim[arm.end];
    const q = sample(arm.edge.line, arm.end ? L - Math.max(trim, 1) : Math.max(trim, 1));
    const node = sample(arm.edge.line, arm.end ? L : 0);
    return { ...arm, angle: Math.atan2(q.z - node.z, q.x - node.x) };
  }).sort((a, b) => a.angle - b.angle);
  if (arms.length < 2) return [];
  return arms.map((a, i) => {
    const b = arms[(i + 1) % arms.length];
    return { a, b, turn: (b.angle - a.angle + 2 * Math.PI) % (2 * Math.PI) };
  });
}

// the piece on an arm's side that reaches nearest to the junction, if it comes within reach of the trim
function armPiece(pieces, arm, side) {
  let best = null;
  for (const p of pieces.get(`${arm.edge.id}:${side}`) ?? []) {
    if (!best || (arm.end ? p.b > best.b : p.a < best.a)) best = p;
  }
  if (!best) return null;
  const trim = arm.edge.trim[arm.end], short = (arm.end ? lengthOf(arm.edge) - best.b : best.a) - trim;
  return short <= JOIN ? best : null;
}

// The pairs of walk ends that turn a corner. Each walk is first cut back to its arm's trim, which gives the curve room
// and keeps the two from lying on each other.
function cornerPairs(junctions, pieces) {
  const out = [];
  for (const junction of junctions.list) {
    if (junction.kind !== 'area') continue;
    for (const { a, b, turn } of corners(junction)) {
      if (turn > (160 * Math.PI) / 180) continue;
      // going round by bearing, the next arm is on the right looking away from the node
      const p = armPiece(pieces, a, a.end ? -1 : 1), q = armPiece(pieces, b, b.end ? 1 : -1);
      if (!p || !q) continue;
      const ends = [[p, a], [q, b]].map(([piece, arm]) => {
        const at = arm.end ? Math.min(piece.b, lengthOf(arm.edge) - arm.edge.trim[1]) : Math.max(piece.a, arm.edge.trim[0]);
        if (piece.b - piece.a - Math.abs(at - (arm.end ? piece.b : piece.a)) < 1) return null;
        if (arm.end) { piece.b = at; piece.cutB = false; } else { piece.a = at; piece.cutA = false; }
        return { piece, end: arm.end };
      });
      if (ends[0] && ends[1]) out.push(ends);
    }
  }
  return out;
}

// The end of a built walk that lies at an end of its edge, with the direction that leads on towards the junction.
function walkEnd(walk, end) {
  const l = walk.line, i = end ? l.n - 1 : 0, sign = end ? 1 : -1;
  return { x: l.x[i], z: l.z[i], y: l.y[i], tx: l.tx[i] * sign, tz: l.tz[i] * sign, strip: walk.strip[end ? walk.strip.length - 1 : 0][1], walk, end };
}

// A curved walk from one walk's end to the other's, its strip reaching to the kerb of the junction.
function band(index, from, to) {
  const deck = 0, width = Math.min(from.walk.width, to.walk.width), half = width / 2;
  // the control point: where the two walks' own directions meet
  let cx = (from.x + to.x) / 2, cz = (from.z + to.z) / 2;
  const cross = from.tx * to.tz - from.tz * to.tx;
  if (Math.abs(cross) > 0.1) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const u = (dx * to.tz - dz * to.tx) / cross, v = (dx * from.tz - dz * from.tx) / cross;
    if (u > 0 && u < 30 && v > 0 && v < 30) { cx = from.x + from.tx * u; cz = from.z + from.tz * u; }
  }
  const chord = Math.hypot(cx - from.x, cz - from.z) + Math.hypot(to.x - cx, to.z - cz);
  if (chord < 0.5 || chord > 40) return null;
  const n = Math.max(2, Math.ceil(chord / 1.5));
  const points = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    let x = u * u * from.x + 2 * u * t * cx + t * t * to.x, z = u * u * from.z + 2 * u * t * cz + t * t * to.z;
    let tx = u * (cx - from.x) + t * (to.x - cx), tz = u * (cz - from.z) + t * (to.z - cz);
    // the second walk's end points into the junction: the band leaves against it
    if (Math.hypot(tx, tz) < 1e-6) { tx = -to.tx; tz = -to.tz; }
    const L = Math.hypot(tx, tz), rx = -tz / L, rz = tx / L; // to the right, where the road is
    if (i === 0 || i === n) {
      const end = i ? to : from;
      points.push({ x, z, y: end.y, strip: end.strip, hit: null });
      continue;
    }
    // out until the walk and its kerb are clear of the road
    let d = null;
    for (let out = 0; out <= 6 && d === null; out += 0.25) {
      const px = x - rx * out, pz = z - rz * out;
      let k = 0;
      while (k <= 12 && !roadAt(index, px + rx * k, pz + rz * k, deck, null, 0)) k += 0.1;
      const clear = k >= half + KERB.top && !roadAt(index, px - rx * half, pz - rz * half, deck);
      if (clear) { d = k; x = px; z = pz; }
    }
    if (d === null) return null;
    const hit = d <= 12 ? roadAt(index, x + rx * d, z + rz * d, deck, null, 0) : null;
    const strip = hit ? d - half : from.strip + (to.strip - from.strip) * t;
    points.push({ x, z, y: hit ? hit.h + KERB.high : null, strip, hit });
  }
  // meet both walks exactly: what the road's height misses them by is spread along the band
  const miss = (p, q) => (p.hit === null && q.y !== null ? p.y - q.y : 0);
  const a = miss(points[0], points[1]), b = miss(points[n], points[n - 1]);
  for (let i = 1; i < n; i++) {
    const p = points[i];
    p.y = p.y === null ? from.y + ((to.y - from.y) * i) / n : p.y + a * (1 - i / n) ** 2 + b * (i / n) ** 2;
  }
  const paved = from.walk.strip[0][2] && to.walk.strip[0][2];
  for (const p of points) p.paved = paved ? 1 : 0;
  return makeWalk(index, points, { edge: from.walk.edge, c: from.walk.c, width, flags: WALK_FLAG.CORNER, road: 1 }, 0.3);
}

// -- where one walk carries on as another ---------------------------------------------------

// Each road of a street has its own walk, and two of them can stop short of each other, pass each other or run out to
// the side where the street's edges meet. Such ends are eased into each other, so that one side of a street has one
// ribbon. Where a road lies between them they stay apart. -> the ends joined, as { walk, end }
function joinEnds(index, walks) {
  const ends = [];
  for (const walk of walks) {
    const l = walk.line;
    for (const end of [0, 1]) {
      const i = end ? l.n - 1 : 0, sign = end ? 1 : -1;
      ends.push({ walk, end, x: l.x[i], z: l.z[i], y: l.y[i], tx: l.tx[i] * sign, tz: l.tz[i] * sign });
    }
  }
  const grid = makeGrid();
  for (const e of ends) grid.add(e.x, e.z, e.x, e.z, e);

  const open = (a, b) => {
    const deck = a.walk.flags & WALK_FLAG.DECK, half = Math.min(a.walk.width, b.walk.width) / 2 - 0.15;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, nx = -dz / d, nz = dx / d;
    for (let k = 0; k <= Math.ceil(d / 0.4); k++) {
      const f = k / Math.ceil(d / 0.4 || 1) || 0;
      for (const off of [-half, 0, half]) if (roadAt(index, a.x + dx * f + nx * off, a.z + dz * f + nz * off, deck, null, -0.05)) return false;
    }
    return true;
  };

  const pairs = [];
  ends.forEach((a, i) => {
    for (const b of grid.near(a.x, a.z, MEET)) {
      if (ends.indexOf(b) <= i || b.walk === a.walk || !(a.walk.flags & WALK_FLAG.DECK) !== !(b.walk.flags & WALK_FLAG.DECK)) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      const along = dx * a.tx + dz * a.tz, aside = Math.abs(dz * a.tx - dx * a.tz);
      if (d > MEET || a.tx * b.tx + a.tz * b.tz > -0.7 || aside > ASIDE || along < -6 || Math.abs(a.y - b.y) > 0.6) continue;
      pairs.push({ a, b, d, along });
    }
  });

  const done = new Set(), joined = [];
  for (const { a, b, d, along } of pairs.sort((p, q) => p.d - q.d)) {
    if (done.has(a) || done.has(b) || !open(a, b)) continue;
    if (d < 0.05 && a.tx * b.tx + a.tz * b.tz < -0.99) { done.add(a).add(b); continue; }
    if (!ease(index, a, b, along)) continue;
    done.add(a).add(b);
    joined.push(a, b);
  }
  return joined;
}

// The vertices of a walk as makeWalk takes them.
function verticesOf(walk) {
  const l = walk.line, out = [];
  for (let i = 0; i < l.n; i++) {
    let paved = walk.strip[0]?.[2] ?? 1;
    for (const b of walk.strip) if (b[0] <= l.s[i] + 1e-6) paved = b[2];
    out.push({ x: l.x[i], z: l.z[i], y: l.y[i], s: l.s[i], strip: valueAt(walk.strip, l.s[i]), paved });
  }
  return out;
}

// Both walks are cut back and carried on along one curve, each to its middle.
function ease(index, a, b, along) {
  const cut = [a, b].map((e) => {
    const l = e.walk.line, L = l.s[l.n - 1];
    const k = Math.min(Math.max(1, (EASE - along) / 2), L * 0.45);
    const s = e.end ? L - k : k, q = sample(l, s), sign = e.end ? 1 : -1;
    const points = verticesOf(e.walk).filter((p) => (e.end ? p.s < s - 0.3 : p.s > s + 0.3));
    let paved = e.walk.strip[0]?.[2] ?? 1;
    for (const bp of e.walk.strip) if (bp[0] <= s) paved = bp[2];
    const at = { x: q.x, z: q.z, y: q.y, tx: q.tx * sign, tz: q.tz * sign, strip: valueAt(e.walk.strip, s), paved };
    if (!e.end) points.reverse();
    return { ...e, at, points };
  });
  const [p, q] = cut.map((c) => c.at);
  const h = Math.hypot(q.x - p.x, q.z - p.z);
  // the two ends do not face each other
  if (h < 0.5 || (q.x - p.x) * p.tx + (q.z - p.z) * p.tz <= 0 || (p.x - q.x) * q.tx + (p.z - q.z) * q.tz <= 0) return false;
  const c = [[p.x, p.z], [p.x + (p.tx * h) / 3, p.z + (p.tz * h) / 3], [q.x + (q.tx * h) / 3, q.z + (q.tz * h) / 3], [q.x, q.z]];
  const curve = (t) => {
    const u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    const mix = (key) => p[key] + (q[key] - p[key]) * t;
    return { x: c.reduce((sum, v, i) => sum + v[0] * w[i], 0), z: c.reduce((sum, v, i) => sum + v[1] * w[i], 0), y: mix('y'), strip: mix('strip') };
  };
  const steps = Math.max(2, 2 * Math.ceil(h / 3));
  cut.forEach(({ walk, end, points, at }, side) => {
    const half = [];
    for (let i = 0; i <= steps / 2; i++) half.push({ ...curve(side ? 1 - i / steps : i / steps), paved: at.paved });
    let all = [...points, ...half];
    if (!end) all = all.reverse();
    const { edge, c: surface, width, flags, road, drops } = walk;
    const made = makeWalk(index, all, { edge, c: surface, width, flags, road }, 0.4);
    // what was dropped at the other end stays there, measured from this walk's start
    const shift = end ? 0 : made.line.s[made.line.n - 1] - walk.line.s[walk.line.n - 1];
    Object.assign(walk, made, { drops: drops.map(([x, y]) => [x + shift, y + shift]) });
  });
  return true;
}

// Where a walk lies on one that was laid before it, it takes that one's height, and climbs to and from it by a ramp.
function levelWalks(walks) {
  const taken = makeGrid();
  for (const walk of walks) {
    const l = walk.line, deck = walk.flags & WALK_FLAG.DECK;
    const y = Array.from(l.y);
    const held = y.map((v, i) => {
      for (const g of taken.near(l.x[i], l.z[i])) {
        if (!g.deck !== !deck) continue;
        const q = onSegment(g, l.x[i], l.z[i]);
        const at = g.ay + (g.by - g.ay) * q.t;
        if (q.raw >= 0 && q.raw <= 1 && q.dist < g.half && Math.abs(at - v) > 0.1 && Math.abs(at - v) < 0.8) { y[i] = at; return true; }
      }
      return false;
    });
    if (held.includes(true)) {
      for (const dir of [1, -1]) {
        for (let i = dir > 0 ? 1 : l.n - 2; i >= 0 && i < l.n; i += dir) {
          const most = RAMP * Math.abs(l.s[i] - l.s[i - dir]);
          if (!held[i]) y[i] = clamp(y[i], Math.min(y[i - dir] - most, l.y[i]), Math.max(y[i - dir] + most, l.y[i]));
        }
      }
      for (let i = 0; i < l.n; i++) l.y[i] = y[i];
    }
    for (let i = 0; i + 1 < l.n; i++) addSegment(taken, { ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1], ay: l.y[i], by: l.y[i + 1], deck, half: walk.width / 2 + 0.3 }, walk.width);
  }
}

// -- paving behind --------------------------------------------------------------------------

function behindIndex(buildings, areas) {
  const walls = makeGrid(), paving = makeGrid();
  const rings = (list, grid, add) => {
    for (const o of list) {
      for (const ring of o.rings) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          addSegment(grid, { ax: ring[i], az: ring[i + 1], bx: ring[j], bz: ring[j + 1] }, 0);
        }
        add?.(ring);
      }
    }
  };
  rings(buildings, walls);
  const inside = makeGrid();
  const paved = areas.filter((a) => a.k === 'paving');
  rings(paved, paving, (ring) => {
    const xs = ring.filter((_, i) => i % 2 === 0), zs = ring.filter((_, i) => i % 2 === 1);
    inside.add(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), ring);
  });
  return { walls, paving, inside };
}

// distance along the ray to the first segment of a grid, or Infinity
function rayTo(grid, x, z, dx, dz, reach) {
  let best = Infinity;
  for (const g of grid.near(x + (dx * reach) / 2, z + (dz * reach) / 2, reach / 2)) {
    const ex = g.bx - g.ax, ez = g.bz - g.az, d = dx * ez - dz * ex;
    if (!d) continue;
    const t = ((g.ax - x) * ez - (g.az - z) * ex) / d, u = ((g.ax - x) * dz - (g.az - z) * dx) / d;
    if (t >= -0.05 && t <= reach && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, Math.max(t, 0));
  }
  return best;
}

// the walks and paving already there, so that none is laid on another
function makeTaken() {
  const grid = makeGrid();
  return {
    add(walk, key = walk) {
      const l = walk.line;
      for (let i = 0; i + 1 < l.n; i++) {
        const g = { key, ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1], deck: walk.flags & WALK_FLAG.DECK, road: walk.road, half: walk.width / 2 };
        addSegment(grid, g, g.half + BEHIND);
      }
    },
    addBehind(walk, points) {
      for (let i = 0; i + 1 < points.length; i++) {
        const [a, b] = [points[i], points[i + 1]];
        if (a.pave > 0 || b.pave > 0) addSegment(grid, { key: walk, ax: a.x, az: a.z, bx: b.x, bz: b.z, deck: 0, road: 0, half: Math.max(a.pave, b.pave) }, Math.max(a.pave, b.pave));
      }
    },
    // abreast of another walk, not beyond its end, and closer than `reach` to it
    at(x, z, deck, self, reach) {
      for (const g of grid.near(x, z)) {
        if (g.key === self || !g.deck !== !deck) continue;
        const q = onSegment(g, x, z);
        if (q.raw > 0 && q.raw < 1 && q.dist < g.half + reach) return true;
      }
      return false;
    },
  };
}

// A ray that just misses a wall or a ring of paving leaves a tooth in the edge of the paving: a gap of a few metres
// between two paved places is paved as they are.
function straighten(line, points, paved) {
  for (let i = 1; i < points.length; i++) {
    if (paved[i] || !paved[i - 1]) continue;
    let j = i;
    while (j < points.length && !paved[j]) j++;
    if (j === points.length || line.s[j] - line.s[i - 1] > TOOTH) continue;
    for (let k = i; k < j; k++) {
      paved[k] = true;
      points[k].pave = Math.min(points[i - 1].pave, points[j].pave);
    }
    i = j;
  }
}

// Where a wall or paving lies within 6 m behind, the strip is paved and the walk is paved out to it.
function paveBehind(index, behind, taken, walk, toWall) {
  const l = walk.line, half = walk.width / 2, out = -walk.road;
  const points = [];
  let found = toWall ? 1 : 0;
  const paved = [];
  for (let i = 0; i < l.n; i++) {
    const nx = -l.tz[i] * out, nz = l.tx[i] * out;
    const x = l.x[i] + nx * half, z = l.z[i] + nz * half; // the back of the walk
    let pave = 0, wall = false;
    if (behind.inside.near(x, z).some((ring) => pointInRing(ring, x, z))) wall = true;
    else {
      const d = Math.min(rayTo(behind.walls, x, z, nx, nz, BEHIND), rayTo(behind.paving, x, z, nx, nz, BEHIND));
      if (d <= BEHIND) {
        let free = 0;
        while (free < d && !roadAt(index, x + nx * (free + 0.25), z + nz * (free + 0.25), 0) && !taken.at(x + nx * (free + 0.25), z + nz * (free + 0.25), 0, walk, 0)) free += 0.25;
        // a road in between means the wall is not this walk's
        wall = !roadAt(index, x + nx * Math.min(free + 0.25, d), z + nz * Math.min(free + 0.25, d), 0);
        if (wall) pave = free >= d ? d : free;
      }
    }
    paved.push(wall);
    if (wall) found++;
    points.push({ x, z, nx, nz, pave });
  }
  if (!found) return;
  straighten(l, points, paved);
  // paved where the wall or paving is, at the walk's vertices and at the strip's own breakpoints
  const at = [...new Set([...l.s, ...walk.strip.map((b) => b[0])])].sort((p, q) => p - q);
  let i = 0;
  walk.strip = thin(at.map((s) => {
    while (i + 2 < l.n && l.s[i + 1] <= s) i++;
    const w = valueAt(walk.strip, s);
    return [s, w, toWall || paved[s - l.s[i] < l.s[i + 1] - s ? i : i + 1] || w < GRASS ? 1 : 0];
  }));
  if (points.some((p) => p.pave > 0.05)) walk.pave = thin(points.map((p, i) => [l.s[i], p.pave]));
  taken.addBehind(walk, points);
}

// -- crossings ------------------------------------------------------------------------------

// Where roads are crossed: the middle of every painted crosswalk, and every node a crossing way shares with a road
// that has no paint near it.
function crossingPoints(net, footways) {
  const at = new Map();
  for (const w of footways) {
    if (w.tags.footway !== 'crossing') continue;
    w.nodes.forEach((id, i) => at.set(id, [w.pts[2 * i], w.pts[2 * i + 1]]));
  }
  const out = [];
  for (const edge of net.edges) {
    const painted = (edge.marks ?? []).filter(([, kind]) => kind === MARK.LADDER || kind === MARK.LINES || kind === MARK.BRICK);
    const add = (x, z, s) => {
      const q = sample(edge.line, s);
      out.push({ x, z, half: Math.max(q.hl, q.hr), deck: edge.flags & FLAG.BRIDGE });
    };
    for (const [s] of painted) { const q = sample(edge.line, s); add(q.x, q.z, s); }
    for (const id of edge.ids ?? []) {
      const p = at.get(id);
      if (!p) continue;
      let s = 0, best = Infinity;
      for (let i = 0; i < edge.line.n; i++) {
        const d = Math.hypot(edge.line.x[i] - p[0], edge.line.z[i] - p[1]);
        if (d < best) { best = d; s = edge.line.s[i]; }
      }
      if (!painted.some(([m]) => Math.abs(m - s) < 12)) add(p[0], p[1], s);
    }
  }
  return out;
}

const merge = (list) => {
  const out = [];
  for (const [a, b] of list.sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

function dropAtCrossings(walks, crossings) {
  for (const walk of walks) {
    const l = walk.line, deck = walk.flags & WALK_FLAG.DECK;
    for (const c of crossings) {
      if (!c.deck !== !deck) continue;
      let best = Infinity, s = 0;
      for (let i = 0; i + 1 < l.n; i++) {
        const g = { ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1] }, q = onSegment(g, c.x, c.z);
        if (q.dist < best) { best = q.dist; s = l.s[i] + q.len * q.t; }
      }
      if (best - c.half - walk.width / 2 > CROSSING_REACH) continue;
      // a walk that ends short of the crossing is lowered at its end
      walk.drops.push([Math.max(0, s - DROP), Math.min(l.s[l.n - 1], s + DROP)]);
    }
    walk.drops = merge(walk.drops);
  }
}

// -- something to stand on at each end of a crosswalk --------------------------------------

// Which walk's paving, or grass strip, holds (x, z): { walk, s, off, sec } or null.
function walkFinder(walks) {
  const grid = makeGrid();
  for (const walk of walks) {
    const l = walk.line, most = walk.width / 2 + Math.max(0, ...walk.strip.map((b) => b[1]), ...walk.pave.map((b) => b[1]));
    for (let i = 0; i + 1 < l.n; i++) addSegment(grid, { walk, ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1] }, most);
  }
  return (x, z) => {
    const seen = new Set();
    for (const g of grid.near(x, z)) {
      if (seen.has(g.walk) || g.walk.flags & WALK_FLAG.DECK) continue;
      seen.add(g.walk);
      const l = g.walk.line, q = project(l, x, z, {});
      if (q.s <= 0.01 || q.s >= l.s[l.n - 1] - 0.01) continue;
      const sec = walkSection(g.walk, q.s);
      if (q.off >= Math.min(sec.roadEdge, sec.back) - 0.05 && q.off <= Math.max(sec.roadEdge, sec.back) + 0.05 && Math.abs(q.off) <= q.dist + 0.3) return { walk: g.walk, s: q.s, off: q.off, sec };
    }
    return null;
  };
}

// The strip of a walk is paved over [from, to].
function paveStrip(walk, from, to) {
  const L = walk.line.s[walk.line.n - 1], a = Math.max(0, from), b = Math.min(L, to);
  const flag = (s) => { let paved = walk.strip[0]?.[2] ?? 1; for (const v of walk.strip) if (v[0] <= s + 1e-6) paved = v[2]; return paved; };
  const after = [b, valueAt(walk.strip, b), flag(b)];
  const inner = walk.strip.filter((v) => v[0] > a && v[0] < b).map((v) => [v[0], v[1], 1]);
  walk.strip = [...walk.strip.filter((v) => v[0] < a), [a, valueAt(walk.strip, a), 1], ...inner, ...(b < L ? [after] : []), ...walk.strip.filter((v) => v[0] > b)];
}

// A crosswalk ends on a walk, on a concrete piece that reaches from it to a walk or path close by, or on a small
// landing. -> polygons, in the shape a junction's have
function carryCrosswalks(index, walks, net, paths, { buildings, open, plain }) {
  const walkAt = walkFinder(walks);
  const boxed = (rings) => rings.map((ring) => {
    const xs = ring.filter((_, i) => !(i & 1)), zs = ring.filter((_, i) => i & 1);
    return [ring, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  });
  const closed = makeGrid();
  for (const [ring, x0, z0, x1, z1] of boxed([...buildings.map((b) => b.rings[0]), ...open, ...plain])) closed.add(x0, z0, x1, z1, ring);
  const clear = (x, z) => !roadAt(index, x, z, 0, null, 0) && !closed.near(x, z).some((ring) => pointInRing(ring, x, z));

  const segments = makeGrid();
  for (const walk of walks) {
    if (walk.flags & WALK_FLAG.DECK) continue;
    const l = walk.line;
    for (let i = 0; i + 1 < l.n; i++) addSegment(segments, { ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1] }, 0);
  }
  for (const w of paths) {
    for (let i = 0; i + 3 < w.pts.length; i += 2) addSegment(segments, { ax: w.pts[i], az: w.pts[i + 1], bx: w.pts[i + 2], bz: w.pts[i + 3] }, 0);
  }

  const out = [];
  // whether a walk at another height lies under part of a piece
  const clashes = (corners) => {
    const n = corners.length;
    for (let i = 0; i < n; i++) {
      for (const [a, b] of [[corners[i], corners[(i + 1) % n]], [corners[i], corners[(i + 2) % n]]]) {
        for (let k = 0; k <= 4; k++) {
          const [x, z, y] = [0, 1, 2].map((v) => a[v] + ((b[v] - a[v]) * k) / 4);
          const on = walkAt(x, z);
          if (on && Math.abs(on.sec.y - y) > STEP_MOST) return true;
        }
      }
    }
    return false;
  };
  const poly = (corners, mouth) => {
    // to the record's grid, and counter-clockwise seen from above; `mouth` is the side against the road
    let pts = corners.map(([x, z, y]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(y * 100) / 100]);
    let first = mouth;
    if (ringArea(pts.flatMap(([x, z]) => [x, z])) > 0) { pts = pts.reverse(); first = pts.length - 2 - mouth; }
    const n = pts.length, t = [];
    for (let i = 1; i + 1 < n; i++) t.push(0, i, i + 1);
    out.push({ c: SURFACE.CONCRETE, p: pts.flatMap(([x, z]) => [x, z]), y: pts.map((v) => v[2]), t, free: pts.map((_, i) => i).filter((i) => i !== (first + n) % n) });
  };

  for (const edge of net.edges) {
    if (edge.flags & FLAG.BRIDGE) continue;
    const L = lengthOf(edge);
    for (const [s, kind] of edge.marks ?? []) {
      if (kind !== MARK.LADDER && kind !== MARK.LINES && kind !== MARK.BRICK) continue;
      for (const side of [-1, 1]) {
        // a point `out` metres outside the paved edge, `along` metres along the road from the crosswalk's middle
        const place = (along, outward) => {
          const q = sample(edge.line, clamp(s + along, 0, L));
          const [x, z] = offsetPoint(q, side * ((side < 0 ? q.hl : q.hr) + outward));
          return [x, z, q.y + KERB.drop];
        };
        const [kx, kz] = place(0, 0), [ox, oz] = place(0, 1);
        const nx = ox - kx, nz = oz - kz;
        const on = walkAt(kx + nx * 0.3, kz + nz * 0.3);
        if (on) { paveStrip(on.walk, on.s - MOUTH - 0.3, on.s + MOUTH + 0.3); continue; }
        if (roadAt(index, kx + nx * 0.3, kz + nz * 0.3, 0, null, 0)) continue; // it ends in another road: there it goes on

        // the nearest walk or path out from this end, with a clear way to it
        const near = [];
        for (const g of segments.near(kx, kz, CARRY)) {
          const q = onSegment(g, kx, kz);
          const x = g.ax + q.dx * q.t, z = g.az + q.dz * q.t, d = Math.hypot(x - kx, z - kz);
          if (d <= CARRY && d > 0.6 && ((x - kx) * nx + (z - kz) * nz) / d > 0.5) near.push([d, x, z]);
        }
        let link = null;
        for (const [d, x, z] of near.sort((p, q) => p[0] - q[0])) {
          const ux = (x - kx) / d, uz = (z - kz) / d;
          let reach = null, walk = null, free = true;
          for (let k = 0.3; k <= d && free && reach === null; k += 0.2) {
            const px = kx + ux * k, pz = kz + uz * k;
            walk = walkAt(px, pz);
            if (walk) reach = k + 0.1;
            else if (!clear(px, pz) || [-1, 1].some((w) => !clear(px - uz * w * LINK_END * 0.8, pz + ux * w * LINK_END * 0.8) && k > 1.2)) free = false;
          }
          if (!free) continue;
          link = { ux, uz, d: reach ?? d, walk };
          break;
        }
        if (link) {
          const { ux, uz, d, walk } = link;
          const ex = kx + ux * d, ez = kz + uz * d;
          const y = walk ? walkSection(walk.walk, walk.s).y : place(0, 0)[2];
          if (walk) paveStrip(walk.walk, walk.s - LINK_END - 0.3, walk.s + LINK_END + 0.3);
          const corners = [place(-MOUTH, 0), place(MOUTH, 0), ...[1, -1].map((w) => {
            // the far end square to the way there, its two corners in the order that does not cross
            const sign = w * Math.sign((place(MOUTH, 0)[0] - kx) * -uz + (place(MOUTH, 0)[1] - kz) * ux || 1);
            return [ex - uz * sign * LINK_END, ez + ux * sign * LINK_END, y];
          })];
          if (!clashes(corners)) { poly(corners, 0); continue; }
        }
        // a small landing: as wide as the crosswalk, or what of it is beside no road
        const fits = (from, to, d) => [from, (from + to) / 2, to].every((a) => [0.15, d / 2, d].every((k) => { const [x, z] = place(a, k); return clear(x, z); }));
        const sizes = [[-MOUTH, MOUTH], [-MOUTH, MOUTH / 2], [-MOUTH / 2, MOUTH], [-MOUTH, 0], [0, MOUTH]];
        let done = false;
        for (let depth = LANDING; depth >= 0.6 && !done; depth -= 0.3) {
          for (const [from, to] of sizes) {
            const corners = [place(from, 0), place(to, 0), place(to, depth), place(from, depth)];
            if (!fits(from, to, depth) || clashes(corners)) continue;
            poly(corners, 0);
            done = true;
            break;
          }
        }
      }
    }
  }
  return out;
}

// What of a footway the pieces at the crosswalks, or a walk beside a crossing way, have taken the place of: added to
// `used`. A crossing way's own line is under its road, and what shows of it between kerb and walk is a stub.
function takeAtCrossings(used, footways, walks, pieces) {
  const axes = makeGrid();
  for (const p of pieces) {
    // from the middle of its mouth to the middle of its far end
    const n = p.p.length / 2, side = [...Array(n).keys()].find((i) => !p.free.includes(i));
    const mid = (i, j) => [(p.p[2 * i] + p.p[2 * j]) / 2, (p.p[2 * i + 1] + p.p[2 * j + 1]) / 2];
    const [ax, az] = mid(side, (side + 1) % n), [bx, bz] = mid((side + 2) % n, (side + 3) % n);
    addSegment(axes, { ax, az, bx, bz }, AXIS);
  }
  const near = makeGrid();
  for (const walk of walks) {
    if (walk.flags & WALK_FLAG.DECK) continue;
    const l = walk.line;
    for (let i = 0; i + 1 < l.n; i++) addSegment(near, { ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1], reach: walk.width / 2 + 2.5 }, walk.width / 2 + 2.5);
  }
  for (const way of footways) {
    if (!WALKABLE.has(way.tags.highway) || isBridge(way.tags) || way.pts.length < 4) continue;
    const crossing = way.tags.footway === 'crossing', list = [];
    let d = 0, from = null, last = 0;
    for (let i = 0; i + 3 < way.pts.length; i += 2) {
      const ax = way.pts[i], az = way.pts[i + 1], dx = way.pts[i + 2] - ax, dz = way.pts[i + 3] - az, L = Math.hypot(dx, dz);
      const n = Math.max(1, Math.ceil(L));
      for (let k = 0; k <= n; k++) {
        const x = ax + (dx * k) / n, z = az + (dz * k) / n, at = d + (L * k) / n;
        const taken = [...axes.near(x, z)].some((g) => { const q = onSegment(g, x, z); return q.dist <= AXIS && q.raw <= 1 - PAST / q.len; })
          || (crossing && [...near.near(x, z)].some((g) => onSegment(g, x, z).dist <= g.reach));
        if (taken) { from ??= at; last = at; } else if (from !== null) { list.push([from, last]); from = null; }
      }
      d += L;
    }
    if (from !== null) list.push([from, last]);
    if (list.length) used.set(way.id, merge([...(used.get(way.id) ?? []), ...list.filter(([a, b]) => b > a)]));
  }
}

// -- what of the footways is now a walk -----------------------------------------------------

function usedStretches(chainList, walks) {
  const grid = makeGrid();
  for (const walk of walks) {
    const l = walk.line;
    for (let i = 0; i + 1 < l.n; i++) {
      const g = { ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1], walk };
      addSegment(grid, g, walk.width / 2 + 2);
    }
  }
  const isUsed = (p, deck) => {
    for (const g of grid.near(p.x, p.z)) {
      if (!(g.walk.flags & WALK_FLAG.DECK) !== !deck) continue;
      const q = onSegment(g, p.x, p.z);
      // past a walk's end only what touches it: a path that carries on from there starts at the walk, with no gap
      if (q.dist > (q.raw < 0 || q.raw > 1 ? PAST : g.walk.width / 2 + 1.6)) continue;
      // beside a road only what runs along it; round a corner the path turns every way; and nothing of it shows through
      if (p.hit || g.walk.flags & WALK_FLAG.CORNER || Math.abs(q.dx * p.tx + q.dz * p.tz) / q.len > COS_TAGGED) return true;
      if (q.dist < g.walk.width / 2) return true;
    }
    return false;
  };
  const used = new Map();
  for (const chain of chainList) {
    let from = null, to = null;
    const flush = () => {
      if (from && to.d > from.d) (used.get(from.way.id) ?? used.set(from.way.id, []).get(from.way.id)).push([from.d, to.d]);
      else if (from && to.d < from.d) (used.get(from.way.id) ?? used.set(from.way.id, []).get(from.way.id)).push([to.d, from.d]);
      from = null;
    };
    for (const p of chain) {
      if (from && p.way !== from.way) flush();
      if (!isUsed(p, isBridge(p.way.tags))) { flush(); continue; }
      from ??= p; to = p;
    }
    flush();
  }
  // and no stub of a few metres is left between two stretches, or at a way's end, where a walk lies close by
  const beside = (p) => [...grid.near(p.x, p.z)].some((g) => onSegment(g, p.x, p.z).dist <= g.walk.width / 2 + 2.5);
  for (const chain of chainList) {
    for (let i = 0; i < chain.length;) {
      const way = chain[i].way, list = used.get(way.id);
      let j = i;
      while (j < chain.length && chain[j].way === way) j++;
      const own = chain.slice(i, j).sort((p, q) => p.d - q.d);
      i = j;
      if (!list) continue;
      const free = own.filter((p) => !list.some(([a, b]) => p.d >= a - 0.01 && p.d <= b + 0.01));
      for (let k = 0; k < free.length;) {
        let m = k;
        while (m + 1 < free.length && free[m + 1].d - free[m].d <= STEP + 0.1) m++;
        const run = free.slice(k, m + 1);
        k = m + 1;
        const from = run[0].d - STEP, to = run[run.length - 1].d + STEP;
        if (to - from < WALL_STUB && run.every(beside)) list.push([Math.max(0, from), Math.min(own[own.length - 1].d, to)]);
      }
    }
  }
  for (const [id, list] of used) used.set(id, merge(list));
  return used;
}

// The parts of a footway that no walk has taken, as ways.
function cutAway(way, used = []) {
  const out = [];
  let d = 0, piece = [];
  const free = (at) => !used.some(([a, b]) => at >= a && at <= b);
  const flush = () => { if (piece.length >= 4) out.push({ pts: piece }); piece = []; };
  for (let i = 0; i + 3 < way.pts.length; i += 2) {
    const ax = way.pts[i], az = way.pts[i + 1], dx = way.pts[i + 2] - ax, dz = way.pts[i + 3] - az, L = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(L));
    for (let k = 0; k <= n; k++) {
      if (free(d + (L * k) / n)) piece.push(ax + (dx * k) / n, az + (dz * k) / n); else flush();
    }
    d += L;
  }
  flush();
  return out;
}

// -- the walks ------------------------------------------------------------------------------

const widthOf = (tags, set) => {
  const w = parseFloat(tags.width);
  return w >= 0.8 && w <= 8 ? w : set ?? null;
};

// No walk lies in a building it cannot pass: each is cut to the stretches that are clear of the walls, on the line and
// s it had, so that its strip, paving and drops stay where they were.
const SHORTEST = 3; // m: less of a walk than this between two walls is none
function offBuildings(walks, solid) {
  if (!solid) return;
  const q = {};
  for (let i = walks.length - 1; i >= 0; i--) {
    const walk = walks[i], { line } = walk;
    if (walk.flags & WALK_FLAG.DECK) continue;
    const from = line.s[0], to = line.s[line.n - 1], n = Math.max(1, Math.ceil((to - from) / 0.25));
    const inside = (s) => {
      const c = walkSection(walk, s);
      return [c.inner, (c.inner + c.outer) / 2, c.outer].some((off) => solid.at(...offsetPoint(c, off)));
    };
    const runs = [];
    let start = null, hit = false;
    for (let k = 0; k <= n; k++) {
      const s = from + ((to - from) * k) / n;
      if (inside(s)) {
        hit = true;
        if (start !== null) runs.push([start, s - (to - from) / n]);
        start = null;
      } else start ??= s;
    }
    if (!hit) continue;
    if (start !== null) runs.push([start, to]);
    const cut = runs.filter(([a, b]) => b - a >= SHORTEST).map(([a, b]) => {
      const S = sectionsOf(line, a, b), at = S.map((s) => ({ ...sample(line, s, q) }));
      const piece = makeLine(at.map((p) => p.x), at.map((p) => p.z), at.map((p) => p.y), at.map((p) => p.hl), at.map((p) => p.hr), a, Math.atan2(at[0].tz, at[0].tx), Math.atan2(at.at(-1).tz, at.at(-1).tx));
      return { ...walk, line: piece, o: [a, b] };
    });
    walks.splice(i, 1, ...cut);
  }
}

// -> { walks, used: Map(way id -> [[d0, d1], ...]) }. `used` is in metres along each footway from its first point.
// `overrides` is the whole of tools/roads.json; a road's way may have walk: { width, surface, toWall }.
// `open`: rings of water and playing fields, where no landing is laid.
export function sidewalks(net, junctions, footways, { buildings = [], areas = [], overrides, plain = [], open = [] } = {}) {
  const index = roadIndex(net, junctions);
  const set = (id) => overrides?.ways?.[`w${id}`];
  const ways = footways.filter(eligible);
  const chainList = [...chains(ways.filter((w) => !isBridge(w.tags))), ...chains(ways.filter((w) => isBridge(w.tags)))];

  // what runs beside a street long enough, gathered by edge and side
  const sides = new Map();
  const sideOf = (edge, side) => sides.get(`${edge.id}:${side}`) ?? sides.set(`${edge.id}:${side}`, makeSide(edge, side)).get(`${edge.id}:${side}`);
  const take = (run) => {
    const length = run.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - run[i - 1].x, p.z - run[i - 1].z) : 0), 0);
    const short = run.every((p) => p.way.tags.footway === 'sidewalk' || isBridge(p.way.tags)) ? RUN_TAGGED : RUN;
    if (run.length < 2 || length < short - 0.01) return;
    run.forEach((p, i) => {
      const h = p.hit, t = sideOf(h.edge, h.side);
      t.hits.push({ s: h.s, way: p.way });
      const own = widthOf(p.way.tags, set(p.way.id)?.width);
      if (own) t.width ??= own;
      const q = run[i + 1]?.hit;
      const next = q && q.edge === h.edge && q.side === h.side && Math.abs(q.s - h.s) < 2 * STEP ? q : h;
      const [a, b] = h.s <= next.s ? [h, next] : [next, h];
      for (let k = Math.ceil((a.s - STEP / 2) / t.ds); k <= Math.floor((b.s + STEP / 2) / t.ds); k++) {
        if (k < 0 || k > t.n) continue;
        const f = b.s > a.s ? clamp((k * t.ds - a.s) / (b.s - a.s), 0, 1) : 0;
        const v = a.off + (b.off - a.off) * f;
        if (t.off[k] === null || v < t.off[k]) t.off[k] = v;
      }
    });
  };
  for (const chain of chainList) {
    let run = [];
    for (const p of chain) {
      p.hit = streetBeside(index, p, isBridge(p.way.tags), p.way.tags.footway === 'sidewalk');
      if (p.hit) run.push(p); else { take(run); run = []; }
    }
    take(run);
  }
  fill(sides, net);
  smooth(sides, net);

  // each side's stretches, cut where they would lie on a road
  const pieces = new Map();
  for (const [key, t] of sides) {
    const road = set(t.edge.way)?.walk;
    const width = t.width ?? road?.width ?? WIDTH;
    for (const [from, to] of runsOf(t)) {
      const near = t.hits.filter((h) => h.s >= from - STEP && h.s <= to + STEP);
      const count = (test) => near.filter((h) => test(h.way.tags.surface)).length;
      // the map's surface wins; only where it says nothing does the override
      let c = count((v) => BRICKS.has(v)) * 2 > near.length ? SURFACE.BRICK : SURFACE.CONCRETE;
      if (road?.surface && !count((v) => v)) c = SURFACE[road.surface.toUpperCase()] ?? c;
      const piece = { t, width, c, paved: !!road?.toWall || !!(t.edge.flags & FLAG.BRIDGE), toWall: !!road?.toWall };
      for (const stretch of clearStretches(from, to, (s) => blockedAt(index, piece, s))) {
        if (stretch.b - stretch.a < 1) continue;
        (pieces.get(key) ?? pieces.set(key, []).get(key)).push({ ...piece, ...stretch });
      }
    }
  }
  const pairs = cornerPairs(junctions, pieces);

  // the bigger road's walk is laid first, and a later one stops where it meets it
  const taken = makeTaken();
  const all = [...pieces.values()].flat().sort((p, q) => (RANK[CLASSES[q.t.edge.cls]] - RANK[CLASSES[p.t.edge.cls]]) || (q.b - q.a) - (p.b - p.a) || p.t.edge.id - q.t.edge.id || p.t.side - q.t.side || p.a - q.a);
  const walks = [], cutEnds = [], toWall = new Set();
  for (const piece of all) {
    const deck = piece.t.edge.flags & FLAG.BRIDGE;
    const onWalk = (s) => { const q = abreast(piece.t, piece.width, s); return taken.at(q.x, q.z, deck, piece, piece.width / 2 - 0.2); };
    piece.walks = [];
    for (const stretch of clearStretches(piece.a, piece.b, onWalk)) {
      if (stretch.b - stretch.a < 1) continue;
      const walk = besideWalk(index, piece, stretch.a, stretch.b);
      if (!walk) continue;
      // which ends of the piece this walk still has
      const first = stretch.a <= piece.a + 1e-6, last = stretch.b >= piece.b - 1e-6;
      piece.walks.push({ walk, first, last });
      walks.push(walk);
      if (piece.toWall) toWall.add(walk);
      taken.add(walk, piece);
      if (first && piece.cutA) cutEnds.push({ walk, end: 0 });
      if (last && piece.cutB) cutEnds.push({ walk, end: 1 });
    }
  }
  for (const [p, q] of pairs) {
    const ends = [p, q].map(({ piece, end }) => {
      const found = piece.walks.find((w) => (end ? w.last : w.first));
      // the walk's end on the side of the edge's end that faces the junction
      return found && walkEnd(found.walk, end);
    });
    if (!ends[0] || !ends[1]) continue;
    const corner = band(index, ends[0], ends[1]);
    if (!corner) continue;
    walks.push(corner);
    taken.add(corner);
    if (toWall.has(ends[0].walk) && toWall.has(ends[1].walk)) toWall.add(corner);
  }

  // a joined end stops at no road
  for (const { walk, end } of joinEnds(index, walks)) {
    const i = cutEnds.findIndex((c) => c.walk === walk && c.end === end);
    if (i >= 0) cutEnds.splice(i, 1);
  }
  // a ramp down to the road where a walk stops at one: the driveway gap
  for (const { walk, end } of cutEnds) {
    const L = walk.line.s[walk.line.n - 1];
    const both = cutEnds.some((c) => c.walk === walk && c.end !== end);
    // a short piece between two driveways stays down: one dropped stretch reads better than three ramps
    walk.drops.push(both && L < PIECE ? [0, L] : end ? [Math.max(0, L - 0.2), L] : [0, Math.min(L, 0.2)]);
  }
  levelWalks(walks);
  const behind = behindIndex(buildings, areas);
  for (const walk of walks) {
    if (!(walk.flags & WALK_FLAG.DECK)) paveBehind(index, behind, taken, walk, toWall.has(walk));
  }
  offBuildings(walks, net.solid);
  dropAtCrossings(walks, crossingPoints(net, footways));
  const used = usedStretches(chainList, walks);
  const paths = ways.filter((w) => !isBridge(w.tags)).flatMap((w) => cutAway(w, used.get(w.id)));
  const landings = carryCrosswalks(index, walks, net, paths, { buildings, open, plain });
  // they are drawn, shaped round and walked on as a junction's polygons are
  let id = Math.max(-1, ...junctions.list.flatMap((j) => j.polys.map((p) => p.id ?? -1)));
  for (const poly of landings) junctions.list.push({ id: junctions.list.length, kind: 'landing', nodes: [], arms: [], polys: [{ id: ++id, ...poly }] });
  takeAtCrossings(used, footways, walks, landings);
  return { walks, used };
}
