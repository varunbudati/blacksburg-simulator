// burruss.js (Realistic): the shape the Realistic look adds to Burruss Hall. The model (landmarks/burruss-hall.js) calls
// a hook here in place of what it would draw. Hooks draw only with the methods of Mesh3, in the model's frame [u, h, d];
// M.dress.fine is 2, or 1 in the Smooth profile.
//
//   window(M, C, f, s, w, sill, head, opts)          a window in place of the model's own; opts.plain on ends and back
//   merlons(M, col, f, s0, s1, h0, h1, size, depth, count)
//   ledge(M, C, f, s0, s1, h0, h1, p0, p1)           a limestone string course or coping
//   lancets(M, C, f, s), panel(M, C, f, s, half)     the tall slots of the turrets and the carved panel
//   extras(M, C, { profile, heightAt, treads, cheeks })  what is added after the rest
//
// The stonework behind all of it is one unbroken face, so nothing is cut into the wall: what looks recessed is what
// stands proud around it, and its sloped sides catch the light and the shade.

import { lerp, front, rear, side, boxUv } from '../landmarks/shared.js';

// ---- Shapes on a face. Points are [s, h]; p is out from the face. ----------------------------------------------------

// A flat polygon of face points [s, h, p], facing whichever way agrees with `hint`, itself [ds, dh, dp].
function facet(M, f, pts, hint, col, uv) {
  const v = pts.map(([s, h, p]) => f.at(s, h, p));
  // the normal of the polygon, by Newell's sum, which does not mind two corners that fall together
  const n = [0, 0, 0];
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const length = Math.hypot(...n);
  if (length < 1e-7) return;
  const to = [0, 1, 2].map(k => f.along[k] * hint[0] + (k === 1 ? hint[1] : 0) + f.out[k] * hint[2]);
  const way = n[0] * to[0] + n[1] * to[1] + n[2] * to[2] < 0 ? -length : length;
  M.poly(v, n.map(x => x / way), col, undefined, uv);
}

// A convex shape standing from p0 to p1 off the face: its front and sides, and its back where it stands free.
function slab(M, f, pts, p0, p1, col, back = false) {
  const cs = pts.reduce((a, q) => a + q[0], 0) / pts.length, ch = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  facet(M, f, pts.map(([s, h]) => [s, h, p1]), [0, 0, 1], col);
  if (back) facet(M, f, pts.map(([s, h]) => [s, h, p0]), [0, 0, -1], col);
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    let ns = b[1] - a[1], nh = a[0] - b[0];
    if (ns * ((a[0] + b[0]) / 2 - cs) + nh * ((a[1] + b[1]) / 2 - ch) < 0) { ns = -ns; nh = -nh; }
    facet(M, f, [[a[0], a[1], p0], [b[0], b[1], p0], [b[0], b[1], p1], [a[0], a[1], p1]], [ns, nh, 0], col);
  }
}
const quadOf = (s0, s1, h0, h1) => [[s0, h0], [s1, h0], [s1, h1], [s0, h1]];

// A shape run along s, its section given as convex [p, h] points: ledges, sills, caps.
function run(M, f, s0, s1, section, col) {
  const cp = section.reduce((a, q) => a + q[0], 0) / section.length, ch = section.reduce((a, q) => a + q[1], 0) / section.length;
  for (let i = 0; i < section.length; i++) {
    const [a, b] = [section[i], section[(i + 1) % section.length]];
    let np = b[1] - a[1], nh = a[0] - b[0];
    if (np * ((a[0] + b[0]) / 2 - cp) + nh * ((a[1] + b[1]) / 2 - ch) < 0) { np = -np; nh = -nh; }
    facet(M, f, [[s0, a[1], a[0]], [s1, a[1], a[0]], [s1, b[1], b[0]], [s0, b[1], b[0]]], [0, nh, np], col);
  }
  for (const [s, way] of [[s0, -1], [s1, 1]]) facet(M, f, section.map(([p, h]) => [s, h, p]), [way, 0, 0], col);
}

// A moulding between two lines of as many points each: up from the face along `a`, flat, and down again along `b`.
// `flat` (0..0.5) is how much of the width each sloped side takes.
function ridge(M, f, a, b, p0, p1, col, flat = 0.3) {
  const mid = (i, t) => [lerp(a[i][0], b[i][0], t), lerp(a[i][1], b[i][1], t)];
  for (let i = 0; i + 1 < a.length; i++) {
    const across = [b[i][0] + b[i + 1][0] - a[i][0] - a[i + 1][0], b[i][1] + b[i + 1][1] - a[i][1] - a[i + 1][1]];
    const k = Math.hypot(...across) || 1, o = [across[0] / k, across[1] / k];
    const inA = [mid(i, flat), mid(i + 1, flat)], inB = [mid(i, 1 - flat), mid(i + 1, 1 - flat)];
    facet(M, f, [[...a[i], p0], [...a[i + 1], p0], [...inA[1], p1], [...inA[0], p1]], [-o[0], -o[1], 0.7], col);
    facet(M, f, [[...inA[0], p1], [...inA[1], p1], [...inB[1], p1], [...inB[0], p1]], [0, 0, 1], col);
    facet(M, f, [[...inB[0], p1], [...inB[1], p1], [...b[i + 1], p0], [...b[i], p0]], [o[0], o[1], 0.7], col);
  }
  // a line that does not come round to its start is closed at both ends
  const last = a.length - 1;
  if (Math.hypot(a[last][0] - a[0][0], a[last][1] - a[0][1]) < 1e-6) return;
  for (const [i, next] of [[0, 1], [last, last - 1]]) {
    facet(M, f, [[...a[i], p0], [...mid(i, flat), p1], [...mid(i, 1 - flat), p1], [...b[i], p0]], [a[i][0] - a[next][0], a[i][1] - a[next][1], 0], col);
  }
}

