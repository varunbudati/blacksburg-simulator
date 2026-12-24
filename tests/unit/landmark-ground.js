// Made-up ground and the one map record Burruss Hall needs, so that both landmarks can be built without the map data: a
// tilted plane, about as high as the real ground under each of them.
import * as THREE from 'three';
import classic from '../../src/styles/classic.js';
import burrussHall from '../../src/landmarks/burruss-hall.js';
import warMemorial from '../../src/landmarks/war-memorial.js';

export const heightAt = (x, z) => 8 - 0.02 * x + 0.01 * z;
const record = { id: 'r1074686', gaps: [{ ax: -145.9, az: -112.9, bx: -94.5, bz: -160.6, w: 3.8, c: 3, ceil: 13.5 }] };

export { record };
export const MODELS = { burruss: burrussHall, memorial: warMemorial };

// The geometry of one landmark; `dress` is the Realistic look's, left out for Classic.
export function built(name, dress) {
  const material = dress?.material ?? new THREE.MeshBasicMaterial();
  return MODELS[name].build({ THREE, records: [record], heightAt, palette: classic.palette, material, dress }).geometry;
}
