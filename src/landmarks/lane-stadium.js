// lane-stadium.js: Lane Stadium by hand: the field, the four stands, the press box building with its four stone towers,
// the light racks and the board. The numbers are in lane-stadium-plan.js. The walls a player meets are the four records'
// own rings, so every ring is drawn as a wall at least 2.2 m high; the goalposts add a small ring each. The four corners
// between the stands stay open and are the ways in. No lettering, numbers, marks, flags or pictures: the real ones are left off.
import { Mesh3, surface, hokieStone, coursed, edge, lerp, low } from './shared.js';
import { worldFrame, windowAt, archPoints } from './kit.js';
import { triangulate } from '../world/roofs.js';
import { FIELD, NORTH_Z, NORTH_GROUND, FOOT, EAST, WEST, PRESS, SOUTH, NORTH, BOARD, ARRIVE } from './lane-stadium-plan.js';

const ID = 'r2417911';
const ORDER = [ID, `${ID}_1`, `${ID}_2`, `${ID}_3`]; // east, west, south, north
const DEEP = 1.5;                  // m a wall is carried into the ground
const LIFT = 0.1;                  // m the turf and its lines lie above the grass
const TOLERANCE = 0.035;           // m they may be off that, where the ground bends

const UP = [0, 1, 0], DOWN = [0, -1, 0];
const RISER = 0.62;                // of each step's rise, the upright bench
const fineOf = M => M.dress?.fine ?? 1; // 2 in Realistic Detailed: room for more shape
const sub = (a, b) => a.map((v, k) => v - b[k]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---- drawing in world coordinates: a point is [x, y, z]; the mesh's own frame takes [x, y, -z]

const F = ([x, y, z]) => [x, y, -z];
// A flat convex polygon seen from the side `out` points to.
const poly = (M, points, out, col) => M.poly(points.map(F), F(out), col);
// The same, its normal taken from its corners, turned to look the way of `toward`.
function sheet(M, points, toward, col) {
  let n = [0, 0, 0];
  for (let i = 2; i < points.length && Math.hypot(...n) < 1e-6; i++) n = cross(sub(points[1], points[0]), sub(points[i], points[0]));
  if (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0) n = n.map(v => -v);
  poly(M, points, n, col);
}
// A face to draw on, from (x0, z0) to (x1, z1) with the building on the right of travel, looking out: s along, h up.
const faceOf = ([x0, z0], [x1, z1]) => edge([x0, -z0], [x1, -z1]);
// A box from x0..x1, y0..y1, z0..z1 (no bottom unless asked).
function box(M, x0, x1, y0, y1, z0, z1, col, under = false) {
  poly(M, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], col);
  poly(M, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], col);
  poly(M, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], col);
  poly(M, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], col);
  poly(M, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], UP, col);
  if (under) poly(M, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], DOWN, col);
}
// A square-cut bar between two points, `w` thick, closed; `capP` and `capQ` false leave out an end that lies inside
// another part, where no one can see it.
function bar(M, p, q, w, col, capP = true, capQ = true) {
  const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  const along = unit(sub(q, p));
  const side = Math.abs(along[1]) > 0.999 ? [1, 0, 0] : unit(cross(along, UP)), up = cross(side, along);
  const [a, b] = [p, q].map(end => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => end.map((v, k) => v + (side[k] * i + up[k] * j) * w / 2)));
  const minus = v => v.map(c => -c);
  [minus(up), side, up, minus(side)].forEach((out, i) => poly(M, [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], out, col));
  if (capP) poly(M, a, minus(along), col);
  if (capQ) poly(M, b, along, col);
}
// A wall from p to q ([x, z]), bottom and top given at both ends. `out` looks [dz, -dx], the building on the right. With
// `back` it has a second face that far inside, and a top between: for a wall seen from both sides.
function wall(M, p, q, bottom, top, col, { back = 0, cap = col, under = false } = {}) {
  const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
  if (L < 0.01) return;
  const n = [dz / L, 0, -dx / L];
  const at = (e, y, d = 0) => [(e ? q : p)[0] - n[0] * d, y, (e ? q : p)[1] - n[2] * d];
  poly(M, [at(0, bottom[0]), at(1, bottom[1]), at(1, top[1]), at(0, top[0])], n, col);
  if (!back) return;
  poly(M, [at(0, bottom[0], back), at(1, bottom[1], back), at(1, top[1], back), at(0, top[0], back)], n.map(v => -v), col);
  if (cap) sheet(M, [at(0, top[0]), at(1, top[1]), at(1, top[1], back), at(0, top[0], back)], UP, cap); // none under a coping
  if (under) sheet(M, [at(0, bottom[0]), at(1, bottom[1]), at(1, bottom[1], back), at(0, bottom[0], back)], DOWN, col);
  for (const e of [0, 1]) {
    const way = [(e ? dx : -dx) / L, 0, (e ? dz : -dz) / L];
    poly(M, [at(e, bottom[e]), at(e, top[e]), at(e, top[e], back), at(e, bottom[e], back)], way, col);
  }
}

// ---- lines in plan

// The point a fraction t of the way along a line of [x, z] points, by length.
function along(line, t) {
  const runs = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let s = Math.min(1, Math.max(0, t)) * runs.reduce((a, b) => a + b, 0), i = 0;
  while (i < runs.length - 1 && s > runs[i]) s -= runs[i++];
  const k = s / runs[i];
  return [lerp(line[i][0], line[i + 1][0], k), lerp(line[i][1], line[i + 1][1], k)];
}
const lengthOf = line => line.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
const mid = (p, q, a) => [lerp(p[0], q[0], a), lerp(p[1], q[1], a)];
const at3 = ([x, z], y) => [x, y, z];
const pairs = flat => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);

// ---- stands

// Stations across a stand, a bay every `spacing` metres or so along a line of the length `length`:
// { t: [fractions], aisles: [the middle of each bay, where its aisle runs], half: half an aisle's width as a fraction }.
function stations(length, spacing, width = 1.3) {
  const n = Math.max(1, Math.round(length / spacing));
  return { t: Array.from({ length: n + 1 }, (_, i) => i / n), aisles: Array.from({ length: n }, (_, i) => (i + 0.5) / n), half: width / length / 2 };
}
// A bank of seats from the line foot to the line rim (functions of the station's fraction, giving [x, y, z]), in `steps`
// steps. Each is a bench's upright face and a sloping shaded board to the next: two quads, seen from the field as the
// rows they are. The aisles are orange stripes lying just over the benches' edges, so that neither can flicker.
function seats(M, C, st, foot, rim, steps) {
  for (let i = 0; i + 1 < st.t.length; i++) {
    const lines = [st.t[i], st.t[i + 1]].map(t => [foot(t), rim(t)]);
    const at = (e, a, h) => {
      const [p, q] = lines[e];
      return [lerp(p[0], q[0], a), lerp(p[1], q[1], h), lerp(p[2], q[2], a)];
    };
    const toFoot = [lines[0][0][0] - lines[0][1][0], 0, lines[0][0][2] - lines[0][1][2]];
    for (let s = 0; s < steps; s++) {
      const a = s / steps, b = (s + 1) / steps, up = a + (b - a) * RISER;
      sheet(M, [at(0, a, a), at(1, a, a), at(1, a, up), at(0, a, up)], toFoot, s % 2 ? C.benchAlt : C.bench);
      sheet(M, [at(0, a, up), at(1, a, up), at(1, b, b), at(0, b, b)], UP, C.benchShade);
    }
  }
  for (const c of st.aisles) {
    const ends = [c - st.half, c + st.half].map(t => [foot(t), rim(t)]);
    // through the benches' edges, from the first to the last
    const at = ([p, q], a) => [lerp(p[0], q[0], a), lerp(p[1], q[1], a + RISER / steps) + 0.03, lerp(p[2], q[2], a)];
    const top = 1 - 1 / steps;
    sheet(M, [at(ends[0], 0), at(ends[1], 0), at(ends[1], top), at(ends[0], top)], UP, C.aisle);
  }
}
// A flat or sloping strip between two such lines.
function strip(M, st, a, b, col, toward = UP) {
  for (let i = 0; i + 1 < st.t.length; i++) sheet(M, [a(st.t[i]), a(st.t[i + 1]), b(st.t[i + 1]), b(st.t[i])], toward, col);
}

// A vomitory: a small stone box standing out of a bank of seats, its dark mouth toward the field. `at` is the foot of its
// mouth in the middle, `toward` the level way to the field, `back` how far it runs into the bank.
function vomitory(M, C, at, toward, w, h, back) {
  const n = toward, t = [-n[2], 0, n[0]];
  const p = (s, y, d) => [at[0] + t[0] * s - n[0] * d, at[1] + y, at[2] + t[2] * s - n[2] * d];
  const a = w / 2, o = a + 0.3;
  sheet(M, [p(-o, -1.3, 0), p(o, -1.3, 0), p(o, h + 0.3, 0), p(-o, h + 0.3, 0)], n, C.precast);
  sheet(M, [p(-a, 0.1, -0.06), p(a, 0.1, -0.06), p(a, h, -0.06), p(-a, h, -0.06)], n, C.void);
  sheet(M, [p(-o, h + 0.3, 0), p(o, h + 0.3, 0), p(o, h + 0.3, back), p(-o, h + 0.3, back)], UP, C.precastDim);
  for (const e of [-1, 1]) sheet(M, [p(e * o, -1.3, 0), p(e * o, h + 0.3, 0), p(e * o, h + 0.3, back)], t.map(v => v * e), C.precastDim);
}

// ---- the ground

const POST_BACK = 1.8;             // m the goalposts' posts stand behind the end lines
// The world point u along the field from its middle and v across it.
const onField = (x, z, ax, az, u, v = 0) => [x + ax * u + az * v, z + az * u - ax * v];

function groundOf(heightAt) {
  const { x0, z0, dx, dz, rows } = NORTH_GROUND;
  const north = (x, z) => {
    const u = Math.min(Math.max((x - x0) / dx, 0), rows[0].length - 1.001), v = Math.min(Math.max((z - z0) / dz, 0), rows.length - 1.001);
    const i = Math.floor(u), j = Math.floor(v);
    return lerp(lerp(rows[j][i], rows[j][i + 1], u - i), lerp(rows[j + 1][i], rows[j + 1][i + 1], u - i), v - j);
  };
  return (x, z) => (z < NORTH_Z ? north(x, z) : heightAt(x, z));
}

