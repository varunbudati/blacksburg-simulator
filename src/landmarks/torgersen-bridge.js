// torgersen-bridge.js: Torgersen Bridge, the reading room that spans Alumni Mall on one very flat arch, between two
// stone pavilions. One vertex-coloured mesh. Modelled in the bridge's own frame:
//   u  along the bridge, from the Torgersen Hall end toward the library
//   h  height above the Mall
//   v  across it, positive to the north-east
// Heights are estimated from photos. No open photo shows the north-east face, so it repeats the south-west one, and the
// arch and the window bays carry no lettering and no carved devices.

import { front, rear, side, Mesh3, coursed, hokieStone, HOKIE_MIX, surface, surfaces as tagged, lerp, boxUv } from './shared.js';
import { windowAt, archPoints } from './kit.js';

const OX = 220, OZ = -240, COS = 0.616, SIN = 0.788;  // the axis runs 52 degrees from east toward south
export const Y0 = 9.3;                                // the Mall under the arch
export const toWorld = (u, v) => [OX + COS * u + SIN * v, OZ + SIN * u - COS * v];
export const toLocal = (x, z) => [COS * (x - OX) + SIN * (z - OZ), SIN * (x - OX) - COS * (z - OZ)];
const FRAME = { ox: OX, oz: OZ, cos: COS, sin: -SIN, y0: Y0 };

const FOOT = -1.5;                                    // walls start here, under the lowest ground beside them
const SPAN = { u0: 19, u1: 62, v0: -8.45, v1: 7.85 };
const PAV = { v0: -8.75, v1: 8.2, end: 81, long: 19, roof: 16.5, wall: 17.5, top: 18.2 };
// the narrow necks to Torgersen Hall and to the library
const LINKS = [{ u0: -2.7, u1: 0, end: -1, h: 12.6 }, { u0: 81, u1: 84.9, end: 1, h: 12.2 }];
const LINK_V = [-2.75, 2.1];

const MID = (SPAN.u0 + SPAN.u1) / 2;
// The underside of the arch: 3.3 m up at the pavilions, 6.6 at the crown.
export const archAt = u => Math.sqrt(71.7 ** 2 - (u - MID) ** 2) - 65.1;
const slope = u => -(u - MID) / Math.sqrt(71.7 ** 2 - (u - MID) ** 2);
const RING = 1.1;                                     // the pale stone ring round the arch
const GIRDER = 0.8, DEEP = 0.35;                      // the arch ribs along both faces, and how far the soffit lies above

export const PITCH = 3.8;
export const WINDOWS = Array.from({ length: 11 }, (_, i) => MID + (i - 5) * PITCH);
const WIN = { w: 2.1, sill: 9.1, head: 13.6, rise: 0.4, lights: 3, transom: 12.15 };
const CREAM_FROM = 13.45, ROOF = 16, PARAPET = 16.5;

export const PIERS = [24, 57].flatMap(u => [-6.6, 6.6].map(v => ({ u, v, half: 0.85 })));
const CROSS = { spring: 3.0, rise: 1.2, half: 0.45 }; // the low arch from one pier to the other at each end

function colours(THREE, palette) {
  const c = v => new THREE.Color(v);
  const mix = (a, b, t) => c(a).lerp(c(b), t);
  const [stone, blue, tan, rose] = hokieStone(THREE, palette);
  const C = {
    stone, blue, tan, rose,
    plinth: stone.clone().lerp(c(palette.base), 0.45),
    cream: c(palette.trim),
    pale: c(palette.trim).multiplyScalar(1.1),
    sunk: c(palette.trim).multiplyScalar(0.76),
    shade: c(palette.trim).multiplyScalar(0.9),
    glass: c(palette.glass),
    bar: mix(palette.glass, palette.roof, 0.65),
    door: mix(palette.trunk, palette.roof, 0.25),
    roof: c(palette.roof),
  };
  tagged(C, { hokie: ['stone', 'blue', 'tan', 'rose'], cream: ['pale', 'cream', 'sunk', 'shade'], glazing: ['glass'], bronze: ['bar'], wood: ['door'], flatRoof: ['roof'] });
  surface(C.plinth, 'plinth');
  return C;
}

