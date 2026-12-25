// street-lamps.js: the lamps on the downtown pavements (where: shared/lamp-posts.js): a black post on a broad foot, an
// acorn globe under a ribbed cap. It is always day, so the globe is pale and nothing glows. A layer of the streamer says
// which tiles are there; the lamps of all of them are one InstancedMesh a level of detail. Under a look with shadows a
// third, seen by the sun only, casts them.
import * as THREE from 'three';
import { builder, solid } from './street-signs.js';
import { LAMPS, LAMP } from '../shared/lamp-posts.js';
import { tileKey, tileOf } from '../shared/tilegrid.js';

export const VIEW = {
  near: 40,           // m: closer than this the whole lamp is drawn
  far: 250,           // m: further than this none
  shade: 80,          // m: as far as a lamp is in the sun's picture
  triangles: 10_000,  // and never more than this, shadows and all, the nearest first
};
const MOVED = 2;      // m the eye moves before the lamps are chosen again
const SUN = 1;        // the layer that the sun's camera alone sees (realistic/shadow.js)
const LIFT = 0.6;     // how far a frosted globe's normals lean up: light passes through it, so no side of it is dark

// A surface turned about the upright through 0: `profile` is [radius, height] from the bottom up. `rib` draws every
// other corner in and lights each face flat, as the ribs of the cap; `lift` leans the normals up.
function lathe(B, profile, sides, role, { rib = 0, lift = 0 } = {}) {
  const corner = ([r, y], i) => {
    const t = (i / sides) * Math.PI * 2, k = r * (i % 2 ? 1 - rib : 1);
    return [k * Math.cos(t), y, k * Math.sin(t)];
  };
  const unit = (v) => { const L = Math.hypot(...v) || 1; return v.map((c) => c / L); };
  for (let j = 1; j < profile.length; j++) {
    const a = profile[j - 1], b = profile[j], dr = b[0] - a[0], dy = b[1] - a[1];
    for (let i = 0; i < sides; i++) {
      const out = (t) => {
        const [nx, ny, nz] = unit([dy * Math.cos(t), -dr, dy * Math.sin(t)]);
        return unit([nx, ny + lift, nz]);
      };
      const turn = (k) => (k / sides) * Math.PI * 2;
      let na = out(turn(i)), nb = out(turn(i + 1));
      const p = corner(a, i), q = corner(a, i + 1), r = corner(b, i + 1), s = corner(b, i);
      if (rib) {
        const [u, v] = a[0] > b[0] ? [q, s] : [r, p]; // two sides of the face, from whichever end is wider
        const w = a[0] > b[0] ? p : s;
        const e = u.map((c, k) => c - w[k]), f = v.map((c, k) => c - w[k]);
        let n = unit([e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]);
        if (n[0] * na[0] + n[1] * na[1] + n[2] * na[2] < 0) n = n.map((c) => -c);
        na = nb = n;
      }
      if (a[0]) B.tri(p, q, r, na, role, nb, nb);
      if (b[0]) B.tri(p, r, s, na, role, nb, na);
    }
  }
}

// near: the lamp. far: a simple one. shade: what casts its shadow, a little inside the near one so that the lamp does
// not stand in its own.
export function lampShapes(palette) {
  const make = (fn) => { const B = builder(palette); fn(B); return B.geometry(); };
  const post = 'lampPost', globe = 'lampGlobe', cap = 'lampCap';
  const simple = (k) => make((B) => {
    lathe(B, [[0.21 * k, -0.3], [0.09 * k, 0.45]], 5, post);
    lathe(B, [[0.075 * k, 0.45], [0.062 * k, 3.36]], 4, post);
    lathe(B, [[0.12 * k, 3.35], [0.19 * k, 3.46], [0.22 * k, 3.68]], 6, globe, { lift: LIFT });
    lathe(B, [[0.22 * k, 3.68], [0, LAMP.height]], 6, cap);
  });
  return {
    near: make((B) => {
      lathe(B, [[0.23, -0.3], [0.23, 0.14], [0.18, 0.2], [0.11, 0.31], [0.06, 0.57]], 10, post); // the stepped foot
      lathe(B, [[0.075, 0.54], [0.057, 3.12]], 8, post);                                          // the post
      lathe(B, [[0.046, 3.12], [0.084, 3.16], [0.06, 3.2], [0.128, 3.37]], 8, post);              // collar and cup
      lathe(B, [[0.12, 3.35], [0.19, 3.46], [0.22, 3.61], [0.212, 3.7]], 12, globe, { lift: LIFT });
      lathe(B, [[0.208, 3.695], [0.228, 3.73], [0.165, 3.84], [0.072, 3.915], [0.028, 3.93]], 12, cap, { rib: 0.1 });
      lathe(B, [[0.014, 3.92], [0.036, 3.955], [0, LAMP.height]], 6, post);                       // finial
    }),
    far: simple(1),
    shade: simple(0.8),
  };
}