// Cuts a convex polygon of [x, z] by the half plane a x + b z <= c.
function clip(points, a, b, c) {
  const out = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if (dp * dq < 0) out.push(mid(p, q, dp / (dp - dq)));
  });
  return out;
}
// A piece of the field from u0 to u1 and v0 to v1, LIFT above the grass: one flat pair of triangles where the ground's
// shape allows it, halved where it does not (the field is crowned), so that it neither sinks into the grass nor floats.
function lay(M, heightAt, at, u0, u1, v0, v1, col) {
  const corners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => { const [x, z] = at(u, v); return [x, heightAt(x, z) + LIFT, z]; });
  // the pair's height over the ground, tried on a metre's grid
  const nu = Math.max(1, Math.ceil(u1 - u0)), nv = Math.max(1, Math.ceil(v1 - v0));
  let worst = 0;
  for (let i = 0; i <= nu && worst <= TOLERANCE; i++) {
    for (let j = 0; j <= nv; j++) {
      const a = i / nu, b = j / nv, [x, z] = at(lerp(u0, u1, a), lerp(v0, v1, b));
      const [p, q, r, t] = corners.map(c => c[1]);
      const y = a >= b ? p + a * (q - p) + b * (r - q) : p + b * (t - p) + a * (r - t);
      worst = Math.max(worst, Math.abs(y - LIFT - heightAt(x, z)));
    }
  }
  if (worst > TOLERANCE && Math.max(u1 - u0, v1 - v0) > 1.5) {
    if (u1 - u0 > v1 - v0) { const m = (u0 + u1) / 2; lay(M, heightAt, at, u0, m, v0, v1, col); lay(M, heightAt, at, m, u1, v0, v1, col); }
    else { const m = (v0 + v1) / 2; lay(M, heightAt, at, u0, u1, v0, m, col); lay(M, heightAt, at, u0, u1, m, v1, col); }
    return;
  }
  sheet(M, [corners[0], corners[1], corners[2]], UP, col);
  sheet(M, [corners[0], corners[2], corners[3]], UP, col);
}

// ---- colours

function colours(THREE, palette) {
  const c = v => new THREE.Color(v);
  const mix = (a, b, t) => c(a).lerp(c(b), t);
  const dim = (v, k) => v.clone().multiplyScalar(k);
  const tag = (col, mat, ref) => surface(col, mat, ref ?? col);
  const precast = mix(palette.trim, palette.wallAlt, 0.22), rock = hokieStone(THREE, palette);
  const bench = mix(palette.metal, palette.trim, 0.25), aisle = mix(palette.accent2, palette.wallRose, 0.5);
  const turf = c(palette.pitch);
  const C = {
    precast: tag(precast, 'precast'), precastDim: tag(dim(precast, 0.86), 'precast', precast), precastDark: tag(dim(precast, 0.68), 'precast', precast),
    cream: tag(c(palette.trim), 'cream'),
    stone: rock.map(v => tag(v, 'hokie', rock[0])), dark: tag(dim(rock[0], 0.62), 'hokie', rock[0]),
    // of the smooth metal, lightened to the benches' own tone: the aluminium sheet is ribbed, and its ribs made the rows of
    // benches look like rows of posts
    // every other row's bench is darker: seen from below only the benches show, and one tone made a bank one flat sheet
    bench: tag(bench, 'steel', dim(bench, 0.62)), benchAlt: tag(dim(bench, 0.7), 'steel', dim(bench, 0.62)),
    benchShade: tag(dim(bench, 0.72), 'steel', dim(bench, 0.62)),
    aisle: tag(aisle, 'aisle'),
    concrete: tag(mix(palette.trim, palette.base, 0.6), 'concrete'),
    soffit: tag(dim(precast, 0.72), 'slate', dim(precast, 0.72)), shade: tag(dim(precast, 0.46), 'precast', precast), // under a stand
    roof: tag(c(palette.roof), 'flatRoof'),
    glazing: tag(mix(palette.glass, palette.roof, 0.55), 'glazing'),
    void: tag(dim(c(palette.roof), 0.32), 'darkGlass'),
    steel: tag(dim(c(palette.metal), 0.82), 'steel'),
    underSeat: tag(dim(c(palette.metal), 0.82), 'steel'), // under the bleacher: the boards' undersides and its beams
    darkSteel: tag(dim(c(palette.roof), 0.55), 'darkSteel'),
    gold: tag(c(palette.gold), 'gold'),
    turf: tag(turf, 'turf'), turfDark: tag(dim(turf, 0.86), 'turf', turf),
    paint: tag(mix(palette.trim, palette.metal, 0.15).multiplyScalar(1.08), 'paint'),
    paintEdge: tag(turf.clone().lerp(c(palette.trim), 0.5), 'turf', turf), // turf half painted
  };
  return C;
}

// The stone of the towers and bases: real blocks in Classic, the material's own in Realistic.
const stonework = (M, C, f, s0, s1, h0, h1) => coursed(M, f, s0, s1, h0, h1, { course: 2.1, length: 4.6, mix: [0.66, 0.2, 0.1, 0.04], tone: k => C.stone[k], mat: 'hokie' });

// ---- the field

function field(M, C, heightAt) {
  const { x, z, ax, az, length, width, yard5 } = FIELD;
  const at = (u, v) => onField(x, z, ax, az, u, v); // u along it to the south, v across to the east
  const patch = (u0, u1, v0, v1, col) => lay(M, heightAt, at, u0, u1, v0, v1, col);
  // a line is white in its middle with a half tone either side: wide enough to hold together far off, soft close by
  const half = length / 2, side = width / 2, core = 0.13, line = 0.27, border = 0.6;
  // five-yard bands of mown turf with the lines between them; nothing is laid over anything else
  const n = Math.round(length / yard5);
  for (let k = 0; k < n; k++) {
    const u0 = -half + k * yard5, u1 = u0 + yard5;
    // no line across an end zone's middle: the lines run from goal line to goal line
    const a = k >= 2 && k <= n - 2 ? line : 0, b = k >= 1 && k <= n - 3 ? line : 0;
    patch(u0 + a, u1 - b, -side, side, k % 2 ? C.turfDark : C.turf);
    if (k >= 2 && k <= n - 2) {
      patch(u0 - line, u0 - core, -side, side, C.paintEdge);
      patch(u0 - core, u0 + core, -side, side, C.paint);
      patch(u0 + core, u0 + line, -side, side, C.paintEdge);
    }
  }
  for (const s of [-1, 1]) {
    patch(-half - border, half + border, s > 0 ? side : -side - border, s > 0 ? side + border : -side, C.paint); // sidelines
    patch(s > 0 ? half : -half - border, s > 0 ? half + border : -half, -side, side, C.paint);                  // end lines
  }
  // the goalposts, one post behind each end line with the crossbar over the line itself
  for (const s of [-1, 1]) {
    const p = (u, v, y) => { const [px, pz] = at(s * u, v); return [px, y, pz]; };
    const [bx, bz] = at(s * (half + POST_BACK), 0), ground = heightAt(bx, bz);
    bar(M, p(half + POST_BACK, 0, ground - 0.3), p(half + POST_BACK, 0, ground + 2.6), 0.4, C.gold, false, true);
    bar(M, p(half + POST_BACK, 0, ground + 2.5), p(half, 0, ground + 3.1), 0.34, C.gold);
    bar(M, p(half, -2.95, ground + 3.1), p(half, 2.95, ground + 3.1), 0.28, C.gold);
    for (const v of [-2.82, 2.82]) bar(M, p(half, v, ground + 3.1), p(half, v, ground + 13), 0.26, C.gold);
  }
}

// ---- walls on the rings

// Every edge of a ring from `from` to `to` (edge i runs from point i), in pieces of at most 6 m so that the foot and top
// follow the ground: top(p) is the height wanted, never less than 2.4 m above the ground there.
function ringWall(M, ground, ring, from, to, top, col, opts = {}) {
  const pts = pairs(ring), n = pts.length;
  for (let k = from; k !== to; k = (k + 1) % n) {
    const p = pts[k], q = pts[(k + 1) % n], pieces = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (fineOf(M) > 1 ? 6 : 12)));
    for (let i = 0; i < pieces; i++) {
      const a = mid(p, q, i / pieces), b = mid(p, q, (i + 1) / pieces);
      const tops = [a, b].map(v => Math.max(top(v), ground(v[0], v[1]) + 2.5));
      wall(M, a, b, [ground(a[0], a[1]) - DEEP, ground(b[0], b[1]) - DEEP], tops, col, opts.coping ? { ...opts, cap: null } : opts);
      opts.coping?.(a, b, tops);
    }
  }
}
// A pale coping along the top of a wall, standing a little proud of it.
const coping = (M, C) => (p, q, tops) => {
  const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
  if (L < 0.05) return;
  const n = [dz / L * 0.07, -dx / L * 0.07], out = v => [v[0] + n[0], v[1] + n[1]], back = v => [v[0] - n[0] * 7, v[1] - n[1] * 7];
  const t = [dx / L * 0.08, dz / L * 0.08], a = [p[0] - t[0], p[1] - t[1]], b = [q[0] + t[0], q[1] + t[1]];
  wall(M, out(a), out(b), [tops[0] - 0.3, tops[1] - 0.3], [tops[0] + 0.06, tops[1] + 0.06], C.cream);
  sheet(M, [at3(out(a), tops[0] + 0.06), at3(out(b), tops[1] + 0.06), at3(back(b), tops[1] + 0.06), at3(back(a), tops[0] + 0.06)], UP, C.cream);
  // its inner face, or a ray over the wall's top would find the back of the outer one
  sheet(M, [at3(back(a), tops[0] - 0.02), at3(back(b), tops[1] - 0.02), at3(back(b), tops[1] + 0.06), at3(back(a), tops[0] + 0.06)], [-n[0], 0, -n[1]], C.cream);
};
// The long dark panels along the field wall, on its longer straight stretches.
function panels(M, C, ground, ring, from, to) {
  const pts = pairs(ring), n = pts.length;
  for (let k = from; k !== to; k = (k + 1) % n) {
    const p = pts[k], q = pts[(k + 1) % n];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 9) continue;
    const f = faceOf(p, q), y = Math.max(ground(...p), ground(...q));
    M.rect(f, f.length / 2 - 2.6, f.length / 2 + 2.6, y + 0.7, y + 1.75, 0.08, C.void);
  }
}
// The level deck between a field wall, which steps in and out, and the straight foot of the seats. `onFoot(p)` is the
// point of the foot line level with p.
function footDeck(M, C, ground, ring, from, to, onFoot, under, y, wallTop = y) {
  const pts = pairs(ring), n = pts.length, high = p => Math.max(wallTop, ground(p[0], p[1]) + 2.5);
  for (let k = from; k !== to; k = (k + 1) % n) {
    const p = pts[k], q = pts[(k + 1) % n], [a, b] = [p, q].map(v => onFoot(v).map((c, i) => c + under[i]));
    const tris = [[at3(p, high(p)), at3(q, high(q)), at3(b, y)], [at3(p, high(p)), at3(b, y), at3(a, y)]];
    // at a jog of the wall the first is upright, a step between two slopes of the deck: seen from both sides, and set a
    // little behind the wall under it, so that the two cannot flicker
    const [u, v, w] = tris[0], flat = Math.abs((v[0] - u[0]) * (w[2] - u[2]) - (w[0] - u[0]) * (v[2] - u[2])); // twice its area in plan
    if (flat < 0.05) {
      const step = tris.shift().map(([x, h, z]) => [x, h, z + 0.012 * Math.sign(q[0] - p[0])]);
      for (const way of [-1, 1]) sheet(M, step, [0, 0, way], C.concrete);
    }
    for (const tri of tris) sheet(M, tri, UP, C.concrete);
  }
}
// The point of a line whose z rises (a foot line or a rim) that is level with z.
function atZ(line, z) {
  const found = line.findIndex(p => p[1] >= z), i = found < 0 ? line.length - 1 : Math.max(1, found);
  const a = line[i - 1], b = line[i];
  return mid(a, b, Math.min(1, Math.max(0, (z - a[1]) / (b[1] - a[1]))));
}