// A thin flat strip from a to b, for tracery and lattice.
function strip(M, f, a, b, width, p, col) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ns = ((b[1] - a[1]) / l) * width / 2, nh = (-(b[0] - a[0]) / l) * width / 2;
  M.on(f, [[a[0] + ns, a[1] + nh], [b[0] + ns, b[1] + nh], [b[0] - ns, b[1] - nh], [a[0] - ns, a[1] - nh]], p, col);
}

// The height of an arched head at x from the middle, as the model's own.
const arch = (x, half, spring, apex, power = 2.2) => spring + (apex - spring) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / half, power)), 0.6);

// An arched opening as a line up one side, over the head and down the other; `n` spans across the head.
function archLine(s, half, foot, spring, apex, n, power = 2.2) {
  const line = [[s - half, foot]];
  for (let i = 0; i <= n; i++) {
    const x = -half * Math.cos((Math.PI * i) / n); // closer together toward the ends, where the arch turns
    line.push([s + x, i === 0 || i === n ? spring : arch(x, half, spring, apex, power)]);
  }
  line.push([s + half, foot]);
  return line;
}

// The ground of what is carved or cut in: darker than the stone round it, as it would be in its own shade.
const shaded = C => C.carve.clone().multiplyScalar(0.72);

// A small square of carving: a frame and four leaves around a knob. No device.
function quatrefoil(M, C, f, s, h, r, p) {
  ridge(M, f, [[s - r, h - r], [s + r, h - r], [s + r, h + r], [s - r, h + r], [s - r, h - r]],
    [[s - r - 0.08, h - r - 0.08], [s + r + 0.08, h - r - 0.08], [s + r + 0.08, h + r + 0.08], [s - r - 0.08, h + r + 0.08], [s - r - 0.08, h - r - 0.08]], 0, p + 0.03, C.trim);
  M.rect(f, s - r, s + r, h - r, h + r, p - 0.015, shaded(C));
  for (const [ds, dh] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const at = (a, c) => [s + r * (a * ds - c * dh), h + r * (a * dh + c * ds)];
    M.on(f, [at(0.12, 0), at(0.5, -0.32), at(0.9, 0), at(0.5, 0.32)], p, C.trim);
  }
  M.on(f, quadOf(s - r * 0.14, s + r * 0.14, h - r * 0.14, h + r * 0.14), p + 0.01, C.trim);
}

// A crisscross of thin bars over a band from s0 to s1 and h0 to h1, about `step` apart.
function lattice(M, f, s0, s1, h0, h1, step, p, col) {
  const n = Math.max(1, Math.round((s1 - s0) / step)), w = (s1 - s0) / n;
  for (let i = 0; i < n; i++) {
    strip(M, f, [s0 + i * w, h0], [s0 + (i + 1) * w, h1], 0.05, p, col);
    strip(M, f, [s0 + i * w, h1], [s0 + (i + 1) * w, h0], 0.05, p + 0.004, col);
  }
}

// ---- Windows --------------------------------------------------------------------------------------------------------

const GLASS = 0.03, FACE = 0.085, PROUD = 0.11; // of the glass, of the surround, and of the sill and hood

