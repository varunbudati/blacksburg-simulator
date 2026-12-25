// Made-up buildings with a hand-made front, shared by the tests of the fronts. The house is 12 m by 8 m and its street
// wall looks south (+z), from x 0 on the left to x 12 on the right.
import * as THREE from 'three';
import { RealBatch } from '../../src/realistic/batch.js';
import { dressFor } from '../../src/realistic/rules.js';
import { addBuilding } from '../../src/world/buildings.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';

const V = (...p) => p.flat();
export const RING = [0, 0, 120, 0, 120, 80, 0, 80]; // decimetres
// a gable to the street: eaves at 6 m, its ridge at 9 m over the middle of the front
export const GABLE = { v: V([0, 0, 600], [60, 0, 900], [60, 80, 900], [0, 80, 600], [120, 0, 600], [120, 80, 600]), f: [[0, 1, 2, 3], [1, 4, 5, 2]] };
export const FLAT = { v: V([0, 0, 700], [120, 0, 700], [120, 80, 700], [0, 80, 700]), f: [[0, 1, 2, 3]] };

export const json = (f = FLAT, r = RING) => ({ id: 'w1', k: 'commercial', y: 0, y0: 0, h: 9, r: [r], f });
export const record = (f, r) => decodeBuildings({ b: [json(f, r)] }, 0, 0, () => 0)[0];

export const unit = (over = {}) => ({ w: 1, shop: 'recess', door: 0, transom: 'bar', bulkhead: null, band: null, awning: null, ...over });
export const entry = (over = {}) => ({
  id: 'w1', at: 'a made-up front', walls: [[0, 8, 12, 8]], from: 'photo', filled: [],
  wall: ['brick', 'buff'], trim: 'limestone', ground: 3.6, top: null,
  upper: [{ type: 'sash', floor: 3, from: 3.8, bay: 2, wide: 0.9, count: 4, at: 0.5, rows: null }],
  piers: [], cornice: 'band', units: [unit()], extras: [], ...over,
});

// The building drawn into a fresh batch, without any front.
export function drawn(rec = record()) {
  const B = new RealBatch();
  const d = dressFor(rec, { height: rec.top - rec.base, lv: 2, campus: false });
  const dress = { ...d, wall: [...d.wall], roof: [...d.roof], trim: [...d.trim] };
  B.begin(dress);
  addBuilding(B, rec, 2, () => dress);
  return { B, dress, rec };
}

export const geometry = (B) => B.mesh(new THREE.MeshBasicMaterial()).geometry;
export const vertex = (B, i) => ({
  x: B.P[3 * i], y: B.P[3 * i + 1], z: B.P[3 * i + 2], nz: B.N[3 * i + 2],
  u: B.F[4 * i], v: B.F[4 * i + 1], top: B.F[4 * i + 2], kind: B.F[4 * i + 3], type: B.M[3 * i + 1],
});
export const all = (B, from = 0) => Array.from({ length: B.n - from }, (_, k) => vertex(B, from + k));
