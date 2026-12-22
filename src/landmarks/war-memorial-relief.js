// war-memorial-relief.js: the carvings on the road faces of the pylons. Everything about their look is here.
//
// relief(M, C, s, spec, pair, number) draws one pylon's carving: M the mesh in the memorial's frame, C its colours,
// s the row (1 south-east, -1 north-west), spec the pylon as [a, inner |b|, outer |b|], pair whether two forms stand
// side by side, and number the pylon's, 1 to 8, so that one may differ from another.

import { face } from './shared.js';
import { COURT } from './war-memorial-frame.js';

// The carving on a pylon's road face: a shallow ledge, and on it one calm standing form, or two side by side. Each is
// one continuous shape with chamfered edges that narrows upward, in the pylon's own stone and only a little lighter.
// [height above the court, half width, depth] from the feet to the crown.
const FORM = [[1.07, 0.29, 0.17], [1.5, 0.27, 0.18], [2.05, 0.26, 0.17], [2.42, 0.31, 0.19], [2.62, 0.25, 0.16], [2.74, 0.12, 0.13], [2.9, 0.15, 0.16], [3.06, 0.11, 0.13], [3.12, 0.05, 0.08]];
export function relief(M, C, s, spec, pair, number) {
  const [a, inner, outer] = spec, length = Math.hypot(0.25, outer - inner);
  // on the road face, which is a little out of square: s along it from the court side, p out of it
  const run = outer - inner;
  const flat = face(a + 0.25, -s * inner, 0.25 / length, (-s * run) / length, run / length, (0.25 * s) / length);
  const wide = pair ? 1.12 : 0.6, from = 0.24, mid = from + wide / 2;
  M.block(flat, from - 0.06, from + wide + 0.06, COURT + 0.95, COURT + 1.07, 0, 0.28, C.figure);
  M.block(flat, from - 0.03, from + wide + 0.03, COURT + 0.9, COURT + 0.95, 0, 0.2, C.lime.clone().multiplyScalar(0.72)); // the shadow under it
  const towards = (x, y) => flat.along.map((v, i) => v * x + flat.out[i] * y);
  const figure = (c, scale) => {
    // the section at one height, round the front from one side to the other: [across, out]
    const ring = ([h, half, deep]) => [[-half, 0], [-half, deep * 0.5], [-half * 0.5, deep], [half * 0.5, deep], [half, deep * 0.5], [half, 0]]
      .map(([x, p]) => flat.at(c + x * scale, COURT + h, p));
    const sides = [towards(-1, 0), towards(-0.6, 0.8), flat.out, towards(0.6, 0.8), towards(1, 0)];
    const tones = [0.8, 0.9, 1, 0.9, 0.8];
    for (let i = 1; i < FORM.length; i++) {
      const lower = ring(FORM[i - 1]), upper = ring(FORM[i]);
      sides.forEach((out, k) => M.poly([lower[k], lower[k + 1], upper[k + 1], upper[k]], out, C.figure.clone().multiplyScalar(tones[k])));
    }
    M.poly(ring(FORM[0]), [0, -1, 0], C.figure);
    M.poly(ring(FORM[FORM.length - 1]), [0, 1, 0], C.figure);
  };
  if (pair) { figure(mid - 0.29, 0.92); figure(mid + 0.29, 0.92); }
  else figure(mid, 1);
}