// A stone window: a surround with a splayed inner edge, glass a light at a time, stone mullions and transoms. The end
// and back walls have many and are seen from further off, so theirs are flat; what depth they show is the glass's own.
function window(M, C, f, s, w, sill, head, opts = {}) {
  const { lights = 2, tiers = 2, rise = 0, frame = C.trim, plain = false } = opts;
  const fine = M.dress.fine > 1, deep = fine && !plain;
  const half = w / 2, spring = head - rise;
  const n = rise ? (fine ? (plain ? 6 : 8) : 4) : 1;
  const xs = [...Array(n + 1)].map((_, i) => -half + (w * i) / n);
  const tops = xs.map(x => (rise ? arch(x, half + 0.001, spring, head, 2) : head));
  // the underside of the head, as the straight pieces that are drawn
  const topAt = x => {
    const i = Math.max(0, Math.min(n - 1, Math.floor((x + half) / (w / n))));
    return lerp(tops[i], tops[i + 1], Math.max(0, Math.min(1, (x - xs[i]) / (w / n))));
  };
  // the edge of the opening grown by t, and its foot `low` under the sill: foot left, foot right, then the head
  const outline = (t, low) => [[s - half - t, sill - low], [s + half + t, sill - low],
    ...[...xs.keys()].reverse().map(i => [s + xs[i] + (i === n ? t : i === 0 ? -t : 0), tops[i] + t])];
  const narrow = w < 0.4, wide = narrow ? 0.07 : 0.14;
  const inner = outline(0, 0), outer = outline(wide, 0.1);
  const bevel = 0.045;
  const lip = deep ? outline(bevel, bevel) : inner;
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    if (!deep) {
      M.on(f, [inner[i], outer[i], outer[j], inner[j]], FACE, frame);
      continue;
    }
    const e = [outer[j][0] - outer[i][0], outer[j][1] - outer[i][1]];
    let ns = e[1], nh = -e[0];
    if (ns * (outer[i][0] - s) + nh * (outer[i][1] - (sill + head) / 2) < 0) { ns = -ns; nh = -nh; }
    const k = Math.hypot(ns, nh) || 1;
    facet(M, f, [[...lip[i], FACE], [...outer[i], FACE], [...outer[j], FACE], [...lip[j], FACE]], [0, 0, 1], frame);
    facet(M, f, [[...inner[i], GLASS], [...lip[i], FACE], [...lip[j], FACE], [...inner[j], GLASS]], [-ns / k, -nh / k, 0.7], frame);
    facet(M, f, [[...outer[i], 0], [...outer[i], FACE], [...outer[j], FACE], [...outer[j], 0]], [ns / k, nh / k, 0], frame);
  }

  // the lights and the tiers: a wing bay of the model has four lights, the building three
  const across = narrow ? 1 : lights === 4 ? 3 : lights;
  const high = spring - sill;
  const at = tiers >= 3 ? [0.36, 0.68] : tiers === 2 && high > 0.9 ? [0.67] : [];
  const bars = at.map(t => sill + t * high);
  const bar = w / across > 0.45 ? 0.035 : 0.025;
  const stone = (pts, p, way) => { // a mullion or transom: flat, or with its two sides splayed back to the glass
    if (!deep) return M.on(f, pts.map(q => q.slice(0, 2)), p, frame);
    const [a, b, c, d] = pts; // a, b along one side; c, d along the other; way: from the first side to the second
    const mid = (q, r) => [lerp(q[0], r[0], 0.28), lerp(q[1], r[1], 0.28)];
    const ma = mid(a, d), mb = mid(b, c), mc = mid(c, b), md = mid(d, a);
    facet(M, f, [[...ma, p], [...mb, p], [...mc, p], [...md, p]], [0, 0, 1], frame);
    facet(M, f, [[...a, GLASS], [...b, GLASS], [...mb, p], [...ma, p]], [-way[0], -way[1], 0.8], frame);
    facet(M, f, [[...d, GLASS], [...c, GLASS], [...mc, p], [...md, p]], [way[0], way[1], 0.8], frame);
  };
  for (let i = 0; i < across; i++) {
    const x0 = -half + (w * i) / across, x1 = -half + (w * (i + 1)) / across;
    const cuts = [x0, ...xs.filter(x => x > x0 + 1e-6 && x < x1 - 1e-6), x1];
    const rows = [sill, ...bars];
    for (let j = 0; j < rows.length; j++) {
      const top = j + 1 < rows.length ? [[s + x1, rows[j + 1]], [s + x0, rows[j + 1]]] : [...cuts].reverse().map(x => [s + x, topAt(x)]);
      const pane = [[s + x0, rows[j]], [s + x1, rows[j]], ...top];
      M.on(f, pane, GLASS, C.glass, boxUv(pane));
    }
    // the sash rail across the lower light
    if (deep && bars.length) {
      const h = sill + (bars[0] - sill) / 2;
      M.rect(f, s + x0 + bar, s + x1 - bar, h - 0.022, h + 0.022, GLASS + 0.015, C.lead);
    }
  }
  for (let i = 1; i < across; i++) {
    const x = -half + (w * i) / across;
    const foot = deep ? sill - bevel : sill; // down the bevel of the opening, or a notch shows under it
    stone([[s + x - bar * 1.6, foot], [s + x - bar * 1.6, topAt(x - bar * 1.6)], [s + x + bar * 1.6, topAt(x + bar * 1.6)], [s + x + bar * 1.6, foot]], FACE - 0.005, [1, 0]);
  }
  for (const h of bars) stone([[s - half, h - bar * 1.5], [s + half, h - bar * 1.5], [s + half, h + bar * 1.5], [s - half, h + bar * 1.5]], FACE - 0.012, [0, 1]);

  if (!deep) return;
  // the sill: a sloped block that throws its shade on the wall
  const low = sill - 0.1;
  run(M, f, s - half - wide - 0.04, s + half + wide + 0.04, [[0, low - 0.13], [PROUD - 0.04, low - 0.13], [PROUD, low - 0.08], [PROUD, low - 0.04], [0, low + 0.015]], frame);
  if (w < 1) return;
  // the hood over the top and ground rows, turned down at its ends
  if (frame === C.trim && (rise > 0 || sill > 8.8 && sill < 9.3 || sill < 1.6)) {
    const a = outline(wide, 0).slice(2).reverse(), b = outline(wide + 0.11, 0).slice(2).reverse();
    const drop = 0.3;
    ridge(M, f, [[a[0][0], a[0][1] - drop], ...a, [a[a.length - 1][0], a[a.length - 1][1] - drop]],
      [[b[0][0], b[0][1] - drop - 0.11], ...b, [b[b.length - 1][0], b[b.length - 1][1] - drop - 0.11]], 0, PROUD, C.cap, 0.25);
  }
  // long and short stones toothed into the wall, four a side
  if (frame === C.trim) {
    const piece = (spring - sill) / 4;
    for (let j = 0; j < 4; j++) {
      const long = j % 2 ? 0.07 : 0.22;
      for (const way of [-1, 1]) {
        const edge = s + way * (half + wide), far = edge + way * long;
        M.rect(f, Math.min(edge, far), Math.max(edge, far), sill + j * piece + 0.02, sill + (j + 1) * piece - 0.02, 0.04, C.trim);
      }
    }
  }
}

