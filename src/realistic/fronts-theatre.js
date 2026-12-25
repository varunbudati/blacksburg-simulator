// fronts-theatre.js (Realistic): what only the theatre has, on top of its entry. addFront calls it once the drawn wall is cut
// and restyled and before it draws anything else of the front, so that it can take over a part:
//
//   S        the front: { len, faces, mid (paving at mid front), cut (top of the shop storey), T (flat top or null),
//            top (T, or the lowest drawn wall top), foot (bottom of the wall) }, and the first face's frame, with s from
//            the left end, o out from the wall and y in world metres: at(s, y, o), paving(s, o), quad(s0, s1, y0, y1, o,
//            what), box(s0, s1, y0, y1, o0, o1, what, skip), face([p0, p1, p2, p3] of [s, y, o], toward, what),
//            slope(s0, y0, s1, y1, high, o0, o1, what, skip). `what` is { col, layer }.
//   gives    { ground: true } when it has drawn the whole ground floor from S.foot to S.cut with no hole (the entry's
//            units are then left out). The windows are its own too: the entry's upper groups are not drawn.
//
// The front is one run of wall, so s is the same here as along the front. Heights below are over the paving at mid front.
// Every board is built blank: signs.js hangs the names.
import { panel, rgb, UPPER } from '../world/batch.js';
import { LAYER } from './rules.js';
import style from '../styles/realistic.js';

const RECESS_W = 3.6, RECESS_HIGH = 2.75, DEEP = 2;
const MARQUEE = { low: 3.4, high: 4.8, out: 1.7, flat: 4.6 };
const PIER_IN = 1.7, PIER_OUT = 2.4, HEAD_AT = 2.05; // from the middle of the front
const CENTRE_TOP = 9.3, CENTRE_O = 0.085, PIER_O = 0.1;
const SILL = 4.65, WINDOW_W = 0.87, WINDOW_HIGH = 2.25, APART = 1.15;

export const DOORWAY = RECESS_W; // m: the deep doorway, in the middle of the front

export default function theatre(S, B, dress, entry, { detail }) {
  const { len, mid, cut, T, foot } = S, c = len / 2;
  const paint = (key, layer = LAYER.plaster) => ({ col: rgb(style.fronts[key]), layer });
  const wall = { col: rgb(style.fronts[entry.wall[1]]), layer: LAYER[entry.wall[0]] };
  // a groove or a hollow is the wall itself in shadow
  const shade = (k) => ({ col: wall.col.map((v) => v * k), layer: wall.layer });
  const ctx = {
    S, B, dress, detail, len, mid, cut, T, foot, c, wall, shade,
    dark: paint('frame'), wood: paint('darkWood'), stone: paint('greyStone', LAYER.concrete), head: paint('limestone'),
    brass: paint('awnYellow', LAYER.metal), board: paint('board'), tin: paint('marquee', LAYER.metal), bulb: paint('bulb'),
  };
  entrance(ctx);
  cases(ctx);
  marquee(ctx);
  upper(ctx);
  heads(ctx);
  // the middle of the marquee's three boards, the one over the doors: { from, to, board: [bottom, top, out from the wall] }
  const half = MARQUEE.flat / 2, low = mid + MARQUEE.low, high = mid + MARQUEE.high;
  return { ground: true, board: { from: len / 2 - half + 0.16, to: len / 2 + half - 0.16, board: [low + 0.27, high - 0.2, MARQUEE.out + 0.012] } };
}

// A flat shape on a plane parallel to the wall, fanned from its first corner: corners are [s, y].
function fan({ S }, points, o, what, toward = [0, 0, 1]) {
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b, d] = [points[0], points[i], points[i + 1]].map(([s, y]) => [s, y, o]);
    S.face([a, b, d, d], toward, what);
  }
}