// The foot of an end wall that walkers pass: a stone plinth with a pale course over it, and gates in it, as dark doorways.
// p to q as for wall(), looking the same way. top(a) is the wall's own height a of the way from p, which nothing may pass.
function plinth(M, C, ground, p, q, top) {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (L < 1) return;
  const f = faceOf(p, q), n = Math.ceil(L / 9);
  const g = s => { const [x, z] = mid(p, q, s / L); return ground(x, z); };
  for (let i = 0; i < n; i++) {
    const a = (L * i) / n, b = (L * (i + 1)) / n, lo = Math.min(g(a), g(b)) - 0.4;
    const hi = Math.min(Math.max(g(a), g(b)) + 1.9, top(a / L) - 0.25, top(b / L) - 0.25);
    const off = { ...f, at: (s, h, out = 0) => f.at(s, h, out + 0.08) };
    stonework(M, C, off, a, b, lo, hi);
    M.block(f, a, b, hi, hi + 0.22, 0, 0.16, C.cream);
  }
  if (fineOf(M) > 1) { // the joints of the panels above, up to the lower end of the seats
    const y = Math.max(g(0), g(L)) + 5.6, on = []; // only where the wall stands that high, or it would hang in the air
    for (let s = 0.2; s <= L - 0.2; s += 0.5) if (top(s / L) > y - 1.4) on.push(s);
    if (on.length > 1) M.rect(f, on[0], on[on.length - 1], y - 1.7, y - 1.62, 0.07, C.precastDim);
  }
  for (const s of spread(L, 17)) {
    if (L < 8) break;
    const y = g(s), head = Math.min(y + 2.5, top((s - 1.35) / L) - 0.4, top((s + 1.35) / L) - 0.4);
    M.rect(f, s - 1.1, s + 1.1, y - 0.3, head, 0.13, C.void);
    for (const e of [-1.35, 1.1]) M.block(f, s + e, s + e + 0.25, y - 0.3, head, 0, 0.2, C.cream);
    M.block(f, s - 1.35, s + 1.35, head, head + 0.35, 0, 0.22, C.cream);
  }
}

// The end wall of a side stand, along the straight ring edge from the foot corner p to the rim corner q: solid under the
// seats as far as `core` of the way, and beyond it a sloping beam over a low wall, the frame showing between them.
// `rise(a)` is the seats' height a of the way up. Each wall has its two faces; `flip` when the edge runs rim to foot.
function endWall(M, C, ground, p, q, rise, core, flip) {
  const wallTop = a => { const v = mid(p, q, a); return Math.max(rise(a) + 1.3, ground(...v) + 2.5); };
  if (flip) plinth(M, C, ground, q, p, a => wallTop(1 - a)); else plinth(M, C, ground, p, q, wallTop);
  const point = a => mid(p, q, a), cuts = [0, 0.13, EAST.walk[0], EAST.walk[1], 0.45, core, 0.66, 0.78, 0.9, 1];
  const stops = [...new Set(cuts)].sort((a, b) => a - b);
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i], b = stops[i + 1];
    let ends = [a, b], u = point(a), v = point(b);
    if (flip) { ends = [b, a]; [u, v] = [v, u]; }
    const m = (a + b) / 2, high = e => rise(e + (m - e) * 0.002); // taken from inside the piece, so a step stays a step
    const g = [ground(u[0], u[1]), ground(v[0], v[1])], top = ends.map(e => high(e) + 1.3);
    const tops = top.map((t, k) => Math.max(t, g[k] + 2.5));
    if (b <= core + 1e-6) wall(M, u, v, g.map(y => y - DEEP), tops, C.precast, { back: 0.5 });
    else {
      wall(M, u, v, g.map(y => y - DEEP), g.map(y => y + 2.6), C.precast, { back: 0.5 });
      wall(M, u, v, ends.map(e => high(e) - 1.9), tops, C.precast, { back: 0.5 });
      const len = Math.hypot(v[0] - u[0], v[1] - u[1]), into = [-(v[1] - u[1]) / len * 0.5, (v[0] - u[0]) / len * 0.5], deep = e => [e[0] + into[0], e[1] + into[1]];
      sheet(M, [at3(u, high(ends[0]) - 1.9), at3(v, high(ends[1]) - 1.9), at3(deep(v), high(ends[1]) - 1.9), at3(deep(u), high(ends[0]) - 1.9)], DOWN, C.precastDim);
    }
    const dx = v[0] - u[0], dz = v[1] - u[1], L = Math.hypot(dx, dz), n = [dz / L * 0.06, -dx / L * 0.06];
    const past = [dx / L * 0.02, dz / L * 0.02]; // its ends a little past the wall's own, which would flicker with them
    wall(M, [u[0] + n[0] - past[0], u[1] + n[1] - past[1]], [v[0] + n[0] + past[0], v[1] + n[1] + past[1]], [tops[0] - 0.45, tops[1] - 0.45], [tops[0] + 0.07, tops[1] + 0.07], C.cream, { back: 0.62, under: b > core + 1e-6 });
  }
}

// ---- the east stand