// ---- The roofline -----------------------------------------------------------------------------------------------------

// Each merlon under a limestone cap that overhangs it a little.
function merlons(M, col, f, s0, s1, h0, h1, size, depth, count) {
  const gap = (s1 - s0 - count * size) / (count - 1), cap = M.dress.fine > 1 ? 0.09 : 0;
  for (let i = 0; i < count; i++) {
    const a = s0 + i * (size + gap), b = a + size;
    M.block(f, a, b, h0, h1 - cap, -depth, 0, col);
    if (cap) M.as('limestone', () => run(M, f, a - 0.04, b + 0.04, [[-depth - 0.04, h1 - cap], [0.05, h1 - cap], [0.05, h1 - 0.045], [-depth / 2, h1], [-depth - 0.04, h1 - 0.045]], col));
  }
}

// A string course or coping: a sloped top that sheds the light, a face, and a chamfer under it.
function ledge(M, C, f, s0, s1, h0, h1, p0, p1) {
  const high = h1 - h0;
  run(M, f, s0, s1, [[p0, h0], [p1 * 0.55, h0], [p1, h0 + high * 0.3], [p1, h1 - high * 0.35], [Math.min(0, p1), h1], [p0, h1]], C.trim);
}

// ---- The tower ----------------------------------------------------------------------------------------------------------

// The three tall blind slots of a turret face: deep square-headed stone frames, splayed in to a shaded back.
function lancets(M, C, f, s) {
  const fine = M.dress.fine > 1;
  for (let i = -1; i <= 1; i++) {
    const x = s + i * 0.95;
    const line = (half, foot, head) => [[x - half, foot], [x - half, head], [x + half, head], [x + half, foot]];
    M.rect(f, x - 0.28, x + 0.28, 23, 26.55, 0.02, shaded(C));
    ridge(M, f, line(0.26, 23, 26.5), line(0.46, 22.86, 26.8), 0.015, 0.18, C.trim, 0.22);
    // a pointed head cut into the top of each slot
    for (const way of [-1, 1]) M.on(f, [[x + way * 0.27, 26.51], [x + way * 0.27, 25.95], [x + way * 0.17, 26.27], [x, 26.51]], 0.09, C.trim);
    if (!fine) continue;
    M.rect(f, x - 0.03, x + 0.03, 23, 26.45, 0.055, C.carved);
    for (const h of [23.9, 25]) strip(M, f, [x - 0.26, h - 0.2], [x + 0.26, h + 0.2], 0.04, 0.04, C.carved);
  }
  run(M, f, s - 1.47, s + 1.47, [[0, 22.6], [0.2, 22.74], [0.2, 22.86], [0, 23.02]], C.trim);
  run(M, f, s - 1.47, s + 1.47, [[0, 26.76], [0.22, 26.86], [0.22, 26.96], [0, 27.14]], C.trim);
}

// The carved panel between the turrets: raised upright ribs with crossing lines under pointed heads, a tall blind
// arcade above them, all in a frame. No device.
function panel(M, C, f, s, half) {
  const fine = M.dress.fine > 1;
  M.rect(f, s - half, s + half, 21, 26.5, 0.025, shaded(C));
  // the frame: up both sides and across at the foot, the middle and the head
  for (const way of [-1, 1]) slab(M, f, quadOf(s + way * half - 0.09, s + way * half + 0.09, 21, 26.5), 0, 0.16, C.trim);
  for (const [h, high] of [[20.9, 0.24], [24.75, 0.2], [26.32, 0.18]]) run(M, f, s - half - 0.1, s + half + 0.1, [[0, h], [0.17, h + 0.04], [0.17, h + high - 0.07], [0, h + high]], C.trim);
  // the lower part
  const bays = 5, w = (2 * half - 0.18) / bays, from = s - half + 0.09;
  for (let i = 1; i < bays; i++) slab(M, f, quadOf(from + i * w - 0.06, from + i * w + 0.06, 21.14, 24.75), 0.025, 0.14, C.trim);
  for (let i = 0; i < bays; i++) {
    const a = from + i * w + (i ? 0.05 : 0), b = from + (i + 1) * w - (i < bays - 1 ? 0.05 : 0), m = (a + b) / 2;
    for (const [e, t] of [[a, 1], [b, -1]]) M.on(f, [[e, 24.75], [e, 24.2], [e + t * 0.06, 24.45], [m, 24.68], [m, 24.75]], 0.08, C.trim);
    if (!fine) continue;
    for (let h = 21.35; h < 23.9; h += 0.82) {
      strip(M, f, [a, h], [b, h + 0.6], 0.075, 0.07, C.cap);
      strip(M, f, [a, h + 0.6], [b, h], 0.075, 0.074, C.cap);
    }
  }
  // the arcade, under it a row of small drops
  if (fine) for (let i = 0; i < bays; i++) {
    const m = from + (i + 0.5) * w;
    M.on(f, [[m - 0.14, 24.75], [m, 24.42], [m + 0.14, 24.75]], 0.1, C.trim);
  }
  const arches = 6, step = (2 * half - 0.18) / arches;
  for (let i = 0; i < arches; i++) {
    const m = from + (i + 0.5) * step;
    const line = (r, spring, apex) => [[m - r, 24.95], [m - r, spring], [m, apex], [m + r, spring], [m + r, 24.95]];
    ridge(M, f, line(step / 2 - 0.09, 25.65, 26.05), line(step / 2, 25.72, 26.24), 0.025, 0.12, C.trim, 0.25);
    if (fine) {
      M.rect(f, m - 0.025, m + 0.025, 24.95, 25.75, 0.065, C.trim);
      strip(M, f, [m - step / 2, 26.32], [m, 26.02], 0.04, 0.07, C.trim);
      strip(M, f, [m, 26.02], [m + step / 2, 26.32], 0.04, 0.074, C.trim);
    }
  }
}