const stoneWall = (M, C, f, s0, s1, h0, h1) => coursed(M, f, s0, s1, h0, h1, {
  course: 1.2, length: 3, mix: HOKIE_MIX,
  tone: (k, t) => [C.stone, C.blue, C.tan, C.rose][k].clone().multiplyScalar(0.94 + 0.12 * t),
});

// A shape on the face standing out from p0 to p1, with its front and every side (no back: it lies against the wall).
function slab(M, f, points, p0, p1, col) {
  M.on(f, points, p1, col);
  const area = points.reduce((a, [s, h], i) => { const [t, k] = points[(i + 1) % points.length]; return a + s * k - t * h; }, 0);
  for (let i = 0; i < points.length; i++) {
    const [s0, h0] = points[i], [s1, h1] = points[(i + 1) % points.length], L = Math.hypot(s1 - s0, h1 - h0);
    if (L < 1e-6) continue;
    const ns = ((h1 - h0) / L) * Math.sign(area), nh = (-(s1 - s0) / L) * Math.sign(area);
    M.poly([f.at(s0, h0, p0), f.at(s1, h1, p0), f.at(s1, h1, p1), f.at(s0, h0, p1)], [f.along[0] * ns, nh, f.along[2] * ns], col);
  }
}
const box = (M, f, s0, s1, h0, h1, p1, col) => slab(M, f, [[s0, h0], [s1, h0], [s1, h1], [s0, h1]], 0, p1, col);

// ---- The span -------------------------------------------------------------------------------------------------------

// Stretches of the arch, short enough that its curve shows none of its corners.
const ARCH = Array.from({ length: 33 }, (_, i) => lerp(SPAN.u0, SPAN.u1, i / 32));

