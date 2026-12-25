// trees.js: the trees of a streamed tile, from the tile JSON's `t` list (mapped OpenStreetMap trees and the trees the
// bake scattered through wooded areas). One InstancedMesh per tree shape per tile, two shapes: a broadleaf (a trunk and a
// low-poly ball of leaves) and a conifer (a trunk and three stacked cones). Each tree stands on the same ground height
// the terrain uses. Size, turn and colour vary by a hash of the tree's position, so a tile looks the same every time.
//
// All colours come from the active style's palette by role: trunk, needle, and the lists leaf and leafWarm. A trunk and
// its crown share one mesh. The shared material multiplies the instance colour into the vertex colour only where the
// vertex attribute aTint is 1 (look.js), so trunks stay trunk-coloured: crown vertices are white with aTint 1, trunk
// vertices carry the trunk colour with aTint 0.
import * as THREE from 'three';
import { palette, solidMaterial } from './look.js';
import { tileOrigin, tileOf } from '../shared/tilegrid.js';

export const BROADLEAF = 0, CONIFER = 1;
const WARM_SHARE = 0.18; // share of broadleaf trees that are autumn orange or red

// 0..1 from a position in decimetres and a salt (the same integer mix the bake uses for tree heights).
function hash(xdm, zdm, salt) {
  let h = Math.imul(xdm | 0, 374761393) + Math.imul(zdm | 0, 668265263) + Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// -- shapes (1 m tall; the instance matrix scales them) ---------------------------------------------------------------

class Shape {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.tint = []; }
  // One flat triangle; `inside` is a point the face must look away from, so the winding is always outward.
  tri(a, b, c, inside, colour, tint) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mid = [(a[0] + b[0] + c[0]) / 3 - inside[0], (a[1] + b[1] + c[1]) / 3 - inside[1], (a[2] + b[2] + c[2]) / 3 - inside[2]];
    if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0) { [b, c] = [c, b]; n = n.map(q => -q); }
    const len = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) {
      this.pos.push(...p); this.nor.push(n[0] / len, n[1] / len, n[2] / len); this.col.push(colour.r, colour.g, colour.b); this.tint.push(tint);
    }
  }
  // A cone or a prism: rings of `sides` points at y0 (radius r0) and y1 (radius r1); r1 = 0 makes a point.
  frustum(sides, y0, r0, y1, r1, colour, tint) {
    const at = (i, y, r) => [Math.cos((i / sides) * Math.PI * 2) * r, y, Math.sin((i / sides) * Math.PI * 2) * r];
    const inside = [0, (y0 + y1) / 2, 0];
    for (let i = 0; i < sides; i++) {
      const a = at(i, y0, r0), b = at(i + 1, y0, r0), c = at(i, y1, r1), d = at(i + 1, y1, r1);
      this.tri(a, c, b, inside, colour, tint);
      if (r1 > 0) this.tri(b, c, d, inside, colour, tint);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 1));
    return g;
  }
}

const CROWN = { r: 1, g: 1, b: 1 }; // the instance colour supplies the crown colour: white times it

// `light`: for a tree far off, a broadleaf with a plainer trunk and ball.
function buildShape(kind, light = false) {
  const trunk = new THREE.Color(palette.trunk);
  const s = new Shape();
  if (kind === BROADLEAF) {
    s.frustum(light ? 3 : 6, 0, 0.032, 0.5, 0.024, trunk, 0);     // 6 or 12 triangles
    const ball = new THREE.IcosahedronGeometry(1, light ? 0 : 1); // 20 or 80 triangles, not indexed
    const P = ball.attributes.position;
    for (let i = 0; i < P.count; i += 3) {
      const at = k => [P.getX(i + k) * 0.31, 0.66 + P.getY(i + k) * 0.32, P.getZ(i + k) * 0.31];
      s.tri(at(0), at(1), at(2), [0, 0.66, 0], CROWN, 1);
    }
    ball.dispose();
  } else {
    s.frustum(6, 0, 0.03, 0.3, 0.024, trunk, 0);                  // 12 triangles
    s.frustum(8, 0.18, 0.3, 0.56, 0, CROWN, 1);                   // three cones of 8 triangles
    s.frustum(8, 0.40, 0.23, 0.78, 0, CROWN, 1);
    s.frustum(8, 0.62, 0.15, 1.0, 0, CROWN, 1);
  }
  return s.geometry();
}

// The shapes and the material are built once and shared by every tile: tile disposal never touches them.
const shapes = [null, null, null]; // by kind, then the light broadleaf
let material = null;
export function treeGeometry(kind, light = false) {
  const i = light && kind === BROADLEAF ? 2 : kind;
  return shapes[i] || (shapes[i] = buildShape(kind, i === 2));
}
function treeMaterial() {
  return material || (material = solidMaterial());
}

// -- a tile ----------------------------------------------------------------------------------------------------------

const tmpColour = new THREE.Color();
const tmpMatrix = new THREE.Matrix4(), tmpQuat = new THREE.Quaternion(), tmpPos = new THREE.Vector3(), tmpScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function crownColour({ kind, warm, pick, bright }) {
  if (kind === CONIFER) tmpColour.set(palette.needle);
  else {
    const list = warm ? palette.leafWarm : palette.leaf;
    tmpColour.set(list[Math.floor(pick * list.length) % list.length]);
  }
  return tmpColour.multiplyScalar(bright);
}

