// bus-swing.mjs: how far right of its lane the front of the bus goes, so that the whole body stays on the drawn
// carriageway round the loop, and clear of where walkers wait to cross. Reads the baked roads, writes src/shared/bus-swing.js. Run after the roads or the loop
// change: node tools/bus-swing.mjs (some minutes).
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeRoads, project, roadSurface } from '../src/shared/road.js';
import { createRoads } from '../src/shared/lanes.js';
import { pointInRing } from '../src/shared/poly.js';
import { decodeWalk, WALK_FLAG_BITS } from '../src/shared/walk-graph.js';
import { BUS } from '../src/shared/bus.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const graph = read('public/data/roads.graph.json'), traffic = read('public/data/traffic.json'), config = read('world.config.json');
const kept = [...config.noDrive, ...config.plainGround];
const { route } = traffic.bus, roads = createRoads(graph, traffic);

const cells = new Map(), pieces = new Map(); // the surfaces by 32 m cell; edge -> its pieces
for (const key of Object.keys(read('public/data/manifest.json').tiles)) {
  const tile = read(`public/data/t/${key}.json`);
  if (!tile.r) continue;
  const decoded = decodeRoads(tile.r, ...key.split('_').map(Number));
  roads.addPieces(key, decoded.edges, decoded.polys);
  for (const p of decoded.edges) { if (!pieces.has(p.id)) pieces.set(p.id, []); pieces.get(p.id).push(p); }
  const surface = roadSurface(decoded), b = surface.box;
  for (let i = Math.floor(b.minX / 32); i <= Math.floor(b.maxX / 32); i++) {
    for (let j = Math.floor(b.minZ / 32); j <= Math.floor(b.maxZ / 32); j++) {
      const c = i * 100003 + j;
      if (!cells.has(c)) cells.set(c, []);
      cells.get(c).push(surface);
    }
  }
}
const kindAt = (x, z, y) => {
  let best = null;
  for (const surface of cells.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32)) ?? []) {
    const hit = surface.at(x, z, y + 1.5);
    if (hit && !(best?.h >= hit.h)) best = hit;
  }
  return best?.kind;
};
const DRIVEN = new Set(['road', 'junction', 'deck']);
const onRoad = (x, z, y) => DRIVEN.has(kindAt(x, z, y));

// where a crossing's walk edge ends off the carriageway a walker waits: [x, y, z]. The bus stands for one within
// 0.45 m of its side.
const KERB = 0.48, ends = [];
for (const e of decodeWalk(read('public/data/walk.graph.json')).edges) {
  if (!(e.flags & WALK_FLAG_BITS.CROSSING)) continue;
  for (const o of [0, e.pts.length - 3]) if (!onRoad(e.pts[o], e.pts[o + 2], e.pts[o + 1])) ends.push([e.pts[o], e.pts[o + 1], e.pts[o + 2]]);
}

// -- the loop as traffic drives it: each leg's lane path from 0 to where the next begins --------------------------
const wrap = (i) => (i + route.length) % route.length;
const pathOf = (i, k) => roads.path(route[i], route[wrap(i + 1)], route[wrap(i + 2)], k, {});
let k = roads.lane(route[0], route[1], 0.999); // the rightmost, and on round the loop until the lanes repeat
for (let i = 0; i < route.length; i++) k = Number(pathOf(i, k).move.split('>')[2]);

const legs = [], points = [];
let total = 0;
for (let i = 0; i < route.length; i++) {
  const d = route[i], p = pathOf(i, k), edge = graph.e[9 * (d >> 1) + 2] / 10;
  let near = { dist: Infinity, s: 0 };
  for (const piece of pieces.get(d >> 1)) {
    const hit = project(piece.line, p.x[0], p.z[0]);
    if (hit.dist < near.dist) near = hit;
  }
  legs.push({ d, k, len: p.boxTo, edge, from: d & 1 ? edge - near.s : near.s, at: total });
  for (let j = 0; j < p.n && p.s[j] < p.boxTo - 0.05; j++) points.push([p.x[j], p.y[j], p.z[j], total + p.s[j]]);
  total += p.boxTo;
  k = Number(p.move.split('>')[2]);
}