function spanFace(M, C, f, fine) {
  const { u0, u1 } = SPAN;
  // stone from the ring up to the sills, its foot following the arch
  // every second point of the arch: the ring hides the difference
  for (let i = 0; i + 2 < ARCH.length; i += 2) {
    const a = ARCH[i], b = ARCH[i + 2], ha = archAt(a) + RING - 0.1, hb = archAt(b) + RING - 0.1, level = Math.max(ha, hb);
    M.on(f, [[a, ha], [b, hb], [b, level], [a, level]], 0, C.stone);
    stoneWall(M, C, f, a, b, level, WIN.sill);
  }
  stoneWall(M, C, f, u0, u1, WIN.sill, CREAM_FROM);
  M.rect(f, u0, u1, CREAM_FROM, ROOF, 0, C.cream);

  // the ring: one smooth band, a little proud, with a moulding along its upper and lower edge
  const band = (from, to, p, col) => {
    for (let i = 0; i + 1 < ARCH.length; i++) {
      const a = ARCH[i], b = ARCH[i + 1];
      M.on(f, [[a, archAt(a) + from], [b, archAt(b) + from], [b, archAt(b) + to], [a, archAt(a) + to]], p, col);
    }
  };
  const lip = (at, p0, p1, up, col) => {
    for (let i = 0; i + 1 < ARCH.length; i++) {
      const a = ARCH[i], b = ARCH[i + 1];
      M.poly([f.at(a, archAt(a) + at, p0), f.at(b, archAt(b) + at, p0), f.at(b, archAt(b) + at, p1), f.at(a, archAt(a) + at, p1)], [-slope((a + b) / 2) * up, up, 0], col);
    }
  };
  band(0, RING, 0.12, C.cream);
  lip(0, 0, 0.12, -1, C.shade);
  lip(RING, 0, 0.12, 1, C.pale);
  if (fine > 1) {
    band(RING - 0.18, RING, 0.2, C.pale);
    lip(RING - 0.18, 0.12, 0.2, -1, C.shade);
    lip(RING, 0.12, 0.2, 1, C.pale);
    band(0, 0.14, 0.19, C.pale);
    lip(0, 0.12, 0.19, -1, C.shade);
    lip(0.14, 0.12, 0.19, 1, C.pale);
  }

  // the pale uprights either side of the middle window, and the blank block under it
  for (const way of [-1, 1]) {
    const s = MID + (way * PITCH) / 2;
    box(M, f, s - 0.6, s + 0.6, WIN.sill, CREAM_FROM, 0.07, C.cream);
    if (fine > 1) box(M, f, s - 0.3, s + 0.3, WIN.sill + 0.25, CREAM_FROM - 0.3, 0.12, C.pale);
  }
  const under = archAt(MID) + RING;
  box(M, f, MID - 2.5, MID + 2.5, under - 0.05, WIN.sill, 0.11, C.cream);
  box(M, f, MID - 2.1, MID + 2.1, under + 0.22, WIN.sill - 0.45, 0.15, C.sunk);
  box(M, f, u0, u1, WIN.sill - 0.26, WIN.sill - 0.02, 0.23, C.pale);   // the sill course

  const outer = WIN.w + 0.5;                                            // the width of a window with its stone surround
  for (const [i, s] of WINDOWS.entries()) {
    windowAt(M, { glass: C.glass, frame: C.cream, surround: C.pale }, f, s, { ...WIN, surround: 0.25, recess: 0.15 });
    M.rect(f, s - WIN.w / 2, s + WIN.w / 2, 9.82, 9.92, 0.06, C.bar);   // the small opening lights at the foot
    // the hood moulding over the head, running on to the next one
    const hood = archPoints(s, outer, WIN.head - WIN.rise + 0.22, WIN.rise + 0.02, fine > 1 ? 8 : 4);
    for (let k = 0; k + 1 < hood.length; k++) {
      const [a, ha] = hood[k], [b, hb] = hood[k + 1];
      if (fine > 1) { slab(M, f, [[a, ha], [b, hb], [b, hb + 0.16], [a, ha + 0.16]], 0, 0.25, C.cream); continue; }
      M.on(f, [[a, ha], [b, hb], [b, hb + 0.16], [a, ha + 0.16]], 0.25, C.cream);
      M.poly([f.at(a, ha + 0.16, 0), f.at(b, hb + 0.16, 0), f.at(b, hb + 0.16, 0.25), f.at(a, ha + 0.16, 0.25)], [0, 1, 0], C.cream);
      M.poly([f.at(a, ha, 0), f.at(b, hb, 0), f.at(b, hb, 0.25), f.at(a, ha, 0.25)], [0, -1, 0], C.shade);
    }
    const spring = hood[0][1], from = i ? WINDOWS[i - 1] + outer / 2 : u0, to = s - outer / 2;
    box(M, f, from, to, spring, spring + 0.16, 0.25, C.cream);
    if (i === WINDOWS.length - 1) box(M, f, s + outer / 2, u1, spring, spring + 0.16, 0.25, C.cream);

    // one plain sunk panel to a bay
    if (fine > 1) {
      box(M, f, s - 1.3, s + 1.3, 14.45, 14.6, 0.12, C.pale);
      box(M, f, s - 1.3, s + 1.3, 15.55, 15.7, 0.12, C.pale);
      for (const way of [-1, 1]) box(M, f, s + way * 1.23 - 0.07, s + way * 1.23 + 0.07, 14.6, 15.55, 0.12, C.pale);
    } else M.rect(f, s - 1.3, s + 1.3, 14.45, 15.7, 0.03, C.pale);
    M.rect(f, s - 1.16, s + 1.16, 14.6, 15.55, 0.05, C.sunk);
    if (fine > 1) {
      box(M, f, s - 0.8, s + 0.8, 14.85, 15.3, 0.07, C.cream);
      box(M, f, s - 1.3, s + 1.3, 14.2, 14.3, 0.07, C.cream);
    }
  }

  // the parapet: a rib at each bay's edge, rising to a notch between the merlons
  const edges = Array.from({ length: 12 }, (_, i) => MID + (i - 5.5) * PITCH);
  for (const s of edges.slice(1, -1)) {
    for (const way of fine > 1 ? [-0.22, 0.22] : [0]) box(M, f, s + way - 0.08, s + way + 0.08, 13.75, PARAPET - 0.35, 0.12, C.pale);
  }
  M.block(f, u0, u1, ROOF, ROOF + 0.15, -0.4, 0, C.cream);
  const cuts = [u0, ...edges.slice(1, -1), u1];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i] + (i ? 0.16 : 0), b = cuts[i + 1] - (i + 2 < cuts.length ? 0.16 : 0);
    if (fine > 1) {
      M.block(f, a, b, ROOF + 0.15, PARAPET - 0.1, -0.4, 0, C.cream);
      M.block(f, a, b, PARAPET - 0.1, PARAPET, -0.44, 0.08, C.pale);
    } else M.block(f, a, b, ROOF + 0.15, PARAPET, -0.4, 0.04, C.cream);
  }

  // the pale upright where the span meets each pavilion, with its slim shaft
  for (const s of [u0, u1]) {
    M.block(f, s - 0.42, s + 0.42, archAt(s) - 0.02, PARAPET + 0.15, -0.4, 0.42, C.cream); // it stands over the parapet: closed behind
    box(M, f, s - 0.1, s + 0.1, archAt(s) + 0.4, PARAPET + 0.1, 0.52, C.pale);
  }
}

