// burruss-hall.js: Burruss Hall, the hall with the tall square tower at the top of the Drillfield. An original low-poly
// model, one vertex-coloured mesh in the shared material. Colours are palette roles, or mixes of them.
//
// The building is modelled in its own frame and turned into world metres as it is built:
//   u  along the front, positive to the north-east (to the right, seen from the Drillfield)
//   d  from the tower's front face back toward the north-west (negative is out in front)
//   h  height above the front door's sill
// What could not be seen (the roofs behind, both end walls, the rear) is kept plain, in the same stone.

const COS = 0.729, SIN = 0.6845;                  // the front runs 43 degrees off north
const OX = -102.956, OZ = -119.525;               // where u = 0, d = 0 is in the world
export const SILL = 9.12;                         // the ground at the foot of the tower

export const toWorld = (u, d) => [OX + COS * u - SIN * d, OZ - SIN * u - COS * d];
export const toLocal = (x, z) => [COS * (x - OX) - SIN * (z - OZ), -SIN * (x - OX) - COS * (z - OZ)];

const lerp = (a, b, t) => a + (b - a) * t;
const FOOT = -1.4;                                // walls start here, under the lowest ground in front
// The tunnel: where it runs, half its width, and how its arches are shaped. Their crown is at `clear` above the ground.
const TUNNEL = { d: 24.4, half: 1.9, clear: 4.5, rise: 0.6 };
// The front steps: half their width, the thickness of the walls beside them, and where along d the level landing ends,
// the lower flight begins and ends, and the last steps reach the ground.
const STEPS = { half: 4.5, cheek: 0.6, landing: -2, head: -9, foot: -21, toe: -23 };
const TERRACE = { from: 5.1, to: 13, d0: -2.7, d1: -2.2, high: 0.95 };    // the low walls out from the head of the steps
const BASTION = { half: 4.4, d0: -31.6, d1: -30.8, high: 1.2 };
// What stands out from the walls at the height of the figure: drawn and solid from the same numbers.
const WING_D = 8.7, PAVILION_D = 7.7, FRONT_D = -0.3;                      // the wing, pavilion and link, entrance faces
const WING_BUTTRESS = { at: [15.95, 19.65, 23.35, 27.1], half: 0.28, proud: 0.3 };
const LINK_BUTTRESS = { at: 11, half: 0.35, proud: 0.26 };
const SHAFTS = { at: [[3.15, 0.55], [5.25, 0.6]], proud: 0.26 };           // [|u|, width]
// The two end walls of the map outline: u at depth d.
const uSW = d => lerp(-35.2, -35.4, (d - 7.7) / 38.3);
const uNE = d => lerp(35.4, 34.7, (d - 7.6) / 33.8);
// The back part of the outline, from the south-west end round to the north-east end.
const REAR = [
  [-35.4, 46.0], [-31.1, 45.9], [-31.3, 87.4], [-31.3, 101.8], [-26.0, 101.8], [-26.0, 99.7], [-5.2, 99.7], [-5.2, 101.7],
  [6.8, 101.7], [6.8, 99.2], [26.6, 99.2], [26.5, 100.7], [30.2, 100.7], [30.2, 81.3], [32.8, 81.3], [32.8, 76.9],
  [30.8, 77.0], [30.8, 41.4], [34.7, 41.4],
];

// The passage's centre line as d for a given u, from the map record.
function tunnelLine(record) {
  const g = record.gaps[0];
  const [au, ad] = toLocal(g.ax, g.az), [bu, bd] = toLocal(g.bx, g.bz);
  return u => lerp(ad, bd, (u - au) / (bu - au));
}
// Where the passage's side (side -1 toward the front, 1 toward the back) meets an end wall: [u, d].
function meets(line, end, side) {
  let d = TUNNEL.d;
  for (let i = 0; i < 3; i++) d = line(end(d)) + side * TUNNEL.half;
  return [end(d), d];
}

// ---- The steps, terrace walls and bastion in front. Heights come from the ground, so they meet it. ------------------

// The walkable profile of the front steps as [d, h] points: level at the door, then down a metre at a time, just clear
// of the highest ground across the width, so the steps can be level from side to side. Past the foot it comes down to
// the lowest ground there, so no ledge is left.
function stepProfile(heightAt) {
  const { half, landing, foot, toe } = STEPS;
  const across = d => [...Array(37)].map((_, i) => heightAt(...toWorld(lerp(-half, half, i / 36), d)) - SILL);
  const points = [[0, 0], [landing, 0]];
  for (let d = landing - 1; d >= foot; d--) points.push([d, Math.min(0, Math.max(...across(d)) + 0.02)]);
  // no point lower than one further out
  for (let i = points.length - 2; i > 1; i--) points[i][1] = Math.min(0, Math.max(points[i][1], points[i + 1][1]));
  points.push([toe, Math.min(...across(toe))]);
  return points;
}
function profileAt(profile, d) {
  for (let i = 1; i < profile.length; i++) {
    const [d0, h0] = profile[i - 1], [d1, h1] = profile[i];
    if (d >= d1) return lerp(h0, h1, (d - d0) / (d1 - d0));
  }
  return profile[profile.length - 1][1];
}

const rect = (u0, u1, d0, d1) => [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].flatMap(([u, d]) => toWorld(u, d));
// Waist high: the camera looks over it, from above its `top` (world y).
const low = (ring, top) => Object.assign(ring, { low: true, top });

// The heights of the low walls, above the sill: the drawing and the camera use the same.
const CHEEK_PIECE = 2, CAP = 0.16;                  // the walls beside the steps are built in pieces this long
const groundOf = heightAt => (u, d) => heightAt(...toWorld(u, d)) - SILL;
const cheekTop = (ground, profile, u, d) => Math.max(profileAt(profile, d), ground(u, d)) + 0.6;
const terraceBase = (ground, s) => ground((s * (TERRACE.from + TERRACE.to)) / 2, TERRACE.d0);
const bastionHead = ground => ground(0, BASTION.d1) + BASTION.high;



// A wall face at depth d as [u, d] points, stepping out to `out` for each [u0, u1] in `bumps`.
const bumpy = (d, out, bumps) => bumps.sort((a, b) => a[0] - b[0]).flatMap(([u0, u1]) => [[u0, d], [u0, out], [u1, out], [u1, d]]);
// Spans about |u| = at, on one side (s = -1 or 1).
const span = (s, at, half) => [s * at - half, s * at + half];

// Walls and "inside": the model's own outline, split where the tunnel runs through, and the low walls in front.
function collision({ records, heightAt }) {
  const line = tunnelLine(records[0]);
  // The wing and link fronts are solid along the faces of their buttresses, straight from end to end: with each corner
  // taken off, down to nothing, there is none for a walker to catch on. Between buttresses that stops them 0.3 m short.
  const wingD = WING_D - WING_BUTTRESS.proud, linkD = PAVILION_D - LINK_BUTTRESS.proud;
  const shafts = bumpy(FRONT_D, FRONT_D - SHAFTS.proud, [-1, 1].flatMap(s => SHAFTS.at.map(([at, width]) => span(s, at, width / 2))));
  const front = [
    meets(line, uSW, -1), [uSW(PAVILION_D), PAVILION_D], [-27.4, PAVILION_D], [-27.4, wingD], [-11.4, wingD],
    [-11.4, linkD], [-6.35, linkD], [-6.35, 0], [-5.6, 0], [-5.6, FRONT_D], ...shafts,
    [5.6, FRONT_D], [5.6, 0], [6.35, 0], [6.35, linkD], [11.4, linkD], [11.4, wingD],
    [27.4, wingD], [27.4, PAVILION_D], [uNE(PAVILION_D), PAVILION_D], meets(line, uNE, -1),
  ];
  const back = [meets(line, uSW, 1), ...REAR, meets(line, uNE, 1)];
  const rings = [front, back].map(r => r.flatMap(([u, d]) => toWorld(u, d)));
  const ground = groundOf(heightAt), profile = stepProfile(heightAt);
  for (const s of [-1, 1]) {
    const u0 = s * STEPS.half, u1 = s * (STEPS.half + STEPS.cheek);
    for (let a = STEPS.head; a > STEPS.foot; a -= CHEEK_PIECE) {
      const b = a - CHEEK_PIECE;
      rings.push(low(rect(u0, u1, b, a), SILL + Math.max(cheekTop(ground, profile, u1, a), cheekTop(ground, profile, u1, b))));
    }
    rings.push(low(rect(s * TERRACE.from, s * TERRACE.to, TERRACE.d0, TERRACE.d1), SILL + terraceBase(ground, s) + TERRACE.high + CAP));
  }
  rings.push(low(rect(-BASTION.half, BASTION.half, BASTION.d0, BASTION.d1), SILL + bastionHead(ground) + CAP));
  return rings;
}