// ---- What the model does not have ---------------------------------------------------------------------------------------

const DOOR = { half: 1.75, spring: 3.55, apex: 4.7 };

// The doorway: two orders stepping in toward the doors, and two mouldings round them on the face.
function doorway(M, C, f) {
  const fine = M.dress.fine > 1, n = fine ? 16 : 8, { half, spring, apex } = DOOR;
  const line = (grow, up) => archLine(0, half + grow, -0.3, spring + up, apex + up, n);
  // inside the reveal, each nearer the doors and narrower
  for (const [wide, narrow, p] of [[0, -0.1, -0.08], [-0.1, -0.19, -0.18]]) {
    const a = line(narrow, narrow * 0.7), b = line(wide, wide * 0.7);
    for (let i = 0; i + 1 < a.length; i++) {
      facet(M, f, [[...a[i], p], [...a[i + 1], p], [...b[i + 1], p], [...b[i], p]], [0, 0, 1], wide ? C.shade : C.trim);
      const ds = -(a[i][0] + a[i + 1][0]), dh = spring - (a[i][1] + a[i + 1][1]) / 2;
      facet(M, f, [[...a[i], -0.3], [...a[i + 1], -0.3], [...a[i + 1], p], [...a[i], p]], [ds, dh, 0], C.shade);
    }
  }
  ridge(M, f, line(0.02, 0.02), line(0.22, 0.17), 0, 0.14, C.trim, 0.35);
  ridge(M, f, line(0.4, 0.3), line(0.66, 0.55), 0.03, 0.15, C.trim, 0.3);
  // the bases the mouldings stand on
  for (const s of [-1, 1]) slab(M, f, quadOf(s * 1.78 - (s < 0 ? 0.66 : 0), s * 1.78 + (s > 0 ? 0.66 : 0), -0.3, 0.55), 0, 0.2, C.trim);

  // the leaves of the door: stiles, rails and pointed frames round the lights, in wood
  const d = front(-0.02);
  for (const x of [-0.875, 0.875]) slab(M, d, quadOf(x - 0.035, x + 0.035, 0, 2.95), 0, 0.055, C.door);
  for (const h of [0.45, 2.92, 3.14]) slab(M, d, quadOf(-1.55, 1.55, h - 0.05, h + 0.05), 0, 0.065, C.door);
  if (!fine) return;
  for (const x of [-1.3, -0.45, 0.45, 1.3]) {
    const edge = (g) => [[x - 0.24 - g, 0.7 - g], [x - 0.24 - g, 2.3], [x, 2.75 + g * 1.4], [x + 0.24 + g, 2.3], [x + 0.24 + g, 0.7 - g], [x - 0.24 - g, 0.7 - g]];
    ridge(M, d, edge(0), edge(0.07), 0.02, 0.055, C.door, 0.3);
  }
  // the bars of the lights over the doors
  for (let i = 0; i <= 6; i++) {
    const x = -1.74 + i * 0.58, top = arch(Math.min(Math.abs(x), 1.7), half, spring, apex) - 0.05;
    M.rect(d, x - 0.04, x + 0.04, 3.19, top, 0.05, C.door);
  }
}

