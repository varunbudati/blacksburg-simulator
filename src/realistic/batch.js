// batch.js (Realistic): the Classic batch with two more values per vertex, the material it is made of and where the door
// is, and the shapes only this look adds. The walls, roofs and parapets are drawn into it by the Classic code, which
// knows nothing of materials, so they are told apart here by their colour and the way they face.
//
// It takes the place of the Classic batch without extending it: this look has many more vertices, and pushing each number
// onto a plain array and copying the arrays over at the end was a large part of the time a tile took.
import * as THREE from 'three';
import { FACADE, NO_STYLE, PLAIN, ROOF } from '../world/batch.js';

export const SHAPE = 4; // vertex kind of every new shape: no windows, never tinted as foundation
const NO_DOOR = -1e4;
const NO_GROUND = -1e4;
const DOOR_REACH = 0.121; // m: a wall this close to the door's plane is the wall the door is in

const sum = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// Room for the vertices of one tile. Positions, normals, aFac and colours may be read back, so they are kept in full
// precision; the rest is only written.
const room = (verts, indices) => ({
  P: new Float64Array(3 * verts), N: new Float64Array(3 * verts), F: new Float64Array(4 * verts),
  C: new Float64Array(3 * verts), S: new Float32Array(4 * verts), M: new Float32Array(3 * verts), D: new Float32Array(4 * verts),
  G: new Float32Array(verts),
  I: new Uint32Array(indices), verts,
});
const ATTRIBUTES = [['position', 'P', 3], ['normal', 'N', 3], ['color', 'C', 3], ['aFac', 'F', 4], ['aStyle', 'S', 4], ['aMat', 'M', 3], ['aDoor', 'D', 4], ['aGround', 'G', 1]];
let spare = null; // the room of the last tile that was finished, for the next one

export class RealBatch {
  constructor() {
    this.a = spare ?? room(16384, 32768);
    spare = null;
    this.n = 0;              // vertices
    this.ni = 0;             // indices
    this.dress = null;
    this.layer = null;       // set while a new shape is drawn: it names its own material
    this.parapetEdges = [];  // the parapet tops of the current building, filled by the Classic code
  }

  // What has been drawn so far, by the names the Classic batch gives it: P N C F S, aMat (layer, windowType, seed) in M,
  // aDoor (u of the door's middle along this wall, NO_DOOR for none, its half width, and how low and how high it reaches
  // above the floor) in D, the height of the ground under a wall's vertex in G, and the indices in I.
  get P() { return this.a.P.subarray(0, 3 * this.n); }
  get N() { return this.a.N.subarray(0, 3 * this.n); }
  get C() { return this.a.C.subarray(0, 3 * this.n); }
  get F() { return this.a.F.subarray(0, 4 * this.n); }
  get M() { return this.a.M.subarray(0, 3 * this.n); }
  get D() { return this.a.D.subarray(0, 4 * this.n); }
  get G() { return this.a.G.subarray(0, this.n); }
  get I() { return this.a.I.subarray(0, this.ni); }
  get empty() { return this.ni === 0; }

  // Starts the next building. The colours in `dress` are recognised by identity, so wall, roof and trim must be three
  // arrays, and the same ones that are handed to addBuilding.
  begin(dress) {
    this.dress = dress;
    this.parapetEdges.length = 0;
  }

  vert(x, y, z, nrm, col, u = 0, v = 0, top = 0, kind = ROOF, style = NO_STYLE) {
    const d = this.dress;
    let layer = this.layer;
    if (layer === null) {
      if (col === d.trim) layer = d.trimLayer;
      else if (nrm[1] < -0.5) { layer = d.trimLayer; col = d.trim; } // a passage ceiling
      else if (col !== d.roof) layer = d.wallLayer;
      else if (nrm[1] > 0.999) { layer = d.flatLayer; col = d.flat; }
      else layer = d.roofLayer;
    }
    const n = this.n;
    if (n === this.a.verts) this.grow(2 * n, this.a.I.length);
    const { P, N, C, F, S, M, D, G } = this.a, i3 = 3 * n, i4 = 4 * n;
    P[i3] = x; P[i3 + 1] = y; P[i3 + 2] = z;
    N[i3] = nrm[0]; N[i3 + 1] = nrm[1]; N[i3 + 2] = nrm[2];
    C[i3] = col[0]; C[i3 + 1] = col[1]; C[i3 + 2] = col[2];
    F[i4] = u; F[i4 + 1] = v; F[i4 + 2] = top; F[i4 + 3] = kind;
    S[i4] = style[0]; S[i4 + 1] = style[1]; S[i4 + 2] = style[2]; S[i4 + 3] = style[3];
    M[i3] = layer; M[i3 + 1] = d.windowType; M[i3 + 2] = d.seed;
    D[i4] = NO_DOOR; D[i4 + 1] = 0; D[i4 + 2] = 0; D[i4 + 3] = 0;
    G[n] = NO_GROUND;
    this.n = n + 1;
    return n;
  }