// The front steps as ramps to walk on: height a * x + b * z + c.
function surfaces({ heightAt }) {
  const p = stepProfile(heightAt), decks = [];
  for (let i = 1; i < p.length; i++) {
    const [d0, h0] = p[i - 1], [d1, h1] = p[i];
    const k = (h1 - h0) / (d1 - d0); // metres up per metre of d
    decks.push({ ring: rect(-STEPS.half, STEPS.half, d1, d0), plane: [-SIN * k, -COS * k, SILL + h0 - k * d0 + k * (SIN * OX + COS * OZ)] });
  }
  return decks;
}

// On the front axis, far enough out that the whole tower fits the view.
const spawn = () => {
  const [x, z] = toWorld(0, -60);
  return { x, z, yaw: Math.atan2(-SIN, COS) };
};

// ---- The mesh -------------------------------------------------------------------------------------------------------

// A flat surface to draw on: s runs along it, h up, p out of it.
const face = (u, d, du, dd, nu, nd) => ({
  at: (s, h, p = 0) => [u + du * s + nu * p, h, d + dd * s + nd * p],
  out: [nu, 0, nd], along: [du, 0, dd],
});
const front = d => face(0, d, 1, 0, 0, -1);        // faces the Drillfield; s is u
const rear = d => face(0, d, 1, 0, 0, 1);          // faces away; s is u
const side = (u, way) => face(u, 0, 0, 1, way, 0); // faces along u; s is d
// An edge of the outline, walked with the building on its right (as REAR is listed); s runs from a.
function edge([au, ad], [bu, bd]) {
  const L = Math.hypot(bu - au, bd - ad), du = (bu - au) / L, dd = (bd - ad) / L;
  return { ...face(au, ad, du, dd, -dd, du), length: L };
}

// The arch of a doorway or window head: height at x from the middle, for half width `half`.
const arch = (x, half, spring, apex, power = 2.2) => spring + (apex - spring) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / half, power)), 0.6);

