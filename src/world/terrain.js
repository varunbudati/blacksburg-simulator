// terrain.js: the ground meshes. A near mesh is 64 x 64 cells at 4 m from a tile's own heights; a far mesh is 16 x 16
// cells at 16 m from the coarse grid. Both use the index order of the shared height function (a, c, b, c, d, b), so the
// surface matches latticeHeight exactly. The far meshes are not drawn one by one: far.js merges them into blocks. Each
// has a 3 m skirt on all four edges, which hides the hairline between a near tile and its far neighbour. On a side that
// is the edge of the baked area the skirt reaches down to the floor disc, so there is no empty space past the edge.
// Colours come from the active style's palette: a far mesh is coloured per vertex from the coarse land-cover grid, a
// near mesh takes the tile's painted canvas (ground-paint.js) as a texture.
import * as THREE from 'three';
import { TILE_SIZE, tileOrigin, tileKey } from '../shared/tilegrid.js';
import { palette, solidMaterial, groundMaterial, paint } from './look.js';
import { COVER_KINDS } from './store.js';
import { paintTileGround, BLEED } from './ground-paint.js';
import { quality } from '../quality.js';

const SKIRT = 3;           // metres
const NEAR_N = 65, NEAR_STEP = 4, FAR_STEP = 16;
const DISC_DEPTH = 8;      // the floor disc sits this far below the lowest ground
const DISC_RADIUS = 8000;

let material = null;
export const terrainMaterial = () => (material ||= solidMaterial());
// A look with its own light sets these before the far land is built.
export const setTerrainMaterial = m => { material = m; };
let farColours = null;
export const setFarColours = colours => { farColours = colours; };

export const floorY = store => store.lowestY - DISC_DEPTH;

// One grid of (cells + 1)^2 vertices over a 256 m square. `sample(i, j)` gives the ground height at grid node (i, j);
// it is also asked for the ring of nodes one cell beyond each edge (i or j of -1 or cells + 1), which only the normals
// use, so lighting has no seam between tiles. mesh.userData.refresh() redoes the normals along the four edges.
// `colourAt(i, j)` gives the vertex colour (a THREE.Color it may reuse); `paintPx`, when given, adds texture coordinates
// that map the tile onto the middle of a (paintPx + 8) pixel canvas.
function buildGrid(store, tx, tz, cells, sample, colourAt, paintPx) {
  const step = TILE_SIZE / cells, n = cells + 1;
  const [ox, oz] = tileOrigin(tx, tz);
  const r = store.manifest.tileRange;
  const edge = [tz === r.tz0, tx === r.tx1, tz === r.tz1, tx === r.tx0]; // north, east, south, west: edge of the area
  const floor = floorY(store);

  const total = n * n + 4 * n;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  const uv = paintPx ? new Float32Array(total * 2) : null;
  const span = paintPx + 2 * BLEED;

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
      const c = colourAt(i, j);
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      if (uv) { // the canvas runs south down the page; flipY turns that into v growing north
        uv[(j * n + i) * 2] = (BLEED + (i / cells) * paintPx) / span;
        uv[(j * n + i) * 2 + 1] = 1 - (BLEED + (j / cells) * paintPx) / span;
      }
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
      col[q] = col[p]; col[q + 1] = col[p + 1]; col[q + 2] = col[p + 2];
      if (uv) { uv[(first + m) * 2] = uv[(p / 3) * 2]; uv[(first + m) * 2 + 1] = uv[(p / 3) * 2 + 1]; }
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
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
  const grass = new THREE.Color(palette.grass); // until the tile's paint arrives
  const paintPx = quality.paintPx;
  tileData.paintPx = paintPx; // the ground job paints at this size, whatever quality says by then
  const mesh = buildGrid(store, tx, tz, 64, sample, () => grass, paintPx);
  mesh.material = groundMaterial(); // its own: it will carry this tile's texture
  return mesh;
}

// Coarse: the 16 m grid only. far.js takes the geometry.
export function buildFarTerrain(store, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz);
  const colours = farColours || palette;
  const kinds = COVER_KINDS.map(k => new THREE.Color(colours[k] ?? colours.grass));
  const { cover, nx, x0, z0 } = store.far;
  const i0 = Math.round((ox - x0) / FAR_STEP), j0 = Math.round((oz - z0) / FAR_STEP);
  const colourAt = (i, j) => kinds[(cover && cover[(j0 + j) * nx + i0 + i]) || 0];
  return buildGrid(store, tx, tz, 16, (i, j) => store.farHeightAt(ox + i * FAR_STEP, oz + j * FAR_STEP), colourAt);
}

// A large flat disc in the fog colour below the lowest ground. Skirts on the edge of the area reach down to it.
export function buildFloorDisc(store, discMaterial = terrainMaterial()) {
  const geo = new THREE.CircleGeometry(DISC_RADIUS, 32);
  geo.rotateX(-Math.PI / 2);
  paint(geo, palette.horizon);
  const mesh = new THREE.Mesh(geo, discMaterial);
  mesh.position.set((store.worldBounds.minX + store.worldBounds.maxX) / 2, floorY(store), (store.worldBounds.minZ + store.worldBounds.maxZ) / 2);
  mesh.frustumCulled = false;
  return mesh;
}

// The terrain mesh of each tile being built, so the paint layer, which runs as its own job, can find it.
const meshOf = new WeakMap();
export function takeTerrainMesh(tileData) {
  const mesh = meshOf.get(tileData);
  meshOf.delete(tileData);
  return mesh;
}

// The layer the streamer builds for every tile.
export const terrainLayer = store => ({
  name: 'terrain',
  build: tileData => {
    const mesh = buildNearTerrain(tileData, store);
    meshOf.set(tileData, mesh);
    return mesh;
  },
  dispose: mesh => { mesh.geometry.dispose(); mesh.material.dispose(); },
  refresh: mesh => mesh.userData.refresh(),
});

// The second layer: paints the tile's ground on a canvas and hands it to the terrain's own material as a texture. The
// canvas is released as soon as the texture is uploaded, and again on dispose; the layer's object only carries the texture.
export const groundPaintLayer = () => ({
  name: 'ground',
  build: tileData => {
    const holder = new THREE.Object3D();
    const mesh = takeTerrainMesh(tileData);
    if (!mesh || !tileData.json) return holder; // no paint: the terrain stays plain grass
    let canvas = paintTileGround(tileData.json, palette, tileData.paintPx);
    const release = () => { if (canvas) { canvas.width = canvas.height = 0; canvas = null; } };
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.onUpdate = () => { release(); texture.image = null; }; // the pixels now live on the graphics card
    mesh.material.uniforms.uMap.value = texture;
    mesh.material.uniforms.uPaint.value = 1;
    holder.userData = { texture, release };
    return holder;
  },
  dispose: holder => {
    const { texture, release } = holder.userData;
    if (!texture) return;
    release();
    texture.dispose();
  },
});
