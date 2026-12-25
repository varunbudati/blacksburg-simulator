// grade.mjs: the heights a road can be driven at. Bake only.
//
// profile.mjs gives every road a height from the ground under it, one edge at a time. Here the roads that need more are
// solved together: highways and their ramps (a gentle grade, and vertical curves long enough for their speed), and every
// two ribbons that lie on each other in plan, which have to be one surface. The answer keeps as near as it can to the
// heights it was handed.
import { CLASSES, FLAG, project, sample } from '../../../src/shared/road.js';

const SPACING = 5;                  // m between the heights solved for
const HIGHWAY = CLASSES.indexOf('trunk');
const MINOR = CLASSES.indexOf('service');
export const GRADE = { main: 0.06, ramp: 0.08, street: 0.22 };
const LONG = 200, SPARE = 0.01, STEEP_LAND = 0.09; // m; what a main carriageway may climb over the land's own climb over that length; and at most
const RAMP_SPEED = 18;              // m/s, the most a ramp's curves are made for
const MIN_RADIUS = 150;             // m, of any vertical curve on a highway
const MPH = 0.447;
export const HIGHWAY_RAISE = 8;     // m over the ground a highway may be banked up, before a cut is preferred
const TOUCH = 0.6, TOUCH_MINOR = 0.1; // m, paved sides this near touch: between streets; where a drive or an aisle is one
const PARALLEL = 0.7;               // cosine: ribbons at a wider angle cross, they do not run together
const NEAR_LEVEL = 2, NEIGHBOURS = 200; // m of height, and m along the roads within which two ribbons are one road parting
const AROUND = 60;                  // m along the streets from a highway that are solved with it
const NEARLY = 4.8;                 // m from deck top to what is under: this much is a real crossing over a road
const UNDER_MIN = 2;                // m, two ribbons this far apart in height where they cross are one over the other

// weights: how hard each rule is held, against 1 for keeping the height it had
const W = { level: 3e5, clear: 1e6, grade: 1e5, curve: 1e5, raise: 30, smooth: 4, ease: 60, hold: 300 };

const length = (e) => e.line.s[e.line.n - 1];
const isDeck = (e) => (e.flags & FLAG.BRIDGE) !== 0;
const isHighway = (e) => e.cls <= HIGHWAY;
const gradeOf = (e) => (e.flags & FLAG.LINK ? GRADE.ramp : GRADE.main);
const radiusOf = (e) => {
  const v = e.flags & FLAG.LINK ? Math.min(e.speed * MPH, RAMP_SPEED) : e.speed * MPH;
  return Math.max(MIN_RADIUS, v * v);
};

// -- which ribbons lie on each other --------------------------------------------------------

const CELL = 16;
export function segments(net) {
  const cells = new Map();
  for (const e of net.edges) {
    const l = e.line;
    for (let i = 0; i + 1 < l.n; i++) {
      const k = `${Math.floor(l.x[i] / CELL)},${Math.floor(l.z[i] / CELL)}`;
      (cells.get(k) ?? cells.set(k, []).get(k)).push([e, i]);
    }
  }
  return (x, z, found) => {
    const a = Math.floor(x / CELL), b = Math.floor(z / CELL);
    for (let i = a - 1; i <= a + 1; i++) for (let k = b - 1; k <= b + 1; k++) for (const [e, j] of cells.get(`${i},${k}`) ?? []) found(e, j);
  };
}

// The nodes within `reach` metres along the roads of the nodes of some edges.
function withinReach(net, edges, reach) {
  const dist = new Map(edges.flatMap((e) => [[e.a, 0], [e.b, 0]])), open = new Set(dist.keys());
  while (open.size) {
    const at = open.values().next().value;
    open.delete(at);
    for (const { edge, end } of net.nodes.get(at).arms) {
      const next = end ? edge.a : edge.b, d = dist.get(at) + length(edge);
      if (d <= reach && d < (dist.get(next) ?? Infinity)) { dist.set(next, d); open.add(next); }
    }
  }
  return dist.keys();
}

