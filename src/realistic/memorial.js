// memorial.js (Realistic): the shape the War Memorial has beyond Classic's, and only a little of it: a chamfer and a
// shadow line on its copings, a nose on its treads, a mould over the chapel door, and a plain mould and painted shadow
// under each carving, whose faces the sun never reaches. Nothing carries words or devices, and the carvings themselves
// are the model's own. The models call these (landmarks/war-memorial.js, war-memorial-relief.js), which draw with
// Mesh3's own methods:
//
//   coping(M, C, plan, h0, top)     a cap over the plan from h0 to top, with its underside
//   nosing(M, C, p, q, h)           the front edge of a tread at height h; the drop is toward (q.b - p.b, p.a - q.a)
//   contact(M, C, face, s0, s1, h)  under a carving's ledge, from height h down
//   extras(M, C, L)                 after everything else

import { at, way, UP } from '../landmarks/war-memorial-frame.js';
import { grown, middle, DOOR, FORECOURT, doorHead } from '../landmarks/war-memorial.js';

const DOWN = [0, -1, 0];
const CHAMFER = 0.03, DRIP = 0.035;           // of a coping
const NOSE = 0.022, NOSE_DEEP = 0.04;         // of a tread

// The normal of the edge p-q of a plan that points away from the point `from`.
const away = (p, q, from) => {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
  return n[0] * (p[0] - from[0]) + n[1] * (p[1] - from[1]) < 0 ? [-n[0], -n[1]] : n;
};

// All inside the cap it replaces, so it meets its neighbours and the pylons as that does.
function coping(M, C, plan, h0, top) {
  const centre = middle(plan), chamfer = Math.min(CHAMFER, (top - h0) / 4), inset = grown(plan, -chamfer);
  const band = M.dress.fine > 1 ? Math.min(DRIP, (top - h0) / 3) : 0; // a darker band low down reads as a drip
  const shade = C.coping.clone().multiplyScalar(0.78);
  plan.forEach((p, i) => {
    const j = (i + 1) % plan.length, q = plan[j], [na, nb] = away(p, q, centre);
    const side = (lo, hi, colour) => M.poly([at(p, lo), at(q, lo), at(q, hi), at(p, hi)], way(na, nb), colour);
    if (band) side(h0, h0 + band, shade);
    side(h0 + band, top - chamfer, C.coping);
    M.poly([at(p, top - chamfer), at(q, top - chamfer), at(inset[j], top), at(inset[i], top)], way(na, nb, 1), C.coping);
  });
  M.poly(inset.map(p => at(p, top)), UP, C.coping);
  M.poly(plan.map(p => at(p, h0)), DOWN, C.coping);
}

// A small nose out over the riser, pale on top and shading the riser under it. Too small to tell in the Smooth profile.
function nosing(M, C, p, q, h) {
  if (M.dress.fine < 2) return;
  const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (long < 0.05) return;
  const along = [(q[0] - p[0]) / long, (q[1] - p[1]) / long], out = [along[1], -along[0]];
  const po = [p[0] + out[0] * NOSE, p[1] + out[1] * NOSE], qo = [q[0] + out[0] * NOSE, q[1] + out[1] * NOSE];
  const low = h - NOSE_DEEP;
  M.poly([at(p, h), at(q, h), at(qo, h), at(po, h)], UP, C.granite);
  M.poly([at(po, low), at(qo, low), at(qo, h), at(po, h)], way(...out), C.granite);
  M.poly([at(p, low), at(q, low), at(qo, low), at(po, low)], DOWN, C.granite);
  for (const [a, b, way_] of [[p, po, -1], [q, qo, 1]]) M.poly([at(a, low), at(b, low), at(b, h), at(a, h)], way(along[0] * way_, along[1] * way_), C.granite);
}

