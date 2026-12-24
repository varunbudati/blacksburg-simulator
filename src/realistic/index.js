// index.js (Realistic): the buildings of a tile in the Realistic look. Walls, roofs and parapets are drawn by the Classic
// code, each with its own materials, and the new shapes join them in the same mesh: one mesh and one material per tile,
// as in Classic. main.js loads this only for that look.
import * as THREE from 'three';
import { RealBatch } from './batch.js';
import { dressFor } from './rules.js';
import { surroundings, frontOf } from './site.js';
import { addParts } from './parts.js';
import { loadMaterials, realisticMaterial } from './material.js';
import { addBuilding } from '../world/buildings.js';
import { decodeBuildings, isSkipped } from '../shared/tiledata.js';
import { pointInRings } from '../shared/poly.js';
import { tileKey } from '../shared/tilegrid.js';

// True when the average of the outline's corners lies in the campus polygon.
function onCampus(ring, campus) {
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i += 2) { x += ring[i]; z += ring[i + 1]; }
  return pointInRings([campus], x / (ring.length / 2), z / (ring.length / 2));
}

// Every building of the tile except those in skipIds, as buildTileBuildings draws them in Classic, with the doors and
// other shapes added. ctx is { heightAt, around, campus, plain, detail, material }.
export function buildRealisticTile(tileData, skipIds, ctx) {
  const pieces = realisticPieces(tileData, skipIds, ctx);
  let step;
  do step = pieces.next(); while (!step.done);
  return step.value;
}

// The same, a building at a time, for the streamer: a tile takes too long for one frame. It yields after each building
// and returns the mesh, or an empty Group. A caller that gives up half way calls return() on it.
export function* realisticPieces(tileData, skipIds, ctx) {
  const { tx, tz } = tileData, near = ctx.around(tx, tz), { heightAt } = ctx;
  const lvOf = new Map();
  for (const b of tileData.json?.b ?? []) if (b.lv) lvOf.set(b.id, b.lv);
  const B = new RealBatch();
  try {
    for (const rec of tileData.records) {
      if (isSkipped(rec.id, skipIds) || !rec.rings.length || rec.rings[0].length < 6) continue;
      const from = B.n;
      let dress;
      addBuilding(B, rec, lvOf.get(rec.id) || 0, (r, height, lv) => {
        const d = dressFor(r, { height, lv, campus: onCampus(r.rings[0], ctx.campus) });
        // copies, so that no two of the three are one array: the batch tells them apart by identity
        dress = { ...d, wall: [...d.wall], roof: [...d.roof], trim: [...d.trim] };
        B.begin(dress);
        return dress;
      });
      const front = frontOf(rec, near, heightAt);
      const door = addParts(B, rec, dress, front, { heightAt, records: near.records, plain: ctx.plain, detail: ctx.detail });
      if (door) B.setDoor(from, door);
      yield;
    }
    return B.empty ? new THREE.Group() : B.mesh(ctx.material);
  } finally {
    B.release();
  }
}

const PAUSES = [500, 1500];   // ms before a failed file is asked for again
const AT_ONCE = 6;            // tiles asked for at a time: one waiting behind many others would seem to have stalled

// What `get` gives, asked for again after a failure, as the streamer does with a tile. A stall has taken long enough.
async function again(get) {
  for (let i = 0; ; i++) {
    try {
      return await get();
    } catch (e) {
      if (e.stalled || i === PAUSES.length) throw e;
      await new Promise(resolve => setTimeout(resolve, PAUSES[i]));
    }
  }
}

// Loads what the look needs before the first tile is built: the material sheet, and both files of every tile, so that a
// door or porch knows the roads, the neighbours and the ground across a tile edge, and comes out the same whatever order
// the tiles load in. The files are the ones the streamer asks for, so the browser downloads each once. Gives
// { material, layer(skipIds) }; the layer takes the place of buildingsLayer. Throws when anything cannot be had.
export async function loadRealistic({ base, store, config, profileName }) {
  const detail = profileName === 'smooth' ? 0 : 1;
  const { tx0, tz0, tx1, tz1 } = store.manifest.tileRange;
  const wanted = [];
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) wanted.push({ tx, tz, key: tileKey(tx, tz) });
  const tiles = [], heights = new Map();
  const next = async () => {
    for (let t = wanted.pop(); t; t = wanted.pop()) {
      const got = await again(() => store.fetchTile(t.key));
      tiles.push({ tx: t.tx, tz: t.tz, json: got.json });
      heights.set(t.key, got.heights);
    }
  };
  const [texture] = await Promise.all([
    again(() => loadMaterials(`${base}materials/walls.webp`, detail ? 4 : 1, store.idleLimitMs)),
    ...Array.from({ length: AT_ONCE }, next),
  ]);
  const material = realisticMaterial(texture, detail);
  const ground = store.groundFrom(heights);
  const ctx = { heightAt: ground, around: surroundings(tiles), campus: config.campus, plain: config.plainGround, detail, material };
  const decoded = tileData => {
    if (!tileData.records?.length && tileData.json) tileData.records = decodeBuildings(tileData.json, tileData.tx, tileData.tz, store.heightAt);
    return tileData;
  };
  return {
    material,
    layer: (skipIds = new Set()) => ({
      name: 'buildings',
      build: tileData => buildRealisticTile(decoded(tileData), skipIds, ctx),
      pieces: tileData => realisticPieces(decoded(tileData), skipIds, ctx),
      dispose: object => { if (object.geometry) object.geometry.dispose(); }, // the material is shared: never disposed
    }),
  };
}
