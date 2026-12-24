// war-memorial-relief.js: the carvings on the road faces of the pylons. Everything about their look is here.
//
// relief(M, C, s, spec, pair, number) draws one pylon's carving: M the mesh in the memorial's frame, C its colours,
// s the row (1 south-east, -1 north-west), spec the pylon as [a, inner |b|, outer |b|], pair whether two forms stand
// side by side, and number the pylon's, 1 to 8, counted from the road in each row in turn.
//
// Each carving is a shallow ledge, and on it one person standing quietly, or two side by side. The face is always in
// shade, where light tells nothing apart, so the form is drawn by the tone of the stone itself: fronts pale, turning
// sides darker, and sides that run back to the wall splayed a little, so that they show from the front as a narrow
// shadow along the outline.

import { face } from './shared.js';
import { COURT } from './war-memorial-frame.js';

const FEET = 1.07; // the top of the ledge, above the court
const DOWN = [0, -1, 0], UP = [0, 1, 0];

export function relief(M, C, s, spec, pair, number) {
  const [a, inner, outer] = spec, length = Math.hypot(0.25, outer - inner), run = outer - inner;
  // on the road face, which is a little out of square: s along it from the court side, p out of it
  const flat = face(a + 0.25, -s * inner, 0.25 / length, (-s * run) / length, run / length, (0.25 * s) / length);
  const wide = pair ? 1.14 : 0.62, from = 0.24, mid = from + wide / 2;
  M.block(flat, from - 0.06, from + wide + 0.06, COURT + 0.95, COURT + FEET, 0, 0.28, C.figure);
  M.block(flat, from - 0.03, from + wide + 0.03, COURT + 0.9, COURT + 0.95, 0, 0.2, C.lime.clone().multiplyScalar(0.72)); // the shadow under it
  // the Realistic look paints a band on the slab under the ledge, down from this height
  M.dress?.memorial.contact?.(M, C, flat, from - 0.03, from + wide + 0.03, COURT + 0.9);
  const tone = k => C.figure.clone().multiplyScalar(k);

  if (pair) {
    // close together, one taller; the other row is not a copy: the shorter stands first and holds the hands lower
    const tall = { scale: 1.012, broad: 1.01, hem: 1.22, arms: 'sides', turn: 0.014, bow: 0, shortNeck: true };
    const small = { scale: 0.945, broad: 0.955, hem: 1.34, arms: s > 0 ? 'joined' : 'low', turn: -0.022, bow: 0.012 };
    person(mid - 0.282, s > 0 ? tall : { ...small, turn: 0.022 });
    person(mid + 0.282, s > 0 ? small : { ...tall, turn: -0.014, hem: 1.26 });
  } else {
    // one build for all six; only the arms and the set of the head differ
    const place = (number - 1) % 4; // 0 at the road; every place has its pose, wherever the pair stands
    person(mid, { scale: 1, broad: 1.06, hem: 1.25, arms: ['low', 'joined', 'sides', 'low'][place], turn: [0, 0.01, -0.01, 0][place], bow: place === 3 ? 0.015 : 0 });
  }

  function person(c, { scale, broad, hem, arms, turn, bow, shortNeck = false }) {
    const point = ([x, h, p]) => flat.at(c + x * broad, COURT + FEET + (h - FEET) * scale, p);
    // Lit as the wall is, whichever way a facet turns: the tones alone model it, the same in both rows.
    const facet = (points, k, out = flat.out) => M.poly(points.map(point), out, tone(k), flat.out);
    const skin = (lower, upper, tones) => tones.forEach((k, i) => facet([lower[i], lower[i + 1], upper[i + 1], upper[i]], k));

    // Coat and upper arms are one piece. A cross-section is [height, half width, depth, arm]: with an arm, its front
    // stands proud of the chest and a narrow dark step parts the two; without one the three inner points fall together.
    const section = ([h, half, deep, arm]) => {
      const [chest, proud] = arm || [half * 0.6, deep];
      const side = (e, rim) => [[e * (half + rim), h, 0], [e * half, h, proud * 0.62], [e * (arm ? half - 0.035 : chest), h, proud],
        [e * (arm ? chest + 0.024 : chest), h, proud], [e * chest, h, deep]];
      return [...side(-1, 0.026), ...side(1, 0.038).reverse()];
    };
    const coat = (rows, step) => { // step: the tone of the line between arm and chest
      const rings = rows.map(section);
      for (let i = 1; i < rings.length; i++) skin(rings[i - 1], rings[i], [0.66, 0.92, 1.17, step, 1.12, step - 0.03, 1.17, 0.82, 0.58]);
      facet(rings[0], 0.55, DOWN);
    };

    // A band along a path in the face: [across, height, half width, depth, the depth its sides start from]. Paths run
    // upwards or left to right; the tones are those of the left or upper side, the front, the right or lower side.
    const band = (path, tones) => {
      const rings = path.map(([x, h, r, p, back = 0], i) => {
        const [x0, h0] = path[Math.max(0, i - 1)], [x1, h1] = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(x1 - x0, h1 - h0);
        const nx = (h1 - h0) / l, nh = (x0 - x1) / l; // across the band
        const q = (w, d) => [x + nx * w, h + nh * w, d];
        return [q(-r - 0.014, back), q(-r * 0.7, p), q(r * 0.7, p), q(r + 0.014, back)];
      });
      for (let i = 1; i < rings.length; i++) skin(rings[i - 1], rings[i], tones);
      return rings;
    };

    // a hand, or two joined: rows of [height, half width, depth] from the bottom up, closed back to the wall
    const hand = (x, rows, tones = [0.7, 1.17, 0.62]) => {
      const rings = rows.map(([h, r, d]) => [[x - r - 0.012, h, 0], [x - r, h, d], [x + r, h, d], [x + r + 0.012, h, 0]]);
      for (let i = 1; i < rings.length; i++) skin(rings[i - 1], rings[i], tones);
      facet(rings[rings.length - 1], 0.86, UP);
      facet(rings[0], 0.55, DOWN);
    };

    // legs and feet: each foot a wedge standing forward on the ledge, the top of the leg inside the coat
    for (const e of [-1, 1]) {
      band([[e * 0.098, FEET, 0.086, 0.26], [e * 0.096, 1.125, 0.083, 0.242], [e * 0.09, 1.17, 0.079, 0.138], [e * 0.09, hem + 0.02, 0.081, 0.115]], [0.7, 1.08, 0.64]);
    }

    // shoulders and neck base are the same in every pose
    const top = [[2.62, 0.254, 0.16, [0.142, 0.182]], [2.715, 0.192, 0.15], [2.775, shortNeck ? 0.09 : 0.084, 0.116]];
    if (arms === 'sides') {
      // the sleeves narrow to the wrist, and each hand goes on from it in one line, against the coat
      coat([[hem, 0.192, 0.145], [1.89, 0.19, 0.142], [1.935, 0.214, 0.14, [0.154, 0.158]], ...top], 0.72);
      // in the sleeve's own side and front tones, so that arm and hand are one
      for (const e of [-1, 1]) hand(e * 0.19, [[1.79, 0.017, 0.152], [1.99, 0.027, 0.157]], [0.92, 1.12, 0.82]);
    } else {
      // upper arms to the elbow, forearms lying on the body and running into the one mass of the two hands
      const low = arms === 'low', wrist = low ? 1.96 : 2.13;
      coat([[hem, 0.192, 0.145], [2.17, 0.172, 0.142], [2.23, 0.242, 0.14, [0.146, 0.18]], ...top], 0.82);
      for (const e of [-1, 1]) {
        const path = [[e * 0.186, low ? 2.255 : 2.24, 0.056, 0.176, 0.09], [e * 0.036, wrist + 0.004, 0.04, 0.232, 0.13]];
        const rings = band(e < 0 ? path : path.reverse(), [0.96, 1.17, 0.66]); // pale above, a shadow only underneath
        const outward = flat.along.map((v, i) => e * v + (i === 1 ? 0.6 : 0));
        facet(rings[e < 0 ? 0 : 1], 0.8, outward); // the elbow end
      }
      hand(0, [[wrist - 0.072, 0.036, 0.222], [wrist - 0.032, 0.066, 0.237], [wrist + 0.038, 0.062, 0.234]]);
    }

    // Neck and head in one: a shadow only under the chin, and the hair hardly darker than the face. The taller of a
    // pair has less neck, so the head sits down into the shoulders.
    const drop = shortNeck ? 0.029 : 0, thick = shortNeck ? 0.009 : 0.004;
    const head = [ // height, half width, depth
      [2.775, shortNeck ? 0.09 : 0.084, 0.116], [2.832, 0.077 + thick, 0.116], [2.862, 0.079, 0.162], [2.925, 0.104, 0.174], [3.04, 0.115, 0.176], [3.1, 0.094, 0.162], [3.137, 0.047, 0.125],
    ].map(([h, half, deep], i) => {
      const x = turn * Math.min(1, i / 2), y = (i > 1 ? h - bow : h) - (i ? drop : 0);
      return [[x - half - 0.014, y, 0], [x - half, y, deep * 0.6], [x - half * 0.66, y, deep], [x + half * 0.66, y, deep], [x + half, y, deep * 0.6], [x + half + 0.022, y, 0]];
    });
    const neck = [0.7, 0.92, 1.1, 0.78, 0.62], chin = [0.58, 0.64, 0.7, 0.6, 0.55], cheek = [0.66, 0.88, 1.17, 0.8, 0.6], hair = [0.65, 0.86, 1.13, 0.79, 0.6];
    [neck, chin, cheek, cheek, hair, hair].forEach((tones, i) => skin(head[i], head[i + 1], tones));
    facet(head[head.length - 1], 1.1, UP);
  }
}
