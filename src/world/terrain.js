// terrain.js: the ground meshes. A near mesh is 64 x 64 cells at 4 m from a tile's own heights; a far mesh is 16 x 16
// cells at 16 m from the coarse grid. Both use the index order of the shared height function (a, c, b, c, d, b), so the
// surface matches latticeHeight exactly. Each has a 3 m skirt on all four edges, which hides the hairline between a
// near tile and its far neighbour. On a side that is the edge of the baked area the skirt reaches down to the floor
// disc, so there is no empty space past the edge. Colours come from the active style's palette.
import * as THREE from 'three';
import { TILE_SIZE, tileOrigin, tileKey } from '../shared/tilegrid.js';
import { palette, solidMaterial, paint } from './look.js';

const SKIRT = 3;           // metres
const NEAR_N = 65, NEAR_STEP = 4, FAR_STEP = 16;
const DISC_DEPTH = 8;      // the floor disc sits this far below the lowest ground
const DISC_RADIUS = 8000;

let material = null;
export const terrainMaterial = () => (material ||= solidMaterial());

export const floorY = store => store.lowestY - DISC_DEPTH;

// One grid of (cells + 1)^2 vertices over a 256 m square. `sample(i, j)` gives the ground height at grid node (i, j);
// it is also asked for the ring of nodes one cell beyond each edge (i or j of -1 or cells + 1), which only the normals
// use, so lighting has no seam between tiles. mesh.userData.refresh() redoes the normals along the four edges.
function buildGrid(store, tx, tz, cells, sample) {
  const step = TILE_SIZE / cells, n = cells + 1;
  const [ox, oz] = tileOrigin(tx, tz);
  const r = store.manifest.tileRange;
  const edge = [tz === r.tz0, tx === r.tx1, tz === r.tz1, tx === r.tx0]; // north, east, south, west: edge of the area
  const floor = floorY(store);

  const total = n * n + 4 * n;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);

  const setNormal = (i, j) => {
    const nx = sample(i - 1, j) - sample(i + 1, j);
    const nz = sample(i, j - 1) - sample(i, j + 1);
    const len = Math.hypot(nx, 2 * step, nz), k = (j * n + i) * 3;
    nor[k] = nx / len; nor[k + 1] = 2 * step / len; nor[k + 2] = nz / len;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      pos[k] = ox + i * step; pos[k + 1] = sample(i, j); pos[k + 2] = oz + j * step;
      setNormal(i, j);
    }
  }

  // Border vertices in clockwise order seen from above, side by side: north (west to east), east (north to south),
  // south (east to west), west (south to north). Side s owns skirt vertices starting at n * n + s * n.
  const border = (side, m) => {
    switch (side) {
      case 0: return m;                       // (m, 0)
      case 1: return m * n + (n - 1);         // (n - 1, m)
      case 2: return (n - 1) * n + (n - 1 - m);
      default: return (n - 1 - m) * n;
    }
  };
  const index = new Uint32Array(cells * cells * 6 + 4 * cells * 6);
  let w = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      index[w++] = a; index[w++] = c; index[w++] = b; index[w++] = c; index[w++] = d; index[w++] = b;
    }
  }
  const copyNormals = side => {
    const first = n * n + side * n;
    for (let m = 0; m < n; m++) {
      const p = border(side, m) * 3, q = (first + m) * 3;
      nor[q] = nor[p]; nor[q + 1] = nor[p + 1]; nor[q + 2] = nor[p + 2];
    }
  };
  for (let side = 0; side < 4; side++) {
    const first = n * n + side * n;
    for (let m = 0; m < n; m++) {
      const p = border(side, m) * 3, q = (first + m) * 3;
      pos[q] = pos[p]; pos[q + 2] = pos[p + 2];
      pos[q + 1] = edge[side] ? floor : pos[p + 1] - SKIRT;
    }
    copyNormals(side);
    for (let m = 0; m < cells; m++) {
      const p0 = border(side, m), p1 = border(side, m + 1), q0 = first + m, q1 = first + m + 1;
      index[w++] = p0; index[w++] = p1; index[w++] = q0; index[w++] = p1; index[w++] = q1; index[w++] = q0;
    }
  }

  const geo = new THREE.BufferGeometry();
  const normalAttr = new THREE.BufferAttribute(nor, 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', normalAttr);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  paint(geo, palette.grass);
  const mesh = new THREE.Mesh(geo, terrainMaterial());
  mesh.frustumCulled = false; // tiles are big and always near; one cull test per mesh is not worth a wrong cull
  mesh.userData.refresh = () => {
    for (let side = 0; side < 4; side++) {
      for (let m = 0; m < n; m++) { const v = border(side, m); setNormal(v % n, (v / n) | 0); }
      copyNormals(side);
    }
    normalAttr.needsUpdate = true;
  };
  return mesh;
}

// Full detail. Every vertex, including the east and south edges, reads the tile's own 65 x 65 heights, so a tile looks
// the same whatever order its neighbours arrived in. Beyond an edge (normals only) the neighbour's heights are used if
// that tile is loaded, otherwise store.heightAt, which is the coarse surface drawn next to it.
export function buildNearTerrain(tileData, store) {
  const { tx, tz, heights } = tileData, N = NEAR_N, last = N - 1;
  const [ox, oz] = tileOrigin(tx, tz);
  const sample = (i, j) => {
    if (i >= 0 && i < N && j >= 0 && j < N) return heights[j * N + i] / 100;
    const dx = i < 0 ? -1 : i > last ? 1 : 0, dz = j < 0 ? -1 : j > last ? 1 : 0;
    const nb = store.tile(tileKey(tx + dx, tz + dz));
    if (!nb) return store.heightAt(ox + i * NEAR_STEP, oz + j * NEAR_STEP);
    return nb.heights[(j - dz * last) * N + (i - dx * last)] / 100; // the neighbour's node on the same spot
  };
  return buildGrid(store, tx, tz, 64, sample);
}

// Coarse: the 16 m grid only.
export function buildFarTerrain(store, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz);
  return buildGrid(store, tx, tz, 16, (i, j) => store.farHeightAt(ox + i * FAR_STEP, oz + j * FAR_STEP));
}

// A large flat disc in the fog colour below the lowest ground. Skirts on the edge of the area reach down to it.
export function buildFloorDisc(store) {
  const geo = new THREE.CircleGeometry(DISC_RADIUS, 32);
  geo.rotateX(-Math.PI / 2);
  paint(geo, palette.horizon);
  const mesh = new THREE.Mesh(geo, terrainMaterial());
  mesh.position.set((store.worldBounds.minX + store.worldBounds.maxX) / 2, floorY(store), (store.worldBounds.minZ + store.worldBounds.maxZ) / 2);
  mesh.frustumCulled = false;
  return mesh;
}

// The layer the streamer builds for every tile.
export const terrainLayer = store => ({
  name: 'terrain',
  build: tileData => buildNearTerrain(tileData, store),
  dispose: mesh => mesh.geometry.dispose(),
  refresh: mesh => mesh.userData.refresh(),
});
