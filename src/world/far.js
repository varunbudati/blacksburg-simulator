// far.js: the coarse land and the plain building boxes of everything, merged into one mesh for each block of 8 x 8
// tiles, so that the distant land costs one draw call per block and not two per tile. A tile shown in full detail is
// left out of its block's index, so its coarse triangles cost nothing and are not counted. A tile far from the player
// draws fewer of its land's nodes, over the same vertices, and a tile has a skirt on a side only where what is beside it
// is not drawn the same way. A whole town takes a while to build, so the blocks are built a tile at a time over the
// frames, the nearest first. The main roads lie on the land as ribbons (far-roads.js), which arrive with the overview:
// a block that was built without them is built again with them.
import * as THREE from 'three';
import { TILE_SIZE, tileKey, tileOf } from '../shared/tilegrid.js';
import { buildFarTerrain, farErrors, farIndex, terrainMaterial, getFarColours, FAR_CELLS } from './terrain.js';
import { drapeRibbons, ribbonColour } from './far-roads.js';
import { buildFarBoxes } from './buildings.js';
import { CAMERA } from '../player/camera.js';
import { freeOnUpload } from './upload.js';

export const BLOCK = 8; // tiles per side

// In tiles past nearRadius: every node is drawn of a tile this close to the player's. A detailed tile is at most
// nearRadius + 1 away, so it and its neighbours are always drawn like that, and the player stands on no thinned land.
const FINE_REACH = 4;
// In tiles past nearRadius: a block with a tile this close must be there before anyone arrives; the rest follows over the
// frames. A detailed tile and its neighbours are within it.
const AT_ONCE_REACH = 2;
// What one pixel of a picture 720 lines high covers, in metres for each metre it is off.
export const PIXEL = 2 * Math.tan(THREE.MathUtils.degToRad(CAMERA.FOV_LANDSCAPE) / 2) / 720;
// The tile beside another to the north, east, south and west: the order of a tile's skirts.
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// How many nodes apart a tile far from the player draws its land at most where a ribbon lies on it: the ribbon is draped on
// exactly these triangles.
const plainStep = (tile) => (tile.files ? 2 : 4);

// How many nodes apart a tile `dx` by `dz` tiles from the player's draws its land, `fine` being the reach of every node.
// Past that it is every second node for a tile with files, which is seen closer, and every fourth for plain land; and
// fewer still where the height would nowhere change by as much as a pixel.
function stepFor(tile, dx, dz, fine) {
  if (Math.max(dx, dz) <= fine) return 1;
  let step = plainStep(tile);
  if (tile.road) return step; // a thinner land would rise over the ribbon or leave it in the air
  const pixel = Math.hypot(Math.max(dx - 1, 0), Math.max(dz - 1, 0)) * TILE_SIZE * PIXEL;
  for (const coarser of [4, 8, 16]) if (coarser > step && tile.error[coarser] <= pixel) step = coarser;
  return step;
}

export class FarLand {
  constructor(store) {
    this.store = store;
    // key -> { key, tx, tz, block, on, files, error, step, beside, base, boxes: [from, to] in block.boxIndex }
    this.tiles = new Map();
    const blocks = new Map(); // "bx_bz" -> block
    const r = store.farRange;
    for (let tz = r.tz0; tz <= r.tz1; tz++) {
      for (let tx = r.tx0; tx <= r.tx1; tx++) {
        const id = `${Math.floor(tx / BLOCK)}_${Math.floor(tz / BLOCK)}`;
        let block = blocks.get(id);
        if (!block) {
          const mesh = new THREE.Mesh(new THREE.BufferGeometry(), terrainMaterial());
          mesh.matrixAutoUpdate = false; // never moves: it is built in world coordinates
          mesh.visible = false; // until it is built
          blocks.set(id, block = { tx0: tx, tz0: tz, tx1: tx, tz1: tz, tiles: [], parts: [], mesh, close: false, built: false, boxIndex: null, roadIndex: null });
        }
        block.tx0 = Math.min(block.tx0, tx); block.tx1 = Math.max(block.tx1, tx);
        block.tz1 = tz;
        const key = tileKey(tx, tz);
        const tile = { key, tx, tz, block, on: true, files: store.has(key), error: farErrors(store, tx, tz), step: 0, beside: null, base: 0, boxes: [0, 0], road: false, fine: [], coarse: [] };
        this.tiles.set(key, tile);
        block.tiles.push(tile);
      }
    }
    for (const t of this.tiles.values()) t.beside = SIDES.map(([dx, dz]) => this.tiles.get(tileKey(t.tx + dx, t.tz + dz)) ?? null);
    this.blocks = [...blocks.values()];
    this.meshes = this.blocks.map(b => b.mesh);
    this.unbuilt = [...this.blocks]; // nearest first, once the player's tile is known
    this.centre = { tx: NaN, tz: NaN };
    this.roads = null; // tile key -> ribbon quads, once the overview has arrived
    this.watchers = new Map(); // key -> blocks with stretches of ribbon that are left out while that tile is near
  }