// 0..1 from three whole numbers, the same on every run.
function hash(a, b, c) {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function colours(THREE, palette) {
  const c = v => new THREE.Color(v);
  const mix = (a, b, t) => c(a).lerp(c(b), t);
  const dim = (v, k) => c(v).multiplyScalar(k);
  // pale cool grey: the wall tone lightened with limestone and cooled with sky
  const stone = mix(palette.wall, palette.skyMid, 0.22).lerp(c(palette.trim), 0.36).multiplyScalar(1.05);
  return {
    stone, blue: stone.clone().lerp(c(palette.roof), 0.16), tan: c(palette.wallAlt).lerp(stone, 0.6), rose: c(palette.wallRose).lerp(stone, 0.65),
    cap: stone.clone().lerp(c(palette.trim), 0.35),
    trim: c(palette.trim), shade: mix(palette.trim, palette.base, 0.45), carve: mix(palette.trim, palette.base, 0.75),
    carved: mix(palette.trim, palette.wallAlt, 0.55), base: c(palette.base), roof: c(palette.roof), flat: mix(palette.roof, palette.trim, 0.25),
    glass: dim(palette.glass, 0.45), lead: mix(palette.trim, palette.base, 0.3), dark: dim(palette.roof, 0.35),
    door: dim(mix(palette.trunk, palette.accent, 0.5), 0.65), doorDark: dim(mix(palette.trunk, palette.accent, 0.5), 0.35),
    paving: c(palette.paving), steps: c(palette.steps), riser: dim(palette.steps, 0.78), lamp: mix(palette.sun, palette.accent2, 0.35),
    plaster: mix(palette.trim, palette.wall, 0.2), vault: dim(mix(palette.wall, palette.trunk, 0.3), 0.6),
  };
}

// Shares of grey, blue-grey, tan and rose blocks: few warm ones in front, many behind and at the ends.
const FRONT_MIX = [0.66, 0.2, 0.1, 0.04], BACK_MIX = [0.44, 0.2, 0.25, 0.11];

class Mesh3 {
  constructor() { this.P = []; this.N = []; this.C = []; this.I = []; this.n = 0; }
  vertex(q, nrm, col) {
    const [u, h, d] = q;
    this.P.push(OX + COS * u - SIN * d, SILL + h, OZ - SIN * u - COS * d);
    this.N.push(COS * nrm[0] - SIN * nrm[2], nrm[1], -SIN * nrm[0] - COS * nrm[2]);
    this.C.push(col.r, col.g, col.b);
    return this.n++;
  }
  // A convex polygon of [u, h, d] points, seen from `out`. `lit` is the normal used for light, when it is not `out`.
  poly(points, out, col, lit) {
    const ids = points.map(q => this.vertex(q, lit || out, col));
    const P = this.P, N = this.N;
    // the winding is taken from the true facing, whatever order the points came in
    const fu = COS * out[0] - SIN * out[2], fz = -SIN * out[0] - COS * out[2];
    for (let i = 1; i + 1 < ids.length; i++) {
      const a = 3 * ids[0], b = 3 * ids[i], c = 3 * ids[i + 1];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const facing = (uy * vz - uz * vy) * fu + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * fz;
      if (Math.abs(facing) < 1e-9) continue; // no area
      if (facing > 0) this.I.push(ids[0], ids[i], ids[i + 1]); else this.I.push(ids[0], ids[i + 1], ids[i]);
    }
  }
  // A shape on a face, as [s, h] points, p out from it.
  on(f, points, p, col) { this.poly(points.map(([s, h]) => f.at(s, h, p)), f.out, col); }
  rect(f, s0, s1, h0, h1, p, col) {
    if (s1 - s0 > 0.01 && h1 - h0 > 0.01) this.on(f, [[s0, h0], [s1, h0], [s1, h1], [s0, h1]], p, col);
  }
  // The back of a wall that stands above the roof behind it: the parapet as seen from the roof side. Just inside the
  // wall's face, under its coping.
  parapet(f, s0, s1, h0, h1, col) {
    const P = -0.02;
    this.poly([f.at(s0, h0, P), f.at(s1, h0, P), f.at(s1, h1, P), f.at(s0, h1, P)], f.out.map(v => -v), col);
    this.poly([f.at(s0, h1, P), f.at(s1, h1, P), f.at(s1, h1), f.at(s0, h1)], [0, 1, 0], col);
    this.poly([f.at(s0, h0, P), f.at(s0, h0), f.at(s0, h1), f.at(s0, h1, P)], f.along.map(v => -v), col);
    this.poly([f.at(s1, h0, P), f.at(s1, h0), f.at(s1, h1), f.at(s1, h1, P)], f.along, col);
  }
  // Something standing out of a face from p0 to p1, closed on all six sides: much of what is built this way (merlons,
  // copings, ledges) stands free and is seen from behind too.
  block(f, s0, s1, h0, h1, p0, p1, col) {
    this.rect(f, s0, s1, h0, h1, p1, col);
    this.poly([f.at(s0, h0, p0), f.at(s1, h0, p0), f.at(s1, h1, p0), f.at(s0, h1, p0)], f.out.map(v => -v), col);
    const back = f.along.map(v => -v);
    this.poly([f.at(s0, h0, p0), f.at(s0, h0, p1), f.at(s0, h1, p1), f.at(s0, h1, p0)], back, col);
    this.poly([f.at(s1, h0, p0), f.at(s1, h0, p1), f.at(s1, h1, p1), f.at(s1, h1, p0)], f.along, col);
    this.poly([f.at(s0, h1, p0), f.at(s1, h1, p0), f.at(s1, h1, p1), f.at(s0, h1, p1)], [0, 1, 0], col);
    this.poly([f.at(s0, h0, p0), f.at(s1, h0, p0), f.at(s1, h0, p1), f.at(s0, h0, p1)], [0, -1, 0], col);
  }
  geometry(THREE) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(new THREE.Uint32BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---- Stonework, windows ---------------------------------------------------------------------------------------------

// Rock-faced squared blocks in courses, each with its own tone. `big` blocks are for what is seen less closely.
function stone(M, C, f, s0, s1, h0, h1, { mix = FRONT_MIX, big = false, small = false } = {}) {
  if (s1 - s0 < 0.02 || h1 - h0 < 0.02) return;
  const course = small ? 0.36 : big ? 1.3 : 0.72, length = small ? 0.7 : big ? 2.6 : 1.2;
  const vary = small ? 0.22 : 0.1; // how much the blocks differ in lightness
  const key = Math.round((f.at(0, 0)[0] + 2 * f.at(0, 0)[2] + 3 * f.out[0] + 5 * f.out[2]) * 7);
  const n = Math.max(1, Math.round((h1 - h0) / course));
  for (let j = 0; j < n; j++) {
    const a = lerp(h0, h1, j / n), b = lerp(h0, h1, (j + 1) / n);
    let s = s0, i = 0;
    while (s < s1 - 0.01) {
      let next = s + length * (0.6 + 0.8 * hash(i, j, key));
      if (s1 - next < 0.5) next = s1;
      let t = hash(j, i, key + 11), k = 0;
      while (k < 3 && t >= mix[k]) t -= mix[k++];
      const col = [C.stone, C.blue, C.tan, C.rose][k].clone().multiplyScalar(1 - vary / 2 + vary * hash(i + 3, j, key));
      M.rect(f, s, next, a, b, 0, col);
      s = next; i++;
    }
  }
}

// A light-framed window: frame, dark glass and mullions, each a little proud of the last.
function window_(M, C, f, s, w, sill, head, { lights = 2, tiers = 2, rise = 0, frame = C.trim } = {}) {
  const half = w / 2, top = x => (rise ? arch(x, half + 0.001, head - rise, head, 2) : head);
  const outline = (grow, low) => {
    const pts = [[s - half - grow, low], [s + half + grow, low]];
    const steps = rise ? 6 : 1;
    for (let i = steps; i >= 0; i--) {
      const x = -half + (w * i) / steps;
      pts.push([s + x + (x > 0 ? grow : x < 0 ? -grow : 0), top(x) + grow]);
    }
    return pts;
  };
  M.on(f, outline(0.16, sill - 0.2), 0.07, frame);
  M.on(f, outline(0, sill), 0.1, C.glass);
  for (let i = 1; i < lights; i++) {
    const x = -half + (w * i) / lights;
    M.rect(f, s + x - 0.045, s + x + 0.045, sill, top(x), 0.13, C.lead);
  }
  for (let j = 1; j < tiers; j++) {
    const h = lerp(sill, head - rise, j / tiers);
    M.rect(f, s - half, s + half, h - 0.04, h + 0.04, 0.14, C.lead);
  }
}

// A crenellated edge along a face: merlons `size` wide with gaps, standing from h0 to h1.
function merlons(M, col, f, s0, s1, h0, h1, size, depth = 0.3, count = Math.max(2, Math.round((s1 - s0) / (size * 1.8)))) {
  const gap = (s1 - s0 - count * size) / (count - 1);
  for (let i = 0; i < count; i++) M.block(f, s0 + i * (size + gap), s0 + i * (size + gap) + size, h0, h1, -depth, 0, col);
}

// ---- The tower ------------------------------------------------------------------------------------------------------

// The stages of a turret: from, to, outer half width, and how far its face has stepped back.
const STAGES = [[FOOT, 12, 6.35, 0], [12, 16, 6.22, 0.15], [16, 20, 6.09, 0.3], [20, 27.5, 5.96, 0.4], [27.5, 29.1, 5.8, 0.5]];
const INNER = 1.75, TURRET_DEEP = 4.65, DEPTH = 12.6;

function tower(M, C) {
  // The core between the turrets: its front and sides are set back from them.
  const coreF = front(0.65), coreB = rear(DEPTH - 0.65);
  stone(M, C, coreF, -INNER, INNER, 11.8, 26.6);
  stone(M, C, coreB, -INNER, INNER, 11, 26.6, { mix: BACK_MIX, big: true });
  for (const s of [-1, 1]) {
    const f = side(s * 5.55, s);
    // flush with the turrets up to the first setback, recessed above: a slot at the ground would be too tight to enter
    stone(M, C, side(s * 6.35, s), TURRET_DEEP, DEPTH - TURRET_DEEP, FOOT, STAGES[0][1]);
    M.poly([[s * 5.55, STAGES[0][1], TURRET_DEEP], [s * 6.35, STAGES[0][1], TURRET_DEEP], [s * 6.35, STAGES[0][1], DEPTH - TURRET_DEEP], [s * 5.55, STAGES[0][1], DEPTH - TURRET_DEEP]], [0, 1, 0], C.trim);
    stone(M, C, f, TURRET_DEEP, DEPTH - TURRET_DEEP, STAGES[0][1], 26.6);
    // the carved panel and coping of the side screens
    panel(M, C, f, DEPTH / 2, 1.4);
    M.block(f, TURRET_DEEP, DEPTH - TURRET_DEEP, 26.5, 26.85, -0.3, 0.1, C.trim);
  }
  M.block(coreF, -INNER, INNER, 26.5, 26.85, -0.3, 0.1, C.trim);
  M.block(coreB, -INNER, INNER, 26.5, 26.85, -0.3, 0.1, C.trim);
  M.poly([[-5.6, 26.6, 0.65], [5.6, 26.6, 0.65], [5.6, 26.6, DEPTH - 0.65], [-5.6, 26.6, DEPTH - 0.65]], [0, 1, 0], C.flat);

  // Four square turrets, stepped, with crenellated tops.
  for (const su of [-1, 1]) {
    for (const back of [false, true]) {
      for (let i = 0; i < STAGES.length; i++) {
        const [h0, h1, out, step] = STAGES[i], top = i === STAGES.length - 1;
        const inner = top ? 1.8 : INNER, deep = top ? 4.5 : TURRET_DEEP;
        const d0 = back ? DEPTH - deep : step, d1 = back ? DEPTH - step : deep;
        const u0 = su < 0 ? -out : inner, u1 = su < 0 ? -inner : out;
        const opts = back ? { mix: BACK_MIX, big: true } : undefined;
        const fF = front(d0), fB = rear(d1), fOut = side(su * out, su), fIn = side(su * inner, -su);
        stone(M, C, fF, u0, u1, h0, h1, opts);
        stone(M, C, fB, u0, u1, h0, h1, opts);
        stone(M, C, fOut, d0, d1, h0, h1, opts);
        stone(M, C, fIn, d0, d1, Math.max(h0, 11), h1, { big: true });
        M.poly([[u0, h1, d0], [u1, h1, d0], [u1, h1, d1], [u0, h1, d1]], [0, 1, 0], top ? C.flat : C.trim);
        // a light string course at each setback, on the two faces that show
        if (!top) {
          M.block(back ? fB : fF, u0, u1, h1 - 0.16, h1 + 0.08, 0, 0.12, C.trim);
          M.block(fOut, d0, d1, h1 - 0.16, h1 + 0.08, 0, 0.12, C.trim);
        }
        if (top) for (const [f, a, b] of [[fF, u0, u1], [fB, u0, u1], [fOut, d0 + 0.3, d1 - 0.3], [fIn, d0 + 0.3, d1 - 0.3]]) {
          merlons(M, C.stone, f, a, b, 29.1, 29.5, b - a > 3.6 ? 0.62 : 0.55, 0.3, 4);
        }
      }
      // three tall blind slots on each outward face of the turret
      const step = STAGES[3][3], out = STAGES[3][2];
      lancets(M, C, back ? rear(DEPTH - step) : front(step), su * (INNER + out) / 2);
      lancets(M, C, side(su * out, su), back ? DEPTH - (step + TURRET_DEEP) / 2 : (step + TURRET_DEEP) / 2);
    }
    // a stepped buttress up the face of each front turret, light capped, with a slit in it
    for (const [h0, h1, step, proud] of [[11.8, 16, STAGES[1][3], 0.55], [16, 20, STAGES[2][3], 0.45]]) {
      const f = front(step), a = su * 3.85 - 1.15, b = su * 3.85 + 1.15;
      stone(M, C, front(step - proud), a, b, h0, h1);
      for (const [x, way] of [[a, -1], [b, 1]]) stone(M, C, side(x, way), step - proud, step, h0, h1);
      M.poly([[a, h0, step - proud], [b, h0, step - proud], [b, h0, step], [a, h0, step]], [0, -1, 0], C.stone);
      M.block(f, a - 0.08, b + 0.08, h1 - 0.14, h1 + 0.12, 0, proud + 0.08, C.trim);
    }
    const f = front(STAGES[2][3] - 0.45);
    M.rect(f, su * 3.85 - 0.3, su * 3.85 + 0.3, 16.9, 19.3, 0.05, C.shade);
    M.rect(f, su * 3.85 - 0.15, su * 3.85 + 0.15, 17.1, 18.9, 0.08, C.dark);
  }

  // The front openings and carved work up the middle.
  panel(M, C, coreF, 0, 1.5);
  window_(M, C, coreF, 0, 0.6, 17.5, 19.5, { lights: 2, tiers: 3 });
  M.rect(coreF, -1.2, 1.2, 15.9, 16.7, 0.06, C.shade);
  for (let i = 0; i < 6; i++) M.rect(coreF, -1.05 + i * 0.37, -0.9 + i * 0.37, 16.05, 16.55, 0.09, C.trim);
  window_(M, C, coreF, 0, 1.9, 13.1, 15.4, { lights: 3, tiers: 2 });
  M.rect(coreF, -1.4, 1.4, 11.8, 12.55, 0.06, C.trim);
}

// The cream carved panel high on the tower: a warm field with a diamond lattice and a row of little pointed heads.
// No device.
function panel(M, C, f, s, half) {
  M.rect(f, s - half, s + half, 21, 26.5, 0.06, C.carved);
  const w = half / 4, high = 0.42;
  for (let j = 0; j < 9; j++) {
    for (let i = 0; i < (j % 2 ? 3 : 4); i++) {
      const x = s - half + (j % 2 ? 2 * w : w) + 2 * w * i, h = 21.45 + j * high;
      M.on(f, [[x - w * 0.6, h], [x, h - high * 0.7], [x + w * 0.6, h], [x, h + high * 0.7]], 0.09, C.trim);
    }
  }
  for (const h of [21, 25.1]) M.rect(f, s - half, s + half, h, h + 0.2, 0.11, C.trim);
  for (let i = 0; i < 4; i++) {
    const x = s - half + ((i + 0.5) * 2 * half) / 4, n = half / 6;
    M.on(f, [[x - n, 25.45], [x + n, 25.45], [x + n, 25.95], [x, 26.35], [x - n, 25.95]], 0.1, C.trim);
  }
}

function lancets(M, C, f, s) {
  for (let i = -1; i <= 1; i++) {
    const x = s + i * 0.95;
    M.on(f, [[x - 0.4, 22.8], [x + 0.4, 22.8], [x + 0.4, 26.3], [x, 26.95], [x - 0.4, 26.3]], 0.05, C.trim);
    M.on(f, [[x - 0.24, 23], [x + 0.24, 23], [x + 0.24, 26.1], [x, 26.6], [x - 0.24, 26.1]], 0.08, C.carve);
  }
}

// ---- The limestone entrance -----------------------------------------------------------------------------------------

const DOOR_HALF = 1.75, DOOR_SPRING = 3.55, DOOR_APEX = 4.7;
const doorHead = x => arch(x, DOOR_HALF, DOOR_SPRING, DOOR_APEX);

// Dressed limestone: large even blocks with a faint difference in tone.
function ashlar(M, C, f, s0, s1, h0, h1) {
  const n = Math.max(1, Math.round((h1 - h0) / 0.75));
  for (let j = 0; j < n; j++) {
    const a = lerp(h0, h1, j / n), b = lerp(h0, h1, (j + 1) / n);
    const cuts = Math.max(1, Math.round((s1 - s0) / 1.4));
    for (let i = 0; i < cuts; i++) {
      M.rect(f, lerp(s0, s1, i / cuts), lerp(s0, s1, (i + 1) / cuts), a, b, 0, C.trim.clone().multiplyScalar(0.94 + 0.09 * hash(i, j, Math.round(s0 * 9))));
    }
  }
}

// A band between two arches, from half width a to half width b.
function archBand(M, f, p, col, [a, springA, apexA], [b, springB, apexB], n = 16) {
  for (let i = 0; i < n; i++) {
    const x0 = -1 + (2 * i) / n, x1 = -1 + (2 * (i + 1)) / n;
    M.on(f, [[x0 * a, arch(x0 * a, a, springA, apexA)], [x1 * a, arch(x1 * a, a, springA, apexA)],
      [x1 * b, arch(x1 * b, b, springB, apexB)], [x0 * b, arch(x0 * b, b, springB, apexB)]], p, col);
  }
}

function entrance(M, C) {
  const f = front(FRONT_D);
  // the face, around the doorway
  for (const s of [-1, 1]) {
    ashlar(M, C, f, s < 0 ? -5.6 : DOOR_HALF, s < 0 ? -DOOR_HALF : 5.6, -0.3, 11.8);
    M.poly([[s * 5.6, -0.3, -0.3], [s * 5.6, -0.3, 0], [s * 5.6, 11.8, 0], [s * 5.6, 11.8, -0.3]], [s, 0, 0], C.trim);
    // the door jamb
    M.poly([[s * DOOR_HALF, -0.3, -0.3], [s * DOOR_HALF, -0.3, -0.02], [s * DOOR_HALF, DOOR_SPRING, -0.02], [s * DOOR_HALF, DOOR_SPRING, -0.3]], [-s, 0, 0], C.shade);
  }
  M.poly([[-5.6, 11.8, -0.3], [5.6, 11.8, -0.3], [5.6, 11.8, 0.65], [-5.6, 11.8, 0.65]], [0, 1, 0], C.trim);
  const n = 16;
  for (let i = 0; i < n; i++) {
    const x0 = lerp(-DOOR_HALF, DOOR_HALF, i / n), x1 = lerp(-DOOR_HALF, DOOR_HALF, (i + 1) / n);
    M.on(f, [[x0, doorHead(x0)], [x1, doorHead(x1)], [x1, 11.8], [x0, 11.8]], 0, C.trim);
    M.poly([[x0, doorHead(x0), -0.3], [x1, doorHead(x1), -0.3], [x1, doorHead(x1), -0.02], [x0, doorHead(x0), -0.02]], [0, -1, 0], C.shade);
  }
  // mouldings round the arch, and the square hood over them
  archBand(M, f, 0.03, C.shade, [1.75, 3.55, 4.7], [2.1, 3.75, 5.05]);
  archBand(M, f, 0.06, C.trim, [2.1, 3.75, 5.05], [2.45, 3.9, 5.3]);
  for (const s of [-1, 1]) M.rect(f, s < 0 ? -2.75 : 2.45, s < 0 ? -2.45 : 2.75, -0.3, 5.45, 0.07, C.shade);
  M.block(f, -2.75, 2.75, 5.35, 5.6, 0, 0.14, C.shade);
  M.block(f, -2.9, 2.9, 5.75, 6.55, 0, 0.08, C.trim);    // a plain name band
  M.block(f, -2.9, 2.9, 6.6, 6.8, 0, 0.14, C.shade);

  // the large window: five lights under a transom, with small tracery lights above
  const head = x => arch(x, 1.6, 9.95, 10.5);
  M.rect(f, -2.05, 2.05, 6.95, 10.9, 0.03, C.shade);
  const shape = [[-1.6, 7.4], [1.6, 7.4]];
  for (let i = 10; i >= 0; i--) { const x = -1.6 + (3.2 * i) / 10; shape.push([x, head(x)]); }
  M.on(f, shape, 0.07, C.glass);
  for (let i = 1; i < 5; i++) { const x = -1.6 + 0.64 * i; M.rect(f, x - 0.055, x + 0.055, 7.4, head(x), 0.1, C.trim); }
  M.rect(f, -1.6, 1.6, 9.12, 9.28, 0.12, C.trim);
  for (let i = 0; i < 5; i++) {
    const x = -1.6 + 0.64 * i + 0.32;
    M.rect(f, x - 0.03, x + 0.03, 9.28, head(x), 0.11, C.trim);
    M.on(f, [[x - 0.32, 9.12], [x - 0.32, 8.75], [x, 9.12]], 0.11, C.trim);
    M.on(f, [[x + 0.32, 9.12], [x + 0.32, 8.75], [x, 9.12]], 0.11, C.trim);
  }
  M.block(f, -1.9, 1.9, 7.15, 7.4, 0, 0.16, C.trim);
  // carved frieze above it
  M.rect(f, -2.6, 2.6, 11.0, 11.65, 0.05, C.shade);
  for (let i = 0; i < 13; i++) {
    const x = -2.4 + i * 0.4;
    M.on(f, [[x - 0.15, 11.32], [x, 11.08], [x + 0.15, 11.32], [x, 11.56]], 0.08, C.trim);
  }

  for (const s of [-1, 1]) {
    // four slim buttress shafts, a niche with a canopy and a lantern each side
    for (const [x, w] of SHAFTS.at) {
      M.block(f, s * x - w / 2, s * x + w / 2, -0.3, 6.6, 0, SHAFTS.proud, C.trim);
      M.block(f, s * x - w / 2 + 0.06, s * x + w / 2 - 0.06, 6.6, 11.8, 0, 0.18, C.trim);
      M.block(f, s * x - w / 2 + 0.14, s * x + w / 2 - 0.14, 11.8, 12.35, -0.25, 0.14, C.trim);
      M.block(f, s * x - w / 2 - 0.06, s * x + w / 2 + 0.06, 6.45, 6.7, 0, 0.3, C.shade);
    }
    M.rect(f, s * 4.2 - 0.38, s * 4.2 + 0.38, 4.4, 6.0, 0.04, C.carve);
    M.on(f, [[s * 4.2 - 0.5, 6.0], [s * 4.2 + 0.5, 6.0], [s * 4.2, 6.6]], 0.14, C.shade);
    M.block(f, s * 4.2 - 0.42, s * 4.2 + 0.42, 4.2, 4.4, 0, 0.2, C.trim);
    M.block(f, s * 4.2 - 0.14, s * 4.2 + 0.14, 4.45, 5.6, 0, 0.14, C.trim); // a plain figure-sized stone
    M.block(f, s * 4.2 - 0.18, s * 4.2 + 0.18, 2.55, 3.2, 0.06, 0.36, C.dark);
    M.rect(f, s * 4.2 - 0.11, s * 4.2 + 0.11, 2.65, 3.05, 0.37, C.lamp);
    // tall blind panels between the shafts, above the niches
    M.rect(f, s * 4.2 - 0.32, s * 4.2 + 0.32, 7.3, 10.6, 0.04, C.shade);
    M.on(f, [[s * 4.2 - 0.32, 10.6], [s * 4.2 + 0.32, 10.6], [s * 4.2, 11.05]], 0.04, C.shade);
  }

  // the doors: dark red-brown, two leaves of pointed lights under a glazed transom
  const d = front(-0.02);
  const opening = [[-DOOR_HALF, -0.05], [DOOR_HALF, -0.05]];
  for (let i = n; i >= 0; i--) { const x = lerp(-DOOR_HALF, DOOR_HALF, i / n); opening.push([x, doorHead(x)]); }
  M.on(d, opening, 0, C.door);
  M.rect(d, -DOOR_HALF, DOOR_HALF, 2.95, 3.15, 0.03, C.doorDark);
  for (let i = 0; i < 6; i++) {
    const x = -1.45 + i * 0.58;
    M.on(d, [[x - 0.2, 3.25], [x + 0.2, 3.25], [x + 0.2, doorHead(x + 0.2) - 0.2], [x - 0.2, doorHead(x - 0.2) - 0.2]], 0.02, C.glass);
  }
  for (const x of [-1.3, -0.45, 0.45, 1.3]) M.on(d, [[x - 0.24, 0.7], [x + 0.24, 0.7], [x + 0.24, 2.3], [x, 2.75], [x - 0.24, 2.3]], 0.02, C.glass);
  M.rect(d, -0.05, 0.05, -0.05, 2.95, 0.04, C.doorDark);
}

// ---- The front range ------------------------------------------------------------------------------------------------

const PARAPET = 12.5, CORNICE = 11.35, RIDGE = 16.0;
const BAYS = [14.1, 17.8, 21.5, 25.2];
const ROWS = [[1.05, 3.3], [4.85, 7.2], [9.0, 11.05]];

// The darker plinth along the foot of a front face.
const plinth = (M, C, f, s0, s1) => M.block(f, s0, s1, FOOT, 0.75, 0, 0.1, C.base);

function links(M, C) {
  const f = front(PAVILION_D);
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-11.4, -6.3] : [6.3, 11.4];
    stone(M, C, f, a, b, FOOT, 15.7);
    plinth(M, C, f, a, b);
    const out = side(s * 11.4, s);
    stone(M, C, out, 7.7, 8.7, FOOT, 15.7);
    stone(M, C, out, 8.7, 17, 11, 15.7, { big: true });
    stone(M, C, rear(17), a, b, 13.5, 15.7, { big: true });
    M.poly([[a, 15.4, 7.7], [b, 15.4, 7.7], [b, 15.4, 17], [a, 15.4, 17]], [0, 1, 0], C.flat);
    M.block(f, a, b, 15.55, 15.75, -0.3, 0.1, C.trim);
    M.block(out, 7.7, 17, 15.55, 15.75, -0.3, 0.1, C.trim);
    M.parapet(f, a, b, 15.4, 15.75, C.shade);
    M.parapet(out, 7.7, 17, 15.4, 15.75, C.shade);
    M.parapet(rear(17), a, b, 15.4, 15.7, C.shade);
    // its side toward the tower: the turrets step in as they rise, so they do not close it
    const inner = side(s * 6.3, -s);
    stone(M, C, inner, 7.7, 17, 11, 15.7, { big: true });
    M.parapet(inner, 7.7, 17, 15.4, 15.7, C.shade);
    merlons(M, C.stone, f, a, b, 15.75, 16.2, 0.55);
    merlons(M, C.stone, out, 7.7, 17, 15.75, 16.2, 0.6);
    merlons(M, C.stone, rear(17), a, b, 15.75, 16.2, 0.55);
    // a shallow buttress at the outer corner
    M.block(f, ...span(s, LINK_BUTTRESS.at, LINK_BUTTRESS.half), FOOT, 12.2, 0, LINK_BUTTRESS.proud, C.stone);
    M.block(f, ...span(s, LINK_BUTTRESS.at, LINK_BUTTRESS.half + 0.03), 12.2, 12.4, 0, LINK_BUTTRESS.proud + 0.04, C.trim);
    window_(M, C, f, s * 8.7, 0.65, 11.65, 13.6, { lights: 2, tiers: 2 });
    window_(M, C, f, s * 8.7, 1.2, 7.75, 9.7);
    window_(M, C, f, s * 8.7, 1.2, 2.45, 4.65);
  }
}

function wings(M, C) {
  const f = front(WING_D);
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-27.4, -11.4] : [11.4, 27.4];
    stone(M, C, f, a, b, FOOT, PARAPET);
    plinth(M, C, f, a, b);
    M.block(f, a, b, CORNICE, CORNICE + 0.2, 0, 0.12, C.trim);
    M.block(f, a, b, PARAPET - 0.1, PARAPET + 0.08, -0.45, 0.1, C.trim);
    for (const x of [13, 16.2, 19.4, 22.6, 25.8]) M.block(f, s * x - 0.45, s * x + 0.45, PARAPET + 0.08, PARAPET + 0.55, -0.35, 0.02, C.shade);
    for (const x of BAYS) {
      window_(M, C, f, s * x, 1.95, ROWS[2][0], ROWS[2][1], { lights: 4 });
      window_(M, C, f, s * x, 1.95, ROWS[1][0], ROWS[1][1], { lights: 4 });
      window_(M, C, f, s * x, 1.95, ROWS[0][0], ROWS[0][1] + 0.1, { lights: 3, rise: 0.4 });
    }
    for (const at of WING_BUTTRESS.at) {
      const [u0, u1] = span(s, at, WING_BUTTRESS.half), out = WING_BUTTRESS.proud;
      M.block(f, u0, u1, FOOT, 7.4, 0, out, C.stone);
      M.poly([f.at(u0, 7.4, out), f.at(u1, 7.4, out), f.at(u1, 7.95, 0), f.at(u0, 7.95, 0)], [0, 0.5, -0.87], C.shade);
      for (const [u, way] of [[u0, -1], [u1, 1]]) M.poly([f.at(u, 7.4, 0), f.at(u, 7.4, out), f.at(u, 7.95, 0)], [way, 0, 0], C.stone);
    }
    // behind the parapet: its back face, the gutter and the slate roof with its ridge along the front
    M.rect(rear(9.15), a, b, 11.9, PARAPET, 0, C.shade);
    M.poly([[a, 11.9, 9.15], [b, 11.9, 9.15], [b, 11.9, 9.4], [a, 11.9, 9.4]], [0, 1, 0], C.flat);
    for (const [d0, d1] of [[9.4, 15.1], [21, 15.1]]) {
      for (let j = 0; j < 5; j++) {
        const h = k => lerp(11.9, RIDGE, k / 5), dd = k => lerp(d0, d1, k / 5);
        M.poly([[a, h(j), dd(j)], [b, h(j), dd(j)], [b, h(j + 1), dd(j + 1)], [a, h(j + 1), dd(j + 1)]], [0, 0.8, d0 < d1 ? -0.6 : 0.6], C.roof.clone().multiplyScalar(j % 2 ? 0.96 : 1.04));
      }
    }
    M.block(rear(15.1), a, b, RIDGE - 0.1, RIDGE + 0.1, -0.12, 0.12, C.shade); // ridge
    for (const u of [a, b]) M.poly([[u, 11.9, 9.4], [u, 11.9, 21], [u, RIDGE, 15.1]], [u === a ? -1 : 1, 0, 0], C.stone);
  }
}

