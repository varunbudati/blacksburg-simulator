// terrain.js: the ground meshes. A near mesh is 64 x 64 cells at 4 m from a tile's own heights; a far mesh is 16 x 16
// cells at 16 m from the coarse grid. Both use the index order of the shared height function (a, c, b, c, d, b), so the
// surface matches latticeHeight exactly. Each has a 3 m skirt on all four edges, which hides the hairline between a
// near tile and its far neighbour. On a side that is the edge of the baked area the skirt reaches down to the floor
// disc, so there is no empty space past the edge. Colours come from the active style's palette.
import * as THREE from 'three';
import { TILE_SIZE, tileOrigin } from '../shared/tilegrid.js';
import { palette, solidMaterial, paint } from './look.js';

const SKIRT = 3;           // metres
const DISC_DEPTH = 8;      // the floor disc sits this far below the lowest ground
const DISC_RADIUS = 8000;

let material = null;
export const terrainMaterial = () => (material ||= solidMaterial());

export const floorY = store => store.lowestY - DISC_DEPTH;

// One grid of (cells + 1)^2 vertices over a 256 m square. `heightOf(x, z)` gives the ground; `normalStep` is the sample
// spacing for normals, taken one cell beyond each edge so lighting has no seam between tiles.
function buildGrid(store, tx, tz, cells, heightOf) {
  const step = TILE_SIZE / cells, n = cells + 1;
  const [ox, oz] = tileOrigin(tx, tz);
  const r = store.manifest.tileRange;
  const edge = [tz === r.tz0, tx === r.tx1, tz === r.tz1, tx === r.tx0]; // north, east, south, west: edge of the area
  const floor = floorY(store);

  const skirtCount = 4 * n;
  const total = n * n + skirtCount;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = ox + i * step, z = oz + j * step, k = (j * n + i) * 3;
      const y = heightOf(x, z);
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      const nx = heightOf(x - step, z) - heightOf(x + step, z);
      const nz = heightOf(x, z - step) - heightOf(x, z + step);
      const len = Math.hypot(nx, 2 * step, nz);
      nor[k] = nx / len; nor[k + 1] = 2 * step / len; nor[k + 2] = nz / len;
    }
  }

  // Border vertices in clockwise order seen from above, side by side: north (west to east), east (north to south),
  // south (east to west), west (south to north). Side s owns skirt vertices starting at n * n + s * n.
  const index = new Uint32Array(cells * cells * 6 + 4 * cells * 6);
  let w = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      index[w++] = a; index[w++] = c; index[w++] = b; index[w++] = c; index[w++] = d; index[w++] = b;
    }
  }
  const border = (side, m) => {
    switch (side) {
      case 0: return m;                       // (m, 0)
      case 1: return m * n + (n - 1);         // (n - 1, m)
      case 2: return (n - 1) * n + (n - 1 - m);
      default: return (n - 1 - m) * n;
    }
  };
  for (let side = 0; side < 4; side++) {
    const first = n * n + side * n;
    for (let m = 0; m < n; m++) {
      const p = border(side, m) * 3, q = (first + m) * 3;
      pos[q] = pos[p]; pos[q + 2] = pos[p + 2];
      pos[q + 1] = edge[side] ? floor : pos[p + 1] - SKIRT;
      nor[q] = nor[p]; nor[q + 1] = nor[p + 1]; nor[q + 2] = nor[p + 2];
    }
    for (let m = 0; m < cells; m++) {
      const p0 = border(side, m), p1 = border(side, m + 1), q0 = first + m, q1 = first + m + 1;
      index[w++] = p0; index[w++] = p1; index[w++] = q0; index[w++] = p1; index[w++] = q1; index[w++] = q0;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  paint(geo, palette.grass);
  const mesh = new THREE.Mesh(geo, terrainMaterial());
  mesh.frustumCulled = false; // tiles are big and always near; one cull test per mesh is not worth a wrong cull
  return mesh;
}

// Full detail: the tile's own 4 m heights (it must already be in the store).
export function buildNearTerrain(tileData, store) {
  return buildGrid(store, tileData.tx, tileData.tz, 64, store.heightAt);
}

// Coarse: the 16 m grid only.
export function buildFarTerrain(store, tx, tz) {
  return buildGrid(store, tx, tz, 16, store.farHeightAt);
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
});