// Over FULL metres a tree grows in width by only SLIM of what it grows in height: tall ones stand close and are slender.
const FULL = 14, SLIM = 0.5;
const widthAt = h => Math.min(h, FULL) + Math.max(h - FULL, 0) * SLIM;

// What stands at entry i (the index of its first number) of a tile's `t` list, the tile's corner at (ox, oz): its place,
// height h, the width and height it is drawn at, its turn and kind, and three of the rolls that make it itself: how
// bright it is (0.9 to 1.1), and which colour and which shape to pick (each 0 to 1). Every look places trees by this.
export function treePlace(list, i, ox, oz) {
  const xdm = list[i], zdm = list[i + 1], h = list[i + 2], kind = list[i + 3] === CONIFER ? CONIFER : BROADLEAF;
  return {
    x: ox + xdm / 10, z: oz + zdm / 10, h, kind, xdm, zdm,
    wide: widthAt(h) * (kind === CONIFER ? 0.8 + hash(xdm, zdm, 1) * 0.3 : 0.85 + hash(xdm, zdm, 1) * 0.3),
    tall: h * (0.92 + hash(xdm, zdm, 6) * 0.16),
    turn: hash(xdm, zdm, 2) * Math.PI * 2,
    warm: kind === BROADLEAF && hash(xdm, zdm, 3) < WARM_SHARE,
    bright: 0.9 + hash(xdm, zdm, 5) * 0.2,
    pick: hash(xdm, zdm, 4),
    shape: hash(xdm, zdm, 7),
  };
}

// Trees of one tile as a Group of at most two InstancedMeshes. `heightAt(x, z)` is the ground height in world metres.
export function buildTileTrees(tileData, heightAt) {
  const group = new THREE.Group();
  const list = tileData.json?.t;
  if (!list || !list.length) return group;
  const [ox, oz] = tileOrigin(tileData.tx, tileData.tz);
  const byKind = [[], []];
  for (let i = 0; i + 3 < list.length; i += 4) byKind[list[i + 3] === CONIFER ? CONIFER : BROADLEAF].push(i);
  for (const kind of [BROADLEAF, CONIFER]) {
    const idx = byKind[kind];
    if (!idx.length) continue;
    const mesh = new THREE.InstancedMesh(treeGeometry(kind), treeMaterial(), idx.length);
    idx.forEach((i, n) => {
      const t = treePlace(list, i, ox, oz);
      tmpPos.set(t.x, heightAt(t.x, t.z), t.z);
      tmpQuat.setFromAxisAngle(UP, t.turn);
      tmpScale.set(t.wide, t.tall, t.wide);
      mesh.setMatrixAt(n, tmpMatrix.compose(tmpPos, tmpQuat, tmpScale));
      mesh.setColorAt(n, crownColour(t));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (kind === BROADLEAF) group.userData.broadleaves = mesh;
  }
  group.userData.count = (list.length / 4) | 0;
  return group;
}

// How many tiles off the player's a tile's broadleaf trees take the light shape.
const LIGHT_FROM = 2;

// The layer the streamer builds for every tile, fourth after the terrain, the ground paint and the buildings. count()
// is the number of tree instances in the tiles that are built right now (__sim.stats().trees).
//
// follow(x, z), called with the player's position, gives the broadleaf trees of the tiles further off the light shape: a
// wooded part of town would otherwise take a great many triangles for trees a few pixels high. `campus` is the rectangle
// of tiles ({tx0, tz0, tx1, tz1}) whose trees are always whole, as every tree is for a player who stands in it.
export function treesLayer(heightAt, campus = null) {
  let total = 0, at = null; // the player's tile
  const built = new Set();
  const inCampus = (tx, tz) => !!campus && tx >= campus.tx0 && tx <= campus.tx1 && tz >= campus.tz0 && tz <= campus.tz1;
  const shape = group => {
    if (!at) return; // built before the player's tile is known: whole, as it was made
    const { tx, tz, broadleaves } = group.userData;
    const off = !inCampus(tx, tz) && !inCampus(...at) ? Math.max(Math.abs(tx - at[0]), Math.abs(tz - at[1])) : 0;
    // A tile just that far off keeps the shape it has: pacing across a tile edge would swap it at every crossing.
    if (off !== LIGHT_FROM || group.userData.light === undefined) group.userData.light = off >= LIGHT_FROM;
    if (broadleaves) broadleaves.geometry = treeGeometry(BROADLEAF, group.userData.light);
  };
  return {
    name: 'trees',
    build: tileData => {
      const group = buildTileTrees(tileData, heightAt);
      total += group.userData.count || 0;
      Object.assign(group.userData, { tx: tileData.tx, tz: tileData.tz });
      built.add(group);
      shape(group);
      return group;
    },
    follow(x, z) {
      const [tx, tz] = tileOf(x, z);
      if (at && at[0] === tx && at[1] === tz) return;
      at = [tx, tz];
      built.forEach(shape);
    },
    // only the per-tile instance buffers are freed: the shapes and the material are shared by every tile
    dispose: group => {
      built.delete(group);
      total -= group.userData.count || 0;
      group.userData.count = 0;
      for (const c of group.children) if (c.isInstancedMesh) c.dispose();
    },
    count: () => total,
  };
}
