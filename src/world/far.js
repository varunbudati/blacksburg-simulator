// far.js: the coarse land and the plain building boxes of the whole area, merged into one mesh for each block of
// 4 x 4 tiles, so that the distant land costs one draw call per block and not two per tile. A tile shown in full detail
// is left out of its block's index, so its coarse triangles cost nothing and are not counted.
import * as THREE from 'three';
import { tileKey } from '../shared/tilegrid.js';
import { buildFarTerrain, terrainMaterial } from './terrain.js';
import { buildFarBoxes } from './buildings.js';

export const BLOCK = 4; // tiles per side

// The geometries of a block's tiles, one after another, as one mesh. `parts` is [{ tile, geo }]; each tile gets the run
// of the index that holds its triangles.
function merge(parts) {
  let vertices = 0, indices = 0;
  for (const { geo } of parts) { vertices += geo.attributes.position.count; indices += geo.index.count; }
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), color = new Float32Array(vertices * 3);
  const Index = vertices <= 65535 ? Uint16Array : Uint32Array;
  const all = new Index(indices);
  let v = 0, w = 0;
  for (const { tile, geo } of parts) {
    position.set(geo.attributes.position.array, v * 3);
    normal.set(geo.attributes.normal.array, v * 3);
    color.set(geo.attributes.color.array, v * 3);
    const index = geo.index.array;
    tile.runs.push([w, w + index.length]);
    for (let i = 0; i < index.length; i++) all[w++] = index[i] + v;
    v += geo.attributes.position.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex(new THREE.BufferAttribute(all.slice(), 1)); // a copy: `all` stays whole while this one is rewritten
  geometry.setDrawRange(0, indices);
  geometry.computeBoundingSphere(); // round every tile, hidden or not: a block is culled when none of it can be seen
  const mesh = new THREE.Mesh(geometry, terrainMaterial());
  mesh.matrixAutoUpdate = false; // never moves: it is built in world coordinates
  return { mesh, all };
}

export class FarLand {
  constructor(store) {
    this.tiles = new Map(); // key -> { block, runs: [[from, to]] in the block's whole index, on }
    const blocks = new Map(); // "bx_bz" -> { tiles, parts }
    const r = store.manifest.tileRange;
    for (let tz = r.tz0; tz <= r.tz1; tz++) {
      for (let tx = r.tx0; tx <= r.tx1; tx++) {
        const id = `${Math.floor(tx / BLOCK)}_${Math.floor(tz / BLOCK)}`;
        let block = blocks.get(id);
        if (!block) blocks.set(id, block = { tiles: [], parts: [] });
        const tile = { block, runs: [], on: true };
        this.tiles.set(tileKey(tx, tz), tile);
        block.tiles.push(tile);
        block.parts.push({ tile, geo: buildFarTerrain(store, tx, tz).geometry });
        const boxes = buildFarBoxes(store, tx, tz);
        if (boxes) block.parts.push({ tile, geo: boxes });
      }
    }
    this.meshes = [];
    for (const block of blocks.values()) {
      Object.assign(block, merge(block.parts));
      block.parts = null; // copied into the block's own arrays
      this.meshes.push(block.mesh);
    }
  }

  // A tile's coarse land and its boxes show and hide together. A key outside the area is ignored.
  show(key, on) {
    const tile = this.tiles.get(key);
    if (!tile || tile.on === on) return;
    tile.on = on;
    const { mesh, all, tiles } = tile.block, index = mesh.geometry.index;
    // The visible tiles' runs, one after another from the start: the draw range ends where they do.
    let w = 0;
    for (const t of tiles) {
      if (!t.on) continue;
      for (const [from, to] of t.runs) { index.array.set(all.subarray(from, to), w); w += to - from; }
    }
    index.needsUpdate = true;
    mesh.geometry.setDrawRange(0, w);
    mesh.visible = w > 0; // an empty draw range would still cost a draw call
  }

  shown(key) { return this.tiles.get(key)?.on ?? false; }
}