// The underside: a rib along each face, and between them a flat soffit crossed by shallow beams.
function soffit(M, C, fine) {
  const { v0, v1 } = SPAN, a0 = v0 + GIRDER, a1 = v1 - GIRDER;
  const sheet = (a, b, va, vb, up, col) => M.poly([[a, archAt(a) + up, va], [b, archAt(b) + up, va], [b, archAt(b) + up, vb], [a, archAt(a) + up, vb]],
    [slope((a + b) / 2), -1, 0], col);
  const cheek = (a, b, v, way, col) => M.poly([[a, archAt(a), v], [b, archAt(b), v], [b, archAt(b) + DEEP, v], [a, archAt(a) + DEEP, v]], [0, 0, way], col);
  const rib = (va, vb) => {
    for (let i = 0; i + 1 < ARCH.length; i++) {
      sheet(ARCH[i], ARCH[i + 1], va, vb, 0, C.cream);
      if (va > v0) cheek(ARCH[i], ARCH[i + 1], va, -1, C.shade);
      if (vb < v1) cheek(ARCH[i], ARCH[i + 1], vb, 1, C.shade);
    }
  };
  rib(v0, a0);
  rib(a1, v1);
  const middle = (v0 + v1) / 2;
  if (fine > 1) rib(middle - 0.2, middle + 0.2);
  for (let i = 0; i + 1 < ARCH.length; i++) sheet(ARCH[i], ARCH[i + 1], a0, a1, DEEP, C.sunk);
  for (let k = -5; k <= 4; k++) {
    const u = MID + (k + 0.5) * PITCH, a = u - 0.18, b = u + 0.18;
    sheet(a, b, a0, a1, 0.02, C.cream);
    for (const [s, way] of [[a, -1], [b, 1]]) M.poly([[s, archAt(s) + 0.02, a0], [s, archAt(s) + 0.02, a1], [s, archAt(s) + DEEP, a1], [s, archAt(s) + DEEP, a0]], [way, 0, 0], C.shade);
  }
}

// The underside of the low arch from pier to pier, as it is drawn: points [v, h].
const CROSS_ARCH = archPoints(0, 2 * (6.6 - 0.85), CROSS.spring, CROSS.rise, 8);

// The pier pairs and the low arch from one pier to the other.
function piers(M, C) {
  for (const { u, v, half } of PIERS) {
    const f = front(v - half), top = archAt(u < MID ? u + half : u - half) + DEEP;
    M.block(f, u - half, u + half, FOOT, top, -2 * half, 0, C.cream);
    M.block(f, u - half - 0.15, u + half + 0.15, FOOT, 0.55, -2 * half - 0.15, 0.15, C.shade);
    M.block(f, u - half - 0.1, u + half + 0.1, CROSS.spring, CROSS.spring + 0.22, -2 * half - 0.1, 0.1, C.pale);
  }
  const { half } = CROSS, pts = CROSS_ARCH;
  for (const u of [24, 57]) {
    const top = archAt(u + (u < MID ? half : -half)) + DEEP;
    for (const way of [-1, 1]) {
      const f = side(u + way * half, way);
      for (let k = 0; k + 1 < pts.length; k++) {
        const [a, ha] = pts[k], [b, hb] = pts[k + 1];
        M.on(f, [[a, ha + 0.3], [b, hb + 0.3], [b, top], [a, top]], 0, C.stone);
        M.on(f, [[a, ha], [b, hb], [b, hb + 0.3], [a, ha + 0.3]], 0.05, C.cream);
        M.poly([f.at(a, ha + 0.3, 0), f.at(b, hb + 0.3, 0), f.at(b, hb + 0.3, 0.05), f.at(a, ha + 0.3, 0.05)], [0, 1, 0], C.cream);
        M.poly([f.at(a, ha, 0), f.at(b, hb, 0), f.at(b, hb, 0.05), f.at(a, ha, 0.05)], [0, -1, 0], C.shade);
      }
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const [a, ha] = pts[k], [b, hb] = pts[k + 1];
      M.poly([[u - half, ha, a], [u - half, hb, b], [u + half, hb, b], [u + half, ha, a]], [0, -1, (hb - ha) / (b - a)], C.shade);
    }
  }
}