function eastStand(M, C, ground, ring) {
  const E = EAST, [w0, w1] = E.walk, [l0, l1] = E.lower, [u0, u1] = E.upper;
  const rise = a => (a <= w0 ? lerp(l0, l1, a / w0) : a <= w1 ? l1 : lerp(u0, u1, (a - w1) / (1 - w1)));
  const plan = (t, a) => mid(along(E.foot, t), along(E.rim, t), a);
  const line = (a, y) => t => at3(plan(t, a), y ?? rise(a));
  const st = stations(lengthOf(E.rim) * 0.85, 12.5);

  // the field wall, its deck and the seats
  ringWall(M, ground, ring, 0, 18, () => FOOT, C.precast, { coping: coping(M, C) });
  panels(M, C, ground, ring, 0, 18);
  footDeck(M, C, ground, ring, 0, 18, p => atZ(E.foot, p[1]), [0.6, 0], l0, FOOT);
  seats(M, C, st, line(0, l0), line(w0, l1), 13);
  strip(M, st, line(w0, l1), line(w1, l1), C.concrete);
  strip(M, st, line(w1, l1), line(w1, u0), C.precast, [-1, 0, 0]);
  seats(M, C, st, line(w1, u0), line(1, u1), 30);
  // the small openings along the walkway, on the riser itself: it runs straight from station to station
  const onRiser = t => { const i = st.t.findIndex(s => s >= t); return mid(plan(st.t[i - 1], w1), plan(st.t[i], w1), (t - st.t[i - 1]) / (st.t[i] - st.t[i - 1])); };
  for (let k = 0; k < 11; k++) {
    const t = (k + 0.5) / 11, p = onRiser(t), q = plan(t, 0), L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[0] - p[0]) / L, 0, (q[1] - p[1]) / L];
    const at = [p[0] + n[0] * 0.07, l1 + 0.05, p[1] + n[2] * 0.07], s = [-n[2] * 1.4, n[0] * 1.4];
    sheet(M, [[at[0] - s[0], at[1], at[2] - s[1]], [at[0] + s[0], at[1], at[2] + s[1]], [at[0] + s[0], u0 - 0.1, at[2] + s[1]], [at[0] - s[0], u0 - 0.1, at[2] - s[1]]], n, C.void);
  }
  // the row of openings in the upper deck
  const O = E.openings, a = w1 + (1 - w1) * (O.y - u0) / (u1 - u0);
  for (const z of O.z) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const t = (lo + hi) / 2; if (plan(t, a)[1] < z) lo = t; else hi = t; }
    const p = plan(lo, a), q = plan(lo, 0), L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[0] - p[0]) / L, 0, (q[1] - p[1]) / L];
    const back = (O.h + 0.3) / ((u1 - u0) / ((1 - w1) * (L / a))) + 0.6; // L runs from the foot, a of the way to the rim
    vomitory(M, C, [p[0] + n[0] * 0.5, O.y, p[1] + n[2] * 0.5], n, O.w, O.h, back + 0.5);
  }

  // the back: a parapet and a deep beam along the rim, a wall below on the outline, and between them the open frame
  const back = pairs(ring).slice(19, 28);
  for (let i = 0; i + 1 < back.length; i++) {
    const p = back[i], q = back[i + 1];
    wall(M, p, q, [u1 - 2.6, u1 - 2.6], [u1 + 1.5, u1 + 1.5], C.precast, { back: 0.55, cap: C.cream, under: true });
    const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), o = [dz / L * 0.08, -dx / L * 0.08], out = v => [v[0] + o[0], v[1] + o[1]];
    wall(M, out(p), out(q), [u1 - 0.3, u1 - 0.3], [u1 + 0.1, u1 + 0.1], C.precastDark);
    wall(M, out(p), out(q), [u1 + 1.14, u1 + 1.14], [u1 + 1.5, u1 + 1.5], C.cream);
  }
  ringWall(M, ground, ring, 19, 27, () => 0, C.precast, { back: 0.5, coping: coping(M, C) });
  // the underside of the upper deck, and the dark wall that closes the space below it
  const under = d => t => at3(plan(t, d), rise(d) - 1.8);
  strip(M, st, under(E.core), under(0.8), C.soffit, DOWN);
  strip(M, st, under(0.8), under(1), C.soffit, DOWN);
  for (let i = 0; i + 1 < st.t.length; i++) {
    const p = plan(st.t[i], E.core), q = plan(st.t[i + 1], E.core), top = rise(E.core) - 1.8;
    // seen from the rim's side
    const low = [ground(p[0], p[1]), ground(q[0], q[1])];
    wall(M, p, q, low.map(y => y - DEEP), [top, top], C.shade);
    const f = faceOf(p, q), foot = Math.max(...low), L = f.length;
    for (const s of spread(L, 7)) M.rect(f, s - 1.3, s + 1.3, foot - 0.4, foot + 2.9, 0.08, C.void);
  }
  // raking beams on columns, with two floors of galleries between them
  const n = 13;
  for (let k = 0; k <= n; k++) {
    const t = Math.min(0.985, Math.max(0.015, k / n));
    const beamAt = d => at3(plan(t, d), rise(d) - 2.3);
    bar(M, beamAt(E.core), beamAt(0.99), 1.1, C.precast, false, true); // its foot is in the dark wall
    for (const d of [0.78, 0.955]) {
      const p = plan(t, d), y = rise(d) - 2.4;
      box(M, p[0] - 0.6, p[0] + 0.6, ground(p[0], p[1]) - DEEP, y, p[1] - 0.6, p[1] + 0.6, C.precast);
    }
  }
  for (const [y, d0, d1] of [[20.6, E.core, 0.99], [26.6, 0.8, 0.99]]) {
    const inner = t => at3(plan(t, d0), y), outer = t => at3(plan(t, d1), y);
    strip(M, st, inner, outer, C.concrete);
    strip(M, st, t => at3(plan(t, d0), y - 0.5), t => at3(plan(t, d1), y - 0.5), C.soffit, DOWN);
    strip(M, st, outer, t => at3(plan(t, d1), y - 0.5), C.precast, [1, 0, 0]);
    strip(M, st, inner, t => at3(plan(t, d0), y - 0.5), C.precastDim, [-1, 0, 0]);
    strip(M, st, t => at3(plan(t, d1), y), t => at3(plan(t, d1), y + 1.1), C.precast, [1, 0, 0]);
    strip(M, st, t => at3(plan(t, d1 - 0.004), y), t => at3(plan(t, d1 - 0.004), y + 1.1), C.precastDim, [-1, 0, 0]);
    strip(M, st, t => at3(plan(t, d1 - 0.004), y + 1.1), t => at3(plan(t, d1), y + 1.1), C.cream);
    for (const [t, way] of [[0, -1], [1, 1]]) {
      sheet(M, [at3(plan(t, d0), y - 0.5), at3(plan(t, d1), y - 0.5), at3(plan(t, d1), y), at3(plan(t, d0), y)], [0, 0, way], C.precast);
      sheet(M, [at3(plan(t, d1 - 0.004), y), at3(plan(t, d1), y), at3(plan(t, d1), y + 1.1), at3(plan(t, d1 - 0.004), y + 1.1)], [0, 0, way], C.precast);
    }
  }

  // the end walls
  const pts = pairs(ring);
  endWall(M, C, ground, plan(0, 0), pts[19], rise, E.core, false);
  endWall(M, C, ground, plan(1, 0), pts[27], rise, E.core, true);
  for (const [p, q] of [[pts[18], plan(0, 0)], [plan(1, 0), pts[0]]]) wall(M, p, q, [ground(...p) - DEEP, ground(...q) - DEEP], [p, q].map(v => Math.max(FOOT, ground(...v) + 2.5)), C.precast, { back: 0.5, cap: C.cream });

  // the light racks: steel legs from behind the parapet, and two chords of lamps
  for (const [z0, z1] of E.racks) {
    const onRim = z => {
      const r = E.rim, i = Math.max(1, r.findIndex(p => p[1] >= z) < 0 ? r.length - 1 : r.findIndex(p => p[1] >= z));
      const k = (z - r[i - 1][1]) / (r[i][1] - r[i - 1][1]);
      return [lerp(r[i - 1][0], r[i][0], k) - 1, z];
    };
    rack(M, C, onRim, z0, z1, u1 + 0.8, 53.2, 55.4, [-1, 0, 0]);
  }
}

// A light rack from z0 to z1: legs from y `from` up to the two chords at `low` and `high`, braced, its lamps looking the
// way `face`. `onLine(z)` is the plan point.
function rack(M, C, onLine, z0, z1, from, low, high, face) {
  const fine = fineOf(M), bays = Math.round((z1 - z0) / (fine > 1 ? 6 : 11)), lamps = fine > 1 ? [0.25, 0.5, 0.75] : [0.5];
  const point = (k, y, off = 0) => { const p = onLine(lerp(z0, z1, k / bays)); return [p[0] + face[0] * off, y, p[1]]; };
  for (let k = 0; k < bays; k++) {
    for (const y of [low, high]) bar(M, point(k, y), point(k + 1, y), 0.42, C.steel, k === 0, k === bays - 1);
    bar(M, point(k, low), point(k + 1, high), 0.26, C.steel, false, false);
    for (const s of lamps) {
      const w = fine > 1 ? 0.09 : 0.3;
      for (const y of [low, high]) bar(M, point(k + s - w, y, 0.3), point(k + s + w, y, 0.3), 0.66, C.paint);
    }
  }
  for (let k = 0; k <= bays; k++) {
    bar(M, point(k, low), point(k, high), 0.3, C.steel, false, false);
    if (k % 2 === 0 || k === bays) {
      bar(M, point(k, from), point(k, low), 0.6, C.steel, k === 0 || k === bays, true); // thicker than the chord it meets
      bar(M, point(k, from, -2.4), point(k, low - 1), 0.34, C.steel, true, false); // its foot hangs out past the wall
    } else if (fine > 1) bar(M, point(k, from), point(k, low), 0.3, C.steel, false, false);
  }
}

// ---- the west stand

function westStand(M, C, ground, ring) {
  const W = WEST;
  const rimY = t => {
    const lengths = W.rim.slice(1).map((p, i) => Math.hypot(p[0] - W.rim[i][0], p[1] - W.rim[i][1])), all = lengths.reduce((a, b) => a + b, 0);
    let s = t * all, i = 0;
    while (i < lengths.length - 1 && s > lengths[i]) s -= lengths[i++];
    return lerp(W.y[i], W.y[i + 1], s / lengths[i]);
  };
  const plan = (t, a) => mid(along(W.foot, t), along(W.rim, t), a);
  const height = (t, a) => lerp(FOOT, rimY(t), a);
  const line = a => t => at3(plan(t, a), height(t, a));
  const st = stations(lengthOf(W.foot), 12);

  ringWall(M, ground, ring, 3, 21, () => FOOT, C.precast, { coping: coping(M, C) });
  panels(M, C, ground, ring, 3, 21);
  footDeck(M, C, ground, ring, 3, 21, p => atZ(W.foot, p[1]), [-0.6, 0], FOOT);
  seats(M, C, st, line(0), line(1), 22);
  for (let k = 0; k < 9; k++) {
    const t = (k + 0.5) / 9, a = 0.52, p = plan(t, a), q = plan(t, 0), L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[0] - p[0]) / L, 0, (q[1] - p[1]) / L];
    vomitory(M, C, [p[0] + n[0] * 0.4, height(t, a), p[1] + n[2] * 0.4], n, 2.6, 1.7, 5);
  }
  // the end walls, under the seats all the way
  const pts = pairs(ring);
  for (const [p, q, t, flip] of [[plan(0, 0), pts[2], 0, true], [plan(1, 0), pts[22], 1, false]]) {
    const wallTop = a => Math.max(height(t, a) + 1.1, ground(...mid(p, q, a)) + 2.5);
    if (flip) plinth(M, C, ground, q, p, a => wallTop(1 - a)); else plinth(M, C, ground, p, q, wallTop);
    for (let i = 0; i < 6; i++) {
      let a = i / 6, b = (i + 1) / 6;
      if (flip) [a, b] = [b, a];
      const u = mid(p, q, a), v = mid(p, q, b), g = [ground(u[0], u[1]), ground(v[0], v[1])];
      const tops = [a, b].map((e, k) => Math.max(height(t, e) + 1.1, g[k] + 2.5));
      wall(M, u, v, g.map(y => y - DEEP), tops, C.precast, { back: 0.5, cap: C.cream });
    }
  }
  for (const [p, q] of [[plan(0, 0), pts[3]], [pts[21], plan(1, 0)]]) wall(M, p, q, [ground(...p) - DEEP, ground(...q) - DEEP], [p, q].map(v => Math.max(FOOT, ground(...v) + 2.5)), C.precast, { back: 0.5, cap: C.cream });
}

// ---- the press box building

