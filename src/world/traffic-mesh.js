// traffic-mesh.js: the moving cars to look at: five shapes of no maker and a town bus, built in code, three levels of
// detail each. All of them are one BatchedMesh, so one draw call, and the painted shade under them one InstancedMesh.
// The batch colour is a car's paint and reaches body panels only (aTint). A small data texture, read at the batch's own
// index, holds each car's fade, the distance it has rolled and whether it brakes. No plate, badge or lettering.
//
// Frame as vehicle-mesh.js: built facing -z, +x to the right, y = 0 where the tyres stand. Below, a point is
// [right, up, forward].
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';
import { shell, MAT } from './vehicle-mesh.js';
import { shadeGeometry } from './parked.js';

export const SHAPES = ['small', 'pickup', 'sedan', 'van', 'delivery', 'bus']; // car.shape is a name or a place in this
export const LEVELS = [40, 120];  // m: under the first the near level, to the second the middle one, then the far one
const KEEP = 2;                   // m of hysteresis between levels
const LIFT = 0.03;                // m the shade lies over the road
// Past the near level a piece laid 6 mm proud of another flickers (the depth buffer steps about that at 120 m).
const SINK = 0.013;               // m the ends of the body are drawn in there, behind their lamps and bumpers
const PART = { REAR: 1, FRONT: 2 }; // as vehicle-mesh.js has them
const GREY = 1, BLACK = 2;          // places in palette.trafficPaint

// A station of the lower body: [f, half width, lower edge, upper edge], front to back. `screen` and `rear` are the
// windows' ends: [forward at the belt, forward at the roof]; a station stands at each of the two belt ends and none
// between them, so that the belt is one straight line. `roof` is the half width at `top`, under the crown. `posts` are
// the pillars between side windows; `tuck` is how far in of the widest the belt is; `blind` is how far forward the sides are closed; `bed` an open load bed.
const SPEC = {
  small: {
    length: 4.2, width: 1.8, height: 1.5, wheel: 0.32, tyre: 0.21, axles: [1.3, -1.3], roof: 0.66, top: 1.44,
    screen: [1.02, 0.22], rear: [-2.0, -1.46], posts: [-0.26], rearPost: 0.46,
    body: [[2.094, 0.7, 0.3, 0.74], [1.96, 0.8, 0.24, 0.82], [1.55, 0.83, 0.22, 0.87], [1.02, 0.83, 0.22, 0.93], [-2.0, 0.83, 0.24, 0.98], [-2.094, 0.76, 0.34, 0.9]],
  },
  pickup: {
    length: 5.3, width: 2.0, height: 1.9, wheel: 0.4, tyre: 0.26, axles: [1.7, -1.7], roof: 0.74, top: 1.84,
    screen: [1.2, 0.68], rear: [-0.66, -0.6], posts: [0.0], rearPost: 0.13, bed: 0.27,
    body: [[2.644, 0.83, 0.5, 0.98], [2.53, 0.92, 0.42, 1.07], [1.2, 0.93, 0.4, 1.15], [-0.66, 0.93, 0.4, 1.15], [-2.56, 0.93, 0.44, 1.15], [-2.644, 0.9, 0.55, 1.13]],
  },
  sedan: {
    length: 4.8, width: 1.83, height: 1.45, wheel: 0.33, tyre: 0.22, axles: [1.45, -1.42], roof: 0.64, top: 1.39,
    screen: [1.05, 0.17], rear: [-1.72, -0.98], posts: [-0.36], rearPost: 0.3,
    body: [[2.394, 0.72, 0.3, 0.72], [2.25, 0.82, 0.24, 0.8], [1.75, 0.85, 0.22, 0.86], [1.05, 0.85, 0.22, 0.93], [-1.72, 0.85, 0.24, 0.99], [-2.27, 0.83, 0.28, 0.98], [-2.394, 0.76, 0.4, 0.9]],
  },
  van: { // a family van
    length: 4.9, width: 1.95, height: 1.75, wheel: 0.34, tyre: 0.23, axles: [1.55, -1.45], roof: 0.75, top: 1.68,
    screen: [1.62, 0.72], rear: [-2.38, -2.12], posts: [0.42, -0.86], rearPost: 0.18,
    body: [[2.444, 0.77, 0.34, 0.72], [2.3, 0.88, 0.28, 0.84], [1.62, 0.91, 0.26, 1.03], [-2.38, 0.91, 0.28, 1.08], [-2.444, 0.86, 0.38, 1.02]],
  },
  delivery: { // a high panel van: glass at the cab only
    length: 5.9, width: 2.05, height: 2.65, wheel: 0.36, tyre: 0.24, axles: [2.02, -1.75], roof: 0.955, top: 2.58,
    screen: [2.3, 1.62], rear: [-2.93, -2.9], posts: [], rearPost: 0.1, blind: 0.85, panel: true, tuck: 0.025,
    scuttle: 0.42, noBlack: true, // a high face under the windscreen, and no black: it would read as a flat block
    body: [[2.944, 0.82, 0.42, 0.9], [2.78, 0.93, 0.34, 1.08], [2.3, 0.96, 0.32, 1.32], [-2.93, 0.96, 0.36, 1.32], [-2.944, 0.94, 0.42, 1.3]],
  },
  bus: {
    length: 12.2, width: 2.55, height: 3.2, wheel: 0.5, tyre: 0.32, axles: [3.7, -3.0], roof: 1.18, top: 2.96,
    screen: [5.96, 5.88], rear: [-5.98, -5.92], posts: [4.55, 3.2, 1.85, 0.5, -0.85, -2.2, -3.55, -4.8], rearPost: 0.35,
    bus: true, glass: [0.04, 0.7], tuck: 0.025,
    body: [[6.094, 1.17, 0.42, 1.18], [5.96, 1.21, 0.36, 1.2], [-5.98, 1.21, 0.36, 1.2], [-6.094, 1.17, 0.44, 1.18]],
  },
};