// ---- The pavilions --------------------------------------------------------------------------------------------------

// A window of a pavilion, left out where the ground would bury it. The plain levels lay it flat: stone frame, glass and
// bars, one a little proud of the other.
function opening(M, C, f, s, spec, ground) {
  const half = spec.w / 2 + 0.2;
  if (Math.max(ground(f, s - half), ground(f, s), ground(f, s + half)) > spec.sill - 0.25) return false;
  const { w, sill, head, lights } = spec;
  if ((M.dress?.fine ?? 1) > 1) {
    windowAt(M, { glass: C.glass, frame: C.cream, surround: C.cream }, f, s, { surround: 0.2, recess: 0.12, ...spec });
    box(M, f, s - half - 0.06, s + half + 0.06, sill - 0.34, sill - 0.2, 0.2, C.pale);
  } else {
    M.rect(f, s - half, s + half, sill - 0.25, head + 0.2, 0.05, C.cream);
    const pane = [[s - w / 2, sill], [s + w / 2, sill], [s + w / 2, head], [s - w / 2, head]];
    M.on(f, pane, 0.09, C.glass, boxUv(pane));
    for (let k = 1; k < lights; k++) M.rect(f, s - w / 2 + (w * k) / lights - 0.04, s - w / 2 + (w * k) / lights + 0.04, sill, head, 0.11, C.cream);
  }
  return true;
}

const STOREYS = [{ sill: 0.6, head: 2.8 }, { sill: 4.9, head: 7.2 }, { sill: 9.4, head: 11.8 }];

// How far along a pavilion from its outer end the two buttresses of a broad face stand, and the ground each takes: the
// widest of what is drawn of it, the string course of the lowest set-back.
const BUTTRESS = { at: [5.9, 12.5], half: 0.64, out: 0.68 };

// A buttress in three set-backs under a pointed stone cap.
function buttress(M, C, f, s, ground) {
  const stages = [[FOOT, 4.2, 0.6, 0.62], [4.2, 9, 0.55, 0.48], [9, 11.9, 0.5, 0.36]];
  for (const [h0, h1, w, out] of stages) {
    for (const x of [-w, w]) {
      const cheek = side(0, Math.sign(x)); // its flanks, laid by hand: the face's s is not the world's
      const at = (p, h) => f.at(s + x, h, p);
      M.poly([at(0, h0), at(out, h0), at(out, h1), at(0, h1)], [f.along[0] * cheek.out[0], 0, f.along[2] * cheek.out[0]], C.stone);
    }
    stoneWall(M, C, { ...f, at: (a, h, p = 0) => f.at(a, h, p + out) }, s - w, s + w, h0, h1);
    slab(M, f, [[s - w - 0.04, h1 - 0.18], [s + w + 0.04, h1 - 0.18], [s + w + 0.04, h1 + 0.06], [s - w - 0.04, h1 + 0.06]], 0, out + 0.06, C.cream);
  }
  slab(M, f, [[s - 0.46, 11.9], [s + 0.46, 11.9], [s + 0.46, 13.7], [s, 14.7], [s - 0.46, 13.7]], 0, 0.3, C.cream);
  if ((M.dress?.fine ?? 1) > 1) slab(M, f, [[s - 0.18, 12.3], [s + 0.18, 12.3], [s + 0.18, 13.5], [s, 13.9], [s - 0.18, 13.5]], 0.3, 0.4, C.pale);
}