// The deep doorway with its shouldered corners and the two pairs of doors at the back.
function entrance(ctx) {
  const { S, detail, mid, cut, foot, c, len, wall, shade, dark, wood, stone, brass, dress } = ctx;
  const a = c - RECESS_W / 2, b = c + RECESS_W / 2;
  const floor = Math.max(...[a, c, b].flatMap((s) => [S.paving(s, 0.05), S.paving(s, 0.6)])) + 0.01;
  const head = Math.min(floor + RECESS_HIGH, mid + MARQUEE.low - 0.2);
  S.quad(0, a, foot, cut, 0, wall);
  S.quad(b, len, foot, cut, 0, wall);
  S.quad(a, b, head, cut, 0, wall);
  S.face([[a, foot, 0], [a, foot, -DEEP], [a, head, -DEEP], [a, head, 0]], [1, 0, 0], wall);
  S.face([[b, foot, 0], [b, foot, -DEEP], [b, head, -DEEP], [b, head, 0]], [-1, 0, 0], wall);
  S.face([[a, head, 0], [b, head, 0], [b, head, -DEEP], [a, head, -DEEP]], [0, -1, 0], wall);
  S.face([[a, floor, 0], [b, floor, 0], [b, floor, -DEEP], [a, floor, -DEEP]], [0, 1, 0], stone);
  S.quad(a, b, foot, floor, 0, stone);
  // the shoulders: a hollow quarter round out of each jamb, then straight up to the lintel
  const r = 0.28, deep = 0.3, spring = head - 2 * r, n = detail ? 4 : 2;
  for (const [s, way] of [[a, 1], [b, -1]]) {
    const curve = Array.from({ length: n + 1 }, (_, k) => {
      const t = (Math.PI * k) / (2 * n);
      return [s + way * r * (1 - Math.cos(t)), spring + r * Math.sin(t)];
    });
    curve.push([s + way * r, head]);
    fan(ctx, [[s, head], ...curve], 0, wall);
    for (let k = 1; k < curve.length; k++) {
      const [s0, y0] = curve[k - 1], [s1, y1] = curve[k];
      S.face([[s0, y0, 0], [s1, y1, 0], [s1, y1, -deep], [s0, y0, -deep]], [way, -1, 0], shade(0.92));
    }
  }
  // the back: a wooden screen with a glazed light over two pairs of doors
  const o = -DEEP, high = Math.min(2.25, head - floor - 0.4);
  S.quad(a, b, foot, head, o, wood);
  for (const mids of [c - 0.85, c + 0.85]) {
    S.box(mids - 0.8, mids + 0.8, floor + high, floor + high + 0.08, o, o + 0.06, wood, 'back');
    S.quad(mids - 0.7, mids + 0.7, floor + high + 0.14, head - 0.08, o + 0.012, dress.glass);
    for (const k of [-1, 1]) {
      const s0 = mids + (k < 0 ? -0.72 : 0.02), s1 = s0 + 0.7;
      S.box(s0, s1, floor, floor + high, o, o + 0.04, wood, 'back bottom');
      S.quad(s0 + 0.12, s1 - 0.12, floor + 0.55, floor + high - 0.14, o + 0.052, dress.glass);
      S.quad(s0 + 0.05, s1 - 0.05, floor + 0.05, floor + 0.27, o + 0.052, brass);
      const grip = k < 0 ? s1 - 0.1 : s0 + 0.06;
      if (detail) S.box(grip, grip + 0.04, floor + 0.9, floor + 1.25, o + 0.04, o + 0.09, brass, 'back');
    }
    for (const s of [mids - 0.8, mids + 0.74]) S.box(s, s + 0.06, floor, head, o, o + 0.08, wood, 'back bottom top');
  }
  // on the jambs a side door and a blank case
  const onJamb = (s, way, d0, d1, y0, y1, proud, what) =>
    S.face([[s + way * proud, y0, -d0], [s + way * proud, y0, -d1], [s + way * proud, y1, -d1], [s + way * proud, y1, -d0]], [way, 0, 0], what);
  onJamb(a, 1, 0.75, 1.65, floor, floor + 2.15, 0.012, shade(0.7));
  onJamb(a, 1, 1.52, 1.58, floor + 1, floor + 1.12, 0.024, dark);
  onJamb(b, -1, 0.65, 1.35, floor + 0.85, floor + 2, 0.012, brass);
  onJamb(b, -1, 0.71, 1.29, floor + 0.91, floor + 1.94, 0.024, ctx.board);
}