export const SIZES = Object.fromEntries(SHAPES.map((k) => [k, {
  length: SPEC[k].length, width: SPEC[k].width, height: SPEC[k].height, wheel: SPEC[k].wheel,
}]));

const lerp = (a, b, t) => a + (b - a) * t;
const ARCH = [7, 3, 0]; // pieces to a wheel arch at each level

// What the shape's lower body is at `f`.
function stationAt(body, f) {
  let i = 0;
  while (i < body.length - 2 && body[i + 1][0] > f) i++;
  const a = body[i], b = body[i + 1], t = Math.min(Math.max((a[0] - f) / (a[0] - b[0]), 0), 1);
  return { f, w: lerp(a[1], b[1], t), low: lerp(a[2], b[2], t), top: lerp(a[3], b[3], t) };
}

// The lower body: sides with a real gap over each wheel, the panels on top, the two ends, and the dark wells.
function lower(S, G, level) {
  const { wheel: r, axles, screen, rear, bed } = G;
  const paint = G.bus ? 'busSkirt' : 'paint';
  const R = r + (G.bus ? 0.09 : 0.055), N = ARCH[level];
  const cutsOf = (a) => Array.from({ length: N + 1 }, (_, i) => a - R * Math.cos((i / N) * Math.PI));
  const ends = [G.body[0][0], screen[0], rear[0], G.body[G.body.length - 1][0]];
  const stations = level === 0 ? G.body.map((s) => s[0]) : level === 1 ? [G.body[1][0], ...ends] : ends;
  const cuts = new Set(stations);
  if (N) for (const a of axles) for (const f of cutsOf(a)) cuts.add(+f.toFixed(4));
  const front = G.body[0][0], tail = G.body[G.body.length - 1][0];
  const list = [...cuts].filter((f) => f <= front && f >= tail).sort((a, b) => b - a).map((f) => {
    const s = stationAt(G.body, f);
    if (N) for (const a of axles) if (Math.abs(f - a) < R - 1e-3) s.low = Math.max(s.low, r + Math.sqrt(R * R - (f - a) * (f - a)));
    const { w, low, top } = s;
    // [right, up] from the lower edge to the upper; the lowest strip of the near level is dark
    if (level === 0) {
      const mid = Math.min(Math.max(low + 0.16, lerp(low, top, 0.55)), top - 0.05);
      s.line = [[w - 0.05, low], [w - 0.012, Math.min(low + 0.1, mid - 0.01)], [w, mid], [w - Math.min(0.02, G.tuck ?? 0.07), Math.max(top - 0.07, mid + 0.01)], [w - (G.tuck ?? 0.07), top]];
    } else if (level === 1) s.line = [[w - 0.05, low], [w, lerp(low, top, 0.72)], [w - (G.tuck ?? 0.07), top]];
    else s.line = [[w - 0.01, low], [w - (G.tuck ?? 0.07), top]];
    return s;
  });

  if (level) { list[0].f -= SINK; list[list.length - 1].f += SINK; }

  for (const side of [-1, 1]) {
    S.smooth();
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i], b = list[i + 1];
      for (let k = 0; k + 1 < a.line.length; k++) {
        const p = (s, j) => [side * s.line[j][0], s.line[j][1], s.f];
        const dark = level === 0 && k === 0 && !G.bus;
        const out = [side, k === 0 ? -0.3 : k === a.line.length - 2 ? 0.8 : 0.1, 0];
        S.quad(p(a, k), p(b, k), p(b, k + 1), p(a, k + 1), out, dark ? 'carTrim' : paint, dark ? MAT.MATTE : MAT.PAINT);
      }
    }
  }

  // bonnet and boot lid (the cabin covers what is between its feet)
  const crown = level === 0 ? 0.025 : 0;
  const columns = level === 0 ? [-1, -0.6, 0.6, 1] : [-1, 1];
  const across = (s) => {
    const [w, y] = s.line[s.line.length - 1];
    return columns.map((c) => [c * w, y + (Math.abs(c) < 1 ? crown : 0), s.f]);
  };
  S.smooth();
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i], b = list[i + 1];
    if (a.f <= screen[0] + 1e-6 && b.f >= rear[0] - 1e-6) continue;
    if (bed !== undefined && a.f <= rear[0] + 1e-6 && level < 2) continue;
    const p = across(a), q = across(b);
    for (let k = 0; k + 1 < columns.length; k++) {
      const load = bed !== undefined && a.f <= rear[0] + 1e-6; // far off, the open bed is a dark top
      S.quad(p[k], q[k], q[k + 1], p[k + 1], [0, 1, 0], load ? 'carTrim' : paint, load ? MAT.MATTE : MAT.PAINT);
    }
  }

  for (const [s, out] of [[list[0], 1], [list[list.length - 1], -1]]) { // the two ends
    const [w, y] = s.line[s.line.length - 1];
    const right = s.line.map(([x, h]) => [x, h, s.f]);
    const ring = [...right, ...(crown ? [[w * 0.6, y + crown, s.f], [-w * 0.6, y + crown, s.f]] : []), ...right.map(([x, h, f]) => [-x, h, f]).reverse()];
    const middle = [0, (s.low + s.top) / 2, s.f];
    S.smooth();
    for (let i = 0; i < ring.length; i++) S.tri(ring[i], ring[(i + 1) % ring.length], middle, [0, 0, out], paint, MAT.PAINT);
  }

  if (!N) return;
  for (const a of axles) { // the wells, and at the near level a dark flare round each arch
    const fs = cutsOf(a);
    for (const side of [-1, 1]) {
      for (let i = 0; i < N; i++) {
        const t0 = (Math.PI * i) / N, t1 = (Math.PI * (i + 1)) / N;
        const w0 = stationAt(G.body, fs[i]).w, w1 = stationAt(G.body, fs[i + 1]).w;
        const p = (t, rad, x) => [side * x, r + rad * Math.sin(t), a - rad * Math.cos(t)];
        const inner = w0 - G.tyre - 0.1, lip = level === 0 ? 0.004 : -0.05;
        S.smooth();
        S.quad(p(t0, R, w0 + lip), p(t1, R, w1 + lip), p(t1, R, inner), p(t0, R, inner), [0, -1, 0], 'tyre');
        S.tri(p(t0, R, inner), p(t1, R, inner), [side * inner, r, a], [side, 0, 0], 'tyre');
        if (level === 0) S.quad(p(t0, R, w0 + 0.004), p(t1, R, w1 + 0.004), p(t1, R + 0.035, w1 - 0.002), p(t0, R + 0.035, w0 - 0.002), [side, 0, 0], 'carTrim');
      }
    }
  }
}