// The broad face of a pavilion, on the Mall's side. `at(x)` turns a distance from the pavilion's outer end into u.
function broadFace(M, C, f, at, fine, ground) {
  const u = [at(0), at(PAV.long)].sort((a, b) => a - b);
  const span = (x0, x1) => [at(x0), at(x1)].sort((a, b) => a - b);
  stoneWall(M, C, f, u[0], u[1], FOOT, PAV.wall);

  // the bay in the middle: one tall panel of pale stone holding three windows, the top one arched
  const c = at(9.2), tall = [[c - 1.95, 4.3], [c + 1.95, 4.3], ...archPoints(c, 3.9, 12.3, 1.15, fine > 1 ? 10 : 6).reverse()];
  slab(M, f, tall, 0, 0.09, C.cream);
  const proud = { ...f, at: (s, h, p = 0) => f.at(s, h, p + 0.09) };
  const clear = (sill, half) => Math.max(ground(f, c - half), ground(f, c), ground(f, c + half)) <= sill - 0.25; // as opening()
  if (clear(9.3, 1.5)) windowAt(M, { glass: C.glass, frame: C.cream, surround: C.pale }, proud, c, { w: 2.5, sill: 9.3, head: 12.7, rise: 0.85, lights: 3, transom: 11.3, surround: 0.22, recess: 0.14 });
  if (clear(4.9, 1.5)) windowAt(M, { glass: C.glass, frame: C.cream, surround: C.pale }, proud, c, { w: 2.6, sill: 4.9, head: 7.2, lights: 3, surround: 0.2, recess: 0.12 });
  box(M, f, c - 1.55, c + 1.55, 7.85, 8.65, 0.14, C.sunk);
  opening(M, C, f, c, { w: 2.6, ...STOREYS[0], lights: 3 }, ground);

  // a column of paired windows either side, the upper two joined by a pale panel
  for (const x of [3.3, 14.9]) {
    const s = at(x);
    for (const storey of STOREYS) opening(M, C, f, s, { w: 1.4, ...storey, lights: 2 }, ground);
    box(M, f, s - 0.9, s + 0.9, 7.4, 9.06, 0.08, C.cream);
    box(M, f, s - 1.08, s + 1.08, 12.08, 12.24, 0.22, C.pale);                    // its label mould
    for (const way of [-1, 1]) box(M, f, s + way * 1.0 - 0.08, s + way * 1.0 + 0.08, 11.55, 12.08, 0.2, C.pale);
  }
  for (const x of BUTTRESS.at) buttress(M, C, f, at(x), ground);

  // the courses, broken by the windows' panel and the buttresses
  for (const [x0, x1] of [[0, 2.3], [4.3, 5.3], [13.05, 13.9], [15.9, 19]]) box(M, f, ...span(x0, x1), 8.86, 9.08, 0.09, C.cream);
  box(M, f, u[0], u[1], 15.5, 15.72, 0.14, C.pale);
  for (const [x0, x1] of [[0, 5.3], [6.5, 7.25], [11.15, 11.9], [13.1, 19]]) box(M, f, ...span(x0, x1), FOOT, 0.4, 0.14, C.plinth);

  // the parapet: two raised ends with a notch in each, and a plain stone panel where the shield is
  M.parapet(f, u[0], u[1], PAV.roof, PAV.wall, C.stone);
  for (const [x0, x1] of [[0, 2.3], [2.8, 6.8], [11.6, 16.2], [16.7, 19]]) {
    const [a, b] = span(x0, x1);
    M.block(f, a, b, PAV.wall, PAV.top - 0.16, -0.5, 0, C.stone);
    M.block(f, a, b, PAV.top - 0.16, PAV.top, -0.54, 0.08, C.cream);
  }
  M.block(f, ...span(6.8, 11.6), PAV.wall - 0.12, PAV.wall + 0.04, -0.45, 0.08, C.cream);
  box(M, f, c - 1.1, c + 1.1, 16.0, PAV.wall, 0.11, C.cream);
  M.block(f, c - 1.1, c + 1.1, PAV.wall, 17.85, -0.45, 0.11, C.cream);
  M.block(f, c - 1.14, c + 1.14, 17.62, 17.84, -0.47, 0.17, C.pale);
  box(M, f, c - 0.65, c + 0.65, 16.35, 17.4, 0.15, C.sunk);
}