// A band along a face, from h0 to h1: glass with its mullions, or a plain course.
function ribbon(M, C, f, s0, s1, h0, h1, pitch = 3.4) {
  const fine = M.dress?.fine ?? 1;
  M.rect(f, s0, s1, h0, h1, 0.07, C.glazing);
  const n = Math.max(1, Math.round((s1 - s0) / (fine > 1 ? pitch * 0.6 : pitch * 2.6)));
  for (let i = 0; i <= n; i++) {
    const s = lerp(s0, s1, i / n);
    M.rect(f, Math.max(s0, s - 0.07), Math.min(s1, s + 0.07), h0, h1, 0.11, C.precastDim);
  }
}
const ledge = (M, C, f, s0, s1, h, out = 0.35, col = C.cream) => M.block(f, s0, s1, h, h + 0.35, 0, out, col);
// Three narrow windows in one stone surround, as on the back of the building.
function grouped(M, C, f, s, h, n = 3, w = 0.75, tall = 1.9) {
  for (let i = 0; i < n; i++) {
    const c = s + (i - (n - 1) / 2) * (w + 0.45);
    windowAt(M, { glass: C.glazing, frame: C.precastDark }, f, c, { w, sill: h, head: h + tall });
    if (fineOf(M) > 1) M.rect(f, c - w / 2 - 0.1, c + w / 2 + 0.1, h + tall, h + tall + 0.16, 0.08, C.precastDim);
  }
}

// The back of the building, edge by edge round the west: ring points 22 to 38 and on to 2.
function pressBack(M, C, ground, ring) {
  const pts = pairs(ring), fine = M.dress?.fine ?? 1;
  const faceAt = (a, b) => faceOf(pts[a], pts[b]);
  const lowest = f => Math.min(...[0, 0.5, 1].map(k => ground(f.at(f.length * k, 0)[0], -f.at(f.length * k, 0)[2])));
  const precast = (f, s0, s1, h0, h1) => {
    M.rect(f, s0, s1, h0, h1, 0, C.precast);
    if (h1 - h0 < 3) return;
    for (let y = h0 + 3.9; y < h1 - 0.5; y += 3.9) M.rect(f, s0, s1, y, y + 0.09, 0.05, C.precastDim); // the panels' joints
    if (fine > 1) for (const s of spread(s1 - s0, 4.8)) M.rect(f, s0 + s - 0.04, s0 + s + 0.04, h0, h1, 0.055, C.precastDim);
  };
  const base = (f, top) => { stonework(M, C, f, 0, f.length, lowest(f) - DEEP, top); ledge(M, C, f, 0, f.length, top, 0.2); };
  const cap = f => { M.block(f, 0, f.length, PRESS.parapet - 0.6, PRESS.parapet + 0.05, -0.55, 0.3, C.cream); M.parapet(f, 0, f.length, PRESS.roof, PRESS.parapet - 0.55, C.precast); };

  // the sides of the outline that are not a tower's or the entrance's
  const edges = [];
  for (let k = 22; k !== 2; k = (k + 1) % pts.length) edges.push(k);
  for (const k of edges) {
    const j = (k + 1) % pts.length;
    if (k >= 29 && k <= 33) continue; // the towers and the entrance between them
    const f = faceAt(k, j), L = f.length, y = lowest(f);
    if (L < 0.6) { stonework(M, C, f, 0, L, y - DEEP, y + 5); precast(f, 0, L, y + 5, PRESS.parapet); continue; }
    if (k === 26 || k === 27) { colonnade(M, C, ground, f); cap(f); continue; }
    const top = Math.min(17, y + 6);
    base(f, top);
    precast(f, 0, L, top, PRESS.parapet);
    cap(f);
    if (k === 35 || k === 36) { // north of the towers: long bands of glass
      for (const h of [20, 25, 30, 35, 40]) if (L > 3) { ribbon(M, C, f, 0.7, L - 0.7, h, h + 2.6); ledge(M, C, f, 0.4, L - 0.4, h - 0.4, 0.18); }
    } else if (L > 4) {
      for (const h of [21.5, 26.5, 31.5, 36, 40]) for (const s of spread(L, 5.4)) grouped(M, C, f, s, h, L > 8 ? 3 : 2);
    }
  }
}
const spread = (length, pitch) => {
  const n = Math.max(1, Math.floor(length / pitch));
  return Array.from({ length: n }, (_, i) => (length * (i + 0.5)) / n);
};

// The south part's open lower storeys: tall columns on the outline, galleries behind them and a dark back, over a wall on
// the outline that stops the player.
function colonnade(M, C, ground, f) {
  const L = f.length, DEPTH = 4.5, TOP = 27;
  const g = s => ground(f.at(s, 0)[0], -f.at(s, 0)[2]);
  const floor = Math.max(g(0), g(L)) + 3;
  stonework(M, C, f, 0, L, Math.min(g(0), g(L)) - DEEP, floor);
  M.block(f, 0.04, L - 0.04, floor, floor + 0.3, -0.5, 0.25, C.cream);
  M.poly([f.at(0, floor, 0), f.at(L, floor, 0), f.at(L, floor, -DEPTH), f.at(0, floor, -DEPTH)], [0, 1, 0], C.concrete);
  M.rect(f, 0, L, floor, TOP, -DEPTH, C.void);
  M.poly([f.at(0, TOP, 0), f.at(L, TOP, 0), f.at(L, TOP, -DEPTH), f.at(0, TOP, -DEPTH)], [0, -1, 0], C.soffit);
  for (const [s, way] of [[0, 1], [L, -1]]) {
    for (const side of [way, -way]) M.poly([f.at(s, floor, 0), f.at(s, floor, -DEPTH), f.at(s, TOP, -DEPTH), f.at(s, TOP, 0)], f.along.map(v => v * side), C.precastDim);
  }
  M.block(f, 0.04, L - 0.04, 19.6, 21, -DEPTH, -0.5, C.precastDim); // a gallery
  const n = Math.max(1, Math.round(L / 6.2));
  for (let i = 0; i <= n; i++) {
    const s = Math.min(L - 0.57, Math.max(0.57, (L * i) / n)); // clear of the end faces
    M.block(f, s - 0.55, s + 0.55, floor, TOP, -1.1, 0.02, C.precast);
  }
  // the storeys above, with their grouped windows
  M.rect(f, 0, L, TOP, PRESS.parapet, 0, C.precast);
  ledge(M, C, f, 0, L, TOP, 0.4, C.precast);
  M.rect(f, 0.6, L - 0.6, TOP + 0.9, TOP + 2.7, 0.07, C.glazing);
  for (let y = TOP + 3.9; y < PRESS.parapet - 0.5; y += 3.9) M.rect(f, 0, L, y, y + 0.09, 0.05, C.precastDim);
  for (const h of [32.5, 37, 40.5]) for (const s of spread(L, 5.4)) grouped(M, C, f, s, h);
}

// The west entrance between the two front towers: four arched bays on stone piers under one broad, blank stone arch, a row
// of square windows over it and ribbon glass above.
function entrance(M, C, ground, ring) {
  const pts = pairs(ring), f = faceOf(pts[31], pts[32]), L = f.length, fine = M.dress?.fine ?? 1;
  const y = ground(f.at(L / 2, 0)[0], -f.at(L / 2, 0)[2]);
  stonework(M, C, f, 0, L, y - DEEP - 1, 26);
  // the ring springs from the towers' own faces, at s = 0 and s = L, so it needs no ends
  const spring = y + 4.2, riseBig = 4.4, thick = 2;
  const R = ((L / 2) ** 2 + riseBig ** 2) / (2 * riseBig), centre = spring + riseBig - R;
  const intrados = s => centre + Math.sqrt(R * R - (s - L / 2) ** 2);
  // the four bays between five piers, those at the towers half as wide
  const end = 0.9, pier = 1.7, w = (L - 2 * end - 3 * pier) / 4;
  const glass = { glass: C.glazing, frame: C.precastDim, surround: C.cream };
  for (let i = 0; i < 4; i++) {
    const s = end + w / 2 + i * (w + pier), crown = intrados(s) - 0.4;
    windowAt(M, glass, f, s, { w: w - 0.5, sill: y + 0.15, head: crown, rise: 2.6, lights: fine > 1 ? 6 : 4, transom: Math.min(y + 3.2, crown - 2.6), surround: 0.25, recess: 0.12 });
  }
  const piers = [[0, end], ...[1, 2, 3].map(i => [end + i * (w + pier) - pier, end + i * (w + pier)]), [L - end, L]];
  for (const [s0, s1] of piers) {
    // the pale shaft, into the ring, over a base of stone with its cap
    const a0 = Math.max(0, s0 + 0.2), a1 = Math.min(L, s1 - 0.2);
    M.block(f, a0, a1, y + 2.95, Math.min(intrados(a0), intrados(a1)) + 0.15, 0, 0.4, C.cream);
    M.block(f, s0, s1, y - DEEP, y + 2.6, 0, 0.42, C.stone[1]);
    M.block(f, Math.max(0, s0 - 0.1), Math.min(L, s1 + 0.1), y + 2.6, y + 2.95, 0, 0.52, C.cream);
  }
  // the broad ring
  const n = 24;
  const inner = archPoints(L / 2, L, spring, riseBig, n);
  for (let i = 0; i < n; i++) {
    const [s0, h0] = inner[i], [s1, h1] = inner[i + 1];
    M.on(f, [[s0, h0], [s1, h1], [s1, h1 + thick], [s0, h0 + thick]], 0.62, C.cream);
    M.poly([f.at(s0, h0, 0), f.at(s1, h1, 0), f.at(s1, h1, 0.62), f.at(s0, h0, 0.62)], [0, -1, 0], C.precastDim);
    M.poly([f.at(s0, h0 + thick, 0), f.at(s1, h1 + thick, 0), f.at(s1, h1 + thick, 0.62), f.at(s0, h0 + thick, 0.62)], [0, 1, 0], C.cream);
  }
  // the row of square windows
  for (let i = 0; i < 8; i++) {
    const s = L / 2 + (i - 3.5) * 3.9;
    windowAt(M, { glass: C.glazing, frame: C.darkSteel, surround: C.cream }, f, s, { w: 2.2, sill: 22.4, head: 24.7, surround: 0.18 });
  }
  // above: ribbon glass in pale bands, up to the middle block's top
  M.rect(f, 0, L, 26, PRESS.middle, 0, C.precast);
  ledge(M, C, f, 0, L, 25.8, 0.4);
  for (const [h0, h1] of [[27.2, 30.2], [31.6, 34.6], [36, 39.2], [40.8, 43.8], [45.4, 47.8]]) {
    ribbon(M, C, f, 0.5, L - 0.5, h0, h1);
    ledge(M, C, f, 0, L, h1 + 0.1, 0.22, C.precastDim);
  }
  for (let i = 1; i < 6; i++) M.block(f, (L * i) / 6 - 0.18, (L * i) / 6 + 0.18, 26.2, PRESS.middle, 0, 0.45, C.cream);
  M.block(f, 0, L, PRESS.middle - 0.5, PRESS.middle + 0.5, -0.55, 0.3, C.cream);
}