// A blank poster case on each side of the doorway, a fan in relief over it.
function cases(ctx) {
  const { S, detail, mid, len, c, wall, shade, brass, board } = ctx;
  const side = c - RECESS_W / 2, n = detail ? 8 : 4;
  for (const m of [side / 2, len - side / 2]) {
    const floor = S.paving(m, 0.6), y0 = floor + 0.75, y1 = y0 + 1.3;
    S.box(m - 0.45, m + 0.45, y0 - 0.05, y1 + 0.05, 0, 0.05, brass, 'back');
    S.quad(m - 0.37, m + 0.37, y0 + 0.03, y1 - 0.03, 0.062, board);
    const base = Math.min(y1 + 0.3, mid + 2.45), R = 0.5;
    S.box(m - R - 0.06, m + R + 0.06, base - 0.09, base, 0, 0.06, wall, 'back');
    const at = (k, radius) => { const t = (Math.PI * k) / n; return [m - radius * Math.cos(t), base + radius * Math.sin(t)]; };
    fan(ctx, [[m, base], ...Array.from({ length: n + 1 }, (_, k) => at(k, R))], 0.008, shade(0.82));
    for (let k = 0; k < n; k++) {
      const [p, q, u, v] = [at(k, R - 0.07), at(k, R), at(k + 1, R), at(k + 1, R - 0.07)];
      S.face([p, q, u, v].map(([s, y]) => [s, y, 0.045]), [0, 0, 1], wall);
      S.face([[...q, 0], [...u, 0], [...u, 0.045], [...q, 0.045]], [q[0] + u[0] - 2 * m, q[1] + u[1] - 2 * base, 0], wall);
    }
    // the ribs of the fan
    for (const k of detail ? [1, 2, 3, 4, 5] : [1, 3, 5]) {
      const t = (Math.PI * k) / 6, ds = -Math.cos(t), dy = Math.sin(t), w = 0.022;
      const from = (radius, side_) => [m + ds * radius - dy * side_ * w, base + dy * radius + ds * side_ * w, 0.03];
      S.face([from(0.08, -1), from(R - 0.06, -1), from(R - 0.06, 1), from(0.08, 1)], [0, 0, 1], wall);
    }
  }
}