// A pavilion's narrow faces: the outer end, toward the Hall or the library, and the inner one under the arch. s is v.
function endFace(M, C, f, outer, ground) {
  const { v0, v1 } = PAV;
  stoneWall(M, C, f, v0, v1, FOOT, PAV.wall);
  if (outer) {
    for (const s of [-5.8, 5.2]) for (const storey of STOREYS) opening(M, C, f, s, { w: 1.4, ...storey, lights: 2 }, ground);
    for (const [a, b] of [[v0, -6.95], [-4.65, LINK_V[0]], [LINK_V[1], 4.05], [6.35, v1]]) box(M, f, a, b, 8.86, 9.08, 0.09, C.cream);
  } else { // under the arch: a door and two windows, all below the soffit
    opening(M, C, f, -4.2, { w: 1.4, sill: 0.8, head: 2.7, lights: 2 }, ground);
    opening(M, C, f, 3.6, { w: 1.4, sill: 0.8, head: 2.7, lights: 2 }, ground);
    box(M, f, -1.35, 1.15, FOOT, 3.05, 0.07, C.cream);
    M.rect(f, -0.95, 0.75, -0.1, 2.65, 0.09, C.door);
    M.rect(f, -0.14, -0.06, -0.1, 2.65, 0.11, C.cream);
  }
  box(M, f, v0, v1, 15.5, 15.72, 0.14, C.pale);
  box(M, f, v0, v1, FOOT, 0.4, 0.13, C.plinth);
  M.parapet(f, v0 + 0.02, v1 - 0.02, PAV.roof, PAV.wall, C.stone);
  for (const [a, b] of [[v0 + 0.5, -5], [-3.6, 3.1], [4.5, v1 - 0.5]]) {
    M.block(f, a, b, PAV.wall, PAV.top - 0.16, -0.5, 0, C.stone);
    M.block(f, a, b, PAV.top - 0.16, PAV.top, -0.54, 0.08, C.cream);
  }
}

function pavilions(M, C, fine, ground) {
  const { v0, v1, end, long, roof } = PAV;
  for (const hall of [true, false]) {
    const at = x => (hall ? x : end - x), [a, b] = hall ? [0, long] : [end - long, end];
    broadFace(M, C, front(v0), at, fine, ground);
    broadFace(M, C, rear(v1), at, fine, ground);
    endFace(M, C, side(hall ? 0 : end, hall ? -1 : 1), true, ground);
    endFace(M, C, side(hall ? long : end - long, hall ? 1 : -1), false, ground);
    M.poly([[a, roof, v0], [b, roof, v0], [b, roof, v1], [a, roof, v1]], [0, 1, 0], C.roof);
  }
}

function links(M, C) {
  for (const { u0, u1, end, h } of LINKS) {
    const [a, b] = LINK_V;
    for (const f of [front(a), rear(b)]) {
      stoneWall(M, C, f, u0, u1, FOOT, h);
      box(M, f, u0, u1, h - 0.3, h, 0.1, C.cream);
      box(M, f, u0, u1, FOOT, 0.4, 0.1, C.plinth);
    }
    const f = side(end < 0 ? u0 : u1, end);
    stoneWall(M, C, f, a, b, FOOT, h);
    M.poly([[u0, h, a], [u1, h, a], [u1, h, b], [u0, h, b]], [0, 1, 0], C.roof);
  }
}

// ---- What the game takes --------------------------------------------------------------------------------------------

// Built once and kept, as for the other hand-built models: a tile that is loaded again only uploads it again.
let kept = null;

function geometryFor(THREE, heightAt, palette, dress) {
  if (kept && kept.heightAt === heightAt && kept.palette === palette && kept.dress === dress) return kept.geometry;
  const M = new Mesh3(FRAME, dress), C = colours(THREE, palette), fine = dress?.fine ?? 1;
  // the ground just out from a face, above the Mall
  const ground = (f, s) => { const [u, , v] = f.at(s, 0, 0.3); return heightAt(...toWorld(u, v)) - Y0; };
  for (const f of [front(SPAN.v0), rear(SPAN.v1)]) spanFace(M, C, f, fine);
  M.poly([[SPAN.u0, ROOF, SPAN.v0], [SPAN.u1, ROOF, SPAN.v0], [SPAN.u1, ROOF, SPAN.v1], [SPAN.u0, ROOF, SPAN.v1]], [0, 1, 0], C.roof);
  soffit(M, C, fine);
  piers(M, C);
  pavilions(M, C, fine, ground);
  links(M, C);
  kept = { heightAt, palette, dress, geometry: M.geometry(THREE) };
  return kept.geometry;
}