// The faces that carry the carvings are in shade all day, so the ledge's shadow is in the stone: a sloped mould under
// it, and below that a thin darker band on the slab, fading once. Like the carvings, the mould is lit as the wall is and
// drawn by its tones: lit from below it takes the colour of the ground and reads as another material.
function contact(M, C, face, s0, s1, h) {
  const tone = k => C.figure.clone().multiplyScalar(k);
  const fine = M.dress.fine > 1, mould = fine ? 0.09 : 0;
  M.block(face, s0, s1, h - mould - 0.05, h - mould, 0, 0.02, tone(0.66));
  if (!fine) return;
  M.block(face, s0 + 0.02, s1 - 0.02, h - mould - 0.11, h - mould - 0.05, 0, 0.015, tone(0.84));
  const foot = 0.035, lip = 0.17, low = h - mould;
  const [nx, , nz] = face.out, k = Math.hypot(mould, lip - foot);
  M.poly([face.at(s0, low, foot), face.at(s1, low, foot), face.at(s1, h, lip), face.at(s0, h, lip)], [(nx * mould) / k, -(lip - foot) / k, (nz * mould) / k], tone(0.8), face.out);
  M.poly([face.at(s0, low, 0), face.at(s1, low, 0), face.at(s1, low, foot), face.at(s0, low, foot)], DOWN, tone(0.68), face.out);
  for (const [s, k_] of [[s0, -1], [s1, 1]]) {
    M.poly([face.at(s, low, 0), face.at(s, low, foot), face.at(s, h, lip), face.at(s, h, 0)], face.along.map(v => v * k_), tone(0.86), face.out);
  }
}

// A bar standing out from the chapel's front to `a`: along `path`, rows of [b, lower edge, upper edge]. It goes back to
// `back`: the wall (0), or the face of the surround it lies on.
function bar(M, colour, path, a, back = 0) {
  const quad = (pts, out) => M.poly(pts, out, colour);
  for (let i = 1; i < path.length; i++) {
    const [b0, l0, u0] = path[i - 1], [b1, l1, u1] = path[i], w = b1 - b0;
    quad([at([a, b0], l0), at([a, b1], l1), at([a, b1], u1), at([a, b0], u0)], way(-1, 0));
    quad([at([a, b0], u0), at([a, b1], u1), at([back, b1], u1), at([back, b0], u0)], way(0, (u0 - u1) / w, 1));
    quad([at([a, b0], l0), at([a, b1], l1), at([back, b1], l1), at([back, b0], l0)], way(0, (l1 - l0) / w, -1));
  }
  for (const [[b, l, u], k] of [[path[0], -1], [path[path.length - 1], 1]]) quad([at([a, b], l), at([back, b], l), at([back, b], u), at([a, b], u)], way(0, k));
}

// The surround of the chapel door: a bead round its inner edge and a plain hood mould over it.
function extras(M, C) {
  const F = FORECOURT, S = DOOR.surround, EDGE = S + 0.22, N = 10;
  const rise = x => F + doorHead(Math.max(-S, Math.min(S, x)), S, DOOR.spring, DOOR.apex);
  const along = [-EDGE - 0.05, ...[...Array(N + 1).keys()].map(i => -S + (2 * S * i) / N), EDGE + 0.05];
  // the hood, over the top of the surround, turned down a little at both ends
  bar(M, C.coping, along.map(b => [b, rise(b) + 0.17, rise(b) + 0.27]), -0.11);
  for (const s of [-1, 1]) bar(M, C.coping, [s * (EDGE - 0.05), s * (EDGE + 0.05)].sort((p, q) => p - q).map(b => [b, rise(S) - 0.12, rise(S) + 0.17]), -0.1);
  if (M.dress.fine < 2) return;
  const bead = C.coping.clone().multiplyScalar(0.9);
  bar(M, bead, along.slice(1, -1).map(b => [b, rise(b) - 0.02, rise(b) + 0.04]), -0.075, -0.05);
  for (const s of [-1, 1]) bar(M, bead, [s * S, s * (S + 0.06)].sort((p, q) => p - q).map(b => [b, F - 0.05, rise(S) - 0.02]), -0.075, -0.05);
}

export default { coping, nosing, contact, extras };