// Is (edge b, s2) within NEIGHBOURS m of (edge a, s1) along the roads?
function neighbours(net, a, s1, b, s2) {
  const dist = new Map([[a.a, s1], [a.b, length(a) - s1]]), open = new Set(dist.keys());
  while (open.size) {
    let at, best = Infinity;
    for (const id of open) if (dist.get(id) < best) { best = dist.get(id); at = id; }
    open.delete(at);
    if (best > NEIGHBOURS) return false;
    if ((at === b.a && best + s2 <= NEIGHBOURS) || (at === b.b && best + length(b) - s2 <= NEIGHBOURS)) return true;
    for (const { edge, end } of net.nodes.get(at).arms) {
      const next = end ? edge.a : edge.b, d = best + length(edge);
      if (d < (dist.get(next) ?? Infinity)) { dist.set(next, d); open.add(next); }
    }
  }
  return false;
}

// Do the two only carry on into one another at a node, near (x, z)? Then neither lies on the other.
function carriesOn(a, b, x, z, reach) {
  for (const [endA, id] of [[0, a.a], [1, a.b]]) {
    for (const [endB, other] of [[0, b.a], [1, b.b]]) {
      if (id !== other) continue;
      const p = sample(a.line, endA ? length(a) : 0), q = sample(b.line, endB ? length(b) : 0);
      const out = (endA ? -1 : 1) * (endB ? -1 : 1) * (p.tx * q.tx + p.tz * q.tz);
      if (out < 0 && Math.hypot(x - p.x, z - p.z) < reach) return true;
    }
  }
  return false;
}

// within its trims a road is its junction's, and in a car park it is the ground: neither is drawn as a ribbon
const inTrim = (e, s) => s < e.trim[0] - 1e-6 || s > length(e) - e.trim[1] + 1e-6 || (e.lot ?? []).some(([a, b]) => s >= a && s <= b);

// The places of edge `a` at the distances `at` that lie on (or touch) another ribbon it has to be level with:
// [{ s, other, s2 }]
export function lyingOn(net, near, a, at) {
  const out = [];
  for (const s of at) {
    if (inTrim(a, s)) continue;
    const p = sample(a.line, s), found = new Map();
    near(p.x, p.z, (b, j) => {
      if (b === a) return;
      const m = b.line, dx = m.x[j + 1] - m.x[j], dz = m.z[j + 1] - m.z[j], L2 = dx * dx + dz * dz || 1;
      const t = ((p.x - m.x[j]) * dx + (p.z - m.z[j]) * dz) / L2;
      if (t < -1e-9 || t > 1 + 1e-9) return;
      const off = Math.hypot(p.x - m.x[j] - dx * t, p.z - m.z[j] - dz * t);
      const reach = Math.max(p.hl, p.hr) + Math.max(m.hl[j], m.hr[j]);
      if (off > reach + (a.cls >= MINOR || b.cls >= MINOR ? TOUCH_MINOR : TOUCH) || (found.get(b)?.off ?? Infinity) <= off) return;
      if (Math.abs(p.tx * dx + p.tz * dz) / Math.sqrt(L2) < PARALLEL) return;
      const s2 = m.s[j] + (m.s[j + 1] - m.s[j]) * t;
      if (!inTrim(b, s2)) found.set(b, { off, s2, reach });
    });
    for (const [b, { s2, reach }] of found) {
      if (carriesOn(a, b, p.x, p.z, 2 * reach)) continue;
      const dy = Math.abs(sample(b.line, s2).y - p.y);
      if (dy > NEAR_LEVEL && !neighbours(net, a, s, b, s2)) continue;
      out.push({ s, other: b, s2, dy });
    }
  }
  return out;
}

// where the heights of an edge are solved for: a highway every SPACING m; a street at every vertex, since what has to be
// level with another ribbon turns on its own small shapes
const stations = (e) => {
  if (!isHighway(e)) return Array.from(e.line.s);
  const L = length(e), n = Math.max(1, Math.ceil(L / SPACING - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => (L * i) / n);
};

// -- the equations --------------------------------------------------------------------------

// A symmetric positive definite system held by its envelope, in an order that keeps it narrow.
function ordered(n, rows) {
  const next = Array.from({ length: n }, () => new Set());
  for (const r of rows) for (const i of r.v) for (const k of r.v) if (i !== k) next[i].add(k);
  const order = [], seen = new Uint8Array(n);
  // the far end of a part: the last reached from any of its nodes
  const sweep = (from, mark) => {
    const list = [from];
    mark[from] = 1;
    for (let h = 0; h < list.length; h++) {
      for (const k of [...next[list[h]]].sort((p, q) => next[p].size - next[q].size)) if (!mark[k]) { mark[k] = 1; list.push(k); }
    }
    return list;
  };
  const probe = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    const far = sweep(i, probe);
    const list = sweep(far[far.length - 1], seen);
    for (let k = list.length - 1; k >= 0; k--) order.push(list[k]);
  }
  const place = new Int32Array(n);
  order.forEach((v, i) => { place[v] = i; });
  const first = new Int32Array(n).map((_, i) => i);
  for (const r of rows) {
    const low = Math.min(...r.v.map((v) => place[v]));
    for (const v of r.v) if (low < first[place[v]]) first[place[v]] = low;
  }
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + i - first[i] + 1;
  return { order, place, first, start };
}

