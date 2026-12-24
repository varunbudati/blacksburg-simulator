// profile.mjs: the heights of roads, junctions and bridges. Bake only.
//
// A road follows the smoothed ground. Every end of an edge is pinned to what it meets (a node, a junction's plane, the
// road it joins, a bridge's abutment) and the difference fades out along the edge, so no two surfaces that touch can
// disagree. Junction polygons take their heights from the roads that touch them.
import { CLASSES, FLAG, offsetPoint, project, sample } from '../../../src/shared/road.js';
import { drivable, lyingOn, segments } from './grade.mjs';

const STEP = 2, SIGMA = 6;          // m: the ground is sampled and smoothed so
const BLEND = 14;                   // m, from a pinned end back to the road's own profile
const BETWEEN = 4;                  // m kept free for the change between two pinned ends of a short edge
const RAMP_SHARE = 0.8;             // of an edge, the most that change may take where the ends are far apart in height
const PLANE_MAX = 0.08, GRADE_MAX = 0.22;
const PLANE_AT = 4;                 // m beyond the trim, where a junction's plane looks for an arm's height
const DISC = 9;                     // m, a turning circle
const ABUT_BACK = 4;                // m back along the approach
const DECK = 1.0;                   // m, a deck's thickness
const CLEAR = { road: 4.5, path: 2.4 };
const RAMP = 20;                    // m, the ramps of a raised deck and of a lowered road
const LOT_EASE = 6;                 // m
const GIVE = 3;                     // m, the furthest the grade clamp takes a drive or a service road from the profile it had
const GIVES = CLASSES.indexOf('service');
// Two roads whose paved sides come this near, and whose heights this near, lie against each other.
const BESIDE_GAP = 1, BESIDE_LEVEL = 1.5, BESIDE_CELL = 8;
const PIER = { every: 20, high: 2.5, half: 0.45, free: 1, path: 0.9 };
const ON_MOUTH = 0.25, ON_ROAD = 0.2; // m, how near a polygon's vertex lies to what it takes its height from
const CARRIED = 30;                 // m, the longest piece that is taken for part of a bridge beside it
const AHEAD = 45;                   // m, how far a through road is followed past its nodes

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
// 1 at t <= 0, 0 at t >= 1, level at both
const fade = (t) => { const u = clamp(t, 0, 1); return 1 - u * u * (3 - 2 * u); };
const isDeck = (e) => (e.flags & FLAG.BRIDGE) !== 0;
const length = (e) => e.line.s[e.line.n - 1];
const other = (e, end) => (end ? e.a : e.b);
const nodeOf = (e, end) => (end ? e.b : e.a);
const yAt = (e, s) => sample(e.line, s).y;
// s of a place `d` metres from an end of the edge
const fromEnd = (e, end, d) => (end ? length(e) - clamp(d, 0, length(e)) : clamp(d, 0, length(e)));

// Gaussian smoothing of evenly spaced samples. The ends are extended by point reflection, again and again if the list
// is shorter than the kernel, so a steady slope stays what it is and both ends keep their height.
function smooth(v, sigma) {
  const n = v.length - 1, k = Math.ceil(3 * sigma);
  const get = (i) => (i < 0 ? 2 * v[0] - get(-i) : i > n ? 2 * v[n] - get(2 * n - i) : v[i]);
  const w = [];
  for (let d = -k; d <= k; d++) w.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const total = w.reduce((a, b) => a + b, 0);
  return v.map((_, i) => w.reduce((sum, wd, j) => sum + wd * get(i + j - k), 0) / total);
}

// The smoothed ground under an edge, as a height per vertex of its line.
function ownProfile(edge, grid) {
  const L = length(edge), n = Math.max(1, Math.ceil(L / STEP)), ds = L / n || 1;
  const raw = [];
  for (let i = 0; i <= n; i++) { const q = sample(edge.line, i * ds); raw.push(grid.at(q.x, q.z)); }
  const v = edge.flags & FLAG.PASSAGE ? raw.map((_, i) => raw[0] + ((raw[n] - raw[0]) * i) / n) : smooth(raw, SIGMA / ds);
  return Array.from(edge.line.s, (s) => {
    const f = clamp((s - edge.line.s[0]) / ds, 0, n), i = Math.min(Math.floor(f), n - 1);
    return v[i] + (v[i + 1] - v[i]) * (f - i);
  });
}