function build({ THREE, palette, heightAt, material, dress }) {
  return new THREE.Mesh(geometryFor(THREE, heightAt, palette, dress), dress?.material ?? material);
}

const ring = (...points) => points.flatMap(([u, v]) => toWorld(u, v));
const rect = (u0, u1, v0, v1) => ring([u0, v1], [u1, v1], [u1, v0], [u0, v0]);

// The two pavilions with their necks and buttresses, and the four piers.
function collision() {
  const [a, b] = LINK_V, { v0, v1, long, end } = PAV, [hall, lib] = LINKS, { half, out } = BUTTRESS;
  // the corners a broad face's two buttresses add to it, along the face the way the ring runs: +u on the north-east
  const bumps = (centres, v, way) => [...centres].sort((p, q) => way * (p - q))
    .flatMap(u => [[u - way * half, v], [u - way * half, v + way * out], [u + way * half, v + way * out], [u + way * half, v]]);
  const hallSide = BUTTRESS.at, libSide = BUTTRESS.at.map(x => end - x);
  return [
    ring([hall.u0, b], [0, b], [0, v1], ...bumps(hallSide, v1, 1), [long, v1], [long, v0], ...bumps(hallSide, v0, -1), [0, v0], [0, a], [hall.u0, a]),
    ring([end - long, v1], ...bumps(libSide, v1, 1), [end, v1], [end, b], [lib.u1, b], [lib.u1, a], [end, a], [end, v0], ...bumps(libSide, v0, -1), [end - long, v0]),
    ...PIERS.map(({ u, v, half }) => rect(u - half, u + half, v - half, v + half)),
  ];
}

// How far out from the span's faces the camera is still held under the arch: the pale ring stands 0.2 proud, and the
// near plane reaches a little further than that.
const PROUD = 0.4;

// The camera stays under the arch, strip by strip, under the upright that stands out from each end of it, and under the
// low arches between the piers, whose strips run across the bridge: two to each drawn stretch of the arch, each at its
// lowest end.
function ceilings() {
  const out = [];
  for (let u = SPAN.u0; u < SPAN.u1; u += 2) {
    const to = Math.min(SPAN.u1, u + 2);
    out.push({ ring: rect(u, to, SPAN.v0 - PROUD, SPAN.v1 + PROUD), y: Y0 + Math.min(archAt(u), archAt(to)) });
  }
  for (const u of [SPAN.u0, SPAN.u1]) {
    for (const [v0, v1] of [[SPAN.v0 - 0.7, SPAN.v0], [SPAN.v1, SPAN.v1 + 0.7]]) out.push({ ring: rect(u - 0.6, u + 0.6, v0, v1), y: Y0 + archAt(u) });
  }
  for (const u of [24, 57]) {
    for (let k = 0; k + 1 < CROSS_ARCH.length; k++) {
      const [a, ha] = CROSS_ARCH[k], [b, hb] = CROSS_ARCH[k + 1], v = lerp(a, b, 0.5), h = lerp(ha, hb, 0.5);
      for (const [v0, v1, y] of [[a, v, Math.min(ha, h)], [v, b, Math.min(h, hb)]]) {
        out.push({ ring: rect(u - 1, u + 1, Math.min(v0, v1), Math.max(v0, v1)), y: Y0 + y });
      }
    }
  }
  return out;
}

// Down the Mall on the Drillfield's side, square to the span and far enough for the whole bridge.
const spawn = () => {
  const [x, z] = toWorld(MID, -55);
  return { x, z, yaw: Math.atan2(SIN, COS) };
};

export default { id: 'torgersen-bridge', name: 'Torgersen Bridge', osmIds: ['r19275724'], build, collision, ceilings, spawn };
