// index.js (Realistic): what main.js loads for the Realistic look, and only for that look: its light, ground, trees, sky
// and distant land, and the buildings of a tile. Walls, roofs and parapets are drawn by the Classic code, each with its
// own materials, and the new shapes join them in the same mesh: one mesh and one material per tile, as in Classic.
import * as THREE from 'three';
import { RealBatch } from './batch.js';
import { dressFor } from './rules.js';
import { surroundings, frontOf } from './site.js';
import { groundAt } from '../shared/move.js';
import { addParts, overRoads } from './parts.js';
import { frontsById, frontLine, frontDress, frontRecord, addFront } from './fronts.js';
import { FRONTS } from './fronts-data.js';
import { realRoadMaterial } from './road.js';
import { loadMaterials, realisticMaterial } from './material.js';
import { landmarkDress } from './dress.js';
import { setupLight, rlSolid, avatarMaterial } from './light.js';
import { peopleMaterial, peopleSpot } from './people.js';
import { createShadow } from './shadow.js';
import { groundLayer } from './ground.js';
import { realTrees } from './trees.js';
import { buildRealSky } from './sky.js';
import { farMaterial, floorMaterial, buildHills } from './hills.js';
import { buildBlob } from './blob.js';
import { createBook, needNear, FIRST_REACH } from './book.js';
import { createSigns } from './signs.js';
import style from '../styles/realistic.js';
import { setSolid } from '../world/look.js';
import { setTerrainMaterial, setFarColours } from '../world/terrain.js';
import { addBuilding } from '../world/buildings.js';
import { decodeBuildings, isSkipped } from '../shared/tiledata.js';
import { getBytes } from '../world/store.js';
import { pointInRings } from '../shared/poly.js';
import { tileKey } from '../shared/tilegrid.js';

// True when the average of the outline's corners lies in the campus polygon.
function onCampus(ring, campus) {
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i += 2) { x += ring[i]; z += ring[i + 1]; }
  return pointInRings([campus], x / (ring.length / 2), z / (ring.length / 2));
}

// Every building of the tile except those in skipIds, as buildTileBuildings draws them in Classic, with the doors and
// other shapes added. ctx is { heightAt, around, campus, plain, detail, material, fronts }: fronts is frontsById's map of
// the hand-made street fronts, or left out. report(rec, { dress, door, fronts }) hears what each building got, for
// tools/signs.mjs.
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
  near.use(tileData.roadSurface);
  const B = new RealBatch();
  try {
    for (let rec of tileData.records) {
      if (isSkipped(rec.id, skipIds) || !rec.rings.length || rec.rings[0].length < 6) continue;
      const from = B.n;
      let dress;
      const fronts = (ctx.fronts?.get(rec.id) ?? []).map((entry) => ({ entry, line: frontLine(entry, rec) })).filter((f) => f.line);
      // the walks before a front are read from the road records, which takes a few frames
      for (const { line } of fronts) for (const p of line.pieces) {
        yield* near.prepare(p.lx, p.lz);
        yield* near.prepare(p.rx, p.rz);
      }
      rec = frontRecord(rec, fronts.map((f) => f.entry));
      addBuilding(B, rec, lvOf.get(rec.id) || 0, (r, height, lv) => {
        let d = dressFor(r, { height, lv, campus: onCampus(r.rings[0], ctx.campus) });
        if (fronts.length) d = frontDress(d, fronts.map((f) => f.entry));
        // copies, so that no two of the three are one array: the batch tells them apart by identity
        dress = { ...d, wall: [...d.wall], roof: [...d.roof], trim: [...d.trim] };
        B.begin(dress);
        return dress;
      });
      const onRoads = overRoads(heightAt, tileData.roadSurface, rec.base);
      const front = frontOf(rec, near, onRoads);
      // a front that has a cornice or a flat top of its own gets no eave or coping by rule on its wall
      const skip = fronts.filter(({ entry }) => entry.cornice !== 'none' || entry.top != null || entry.pediment).flatMap((f) => f.line.pieces);
      const door = addParts(B, rec, dress, front, { heightAt: onRoads, records: near.records, plain: ctx.plain, detail: ctx.detail, skip });
      if (door) B.setDoor(from, door);
      const paving = (x, z) => near.paving(x, z, heightAt(x, z));
      const told = ctx.report && [];
      for (const { entry, line } of fronts) {
        const others = fronts.filter((f) => f.line !== line && f.entry.top != null).flatMap((f) => f.line.pieces);
        const spaces = told && [];
        addFront(B, from, rec, entry, dress, { paving, detail: ctx.detail, line, others, spaces });
        told?.push({ entry, spaces });
      }
      ctx.report?.(rec, { dress, door, fronts: told });
      B.setGround(from, heightAt);
      yield;
    }
    const object = B.empty ? new THREE.Group() : B.mesh(ctx.material);
    object.userData.cast = true; // here, so that it does not matter whether the tile was built at once or in pieces
    return object;
  } finally {
    B.release();
  }
}

