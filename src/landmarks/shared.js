// shared.js: what the hand-built models have in common: a frame of their own turned into world metres, a mesh built of
// flat polygons in that frame, faces to draw on, and coursed stonework.
//
// A frame is { ox, oz, cos, sin, y0 }. Its points are [u, h, d]: u along the building, h above y0, and d back into it,
// with the world at x = ox + cos * u - sin * d and z = oz - sin * u - cos * d.

export const lerp = (a, b, t) => a + (b - a) * t;

const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

// Says what a colour is the colour of. The Realistic look reads it: `mat` names a surface of realistic/surfaces.js, and
// the colour's lightness beside `ref`'s, the lead colour of that surface, says how much lighter or darker than the
// surface this one is. Classic reads neither. A clone keeps both.
export const surface = (colour, mat, ref = colour) => tag(colour, mat, lum(ref));
const tag = (colour, mat, ref) => Object.assign(colour, { mat, ref, clone: tagged });
function tagged() { return tag(new this.constructor().copy(this), this.mat, this.ref); }

// Tags the colours of a model, given as { mat: [role, ...] }; a role is one colour or a list of them, and the first
// colour of each surface is its lead.
export function surfaces(C, table) {
  for (const [mat, roles] of Object.entries(table)) {
    const all = roles.flatMap(role => C[role]);
    for (const colour of all) surface(colour, mat, all[0]);
  }
  return C;
}

// The uv of the flags and panes of the Realistic look, one [x, y, width, height] in metres per point: where the point
// lies in its flag or pane. quadUv takes the four corners of a flag in order, however it is turned; boxUv measures any
// shape given as [x, y] points in its own box.
export function quadUv([a, b, c, d]) {
  const long = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const w = (long(a, b) + long(d, c)) / 2, h = (long(b, c) + long(a, d)) / 2;
  return [[0, 0, w, h], [w, 0, w, h], [w, h, w, h], [0, h, w, h]];
}
export function boxUv(points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  return points.map(([x, y]) => [x - x0, y - y0, w, h]);
}

// Waist high: the camera looks over it, from above its `top` (world y). With `from`, only a camera whose player stands at
// that height or higher does: seen from further below, the wall is a wall.
export const low = (ring, top, from) => Object.assign(ring, from === undefined ? { low: true, top } : { low: true, top, from });

// A flat surface to draw on: s runs along it, h up, p out of it.
export const face = (u, d, du, dd, nu, nd) => ({
  at: (s, h, p = 0) => [u + du * s + nu * p, h, d + dd * s + nd * p],
  out: [nu, 0, nd], along: [du, 0, dd],
});
export const front = d => face(0, d, 1, 0, 0, -1);        // faces toward -d; s is u
export const rear = d => face(0, d, 1, 0, 0, 1);          // faces toward +d; s is u
export const side = (u, way) => face(u, 0, 0, 1, way, 0); // faces along u; s is d
// An edge of the outline, walked with the building on its right; s runs from a.
export function edge([au, ad], [bu, bd]) {
  const L = Math.hypot(bu - au, bd - ad), du = (bu - au) / L, dd = (bd - ad) / L;
  return { ...face(au, ad, du, dd, -dd, du), length: L };
}

