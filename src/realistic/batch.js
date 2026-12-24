// batch.js (Realistic): the Classic batch with two more values per vertex, the material it is made of and where the door
// is, and the shapes only this look adds. The walls, roofs and parapets are drawn into it by the Classic code, which
// knows nothing of materials, so they are told apart here by their colour and the way they face.
import * as THREE from 'three';
import { Batch, FACADE, NO_STYLE } from '../world/batch.js';

export const SHAPE = 4; // vertex kind of every new shape: no windows, never tinted as foundation
const NO_DOOR = -1e4;
const DOOR_REACH = 0.121; // m: a wall this close to the door's plane is the wall the door is in

const sum = (...v) => v.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
const less = a => [-a[0], -a[1], -a[2]];

export class RealBatch extends Batch {
  constructor() {
    super();
    this.M = [];             // aMat: layer, windowType, seed
    this.D = [];             // aDoor: u of the door's middle along this wall (NO_DOOR for none), its half width
    this.dress = null;
    this.layer = null;       // set while a new shape is drawn: it names its own material
    this.parapetEdges = [];  // the parapet tops of the current building, filled by the Classic code
  }

  // Starts the next building. The colours in `dress` are recognised by identity, so wall, roof and trim must be three
  // arrays, and the same ones that are handed to addBuilding.
  begin(dress) {
    this.dress = dress;
    this.parapetEdges.length = 0;
  }

  vert(x, y, z, nrm, col, u, v, top, kind, style) {
    const d = this.dress;
    let layer = this.layer;
    if (layer === null) {
      if (col === d.trim) layer = d.trimLayer;
      else if (nrm[1] < -0.5) { layer = d.trimLayer; col = d.trim; } // a passage ceiling
      else if (col !== d.roof) layer = d.wallLayer;
      else if (nrm[1] > 0.999) { layer = d.flatLayer; col = d.flat; }
      else layer = d.roofLayer;
    }
    this.M.push(layer, d.windowType, d.seed);
    this.D.push(NO_DOOR, 0);
    return super.vert(x, y, z, nrm, col, u, v, top, kind, style);
  }

  // A flat four-cornered face of a new shape. Corners go round it, each [x, y, z]; `normal` is the side it is seen from.
  quad3(p0, p1, p2, p3, normal, col, layer) {
    this.layer = layer;
    const [a, b, c, d] = [p0, p1, p2, p3].map(p => this.vert(p[0], p[1], p[2], normal, col, 0, 0, 0, SHAPE, NO_STYLE));
    this.layer = null;
    this.quad(a, b, c, d);
  }

  // A box with one corner at `origin` and the edges `along` (the wall), `up` and `out` (away from the wall) from there.
  // `skip` is a string naming the faces left out: 'left' (at the origin's end of `along`), 'right', 'bottom', 'top',
  // 'back' (the side toward the wall) and 'front', for example 'back bottom'.
  box(origin, along, up, out, col, layer, skip = '') {
    const face = (name, corner, e1, e2, toward) => {
      if (skip.includes(name)) return;
      const n = new THREE.Vector3(...e1).cross(new THREE.Vector3(...e2)).normalize();
      if (n.dot(new THREE.Vector3(...toward)) < 0) n.negate();
      this.quad3(corner, sum(corner, e1), sum(corner, e1, e2), sum(corner, e2), n.toArray(), col, layer);
    };
    face('left', origin, up, out, less(along));
    face('right', sum(origin, along), up, out, along);
    face('bottom', origin, along, out, less(up));
    face('top', sum(origin, up), along, out, up);
    face('back', origin, along, up, less(out));
    face('front', sum(origin, out), along, up, out);
  }

  // Tells the wall that holds the door where it is, so that no window is drawn over it. (x, z) is the door's middle on
  // the wall, (nx, nz) the way it faces and `half` half its width. Only vertices from `fromVertex` on are looked at:
  // those of one building.
  setDoor(fromVertex, { x, z, nx, nz, half }) {
    const { P, N, F, D } = this;
    for (let i = fromVertex; i < this.n; i++) {
      if (F[4 * i + 3] !== FACADE || N[3 * i] * nx + N[3 * i + 2] * nz < 0.999) continue;
      const dx = x - P[3 * i], dz = z - P[3 * i + 2];
      if (Math.abs(dx * nx + dz * nz) > DOOR_REACH) continue;
      D[2 * i] = F[4 * i] + dz * nx - dx * nz; // u runs toward (-nz, nx)
      D[2 * i + 1] = half;
    }
  }

  mesh(material) {
    const m = super.mesh(material);
    m.geometry.setAttribute('aMat', new THREE.Float32BufferAttribute(this.M, 3));
    m.geometry.setAttribute('aDoor', new THREE.Float32BufferAttribute(this.D, 2));
    return m;
  }
}