// A wheel: a tyre, a bright rim in light and dark sectors so that its turning shows, and a cap. Far off, a dark disc.
function wheels(S, G, level) {
  const { wheel: r, tyre, axles } = G, N = [12, 8, 6][level];
  for (const [i, a] of axles.entries()) {
    const w = stationAt(G.body, a).w;
    for (const side of [-1, 1]) {
      const x1 = level === 2 ? w + 0.012 : w - 0.015, x0 = x1 - tyre;
      const at = (k, rad, x) => {
        const t = (k / N) * Math.PI * 2 - Math.PI / 2; // one corner at the foot, on the ground
        return [side * x, r + rad * Math.sin(t), a + rad * Math.cos(t)];
      };
      const out = [side, 0, 0], hub = (x) => [side * x, r, a];
      const make = () => {
        S.smooth();
        if (level === 2) {
          for (let k = 0; k < N; k++) S.tri(at(k, r, x1), at(k + 1, r, x1), hub(x1), out, 'tyre');
          return;
        }
        for (let k = 0; k < N; k++) {
          const t = ((k + 0.5) / N) * Math.PI * 2 - Math.PI / 2;
          S.quad(at(k, r, x0), at(k, r, x1), at(k + 1, r, x1), at(k + 1, r, x0), [0, Math.sin(t), Math.cos(t)], 'tyre');
        }
        S.smooth();
        if (level === 1) {
          for (let k = 0; k < N; k++) S.tri(at(k, r, x1), at(k + 1, r, x1), hub(x1), out, 'tyre');
          for (let k = 0; k < N; k++) S.tri(at(k, r * 0.62, x1 + 0.02), at(k + 1, r * 0.62, x1 + 0.02), hub(x1 + 0.02), out, 'rim');
          return;
        }
        for (let k = 0; k < N; k++) S.quad(at(k, r, x1), at(k + 1, r, x1), at(k + 1, r * 0.66, x1), at(k, r * 0.66, x1), out, 'tyre');
        for (let k = 0; k < N; k++) S.tri(at(k, r * 0.66, x1), at(k + 1, r * 0.66, x1), hub(x1), out, 'carTrim');
        for (let k = 0; k < N; k++) S.quad(at(k, r * 0.66, x1 + 0.003), at(k + 1, r * 0.66, x1 + 0.003), at(k + 1, r * 0.54, x1 + 0.003), at(k, r * 0.54, x1 + 0.003), out, 'rim');
        for (let k = 0; k < 5; k++) { // five spokes
          const spoke = (rad, da) => at(((k / 5) * Math.PI * 2 + 0.3 + da) * (N / (Math.PI * 2)), rad, x1 + 0.006);
          S.quad(spoke(r * 0.08, -0.9), spoke(r * 0.58, -0.2), spoke(r * 0.58, 0.2), spoke(r * 0.08, 0.9), out, 'rim');
        }
      };
      if (level === 0) S.moving(i === 0 ? PART.FRONT : PART.REAR, hub(w - tyre / 2), make);
      else make();
    }
  }
}