// One stone tower: grey stone below, pale panels above with dark stone set in, and a crenellated top.
function tower(M, C, ground, corners, from) {
  const faces = corners.map((p, i) => faceOf(p, corners[(i + 1) % 4]));
  const foot = from ?? Math.min(...corners.map(p => ground(...p))) - DEEP, top = PRESS.towerTop;
  for (const f of faces) {
    const L = f.length;
    stonework(M, C, f, 0, L, foot, PRESS.stone);
    M.rect(f, 0, L, from ?? PRESS.stone, top - 2.2, 0, C.precast);
    for (const e of from ? [] : [0, L - 1.5]) stonework(M, C, { ...f, at: (s, h, p = 0) => f.at(s + e, h, p + 0.22) }, 0, 1.5, foot, PRESS.stone);
    for (const e of from ? [] : [0, L - 1.5]) { // the corner pilasters
      M.block(f, e, e + 1.5, PRESS.stone, top - 2.2, 0, 0.22, C.precast);
      for (const [s, way] of [[e, -1], [e + 1.5, 1]]) M.poly([f.at(s, foot, 0), f.at(s, foot, 0.22), f.at(s, PRESS.stone, 0.22), f.at(s, PRESS.stone, 0)], f.along.map(v => v * way), C.stone[0]);
    }
    if (!from) {
      for (const h of [31.6, 37.4, 43.2]) { M.rect(f, 2.2, L - 2.2, h, h + 4.4, 0.08, C.dark); ledge(M, C, f, 1.9, L - 1.9, h - 0.35, 0.18); }
      ledge(M, C, f, -0.3, L + 0.3, PRESS.stone - 0.1, 0.45);
    }
    ledge(M, C, f, -0.35, L + 0.35, 49.6, 0.5);
    M.rect(f, 3.2, L - 3.2, 50.4, 52.4, 0.07, C.void);
    ledge(M, C, f, -0.25, L + 0.25, top - 2.5, 0.35);
    // the merlons
    const n = Math.max(3, Math.round(L / 2.8)), step = L / (n - 0.45);
    for (let i = 0; i < n; i++) {
      const s = i * step;
      M.block(f, s, Math.min(L, s + step * 0.55), top - 2.15, top, -0.6, 0.12, C.precast);
    }
    M.parapet(f, 0, L, PRESS.roof, top - 2.15, C.precastDim);
  }
  poly(M, corners.map(p => at3(p, top - 2.3)), UP, C.roof);
}

// The side toward the field, the roofs, the taller middle and the racks on the roof.
function pressFront(M, C, ground, ring) {
  const pts = pairs(ring), { rim, y } = WEST, P = PRESS;
  // the face over the stand: a shaded opening at the top of the seats, then bands of glass in pale precast
  for (let i = 0; i + 1 < rim.length; i++) {
    const f = faceOf(rim[i], rim[i + 1]), L = f.length, y0 = y[i], y1 = y[i + 1];
    M.on(f, [[0, y0 - 1.2], [L, y1 - 1.2], [L, 26], [0, 26]], 0, C.void);
    M.rect(f, 0, L, 26, P.parapet, 0, C.precast);
    for (const s of spread(L, 6)) M.rect(f, s - 0.3, s + 0.3, Math.max(y0, y1) - 0.3, 26, 0.1, C.precast);
    ledge(M, C, f, 0, L, 25.6, 0.9, C.precast);
    for (const [h0, h1, pitch] of [[26.6, 29.4, 2.6], [31, 34.2, 3.2], [35.8, 39, 3.2], [40.3, 42.8, 2.6]]) {
      ribbon(M, C, f, 0.15, L - 0.15, h0, h1, pitch);
      ledge(M, C, f, 0, L, h1 + 0.15, 0.5, C.precast);
    }
    M.block(f, 0, L, P.parapet - 0.5, P.parapet + 0.05, -0.55, 0.25, C.cream);
    M.parapet(f, 0, L, P.roof, P.parapet - 0.45, C.precast);
  }
  // the roof: the rim line, then round the back
  const outline = [...rim.map(p => [...p]), ...pts.slice(23), ...pts.slice(0, 2)].flat();
  for (const tri of triangulate(outline)) poly(M, tri.map(i => [outline[2 * i], P.roof, outline[2 * i + 1]]), UP, C.roof);

  // the taller middle block, its field side standing a little proud over the stand
  const [a, b, c, d] = P.middleRing;
  for (const [p, q] of [[a, b], [b, c], [c, d]]) {
    const f = faceOf(p, q), L = f.length, from = p === b ? 42.8 : P.roof;
    M.rect(f, 0, L, from, P.middle, 0, C.precast);
    if (L > 8) ribbon(M, C, f, 0.5, L - 0.5, 45.5, 47.9, 2.8);
    M.block(f, -0.2, L + 0.2, P.middle - 0.5, P.middle + 0.5, -0.55, 0.3, C.cream);
  }
  const back = faceOf(b, c);
  M.poly([back.at(0, 42.8, 0), back.at(back.length, 42.8, 0), back.at(back.length, 42.8, -1.2), back.at(0, 42.8, -1.2)], [0, -1, 0], C.soffit);
  poly(M, [a, b, c, d].map(p => [p[0], P.middle, p[1]]), UP, C.roof);
  // a long plant room on top of the middle
  box(M, 276, 293, P.middle, P.middle + 2.2, 833, 862, C.precast);

  // the racks on the roof
  for (const [z0, z1] of P.racks) {
    const onLine = z => {
      const i = Math.max(1, rim.findIndex(p => p[1] >= z) < 0 ? rim.length - 1 : rim.findIndex(p => p[1] >= z));
      return [lerp(rim[i - 1][0], rim[i][0], (z - rim[i - 1][1]) / (rim[i][1] - rim[i - 1][1])) - 3, z];
    };
    rack(M, C, onLine, z0, z1, P.roof, 47.6, 49.4, [1, 0, 0]);
  }
}

// ---- the south stand

// A bank of the south stand from depth z0 to z1, rising from y0 to y1 in `steps` steps, as seats() draws them, but each
// row keeps to the outline at its own depth: `inner(z)` is its two sides there, and `breaks` the depths where they turn or
// step, at which a row's board is cut.
function southBank(M, C, st, inner, breaks, [z0, z1], [y0, y1], steps) {
  const cut = (a, b) => [a, ...breaks.filter(z => z > a + 0.01 && z < b - 0.01), b];
  const x = (z, t) => { const [x0, x1] = inner(z); return lerp(x0 + 0.1, x1 - 0.1, t); };
  const Y = a => lerp(y0, y1, a), Z = a => lerp(z0, z1, a);
  // a quad from depth a to depth b, its sides taken just inside its own ends, between the fractions s and t across
  const quad = (a, b, ya, yb, s, t, col) => sheet(M, [[x(a + 0.02, s), ya, a], [x(a + 0.02, t), ya, a], [x(b - 0.02, t), yb, b], [x(b - 0.02, s), yb, b]], UP, col);
  for (let i = 0; i + 1 < st.t.length; i++) {
    const [s, t] = [st.t[i], st.t[i + 1]];
    for (let k = 0; k < steps; k++) {
      const a = k / steps, b = (k + 1) / steps, up = a + (b - a) * RISER, front = Z(a) + 0.02;
      sheet(M, [[x(front, s), Y(a), Z(a)], [x(front, t), Y(a), Z(a)], [x(front, t), Y(up), Z(a)], [x(front, s), Y(up), Z(a)]], [0, 0, -1], k % 2 ? C.benchAlt : C.bench);
      const zs = cut(Z(a), Z(b)), y = z => lerp(Y(up), Y(b), (z - Z(a)) / (Z(b) - Z(a)));
      for (let j = 0; j + 1 < zs.length; j++) quad(zs[j], zs[j + 1], y(zs[j]), y(zs[j + 1]), s, t, C.benchShade);
    }
  }
  // the aisles, over the benches' edges
  const zs = cut(z0, Z(1 - 1 / steps)), y = z => Y((z - z0) / (z1 - z0) + RISER / steps) + 0.03;
  for (const c of st.aisles) for (let j = 0; j + 1 < zs.length; j++) quad(zs[j], zs[j + 1], y(zs[j]), y(zs[j + 1]), c - st.half, c + st.half, C.aisle);
}