const GABLE_AT = 31.35, GABLE_HALF = 3.95, SPRING = 14.1, APEX = 17.5;
const EAVE = SPRING - 0.35; // the pavilion roofs start low enough to stay under the coping of the end walls

function pavilions(M, C) {
  const f = front(7.7);
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [uSW(7.7), -27.4] : [27.4, uNE(7.7)];
    stone(M, C, f, a, b, FOOT, SPRING);
    plinth(M, C, f, a, b);
    stone(M, C, side(s * 27.4, -s), 7.7, 8.7, FOOT, EAVE);
    stone(M, C, side(s * 27.4, -s), 8.7, 21, 11.5, EAVE, { big: true });
    // the gable, its light coping and finial
    const mid = s * GABLE_AT, outer = s < 0 ? a : b, inner = s * 27.4;
    M.on(f, [[inner, SPRING], [outer, SPRING], [outer, SPRING + 0.32], [mid, APEX + 0.32], [inner, SPRING + 0.32]], 0, C.stone);
    for (const end of [inner, outer]) {
      M.on(f, [[end, SPRING - 0.1], [end, SPRING + 0.32], [mid, APEX + 0.32], [mid, APEX - 0.1]], 0.12, C.trim);
      M.poly([f.at(end, SPRING + 0.32, 0.12), f.at(mid, APEX + 0.32, 0.12), f.at(mid, APEX + 0.32, -0.3), f.at(end, SPRING + 0.32, -0.3)], [0, 1, 0], C.trim);
      M.poly([f.at(end, SPRING - 0.1, 0.12), f.at(mid, APEX - 0.1, 0.12), f.at(mid, APEX - 0.1, 0), f.at(end, SPRING - 0.1, 0)], [0, -1, 0], C.trim);
      M.poly([f.at(end, SPRING - 0.1, 0.12), f.at(end, SPRING + 0.32, 0.12), f.at(end, SPRING + 0.32, 0), f.at(end, SPRING - 0.1, 0)], [Math.sign(end - mid), 0, 0], C.trim);
    }
    // the back of the gable where it stands up past its roof, so the coping never hangs in the air
    const edge = s < 0 ? uSW : uNE; // the end wall, which the outline draws at a slant
    M.on(rear(8), [[inner, EAVE], [outer, EAVE], [outer, SPRING + 0.32], [mid, APEX + 0.32], [inner, SPRING + 0.32]], 0, C.stone);
    for (const [u, way] of [[inner, -s], [outer, s]]) M.poly([[u, EAVE, 7.7], [u, EAVE, 8], [u, SPRING + 0.32, 8], [u, SPRING + 0.32, 7.7]], [way, 0, 0], C.stone);
    M.block(f, mid - 0.14, mid + 0.14, APEX + 0.2, APEX + 0.9, -0.14, 0.14, C.trim);
    // the roof behind it, ridge running back; its outer eave follows the end wall
    for (const [near, far] of [[inner, inner], [edge(8), edge(21)]]) {
      M.poly([[near, EAVE, 8], [far, EAVE, 21], [mid, APEX - 0.35, 21], [mid, APEX - 0.35, 8]], [Math.sign(near - mid) * 0.65, 0.76, 0], C.roof);
    }
    // the back of the pavilion, all of it: the gable, and the wall from the flat roof up to it
    const end = edge(21);
    M.poly([[inner, EAVE, 21], [end, EAVE, 21], [mid, APEX - 0.35, 21]], [0, 0, 1], C.stone);
    stone(M, C, rear(21), Math.min(inner, end), Math.max(inner, end), 12.4, EAVE, { mix: BACK_MIX, big: true });

    window_(M, C, f, mid, 1.9, ROWS[2][0], ROWS[2][1], { lights: 3 });
    window_(M, C, f, mid, 2.3, 0.9, 3.5, { lights: 3, rise: 0.4 });
    M.rect(f, mid - 0.3, mid + 0.3, 12.2, 14.5, 0.06, C.trim);
    M.rect(f, mid - 0.14, mid + 0.14, 12.4, 14.3, 0.09, C.dark);

    // the bay window standing out over the ground floor
    M.block(f, mid - 1.4, mid + 1.4, 4.45, 8.05, 0, 0.6, C.trim);
    M.block(f, mid - 1.52, mid + 1.52, 8.05, 8.3, 0, 0.72, C.shade);
    merlons(M, C.trim, front(6.98), mid - 1.5, mid + 1.5, 8.3, 8.6, 0.4, 0.2);
    M.poly([f.at(mid - 1.4, 4.45, 0.6), f.at(mid + 1.4, 4.45, 0.6), f.at(mid + 0.8, 3.8, 0), f.at(mid - 0.8, 3.8, 0)], [0, -0.7, -0.7], C.shade);
    for (const k of [-1, 1]) M.poly([f.at(mid + k * 1.4, 4.45, 0), f.at(mid + k * 1.4, 4.45, 0.6), f.at(mid + k * 0.8, 3.8, 0)], [k * 0.7, -0.7, 0], C.shade);
    window_(M, C, front(7.1), mid, 2.3, 5.0, 7.45, { lights: 4, frame: C.shade });
    for (const k of [-1, 1]) window_(M, C, side(mid + k * 1.4, k), 7.4, 0.24, 5.0, 7.45, { lights: 1, tiers: 2, frame: C.shade });
  }
}