// The leaf atlas, as it is: not flipped, so v = 0 is the top of the picture, and alpha not multiplied into the colour.
async function loadLeaves(url, idleMs) {
  const file = new Blob([await getBytes(url, 'leaves.webp', idleMs)], { type: 'image/webp' });
  const image = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  if (image.width !== image.height) throw new Error(`${url} is ${image.width} x ${image.height}`);
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

const PAUSES = [500, 1500];   // ms before a failed file is asked for again
const KEPT = 3;               // tiles past nearRadius whose files are kept: a built tile's neighbours reach one short of it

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

// What a tile is built from besides its own data. Ground and neighbours are the book's, so that a tile is the same
// whichever way the player arrives.
export function tileContext(store, book, config, detail, material) {
  return { heightAt: store.groundFrom(book.heights), around: surroundings(book), campus: config.campus, plain: config.plainGround, detail, material, fronts: frontsById(FRONTS) };
}

// Loads what the look needs before the first tile is built: the three picture sheets, and the files round the tiles next
// to `start` ([x, z]), so that a door or porch knows the roads, the neighbours and the ground across a tile edge. Later
// files arrive with the tiles, through needs(). Only when all of that has arrived is anything shared with Classic
// changed; it throws when something cannot be had, and the game goes on as it was.
//
// Gives { material, roadMaterial, shadowDirty, dress (for the hand-built landmarks), layer(skipIds) (in place of buildingsLayer),
// fallback(tileData, skipIds), ground (onError hears of a map of it that cannot be drawn), trees (layers), sky, blob, avatarMaterial, people (their material and spot), floorMaterial, needs(tx, tz, signal) and onCentre(tx, tz) (the streamer's),
// tileReady(tileData), frame(state, camera, busy, force, seen), settled(), shadowStats() }.
export async function loadRealistic({ base, store, config, profileName, renderer, scene, nearRadius, start, onError }) {
  const detail = profileName === 'smooth' ? 0 : 1;
  const book = createBook({ fetchTile: store.fetchTile, has: store.has });
  const sheetOf = (name, anisotropy, count) => again(() => loadMaterials(`${base}materials/${name}`, anisotropy, count, store.idleLimitMs));
  const [texture, sheet, atlas] = await Promise.all([
    sheetOf('walls.webp', detail ? 4 : 1, 10),
    sheetOf('ground.webp', detail ? 8 : 4, 5),
    again(() => loadLeaves(`${base}materials/leaves.webp`, store.idleLimitMs)),
    needNear(book, store, start[0], start[1], FIRST_REACH, again),
  ]);

  // Everything that can fail is made first; what Classic shares is changed only after it.
  setupLight(style); // before any material of this look is made
  const material = realisticMaterial(texture, detail);
  const ctx = tileContext(store, book, config, detail, material), { around } = ctx;
  const dress = landmarkDress(style, detail, realisticMaterial(texture, detail, { surface: true }));
  const decoded = tileData => {
    if (!tileData.records?.length && tileData.json) tileData.records = decodeBuildings(tileData.json, tileData.tx, tileData.tz, store.heightAt);
    return tileData;
  };
  const hills = buildHills(store, style), distant = farMaterial(style, false, sheet), floor = floorMaterial();
  const sky = buildRealSky(detail);
  // the shade under the figure lies on what is walked on there, a road or walk as much as the ground
  const blob = buildBlob((x, z, y) => groundAt(x, z, y, store.heightAt, store.surfacesNear(x, z)));
  const shadow = createShadow(renderer, scene, profileName);
  const ground = groundLayer({ sheet, near: book.near, plain: config.plainGround, upload: texture => renderer.initTexture(texture), onError });
  const roadMaterial = realRoadMaterial(sheet, style, detail);
  const trees = realTrees({ scene, atlas, heightAt: store.heightAt, profileName });
  setSolid(rlSolid);
  setTerrainMaterial(distant);
  // road: the far ribbons take the near road's tint (road.js)
  setFarColours({ ...style.palette, ...style.farCover, road: new THREE.Color(style.ground.asphalt).multiplyScalar(0.92) });
  scene.add(hills);
  let drawn = false; // whether the sun's picture has been drawn at all

  // Whatever leaves the scene leaves the shadow picture out of date.
  const casting = layer => ({ ...layer, dispose: object => { layer.dispose(object); shadow.dirty(); } });
  const build = (tileData, skipIds) => buildRealisticTile(decoded(tileData), skipIds, ctx);
  // the names on the shop fronts come and go with their tile: they join when it joins the scene, not when it is built
  const signs = createSigns({ scene, style, small: detail === 0 || globalThis.matchMedia?.('(pointer: coarse)').matches });
  const named = (tileData, object) => { object.userData.tile = tileKey(tileData.tx, tileData.tz); return object; };

  return {
    material,
    roadMaterial,         // of every road mesh
    shadowDirty: () => shadow.dirty(), // for the roads' layer: a bridge that leaves takes its shadow with it
    dress,                // for the hand-built landmarks
    layer: (skipIds = new Set()) => casting({
      name: 'buildings',
      build: tileData => named(tileData, build(tileData, skipIds)),
      *pieces(tileData) { return named(tileData, yield* realisticPieces(decoded(tileData), skipIds, ctx)); },
      dispose: object => {
        signs.remove(object.userData.tile);
        if (object.geometry) object.geometry.dispose(); // the material is shared: never disposed
      },
    }),
    signs: signs.shown,
    fallback: build,         // of a landmark that failed: on campus, where no name hangs
    ground: casting(ground),
    trees: casting(trees.layer),
    sky,
    blob,
    avatarMaterial,
    people: { material: peopleMaterial, spot: peopleSpot }, // for world/people.js
    floorMaterial: floor,
    needs: book.need,
    // what is far from the tiles now wanted is let go of
    onCentre(tx, tz) {
      for (const holder of [book, around, ground]) holder.forget(tx, tz, nearRadius + KEPT);
    },
    // a tile has joined the scene
    tileReady(tileData) {
      trees.show(tileKey(tileData.tx, tileData.tz));
      signs.add(tileKey(tileData.tx, tileData.tz));
      shadow.dirty();
    },
    // Before each picture. `state` is the player's, `busy` the streamer's; `force` draws the shadows now. The trees go
    // first, and a frame that refilled them leaves the shadows to the next one. `seen` is the car looked at from behind.
    frame(state, camera, busy, force = false, seen = null) {
      trees.seeTo(seen);
      const refilled = trees.update(camera.position);
      blob.update(state);
      shadow.follow(state.x, state.y, state.z); // every frame, redraw or not
      if (refilled && drawn && !force) return;
      shadow.update(state.x, state.y, state.z, busy, performance.now(), { force: force || !drawn, before: trees.cast });
      drawn = true;
    },
    settled: () => ground.idle(), // resolves when what arrives after a tile has arrived
    shadowStats: shadow.stats,
  };
}