const placeAt = (s) => {
  const u = ((s % total) + total) % total;
  let lo = 0, hi = points.length;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m][3] <= u) lo = m; else hi = m; }
  const a = points[lo], b = points[hi % points.length], t = Math.min((u - a[3]) / (((hi < points.length ? b[3] : total) - a[3]) || 1), 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};

// -- the fit: the offset at knots along the loop, moved a few at a time while it costs less --------------------------
const DS = 0.5, KNOT = 3, MARGIN = 0.12, MOST = 7, D = BUS.axle, L = BUS.length, HW = BUS.width / 2;
const N = Math.ceil(total / DS), K = Math.ceil(total / KNOT), knot = total / K;
const Px = new Float64Array(N), Py = new Float64Array(N), Pz = new Float64Array(N), Nx = new Float64Array(N), Nz = new Float64Array(N);
const legOf = new Int16Array(N);
for (let i = 0, leg = 0; i < N; i++) {
  const s = i * DS, f = placeAt(s), a = placeAt(s - 1), b = placeAt(s + 1), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  [Px[i], Py[i], Pz[i]] = f;
  Nx[i] = -(b[2] - a[2]) / l; Nz[i] = (b[0] - a[0]) / l; // to the right
  while (leg + 1 < legs.length && s >= legs[leg + 1].at) leg++;
  legOf[i] = leg;
}

// the outline, a little larger than the body
const outline = [];
for (let u = 0; u < L - 0.5; u += 0.5) outline.push([u, -HW - MARGIN], [u, HW + MARGIN]);
outline.push([L + MARGIN, -HW - MARGIN], [L + MARGIN, HW + MARGIN]);
for (let v = -HW + 0.42; v < HW - 0.2; v += 0.42) outline.push([-MARGIN, v], [L + MARGIN, v]);

const around = Array.from({ length: 32 }, (_, a) => [Math.cos((a * Math.PI) / 16), Math.sin((a * Math.PI) / 16)]);
const offCache = new Map(); // 0.1 m cell -> metres off the carriageway, 0 on it; counted as far more on kept ground
const offBy = (x, z, y) => {
  const i = Math.floor(x * 10), j = Math.floor(z * 10), c = i * 1000003 + j;
  let v = offCache.get(c);
  if (v !== undefined) return v;
  const cx = i / 10 + 0.05, cz = j / 10 + 0.05;
  v = 0;
  if (!onRoad(cx, cz, y)) {
    v = 4;
    for (let r = 0.2; r <= 4; r += 0.2) if (around.some(([a, b]) => onRoad(cx + a * r, cz + b * r, y))) { v = r - 0.1; break; }
    if (kept.some((ring) => pointInRing(ring, cx, cz))) v = v * 4 + 1; // far dearer than a kerb
    v += 0.1;
  }
  offCache.set(c, v);
  return v;
};
// metres past the divider into the oncoming lanes, outside junctions
const oncomingCache = new Map(), hit = {};
const oncoming = (x, z, leg, y) => {
  const c = (Math.floor(x * 5) * 1000003 + Math.floor(z * 5)) * 200 + leg;
  let v = oncomingCache.get(c);
  if (v !== undefined) return v;
  let best = Infinity;
  v = 0;
  if (kindAt(x, z, y) !== 'junction') {
    for (let j = leg - 3; j <= leg + 1; j++) {
      const d = legs[wrap(j)].d;
      for (const p of pieces.get(d >> 1)) {
        project(p.line, x, z, hit);
        if (hit.dist >= best || hit.dist > p.nom + 0.5 || hit.s <= (p.ends?.[0] ?? 0) + 0.05 || hit.s >= (p.ends?.[1] ?? Infinity) - 0.05) continue;
        best = hit.dist;
        const [f, b] = p.lanes, divider = -p.nom + (b * 2 * p.nom) / (f + b);
        v = f && b ? Math.max(0, d & 1 ? hit.off - divider : divider - hit.off) : 0;
      }
    }
  }
  oncomingCache.set(c, v);
  return v;
};