// The marquee: a flat board over the doorway, an angled one at each end back to the wall, bulbs under its edge and two
// tie rods from a boss on each pier.
function marquee(ctx) {
  const { S, B, detail, mid, len, c, dark, board, tin, bulb, shade } = ctx;
  const low = mid + MARQUEE.low, high = mid + MARQUEE.high, out = MARQUEE.out, half = MARQUEE.flat / 2;
  const plan = [[0.02, 0.02], [c - half, out], [c + half, out], [len - 0.02, 0.02]];
  // the soffit and the roof of it
  for (const [y, way, what] of [[low, -1, shade(0.95)], [high, 1, tin]]) {
    S.face(plan.map(([s, o]) => [s, y, o]), [0, way, 0], what);
  }
  for (let i = 0; i < 3; i++) {
    const [s0, o0] = plan[i], [s1, o1] = plan[i + 1], L = Math.hypot(s1 - s0, o1 - o0);
    const ds = (s1 - s0) / L, dO = (o1 - o0) / L, ns = -dO, no = ds; // along the board, and out of it
    const at = (d, y, proud) => [s0 + ds * d + ns * proud, y, o0 + dO * d + no * proud];
    const flat = (d0, d1, y0, y1, proud, what) => S.face([at(d0, y0, proud), at(d1, y0, proud), at(d1, y1, proud), at(d0, y1, proud)], [ns, 0, no], what);
    flat(0, L, low, high, 0, tin);
    // the blank boards: those at the ends are message boards and stand a little taller than the middle one
    const [b0, b1, edge] = i === 1 ? [low + 0.27, high - 0.2, 0.16] : [low + 0.2, high - 0.09, 0.13];
    flat(edge, L - edge, b0, b1, 0.012, board);
    if (detail && i !== 1) for (let k = 1; k < 4; k++) flat(edge + 0.04, L - edge - 0.04, b0 + ((b1 - b0) * k) / 4 - 0.008, b0 + ((b1 - b0) * k) / 4 + 0.008, 0.024, tin);
    flat(0, L, low, low + 0.09, 0.02, dark);
    // bulbs under the edge
    const gap = detail ? 0.26 : 0.5, n = Math.max(1, Math.round((L - 0.1) / gap));
    for (let k = 0; k < n; k++) {
      const d = 0.05 + ((L - 0.1) * (k + 0.5)) / n;
      const p = (dd, y, in_) => S.at(...at(d + dd, y, -in_));
      const h = 0.035, y = low - 0.075;
      // lit as a lamp is: its faces are all given a bright side's way, whichever way they look
      const glow = (corners, seen) => {
        const q = corners.map(([dd, dy, di]) => p(dd, y + dy, di));
        const u = q[1].map((v, j) => v - q[0][j]), w = q[2].map((v, j) => v - q[0][j]);
        let g = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const away = S.at(...at(d + seen[0], y + seen[1], -seen[2])).map((v, j) => v - p(0, y, 0.08)[j]);
        if (g[0] * away[0] + g[1] * away[1] + g[2] * away[2] < 0) g = g.map((v) => -v);
        const l = Math.hypot(...g) || 1;
        g = g.map((v) => v / l);
        const lit = [g[0] * 0.5, g[1] * 0.5 + 0.85, g[2] * 0.5];
        const ll = Math.hypot(...lit);
        // the normal shades it; it must stay on the face's own side, which says which way the face is wound
        const nrm = g[0] * lit[0] + g[1] * lit[1] + g[2] * lit[2] > 0.05 ? lit.map((v) => v / ll) : g;
        B.quad3(...q, nrm, bulb.col, bulb.layer);
      };
      const near = 0.045, far = 0.045 + 2 * h; // in from the board's face
      glow([[-h, -h, near], [h, -h, near], [h, h + 0.04, near], [-h, h + 0.04, near]], [0, 0, near - 0.1]);
      glow([[-h, -h, near], [h, -h, near], [h, -h, far], [-h, -h, far]], [0, -0.2, 0.08]);
      if (detail) {
        for (const side of [-1, 1]) glow([[side * h, -h, near], [side * h, -h, far], [side * h, h + 0.04, far], [side * h, h + 0.04, near]], [side * 0.2, 0, 0.08]);
      }
    }
  }
  // a border and two rows of lamps in the soffit, for whoever stands under it
  S.face([[c - half, low - 0.006, out - 0.34], [c + half, low - 0.006, out - 0.34], [c + half, low - 0.006, out - 0.4], [c - half, low - 0.006, out - 0.4]], [0, -1, 0], tin);
  for (const o of [0.5, 0.95]) {
    for (let k = 0; k < (detail ? 9 : 5); k++) {
      const s = c - half + 0.25 + ((MARQUEE.flat - 0.5) * k) / (detail ? 8 : 4), r = 0.045;
      const q = [[s - r, o - r], [s + r, o - r], [s + r, o + r], [s - r, o + r]].map(([a, b]) => S.at(a, low - 0.008, b));
      B.quad3(...q, lamp(S), bulb.col, bulb.layer);
    }
  }
  // the little crests where the boards meet
  for (const s of [c - half, c + half]) {
    S.box(s - 0.13, s + 0.13, high, high + 0.1, out - 0.12, out, tin, 'bottom');
    S.box(s - 0.06, s + 0.06, high + 0.1, high + 0.17, out - 0.1, out - 0.02, tin, 'bottom');
  }
  // tie rods
  for (const way of [-1, 1]) {
    const s = c + way * HEAD_AT, y = mid + 6.5, o = PIER_O;
    const sides = detail ? 8 : 6;
    const rim = Array.from({ length: sides }, (_, k) => { const t = (2 * Math.PI * k) / sides; return [s + 0.13 * Math.cos(t), y + 0.13 * Math.sin(t)]; });
    fan(ctx, rim, o + 0.07, dark);
    for (let k = 0; k < sides; k++) {
      const [p, q] = [rim[k], rim[(k + 1) % sides]];
      S.face([[p[0], p[1], o], [q[0], q[1], o], [q[0], q[1], o + 0.07], [p[0], p[1], o + 0.07]], [p[0] + q[0] - 2 * s, p[1] + q[1] - 2 * y, 0], dark);
    }
    rod(ctx, [s, y, o + 0.05], [s - way * 0.1, high, 1.5]);
    rod(ctx, [s, y, o + 0.05], [s + way * 0.75, high, 0.55]);
  }
}

// The normal of a lamp that looks straight down: tipped toward the street so far that it is shaded bright, and still on
// the lower side, which is the side the face is wound to.
function lamp(S) {
  const a = S.at(0, 0, 0), b = S.at(0, 0, 1), n = [b[0] - a[0], -0.08, b[2] - a[2]], l = Math.hypot(...n);
  return n.map((v) => v / l);
}

// A thin square bar between two points [s, y, o].
function rod({ S, dark }, p, q) {
  const d = q.map((v, i) => v - p[i]), L = Math.hypot(...d), t = 0.018;
  // two directions square to the bar
  const u = [d[1], -d[0], 0], lu = Math.hypot(...u) || 1;
  const a = u.map((v) => (v / lu) * t);
  const w = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]].map((v) => v / L);
  const ring = [a, w, a.map((v) => -v), w.map((v) => -v)];
  for (let k = 0; k < 4; k++) {
    const e = ring[k], f = ring[(k + 1) % 4], add = (x, y) => x.map((v, i) => v + y[i]);
    S.face([add(p, e), add(q, e), add(q, f), add(p, f)], add(e, f), dark);
  }
}