  get complete() { return this.unbuilt.length === 0; }

  // True from the first update until the last block is built and has its roads.
  building() { return this.unbuilt.length > 0 && !Number.isNaN(this.centre.tx); }

  // Call every frame with the player's position. Sets how finely each tile is drawn and builds for `budgetMs`, one tile at
  // least, while any is left.
  update(x, z, budgetMs, nearRadius) {
    const [tx, tz] = tileOf(x, z);
    if (tx !== this.centre.tx || tz !== this.centre.tz) {
      this.centre.tx = tx; this.centre.tz = tz;
      this._aim(tx, tz, nearRadius);
    }
    if (!this.unbuilt.length) return;
    const until = performance.now() + budgetMs;
    do this._step(this.unbuilt[0]); while (this.unbuilt.length && performance.now() < until);
  }

  // Builds every block with land close by, however long it takes.
  buildClose() {
    for (const block of this.unbuilt.filter(b => b.close)) while (this.unbuilt.includes(block)) this._step(block);
  }

  _aim(tx, tz, nearRadius) {
    const fine = nearRadius + FINE_REACH, changed = new Set();
    for (const t of this.tiles.values()) {
      const dx = Math.abs(t.tx - tx), dz = Math.abs(t.tz - tz);
      let step = stepFor(t, dx, dz, fine);
      // a level changes a tile later than it might, so that walking along a line does not redraw at every step
      if (t.step) step = Math.min(Math.max(t.step, stepFor(t, Math.max(dx - 1, 0), Math.max(dz - 1, 0), fine)), step);
      if (step === t.step) continue;
      t.step = step;
      this._touch(t, changed);
    }
    for (const b of this.blocks) {
      b.away = Math.max(b.tx0 - tx, tx - b.tx1, b.tz0 - tz, tz - b.tz1, 0); // tiles to its nearest one
      b.close = b.away <= nearRadius + AT_ONCE_REACH;
      b.middle = ((b.tx0 + b.tx1) / 2 - tx) ** 2 + ((b.tz0 + b.tz1) / 2 - tz) ** 2;
    }
    for (const b of changed) if (b.built) this._write(b);
    this._sort();
  }

  // Blocks still to be built before those that only wait for their roads, then the nearest first.
  _sort() {
    this.unbuilt.sort((a, b) => a.built - b.built || a.away - b.away || a.middle - b.middle);
  }

  // The ribbons of the main roads, from ribbonIndex. Blocks already built are built again over the next frames.
  setRoads(roads) {
    this.roads = roads;
    const changed = new Set();
    for (const t of this.tiles.values()) {
      t.road = roads.has(t.key);
      if (t.road && t.step > plainStep(t)) { t.step = plainStep(t); this._touch(t, changed); }
    }
    for (const b of changed) if (b.built) this._write(b);
    for (const b of this.blocks) {
      if (!b.tiles.some(t => t.road)) continue;
      if (!this.unbuilt.includes(b)) this.unbuilt.push(b);
      b.parts = []; // one that was half built starts again, with the roads
    }
    this._sort();
  }

  // The blocks that draw a tile or a skirt beside it.
  _touch(tile, blocks) {
    blocks.add(tile.block);
    for (const n of tile.beside) if (n) blocks.add(n.block);
  }

  // The next tile of a block; after its last one, the block's mesh.
  _step(block) {
    const tile = block.tiles[block.parts.length];
    const land = buildFarTerrain(this.store, tile.tx, tile.tz).geometry;
    block.parts.push({ land, boxes: buildFarBoxes(this.store, tile.tx, tile.tz), ...this._ribbons(tile) });
    if (block.parts.length < block.tiles.length) return;
    this._merge(block);
    this._done(block);
  }

  _done(block) {
    block.parts = null; // copied into the block's own arrays
    this.unbuilt.splice(this.unbuilt.indexOf(block), 1);
  }

  // One tile's ribbons for the two ways a tile with roads has its land drawn, or nothing where no main road runs.
  _ribbons(tile) {
    const quads = this.roads?.get(tile.key);
    if (!quads) return {};
    const colour = ribbonColour(getFarColours());
    return {
      fine: drapeRibbons(this.store, tile.tx, tile.tz, quads, 1, colour),
      coarse: drapeRibbons(this.store, tile.tx, tile.tz, quads, plainStep(tile), colour),
    };
  }

