// shared.js: what the hand-built models have in common: a frame of their own turned into world metres, a mesh built of
// flat polygons in that frame, faces to draw on, and coursed stonework.
//
// A frame is { ox, oz, cos, sin, y0 }. Its points are [u, h, d]: u along the building, h above y0, and d back into it,
// with the world at x = ox + cos * u - sin * d and z = oz - sin * u - cos * d.

export const lerp = (a, b, t) => a + (b - a) * t;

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

export class Mesh3 {
  constructor({ ox, oz, cos, sin, y0 }) {
    this.frame = { ox, oz, cos, sin, y0 };
    this.P = []; this.N = []; this.C = []; this.I = []; this.n = 0;
  }
  vertex(q, nrm, col) {
    const [u, h, d] = q, { ox, oz, cos, sin, y0 } = this.frame;
    this.P.push(ox + cos * u - sin * d, y0 + h, oz - sin * u - cos * d);
    this.N.push(cos * nrm[0] - sin * nrm[2], nrm[1], -sin * nrm[0] - cos * nrm[2]);
    this.C.push(col.r, col.g, col.b);
    return this.n++;
  }
  // A convex polygon of [u, h, d] points, seen from `out`. `lit` is the normal used for light, when it is not `out`.
  poly(points, out, col, lit) {
    const ids = points.map(q => this.vertex(q, lit || out, col));
    const P = this.P, { cos, sin } = this.frame;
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
// (0..1) says how light this block is.
export function coursed(M, f, s0, s1, h0, h1, { course, length, mix = [1], tone }) {
  if (s1 - s0 < 0.02 || h1 - h0 < 0.02) return;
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