// The carving between the doorway, the name band and the great window, and the window's own surround and tracery.
function frontispiece(M, C, f) {
  const fine = M.dress.fine > 1;
  // the spandrels of the door
  for (const s of [-1, 1]) {
    quatrefoil(M, C, f, s * 2.17, 4.94, 0.27, 0.09);
    M.on(f, [[s * 0.75, 5.34], [s * 1.8, 5.02], [s * 1.8, 5.34]], 0.075, shaded(C));
    if (fine) {
      for (const [x, h, r] of [[1.62, 5.19, 0.11], [1.22, 5.25, 0.07], [2.62, 5.14, 0.1]]) {
        M.on(f, [[s * x - r * 1.6, h], [s * x, h - r], [s * x + r * 1.6, h], [s * x, h + r]], 0.09, C.trim);
      }
    }
  }
  // round the plain name band, and the frieze over the window, which is a lattice of leaves
  for (const [h0, h1] of [[5.68, 5.78], [6.5, 6.6], [10.93, 11.02], [11.62, 11.74]]) {
    const half = h0 < 8 ? 2.95 : 2.65;
    run(M, f, -half, half, [[0, h0], [0.15, h0 + 0.02], [0.15, h1 - 0.04], [0, h1]], C.trim);
  }
  M.rect(f, -2.6, 2.6, 11.02, 11.64, 0.095, shaded(C));
  lattice(M, f, -2.55, 2.55, 11.04, 11.6, fine ? 0.5 : 0.85, 0.11, C.trim);
  if (fine) {
    for (let i = -4.5; i <= 4.5; i++) {
      const x = i * 0.51;
      M.on(f, [[x - 0.11, 11.32], [x, 11.13], [x + 0.11, 11.32], [x, 11.51]], 0.125, C.trim);
    }
  }
  // the cresting along the top
  for (let i = -13; i <= 13; i++) {
    const x = i * 0.4;
    if (fine) slab(M, f, [[x - 0.17, 11.8], [x + 0.17, 11.8], [x, 12.1]], -0.05, 0.08, C.trim, true);
  }
  run(M, f, -5.6, 5.6, [[-0.02, 11.66], [0.14, 11.7], [0.14, 11.78], [-0.02, 11.86]], C.trim);

  // the great window: a deep moulded surround with its head following the arch, and a hood over that
  const head = x => arch(x, 1.6, 9.95, 10.5);
  const n = fine ? 12 : 6;
  const line = (grow, up) => archLine(0, 1.6 + grow, 7.4, 9.95 + up, 10.5 + up, n);
  ridge(M, f, line(0.02, 0.01), line(0.34, 0.27), 0.04, 0.2, C.trim, 0.25);
  ridge(M, f, line(0.4, 0.33), line(0.52, 0.43), 0.02, 0.14, C.cap, 0.3);
  run(M, f, -2.05, 2.05, [[0, 6.9], [0.2, 7], [0.2, 7.12], [0, 7.3]], C.trim);
  if (!fine) return;
  // five cusped heads under the transom, and ten small pointed lights over it
  for (let i = 0; i < 5; i++) {
    const m = -1.28 + 0.64 * i;
    for (const way of [-1, 1]) {
      M.on(f, [[m + way * 0.27, 9.12], [m + way * 0.27, 8.5], [m + way * 0.19, 8.82], [m + way * 0.06, 9.02], [m, 9.12]], 0.118, C.trim);
      const x = m + way * 0.16, top = head(x) - 0.01;
      for (const t of [-1, 1]) {
        M.on(f, [[x + t * 0.13, top], [x + t * 0.13, top - 0.36], [x + t * 0.075, top - 0.17], [x, top - 0.04], [x, top]], 0.118, C.trim);
      }
      strip(M, f, [x - 0.14, 9.55], [x, 9.72], 0.035, 0.112, C.trim);
      strip(M, f, [x, 9.72], [x + 0.14, 9.55], 0.035, 0.116, C.trim);
    }
  }
}