// Over the marquee: the three tall windows, the raised middle with its blank name panel, the two fluted piers and the
// frieze of short grooves under the coping.
function upper(ctx) {
  const { S, B, dress, detail, mid, T, c, len, wall, shade, dark, stone } = ctx;
  const top = T ?? S.top;
  // the windows look into the shader's shop rooms, which gives glass that mirrors the sky and dark frames
  const v0 = mid + SILL - 0.45, fh = 3.1, w = APART, bay = WINDOW_W + 0.5, y0 = mid + 4.4, y1 = mid + 7.25;
  B.dress = { ...dress, windowType: 4 };
  B.layer = wall.layer;
  for (let k = -1; k <= 1; k++) {
    const p = S.at(c + k * w + w / 2, 0, 0.022), q = S.at(c + k * w - w / 2, 0, 0.022);
    // a bay wider than its panel gives a window WINDOW_W wide with its middle at the panel's
    panel(B, p[0], p[2], q[0], q[2], y0, y0, y1, y1, wall.col, UPPER, [fh, WINDOW_W, bay, bay], (bay - w) / 2, (bay + w) / 2, v0, v0 + 3.6, v0 + 3.6);
  }
  B.layer = null;
  B.dress = dress;
  const sill = mid + SILL, head = sill + WINDOW_HIGH;
  for (let k = -1; k <= 1; k++) {
    const s = c + k * w, h = WINDOW_W / 2;
    // the bars of three tiers, under the shader's own transom bar
    for (const y of [sill + 0.72, head - 0.88]) S.quad(s - h, s + h, y - 0.035, y + 0.035, 0.032, dark);
    S.box(s - h - 0.05, s - h, sill, head, 0.022, 0.07, dark, 'back');
    S.box(s + h, s + h + 0.05, sill, head, 0.022, 0.07, dark, 'back');
    S.box(s - h - 0.05, s + h + 0.05, head, head + 0.06, 0.022, 0.08, dark, 'back');
    S.box(s - h - 0.08, s + h + 0.08, sill - 0.1, sill, 0.022, 0.12, stone, 'back');
  }
  // the raised middle, proud of the wall from the window heads up
  S.box(c - PIER_IN, c + PIER_IN, mid + 7.2, mid + CENTRE_TOP, -0.3, CENTRE_O, wall, 'left right');
  S.box(c - PIER_IN, c + PIER_IN, mid + CENTRE_TOP, mid + CENTRE_TOP + 0.08, -0.32, CENTRE_O + 0.05, wall, 'left right bottom');
  // the name panel: a raised border, its hollow in shadow along the top and one side
  const n0 = c - 1.55, n1 = c + 1.55, m0 = mid + 7.45, m1 = mid + 8.5, o = CENTRE_O, b = 0.07;
  S.box(n0, n1, m1, m1 + b, o, o + 0.05, wall, 'back');
  S.box(n0, n1, m0 - b, m0, o, o + 0.05, wall, 'back');
  S.box(n0, n0 + b, m0, m1, o, o + 0.05, wall, 'back top bottom');
  S.box(n1 - b, n1, m0, m1, o, o + 0.05, wall, 'back top bottom');
  S.quad(n0 + b, n1 - b, m1 - 0.09, m1, o + 0.008, shade(0.7));
  S.quad(n0 + b, n0 + b + 0.06, m0, m1 - 0.09, o + 0.008, shade(0.8));
  S.quad(n0 + b + 0.06, n1 - b, m0, m1 - 0.09, o + 0.008, shade(0.93));
  for (const way of [-1, 1]) {
    const p0 = c + (way < 0 ? -PIER_OUT : PIER_IN), p1 = p0 + PIER_OUT - PIER_IN, m = c + way * HEAD_AT;
    S.box(p0, p1, mid + 4.4, mid + CENTRE_TOP + 0.08, -0.3, PIER_O, wall, 'bottom');
    S.box(p0 - 0.03, p1 + 0.03, mid + CENTRE_TOP + 0.08, mid + CENTRE_TOP + 0.18, -0.34, PIER_O + 0.06, wall);
    // three flutes, the middle one ending in a lozenge
    for (const k of [-1, 0, 1]) S.quad(m + k * 0.15 - 0.022, m + k * 0.15 + 0.022, mid + (k ? 7.25 : 6.98), mid + CENTRE_TOP - 0.1, PIER_O + 0.008, shade(0.66));
    fan(ctx, [[m, mid + 6.96], [m - 0.07, mid + 6.87], [m, mid + 6.78], [m + 0.07, mid + 6.87]], PIER_O + 0.008, shade(0.66));
  }
  // the frieze of short upright grooves, on the sides under the coping and on the middle under its own
  const frieze = (s0, s1, y, o_) => {
    const gap = detail ? 0.13 : 0.32, n = Math.floor((s1 - s0) / gap);
    for (let k = 0; k < n; k++) {
      const s = s0 + ((s1 - s0) * (k + 0.5)) / n;
      S.quad(s - 0.027, s + 0.027, y, y + 0.27, o_, shade(0.68));
    }
    S.box(s0, s1, y - 0.09, y - 0.04, o_ - 0.02, o_ + 0.025, wall, 'back');
  };
  frieze(0.06, c - PIER_OUT - 0.05, top - 0.4, 0.022);
  frieze(c + PIER_OUT + 0.05, len - 0.06, top - 0.4, 0.022);
  frieze(c - PIER_IN + 0.04, c + PIER_IN - 0.04, mid + 8.91, CENTRE_O + 0.008);
}