// ---- Ends, rear, back and roofs -------------------------------------------------------------------------------------

// A grid of windows along a face, three storeys, skipping anything within `clear` of s = `gap`.
function grid(M, C, f, s0, s1, { gap = null, clear = 3.2, rise = 0 } = {}) {
  const n = Math.floor((s1 - s0 - 0.6) / 3.7);
  for (let i = 0; i < n; i++) {
    const s = (s0 + s1) / 2 + (i - (n - 1) / 2) * 3.7;
    if (gap !== null && Math.abs(s - gap) < clear) continue;
    ROWS.forEach(([sill, head], row) => window_(M, C, f, s, 1.6, sill, head, { rise: row === 0 ? rise : 0 }));
  }
}

function ends(M, C, line, ceil) {
  const opts = { mix: BACK_MIX };
  for (const [end, way, far] of [[uSW, -1, 46], [uNE, 1, 41.4]]) {
    const f = edge(way < 0 ? [uSW(7.7), 7.7] : [uNE(far), far], way < 0 ? [uSW(far), far] : [uNE(7.7), 7.7]);
    // along this face, s for a given depth d
    const at = d => (way < 0 ? d - 7.7 : far - d) * (f.length / (far - 7.7));
    const run = (d0, d1, h0, h1) => stone(M, C, f, Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1)), h0, h1, opts);
    const lo = meets(line, end, -1)[1], hi = meets(line, end, 1)[1];
    run(7.7, 21, FOOT, EAVE);
    run(21, lo, FOOT, 12.9);
    run(hi, far, FOOT, 12.9);
    run(lo, hi, ceil, 12.9);
    for (const [d0, d1, top] of [[7.7, 21, EAVE], [21, far, 12.9]]) {
      M.block(f, Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1)), top - 0.2, top, -0.3, 0.1, C.trim);
    }
    M.parapet(f, Math.min(at(21), at(far)), Math.max(at(21), at(far)), 12.4, 12.9, C.shade);
    grid(M, C, f, 0, f.length, { gap: at(TUNNEL.d), clear: 3.6 });
  }
}