// -- along the roads ------------------------------------------------------------------------

// How far every node within `reach` is from the seeds, going along roads that are not decks.
function distances(net, seeds, reach) {
  const dist = new Map(seeds), open = new Set(dist.keys());
  while (open.size) {
    let at, best = Infinity;
    for (const id of open) if (dist.get(id) < best) { best = dist.get(id); at = id; }
    open.delete(at);
    if (best >= reach) continue;
    for (const { edge, end } of net.nodes.get(at)?.arms ?? []) {
      if (isDeck(edge)) continue;
      const next = other(edge, end), d = best + length(edge);
      if (d < (dist.get(next) ?? Infinity)) { dist.set(next, d); open.add(next); }
    }
  }
  return dist;
}

// A height change of `amount` within `flat` metres of its seeds, faded out over RAMP beyond. Seeds are nodes, or one
// point (edge, s).
function ramp(net, amount, { nodes = [], edge = null, s = 0, flat = 0 }) {
  const seeds = edge ? [[edge.a, s], [edge.b, length(edge) - s]] : nodes.map((id) => [id, 0]);
  const dist = distances(net, seeds, flat + RAMP);
  const at = (d) => (d < flat + RAMP ? amount * fade((d - flat) / RAMP) : 0);
  return {
    node: (id) => at(dist.get(id) ?? Infinity),
    along: (e, t) => at(Math.min((dist.get(e.a) ?? Infinity) + t, (dist.get(e.b) ?? Infinity) + length(e) - t, e === edge ? Math.abs(t - s) : Infinity)),
  };
}

// -- bridges --------------------------------------------------------------------------------

// Decks that share nodes are one bridge.
function bridgeChains(net) {
  const left = new Set(net.edges.filter(isDeck)), chains = [];
  for (const first of left) {
    left.delete(first);
    const edges = [first];
    for (let k = 0; k < edges.length; k++) {
      for (const id of [edges[k].a, edges[k].b]) {
        for (const { edge } of net.nodes.get(id).arms) if (left.delete(edge)) edges.push(edge);
      }
    }
    chains.push({ edges, nodes: [...new Set(edges.flatMap((e) => [e.a, e.b]))], abutments: [] });
  }
  return chains;
}

// The height of every node of a bridge: at an abutment the higher of the ground at the node and a little way back along
// each approach; in between, straight along the deck (each free node the mean of its neighbours, weighted by 1/length).
function deckHeights(net, chain, grid, height) {
  const free = [];
  for (const id of chain.nodes) {
    const node = net.nodes.get(id), approaches = node.arms.filter((a) => !isDeck(a.edge));
    const decks = node.arms.filter((a) => isDeck(a.edge));
    if (!approaches.length && decks.length > 1) { free.push(id); continue; }
    let h = grid.at(node.x, node.z);
    for (const { edge, end } of approaches) {
      const q = sample(edge.line, fromEnd(edge, end, ABUT_BACK));
      h = Math.max(h, grid.at(q.x, q.z));
    }
    height.set(id, h);
    chain.abutments.push(id);
  }
  for (let round = 0, moved = 1; round < 10000 && moved > 1e-5; round++) {
    moved = 0;
    for (const id of free) {
      let sum = 0, weight = 0;
      for (const { edge, end } of net.nodes.get(id).arms) {
        const w = 1 / Math.max(length(edge), 0.1);
        sum += w * height.get(other(edge, end));
        weight += w;
      }
      const h = sum / weight;
      moved = Math.max(moved, Math.abs(h - height.get(id)));
      height.set(id, h);
    }
  }
}

function boxOf(xs, zs, pad) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < xs.length; i++) { x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i]); z0 = Math.min(z0, zs[i]); z1 = Math.max(z1, zs[i]); }
  return [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
}
const touches = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