// lamps: [x, z, ...] in metres. ground(x, z): the height of what is walked on there. makeMaterial: the look's factory,
// as buildVehicle takes it (nothing in Classic). Put `object` in the scene, give `layer` to the streamer, and call
// update(x, z) with where the picture is taken from before each one.
export function createStreetLamps({ lamps = LAMPS, palette, ground, makeMaterial, cap = VIEW.triangles }) {
  const byTile = new Map(); // tile key -> [[x, z], ...]
  for (let i = 0; i + 1 < lamps.length; i += 2) {
    const key = tileKey(...tileOf(lamps[i], lamps[i + 1]));
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key).push([lamps[i], lamps[i + 1]]);
  }

  const shapes = lampShapes(palette);
  const material = solid(makeMaterial);
  const object = new THREE.Group();
  object.name = 'street-lamps';
  const meshOf = (name, geometry) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(lamps.length / 2, 1));
    mesh.name = `lamps-${name}`;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    object.add(mesh);
    return mesh;
  };
  const near = meshOf('near', shapes.near), far = meshOf('far', shapes.far);
  const sun = makeMaterial ? meshOf('shade', shapes.shade) : null;
  if (sun) { sun.layers.set(SUN); sun.userData.cast = true; }
  const cost = (mesh) => mesh.geometry.attributes.position.count / 3;

  const tiles = new Set(); // the groups of the tiles with lamps that have been built and not yet disposed of
  const matrix = new THREE.Matrix4();
  let ready = 0, shown = 0, triangles = 0, atX = Infinity, atZ = Infinity;

  const put = (mesh, x, y, z) => mesh.setMatrixAt(mesh.count++, matrix.makeTranslation(x, y, z));

  function choose(x, z) {
    atX = x; atZ = z;
    const found = [];
    for (const group of tiles) {
      if (!group.parent?.parent) continue; // built, but its tile is not in the scene yet
      for (const [lx, lz] of byTile.get(group.userData.key)) {
        const d = Math.hypot(lx - x, lz - z);
        if (d < VIEW.far) found.push([d, lx, lz]);
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    for (const mesh of object.children) mesh.count = 0;
    shown = 0; triangles = 0;
    for (const [d, lx, lz] of found) {
      const level = d < VIEW.near ? near : far, shade = sun && d < VIEW.shade ? sun : null;
      const more = cost(level) + (shade ? cost(shade) : 0);
      if (triangles + more > cap) break;
      triangles += more;
      shown++;
      const y = ground(lx, lz);
      put(level, lx, y, lz);
      if (shade) put(shade, lx, y, lz);
    }
    for (const mesh of object.children) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere(); // so that lamps behind the eye cost nothing
    }
  }

  return {
    object,
    layer: {
      name: 'lamps',
      build(data) {
        const group = new THREE.Group();
        group.userData.key = data.key;
        if (byTile.has(data.key)) { tiles.add(group); atX = Infinity; }
        return group;
      },
      dispose(group) { if (tiles.delete(group)) atX = Infinity; },
    },
    update(x, z) {
      let now = 0;
      for (const group of tiles) if (group.parent?.parent) now++;
      if (now !== ready || Math.hypot(x - atX, z - atZ) > MOVED) { ready = now; choose(x, z); }
    },
    shown: () => shown,
    shownTriangles: () => triangles,
    dispose() {
      for (const mesh of object.children) { mesh.geometry.dispose(); mesh.dispose(); }
      material.dispose();
    },
  };
}