function back(M, C) {
  const opts = { mix: BACK_MIX, big: true };
  for (let i = 0; i + 1 < REAR.length; i++) {
    const f = edge(REAR[i], REAR[i + 1]);
    const [au, ad] = REAR[i], [bu, bd] = REAR[i + 1];
    const centre = ad > 101 && au === -5.2, pier = (ad > 101.5 && au === -31.3) || (ad > 100 && au === 26.5);
    const top = centre ? 13.9 : pier ? 13.4 : 12.9;
    stone(M, C, f, 0, f.length, -0.6, top, opts);
    M.block(f, 0, f.length, top - 0.2, top, -0.3, 0.1, C.trim);
    M.parapet(f, 0, f.length, 12.4, top, C.shade);
    if (!centre) {
      grid(M, C, f, 0, f.length, { rise: bd > 95 && ad > 95 ? 0.6 : 0 });
      continue;
    }
    // the middle bay: an arched dark door, windows stacked above, two small crenellated blocks on top
    const s = f.length / 2;
    const surround = [[s - 1.9, 0], [s + 1.9, 0]], door = [[s - 1.3, 0], [s + 1.3, 0]];
    for (let k = 8; k >= 0; k--) {
      const x = -1 + k / 4;
      surround.push([s + x * 1.9, arch(x * 1.9, 1.9, 3.6, 4.7)]);
      door.push([s + x * 1.3, arch(x * 1.3, 1.3, 3.0, 3.9)]);
    }
    M.on(f, surround, 0.08, C.trim);
    M.on(f, door, 0.11, C.dark);
    M.rect(f, s - 0.03, s + 0.03, 0, 3.6, 0.13, C.base);
    for (const [sill, head] of [[5.2, 7.6], [8.3, 10.2], [10.8, 12.6]]) window_(M, C, f, s, 2.6, sill, head, { lights: 3 });
    for (const x of [1.4, f.length - 1.4]) {
      M.block(f, x - 1, x + 1, 13.9, 14.4, -0.6, 0.02, C.stone);
      merlons(M, C.stone, f, x - 1, x + 1, 14.4, 14.8, 0.45);
    }
  }
}