function southStand(M, C, ground, ring) {
  const S = SOUTH, pts = pairs(ring);
  // the ring's two sides at the depth z
  const sides = z => {
    const xs = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if ((p[1] - z) * (q[1] - z) <= 0 && p[1] !== q[1]) xs.push(lerp(p[0], q[0], (z - p[1]) / (q[1] - p[1])));
    });
    return [Math.min(...xs), Math.max(...xs)];
  };
  // the sides as seen from the middle of the stand: the first edge of the ring each way, so that nothing crosses a notch
  const inner = z => {
    let x0 = -Infinity, x1 = Infinity;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if ((p[1] - z) * (q[1] - z) > 0 || p[1] === q[1]) return;
      const x = lerp(p[0], q[0], (z - p[1]) / (q[1] - p[1]));
      if (x < FIELD.x) x0 = Math.max(x0, x); else x1 = Math.min(x1, x);
    });
    return [x0, x1];
  };
  const breaks = [...new Set(pts.map(p => p[1]))].sort((a, b) => a - b);
  // behind the dark back the upper deck hangs out over the outline's notches, to its outermost sides
  const reach = z => (z > S.core ? sides(z) : inner(z));
  const line = (z, y) => { const [x0, x1] = inner(z); return t => [lerp(x0 + 0.1, x1 - 0.1, t), y, z]; };
  const st = stations(84, 12);

  ringWall(M, ground, ring, 0, 5, () => S.lower.y[0], C.precast, { coping: coping(M, C) });
  footDeck(M, C, ground, ring, 0, 5, p => [p[0], S.foot], [0, 0.6], S.lower.y[0]);
  southBank(M, C, st, inner, breaks, S.lower.z, S.lower.y, 9);
  strip(M, st, line(S.lower.z[1], S.lower.y[1]), line(S.middle.z[0], S.middle.y[0]), C.concrete);
  southBank(M, C, st, inner, breaks, S.middle.z, S.middle.y, 6);
  strip(M, st, line(S.middle.z[1], S.middle.y[1]), line(S.suite, S.middle.y[1]), C.concrete);

  // the dark glazed suites under the upper deck, and the deck's edge over them
  const face = z => { const [x0, x1] = sides(z); return faceOf([x0, z], [x1, z]); }; // looking north, at the field
  const s = face(S.suite), L = s.length;
  M.rect(s, 0, L, S.middle.y[1], S.deck.y[0], 0, C.precastDim);
  ribbon(M, C, s, 0.4, L - 0.4, 17, 21.3, 3.6);
  for (let i = 1; i < 8; i++) M.block(s, (L * i) / 8 - 0.25, (L * i) / 8 + 0.25, 16, 22, 0, 0.3, C.precast);
  const d = face(S.deck.z[0]);
  M.block(d, 0, d.length, S.deck.y[0], S.deck.y[1], -(S.deck.z[1] - S.deck.z[0]), 0, C.precast);
  M.rect(d, 0, d.length, S.deck.y[1] - 0.25, S.deck.y[1], 0.06, C.cream);
  const r = face(S.deck.z[1]);
  M.rect(r, 0, r.length, S.deck.y[1], S.upper.y[0], 0, C.precast);
  for (const x of spread(r.length, 14.5)) { M.rect(r, x - 1.5, x + 1.5, S.deck.y[1], S.upper.y[0] - 0.3, 0.06, C.void); M.block(r, x - 1.9, x + 1.9, S.upper.y[0] - 0.3, S.upper.y[0] + 1.3, -0.6, 0.35, C.precast); }
  const [z0, z1] = S.upper.z, high = z => lerp(...S.upper.y, (z - z0) / (z1 - z0));
  southBank(M, C, st, reach, breaks, S.upper.z, S.upper.y, 14);
  // the lower tunnel's dark mouth in the middle of the field wall
  const mouth = faceOf([372, 906.08], [378, 905.84]), at = ground(375, 906);
  M.rect(mouth, 0.7, 5.3, at - 0.3, at + 2.45, 0.1, C.void);
  M.block(mouth, 0.3, 0.7, at - 0.3, at + 2.45, -0.3, 0.3, C.cream);
  M.block(mouth, 5.3, 5.7, at - 0.3, at + 2.45, -0.3, 0.3, C.cream);
  M.block(mouth, 0.3, 5.7, at + 2.45, at + 2.86, -0.3, 0.35, C.cream);
  // openings in the two upper banks
  for (const [band, a, count] of [[S.upper, 0.3, 7], [S.lower, 0.55, 1]]) {
    const z = lerp(...band.z, a), y = lerp(...band.y, a), [x0, x1] = sides(z);
    for (let i = 0; i < count; i++) vomitory(M, C, [lerp(x0, x1, (i + 0.5) / count), y, z - 0.45], [0, 0, -1], 2.6, 1.8, 3);
  }

  // the rim: from the last row out to the outline, a deep beam and parapet along it
  const back = pts.slice(11, 21);                 // east to west
  const top = S.upper.y[1];
  const edgeLine = [[sides(S.upper.z[1])[1], S.upper.z[1]], ...back.slice(1, -1).map(([x, z]) => [x, Math.max(z, S.upper.z[1] + 0.5)]), [sides(S.upper.z[1])[0], S.upper.z[1]]];
  // the deck ends inside the thickness of the parapet, not on its outer face, where the two showed as a row of dashes
  const out = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); return L < 0.01 ? [0, 0] : [(q[1] - p[1]) / L, (p[0] - q[0]) / L]; };
  const flat = edgeLine.flatMap((p, i) => {
    const a = i ? out(edgeLine[i - 1], p) : out(p, edgeLine[1]), b = i + 1 < edgeLine.length ? out(p, edgeLine[i + 1]) : a;
    const n = [a[0] + b[0], a[1] + b[1]], k = 0.25 / Math.max(0.6, Math.hypot(...n) ** 2 / 2); // a mitred corner
    const end = i === 0 || i === edgeLine.length - 1; // the ends stay on the last row
    return [p[0] - n[0] * k, end ? p[1] : p[1] - n[1] * k];
  });
  for (const tri of triangulate(flat)) { // from above, and from underneath where it hangs out past the last row
    const points = tri.map(i => [flat[2 * i], top, flat[2 * i + 1]]);
    poly(M, points, UP, C.concrete);
    poly(M, points, DOWN, C.soffit);
  }
  for (let i = 0; i + 1 < edgeLine.length; i++) {
    wall(M, edgeLine[i], edgeLine[i + 1], [top - 2.3, top - 2.3], [top + 1.6, top + 1.6], C.precast, { back: 0.5, cap: C.cream, under: true });
  }
  // under it: a dark back, curved raking ribs from columns out to the rim, and three galleries
  const soffit = z => lerp(S.upper.y[0], S.upper.y[1], (z - S.upper.z[0]) / (S.upper.z[1] - S.upper.z[0])) - 1.8;
  // the underside keeps to the sides' steps too
  const under = [S.core, ...S.upper.jogs.filter(z => z > S.core), S.upper.z[1]];
  for (let i = 0; i + 1 < under.length; i++) {
    const at = (z, inward) => { const [x0, x1] = sides(z + inward); return t => [lerp(x0 + 0.1, x1 - 0.1, t), soffit(z), z]; };
    strip(M, st, at(under[i], 0.05), at(under[i + 1], -0.05), C.soffit, DOWN);
  }
  // the step between the last row's underside and the rim's deck
  const last = sides(S.upper.z[1] - 0.05);
  wall(M, [last[1], z1], [last[0], z1], [soffit(z1), soffit(z1)], [top, top], C.soffit);
  // the dark back, its ends inside the thickness of the side walls
  const [left, right] = sides(S.core), core = faceOf([right - 0.05, S.core], [left + 0.05, S.core]);
  const foot = ground(375, S.core) - DEEP - 1.5;
  M.rect(core, 0, core.length, foot, soffit(S.core), 0, C.void);
  // and from the north: past a step of the sides it can be looked at from behind
  sheet(M, [core.at(0, foot), core.at(core.length, foot), core.at(core.length, soffit(S.core)), core.at(0, soffit(S.core))].map(F).map(([x, y, z]) => [x, y, z - 0.05]), [0, 0, -1], C.void);
  const [x0, x1] = sides(958);
  const n = fineOf(M) > 1 ? 11 : 8;
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0 + 2.5, x1 - 2.5, i / n), g = ground(x, 958);
    const rib = [[958.5, g - DEEP], [958.5, g + 8], [959.3, 22], [961, 29], [963.6, 35], [965.2, top - 1.6]];
    for (let k = 0; k + 1 < rib.length; k++) bar(M, [x, rib[k][1], rib[k][0]], [x, rib[k + 1][1], rib[k + 1][0]], 1.15, C.precast, k > 0, true); // its foot is in the ground
    bar(M, [x, soffit(S.core) - 0.4, S.core], [x, soffit(S.upper.z[1]) - 0.3, S.upper.z[1]], 0.8, C.precast, false, true);
  }
  for (const [y, z, w] of [[14, 964.6, 0.42], [21, 965, 0.34], [28, 964.4, 0.22]]) {
    const [a, b] = sides(960), c = (a + b) / 2, half = (b - a) * w;
    box(M, c - half, c + half, y, y + 0.5, S.core, z, C.precast, true);
    box(M, c - half, c + half, y + 0.5, y + 1.7, z - 0.35, z, C.precast);
  }
  // the wall below, on the outline, and the sides
  ringWall(M, ground, ring, 11, 20, p => ground(p[0], p[1]) + 3.2, C.dark, { back: 0.5, coping: coping(M, C) });
  const rise = z => (z <= S.lower.z[0] ? S.lower.y[0] : z <= S.lower.z[1] ? lerp(...S.lower.y, (z - S.lower.z[0]) / (S.lower.z[1] - S.lower.z[0]))
    : z <= S.middle.z[0] ? S.middle.y[0] : z <= S.middle.z[1] ? lerp(...S.middle.y, (z - S.middle.z[0]) / (S.middle.z[1] - S.middle.z[0]))
    : z < S.deck.z[0] ? S.middle.y[1] : z < S.deck.z[1] ? S.deck.y[1] : lerp(...S.upper.y, Math.min(1, (z - S.upper.z[0]) / (S.upper.z[1] - S.upper.z[0]))));
  for (const [from, to] of [[5, 11], [20, 0]]) sideWalls(M, C, ground, pts, from, to, rise, S);
}

// The south stand's sides follow its outline: solid under the seats down to the dark back, and behind that open, a beam
// under the upper deck's edge over a low wall.
function sideWalls(M, C, ground, pts, from, to, rise, S) {
  const n = pts.length, marks = [S.lower.z[0], S.lower.z[1], S.middle.z[0], S.middle.z[1], S.deck.z[0], S.deck.z[1], S.core, S.upper.z[1]];
  for (let k = from; k !== to; k = (k + 1) % n) {
    const p = pts[k], q = pts[(k + 1) % n], dz = q[1] - p[1];
    const cuts = [0, 1, ...marks.map(z => (z - p[1]) / dz).filter(a => a > 0.001 && a < 0.999)];
    const L = Math.hypot(q[0] - p[0], dz);
    for (let i = 1; i * 6 < L; i++) cuts.push((i * 6) / L);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const u = mid(p, q, cuts[i]), v = mid(p, q, cuts[i + 1]), m = (u[1] + v[1]) / 2;
      if (Math.hypot(v[0] - u[0], v[1] - u[1]) < 0.02) continue;
      const g = [ground(u[0], u[1]), ground(v[0], v[1])];
      // the height of each end, taken from inside the piece so that a step in the profile stays a step
      const h = [u, v].map(e => rise(e[1] + (m - e[1]) * 0.002) + 1.1);
      const tops = h.map((t, j) => Math.max(t, g[j] + 2.5));
      if (m <= S.core || m > S.upper.z[1] + 4) wall(M, u, v, g.map(y => y - DEEP), m > S.core ? g.map(y => y + 3.2) : tops, C.precast, { back: 0.5, cap: C.cream });
      else {
        wall(M, u, v, g.map(y => y - DEEP), g.map(y => y + 3.2), C.precast, { back: 0.5, cap: C.cream });
        wall(M, u, v, h.map(t => t - 3), tops, C.precast, { back: 0.5, cap: C.cream });
        const dx = v[0] - u[0], dz2 = v[1] - u[1], len = Math.hypot(dx, dz2), o = [-dz2 / len * 0.5, dx / len * 0.5];
        sheet(M, [at3(u, h[0] - 3), at3(v, h[1] - 3), at3([v[0] + o[0], v[1] + o[1]], h[1] - 3), at3([u[0] + o[0], u[1] + o[1]], h[0] - 3)], DOWN, C.soffit);
      }
    }
  }
}