// Where two polylines {x, z} cross in plan: the point, s along each and the sine of the angle between them.
function crossings(P, Q) {
  const out = [];
  for (let i = 0; i + 1 < P.x.length; i++) {
    const ax = P.x[i], az = P.z[i], ux = P.x[i + 1] - ax, uz = P.z[i + 1] - az, lu = Math.hypot(ux, uz);
    for (let k = 0; k + 1 < Q.x.length; k++) {
      const vx = Q.x[k + 1] - Q.x[k], vz = Q.z[k + 1] - Q.z[k], den = ux * vz - uz * vx;
      if (Math.abs(den) < 1e-9) continue;
      const wx = Q.x[k] - ax, wz = Q.z[k] - az;
      const t = (wx * vz - wz * vx) / den, u = (wx * uz - wz * ux) / den;
      // half open, so a crossing through a shared vertex counts once
      if (t < 0 || u < 0 || t > 1 || u > 1 || (t === 1 && i + 2 < P.x.length) || (u === 1 && k + 2 < Q.x.length)) continue;
      const lv = Math.hypot(vx, vz);
      out.push({ x: ax + ux * t, z: az + uz * t, s: P.s[i] + lu * t, t: Q.s ? Q.s[k] + lv * u : 0, sin: Math.abs(den) / (lu * lv) });
    }
  }
  return out;
}

// What passes under each deck in plan: roads (and decks of a lower layer) and paths.
function underneath(net) {
  const paths = (net.paths ?? []).map((p) => {
    const x = p.pts.filter((_, i) => i % 2 === 0), z = p.pts.filter((_, i) => i % 2 === 1);
    return { x, z, box: boxOf(x, z, 0) };
  });
  const boxes = net.edges.map((e) => boxOf(e.line.x, e.line.z, 0));
  const out = new Map();
  for (const deck of net.edges.filter(isDeck)) {
    const near = boxOf(deck.line.x, deck.line.z, 8);
    const roads = net.edges.filter((e) => e !== deck && touches(near, boxes[e.id]) && (!isDeck(e) || e.layer < deck.layer));
    out.set(deck, { roads, paths: paths.filter((p) => touches(near, p.box)) });
  }
  return out;
}

// The crossings of a deck with a road below it, leaving out where the two meet at a node they share.
function under(net, deck, road) {
  const shared = [road.a, road.b].filter((id) => id === deck.a || id === deck.b).map((id) => net.nodes.get(id));
  return crossings(deck.line, road.line).filter((c) => !shared.some((n) => Math.hypot(c.x - n.x, c.z - n.z) < 1));
}

// -- where roads meet -----------------------------------------------------------------------

// The edges a mouth's through road runs on: its arms here, and what carries on from them.
function throughRoad(net, arms) {
  const found = new Set(arms.map((a) => a.edge));
  const walk = (edge, end, left) => {
    if (left <= 0) return;
    const q = sample(edge.line, end ? length(edge) : 0), sign = end ? 1 : -1;
    for (const a of net.nodes.get(nodeOf(edge, end))?.arms ?? []) {
      if (found.has(a.edge)) continue;
      const p = sample(a.edge.line, a.end ? length(a.edge) : 0), out = a.end ? -1 : 1;
      if (sign * out * (q.tx * p.tx + q.tz * p.tz) < 0.82) continue; // turns off by more than 35 degrees
      found.add(a.edge);
      walk(a.edge, 1 - a.end, left - length(a.edge));
    }
  };
  for (const { edge, end } of arms) walk(edge, 1 - end, AHEAD - length(edge));
  return [...found];
}

// The nearest of some edges to a point: the edge, s and off, and whether the point is within its paved width.
function nearest(edges, x, z) {
  let best = null;
  for (const edge of edges) {
    const p = project(edge.line, x, z);
    if (best && p.dist >= best.dist) continue;
    best = { edge, ...p };
  }
  if (best) { const q = sample(best.edge.line, best.s); best.half = best.off > 0 ? q.hr : q.hl; }
  return best;
}

// The plane of an area junction: through the mean height of its nodes, tilted to fit what each arm has a little way out.
function junctionPlane(net, j, height) {
  const nodes = j.nodes.map((id) => net.nodes.get(id));
  const mean = (f) => nodes.reduce((sum, n) => sum + f(n), 0) / nodes.length;
  const cx = mean((n) => n.x), cz = mean((n) => n.z), y = mean((n) => height.get(n.id));
  // the small constant leaves the tilt across a single arm at nothing
  let sxx = 1e-3, sxz = 0, szz = 1e-3, sxy = 0, szy = 0;
  for (const { edge, end } of j.arms) {
    const q = sample(edge.line, fromEnd(edge, end, edge.trim[end] + PLANE_AT));
    const dx = q.x - cx, dz = q.z - cz, dy = q.y - y;
    sxx += dx * dx; sxz += dx * dz; szz += dz * dz; sxy += dx * dy; szy += dz * dy;
  }
  const det = sxx * szz - sxz * sxz;
  let a = (sxy * szz - szy * sxz) / det, b = (szy * sxx - sxy * sxz) / det;
  const slope = Math.hypot(a, b);
  if (slope > PLANE_MAX) { a *= PLANE_MAX / slope; b *= PLANE_MAX / slope; }
  return (x, z) => y + a * (x - cx) + b * (z - cz);
}