function roofs(M, C, THREE) {
  // the flat grey roof over the middle and the rear
  const ring = [[uSW(21), 21], ...REAR, [uNE(21), 21]];
  const contour = ring.map(([u, d]) => new THREE.Vector2(u, d));
  for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) M.poly(t.map(i => [ring[i][0], 12.4, ring[i][1]]), [0, 1, 0], C.flat);
  M.rect(front(21), uSW(21), uNE(21), 11.4, 12.4, 0, C.stone);
  // the block behind the tower
  stone(M, C, rear(21), -11.35, 11.35, 12.4, 14, { big: true });
  for (const s of [-1, 1]) stone(M, C, side(s * 11.35, s), 17, 21, 11.9, 14, { big: true });
  for (const s of [-1, 1]) stone(M, C, side(s * 6.3, s), 12.6, 17, 12.4, 14, { big: true });
  M.poly([[-11.35, 14, 12], [11.35, 14, 12], [11.35, 14, 21], [-11.35, 14, 21]], [0, 1, 0], C.flat);
  // the low auditorium roof
  const W = 15, D0 = 23, D1 = 60, E = 13.8, R = 15.8;
  for (const [f, a, b] of [[front(D0), -W, W], [rear(D1), -W, W], [side(-W, -1), D0, D1], [side(W, 1), D0, D1]]) stone(M, C, f, a, b, 12.4, E, { mix: BACK_MIX, big: true });
  for (const s of [-1, 1]) M.poly([[s * W, E, D0], [s * W, E, D1], [0, R, D1 - 4], [0, R, D0 + 4]], [s * 0.13, 0.99, 0], C.flat.clone().multiplyScalar(0.92));
  M.poly([[-W, E, D0], [W, E, D0], [0, R, D0 + 4]], [0, 0.9, -0.44], C.flat);
  M.poly([[-W, E, D1], [W, E, D1], [0, R, D1 - 4]], [0, 0.9, 0.44], C.flat);
}

// ---- The tunnel -----------------------------------------------------------------------------------------------------

// A public walk through the building: flattened arches at both ends with stepped limestone mouldings, a pale lobby
// inside each, then a darker stone run with a low vault and warm lamps. No doors. Its walls are where collision has
// them, the inner arches' jambs a few centimetres proud of them, and its crown is at the record's passage ceiling.
function tunnel(M, C, line, ceil, heightAt) {
  const half = TUNNEL.half, spring = ceil - TUNNEL.rise, DOWN = [0, -1, 0], UP = [0, 1, 0];
  // flat enough toward the sides that the camera, 0.3 m under the crown and 0.3 m off the walls, stays under it
  const vault = v => ceil - TUNNEL.rise * Math.pow(Math.abs(v) / half, 4);
  const floor = (u, d) => heightAt(...toWorld(u, d)) - SILL;
  const end = (u0, v) => { let u = u0(TUNNEL.d); for (let i = 0; i < 2; i++) u = u0(line(u) + v); return u; };
  const at = (u, v, h) => [u, h, line(u) + v];
  const LOBBY = 4.5;
  const VS = [-1, -0.82, -0.55, -0.26, 0, 0.26, 0.55, 0.82, 1].map(k => k * half);

  // the stretches along it: pale lobby, dark run, pale lobby
  const cuts = [0, LOBBY];
  const length = end(uNE, 0) - end(uSW, 0);
  for (let s = LOBBY + 6; s < length - LOBBY - 1; s += 6) cuts.push(s);
  cuts.push(length - LOBBY, length);
  const uAt = (i, v) => i === 0 ? end(uSW, v) : i === cuts.length - 1 ? end(uNE, v) : end(uSW, 0) + cuts[i];

  for (let i = 0; i + 1 < cuts.length; i++) {
    const pale = i === 0 || i + 2 === cuts.length;
    const tone = pale ? C.plaster : C.vault.clone().multiplyScalar(i % 2 ? 1 : 1.12);
    for (let k = 0; k + 1 < VS.length; k++) {
      const [v0, v1] = [VS[k], VS[k + 1]];
      M.poly([at(uAt(i, v0), v0, vault(v0)), at(uAt(i + 1, v0), v0, vault(v0)), at(uAt(i + 1, v1), v1, vault(v1)), at(uAt(i, v1), v1, vault(v1))], DOWN, tone);
    }
    for (const s of [-1, 1]) {
      const v = s * half, u0 = uAt(i, v), u1 = uAt(i + 1, v);
      M.poly([at(u0, v, FOOT), at(u1, v, FOOT), at(u1, v, spring), at(u0, v, spring)], [0, 0, -s], tone, DOWN);
      M.poly([at(u0, v * 0.995, floor(u0, line(u0) + v) + 0.05), at(u1, v * 0.995, floor(u1, line(u1) + v) + 0.05),
        at(u1, v * 0.995, floor(u1, line(u1) + v) + 0.45), at(u0, v * 0.995, floor(u0, line(u0) + v) + 0.45)], [0, 0, -s], C.base, DOWN);
    }
    // the smooth floor, laid on the ground
    const steps = Math.max(1, Math.round((uAt(i + 1, 0) - uAt(i, 0)) / 3));
    for (let k = 0; k < steps; k++) {
      const pt = (t, v) => { const u = lerp(uAt(i, v), uAt(i + 1, v), t); return [u, floor(u, line(u) + v) + 0.04, line(u) + v]; };
      const [t0, t1] = [k / steps, (k + 1) / steps];
      M.poly([pt(t0, -half), pt(t1, -half), pt(t1, 0), pt(t0, 0)], UP, C.paving);
      M.poly([pt(t0, 0), pt(t1, 0), pt(t1, half), pt(t0, half)], UP, C.paving);
    }
    // warm lamps along the dark run
    if (!pale) {
      const u = (uAt(i, 0) + uAt(i + 1, 0)) / 2;
      for (const s of [-1, 1]) {
        const f = face(0, line(u) + s * half, 1, 0, 0, -s);
        M.block(f, u - 0.2, u + 0.2, spring - 0.75, spring - 0.3, 0, 0.14, C.dark);
        M.poly([f.at(u - 0.14, spring - 0.7, 0.15), f.at(u + 0.14, spring - 0.7, 0.15), f.at(u + 0.14, spring - 0.36, 0.15), f.at(u - 0.14, spring - 0.36, 0.15)], f.out, C.lamp, UP);
      }
    }
  }

  // the floor's edge at each mouth, so that nothing is seen in under it
  for (const [i, way] of [[0, -1], [cuts.length - 1, 1]]) {
    for (const [v0, v1] of [[-half, 0], [0, half]]) {
      const top = v => [uAt(i, v), floor(uAt(i, v), line(uAt(i, v)) + v) + 0.04, line(uAt(i, v)) + v];
      const under = v => [uAt(i, v), FOOT, line(uAt(i, v)) + v];
      M.poly([under(v0), under(v1), top(v1), top(v0)], [way, 0, 0], C.paving);
    }
  }

  // the inner stone arches where lobby meets run: thin jambs, and a band hanging from the vault that dies into it
  const jamb = half - 0.04, under = v => vault(v) - 0.2 * (1 - (v / half) ** 2);
  for (const i of [1, cuts.length - 2]) {
    const u = uAt(i, 0);
    for (const s of [-1, 1]) {
      for (const way of [-1, 1]) {
        const x = u + way * 0.2;
        M.poly([at(x, s * half, FOOT), at(x, s * jamb, FOOT), at(x, s * jamb, spring), at(x, s * half, spring)], [way, 0, 0], C.stone, DOWN);
        for (let k = 0; k + 1 < VS.length; k++) {
          const [v0, v1] = [VS[k], VS[k + 1]];
          M.poly([at(x, v0, vault(v0)), at(x, v1, vault(v1)), at(x, v1, under(v1)), at(x, v0, under(v0))], [way, 0, 0], C.stone, DOWN);
        }
      }
      M.poly([at(u - 0.2, s * jamb, FOOT), at(u + 0.2, s * jamb, FOOT), at(u + 0.2, s * jamb, spring), at(u - 0.2, s * jamb, spring)], [0, 0, -s], C.stone, DOWN);
    }
    for (let k = 0; k + 1 < VS.length; k++) {
      const [v0, v1] = [VS[k], VS[k + 1]];
      M.poly([at(u - 0.2, v0, under(v0)), at(u + 0.2, v0, under(v0)), at(u + 0.2, v1, under(v1)), at(u - 0.2, v1, under(v1))], DOWN, C.stone);
    }
  }

  // the mouths: limestone jambs and arch in two steps, standing out from the end walls
  for (const [wall, way] of [[uSW, -1], [uNE, 1]]) {
    const out = [way, 0, 0];
    const p = (v, h, proud) => { const d = line(wall(TUNNEL.d)) + v; return [wall(d) + way * proud, h, d]; };
    for (let k = 0; k + 1 < VS.length; k++) {
      const [v0, v1] = [VS[k], VS[k + 1]];
      M.poly([p(v0, vault(v0), 0), p(v1, vault(v1), 0), p(v1, ceil, 0), p(v0, ceil, 0)], out, C.shade);
    }
    // two mouldings, each a band [from, to] out from the opening, its outer edge lifted `lift` above the crown
    for (const [a, b, lift, proud, col] of [[half, half + 0.4, 0.35, 0.1, C.shade], [half + 0.4, half + 0.85, 0.8, 0.18, C.trim]]) {
      const inmost = a === half;
      const top = (x, w, up) => arch(x * w, w + 0.001, spring - 0.2 + up, ceil + up, 3);
      const under = x => (inmost ? vault(x * a) : top(x, a, 0.35));
      for (const s of [-1, 1]) {
        const head = top(s, b, lift); // exactly where the arch band starts, or a wedge stays open between them
        M.poly([p(s * a, FOOT, proud), p(s * b, FOOT, proud), p(s * b, head, proud), p(s * a, under(s), proud)], out, col);
        M.poly([p(s * a, FOOT, 0), p(s * a, FOOT, proud), p(s * a, under(s), proud), p(s * a, under(s), 0)], [0, 0, -s], col);
        M.poly([p(s * b, FOOT, 0), p(s * b, FOOT, proud), p(s * b, head, proud), p(s * b, head, 0)], [0, 0, s], col);
      }
      for (let k = 0; k < 12; k++) {
        const x0 = -1 + k / 6, x1 = -1 + (k + 1) / 6;
        M.poly([p(x0 * a, under(x0), proud), p(x1 * a, under(x1), proud), p(x1 * b, top(x1, b, lift), proud), p(x0 * b, top(x0, b, lift), proud)], out, col);
        M.poly([p(x0 * a, under(x0), 0), p(x1 * a, under(x1), 0), p(x1 * a, under(x1), proud), p(x0 * a, under(x0), proud)], DOWN, col);
        M.poly([p(x0 * b, top(x0, b, lift), 0), p(x1 * b, top(x1, b, lift), 0), p(x1 * b, top(x1, b, lift), proud), p(x0 * b, top(x0, b, lift), proud)], [0, 1, 0], col);
      }
    }
  }
}