// 0..1 from three whole numbers, the same on every run.
export function hash(a, b, c) {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// With a `dress` (the Realistic look's, realistic/dress.js) the mesh also says what each vertex is made of: its colour is
// then the surface's own tint, as much lighter or darker as the colour asked for, and it gets two more attributes.
export class Mesh3 {
  constructor({ ox, oz, cos, sin, y0 }, dress = null) {
    this.frame = { ox, oz, cos, sin, y0 };
    this.dress = dress;
    this.mat = null;                  // the surface every polygon takes, inside as()
    this.P = []; this.N = []; this.C = []; this.I = []; this.n = 0;
    this.F = []; this.M = [];         // aFac and aMat
  }
  // Every polygon drawn inside fn() is of the surface `mat`, whatever its colour says. With no `mat`, nothing changes.
  as(mat, fn) {
    const before = this.mat;
    if (mat) this.mat = mat;
    try { fn(); } finally { this.mat = before; }
  }
  // The colour and the two attributes of a dressed vertex. Without `uv`, aFac is [datum, turn, course, length].
  clothe(col, uv, turn) {
    const m = this.dress.vertex(this.mat ?? col.mat);
    if (m.rgb) {
      const k = col.ref ? lum(col) / col.ref : 1, f = Math.min(1.4, Math.max(0.4, 1 + m.contrast * (k - 1)));
      this.C.push(m.rgb[0] * f, m.rgb[1] * f, m.rgb[2] * f);
    } else this.C.push(col.r, col.g, col.b);
    this.M.push(m.layer, m.finish, m.scale);
    if (uv) this.F.push(...uv); else this.F.push(m.datum, turn, m.course, m.length);
  }
  vertex(q, nrm, col, uv, turn = 0) {
    const [u, h, d] = q, { ox, oz, cos, sin, y0 } = this.frame;
    this.P.push(ox + cos * u - sin * d, y0 + h, oz - sin * u - cos * d);
    this.N.push(cos * nrm[0] - sin * nrm[2], nrm[1], -sin * nrm[0] - cos * nrm[2]);
    if (this.dress) this.clothe(col, uv, turn); else this.C.push(col.r, col.g, col.b);
    return this.n++;
  }
  // A convex polygon of [u, h, d] points, seen from `out`. `lit` is the normal used for light, when it is not `out`.
  // `uv` is for the flags and panes of the Realistic look, one per point; Classic ignores it.
  poly(points, out, col, lit, uv) {
    const P = this.P, { cos, sin } = this.frame;
    // A wall lit as though it faced another way (in the tunnel, as a ceiling) still has its stone laid on it as a wall:
    // the shader, which sees only the normal for light, is told where it really faces, as 10 plus the heading.
    let turn = 0;
    if (this.dress && lit && !uv && Math.abs(out[1]) < 0.99 * Math.hypot(...out)
      && lit[0] * out[0] + lit[1] * out[1] + lit[2] * out[2] < 0.5 * Math.hypot(...lit) * Math.hypot(...out)) {
      turn = 10 + Math.atan2(-sin * out[0] - cos * out[2], cos * out[0] - sin * out[2]);
    }
    const ids = points.map((q, i) => this.vertex(q, lit || out, col, uv?.[i], turn));
    // the winding is taken from the true facing, whatever order the points came in
    const fu = cos * out[0] - sin * out[2], fz = -sin * out[0] - cos * out[2];
    for (let i = 1; i + 1 < ids.length; i++) {
      const a = 3 * ids[0], b = 3 * ids[i], c = 3 * ids[i + 1];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const facing = (uy * vz - uz * vy) * fu + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * fz;
      if (Math.abs(facing) < 1e-9) continue; // no area
      if (facing > 0) this.I.push(ids[0], ids[i], ids[i + 1]); else this.I.push(ids[0], ids[i + 1], ids[i]);
    }
  }
  // A shape on a face, as [s, h] points, p out from it.
  on(f, points, p, col, uv) { this.poly(points.map(([s, h]) => f.at(s, h, p)), f.out, col, undefined, uv); }
  rect(f, s0, s1, h0, h1, p, col, uv) {
    if (s1 - s0 > 0.01 && h1 - h0 > 0.01) this.on(f, [[s0, h0], [s1, h0], [s1, h1], [s0, h1]], p, col, uv);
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
    if (this.dress) {
      g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.F, 4));
      g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.M, 3));
    }
    g.setIndex(new THREE.Uint32BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// The grey Hokie Stone of the campus: pale cool grey, blue-grey, and a scatter of tan and rose blocks, as
// [grey, blue, tan, rose], with the shares a wall seen from the front has of each.
export const HOKIE_MIX = [0.66, 0.2, 0.1, 0.04];
export function hokieStone(THREE, palette) {
  const c = v => new THREE.Color(v);
  // the wall tone lightened with limestone and cooled with sky
  const grey = c(palette.wall).lerp(c(palette.skyMid), 0.22).lerp(c(palette.trim), 0.36).multiplyScalar(1.05);
  return [grey, grey.clone().lerp(c(palette.roof), 0.16), c(palette.wallAlt).lerp(grey, 0.6), c(palette.wallRose).lerp(grey, 0.65)];
}

// Which of `count` tones block i of course j takes, by the shares in `mix`; the last takes what is left.
export function blockTone(i, j, key, mix, count) {
  let t = hash(j, i, key + 11), k = 0;
  while (k < count - 1 && t >= mix[k]) t -= mix[k++];
  return k;
}

// Squared blocks in courses over a face from s0 to s1 and h0 to h1. `course` is the height of a course, `length` the
// usual length of a block, `tone(k, shade)` the colour of a block: k is picked by the shares in `mix`, and `shade`
// (0..1) says how light this block is. In the Realistic look the material draws the blocks: the face is one quad in the
// mean tone, of the surface `mat` when that is given.
export function coursed(M, f, s0, s1, h0, h1, { course, length, mix = [1], tone, mat }) {
  if (s1 - s0 < 0.02 || h1 - h0 < 0.02) return;
  if (M.dress) return M.as(mat, () => M.rect(f, s0, s1, h0, h1, 0, tone(0, 0.5)));
  const key = Math.round((f.at(0, 0)[0] + 2 * f.at(0, 0)[2] + 3 * f.out[0] + 5 * f.out[2]) * 7);
  const n = Math.max(1, Math.round((h1 - h0) / course));
  for (let j = 0; j < n; j++) {
    const a = lerp(h0, h1, j / n), b = lerp(h0, h1, (j + 1) / n);
    let s = s0, i = 0;
    while (s < s1 - 0.01) {
      let next = s + length * (0.6 + 0.8 * hash(i, j, key));
      if (s1 - next < 0.5) next = s1;
      M.rect(f, s, next, a, b, 0, tone(blockTone(i, j, key, mix, mix.length), hash(i + 3, j, key)));
      s = next; i++;
    }
  }
}