  grow(verts, indices) {
    const old = this.a, next = room(verts, indices);
    for (const [, key] of ATTRIBUTES) next[key].set(old[key]);
    next.I.set(old.I);
    this.a = next;
  }

  // Wound as the Classic batch winds it: the front looks the way vertex a's normal points.
  tri(a, b, c) {
    const { P, N } = this.a, i = 3 * a, j = 3 * b, k = 3 * c;
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2];
    const vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2];
    const d = (uy * vz - uz * vy) * N[i] + (uz * vx - ux * vz) * N[i + 1] + (ux * vy - uy * vx) * N[i + 2];
    if (d < 0) this.roofTri(a, b, c); else this.index(a, b, c);
  }

  roofTri(a, b, c) { this.index(a, c, b); }

  index(a, b, c) {
    if (this.ni + 3 > this.a.I.length) this.grow(this.a.verts, 2 * this.a.I.length);
    const I = this.a.I;
    I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c;
  }

  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  // A flat four-cornered face of a new shape. Corners go round it, each [x, y, z]; `normal` is the side it is seen from.
  quad3(p0, p1, p2, p3, normal, col, layer) {
    this.layer = layer;
    const a = this.corner(p0, normal, col);
    this.corner(p1, normal, col);
    this.corner(p2, normal, col);
    this.corner(p3, normal, col);
    this.layer = null;
    this.quad(a, a + 1, a + 2, a + 3);
  }

  corner(p, normal, col) { return this.vert(p[0], p[1], p[2], normal, col, 0, 0, 0, SHAPE, NO_STYLE); }

  // A box with one corner at `origin` and the edges `along` (the wall), `up` and `out` (away from the wall) from there.
  // `skip` is a string naming the faces left out: 'left' (at the origin's end of `along`), 'right', 'bottom', 'top',
  // 'back' (the side toward the wall) and 'front', for example 'back bottom'.
  box(origin, along, up, out, col, layer, skip = '') {
    // toward is `way` (1 or -1) times the edge t
    const face = (name, corner, e1, e2, t, way) => {
      if (skip.includes(name)) return;
      let x = e1[1] * e2[2] - e1[2] * e2[1], y = e1[2] * e2[0] - e1[0] * e2[2], z = e1[0] * e2[1] - e1[1] * e2[0];
      const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      x *= k; y *= k; z *= k;
      if (way * (x * t[0] + y * t[1] + z * t[2]) < 0) { x = -x; y = -y; z = -z; }
      const p1 = sum(corner, e1);
      this.quad3(corner, p1, sum(p1, e2), sum(corner, e2), [x, y, z], col, layer);
    };
    face('left', origin, up, out, along, -1);
    face('right', sum(origin, along), up, out, along, 1);
    face('bottom', origin, along, out, up, -1);
    face('top', sum(origin, up), along, out, up, 1);
    face('back', origin, along, up, out, -1);
    face('front', sum(origin, out), along, up, out, 1);
  }

  // Tells the wall that holds the door where it is, so that no window is drawn over it. (x, z) is the door's middle on
  // the wall, (nx, nz) the way it faces, `half` half its width, and `low` and `high` how much of the wall's height it
  // takes, from the floor. Only vertices from `fromVertex` on are looked at: those of one building.
  setDoor(fromVertex, { x, z, nx, nz, half, low, high }) {
    const { P, N, F, D } = this.a;
    for (let i = fromVertex; i < this.n; i++) {
      if (F[4 * i + 3] !== FACADE || N[3 * i] * nx + N[3 * i + 2] * nz < 0.999) continue;
      const dx = x - P[3 * i], dz = z - P[3 * i + 2];
      if (Math.abs(dx * nx + dz * nz) > DOOR_REACH) continue;
      D[4 * i] = F[4 * i] + dz * nx - dx * nz; // u runs toward (-nz, nx)
      D[4 * i + 1] = half;
      D[4 * i + 2] = low;
      D[4 * i + 3] = high;
    }
  }

  // Gives the wall vertices from `fromVertex` on the height of the ground under them, so that a wall is shaded where it
  // meets the ground, however far that is below the floor.
  setGround(fromVertex, heightAt) {
    const { P, F, G } = this.a;
    for (let i = fromVertex; i < this.n; i++) {
      const kind = F[4 * i + 3];
      if (kind === FACADE || kind === PLAIN) G[i] = heightAt(P[3 * i], P[3 * i + 2]);
    }
  }

  // The mesh holds copies, so the room can be used again once release() is called.
  mesh(material) {
    const g = new THREE.BufferGeometry();
    for (const [name, key, size] of ATTRIBUTES) g.setAttribute(name, new THREE.Float32BufferAttribute(this.a[key].subarray(0, size * this.n), size));
    g.setIndex(new THREE.Uint32BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false; // never moves: it is built in world coordinates
    return m;
  }

  // Ends this batch: the next one writes over what it holds.
  release() {
    spare = this.a;
    this.a = null;
  }
}