// The glass house: sides with pillars between panes of dark glass, the windows fore and aft, and a crowned roof.
function cabin(S, G, level) {
  const { screen, rear, roof, top, posts, rearPost, blind, height } = G;
  const paint = G.bus ? 'busBody' : 'paint';
  const F = stationAt(G.body, screen[0]), B = stationAt(G.body, rear[0]);
  const along = (f) => (F.f - f) / (F.f - B.f);
  const belt = (f) => lerp(F.top, B.top, along(f)), foot = (f) => lerp(F.w, B.w, along(f)) - (G.tuck ?? 0.07);
  const [sill, vb] = G.glass ?? [0.06, 0.9];
  const va = G.bus && level ? 0 : sill; // past the near level the bus gives its sliver of sill to the posts
  const front = (v) => lerp(screen[0], screen[1], v), back = (v) => lerp(rear[0], rear[1], v);
  const body = (x, y, f, a, b, c, out, mat = MAT.PAINT, role = paint) => S.quad(x, y, f, a, out, role, mat);
  const glass = (a, b, c, d, out) => S.quad(a, b, c, d, out, 'darkGlass', MAT.GLASS);

  for (const side of [-1, 1]) {
    const at = (f, v) => [side * lerp(foot(f), roof, v), lerp(belt(f), top, v), f];
    const out = [side, 0.25, 0];
    // a piece between two forward lines, each given at the lower and the upper height
    const piece = (lo, hi, v0, v1, pane) => {
      const q = [at(lo(v0), v0), at(hi(v0), v0), at(hi(v1), v1), at(lo(v1), v1)];
      if (pane) glass(...q, out); else S.quad(...q, out, paint, MAT.PAINT);
    };
    const fixed = (f) => () => f, off = (line, d) => (v) => line(v) + d;
    S.smooth();
    if (va > 0) piece(front, back, 0, va, false);          // the sill
    piece(front, back, vb, 1, false);                      // the rail under the roof
    const post = level === 0 ? 0.045 : 0.055;
    let from = off(front, G.bus ? -0.1 : -0.09);
    piece(front, from, va, vb, false);
    const end = off(back, rearPost);
    for (const p of level === 0 || (level === 1 && !G.bus) ? posts : []) {
      piece(from, fixed(p + post), va, vb, true);
      piece(fixed(p + post), fixed(p - post), va, vb, false);
      from = fixed(p - post);
    }
    if (blind !== undefined) {
      piece(from, fixed(blind), va, vb, true);
      piece(fixed(blind), back, va, vb, false);
    } else {
      piece(from, end, va, vb, true);
      piece(end, back, va, vb, false);
    }
    if (G.bus && level === 1) { // its posts laid over one long pane: two triangles each, not four
      for (const p of posts) {
        const q = [at(p + post, va), at(p - post, va), at(p - post, vb), at(p + post, vb)];
        S.quad(...q.map(([x, y, f]) => [x + side * 0.03, y, f]), out, paint, MAT.PAINT);
      }
    }
  }

  // the windows fore and aft
  const pane = (line, out, open, lo, hi) => {
    const lid = level === 0 && !(line === back && G.bed !== undefined); // the pickup's bed is open
    const at = (s, v) => [s * lerp(foot(line(0)), roof, v), lerp(belt(line(0)), top, v) + (v === 0 && lid ? 0.025 * Math.min((1 - Math.abs(s)) / 0.4, 1) : 0), line(v)]; // on the lid's crown
    const rows = [0, lo, hi, 1];
    const columns = level === 0 ? [-1, -0.9, -0.6, 0.6, 0.9, 1] : [-1, -0.9, 0.9, 1];
    const cols = level === 2 ? [-1, 1] : columns;
    S.smooth();
    for (let j = 0; j + 1 < rows.length; j++) {
      if (level === 2 && j === 0 && !G.panel) continue;
      const v0 = level === 2 && j === 1 && !G.panel ? 0 : rows[j];
      for (let k = 0; k + 1 < cols.length; k++) {
        const a = cols[k], b = cols[k + 1];
        const q = [at(a, v0), at(b, v0), at(b, rows[j + 1]), at(a, rows[j + 1])];
        const see = open && j === 1 && Math.abs(a + b) / 2 < 0.9;
        if (see) glass(...q, out);
        else if (j === 0 && open && !G.bus && !G.panel) S.quad(...q, out, 'carTrim');
        else S.quad(...q, out, paint, MAT.PAINT);
      }
    }
  };
  pane(front, [0, 0.6, 1], true, G.scuttle ?? (va || 0.04), G.bus ? vb : G.panel ? 0.88 : 0.92);
  pane(back, [0, 0.4, -1], !G.panel, G.bus ? 0.22 : 0.1, G.bus ? vb : 0.88);

  // the roof, crowned to the shape's height (a bus carries a box of gear on top of it)
  const crest = G.bus ? top + 0.07 : height;
  const f0 = screen[1], f1 = rear[1];
  const rows = G.bus && level === 2 ? [f0, f1] : level === 2 || (G.bus && level) ? [f0, (f0 + f1) / 2, f1] : [f0, f0 - 0.16, f1 + 0.16, f1];
  const columns = level === 0 ? [-1, -0.62, 0.62, 1] : [-1, 0, 1];
  const at = (f, c, j) => {
    const inside = j > 0 && j < rows.length - 1;
    return [c * roof, top + (!inside || Math.abs(c) === 1 ? 0 : crest - top), f];
  };
  S.smooth();
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let k = 0; k + 1 < columns.length; k++) {
      S.quad(at(rows[j], columns[k], j), at(rows[j + 1], columns[k], j + 1), at(rows[j + 1], columns[k + 1], j + 1), at(rows[j], columns[k + 1], j), [0, 1, 0], paint, MAT.PAINT);
    }
  }
}