// ---- Outside in front: the steps, the low walls and the bastion -----------------------------------------------------

function grounds(M, C, heightAt) {
  const profile = stepProfile(heightAt);
  const ground = groundOf(heightAt);
  const UP = [0, 1, 0], { half, cheek, landing, head, foot, toe } = STEPS;

  // The steps: flat treads, each one height from side to side, following the ramp walked on and clear of the lawn.
  const flight = (d0, d1, count) => {
    for (let i = 0; i < count; i++) {
      const a = lerp(d0, d1, i / count), b = lerp(d0, d1, (i + 1) / count);
      let h = profileAt(profile, (a + b) / 2);
      for (let j = 0; j <= 36; j++) for (let k = 0; k <= 4; k++) h = Math.max(h, ground(lerp(-half, half, j / 36), lerp(a, b, k / 4)) + 0.02);
      M.poly([[-half, h, a], [half, h, a], [half, h, b], [-half, h, b]], UP, C.steps.clone().multiplyScalar(i % 2 ? 0.93 : 1.03));
      M.rect(front(b), -half, half, h - 0.45, h, 0, C.riser);
      for (const s of [-1, 1]) M.rect(side(s * half, s), b, a, h - 0.75, h, 0, C.riser);
    }
  };
  flight(0, landing, 1);
  flight(landing, head, 7);
  flight(head, foot, 20);
  flight(foot, toe, 3);

  // the sloping stone walls beside the lower flight, in two courses, with caps
  for (const s of [-1, 1]) {
    const u0 = s * half, u1 = s * (half + cheek);
    const top = d => cheekTop(ground, profile, u1, d);
    const base = d => ground(u1, d) - 0.4;
    for (let i = 0; head - CHEEK_PIECE * i > foot; i++) {
      const a = head - CHEEK_PIECE * i, b = a - CHEEK_PIECE;
      for (let j = 0; j < 3; j++) {
        const h = (d, k) => lerp(base(d), top(d), k / 3);
        const tone = [C.stone, C.blue, C.tan][Math.floor(hash(i, j, s + 5) * 3)].clone().multiplyScalar(0.88 + 0.22 * hash(j, i, 7));
        for (const [u, way] of [[u0, -s], [u1, s]]) M.poly([[u, h(a, j), a], [u, h(b, j), b], [u, h(b, j + 1), b], [u, h(a, j + 1), a]], [way, 0, 0], tone);
      }
      M.poly([[u0, top(a), a], [u1, top(a), a], [u1, top(b), b], [u0, top(b), b]], UP, C.cap);
    }
    for (const [d, way] of [[head, 1], [foot, -1]]) M.poly([[u0, base(d), d], [u1, base(d), d], [u1, top(d), d], [u0, top(d), d]], [0, 0, way], C.stone);
  }

  // low rough-stone walls out from the head of the steps
  const { from, to, d0, d1, high } = TERRACE;
  // (lowWall adds its cap, CAP thick, on top of h1)
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-to, -from] : [from, to];
    lowWall(M, C, a, b, d0, d1, terraceBase(ground, s) - 0.5, terraceBase(ground, s) + high);
  }
  // the middle bastion below
  lowWall(M, C, -BASTION.half, BASTION.half, BASTION.d0, BASTION.d1, ground(0, BASTION.d0) - 0.6, bastionHead(ground));
}

function lowWall(M, C, u0, u1, d0, d1, h0, h1) {
  const small = { small: true };
  stone(M, C, front(d0), u0, u1, h0, h1, small);
  stone(M, C, rear(d1), u0, u1, h0, h1, small);
  for (const [u, way] of [[u0, -1], [u1, 1]]) stone(M, C, side(u, way), d0, d1, h0, h1, small);
  M.block(front(d0), u0 - 0.08, u1 + 0.08, h1, h1 + CAP, -(d1 - d0) - 0.08, 0.08, C.cap);
}

// ---- The module -----------------------------------------------------------------------------------------------------

// Building it takes longer than a frame has to spare, so it is built once and the geometry is kept: a tile that is
// loaded again only uploads it again. It is built again if the passage ceiling differs, or the height function or the
// palette is another one. The ground's values are not compared: in one run of the game they are the same every time,
// because the steps and floors lie in the building's own tile, which is loaded whenever this is built.
let kept = null;

function geometryFor(THREE, records, heightAt, palette) {
  const line = tunnelLine(records[0]), ceil = records[0].gaps[0].ceil - SILL;
  if (kept && kept.heightAt === heightAt && kept.palette === palette && Math.abs(kept.ceil - ceil) < 1e-6) return kept.geometry;
  const M = new Mesh3(), C = colours(THREE, palette);
  tower(M, C);
  entrance(M, C);
  links(M, C);
  wings(M, C);
  pavilions(M, C);
  ends(M, C, line, ceil);
  back(M, C);
  roofs(M, C, THREE);
  tunnel(M, C, line, ceil, heightAt);
  grounds(M, C, heightAt);
  kept = { heightAt, palette, ceil, geometry: M.geometry(THREE) };
  return kept.geometry;
}

function build({ THREE, records, heightAt, palette, material }) {
  const mesh = new THREE.Mesh(geometryFor(THREE, records, heightAt, palette), material);
  mesh.matrixAutoUpdate = false; // built in world coordinates
  return mesh;
}

export default { id: 'burruss-hall', name: 'Burruss Hall', osmIds: ['r1074686'], passageClear: TUNNEL.clear, build, collision, surfaces, spawn };
