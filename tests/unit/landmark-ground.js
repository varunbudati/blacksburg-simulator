// Made-up ground and the map records the landmarks need, so that they can be built without the map data: a tilted plane,
// about as high as the real ground under Burruss Hall and the War Memorial.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import classic from '../../src/styles/classic.js';
import burrussHall from '../../src/landmarks/burruss-hall.js';
import warMemorial from '../../src/landmarks/war-memorial.js';
import laneStadium from '../../src/landmarks/lane-stadium.js';
import torgersenBridge from '../../src/landmarks/torgersen-bridge.js';
import newmanLibrary from '../../src/landmarks/newman-library.js';
import squires from '../../src/landmarks/squires.js';

export const heightAt = (x, z) => 8 - 0.02 * x + 0.01 * z;
const record = { id: 'r1074686', gaps: [{ ax: -145.9, az: -112.9, bx: -94.5, bz: -160.6, w: 3.8, c: 3, ceil: 13.5 }] };

// The records of tests/unit/records/<id>.json, raw as a tile holds them ({ tx, tz, b }), as the game decodes them.
export function fixture(id, ground = heightAt) {
  const json = JSON.parse(readFileSync(new URL(`records/${id}.json`, import.meta.url), 'utf8'));
  return decodeBuildings(json, json.tx, json.tz, ground);
}

export { record };
export const MODELS = { burruss: burrussHall, memorial: warMemorial };
// Lane Stadium, Torgersen Bridge, Newman Library and Squires, each with its own records. Not in MODELS: the dress tests of the first two count their parts.
export const PLACED = { lane: [laneStadium, 'r2417911'], torgersen: [torgersenBridge, 'r19275724'], newman: [newmanLibrary, 'r548450'], squires: [squires, 'w32937985'] };

// The geometry of one landmark; `dress` is the Realistic look's, left out for Classic.
export function built(name, dress) {
  const material = dress?.material ?? new THREE.MeshBasicMaterial();
  const [model, id] = PLACED[name] ?? [MODELS[name]];
  return model.build({ THREE, records: id ? fixture(id) : [record], heightAt, palette: classic.palette, material, dress }).geometry;
}