// A flat piece on an end of the body, a little proud of it.
function onEnd(S, f, dir, r0, r1, y0, y1, role, mat) {
  const z = f + dir * 0.006;
  S.quad([r0, y0, z], [r1, y0, z], [r1, y1, z], [r0, y1, z], [0, 0, dir], role, mat);
}

// Lamps, bumpers, grille, mirrors, the load bed and the seams of doors.
function details(S, G, level) {
  const { length, width, screen, rear, bed, bus, panel: van, posts, axles } = G;
  const nose = G.body[0], tail = G.body[G.body.length - 1];
  const nf = nose[0], nw = nose[1] - 0.05, nt = nose[3], tf = tail[0], tw = tail[1] - 0.05, tt = tail[3];

  for (const s of [-1, 1]) { // head and tail lamps
    const head = bus ? [0.62, 0.9, 0.72, 0.9] : [nw * 0.48, nw * 0.95, nt - 0.19, nt - 0.04];
    onEnd(S, nf, 1, s * head[0], s * head[1], head[2], head[3], 'lampHead', MAT.LAMP);
    const low = bus ? 0.75 : van ? 0.72 : tt - 0.26;
    const high = bus ? 1.1 : van ? 1.28 : tt - 0.05;
    onEnd(S, tf, -1, s * tw * (van ? 0.82 : 0.66), s * tw * 0.96, low, high, 'lampTail', MAT.TAIL);
  }
  if (level === 0 && !bus) { // the head lamps turn the corner, so that they are seen from the side too
    const a = nose, b = G.body[1];
    for (const s of [-1, 1]) {
      const at = (p, t, up) => [s * (lerp(a[1], p[1], t) - (up ? 0.064 : 0.016)), lerp(a[3], p[3], t) - (up ? 0.008 : 0.068), lerp(a[0], p[0], t)];
      S.quad(at(b, 0, false), at(b, 0.7, false), at(b, 0.7, true), at(b, 0, true), [s, 0.5, 0.3], 'lampHead', MAT.LAMP);
    }
  }
  if (level < 2) {
    onEnd(S, nf, 1, -nose[1] + 0.045, nose[1] - 0.045, nose[2], nose[2] + 0.14, 'carTrim');
    onEnd(S, tf, -1, -tail[1] + 0.045, tail[1] - 0.045, tail[2], tail[2] + 0.14, 'carTrim');
    if (!bus && (level === 0 || bed === undefined)) onEnd(S, nf, 1, -nw * 0.42, nw * 0.42, nt - 0.22, nt - 0.05, 'carTrim');
  }

  if (level < 2) { // mirrors
    const f = screen[0] - (bus ? -0.02 : 0.1), w = stationAt(G.body, screen[0]).w;
    const y = bus ? 2.0 : stationAt(G.body, screen[0]).top + 0.03, h = bus ? 0.4 : van ? 0.28 : 0.14;
    const d = bus ? 0.1 : 0.12;
    for (const s of [-1, 1]) {
      const x0 = s * (w - 0.09), x1 = s * (width / 2);
      const face = (ff, dir, role, mat) => S.quad([s * (w - 0.02), y, ff], [x1, y, ff], [x1, y + h, ff], [s * (w - 0.02), y + h, ff], [0, 0, dir], role, mat);
      face(f, 1, bus ? 'carTrim' : 'paint', bus ? MAT.MATTE : MAT.PAINT);
      face(f - d, -1, 'carTrim', MAT.MATTE);
      if (level) continue;
      S.quad([x1, y, f - d], [x1, y, f], [x1, y + h, f], [x1, y + h, f - d], [s, 0, 0], 'carTrim');
      S.quad([x0, y + h, f - d], [x1, y + h, f - d], [x1, y + h, f], [x0, y + h, f], [0, 1, 0], 'carTrim');
      S.quad([x0, y, f - d], [x1, y, f - d], [x1, y, f], [x0, y, f], [0, -1, 0], 'carTrim');
    }
  }

  if (bed !== undefined && level < 2) { // an open load bed: a floor, walls and the rails on top of them
    const f0 = rear[0], f1 = tf + 0.1, B = stationAt(G.body, f0), y = B.top, low = y - bed;
    const x = B.w - 0.15, rim = B.w - 0.07; // the bed's walls, and the belt's edge
    S.smooth();
    S.quad([-x, low, f0], [x, low, f0], [x, low, f1], [-x, low, f1], [0, 1, 0], 'carTrim');
    S.quad([-x, low, f0], [x, low, f0], [x, y, f0], [-x, y, f0], [0, 0, -1], 'carTrim');
    S.quad([-x, low, f1], [x, low, f1], [x, y, f1], [-x, y, f1], [0, 0, 1], 'carTrim');
    for (const s of [-1, 1]) {
      S.quad([s * x, low, f0], [s * x, low, f1], [s * x, y, f1], [s * x, y, f0], [-s, 0, 0], 'carTrim');
      S.quad([s * x, y, f0], [s * x, y, f1], [s * rim, y, f1], [s * rim, y, f0], [0, 1, 0], 'paint', MAT.PAINT);
    }
    // the top of the tailgate, to the end of the body
    const T = stationAt(G.body, G.body[G.body.length - 2][0]);
    const lip = level ? [tail[1] - 0.07, tt, tf] : [T.w - 0.07, T.top, T.f];
    S.quad([-(T.w - 0.07), y, f1], [T.w - 0.07, y, f1], lip, [-lip[0], lip[1], lip[2]], [0, 1, 0], 'paint', MAT.PAINT);
    if (!level) S.quad([-lip[0], lip[1], lip[2]], lip, [tail[1] - 0.07, tt, tf], [-(tail[1] - 0.07), tt, tf], [0, 1, 0], 'paint', MAT.PAINT);
  }

  if (bus) {
    const w = stationAt(G.body, 0).w;
    // the blank dark sign over the windscreen, and the gear on the roof
    onEnd(S, screen[1] + 0.03, 1, -0.8, 0.8, 2.52, 2.82, 'carTrim');
    const y0 = G.top, y1 = G.height;
    for (const [ff, dir] of [[1.2, 1], [-2.2, -1]]) S.quad([-0.8, y0, ff], [0.8, y0, ff], [0.8, y1, ff], [-0.8, y1, ff], [0, 0, dir], 'busBody');
    for (const s of [-1, 1]) S.quad([s * 0.8, y0, 1.2], [s * 0.8, y0, -2.2], [s * 0.8, y1, -2.2], [s * 0.8, y1, 1.2], [s, 0, 0], 'busBody');
    S.quad([-0.8, y1, 1.2], [0.8, y1, 1.2], [0.8, y1, -2.2], [-0.8, y1, -2.2], [0, 1, 0], 'busBody');
    for (const [a, b] of [[5.6, 4.62], [-0.9, -2.12]].slice(0, level < 2 ? 2 : 1)) { // two doors on the right, glazed almost to the foot
      const door = (z0, z1, y2, y3, x, role, mat) => S.quad([x, y2, z0], [x, y2, z1], [x, y3, z1], [x, y3, z0], [1, 0, 0], role, mat);
      door(a, b, 0.42, 2.46, w + 0.008, 'carTrim');
      if (level === 2) continue;
      if (level === 1) {
        door(a - 0.07, b + 0.07, 0.52, 2.38, w + 0.03, 'darkGlass', MAT.GLASS);
        continue;
      }
      const m = (a + b) / 2;
      door(a - 0.07, m + 0.04, 0.52, 2.38, w + 0.014, 'darkGlass', MAT.GLASS);
      door(m - 0.04, b + 0.07, 0.52, 2.38, w + 0.014, 'darkGlass', MAT.GLASS);
    }
  }

  if (level) return;
  if (bus) return;
  // the high brake lamp, the strip that lights: laid on the sloping back window, a little proud of it
  const belt = stationAt(G.body, rear[0]).top;
  const [low, high] = [G.top - 0.075, G.top - 0.035].map((y) => [y, lerp(rear[0], rear[1], (y - belt) / (G.top - belt)) - 0.012]);
  S.quad([-0.17, ...low], [0.17, ...low], [0.17, ...high], [-0.17, ...high], [0, 0.3, -1], 'lampTail', MAT.TAIL);
  // the seams of the doors, and their handles
  const seams = [screen[0] - 0.06, ...posts.slice(0, 2)];
  if (van) seams.push(G.blind);
  for (const [i, f] of seams.entries()) {
    const s = stationAt(G.body, f), low = axles.reduce((m, a) => (Math.abs(f - a) < G.wheel + 0.12 ? Math.max(m, 2 * G.wheel + 0.14) : m), s.low + 0.12);
    const mid = Math.max(lerp(s.low, s.top, 0.55), low);
    for (const side of [-1, 1]) {
      const x = (v) => side * (v + 0.004);
      S.quad([x(s.w), low, f], [x(s.w), mid, f], [x(s.w), mid, f - 0.018], [x(s.w), low, f - 0.018], [side, 0, 0], 'carTrim');
      S.quad([x(s.w), mid, f], [x(s.w - 0.07), s.top, f], [x(s.w - 0.07), s.top, f - 0.018], [x(s.w), mid, f - 0.018], [side, 0.5, 0], 'carTrim');
      if (i) S.quad([x(s.w - 0.008), s.top - 0.15, f + 0.22], [x(s.w - 0.008), s.top - 0.15, f + 0.07], [x(s.w - 0.02), s.top - 0.11, f + 0.07], [x(s.w - 0.02), s.top - 0.11, f + 0.22], [side, 0.2, 0], 'carTrim');
    }
  }
  if (van) onEnd(S, tf, -1, -0.012, 0.012, tail[2] + 0.14, G.top - 0.12, 'carTrim'); // between the two back doors
  if (length < 5 && !van) onEnd(S, nf, 1, -nw * 0.3, nw * 0.3, nose[2] + 0.02, nose[2] + 0.09, 'tyre');
}