// Solves (in place) A x = b, A given by its envelope, which is overwritten by its factor.
function cholesky(A, b, { first, start }) {
  const n = b.length, at = (i, k) => start[i] + k - first[i];
  for (let i = 0; i < n; i++) {
    for (let k = first[i]; k <= i; k++) {
      let sum = A[at(i, k)];
      for (let m = Math.max(first[i], first[k]); m < k; m++) sum -= A[at(i, m)] * A[at(k, m)];
      A[at(i, k)] = k < i ? sum / A[at(k, k)] : Math.sqrt(sum);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = first[i]; k < i; k++) b[i] -= A[at(i, k)] * b[k];
    b[i] /= A[at(i, i)];
  }
  for (let i = n - 1; i >= 0; i--) {
    b[i] /= A[at(i, i)];
    for (let k = first[i]; k < i; k++) b[k] -= A[at(i, k)] * b[i];
  }
}

// The heights y that keep near their targets and break the rules as little as may be. rows: { v: [unknown], c:
// [coefficient], lo, hi, w }; a row is at fault by how far sum(c y) lies outside [lo, hi]. This is convex, so Newton's
// method on the rows at fault, with the step cut where it does not help, ends.
export function solve(target, weight, rows, rounds = 200) {
  const n = target.length, y = Float64Array.from(target);
  if (!n) return y;
  const form = ordered(n, rows), { place, first, start } = form;
  const value = (r, x) => { let s = 0; for (let i = 0; i < r.v.length; i++) s += r.c[i] * x[r.v[i]]; return s; };
  const fault = (r, x) => { const s = value(r, x); return s < r.lo ? s - r.lo : s > r.hi ? s - r.hi : 0; };
  const cost = (x) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += weight[i] * (x[i] - target[i]) ** 2;
    for (const r of rows) sum += r.w * fault(r, x) ** 2;
    return sum;
  };
  let now = cost(y);
  const A = new Float64Array(start[n]), b = new Float64Array(n), x = new Float64Array(n), trial = new Float64Array(n);
  for (let round = 0; round < rounds; round++) {
    A.fill(0);
    for (let i = 0; i < n; i++) { const p = place[i]; A[start[p] + p - first[p]] = weight[i] + 1e-9; b[p] = weight[i] * target[i]; }
    for (const r of rows) {
      const s = value(r, y);
      if (r.lo !== r.hi && s >= r.lo - 1e-9 && s <= r.hi + 1e-9) continue;
      const bound = r.lo === r.hi || s < r.lo ? r.lo : r.hi;
      for (let i = 0; i < r.v.length; i++) {
        const p = place[r.v[i]];
        b[p] += r.w * r.c[i] * bound;
        for (let k = 0; k < r.v.length; k++) {
          const q = place[r.v[k]];
          if (q <= p) A[start[p] + q - first[p]] += r.w * r.c[i] * r.c[k];
        }
      }
    }
    cholesky(A, b, form);
    for (let i = 0; i < n; i++) x[i] = b[place[i]];
    let step = 1, moved = 0, then = 0;
    for (;;) {
      for (let i = 0; i < n; i++) trial[i] = y[i] + step * (x[i] - y[i]);
      then = cost(trial);
      if (then <= now || step < 1 / 64) break;
      step /= 2;
    }
    if (!(then <= now)) break;
    for (let i = 0; i < n; i++) { moved = Math.max(moved, Math.abs(trial[i] - y[i])); y[i] = trial[i]; }
    now = then;
    if (moved < 0.002) break;
  }
  return y;
}

// -- the roads that come to them -------------------------------------------------------------

const EASE_GRADE = 0.08;            // the change to a road that is brought along comes on no faster than this
const EASE = 14;                    // m, at least
const smooth = (t) => { const u = Math.min(Math.max(t, 0), 1); return 1 - u * u * (3 - 2 * u); };