  // The geometries of a block's tiles, one after another, as one. Each tile gets the place of its land's first vertex, the
  // run of the box index that holds its boxes and the runs of the road index that hold its ribbons.
  _merge(block) {
    const list = block.tiles.flatMap((tile, i) => {
      const { land, boxes, fine, coarse } = block.parts[i];
      tile.fine = []; tile.coarse = [];
      const geos = [{ tile, geo: land }];
      if (boxes) geos.push({ tile, geo: boxes, box: true });
      if (fine) geos.push({ tile, geo: fine, road: 'fine' });
      if (coarse) geos.push({ tile, geo: coarse, road: 'coarse' });
      return geos;
    });
    let vertices = 0, room = 0, boxed = 0, roaded = 0;
    for (const p of list) {
      vertices += p.geo.attributes.position.count;
      room += p.geo.index.count; // every node and every skirt
      if (p.box) boxed += p.geo.index.count;
      if (p.road) roaded += p.geo.index.count;
    }
    const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), color = new Float32Array(vertices * 3);
    const Index = vertices <= 65535 ? Uint16Array : Uint32Array;
    block.boxIndex = new Index(boxed);
    block.roadIndex = new Index(roaded);
    let v = 0, b = 0, r = 0;
    for (const p of list) {
      position.set(p.geo.attributes.position.array, v * 3);
      normal.set(p.geo.attributes.normal.array, v * 3);
      color.set(p.geo.attributes.color.array, v * 3);
      if (p.box) {
        const own = p.geo.index.array;
        p.tile.boxes = [b, b + own.length];
        for (let i = 0; i < own.length; i++) block.boxIndex[b++] = own[i] + v;
      } else if (p.road) {
        const own = p.geo.index.array;
        for (const [from, to, keys] of p.geo.userData.runs) {
          p.tile[p.road].push([r + from, r + to, keys]);
          for (const key of keys) {
            if (!this.watchers.has(key)) this.watchers.set(key, new Set());
            this.watchers.get(key).add(block);
          }
        }
        for (let i = 0; i < own.length; i++) block.roadIndex[r++] = own[i] + v;
      } else p.tile.base = v;
      v += p.geo.attributes.position.count;
    }
    let geometry = block.mesh.geometry;
    if (geometry.attributes.position) { // built again: what is on the graphics card goes
      geometry.dispose();
      geometry = block.mesh.geometry = new THREE.BufferGeometry();
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setIndex(new THREE.BufferAttribute(new Index(room), 1));
    geometry.computeBoundingSphere(); // round every tile, hidden or not: a block is culled when none of it can be seen
    for (const name of ['position', 'normal', 'color']) freeOnUpload(geometry.attributes[name]); // only the index is ever rewritten
    block.built = true;
    this._write(block);
  }

  // What the visible tiles of a block draw, one after another from the start: the draw range ends where they do.
  _write(block) {
    const { mesh, tiles } = block, index = mesh.geometry.index, out = index.array;
    let w = 0;
    for (const t of tiles) {
      if (!t.on) continue;
      const pattern = farIndex(t.step), cells = FAR_CELLS / t.step, grid = cells * cells * 6, side = cells * 6;
      for (let i = 0; i < grid; i++) out[w++] = pattern[i] + t.base;
      for (let s = 0; s < 4; s++) {
        const n = t.beside[s];
        if (n && n.on && n.step === t.step) continue; // they share the edge's vertices: there is no gap to hide
        for (let i = grid + s * side; i < grid + (s + 1) * side; i++) out[w++] = pattern[i] + t.base;
      }
      const [from, to] = t.boxes;
      out.set(block.boxIndex.subarray(from, to), w);
      w += to - from;
      for (const [a, b, keys] of t.step === 1 ? t.fine : t.coarse) {
        if (keys.some(k => this.tiles.get(k)?.on === false)) continue; // that tile's near road lies there
        out.set(block.roadIndex.subarray(a, b), w);
        w += b - a;
      }
    }
    index.clearUpdateRanges();
    index.addUpdateRange(0, w);
    index.needsUpdate = true;
    mesh.geometry.setDrawRange(0, w);
    mesh.visible = w > 0; // an empty draw range would still cost a draw call
  }

  // A tile's coarse land and its boxes show and hide together. A key outside the coarse land is ignored.
  show(key, on) {
    const tile = this.tiles.get(key);
    if (!tile || tile.on === on) return;
    tile.on = on;
    const changed = new Set(this.watchers.get(key));
    this._touch(tile, changed);
    for (const block of changed) if (block.built) this._write(block);
  }

  shown(key) { return this.tiles.get(key)?.on ?? false; }
}
