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
import { tileKey, tileOrigin, TILE_SIZE } from '../shared/tilegrid.js';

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
  const { tx, tz } = tileData, [ox, oz] = tileOrigin(tx, tz), near = ctx.around(tx, tz);
  // Doors and porches ask for ground in this building's own tile only: a neighbour may not be loaded yet, and its coarse
  // height would make the shapes depend on the order the tiles came in.
  const own = v => Math.min(Math.max(v, 0), TILE_SIZE - 0.001);
  const heightAt = (x, z) => ctx.heightAt(ox + own(x - ox), oz + own(z - oz));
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

// Loads what the look needs before the first tile is built: the material sheet, and every tile's JSON, so that a door or
// porch knows the roads and neighbours across a tile edge. Gives { material, layer(skipIds) }; the layer takes the place
// of buildingsLayer. Throws when anything cannot be had. `version` is what the streamer puts after ?v= for the same
// files, so each is downloaded once.
export async function loadRealistic({ base, heightAt, config, tileRange, profileName, version }) {
  const detail = profileName === 'smooth' ? 0 : 1;
  const query = version ? `?v=${encodeURIComponent(version)}` : '';
  const loads = [];
  for (let tz = tileRange.tz0; tz <= tileRange.tz1; tz++) {
    for (let tx = tileRange.tx0; tx <= tileRange.tx1; tx++) {
      const url = `${base}data/t/${tileKey(tx, tz)}.json${query}`;
      // a request that stalls must end in the Classic look, not in a loading screen that stays
      loads.push(fetch(url, { signal: AbortSignal.timeout(60_000) }).then(async res => {
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        return { tx, tz, json: await res.json() };
      }));
    }
  }
  const [texture, tiles] = await Promise.all([loadMaterials(`${base}materials/walls.webp`, detail ? 4 : 1), Promise.all(loads)]);
  const material = realisticMaterial(texture, detail);
  const ctx = { heightAt, around: surroundings(tiles), campus: config.campus, plain: config.plainGround, detail, material };
  const decoded = tileData => {
    if (!tileData.records?.length && tileData.json) tileData.records = decodeBuildings(tileData.json, tileData.tx, tileData.tz, heightAt);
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