// Every road out of scope that meets one that moved moves with it: all of its way over the junction, and then less and
// less. An end that meets nothing that moved stays where it is.
function bringAlong(net, scope, before, throughOf) {
  const rise = (e, s) => sample(e.line, s).y - sample({ ...e.line, y: before.get(e) }, s).y;
  const moves = new Map(); // edge -> [at end a, at end b]: { flat, by(x, z) }
  const add = (edge, end, flat, by) => { (moves.get(edge) ?? moves.set(edge, [null, null]).get(edge))[end] = { flat, by }; };
  for (const node of net.nodes.values()) {
    const lead = node.arms.find((a) => scope.has(a.edge));
    if (!lead) continue;
    const by = rise(lead.edge, lead.end ? length(lead.edge) : 0);
    for (const { edge, end } of node.arms) if (!scope.has(edge)) add(edge, end, edge.trim[end], () => by);
  }
  for (const [j, through] of throughOf) {
    const moved = through.filter((e) => scope.has(e));
    if (!moved.length) continue;
    for (const { edge, end } of j.arms) {
      if (scope.has(edge) || !edge.trim[end]) continue;
      add(edge, end, edge.trim[end], (x, z) => {
        let best = null;
        for (const t of moved) { const q = project(t.line, x, z); if (!best || q.dist < best.dist) best = { ...q, edge: t }; }
        return rise(best.edge, best.s);
      });
    }
  }
  for (const [edge, ends] of moves) {
    const { line } = edge, L = length(edge);
    const flat = ends.map((m) => Math.min(m?.flat ?? 0, L));
    // the two ends keep enough of a short road between them to get from one height to the other
    const at = ends.map((m, k) => { if (!m) return 0; const q = sample(line, k ? L - flat[k] : flat[k]); return m.by(q.x, q.z); });
    const room = Math.min(0.8 * L, Math.max(Math.min(L / 2, 4), Math.abs(at[1] - at[0]) / EASE_GRADE)), both = flat[0] + flat[1];
    if (both > L - room) for (const k of [0, 1]) flat[k] *= (L - room) / both;
    const far = ends.map((m, k) => { if (!m) return 0; const q = sample(line, k ? L - flat[k] : flat[k]); return m.by(q.x, q.z); });
    const change = new Float64Array(line.n);
    for (let i = 0; i < line.n; i++) {
      for (const k of [0, 1]) {
        if (!ends[k]) continue;
        const d = k ? L - line.s[i] : line.s[i];
        const run = Math.min(Math.max(EASE, (Math.abs(far[k]) * 1.5) / EASE_GRADE), Math.max(L - flat[0] - flat[1], 0.01));
        change[i] += d <= flat[k] + 1e-6 ? ends[k].by(line.x[i], line.z[i]) : far[k] * smooth((d - flat[k]) / run);
      }
    }
    for (let i = 0; i < line.n; i++) line.y[i] += change[i];
  }
}

// -- the roads ------------------------------------------------------------------------------