// The niches, lanterns, shafts and tall blind panels on each side of the door.
function sides(M, C, f) {
  const fine = M.dress.fine > 1;
  for (const s of [-1, 1]) {
    const x = s * 4.2;
    // the canopy: a little hexagonal roof with gablets and a finial
    slab(M, f, [[x - 0.45, 6.05], [x + 0.45, 6.05], [x + 0.36, 6.34], [x - 0.36, 6.34]], 0, 0.27, C.trim, true);
    for (const t of [-1, 0, 1]) slab(M, f, [[x + t * 0.27 - 0.12, 6.3], [x + t * 0.27 + 0.12, 6.3], [x + t * 0.27, 6.62]], 0.2, 0.27, C.trim, true);
    slab(M, f, [[x - 0.2, 6.34], [x + 0.2, 6.34], [x + 0.05, 6.85], [x - 0.05, 6.85]], 0, 0.18, C.cap, true);
    slab(M, f, [[x, 6.8], [x + 0.09, 6.93], [x, 7.06], [x - 0.09, 6.93]], 0.04, 0.16, C.trim, true);
    if (fine) for (const t of [-1, 0, 1]) M.on(f, [[x + t * 0.27 - 0.07, 6.07], [x + t * 0.27 + 0.07, 6.07], [x + t * 0.27, 6.24]], 0.29, C.shade);
    // the openings pierced in the canopy, and the shade inside the niche
    for (const t of [-1, 1]) M.rect(f, x + t * 0.17 - 0.07, x + t * 0.17 + 0.07, 6.08, 6.3, 0.295, shaded(C));
    M.rect(f, x - 0.37, x + 0.37, 4.42, 6.02, 0.06, shaded(C));
    // its slim side shafts, and the corbel that carries the niche
    for (const t of [-1, 1]) slab(M, f, quadOf(x + t * 0.41 - 0.045, x + t * 0.41 + 0.045, 4.4, 6.05), 0, 0.2, C.trim);
    slab(M, f, [[x - 0.14, 3.85], [x + 0.14, 3.85], [x + 0.44, 4.2], [x - 0.44, 4.2]], 0, 0.18, C.trim, true);

    // the lantern: a pointed cap, a foot and the bracket that holds it
    M.as('bronze', () => {
      slab(M, f, [[x - 0.23, 3.2], [x + 0.23, 3.2], [x + 0.03, 3.46], [x - 0.03, 3.46]], 0.04, 0.36, C.dark, true);
      slab(M, f, [[x - 0.03, 2.3], [x + 0.03, 2.3], [x + 0.13, 2.55], [x - 0.13, 2.55]], 0.08, 0.3, C.dark, true);
      for (const t of [-0.15, 0, 0.15]) M.rect(f, x + t - 0.018, x + t + 0.018, 2.55, 3.2, 0.39, C.dark);
      if (fine) for (const [a, b] of [[[0, 3.46], [0.2, 3.66]], [[0.2, 3.66], [0.42, 3.6]], [[0.42, 3.6], [0.46, 3.36]], [[0.46, 3.36], [0.34, 3.3]]]) {
        strip(M, f, [x + s * a[0], a[1]], [x + s * b[0], b[1]], 0.035, 0.05, C.dark);
      }
    });

    // the tall blind panel over the niche: a deep frame to a pointed head, a shaft up its middle and tracery
    const inside = [[x - 0.34, 7.3], [x - 0.34, 10.55], [x, 11], [x + 0.34, 10.55], [x + 0.34, 7.3]];
    const outside = [[x - 0.56, 7.3], [x - 0.56, 10.75], [x, 11.45], [x + 0.56, 10.75], [x + 0.56, 7.3]];
    ridge(M, f, inside, outside, 0.02, 0.17, C.trim, 0.3);
    M.on(f, inside, 0.07, shaded(C));
    run(M, f, x - 0.56, x + 0.56, [[0, 7.08], [0.18, 7.14], [0.18, 7.22], [0, 7.36]], C.trim);
    if (fine) {
      slab(M, f, quadOf(x - 0.035, x + 0.035, 7.35, 10.1), 0.04, 0.1, C.trim);
      for (const t of [-1, 1]) {
        M.on(f, [[x + t * 0.34, 10.55], [x + t * 0.34, 9.9], [x + t * 0.22, 10.25], [x, 10.1], [x, 10.55]], 0.085, C.carved);
        strip(M, f, [x, 10.55], [x + t * 0.3, 10.2], 0.04, 0.1, C.trim);
      }
    }

    // each shaft: a base, and sloped set-offs where it steps back
    for (const [at, width] of [[3.15, 0.55], [5.25, 0.6]]) {
      const m = s * at, h = width / 2;
      run(M, f, m - h - 0.05, m + h + 0.05, [[0, -0.3], [0.36, -0.3], [0.36, 0.62], [0.26, 0.8], [0, 0.8]], C.trim);
      run(M, f, m - h - 0.03, m + h + 0.03, [[0, 6.7], [0.32, 6.7], [0, 7.2]], C.trim);
      run(M, f, m - h + 0.04, m + h - 0.04, [[0, 9.35], [0.27, 9.35], [0.27, 9.45], [0.18, 9.7], [0, 9.7]], C.trim);
      run(M, f, m - h + 0.08, m + h - 0.08, [[-0.28, 12.35], [0.2, 12.35], [0.2, 12.45], [-0.05, 12.62], [-0.28, 12.55]], C.cap);
    }
  }
}

// The string courses, carved squares and slit frames up the face of the tower, and its two carved bands.
function towerWork(M, C) {
  const fine = M.dress.fine > 1;
  for (const s of [-1, 1]) {
    const x = s * 3.85;
    // carved squares under and over the slits
    quatrefoil(M, C, front(-0.4), x, 15.3, 0.36, 0.07);
    quatrefoil(M, C, front(0.4), x, 20.8, 0.36, 0.07);
    // the frame of the slit
    const f = front(-0.15);
    const at = (g) => [[x - 0.15 - g, 17.1 - g], [x - 0.15 - g, 18.9 + g], [x + 0.15 + g, 18.9 + g], [x + 0.15 + g, 17.1 - g], [x - 0.15 - g, 17.1 - g]];
    ridge(M, f, at(0.01), at(0.2), 0.05, 0.17, C.trim, 0.3);
    M.rect(f, x - 0.16, x + 0.16, 17.09, 18.91, 0.1, shaded(C));
    // small dark loops under the crenels
    if (fine) for (const t of [-0.65, 0.65]) M.rect(front(0.5), s * 3.85 + t - 0.09, s * 3.85 + t + 0.09, 27.95, 28.55, 0.03, C.dark);
  }
  const core = front(0.65);
  for (const [h0, h1, half] of [[11.8, 12.55, 1.4], [15.9, 16.7, 1.2]]) {
    run(M, core, -half - 0.1, half + 0.1, [[0, h0 - 0.08], [0.17, h0 - 0.03], [0.17, h0 + 0.04], [0, h0 + 0.1]], C.trim);
    run(M, core, -half - 0.1, half + 0.1, [[0, h1 - 0.06], [0.17, h1], [0.17, h1 + 0.06], [0, h1 + 0.12]], C.trim);
    lattice(M, core, -half, half, h0 + 0.12, h1 - 0.1, fine ? 0.4 : 0.8, 0.11, C.trim);
  }
}