// The two heads on the piers: faceted eggs with a brow, a nose, ears and a dark open mouth, turned down on the left
// one and up on the right one.
function heads(ctx) {
  const { S, detail, mid, c, dark, head: stoneHead } = ctx;
  const sides = detail ? 10 : 8, O = -0.05;
  // [height, half width, how far the face stands out]
  const RINGS = [[0, 0.15, 0.13], [0.11, 0.17, 0.15], [0.17, 0.24, 0.25], [0.5, 0.31, 0.25], [0.7, 0.27, 0.22], [0.82, 0.14, 0.11], [0.86, 0, 0]];
  for (const way of [-1, 1]) {
    const m = c + way * HEAD_AT, base = mid + CENTRE_TOP + 0.18;
    const ring = ([y, r, front]) => Array.from({ length: sides }, (_, k) => {
      const t = (2 * Math.PI * (k + 0.5)) / sides + Math.PI / 2;
      return [m + r * Math.cos(t), base + y, O + Math.min(front, r * 0.95 * Math.sin(t))];
    });
    const rings = RINGS.map(ring);
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides, a = rings[i - 1][k], b = rings[i - 1][j], d = rings[i][j], e = rings[i][k];
        const out = [(a[0] + b[0]) / 2 - m, RINGS[i][1] < RINGS[i - 1][1] ? 0.1 : -0.05, (a[2] + b[2]) / 2 - O];
        // the top closes to a point: its two upper corners meet, so they are given last
        S.face([a, b, d, e], out, stoneHead);
      }
    }
    const F = O + 0.25, on = (points, proud, what) => fan(ctx, points.map(([x, y]) => [m + x, base + y]), F + proud, what);
    // a heavy brow, the eyes under it and a wedge of a nose
    S.box(m - 0.21, m + 0.21, base + 0.5, base + 0.56, F, F + 0.055, stoneHead, 'back');
    for (const e of [-1, 1]) {
      on([[e * 0.14, 0.47], [e * 0.05, 0.47], [e * 0.055, 0.43], [e * 0.13, 0.43]], 0.006, dark);
      if (detail) S.box(m + e * 0.29 - 0.035, m + e * 0.29 + 0.035, base + 0.33, base + 0.5, O - 0.05, O + 0.07, stoneHead);
    }
    const tip = [m, base + 0.35, F + 0.11], l = [m - 0.065, base + 0.34, F], r = [m + 0.065, base + 0.34, F], up = [m, base + 0.5, F];
    S.face([up, l, tip, tip], [-1, 0, 1], stoneHead);
    S.face([up, tip, r, r], [1, 0, 1], stoneHead);
    S.face([l, r, tip, tip], [0, -1, 1], stoneHead);
    // the mouth: a howl with its corners down, or a laugh with them up
    on(way < 0
      ? [[-0.13, 0.1], [-0.09, 0.24], [0, 0.3], [0.09, 0.24], [0.13, 0.1], [0, 0.14]]
      : [[-0.15, 0.3], [0, 0.26], [0.15, 0.3], [0.09, 0.16], [0, 0.13], [-0.09, 0.16]], 0.008, dark);
  }
}
