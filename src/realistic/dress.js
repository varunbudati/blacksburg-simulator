// dress.js (Realistic): what the hand-built landmarks are handed in the Realistic look. Their mesh (Mesh3 in
// landmarks/shared.js) asks it what each surface is made of, and they call its hooks where the look adds shape.
import * as THREE from 'three';
import { SURFACES } from './surfaces.js';
import burruss from './burruss.js';
import memorial from './memorial.js';

// `detail` is 1, or 0 in the Smooth profile. `material` draws both landmarks.
export function landmarkDress(style, detail, material) {
  const made = new Map(Object.entries(SURFACES).map(([name, surface]) => {
    let rgb = null;
    if (!surface.classic) {
      const c = new THREE.Color(style.landmarks[name]);
      rgb = [c.r, c.g, c.b];
    }
    return [name, { ...surface, rgb }];
  }));
  return {
    fine: detail ? 2 : 1,          // how much shape there is room for
    material,
    // { rgb (null: keep the model's colour), layer, finish, scale, course, length, datum, contrast }
    vertex(name) {
      const m = made.get(name);
      if (!m) throw new Error(`a landmark polygon of no known material: ${name}`);
      return m;
    },
    burruss,
    memorial,
  };
}
