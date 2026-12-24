// Adapted from the Campus toolkit's buildings.js (MIT licence, Copyright (c) 2026 Stanford Simulator contributors; see
// CREDITS.md): the wall and cap builders and the per-vertex facade data (aFac, aStyle) come from there.
//
// batch.js: the triangles of many buildings collected into one indexed mesh, and the two shapes they are mostly made of,
// upright wall panels and flat caps. Used by buildings.js and roofs.js.
import * as THREE from 'three';

// Vertex kinds in aFac.w: 0 roof or ceiling (no facade detail), 1 facade wall, 2 plain wall (base course only), 3 facade
// wall that starts on a roof (no base course).
export const ROOF = 0, FACADE = 1, PLAIN = 2, UPPER = 3;
export const NO_STYLE = [3.6, 0, 1, 0];

export const rgb = (c, k = 1) => { const o = new THREE.Color(c); return [o.r * k, o.g * k, o.b * k]; };

// Indexed triangles with per-vertex position, normal, colour, aFac (u along the wall, v above the pad, wall top above
// the pad, kind) and aStyle (floor height, window width, bay width, span of whole bays).
export class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.F = []; this.S = []; this.I = []; this.n = 0; }
  vert(x, y, z, nrm, col, u = 0, v = 0, top = 0, kind = ROOF, style = NO_STYLE) {
    this.P.push(x, y, z); this.N.push(nrm[0], nrm[1], nrm[2]); this.C.push(col[0], col[1], col[2]);
    this.F.push(u, v, top, kind); this.S.push(style[0], style[1], style[2], style[3]);
    return this.n++;
  }
  // The triangle is wound so that its front face looks the way vertex a's normal points, whatever order it is given in.
  tri(a, b, c) {
    const P = this.P, N = this.N, i = 3 * a, j = 3 * b, k = 3 * c;
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2];
    const vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2];
    const d = (uy * vz - uz * vy) * N[i] + (uz * vx - ux * vz) * N[i + 1] + (ux * vy - uy * vx) * N[i + 2];
    if (d < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  // A triangle whose corners go clockwise on a north-up map, as a roof face's do: front side up.
  roofTri(a, b, c) { this.I.push(a, c, b); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  get empty() { return this.I.length === 0; }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.F, 4));
    g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.S, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false; // never moves: it is built in world coordinates
    return m;
  }
}

// An upright panel from (x0, z0) to (x1, z1) whose lower and upper edges may slope: heights a0 to b0 at the start, a1 to
// b1 at the end. It faces to the left of the direction of travel on a north-up map. An end of no height gives a
// triangle. style is the vertex's aStyle, u0 and u1 where the ends are along the run of windows, v0 the height the
// facade is measured from, t0 and t1 the facade's top at the two ends.
export function panel(B, x0, z0, x1, z1, a0, a1, b0, b1, col, kind, style, u0, u1, v0, t0, t1) {
  const L = Math.hypot(x1 - x0, z1 - z0), h0 = b0 - a0 > 0.002, h1 = b1 - a1 > 0.002;
  if (L < 0.05 || (!h0 && !h1)) return;
  const nrm = [(z1 - z0) / L, 0, -(x1 - x0) / L];
  const p = B.vert(x0, a0, z0, nrm, col, u0, a0 - v0, t0 - v0, kind, style);
  const q = B.vert(x1, a1, z1, nrm, col, u1, a1 - v0, t1 - v0, kind, style);
  const r = h1 ? B.vert(x1, b1, z1, nrm, col, u1, b1 - v0, t1 - v0, kind, style) : null;
  const s = h0 ? B.vert(x0, b0, z0, nrm, col, u0, b0 - v0, t0 - v0, kind, style) : null;
  if (r !== null && s !== null) B.quad(p, q, r, s);
  else B.tri(p, q, r ?? s);
}

// Where the windows of a run of wall L metres long go: the style with the span of its whole bays, and the u of its start.
// Bays are centred on the run, so a corner never cuts a window in half.
export function bays(style, L) {
  const bay = style[2], count = Math.max(0, Math.floor((L - 1) / bay));
  return { style: [style[0], style[1], bay, count * bay], u: -(L - count * bay) / 2 };
}

// A vertical wall piece from (x0, z0) to (x1, z1), between heights ya and yb. The face points to the left of the
// direction of travel on a north-up map, which is away from the solid for an outer ring and into the hole for a hole.
export function wall(B, x0, z0, x1, z1, ya, yb, base, top, col, kind, style) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  if (L < 0.05 || yb - ya < 0.01) return;
  const { style: st, u } = bays(style, L);
  panel(B, x0, z0, x1, z1, ya, ya, yb, yb, col, kind, st, u, u + L, base, top, top);
}

// Flat cap over rings (outer first) at height y, facing up.
export function cap(B, rings, y, col, nrm = [0, 1, 0]) {
  const V = THREE.Vector2, pts = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new V(r[i], r[i + 1])); return o; };
  const contour = pts(rings[0]), holes = rings.slice(1).map(pts), all = [contour, ...holes].flat();
  const at = all.map(p => B.vert(p.x, y, p.y, nrm, col));
  for (const f of THREE.ShapeUtils.triangulateShape(contour, holes)) B.tri(at[f[0]], at[f[1]], at[f[2]]);
}