// Pins both ends of every road: for the first `flat` metres from an end it has the height `target(x, z)`, and beyond that
// the difference fades out. Done mouth by mouth, the bigger through road first, since a side road reads its height.
function pinEnds(net, junctions, height) {
  const ends = new Map(net.edges.map((e) => [e, [0, 1].map((end) => ({ flat: 0, target: () => height.get(nodeOf(e, end)) }))]));
  const planes = new Map(), inner = new Map(), mouths = [];
  for (const j of junctions.list) {
    if (j.kind === 'area') {
      const plane = junctionPlane(net, j, height);
      planes.set(j, plane);
      for (const { edge, end } of j.arms) {
        // a turning circle's disc reaches past its node
        const flat = j.arms.length === 1 ? Math.max(edge.trim[end], DISC) : edge.trim[end];
        ends.get(edge)[end] = { flat, target: plane };
      }
      // a short road between two nodes of one junction lies on its plane
      const own = new Set(j.arms.map((a) => a.edge)), ids = new Set(j.nodes);
      for (const e of net.edges) if (!own.has(e) && ids.has(e.a) && ids.has(e.b)) inner.set(e, plane);
    } else if (j.kind === 'mouth') {
      const through = j.arms.filter((a) => a.edge.trim[a.end] === 0);
      if (through.length) mouths.push({ j, through, edges: throughRoad(net, through) });
    }
  }
  const pin = (edge, which) => {
    const L = length(edge), line = edge.line;
    if (inner.has(edge)) {
      for (let i = 0; i < line.n; i++) line.y[i] = inner.get(edge)(line.x[i], line.z[i]);
      return;
    }
    const pins = ends.get(edge).map((p) => ({ ...p, flat: Math.min(p.flat, L) }));
    // the two ends keep enough of a short road between them to get from one height to the other
    const [h0, h1] = pins.map(({ flat, target }, end) => { const q = sample(line, fromEnd(edge, end, flat)); return target(q.x, q.z); });
    const room = Math.max(Math.min(L / 2, BETWEEN), Math.min(RAMP_SHARE * L, Math.abs(h1 - h0) / GRADE_MAX));
    const both = pins[0].flat + pins[1].flat;
    if (both > L - room) for (const p of pins) p.flat *= (L - room) / both;
    held.set(edge, [pins[0].flat, pins[1].flat]);
    const blend = clamp(L - pins[0].flat - pins[1].flat, 0.01, BLEND);
    for (const end of which) {
      const { flat, target } = pins[end], at = fromEnd(edge, end, flat), q = sample(line, at);
      const delta = target(q.x, q.z) - q.y;
      for (let i = 0; i < line.n; i++) {
        const d = end ? L - line.s[i] : line.s[i];
        if (d > flat) line.y[i] += delta * fade((d - flat) / blend);
      }
      for (let i = 0; i < line.n; i++) if ((end ? L - line.s[i] : line.s[i]) <= flat) line.y[i] = target(line.x[i], line.z[i]);
    }
  };
  const held = new Map(), minor = new Set();
  const big = (m) => Math.min(...m.through.map((a) => a.edge.cls));
  mouths.sort((a, b) => big(a) - big(b) || a.j.id - b.j.id);
  for (const { j, edges } of mouths) {
    for (const { edge, end } of j.arms) {
      const trim = edge.trim[end];
      if (trim === 0 || isDeck(edge)) continue;
      // up to its mouth it lies on the through road: a slip lane runs beside it for a long way
      ends.get(edge)[end] = { flat: trim, target: (x, z) => { const n = nearest(edges, x, z); return yAt(n.edge, n.s); } };
      minor.add(`${edge.id}:${end}`);
    }
  }
  // first every end that depends on no other road, then the side roads
  for (const e of net.edges) if (!isDeck(e)) pin(e, [0, 1].filter((end) => !minor.has(`${e.id}:${end}`)));
  for (const { j } of mouths) for (const { edge, end } of j.arms) if (minor.has(`${edge.id}:${end}`)) pin(edge, [end]);
  return { planes, mouths, held };
}