// Sets line.y of the highways, and of every two ribbons that lie on each other, after profile.mjs has given each edge
// its own height. junctions: as junctions.mjs made them; mouths: [{ j, edges: the through road }] from profile.mjs;
// crossings: [{ over, s, under, t }] and { over, s, floor }, where a bridge passes over a road or a path.
export function drivable(net, { junctions, mouths, crossings, ground, inLot }) {
  const near = segments(net);
  const scope = new Set(net.edges.filter(isHighway));
  const lies = new Map(net.edges.map((e) => [e, lyingOn(net, near, e, Array.from(e.line.s))]));
  for (const [e, list] of lies) {
    for (const { other, dy } of list) if (dy > 0.02) { scope.add(e); scope.add(other); }
  }
  // and the streets that meet a highway, so far along that what is asked of them there dies out
  for (const id of withinReach(net, [...scope].filter(isHighway), AROUND)) for (const { edge } of net.nodes.get(id).arms) scope.add(edge);
  // a bridge that is a little short of its room is solved with what passes under it
  const short = (c) => {
    if (!c.under) return false;
    const room = sample(c.over.line, c.s).y - sample(c.under.line, c.t).y;
    return room >= NEARLY && room < c.room - 0.1;
  };
  for (const c of crossings) if (short(c)) { scope.add(c.over); scope.add(c.under); }
  // and whatever lies on one of these or under it, level or not: moved alone, one of the two would leave a step
  const against = new Map();
  for (const [e, list] of lies) for (const { other } of list) for (const [a, b] of [[e, other], [other, e]]) (against.get(a) ?? against.set(a, new Set()).get(a)).add(b);
  for (const e of scope) for (const other of against.get(e) ?? []) scope.add(other); // a set's walk takes in what is added to it
  if (!scope.size) return { solved: 0 };

  // beyond the ground data the ground says nothing, so no rule of grade or curve is asked there
  const { minX = -Infinity, minZ = -Infinity, maxX = Infinity, maxZ = Infinity } = ground.bounds ?? {};
  const inside = (q) => q.x >= minX && q.x <= maxX && q.z >= minZ && q.z <= maxZ;
  // the unknowns: one height every SPACING m of an edge in scope, and one at each of its nodes
  const target = [], fixed = [], weight = [], ofNode = new Map(), ofEdge = new Map();
  const unknown = (y, w) => { target.push(y); weight.push(w); fixed.push(false); return target.length - 1; };
  for (const e of scope) {
    const at = stations(e), step = length(e) / (at.length - 1);
    const own = at.map((s, i) => {
      const y = sample(e.line, s).y, w = step / SPACING;
      if (i && i < at.length - 1) return unknown(y, w);
      const id = i ? e.b : e.a;
      if (!ofNode.has(id)) ofNode.set(id, unknown(y, w));
      return ofNode.get(id);
    });
    ofEdge.set(e, { at, v: own, was: at.map((s) => sample(e.line, s).y) });
  }
  // a height at any s of an edge: [[unknown, share], ...]
  const between = (e, s) => {
    const { at } = ofEdge.get(e);
    let lo = 0, hi = at.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (at[mid] <= s) lo = mid; else hi = mid - 1; }
    return [lo, Math.min(Math.max((s - at[lo]) / (at[lo + 1] - at[lo] || 1), 0), 1)];
  };
  const shares = (e, s) => { const [i, u] = between(e, s), { v } = ofEdge.get(e); return [[v[i], 1 - u], [v[i + 1], u]]; };

  const rows = [];
  // terms: [[unknown, coefficient]]; constant: what the roads out of scope add to the sum
  const row = (terms, lo, hi, w, constant = 0) => {
    const sum = new Map();
    for (const [v, c] of terms) sum.set(v, (sum.get(v) ?? 0) + c);
    rows.push({ v: [...sum.keys()], c: [...sum.values()], lo: lo - constant, hi: hi - constant, w });
  };

  // what may not move: what a junction holds, and the ground of a car park. A road out of scope that meets one in
  // scope is brought along afterwards.
  // and a road's dead end stays at the height it was given: nothing says what else it could be
  for (const [id, v] of ofNode) if (net.nodes.get(id).arms.length < 2) fixed[v] = true;
  const throughOf = new Map(mouths.map((m) => [m.j, m.edges]));
  for (const j of junctions.list) {
    const through = throughOf.get(j)?.filter((e) => scope.has(e));
    for (const { edge, end } of j.arms) {
      if (!scope.has(edge) || !edge.trim[end]) continue;
      const { at, v } = ofEdge.get(edge), L = length(edge);
      const followed = through?.length && !throughOf.get(j).includes(edge);
      at.forEach((s, i) => {
        if ((end ? L - s : s) > edge.trim[end] + 1e-6) return;
        if (!followed) {
          // a highway that runs on through a mouth is free there: the side road comes to it
          if (j.kind !== 'mouth' || throughOf.get(j)?.some((t) => !scope.has(t))) fixed[v[i]] = true;
          return;
        }
        const p = sample(edge.line, s);
        let best = null;
        for (const t of through) { const q = project(t.line, p.x, p.z); if (!best || q.dist < best.dist) best = { ...q, edge: t }; }
        const rise = p.y - sample(best.edge.line, best.s).y;
        row([[v[i], 1], ...shares(best.edge, best.s).map(([u, c]) => [u, -c])], rise, rise, W.level);
      });
    }
  }
  for (const e of scope) {
    const { at, v } = ofEdge.get(e);
    at.forEach((s, i) => { if (inLot(e, s)) fixed[v[i]] = true; });
  }

  // Where a street in scope goes on into one that is not, the node is not let down below the height it had, though it
  // may come up. Only the change to a street's curve is weighed, which costs a tilt nothing: a level asked for in one
  // place would else lever the far end metres into the ground.
  for (const [id, v] of ofNode) {
    const { arms } = net.nodes.get(id);
    if (arms.every((a) => scope.has(a.edge)) || arms.some((a) => scope.has(a.edge) && isHighway(a.edge))) continue;
    row([[v, 1]], target[v], Infinity, W.hold);
  }

  // one surface where ribbons lie on each other
  for (const e of scope) {
    for (const { s, other, s2 } of lies.get(e)) {
      if (!scope.has(other)) continue;
      row([...shares(e, s), ...shares(other, s2).map(([u, c]) => [u, -c])], 0, 0, W.level);
    }
  }

  // grade, and vertical curves
  const steepest = (e) => {
    const { at, was } = ofEdge.get(e);
    let g = GRADE.street;
    for (let i = 0; i + 1 < at.length; i++) if (at[i + 1] - at[i] > 0.01) g = Math.max(g, Math.abs(was[i + 1] - was[i]) / (at[i + 1] - at[i]));
    return g;
  };
  // the point `far` m along the road from s on edge e, over its end into the highway that goes straight on; `d` is how
  // far there was road
  const onward = (e, s, way, far) => {
    let d = 0;
    for (let hops = 0; hops < 20; hops++) {
      const left = way > 0 ? length(e) - s : s;
      if (left >= far - d) { const q = sample(e.line, s + way * (far - d)); return { x: q.x, z: q.z, d: far }; }
      d += left;
      const end = sample(e.line, way > 0 ? length(e) : 0), tx = way * end.tx, tz = way * end.tz, here = { x: end.x, z: end.z, d };
      let next = null, best = 0.85;
      for (const a of net.nodes.get(way > 0 ? e.b : e.a).arms) {
        if (a.edge === e || !isHighway(a.edge) || a.edge.flags & FLAG.LINK) continue;
        const q = sample(a.edge.line, a.end ? length(a.edge) : 0), dot = (a.end ? -1 : 1) * (q.tx * tx + q.tz * tz);
        if (dot > best) { best = dot; next = a; }
      }
      if (!next) return here;
      e = next.edge; way = next.end ? -1 : 1; s = next.end ? length(e) : 0;
    }
    return { x: sample(e.line, s).x, z: sample(e.line, s).z, d };
  };
  // what a highway may climb: its limit, or a little more than the land itself climbs over a long way (a mountain road).
  // Held to less than the land climbs, it would drift away from it all along.
  const climbs = (e, s) => {
    if (e.flags & FLAG.LINK || isDeck(e)) return gradeOf(e);
    // as far each way as there is road and ground data: beyond it the grid repeats its edge, which is no land at all
    const reach = (way) => {
      let q = onward(e, s, way, LONG / 2);
      if (inside(q)) return q;
      for (let lo = 0, hi = LONG / 2; hi - lo > 1;) {
        const mid = (lo + hi) / 2, p = onward(e, s, way, mid);
        if (inside(p)) { lo = mid; q = p; } else hi = mid;
      }
      return inside(q) ? q : onward(e, s, way, 0);
    };
    const p = reach(-1), q = reach(1);
    if (p.d + q.d < LONG / 2) return gradeOf(e);
    return Math.min(Math.max(gradeOf(e), Math.abs(ground.at(q.x, q.z) - ground.at(p.x, p.z)) / (p.d + q.d) + SPARE), STEEP_LAND);
  };
  const curve = (e, p, q, r, d1, d2, was) => {
    if (!(d1 > 0.5) || !(d2 > 0.5)) return;
    const k = SPACING, terms = [[p, k / d1], [q, -k / d1 - k / d2], [r, k / d2]];
    if (isHighway(e)) {
      const most = (k * (d1 + d2)) / 2 / radiusOf(e);
      row(terms, -most, most, W.curve);
      row(terms, 0, 0, W.smooth);
    } else {
      // a street keeps its own shape: only the change to it has to come on gently
      const had = (k / d1) * was[0] - (k / d1 + k / d2) * was[1] + (k / d2) * was[2];
      row(terms, had, had, W.ease);
    }
  };
  for (const e of scope) {
    const { at, v, was } = ofEdge.get(e), street = isHighway(e) ? 0 : steepest(e);
    for (let i = 0; i + 1 < v.length; i++) {
      const d = at[i + 1] - at[i], G = street || climbs(e, at[i] + d / 2);
      // a highway a little inside its limit, since the rule is a soft one; a street may stay as steep as it is
      const most = (street ? G : 0.97 * G) * d + (street ? 1e-6 : 0);
      if (inside(sample(e.line, at[i])) && inside(sample(e.line, at[i + 1]))) row([[v[i + 1], 1], [v[i], -1]], -most, most, W.grade);
    }
    for (let i = 1; i + 1 < v.length; i++) if (inside(sample(e.line, at[i]))) curve(e, v[i - 1], v[i], v[i + 1], at[i] - at[i - 1], at[i + 1] - at[i], [was[i - 1], was[i], was[i + 1]]);
  }
  // the curves carry on over a node into the road that goes straight on
  for (const [id, mid] of ofNode) {
    const arms = net.nodes.get(id).arms.filter((a) => scope.has(a.edge));
    const beside = (a) => { const { at, v, was } = ofEdge.get(a.edge), i = a.end ? v.length - 2 : 1; return { v: v[i], was: was[i], d: Math.abs(at[i] - at[a.end ? v.length - 1 : 0]) }; };
    const heading = (a) => { const q = sample(a.edge.line, a.end ? length(a.edge) : 0), out = a.end ? -1 : 1; return [out * q.tx, out * q.tz]; };
    for (let i = 0; i < arms.length; i++) {
      for (let k = i + 1; k < arms.length; k++) {
        const [ax, az] = heading(arms[i]), [bx, bz] = heading(arms[k]);
        if (ax * bx + az * bz > -0.85) continue;
        const e = isHighway(arms[i].edge) ? arms[i].edge : arms[k].edge;
        const p = beside(arms[i]), r = beside(arms[k]);
        curve(e, p.v, mid, r.v, p.d, r.d, [p.was, target[mid], r.was]);
      }
    }
  }

  // room under every bridge: what there was is kept, up to what is asked
  for (const c of crossings) {
    const inOver = scope.has(c.over), inUnder = c.under && scope.has(c.under);
    if (!inOver && !inUnder) continue;
    const top = sample(c.over.line, c.s).y, floor = c.under ? sample(c.under.line, c.t).y : c.floor;
    if (top - floor < UNDER_MIN) continue;
    // what is nearly enough is made enough; a bridge far short of it stands as profile.mjs and the overrides left it
    const need = top - floor >= NEARLY ? c.room : Math.min(top - floor, c.room);
    const terms = inOver ? shares(c.over, c.s) : [];
    if (inUnder) terms.push(...shares(c.under, c.t).map(([u, k]) => [u, -k]));
    row(terms, need, Infinity, W.clear, (inOver ? 0 : top) - (inUnder ? 0 : floor));
  }

  // a highway is banked up only so far
  for (const e of scope) {
    if (!isHighway(e) || isDeck(e)) continue;
    const { at, v, was } = ofEdge.get(e);
    at.forEach((s, i) => { const q = sample(e.line, s); if (inside(q)) row([[v[i], 1]], -Infinity, Math.max(was[i], ground.at(q.x, q.z) + HIGHWAY_RAISE), W.raise); });
  }

  // the fixed ones leave the unknowns and join the bounds
  const place = new Int32Array(target.length).fill(-1), free = [];
  for (let i = 0; i < target.length; i++) if (!fixed[i]) { place[i] = free.length; free.push(i); }
  const held = [];
  for (const r of rows) {
    const v = [], c = [];
    let constant = 0;
    r.v.forEach((u, i) => { if (fixed[u]) constant += r.c[i] * target[u]; else if (r.c[i]) { v.push(place[u]); c.push(r.c[i]); } });
    if (v.length) held.push({ v, c, lo: r.lo - constant, hi: r.hi - constant, w: r.w });
  }
  const found = solve(free.map((i) => target[i]), free.map((i) => weight[i]), held);
  const y = Float64Array.from(target);
  free.forEach((i, k) => { y[i] = found[k]; });

  const before = new Map([...scope].map((e) => [e, Float64Array.from(e.line.y)]));
  // a highway takes the new heights as they are; a street takes the change, so that it keeps its own small shapes
  for (const e of scope) {
    const { v } = ofEdge.get(e), line = e.line;
    for (let i = 0; i < line.n; i++) {
      const [k, u] = between(e, line.s[i]);
      line.y[i] = y[v[k]] * (1 - u) + y[v[k + 1]] * u;
    }
  }
  bringAlong(net, scope, before, throughOf);
  return { solved: free.length };
}