const w = new Float64Array(K);
const offsetAt = (s) => { const q = (((s % total) + total) % total) / knot, i = Math.floor(q), t = q - i; return w[i % K] * (1 - t) + w[(i + 1) % K] * t; };
const RX = new Float64Array(N), RZ = new Float64Array(N); // the rear axle at each step
const F = [0, 0], G = [0, 0];
const front = (i, out) => {
  const j = ((i % N) + N) % N, v = offsetAt(j * DS);
  out[0] = Px[j] + Nx[j] * v; out[1] = Pz[j] + Nz[j] * v;
  return j;
};
const nearEnds = Array.from({ length: N }, (_, i) => ends.filter(([x, y, z]) => Math.abs(x - Px[i]) < 24 && Math.abs(z - Pz[i]) < 24 && Math.abs(y - Py[i]) < 2.5));
// how far inside KERB of the body with its front at (fx, fz) the nearest of those places is, at step i
const crowded = (i, fx, fz, hx, hz) => {
  let most = 0;
  for (const [x, , z] of nearEnds[i]) {
    const u = (fx - x) * hx + (fz - z) * hz, v = Math.abs((z - fz) * hx - (x - fx) * hz);
    most = Math.max(most, KERB - Math.hypot(Math.max(-u, u - L, 0), Math.max(v - HW, 0)));
  }
  return most;
};
// the cost of the steps a to b, from the rear axle stored before a; store: keep the new one
function cost(a, b, store) {
  let rx = RX[(a - 1 + N) % N], rz = RZ[(a - 1 + N) % N], sum = 0;
  front(a - 1, G);
  for (let i = a; i < b; i++) {
    const j = front(i, F), dx = F[0] - rx, dz = F[1] - rz, l = Math.hypot(dx, dz), hx = dx / l, hz = dz / l;
    rx = F[0] - hx * D; rz = F[1] - hz * D;
    if (store) { RX[j] = rx; RZ[j] = rz; }
    // the front goes on, neither sideways nor in jumps
    const mx = F[0] - G[0], mz = F[1] - G[1], moved = Math.hypot(mx, mz) || 1e-9, along = (mx * hx + mz * hz) / moved;
    sum += Math.max(0.55 - along, 0) * 400 + Math.max(0.2 - moved, 0) * 200 + Math.max(moved - 0.8, 0) * 100;
    [G[0], G[1]] = F;
    const short = crowded(j, F[0], F[1], hx, hz);
    if (short > 0) sum += 3 + 80 * short * short;
    for (let n = 0; n < outline.length; n++) {
      const [u, v] = outline[n], x = F[0] - hx * u - hz * v, z = F[1] - hz * u + hx * v, e = offBy(x, z, Py[j]);
      if (e > 0) sum += 3 + 80 * e * e;
      if ((n & 7) < 2) sum += 0.03 * oncoming(x, z, legOf[j], Py[j]);
    }
  }
  return sum;
}
// the knots themselves cost: the lane where it serves, and no kinks
function shape(a, b) {
  let sum = 0;
  for (let j = a; j <= b; j++) {
    const p = w[(j - 1 + K) % K], q = w[(j + K) % K], r = w[(j + 1) % K];
    sum += 0.2 * q * q + 5 * (p - 2 * q + r) ** 2;
  }
  return sum;
}
// moves the knots about j, `half` to a side and most at j, by step either way, where that costs less
function improve(j, half, step) {
  const share = Array.from({ length: 2 * half - 1 }, (_, i) => 1 - Math.abs(i - half + 1) / half);
  const which = share.map((_, i) => (j - half + 1 + i + K) % K), old = which.map((i) => w[i]);
  const set = (by) => which.forEach((i, m) => { w[i] = Math.min(Math.max(old[m] + by * share[m], -MOST), MOST); });
  const a = Math.floor(((j - half) * knot) / DS), b = Math.ceil(((j + half) * knot) / DS) + Math.ceil(36 / DS);
  const sum = () => cost(a, b, false) + shape(j - half, j + half);
  let best = sum() - 0.5, by = 0;
  for (const d of [step, -step]) {
    set(d);
    const c = sum();
    if (c < best) { best = c; by = d; }
  }
  set(by);
  if (by) cost(a, b, true);
  return by !== 0;
}
function trailAll() {
  front(-80, F);
  let rx = F[0] - Nz[N - 80] * D, rz = F[1] + Nx[N - 80] * D;
  for (let i = -80; i < N; i++) {
    const j = front(i, F), dx = F[0] - rx, dz = F[1] - rz, l = Math.hypot(dx, dz);
    rx = F[0] - (dx / l) * D; rz = F[1] - (dz / l) * D;
    RX[j] = rx; RZ[j] = rz;
  }
}
// the steps at which the body is off the carriageway, or too near where walkers wait
function offSteps() {
  const out = [];
  for (let i = 0; i < N; i++) {
    front(i, F);
    const dx = F[0] - RX[i], dz = F[1] - RZ[i], l = Math.hypot(dx, dz), hx = dx / l, hz = dz / l;
    if (crowded(i, F[0], F[1], hx, hz) > 0 || outline.some(([u, v]) => offBy(F[0] - hx * u - hz * v, F[1] - hz * u + hx * v, Py[i]) > 0)) out.push(i);
  }
  return out;
}

