// Adapted from the Campus toolkit's landmarks/index.js (MIT licence, Copyright (c) 2026 Stanford Simulator
// contributors; see CREDITS.md): a registry of hand-built buildings, each replacing a generated one, with the triangles
// and draw calls counted and a failed build reported. What differs: modules are built per streamed tile and disposed
// with it, they can give their own walls, walkable surfaces and ceilings and a place to arrive, and a failed one gives the
// generated building back. See README.md in this folder.
//
// landmarks/index.js: the registry and the streamer layer for hand-built landmarks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, paint, solidMaterial } from '../world/look.js';
import { buildTileBuildings } from '../world/buildings.js';
import { isSkipped, passageCeiling } from '../shared/tiledata.js';
import { buildTileWalls } from '../shared/collide.js';
import burrussHall from './burruss-hall.js';
import warMemorial from './war-memorial.js';
import laneStadium from './lane-stadium.js';
import torgersenBridge from './torgersen-bridge.js';
import newmanLibrary from './newman-library.js';
import squires from './squires.js';

export const LANDMARKS = [burrussHall, warMemorial, laneStadium, torgersenBridge, newmanLibrary, squires]; // add new modules here

// A surface with its ring's bounds, which groundAt looks at before anything else.
function boxed(deck) {
  const xs = deck.ring.filter((_, i) => i % 2 === 0), zs = deck.ring.filter((_, i) => i % 2 === 1);
  return { ...deck, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
}

// What a module hands over is checked before any of it is used: a wrong shape would otherwise fail later, in the walls or
// under the player's feet.
const isList = Array.isArray;
const isRing = r => (isList(r) || ArrayBuffer.isView(r)) && r.length >= 6 && r.length % 2 === 0 && Array.prototype.every.call(r, Number.isFinite);
function check(rings, decks, lids) {
  if (rings && !(isList(rings) && rings.length && rings.every(isRing))) throw new Error('collision must return a list of rings');
  if (decks && !(isList(decks) && decks.every(d => d && isRing(d.ring) && d.plane?.length === 3 && Array.prototype.every.call(d.plane, Number.isFinite)))) {
    throw new Error('surfaces must return a list of { ring, plane }');
  }
  if (lids && !(isList(lids) && lids.every(c => c && isRing(c.ring) && Number.isFinite(c.y)))) throw new Error('ceilings must return a list of { ring, y }');
}

// The record ids the generated buildings leave out (an id with a suffix _k is left out with its relation).
export const landmarkSkipIds = (modules = LANDMARKS) => new Set(modules.flatMap(m => m.osmIds));

// The streamer layer. `fallback(tileData, skipIds)` draws the generated building in place of a module that failed. `prepare` runs when a tile's data arrives and sets the landmark walls, surfaces, ceilings and passage
// heights; `pieces` makes the meshes, a module at a time, and `build` all of them at once; `spawn(id, { aspect })` is where a jump to that landmark puts the player, or null; `list()` is
// for __sim. A landmark's records lie in one tile (a unit test holds the data to that).
export function landmarksLayer({ heightAt, modules = LANDMARKS, onError = (m, e) => console.error(`landmark ${m.id} failed`, e), fallback = buildTileBuildings, dress = null }) {
  const broken = new Set();             // modules that threw: the generated building stands in from then on
  const shown = new Map();              // module -> the object it built that is still alive
  const own = new WeakMap();            // object built by this layer -> its module's objects
  let material = null;                  // one for every landmark, never disposed
  // `dress` is the Realistic look's. Its material reads what each vertex is made of, so only a model that was dressed may
  // draw with it: `material` stays the plain one
  const ctx = records => ({ THREE, records, heightAt, palette, paint, mergeGeometries, material: (material ||= solidMaterial()), dress });
  const recordsOf = (tileData, module) => {
    const ids = new Set(module.osmIds);
    return (tileData.records || []).filter(r => isSkipped(r.id, ids));
  };
  const fail = (module, e) => { broken.add(module); onError(module, e); };

  // Set the walls, surfaces, ceilings and passage heights of every working module whose records are in the tile.
  function prepare(tileData) {
    const surfaces = [], ceilings = [], low = [];
    for (const rec of tileData.records || []) { // back to what the map says first
      delete rec.solid;
      delete rec.ownCeil;
      for (const g of rec.gaps) if (g.mapCeil !== undefined) { g.ceil = g.mapCeil; delete g.mapCeil; }
    }
    for (const module of modules) {
      const records = recordsOf(tileData, module);
      if (!records.length || broken.has(module)) continue;
      try {
        const context = ctx(records);
        const rings = module.collision?.(context);
        const decks = module.surfaces?.(context);
        const lids = module.ceilings?.(context);
        check(rings, decks, lids);
        const walkable = (decks || []).map(boxed), over = (lids || []).map(boxed);
        const raised = []; // this raises the camera's ceiling; collision only uses where the passage is
        if (module.passageClear) {
          for (const rec of records) {
            for (const g of rec.gaps) raised.push([g, passageCeiling(rec.rings, { ...g, c: Math.max(g.c, module.passageClear) }, heightAt, rec.top)]);
          }
        }
        // Nothing below can throw: a module that failed above has changed nothing.
        if (rings) {
          records[0].solid = { rings, gaps: [] };
          for (const rec of records.slice(1)) rec.solid = { rings: [], gaps: [] };
          low.push(...rings.filter(r => r.low));
        }
        surfaces.push(...walkable);
        ceilings.push(...over);
        if (lids) for (const rec of records) rec.ownCeil = true; // the module says what is over them
        for (const [g, ceil] of raised) { g.mapCeil = g.ceil; g.ceil = ceil; }
      } catch (e) { fail(module, e); }
    }
    tileData.surfaces = surfaces;
    tileData.ceilings = ceilings;
    tileData.walls = buildTileWalls(tileData.records, tileData.json, tileData.tx, tileData.tz);
    tileData.low = low;
    tileData.boomWalls = low.length ? buildTileWalls(tileData.records, tileData.json, tileData.tx, tileData.tz, { boom: true }) : null;
    // the low walls that are full walls to a camera from below, each with its own segments
    tileData.fromWalls = low.filter(r => r.from !== undefined)
      .map(r => ({ from: r.from, walls: buildTileWalls([{ rings: [r], gaps: [] }], null, tileData.tx, tileData.tz) }));
  }

  // The geometry goes with the tile. Materials are shared and stay.
  function dispose(group) {
    group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    for (const [module, object] of own.get(group) || []) if (shown.get(module) === object) shown.delete(module);
  }

  // Yields after each module, so that two are never built in one frame, and returns the tile's Group. A caller that gives
  // up half way calls return() on it.
  function* pieces(tileData) {
    const group = new THREE.Group(), built = [];
    own.set(group, built);
    let whole = false;
    try {
      for (const module of modules) {
        const records = recordsOf(tileData, module);
        if (!records.length) continue;
        let object = null;
        if (!broken.has(module)) {
          try {
            object = module.build(ctx(records));
            if (!object?.isObject3D) throw new Error('build must return an object to draw');
            object.name = `landmark:${module.id}`;
            shown.set(module, object);
            built.push([module, object]);
          } catch (e) {
            object = null;
            fail(module, e);
            prepare(tileData); // its walls and surfaces go: the footprint is solid again
          }
        }
        if (!object) {
          object = fallback({ tx: tileData.tx, tz: tileData.tz, records, json: tileData.json }, new Set());
        }
        group.add(object);
        yield;
      }
      whole = true;
      return group;
    } finally {
      if (!whole) dispose(group);
    }
  }

  return {
    name: 'landmarks',
    prepare,
    pieces,
    build(tileData) {
      const parts = pieces(tileData);
      let step;
      do step = parts.next(); while (!step.done);
      return step.value;
    },
    dispose,
    spawn(id, view = {}) {
      const module = modules.find(m => m.id === id);
      if (!module?.spawn || broken.has(module)) return null;
      try {
        return module.spawn({ ...ctx([]), ...view });
      } catch (e) {
        onError(module, e); // the building itself is unharmed: only the arrival falls back to the map's
        return null;
      }
    },
    list: () => modules.map(module => {
      let triangles = 0, drawCalls = 0;
      const object = shown.get(module);
      object?.traverse(o => {
        if (!o.isMesh) return;
        drawCalls++;
        triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      });
      return { id: module.id, present: !!object, triangles, drawCalls };
    }),
  };
}