// The front range: caps on the small blocks of the wing parapets, set-offs on the buttresses, the plinth's light
// weathering course and a point on each gable's finial.
function range(M, C) {
  const fine = M.dress.fine > 1;
  const wing = front(8.7), pavilion = front(7.7);
  const weather = (f, a, b) => run(M, f, a, b, [[0, 0.72], [0.14, 0.72], [0.14, 0.79], [0, 0.93]], C.shade);
  for (const s of [-1, 1]) {
    const span = (a, b) => (s < 0 ? [-b, -a] : [a, b]);
    for (const x of [13, 16.2, 19.4, 22.6, 25.8]) {
      const m = s * x;
      slab(M, wing, [[m - 0.52, 13.05], [m + 0.52, 13.05], [m, 13.38]], -0.38, 0.09, C.trim, true);
      if (fine) M.on(wing, [[m - 0.2, 12.8], [m, 12.62], [m + 0.2, 12.8], [m, 12.98]], 0.04, C.carved);
    }
    for (const x of [15.95, 19.65, 23.35, 27.1]) {
      for (const [h, out] of [[3.85, 0.37], [7.25, 0.38]]) run(M, wing, s * x - 0.33, s * x + 0.33, [[0, h], [out, h + 0.05], [out, h + 0.1], [0, h + 0.3]], C.trim);
    }
    run(M, pavilion, s * 11 - 0.42, s * 11 + 0.42, [[0, 6], [0.34, 6.05], [0.34, 6.12], [0, 6.4]], C.trim);
    for (const [a, b] of [[11.45, 15.62], [16.28, 19.32], [19.98, 23.02], [23.68, 26.77]]) weather(wing, ...span(a, b));
    weather(pavilion, ...span(6.4, 10.6));
    weather(pavilion, ...span(27.45, s < 0 ? 35.15 : 35.35));
    M.rect(pavilion, s * 31.35 - 0.15, s * 31.35 + 0.15, 12.38, 14.32, 0.1, shaded(C)); // the gable's slit
    slab(M, pavilion, [[s * 31.35 - 0.24, 18.4], [s * 31.35 + 0.24, 18.4], [s * 31.35, 18.95]], -0.14, 0.14, C.trim, true);
  }
}

// The arched door at the back: a moulding round it, and the framing of its two leaves.
function backDoor(M, C) {
  const f = rear(101.7), s = 0.8, n = M.dress.fine > 1 ? 14 : 8; // the middle of the back's middle bay
  ridge(M, f, archLine(s, 1.34, 0, 3.02, 3.93, n), archLine(s, 1.62, 0, 3.3, 4.3, n), 0.08, 0.2, C.trim, 0.3);
  ridge(M, f, archLine(s, 1.82, 0, 3.55, 4.64, n), archLine(s, 2.02, 0, 3.72, 4.9, n), 0, 0.15, C.cap, 0.3);
  M.as('wood', () => {
    for (const x of [-1.22, -0.66, -0.1, 0.1, 0.66, 1.22]) slab(M, f, quadOf(s + x - 0.045, s + x + 0.045, 0, 2.9), 0.11, 0.15, C.door);
    for (const h of [0.25, 1.2, 2.9]) slab(M, f, quadOf(s - 1.27, s + 1.27, h - 0.07, h + 0.07), 0.11, 0.165, C.door);
  });
}

// A lip on the front edge of each step, and thick caps on the sloping walls beside them.
function steps(M, C, treads, cheeks) {
  if (M.dress.fine > 1) {
    for (const { b, h, half } of treads) run(M, front(b), -half, half, [[0, h - 0.055], [0.035, h - 0.045], [0.035, h], [0, h]], C.steps);
  }
  for (const { u0, u1, a, b, top0, top1 } of cheeks) {
    const s = side(0, 1); // s is d, h is up, p is u
    const out = Math.sign(u1 - u0) * 0.07, lo = Math.min(u0 - out, u1 + out), hi = Math.max(u0 - out, u1 + out);
    const at = (d, k) => (d === a ? top0 : top1) + k;
    const ring = p => [[a, at(a, -0.1), p], [b, at(b, -0.1), p], [b, at(b, 0.05), p], [a, at(a, 0.05), p]];
    for (const [p, way] of [[lo, -1], [hi, 1]]) facet(M, s, ring(p), [0, 0, way], C.cap);
    for (const [k, way] of [[-0.1, -1], [0.05, 1]]) facet(M, s, [[a, at(a, k), lo], [b, at(b, k), lo], [b, at(b, k), hi], [a, at(a, k), hi]], [0, way, 0], C.cap);
    for (const [d, way] of [[a, 1], [b, -1]]) facet(M, s, [[d, at(d, -0.1), lo], [d, at(d, -0.1), hi], [d, at(d, 0.05), hi], [d, at(d, 0.05), lo]], [way, 0, 0], C.cap);
  }
}

function extras(M, C, { treads, cheeks }) {
  const f = front(-0.3); // the face of the limestone entrance
  doorway(M, C, f);
  frontispiece(M, C, f);
  sides(M, C, f);
  towerWork(M, C);
  range(M, C);
  backDoor(M, C);
  steps(M, C, treads, cheeks);
}

export default { window, merlons, ledge, lancets, panel, extras };