trailAll();
let bad = offSteps();
for (const [step, passes] of [[1.6, 2], [0.8, 3], [0.4, 3], [0.2, 3], [0.1, 2], [0.8, 1], [0.4, 2], [0.2, 2]]) {
  for (let pass = 0; pass < passes; pass++) {
    // near the places that are off, and wherever the front is off its lane already
    const want = new Set();
    for (const i of bad) for (let q = -8; q <= 3; q++) want.add((Math.floor((i * DS) / knot) + q + K) % K);
    for (let j = 0; j < K; j++) if (Math.abs(w[j]) > 0.05) want.add(j);
    let moved = 0;
    for (const j of want) for (const half of step > 0.5 ? [5, 3, 2] : [3, 1]) if (improve(j, half, step)) moved++;
    trailAll();
    bad = offSteps();
    console.log(`step ${step}: ${moved} moves, off at ${bad.length} places`);
    if (!moved) break;
  }
}

// what is left off: bumps of every width and height near it, at seeded places
let seed = 1;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let n = 0; n < 12000 && bad.length; n++) {
  const at = Math.floor((bad[Math.floor(rand() * bad.length)] * DS) / knot);
  improve((at - 9 + Math.floor(rand() * 12) + K) % K, 1 + Math.floor(rand() * 8), 0.05 + rand() * rand() * 2);
  if (n % 500 === 499) { trailAll(); bad = offSteps(); console.log(`search ${n + 1}: off at ${bad.length} places`); }
}

const rows = legs.map(({ d, k, len, edge, from, at }) => {
  const parts = Math.max(Math.ceil(len / KNOT), 1);
  const list = Array.from({ length: parts + 1 }, (_, i) => Math.round(offsetAt(at + (len * i) / parts) * 100) / 100 || 0);
  return `  { d: ${d}, k: ${k}, len: ${+len.toFixed(2)}, edge: ${edge}, from: ${+from.toFixed(2)}, w: [${list.join(', ')}] },`;
});
writeFileSync(new URL('../src/shared/bus-swing.js', import.meta.url),
  ['// Made by tools/bus-swing.mjs from the baked roads: do not edit. One leg of the bus loop a line, as bus.js reads them.',
    'export const SWING = [', ...rows, '];', ''].join('\r\n'));
console.log(`${legs.length} legs, ${total.toFixed(0)} m`);