// Between the pinned ends no vertex leaves the cone of 22 % from either, or from the one before. The pinned parts stay
// as they are, so that they still meet what they are pinned to. A drive up a hill can be steeper than that, and there the
// clamp gives way, since a deep trench is further from the truth; a street that steep is a fault of the ground data.
// Returns whether the road is steeper than 22 %.
function limitGrade(edge, [f0, f1] = [0, 0]) {
  const { y, s, n } = edge.line, L = s[n - 1] - s[0];
  let i0 = 0, i1 = n - 1;
  while (i0 + 1 < n && s[i0 + 1] - s[0] <= f0 + 1e-6) i0++;
  while (i1 - 1 > i0 && s[n - 1] - s[i1 - 1] <= f1 + 1e-6) i1--;
  if (!(L > 0) || !(s[i1] > s[i0])) return false;
  const rise = Math.abs(y[i1] - y[i0]) / (s[i1] - s[i0]);
  const coned = (G) => {
    const out = Float64Array.from(y);
    for (let i = i0 + 1; i < i1; i++) {
      const a = G * (s[i] - s[i0]), b = G * (s[i1] - s[i]), c = G * (s[i] - s[i - 1]);
      out[i] = Math.min(Math.max(out[i], out[i0] - a, out[i1] - b, out[i - 1] - c), out[i0] + a, out[i1] + b, out[i - 1] + c);
    }
    return out;
  };
  const most = (out) => out.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
  let G = Math.max(GRADE_MAX, rise), out = coned(G);
  // the grade is raised, for the whole road, until no vertex has to go further than GIVE: a cap on the vertex would leave
  // a step beside the pinned ends
  if (edge.cls >= GIVES && most(out) > GIVE) {
    let low = G, high = 4;
    for (let k = 0; k < 20; k++) {
      const mid = (low + high) / 2;
      if (most(coned(mid)) > GIVE) low = mid; else high = mid;
    }
    G = high; out = coned(G);
  }
  const changed = G > GRADE_MAX + 1e-6 || most(out) > 0.005;
  for (let i = i0 + 1; i < i1; i++) y[i] = out[i];
  return changed;
}

