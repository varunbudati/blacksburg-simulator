// rules.js: what each building is made of. A stand-in for now: every building is the same stone hall.
import { rgb } from '../world/batch.js';
import realistic from '../styles/realistic.js';

export const LAYER = { stone: 0, brick: 1, darkBrick: 2, siding: 3, plaster: 4, concrete: 5, metal: 6, shingle: 7, slate: 8, gravel: 9 };

export function dressFor(rec, { height, lv, campus }) {
  const m = realistic.materials, part = (hex, layer) => ({ col: rgb(hex), layer });
  return {
    cls: 'civic',
    wall: rgb(m.stone), roof: rgb(m.slate), flat: rgb(m.slate), trim: rgb(m.trim),
    wallLayer: LAYER.stone, roofLayer: LAYER.slate, flatLayer: LAYER.gravel, trimLayer: LAYER.concrete,
    windowType: 1, style: [3.2, 1, 2.7, 0], seed: 0,
    door: { type: 'hall', ...part(m.door, LAYER.plaster) },
    glass: part(m.slate, LAYER.plaster), step: part(m.trim, LAYER.concrete), post: part(m.trim, LAYER.plaster),
    porch: false, chimney: null, eave: 0, cornice: null,
  };
}