// One shape at one level: position, normal, color, aMat, aMove as vehicle-mesh.js has them, and aTint, 1 on the body
// panels the batch colour paints.
export function trafficShape(kind, level, palette) {
  const G = SPEC[kind];
  const S = shell({ ...palette, paint: new THREE.Color(1, 1, 1) }); // white: the batch colour supplies the paint
  lower(S, G, level);
  cabin(S, G, level);
  details(S, G, level);
  wheels(S, G, level);
  const geo = S.geometry(() => 0);
  const { color, aMat } = geo.attributes;
  const tint = new Float32Array(color.count);
  for (let i = 0; i < tint.length; i++) tint[i] = aMat.getX(i) === MAT.PAINT && color.getX(i) + color.getY(i) + color.getZ(i) > 2.999 ? 1 : 0;
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
  return geo;
}

const vertexShader = /* glsl */`
#include <batching_pars_vertex>
attribute vec2 aMat; attribute vec4 aMove; attribute float aTint;
uniform highp sampler2D uState; // a texel a car: fade, metres rolled, braking
varying vec3 vCol, vN, vWorld; varying vec2 vMat, vState;
void main() {
  #include <batching_vertex>
  int car = int(getIndirectIndex(gl_DrawID));
  vec4 state = texelFetch(uState, ivec2(car, 0), 0);
  vec3 p = position, n = normal;
  if (aMove.w > 0.5) { // a wheel, about its hub, which stands its own radius over the road
    float a = -state.y / aMove.y, c = cos(a), s = sin(a);
    mat3 roll = mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
    p = aMove.xyz + roll * (p - aMove.xyz);
    n = roll * n;
  }
  vCol = color * mix(vec3(1.0), getBatchingColor(float(car)).rgb, aTint);
  vMat = aMat; vState = state.xz;
  vec4 wp = modelMatrix * batchingMatrix * vec4(p, 1.0); vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(batchingMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// vState: how much of the car there is, and whether it brakes. A car comes and goes dot by dot.
const READS = /* glsl */`
uniform vec3 uBrake;
varying vec3 vCol, vN, vWorld; varying vec2 vMat, vState;
void dither() {
  if (vState.x <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
}`;

const classicFragment = /* glsl */`${READS}
uniform vec3 uSkyMid;
void main() {
  dither();
  vec3 n = normalize(vN), view = normalize(vWorld - cameraPosition);
  int mat = int(vMat.x + 0.5);
  vec3 col = twoTone(vCol, n, 1.0);
  float glance = pow(1.0 - abs(dot(view, n)), 2.0);
  if (!gl_FrontFacing) col = vCol * 0.3; // the inside, seen under an arch
  else if (mat == 1) col = mix(col, uSkyMid, 0.22 * glance);
  else if (mat == 2) col = mix(vCol, uSkyMid, 0.1 + 0.5 * glance);
  else if (mat == 3) col = mix(col, vCol, 0.7);
  else if (mat == 5) col = vState.y > 0.5 ? uBrake : mix(col, vCol, 0.6);
  gl_FragColor = vec4(fog(col, vWorld), 1.0);
  #include <colorspace_fragment>
}`;

const realFragment = /* glsl */`${READS}
void main() {
  dither();
  vec3 n = normalize(vN), view = normalize(vWorld - cameraPosition);
  int mat = int(vMat.x + 0.5);
  float sh = rlShadow(vWorld, n);
  float fresnel = 0.05 + 0.9 * pow(clamp(1.0 + dot(view, n), 0.0, 1.0), 4.0);
  vec3 mirror = reflect(view, n);
  // below the horizon a car mirrors the road round it, not the sky
  vec3 seen = mix(uGroundAmb * 0.22, rlSky(vec3(mirror.x, abs(mirror.y), mirror.z)), smoothstep(-0.08, 0.06, mirror.y));
  float glint = pow(max(dot(mirror, uSunDir), 0.0), 120.0) * sh;
  vec3 col = rlLit(vCol, n, 1.0, sh);
  if (!gl_FrontFacing) col *= 0.3;
  else if (mat == 1) col = mix(col, seen, fresnel * 0.45) + uSunCol * glint * 0.6;
  else if (mat == 2) col = mix(col * 0.5, seen, clamp(0.08 + fresnel, 0.0, 1.0)) + uSunCol * glint;
  else if (mat == 3) col = vCol * 1.3 + seen * fresnel;
  else if (mat == 5) col = vState.y > 0.5 ? uBrake * 2.2 : vCol * 0.9 + seen * fresnel * 0.2;
  gl_FragColor = vec4(rlFinish(col, vWorld), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

const OWN_MAIN = 'varying vec3 vCol, vN, vWorld;'; // where the fragment shader of a material from makeMaterial begins

function batchMaterial(uniforms, makeMaterial) {
  if (!makeMaterial) {
    return new THREE.ShaderMaterial({
      uniforms: { ...U, ...uniforms }, vertexColors: true, vertexShader, fragmentShader: `${LIGHT}${FOG}${classicFragment}`,
    });
  }
  const material = makeMaterial({ value: null }, { value: null }, vertexShader);
  const at = material.fragmentShader.lastIndexOf(OWN_MAIN);
  if (at < 0) throw new Error('the look\'s material has no place for a car\'s shader');
  material.fragmentShader = material.fragmentShader.slice(0, at) + realFragment;
  Object.assign(material.uniforms, uniforms);
  material.vertexColors = true;
  return material;
}

// The level for a car `d` m off that has level `was`: a level is left only KEEP beyond its edge.
export function levelAt(d, was) {
  let level = was;
  while (level < 2 && d > LEVELS[level] + KEEP / 2) level++;
  while (level > 0 && d < LEVELS[level - 1] - KEEP / 2) level--;
  return level;
}

// buildTrafficMesh(palette, makeMaterial, count) -> { object, set(i, car), hide(i), dispose() } for `count` cars.
// set() takes { on, shape, colour, x, y, z, yaw, pitch, braking, fade, rolled }: shape a name or a place in SHAPES,
// colour a place in palette.trafficPaint, rolled in metres, fade 0 to 1. A bus keeps its own colours. makeMaterial is
// the factory buildVehicle takes (nothing in Classic). The level of each car is chosen when the mesh is drawn, from the
// camera it is drawn for.
export function buildTrafficMesh(palette, makeMaterial, count) {
  const shapes = SHAPES.map((kind) => [0, 1, 2].map((level) => trafficShape(kind, level, palette)));
  const vertices = shapes.flat().reduce((n, g) => n + g.attributes.position.count, 0);
  const state = new Float32Array(count * 4);
  const stateMap = new THREE.DataTexture(state, count, 1, THREE.RGBAFormat, THREE.FloatType);
  stateMap.needsUpdate = true;
  const material = batchMaterial({ uState: { value: stateMap }, uBrake: { value: new THREE.Color(palette.lampBrake) } }, makeMaterial);
  material.side = THREE.DoubleSide;

  const batch = new THREE.BatchedMesh(count, vertices, 0, material);
  batch.name = 'traffic';
  batch.sortObjects = false;
  batch.frustumCulled = false; // each car is culled by itself
  const ids = shapes.map((levels) => levels.map((g) => batch.addGeometry(g)));
  for (const g of shapes.flat()) g.dispose();

  const shade = new THREE.InstancedMesh(shadeGeometry(palette.carShade), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), count);
  shade.name = 'traffic-shade';
  shade.frustumCulled = false;

  const paints = palette.trafficPaint.map((c) => new THREE.Color(c)), white = new THREE.Color(1, 1, 1);
  const matrix = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0);
  const euler = new THREE.Euler(0, 0, 0, 'YXZ'), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), size = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1), eye = new THREE.Vector3();
  const slots = [];
  for (let i = 0; i < count; i++) {
    batch.addInstance(ids[0][0]);
    batch.setColorAt(i, white);
    batch.setVisibleAt(i, false);
    shade.setMatrixAt(i, none);
    slots.push({ shape: 0, level: 0, x: 0, y: 0, z: 0, shown: false });
  }

  const draw = batch.onBeforeRender;
  batch.onBeforeRender = (renderer, scene, camera, geometry, m, group) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (let i = 0; i < count; i++) {
      const s = slots[i];
      if (!s.shown) continue;
      const level = levelAt(Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z), s.level);
      if (level === s.level) continue;
      s.level = level;
      batch.setGeometryIdAt(i, ids[s.shape][level]);
    }
    draw.call(batch, renderer, scene, camera, geometry, m, group);
  };

  const object = new THREE.Group();
  object.add(batch, shade);

  function hide(i) {
    if (!slots[i].shown) return;
    slots[i].shown = false;
    batch.setVisibleAt(i, false);
    shade.setMatrixAt(i, none);
    shade.instanceMatrix.needsUpdate = true;
  }

  return {
    object,
    hide,
    set(i, car) {
      if (car.on === false) return hide(i);
      const s = slots[i];
      const shape = typeof car.shape === 'string' ? SHAPES.indexOf(car.shape) : car.shape;
      const spec = SPEC[SHAPES[shape]];
      if (!s.shown || shape !== s.shape) {
        s.shape = shape;
        s.shown = true;
        batch.setGeometryIdAt(i, ids[shape][s.level]);
        batch.setVisibleAt(i, true);
      }
      s.x = car.x; s.y = car.y; s.z = car.z;
      euler.set(car.pitch || 0, -car.yaw, 0, 'YXZ');
      quat.setFromEuler(euler);
      batch.setMatrixAt(i, matrix.compose(pos.set(car.x, car.y, car.z), quat, one));
      const paint = car.colour % paints.length;
      batch.setColorAt(i, spec.bus ? white : paints[spec.noBlack && paint === BLACK ? GREY : paint]);
      const fade = car.fade ?? 1;
      state[i * 4] = fade;
      state[i * 4 + 1] = (car.rolled || 0) % (2 * Math.PI * spec.wheel);
      state[i * 4 + 2] = car.braking ? 1 : 0;
      stateMap.needsUpdate = true;
      shade.setMatrixAt(i, matrix.compose(pos.set(car.x, car.y + LIFT, car.z), quat, size.set(spec.width * fade, 1, spec.length * fade)));
      shade.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      batch.dispose();
      material.dispose();
      stateMap.dispose();
      shade.geometry.dispose();
      shade.material.dispose();
      shade.dispose();
    },
  };
}