// Two carriageways that lie against each other, at a fork or a merge or side by side, have one height there: the lesser
// road takes the greater's and eases back to its own. Without this a wheel or a foot meets a wall between them.
function besideEachOther(net) {
  const order = net.edges.filter((e) => !isDeck(e)).sort((a, b) => a.cls - b.cls || (a.flags & FLAG.LINK) - (b.flags & FLAG.LINK) || length(b) - length(a) || a.id - b.id);
  const cells = new Map(); // the vertices of the roads that have their heights: [edge, index]
  const cell = (i, k) => `${i},${k}`;
  for (const e of order) {
    const { x, z, y, s, hl, hr, n } = e.line, L = length(e);
    const known = [], [from, to] = [e.trim[0], L - e.trim[1]]; // within its trims a road is its junction's
    for (let i = 0; i < n; i++) {
      if (s[i] < from || s[i] > to || inLot(e, s[i])) continue;
      const ci = Math.floor(x[i] / BESIDE_CELL), ck = Math.floor(z[i] / BESIDE_CELL), half = Math.max(hl[i], hr[i]);
      let best = BESIDE_GAP, target = null;
      for (let a = ci - 2; a <= ci + 2; a++) {
        for (let b = ck - 2; b <= ck + 2; b++) {
          for (const [o, k] of cells.get(cell(a, b)) ?? []) {
            if (o.layer !== e.layer) continue;
            const l = o.line;
            for (const j of [k - 1, k]) {
              if (j < 0 || j + 1 >= l.n) continue;
              const dx = l.x[j + 1] - l.x[j], dz = l.z[j + 1] - l.z[j], t = clamp(((x[i] - l.x[j]) * dx + (z[i] - l.z[j]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
              const gap = Math.hypot(x[i] - l.x[j] - dx * t, z[i] - l.z[j] - dz * t) - half - Math.max(l.hl[j], l.hr[j]);
              const there = l.y[j] + (l.y[j + 1] - l.y[j]) * t;
              if (gap < best && Math.abs(there - y[i]) < BESIDE_LEVEL) { best = gap; target = there; }
            }
          }
        }
      }
      if (target !== null) known.push([s[i], target - y[i]]);
    }
    if (known.length) {
      // an end keeps its junction's height, or the height of its node, which other roads share
      const free = [e.a, e.b].map((id, end) => (!e.trim[end] && net.nodes.get(id).arms.length < 2 ? 1 : 0));
      let k = 0;
      for (let i = 0; i < n; i++) {
        while (k < known.length && known[k][0] < s[i]) k++;
        let sum = 0, weight = 0, most = 0;
        for (const found of [known[k - 1], known[k]]) {
          if (!found) continue;
          const w = fade(Math.abs(found[0] - s[i]) / BLEND);
          sum += w * w * found[1]; weight += w * w; most = Math.max(most, w);
        }
        if (!weight) continue;
        const atEnd = clamp(Math.min(free[0] || (s[i] - from) / BETWEEN, free[1] || (to - s[i]) / BETWEEN), 0, 1);
        y[i] += (sum / weight) * most * atEnd;
      }
      limitGrade(e, e.trim);
    }
    for (let i = 0; i < n; i++) {
      const key = cell(Math.floor(x[i] / BESIDE_CELL), Math.floor(z[i] / BESIDE_CELL));
      (cells.get(key) ?? cells.set(key, []).get(key)).push([e, i]);
    }
  }
}

// Inside a car park the road is the ground; outside it comes down to it over the last few metres.
function easeIntoLots(edge, grid) {
  if (!edge.lot?.length) return;
  const { x, z, y, s, n } = edge.line;
  for (let i = 0; i < n; i++) {
    const d = Math.min(...edge.lot.map(([a, b]) => Math.max(a - s[i], s[i] - b, 0)));
    const ground = grid.at(x[i], z[i]);
    if (d < LOT_EASE) y[i] += (ground - y[i]) * fade(d / LOT_EASE);
  }
}

const inLot = (edge, s) => (edge.lot ?? []).some(([a, b]) => s >= a - 0.1 && s <= b + 0.1);

// A polygon's vertices take the height of what they touch: the end of an arm, or the through road. Between those,
// along the ring, the difference to the junction's plane (or to nothing) changes evenly.
function polygonHeights(poly, arms, through, base) {
  const n = poly.p.length / 2, known = new Array(n).fill(null);
  const mouths = arms.filter((a) => a.edge.trim[a.end] > 0).flatMap(({ edge, end }) => {
    const q = sample(edge.line, fromEnd(edge, end, edge.trim[end]));
    return [-q.hl, q.hr].map((off) => ({ at: offsetPoint(q, off), y: q.y }));
  });
  for (let v = 0; v < n; v++) {
    const x = poly.p[2 * v], z = poly.p[2 * v + 1];
    let best = ON_MOUTH;
    for (const m of mouths) {
      const d = Math.hypot(x - m.at[0], z - m.at[1]);
      if (d < best) { best = d; known[v] = m.y - base(x, z); }
    }
    if (known[v] !== null || !through.length) continue;
    const near = nearest(through, x, z);
    if (near.dist <= near.half + ON_ROAD) known[v] = yAt(near.edge, near.s) - base(x, z);
  }
  if (known.every((k) => k === null)) {
    // a disc that touches no arm's end: as high as its arm is at the node
    const { edge, end } = arms[0], q = sample(edge.line, fromEnd(edge, end, 0));
    known[0] = q.y - base(q.x, q.z);
  }
  const step = (v) => { const w = (v + 1) % n; return Math.hypot(poly.p[2 * w] - poly.p[2 * v], poly.p[2 * w + 1] - poly.p[2 * v + 1]); };
  for (let v = 0; v < n; v++) {
    const x = poly.p[2 * v], z = poly.p[2 * v + 1];
    let extra = known[v];
    if (extra === null) {
      let back = v, behind = 0, fore = v, ahead = 0;
      do { back = (back + n - 1) % n; behind += step(back); } while (known[back] === null);
      do { ahead += step(fore); fore = (fore + 1) % n; } while (known[fore] === null);
      extra = known[back] + ((known[fore] - known[back]) * behind) / (behind + ahead || 1);
    }
    poly.y[v] = base(x, z) + extra;
  }
}

// Every place where a bridge passes over a road or a path, with the room it has to keep there (deck top to what is under).
function crossingsOf(net, below, chains, grid) {
  const out = [];
  for (const [deck, { roads, paths }] of below) {
    for (const road of roads) {
      for (const c of under(net, deck, road)) out.push({ over: deck, s: c.s, under: road, t: c.t, room: DECK + CLEAR.road });
      // and where only the paved widths lie over each other, as they do for a long way at a shallow crossing
      for (const s of deck.line.s) {
        const q = sample(deck.line, s), p = nearest([road], q.x, q.z);
        if (p.s > 0.1 && p.s < length(road) - 0.1 && p.dist < p.half + Math.max(q.hl, q.hr)) out.push({ over: deck, s, under: road, t: p.s, room: DECK + CLEAR.road });
      }
    }
    // a path that crosses right at an abutment goes across the road there, not under it
    const abutments = [deck.a, deck.b].filter((id) => chains.some((chain) => chain.abutments.includes(id))).map((id) => net.nodes.get(id));
    for (const path of paths) {
      for (const c of crossings(deck.line, path)) {
        if (abutments.some((n) => Math.hypot(c.x - n.x, c.z - n.z) < 2)) continue;
        out.push({ over: deck, s: c.s, floor: grid.at(c.x, c.z), room: DECK + CLEAR.path });
      }
    }
  }
  return out;
}

// A short piece of road the map does not tag as a bridge, but which starts on one, lies against a bridge all along and
// has the ground fall away under it, is part of that bridge: the two are one structure, a ramp parting from a road on it.
function carriedByDecks(net, grid) {
  const near = segments(net);
  for (const e of net.edges) {
    if (isDeck(e) || length(e) > CARRIED) continue;
    const ends = [e.a, e.b].map((id) => net.nodes.get(id));
    if (!ends.some((n) => n.arms.some((a) => a.edge !== e && isDeck(a.edge)))) continue;
    const at = [0.25, 0.5, 0.75].map((f) => f * length(e));
    const lies = new Map();
    for (const { s, other } of lyingOn(net, near, e, at)) if (isDeck(other)) lies.set(s, other);
    if (lies.size < at.length) continue;
    const ground = [0, ...at, length(e)].map((s) => { const q = sample(e.line, s); return grid.at(q.x, q.z); });
    if (Math.max(...ground) - Math.min(...ground) <= PIER.high) continue;
    e.flags |= FLAG.BRIDGE;
    e.layer = Math.max(...[...lies.values()].map((d) => d.layer));
  }
}

// -- all of it ------------------------------------------------------------------------------

function piers(edge, below, grid) {
  const L = length(edge), count = Math.round(L / PIER.every);
  const out = [];
  for (let k = 0; k < count; k++) {
    const s = ((k + 0.5) * L) / count, q = sample(edge.line, s);
    if (q.y - grid.at(q.x, q.z) <= PIER.high) continue;
    const reach = PIER.half + PIER.free;
    const onRoad = below.roads.some((r) => { const n = nearest([r], q.x, q.z); return yAt(r, n.s) < q.y - 1 && n.dist < n.half + reach; });
    const onPath = below.paths.some((p) => p.x.slice(1).some((bx, i) => {
      const ax = p.x[i], az = p.z[i], dx = bx - ax, dz = p.z[i + 1] - az;
      const t = clamp(((q.x - ax) * dx + (q.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(q.x - ax - dx * t, q.z - az - dz * t) < PIER.path + reach;
    }));
    if (!onRoad && !onPath) out.push(s);
  }
  return out;
}

// Sets the y of every line and polygon and the piers of bridges -> { clearance: [{ way, under, clear }], clamped }
export function profiles(net, junctions, grid, overrides) {
  const named = (e) => overrides?.ways?.[`w${e.way}`];
  for (const e of net.edges) if (named(e)?.atGrade) e.flags &= ~FLAG.BRIDGE;

  const height = new Map([...net.nodes.values()].map((n) => [n.id, grid.at(n.x, n.z)]));
  carriedByDecks(net, grid);
  const chains = bridgeChains(net);
  for (const chain of chains) deckHeights(net, chain, grid, height);

  // the overrides that move a deck or the road under it, as height changes that run along the roads
  const below = underneath(net);
  const lifts = [], dips = [];
  for (const chain of chains) {
    const lift = Math.max(0, ...chain.edges.map((e) => named(e)?.lift ?? 0));
    if (lift) lifts.push(ramp(net, lift, { nodes: chain.nodes }));
  }
  for (const [deck, { roads }] of below) {
    const depth = named(deck)?.dipBelow;
    if (!depth) continue;
    for (const road of roads) {
      if (isDeck(road)) continue;
      for (const c of under(net, deck, road)) {
        // level for as long as the deck is over it
        const q = sample(deck.line, c.s);
        dips.push(ramp(net, depth, { edge: road, s: c.t, flat: (q.hl + q.hr) / 2 / Math.max(c.sin, 0.3) }));
      }
    }
  }
  const moved = (f) => Math.max(0, ...lifts.map(f)) - Math.max(0, ...dips.map(f));

  for (const e of net.edges) {
    const line = e.line;
    if (isDeck(e)) {
      const ha = height.get(e.a) + moved((r) => r.node(e.a)), hb = height.get(e.b) + moved((r) => r.node(e.b));
      for (let i = 0; i < line.n; i++) line.y[i] = ha + ((hb - ha) * line.s[i]) / length(e);
    } else {
      const own = ownProfile(e, grid);
      for (let i = 0; i < line.n; i++) line.y[i] = own[i];
    }
  }

  const { planes, mouths, held } = pinEnds(net, junctions, height);
  const clamped = [];
  for (const e of net.edges) {
    if (isDeck(e)) continue;
    if (limitGrade(e, held.get(e))) clamped.push(e.id);
    for (let i = 0; i < e.line.n; i++) e.line.y[i] += moved((r) => r.along(e, e.line.s[i]));
    easeIntoLots(e, grid);
  }
  besideEachOther(net);
  drivable(net, { junctions, mouths, crossings: crossingsOf(net, below, chains, grid), ground: grid, inLot });

  const throughOf = new Map(mouths.map((m) => [m.j, m.edges]));
  for (const j of junctions.list) {
    const lot = j.arms.every(({ edge, end }) => inLot(edge, fromEnd(edge, end, edge.trim[end])));
    // where only decks meet, what lies between them is deck too: it hangs in the air and the ground keeps out of it
    const deck = j.arms.every(({ edge }) => isDeck(edge));
    for (const poly of j.polys) {
      if (deck) poly.deck = true;
      if (lot) {
        for (let v = 0; v < poly.y.length; v++) poly.y[v] = grid.at(poly.p[2 * v], poly.p[2 * v + 1]);
      } else polygonHeights(poly, j.arms, throughOf.get(j) ?? [], planes.get(j) ?? (() => 0));
    }
  }

  const clearance = [], short = [];
  for (const [deck, { roads, paths }] of below) {
    deck.piers = piers(deck, { roads, paths }, grid);
    const found = (kind, c, floor) => {
      const clear = Math.round((yAt(deck, c.s) - DECK - floor) * 100) / 100;
      clearance.push({ way: deck.way, under: kind, clear });
      if (clear < CLEAR[kind] && !named(deck)) short.push(`w${deck.way} ${clear} m over a ${kind} at ${c.x.toFixed(0)},${c.z.toFixed(0)}`);
    };
    for (const road of roads) for (const c of under(net, deck, road)) found('road', c, yAt(road, c.t));
    // a path that crosses right at an abutment goes across the road there, not under it
    const abutments = [deck.a, deck.b].filter((id) => chains.some((chain) => chain.abutments.includes(id))).map((id) => net.nodes.get(id));
    for (const path of paths) {
      for (const c of crossings(deck.line, path)) {
        if (abutments.some((n) => Math.hypot(c.x - n.x, c.z - n.z) < 2)) continue;
        found('path', c, grid.at(c.x, c.z));
      }
    }
  }
  if (short.length) throw new Error(`Too little room under a bridge; name the way in tools/roads.json:\n${short.join('\n')}`);
  return { clearance, clamped };
}