// ---- the north end: the bleacher on open steel, and the board on its two legs

function northEnd(M, C, ground, ring) {
  const N = NORTH, B = BOARD, pts = pairs(ring);
  const foot = t => [lerp(...N.foot.x, t), N.foot.y, N.foot.z], rim = t => [lerp(...N.rim.x, t), N.rim.y, N.rim.z];
  const st = stations(66, 11);
  ringWall(M, ground, ring, 5, 0, () => N.foot.y, C.precast, { back: 0.45, coping: coping(M, C) });
  // the deck before the seats is the outline's own ground south of their foot, so that it lies over no notch of the outline
  // and ends on walls that are there already
  const z = N.foot.z - 0.6, crossing = (i, j) => [lerp(pts[i][0], pts[j][0], (z - pts[i][1]) / (pts[j][1] - pts[i][1])), z];
  const deck = [crossing(6, 7), ...pts.slice(7, 23), crossing(22, 23)].flat();
  for (const tri of triangulate(deck)) poly(M, tri.map(i => [deck[2 * i], N.foot.y, deck[2 * i + 1]]), UP, C.concrete);
  seats(M, C, st, foot, rim, 16);
  const low = (t, a) => { const p = foot(t), q = rim(t); return [lerp(p[0], q[0], a), lerp(p[1], q[1], a) - 0.75, lerp(p[2], q[2], a)]; };
  // from below: the boards in bands, raking beams under them and two flights of stairs, as open steelwork reads
  const BANDS = 8;
  for (let k = 0; k < BANDS; k++) strip(M, st, t => low(t, k / BANDS), t => low(t, (k + 1) / BANDS), k % 2 ? C.underSeat : C.darkSteel, DOWN);
  strip(M, st, t => low(t, 1), rim, C.darkSteel, [0, 0, -1]);
  // its sides: the slope's edge as a beam, open below
  for (const [t, way] of [[0, -1], [1, 1]]) {
    const p = foot(t), q = rim(t);
    sheet(M, [[p[0], p[1] - 0.8, p[2]], [q[0], q[1] - 0.8, q[2]], [q[0], q[1] + 0.7, q[2]], [p[0], p[1] + 0.7, p[2]]], [way, 0, 0], C.darkSteel);
    sheet(M, [[p[0], p[1] - 0.8, p[2]], [q[0], q[1] - 0.8, q[2]], [q[0], q[1] + 0.7, q[2]], [p[0], p[1] + 0.7, p[2]]], [-way, 0, 0], C.darkSteel);
    bar(M, [p[0], p[1] + 1.2, p[2]], [q[0], q[1] + 1.2, q[2]], 0.26, C.steel);
  }
  // steel legs and braces
  const legs = fineOf(M) > 1 ? 10 : 7;
  for (let i = 0; i <= legs; i++) {
    const t = i / legs;
    for (const a of [0.34, 0.66, 0.99]) {
      const p = low(t, a), g = ground(p[0], p[2]);
      if (p[1] - g > 0.6) bar(M, [p[0], g - DEEP, p[2]], p, 0.38, C.darkSteel, false, false);
    }
    const under = a => { const p = low(t, a); return [p[0], p[1] - 0.24, p[2]]; };
    bar(M, under(0.03), under(0.99), 0.4, C.underSeat, false, false);
    if (i < legs) {
      const p = low(t, 0.99), q = low((i + 1) / legs, 0.99), g = ground(p[0], p[2]);
      bar(M, [p[0], g + 0.4, p[2]], q, 0.26, C.darkSteel, false, false);
      bar(M, [p[0], lerp(g, p[1], 0.55), p[2]], [q[0], lerp(g, p[1], 0.55), q[2]], 0.26, C.darkSteel, false, false);
    }
  }
  for (const t of [0.27, 0.73]) {
    const [bx, , bz] = low(t, 0.72), top = low(t, 0.9), g = ground(bx, bz);
    const flight = [[bx - 1.1, g - 0.2, bz], [bx + 1.1, g - 0.2, bz], [top[0] + 1.1, top[1] - 0.5, top[2]], [top[0] - 1.1, top[1] - 0.5, top[2]]];
    sheet(M, flight, UP, C.concrete);
    sheet(M, flight, DOWN, C.precastDim);
    for (const e of [-1.1, 1.1]) bar(M, [bx + e, g + 0.9, bz], [top[0] + e, top[1] + 0.3, top[2]], 0.16, C.cream);
  }
  // the top rail
  bar(M, [N.rim.x[0], N.rim.y + 1.2, N.rim.z], [N.rim.x[1], N.rim.y + 1.2, N.rim.z], 0.3, C.steel);
  for (let i = 0; i <= 2 * legs; i += fineOf(M) > 1 ? 1 : 2) { const x = lerp(...N.rim.x, i / (2 * legs)); bar(M, [x, N.rim.y - 0.8, N.rim.z], [x, N.rim.y + 1.2, N.rim.z], 0.26, C.steel); }
  // the outline behind: a plain wall, and the corner stairs' walls
  ringWall(M, ground, ring, 0, 5, p => ground(p[0], p[1]) + 3.3, C.precastDim, { back: 0.45, coping: coping(M, C) });

  // the board: a dark frame round a blank screen, a speaker stack at each side, on two legs
  const [z0, z1] = B.z, [x0, x1] = B.x, [y0, y1] = B.y;
  box(M, x0, x1, y0, y1, z0, z1, C.darkSteel, true);
  const north = faceOf([x0, z0], [x1, z0]);
  for (const h of [y0 + 0.4, y0 + 6, y0 + 12, y1 - 0.9]) M.rect(north, 0, north.length, h, h + 0.5, 0.08, C.steel);
  for (let i = 0; i <= 6; i++) M.rect(north, Math.min(north.length - 0.4, (north.length * i) / 6), Math.min(north.length, (north.length * i) / 6 + 0.4), y0, y1, 0.14, C.steel);
  const south = faceOf([x1, z1], [x0, z1]);
  M.rect(south, x1 - B.screen.x[1], x1 - B.screen.x[0], ...B.screen.y, 0.12, C.void);
  for (const x of [x0 + 0.5, x1 - 3.3]) {
    for (let y = y0 + 1; y < y1 - 3; y += 3.6) M.rect(south, x1 - x - 2.8, x1 - x, y, y + 3, 0.1, C.steel);
  }
  M.block(south, x1 - B.screen.x[1] - 0.3, x1 - B.screen.x[0] + 0.3, B.screen.y[1] + 0.3, B.screen.y[1] + 0.8, 0, 0.3, C.steel);
  M.block(south, x1 - B.screen.x[1] - 0.3, x1 - B.screen.x[0] + 0.3, B.screen.y[0] - 0.8, B.screen.y[0] - 0.3, 0, 0.3, C.steel);
  for (const x of B.legs) {
    const g = ground(x, 742.6);
    box(M, x - 0.75, x + 0.75, g - DEEP - 1, y0, z1 - 1.5, z1 - 0.3, C.darkSteel);
    bar(M, [x, g + 3, z0 + 0.4], [x, y0, z0 + 0.4], 0.5, C.darkSteel);
  }
}

// ---- the module

// Built once and kept, as Burruss Hall is: it is rebuilt only for another height function, palette, dress or rings.
let kept = null;

function geometryFor(THREE, records, heightAt, palette, dress) {
  const rings = ORDER.map(id => records.find(r => r.id === id)?.rings[0]);
  if (rings.some(r => !r)) throw new Error('the stadium needs its four records in one tile');
  const key = rings.flat().join();
  if (kept && kept.heightAt === heightAt && kept.palette === palette && kept.dress === dress && kept.key === key) return kept.geometry;
  const M = new Mesh3(worldFrame(0), dress), C = colours(THREE, palette), ground = groundOf(heightAt);
  field(M, C, heightAt);
  eastStand(M, C, ground, rings[0]);
  westStand(M, C, ground, rings[1]);
  pressBack(M, C, ground, rings[1]);
  entrance(M, C, ground, rings[1]);
  PRESS.towers.forEach((t, i) => tower(M, C, ground, t, i < 2 ? undefined : PRESS.roof)); // the inner two rise from the roof
  pressFront(M, C, ground, rings[1]);
  southStand(M, C, ground, rings[2]);
  northEnd(M, C, ground, rings[3]);
  kept = { heightAt, palette, dress, key, geometry: M.geometry(THREE) };
  return kept.geometry;
}

function build({ THREE, records, heightAt, palette, material, dress }) {
  const mesh = new THREE.Mesh(geometryFor(THREE, records, heightAt, palette, dress), dress?.material ?? material);
  mesh.matrixAutoUpdate = false; // built in world coordinates
  return mesh;
}

// What stops the player: the four records' own rings, and the two goalposts' posts, which the camera looks over.
function collision({ records, heightAt }) {
  const rings = records.flatMap(r => r.rings);
  const { x, z, ax, az, length } = FIELD;
  for (const s of [-1, 1]) {
    const [px, pz] = onField(x, z, ax, az, s * (length / 2 + POST_BACK));
    const h = 0.25;
    rings.push(low([px - h, pz - h, px + h, pz - h, px + h, pz + h, px - h, pz + h], heightAt(px, pz) + 2.6));
  }
  return rings;
}

const spawn = () => ({ ...ARRIVE });

export default { id: 'lane-stadium', name: 'Lane Stadium', osmIds: [ID], build, collision, spawn };
