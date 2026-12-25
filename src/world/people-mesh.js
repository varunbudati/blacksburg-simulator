// people-mesh.js: the walker's figure, built in code, one geometry for each level of detail.
//
// The figure is a set of lofts: rings of points one above another (along the foot, one before another), each closed or
// left open where another piece covers it. A limb's two halves both run a little past their joint and are rounded off
// there, so a bent knee or elbow shows no gap. The clothes' folds are the shape of the rings: a hem that bunches, a knee,
// a trouser leg breaking on the shoe.
import * as THREE from 'three';
import { BODY, PART, ROLE, OPT, HEAD, CUT } from '../shared/people-look.js';

// Triangles gathered into one geometry. `tag` is [part, role, opt] for every point of a piece.
function builder() {
  const position = [], tags = [], index = [], joints = [];
  const point = (p, tag) => { position.push(p[0], p[1], p[2]); tags.push(tag); return tags.length - 1; };
  const at = (i) => position.slice(3 * i, 3 * i + 3);
  const tri = (a, b, c) => {
    const p = at(a), u = at(b).map((v, k) => v - p[k]), w = at(c).map((v, k) => v - p[k]);
    if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) > 1e-9) index.push(a, b, c);
  };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); }; // round its edge, anticlockwise seen from outside

  // Rows of points, each row running clockwise seen from the end the rows run towards (as `ring` does, seen from above).
  // `wrap` closes a row on itself; `from` and `to` close the first and the last row on one point.
  // The row numbered `joint` sits on a knee or an elbow: it is lit as a plain tube there, so the two halves meet unseen.
  function loft(rows, tag, { wrap = true, from = null, to = null, joint = null } = {}) {
    const ids = rows.map((row) => row.map((p) => point(p, tag)));
    if (joint !== null) joints.push(...ids.at(joint));
    const n = ids[0].length, last = wrap ? n : n - 1;
    for (let j = 0; j + 1 < ids.length; j++) {
      for (let k = 0; k < last; k++) quad(ids[j][k], ids[j + 1][k], ids[j + 1][(k + 1) % n], ids[j][(k + 1) % n]);
    }
    for (const [apex, row, up] of [[from, ids[0], false], [to, ids[ids.length - 1], true]]) {
      if (!apex) continue;
      const tip = point(apex, tag);
      for (let k = 0; k < last; k++) {
        if (up) tri(row[(k + 1) % n], row[k], tip);
        else tri(row[k], row[(k + 1) % n], tip);
      }
    }
    return ids;
  }
  // A flat piece with its own points, so its edges stay sharp. `both` shows it from behind too.
  function flat(corners, tag, both = false) {
    const make = (list) => {
      const ids = list.map((p) => point(p, tag));
      for (let k = 2; k < ids.length; k++) tri(ids[0], ids[k - 1], ids[k]);
    };
    make(corners);
    if (both) make([...corners].reverse());
  }

  function geometry() {
    // only the points some face uses: a row of a shell may close up to nothing
    const used = [...new Set(index)].sort((a, c) => a - c), to = new Map(used.map((old, i) => [old, i]));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(used.flatMap(at), 3));
    geo.setIndex(index.map((i) => to.get(i)));
    geo.computeVertexNormals();
    const normal = geo.getAttribute('normal');
    for (const i of joints.filter((old) => to.has(old)).map((old) => to.get(old))) {
      const x = normal.getX(i), z = normal.getZ(i), l = Math.hypot(x, z);
      normal.setXYZ(i, x / l, 0, z / l);
    }
    ['aPart', 'aRole', 'aOpt'].forEach((name, k) => {
      geo.setAttribute(name, new THREE.Float32BufferAttribute(used.map((i) => tags[i][k]), 1));
    });
    geo.computeBoundingSphere();
    return geo;
  }
  return { loft, flat, geometry };
}

const tag = (part, role, opt = OPT.always) => [PART[part], ROLE[role], opt];

// A level ring of n points round (x, y, z): half as wide as rx, reaching `front` forward and `back` behind. Below 1,
// `square` flattens the sides, as a chest is flatter than a tube. Point 0 is the front.
function ring(n, y, rx, front, back = front, x = 0, z = 0, square = 1) {
  return Array.from({ length: n }, (_, k) => {
    const a = 2 * Math.PI * k / n, s = Math.sin(a), c = Math.cos(a);
    return [x + rx * Math.sign(s) * Math.abs(s) ** square, y, z - (c > 0 ? front : back) * Math.sign(c) * Math.abs(c) ** square];
  });
}

// ---- the body, from the neck down ----

// The top: [height, half width, front, back], from the hem up. It ends at the neck.
const TORSO = {
  0: [[0.492, 0.106, 0.069, 0.068], [0.520, 0.104, 0.069, 0.067],
    [0.690, 0.097, 0.068, 0.058], [0.755, 0.110, 0.072, 0.064], [0.803, 0.128, 0.054, 0.058], [0.832, 0.092, 0.042, 0.048],
    [0.846, 0.042, 0.030, 0.037]],
  1: [[0.492, 0.111, 0.064, 0.064], [0.575, 0.086, 0.055, 0.053], [0.740, 0.108, 0.070, 0.063], [0.812, 0.122, 0.050, 0.056],
    [0.848, 0.038, 0.028, 0.034]],
  2: [[0.490, 0.101, 0.062, 0.062], [0.800, 0.122, 0.064, 0.062], [0.850, 0.040, 0.030, 0.032]],
};

function torso(b, level) {
  const n = [8, 6, 4][level];
  const rows = TORSO[level].map(([y, rx, front, back]) => ring(n, y, rx, front, back, 0, 0, level < 2 ? 0.8 : 1));
  b.loft(rows, tag('body', 'top'), level < 2 ? { to: [0, rows.at(-1)[0][1] + 0.004, 0.002] } : {});
  // the seat and the fork of the trousers, under the hem
  const seat = [ring(6, 0.495, 0.074, 0.040, 0.050, 0, 0, 0.8), ring(6, 0.535, 0.086, 0.050, 0.056, 0, 0, 0.8)];
  if (level === 0) b.loft(seat, tag('body', 'trousers'));
}

function legs(b, level) {
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const x = s * BODY.hipX, thigh = tag(`thigh${side}`, 'trousers'), shin = tag(`shin${side}`, 'trousers');
    const knee = BODY.kneeY;
    if (level === 0) {
      const r = (y, rx, front, back, n = 6) => ring(n, y, rx, front, back, x);
      b.loft([r(knee, 0.034, 0.036, 0.033), r(0.380, 0.041, 0.042, 0.041), r(0.522, 0.040, 0.045, 0.052)],
        thigh, { from: [x, knee - 0.033, -0.001], joint: 0 });
      // calf, the leg's fall, and the cloth breaking on the shoe
      b.loft([r(0.042, 0.032, 0.036, 0.033, 5), r(0.068, 0.028, 0.029, 0.029, 5), r(0.185, 0.033, 0.027, 0.041, 5), r(knee, 0.034, 0.036, 0.033, 5)],
        shin, { to: [x, knee + 0.031, -0.002], joint: -1 });
    } else if (level === 1) {
      const r = (y, rx) => ring(4, y, rx * 1.2, rx * 1.2, rx * 1.2, x);
      b.loft([r(knee, 0.031), r(0.515, 0.031)], thigh, { joint: 0 });
      b.loft([r(0.042, 0.027), r(knee, 0.031)], shin, { to: [x, knee + 0.028, 0], joint: -1 });
    } else {
      const r = (y, rx) => ring(3, y, rx, rx, rx, x);
      b.loft([r(0.262, 0.040), r(0.495, 0.030)], thigh, { joint: 0 });
      b.loft([r(0.004, 0.034), r(0.280, 0.040)], shin, { joint: -1 }); // down to the ground: its foot is thin from the side
    }
  }
}

// ---- shoes and boots ----

// A cross-section of a shoe at z, seen from its heel: flat sole, its sides, its top.
const section = (x, z, w, h, top = 0.6) => [[x - w, 0, z], [x + w, 0, z], [x + w, h * 0.55, z], [x + w * top, h, z], [x - w * top, h, z], [x - w, h * 0.55, z]];

function feet(b, level) {
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const x = s * BODY.hipX, shoe = tag(`foot${side}`, 'shoes'), heel = BODY.heelZ, toe = BODY.toeZ;
    if (level === 0) {
      // sections run towards the toe (-z), so each row goes anticlockwise seen from there
      const rows = [[heel, 0.021, 0.036], [0.000, 0.025, 0.050], [-0.092, 0.027, 0.027], [toe, 0.017, 0.013]]
        .map(([z, w, h]) => section(x, z, w, h).map((p, i, all) => all[(7 - i) % 6]));
      b.flat([...rows[0]].reverse(), shoe);
      for (let j = 0; j + 1 < rows.length; j++) {
        for (let k = 0; k < 6; k++) b.flat([rows[j][k], rows[j][(k + 1) % 6], rows[j + 1][(k + 1) % 6], rows[j + 1][k]], shoe);
      }
      b.flat(rows.at(-1), shoe);
      // a boot: a shaft over the ankle, outside the trouser leg
      const r = (y, rx, front, back) => ring(4, y, rx * 1.4, front * 1.3, back * 1.3, x, 0.002);
      b.loft([r(0.026, 0.029, 0.040, 0.034), r(0.092, 0.031, 0.034, 0.032)], tag(`shin${side}`, 'shoes', OPT.boot));
    } else {
      const sole = [[x - 0.028, 0, heel], [x + 0.028, 0, heel], [x + 0.030, 0, toe], [x - 0.030, 0, toe]];
      if (level === 2) {
        b.flat([[x + 0.03, 0, toe], [x - 0.03, 0, toe], [x, 0.05, 0]], shoe);
        b.flat([[x - 0.03, 0, heel], [x + 0.03, 0, heel], [x, 0.05, 0]], shoe);
        continue;
      }
      const top = [[x - 0.022, 0.048, heel - 0.004], [x + 0.022, 0.048, heel - 0.004], [x + 0.022, 0.024, toe + 0.008], [x - 0.022, 0.024, toe + 0.008]];
      const [a, d, e, f] = sole, [g, h, i, j] = top;
      b.flat([g, h, i, j], shoe);
      b.flat([a, d, h, g], shoe);   // heel
      b.flat([e, f, j, i], shoe);   // toe
      b.flat([d, e, i, h], shoe);
      b.flat([f, a, g, j], shoe);
    }
  }
}

// ---- arms and hands ----

function arms(b, level) {
  const { shoulderX: sx, shoulderY: sy, elbowY: ey } = BODY;
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const upper = tag(`upperArm${side}`, 'top'), fore = tag(`foreArm${side}`, 'top'), skin = tag(`foreArm${side}`, 'skin');
    if (level === 2) {
      const r = (y, rad, x) => ring(3, y, rad, rad, rad, s * x);
      b.loft([r(ey - 0.008, 0.025, sx + 0.012), r(sy - 0.008, 0.019, sx - 0.023)], upper);
      b.loft([r(0.485, 0.019, sx + 0.020), r(ey + 0.008, 0.025, sx + 0.012)], fore);
      b.loft([r(0.485, 0.017, sx + 0.020)], skin, { from: [s * (sx + 0.021), 0.405, 0] });
      continue;
    }
    const n = level === 0 ? 5 : 4, r = (y, rx, x, rz = rx, z = 0) => ring(n, y, rx, rz, rz, s * x, z);
    const elbow = r(ey, 0.0235, sx + 0.012);
    // the sleeve: round at the shoulder, fuller below the elbow, gathered at the wrist
    if (level === 0) {
      b.loft([elbow, r(sy - 0.030, 0.029, sx), r(sy - 0.006, 0.019, sx - 0.014)],
        upper, { to: [s * (sx - 0.026), sy + 0.010, 0], joint: 0 });
      b.loft([r(0.488, 0.0175, sx + 0.019), r(0.592, 0.027, sx + 0.014), elbow], fore, { to: [s * (sx + 0.012), ey + 0.022, 0], joint: -1 });
    } else {
      b.loft([elbow, r(sy - 0.008, 0.019, sx - 0.024)], upper, { joint: 0 });
      b.loft([r(0.488, 0.020, sx + 0.019), elbow], fore, { to: [s * (sx + 0.012), ey + 0.022, 0], joint: -1 });
    }
    // the hand: thin across, the fingers together and a little curled towards the leg, the thumb before them
    const wx = sx + 0.019;
    if (level === 0) {
      b.loft([r(0.440, 0.0115, wx - 0.002, 0.021, -0.003), r(0.492, 0.0095, wx, 0.0125)],
        skin, { from: [s * (wx - 0.008), 0.400, -0.002] });
      const t = [[s * (wx - 0.006), 0.474, -0.012], [s * (wx - 0.010), 0.436, -0.031], [s * (wx - 0.001), 0.452, -0.017], [s * (wx - 0.014), 0.455, -0.014]];
      for (const [i, j, k] of [[0, 2, 1], [0, 1, 3], [2, 3, 1]]) b.flat(s > 0 ? [t[i], t[j], t[k]] : [t[i], t[k], t[j]], skin);
    } else {
      b.loft([r(0.450, 0.010, wx - 0.002, 0.020)], skin, { from: [s * (wx - 0.006), 0.404, 0], to: [s * wx, 0.492, 0] });
    }
  }
}

// ---- the head ----

// Rings of the head: [height, half width, front, back, how far the ring's middle is forward (-z)].
const SKULL = [[0.871, 0.022, 0.032, 0.016, -0.014], [0.890, 0.036, 0.048, 0.038, -0.005], [0.912, 0.040, 0.050, 0.047, -0.003],
  [0.936, 0.043, 0.051, 0.056, 0], [0.966, 0.042, 0.049, 0.057, 0], [0.988, 0.025, 0.028, 0.035, 0.002]];
const CROWN = 1.000;

// The head's ring at any height between its chin and its crown.
function skullAt(y) {
  let i = 0;
  while (i < SKULL.length - 2 && y > SKULL[i + 1][0]) i++;
  const a = SKULL[i], c = SKULL[i + 1], t = Math.min(1, Math.max(0, (y - a[0]) / (c[0] - a[0])));
  return a.map((v, k) => v + (c[k] - v) * t);
}
// The point of the head at height y in direction a (0 the face, clockwise seen from above), stood off by `off`.
function skin(a, y, off) {
  const [, rx, front, back, z] = skullAt(y), s = Math.sin(a), c = Math.cos(a);
  return [(rx + off) * s, y, z - ((c > 0 ? front : back) + off) * c];
}

function head(b, level) {
  const skinTag = tag('head', 'skin');
  if (level === 2) {
    // a block of three sides: the face flat to the front, the two behind it and the crown hair
    const low = [[-0.040, 0.845, -0.036], [0.040, 0.845, -0.036], [0, 0.850, 0.050]];
    const high = [[-0.038, 0.945, -0.034], [0.038, 0.945, -0.034], [0, 0.972, 0.052]];
    const hair = tag('head', 'hair'), top = [0, CROWN + 0.003, 0.002];
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3;
      b.flat([low[next], low[k], high[k], high[next]], k === 0 ? skinTag : hair);
      b.flat([high[next], high[k], top], hair);
    }
    return;
  }
  const n = level === 0 ? 8 : 6, rows = level === 0 ? SKULL : [[0.874, 0.031, 0.040, 0.033, -0.004], SKULL[3], SKULL[4]];
  const rings = rows.map(([y, rx, front, back, z]) => ring(n, y, rx, front, back, 0, z));
  const ends = { from: [0, 0.867, -0.016], to: [0, CROWN - 0.001, 0.002] };
  if (level > 0) {
    // a neck of three sides, up into the head
    b.loft([ring(3, 0.836, 0.028, 0.032, 0.050), ring(3, 0.884, 0.026, 0.030, 0.048)], skinTag);
    // the further level's styles have fewer sides than the head, so the back of its skull, nape and all, is hair already
    const jaw = rings.slice(0, 2);
    b.loft(jaw.map((r) => [r[4], r[5], r[0], r[1], r[2]]), skinTag, { from: ends.from, wrap: false });
    b.loft(jaw.map((r) => r.slice(2, 5)), tag('head', 'hair'), { from: ends.from, wrap: false });
    const skull = rings.slice(1);
    b.loft(skull.map((r) => [r[5], r[0], r[1]]), skinTag, { to: ends.to, wrap: false });
    b.loft(skull.map((r) => r.slice(1, 6)), tag('head', 'hair'), { to: ends.to, wrap: false });
    return;
  }
  b.loft(rings, skinTag, ends);
  // the neck runs up into the head
  b.loft([ring(5, 0.838, 0.031, 0.030, 0.032), ring(5, 0.892, 0.027, 0.028, 0.030)], skinTag);
  const eyes = tag('head', 'eyes');
  for (const s of [-1, 1]) {
    // a dark patch each, a hair off the face
    const p = (dx, y) => skin(s * dx, y, 0.0022);
    const corners = [p(0.23, 0.932), p(0.44, 0.933), p(0.43, 0.940), p(0.24, 0.940)];
    b.flat(s > 0 ? [...corners].reverse() : corners, eyes);
    // and an ear
    const ear = [[s * 0.040, 0.946, 0.000], [s * 0.046, 0.938, 0.012], [s * 0.041, 0.912, 0.004]];
    b.flat(s > 0 ? ear : [ear[0], ear[2], ear[1]], skinTag, true);
  }
  // the nose
  const tip = [0, 0.914, -0.058], bridge = [0, 0.940, -0.049], under = [0, 0.908, -0.050];
  for (const s of [-1, 1]) {
    const wing = [s * 0.007, 0.910, -0.048];
    b.flat(s > 0 ? [bridge, wing, tip] : [bridge, tip, wing], skinTag);
    b.flat(s > 0 ? [tip, wing, under] : [tip, under, wing], skinTag);
  }
}

// ---- hair, hats and hoods ----

// A shell over the head. `edge` is where it ends, going round from the face to the nape: [at the face, beside it, over the
// ear, behind the ear, at the nape], mirrored on the other side. `off` is how far it stands off the head, `top` the height
// of its crown; below the jaw it hangs straight and spreads by `flare`. `rows` are the heights it bends at, those of the
// head's own rings, so that no scalp shows through it; without a crown it is a band only.
function shell(b, level, to, { edge, off, top, flare = 0, rows = [0.966, 0.990], crown = true }) {
  // the further level has fewer sides than its head, so it stands a little further off
  const n = level === 0 ? 8 : 5, stand = level === 0 ? off : off + 0.007;
  // the edge at any angle from the face, between the five given at every 45 degrees
  const edgeAt = (a) => {
    const t = (Math.PI - Math.abs(Math.PI - a)) / (Math.PI / 4), i = Math.min(3, Math.floor(t));
    return edge[i] + (edge[i + 1] - edge[i]) * (t - i);
  };
  const grid = [0, ...(level === 0 ? rows : [0.972])].map((level_, j) => Array.from({ length: n }, (_, k) => {
    const a = 2 * Math.PI * k / n, low = edgeAt(a), y = Math.max(low, level_);
    const hang = Math.max(0, 0.905 - y);
    const p = skin(a, Math.min(Math.max(y, 0.905), 0.992), stand + flare * hang);
    p[1] = y;
    if (y < 0.86) p[2] = Math.max(p[2], (y < 0.85 ? 0.078 : 0.024) + flare * hang) * (Math.cos(a) < 0.2 ? 1 : 0.3); // behind the shoulders, clear of the back
    return p;
  }));
  b.loft(grid, to, crown ? { to: [0, top, 0.006] } : {});
}

// The inside of what hangs behind the neck, so that nothing can be seen through it from the front.
function lining(b, to, low, half, back) {
  b.flat([[half, low, back], [-half, low, back], [-0.044, 0.945, 0.012], [0.044, 0.945, 0.012]], to);
}

// A hood: up round the back and sides, open in front from the chin to the brow. Its rim stands beside the face, not before
// it, and is lined back to the head, so that nothing is seen through it.
function hood(b, level) {
  const to = tag('head', 'top', OPT.head + HEAD.hood);
  const angles = (level === 0 ? [62, 100, 140, 180, 220, 260, 298] : [65, 115, 180, 245, 295]).map((d) => d * Math.PI / 180);
  const row = (y, off) => angles.map((a) => {
    const p = skin(a, Math.min(Math.max(y, 0.905), 0.990), off);
    p[1] = y;
    if (y < 0.905) { p[0] *= 1.3; p[2] = Math.max(p[2], 0.006); } // down on the shoulders
    return p;
  });
  // a round crown: the last row high and wide, the peak low over it
  const rows = level === 0 ? [row(0.842, 0.030), row(0.950, 0.022), row(0.996, 0.019)] : [row(0.842, 0.032), row(0.986, 0.024)];
  const peak = [0, 1.015, 0.008], brow = [0, 0.992, -0.050];
  b.loft(rows, to, { wrap: false, to: peak });
  // its brow, over the face
  const top = rows.at(-1);
  b.flat([top[0], brow, peak], to);
  b.flat([brow, top.at(-1), peak], to);
  // the lining, beside the face and under the brow
  const [right, left] = [0, angles.length - 1].map((k) => rows.map((r) => ({ rim: r[k], head: skin(angles[k], Math.max(r[k][1], 0.890), -0.006) })));
  for (let j = 0; j + 1 < rows.length; j++) {
    b.flat([right[j].rim, right[j].head, right[j + 1].head, right[j + 1].rim], to);
    b.flat([left[j].head, left[j].rim, left[j + 1].rim, left[j + 1].head], to);
  }
  b.flat([brow, right.at(-1).head, left.at(-1).head], to);
  b.flat([brow, right.at(-1).rim, right.at(-1).head], to);
  b.flat([brow, left.at(-1).head, left.at(-1).rim], to);
}

function heads(b, level) {
  const at = (h) => OPT.head + h;
  if (level === 2) {
    // beyond forty metres a style is what it adds to that: how high the crown stands and how far down the back it comes
    const sheet = (h, role, corners) => b.flat(corners, tag('head', role, at(h)));
    // wider than the head, point down: seen from in front as well as from behind, for the price of one side of a quad
    const drop = (h, role, y, half, back) => b.flat([[-half, 0.958, 0.046], [0, y, back], [half, 0.958, 0.046]], tag('head', role, at(h)), true);
    sheet(HEAD.short, 'hair', [[-0.040, 0.975, 0.040], [0.040, 0.975, 0.040], [0, 1.008, 0.006]]);
    drop(HEAD.bob, 'hair', 0.810, 0.072, 0.060);
    drop(HEAD.long, 'hair', 0.740, 0.074, 0.078);
    sheet(HEAD.tied, 'hair', [[-0.024, 0.950, 0.056], [0, 0.855, 0.076], [0.024, 0.950, 0.056]]);
    for (const [h, top] of [[HEAD.cap, 1.012], [HEAD.beanie, 1.022]]) {
      const peak = [0, top, 0.002], r = 0.045;
      sheet(h, 'bag', [[r, 0.960, -0.041], [-r, 0.960, -0.041], peak]);
      sheet(h, 'bag', [[-r, 0.955, 0.046], [r, 0.955, 0.046], peak]);
    }
    drop(HEAD.hood, 'top', 0.790, 0.074, 0.066);
    return;
  }
  const short = { edge: [0.974, 0.970, 0.944, 0.905, 0.893], off: 0.009, top: 1.012 };
  shell(b, level, tag('head', 'hair', at(HEAD.short)), short);
  shell(b, level, tag('head', 'hair', at(HEAD.bob)), { edge: [0.970, 0.955, 0.878, 0.866, 0.866], off: 0.012, top: 1.014, flare: 0.14, rows: [0.908, 0.966, 0.990] });
  lining(b, tag('head', 'hair', at(HEAD.bob)), 0.868, 0.048, 0.030);
  shell(b, level, tag('head', 'hair', at(HEAD.long)), { edge: [0.971, 0.945, 0.862, 0.775, 0.750], off: 0.011, top: 1.013, flare: 0.16, rows: [0.908, 0.966, 0.990] });
  lining(b, tag('head', 'hair', at(HEAD.long)), 0.790, 0.052, 0.074);

  // tied back: drawn close to the head, with a tail from the back of it
  const tied = tag('head', 'hair', at(HEAD.tied));
  shell(b, level, tied, { ...short, edge: [0.976, 0.968, 0.930, 0.900, 0.890], off: 0.0085 });
  const tail = (y, z, rx, rz) => ring(level === 0 ? 4 : 3, y, rx, rz, rz, 0, z);
  b.loft(level === 0
    ? [tail(0.872, 0.074, 0.012, 0.010), tail(0.915, 0.080, 0.022, 0.019), tail(0.955, 0.064, 0.016, 0.014)]
    : [tail(0.910, 0.078, 0.022, 0.018)],
  tied, { from: [0, 0.846, 0.068], to: [0, 0.968, 0.052] });

  // a cap and a beanie, each over the hair that shows under it
  for (const h of level === 0 ? [HEAD.cap, HEAD.beanie] : []) {
    shell(b, level, tag('head', 'hair', at(h)), { edge: [0.966, 0.955, 0.932, 0.908, 0.900], off: 0.008, top: 0.999, rows: [0.960], crown: false });
  }
  const cap = tag('head', 'bag', at(HEAD.cap));
  shell(b, level, cap, { edge: level === 0 ? [0.966, 0.964, 0.955, 0.945, 0.940] : [0.966, 0.950, 0.925, 0.900, 0.890], off: 0.010, top: 1.011, rows: level === 0 ? [0.968, 0.992] : [0.972] });
  const brim = [-0.95, -0.42, 0.42, 0.95].map((a) => skin(a, 0.967, 0.010));
  const lip = [[-0.026, 0.958, -0.090], [0.026, 0.958, -0.090]];
  if (level === 0) {
    b.flat([brim[0], lip[0], brim[1]], cap, true);
    b.flat([brim[1], lip[0], lip[1], brim[2]], cap, true);
    b.flat([brim[2], lip[1], brim[3]], cap, true);
  } else {
    b.flat([brim[0], lip[0], lip[1], brim[3]], cap, true);
  }
  const beanie = tag('head', 'bag', at(HEAD.beanie));
  shell(b, level, beanie, { edge: level === 0 ? [0.962, 0.956, 0.933, 0.922, 0.920] : [0.962, 0.950, 0.920, 0.900, 0.890], off: 0.0105, top: 1.020, rows: level === 0 ? [0.968, 0.994] : [0.972] });

  hood(b, level);
}

// ---- what a top is, and what is carried ----

// A band round the body or a limb: two rings, seen from outside.
const band = (b, to, low, high) => b.loft([low, high], to);

function cuts(b, level) {
  if (level === 2) return;
  const n = 6, cut = (c) => OPT.cut + c;
  // a hoodie: its hood lying on the back, and the pouch across the front
  const hoodie = tag('body', 'top', cut(CUT.hoodie));
  const arc = (y, rx, z) => [1.45, 0.55, -0.55, -1.45].map((a) => [rx * Math.sin(a), y + 0.006 * Math.abs(a), z + 0.040 * (Math.cos(a) - 0.75)]);
  b.loft(level === 0
    ? [arc(0.752, 0.028, 0.062), arc(0.795, 0.064, 0.069), arc(0.856, 0.054, 0.042)]
    : [arc(0.755, 0.034, 0.064), arc(0.852, 0.062, 0.050)],
  hoodie, { wrap: false });
  if (level > 0) return;
  const pouch = [[-0.062, 0.548, -0.062], [0.062, 0.548, -0.062], [0.040, 0.615, -0.064], [-0.040, 0.615, -0.064]];
  b.flat([pouch[0], pouch[3], pouch[2], pouch[1]], hoodie);
  b.flat([pouch[1], pouch[2], [0.040, 0.615, -0.052], [0.062, 0.548, -0.052]], hoodie);
  b.flat([pouch[3], pouch[0], [-0.062, 0.548, -0.052], [-0.040, 0.615, -0.052]], hoodie);
  b.flat([pouch[2], pouch[3], [-0.040, 0.618, -0.052], [0.040, 0.618, -0.052]], hoodie);
  // a jacket: a standing collar, the two edges of its front, and a waistband
  const jacket = tag('body', 'top', cut(CUT.jacket));
  band(b, jacket, ring(5, 0.826, 0.052, 0.044, 0.046), ring(5, 0.866, 0.034, 0.035, 0.037));
  for (const s of [-1, 1]) {
    const edge = [[0.615, -0.059], [0.755, -0.072], [0.815, -0.050], [0.862, -0.037]];
    for (let j = 0; j + 1 < edge.length; j++) {
      const [y0, z0] = edge[j], [y1, z1] = edge[j + 1];
      const quad = [[s * 0.004, y0, z0 - 0.003], [s * 0.015, y0, z0 + 0.001], [s * 0.015, y1, z1 + 0.001], [s * 0.004, y1, z1 - 0.003]];
      b.flat(s > 0 ? [...quad].reverse() : quad, jacket);
    }
  }
  band(b, jacket, ring(n, 0.486, 0.105, 0.070, 0.070, 0, 0, 0.8), ring(n, 0.522, 0.110, 0.073, 0.072, 0, 0, 0.8));
  // a sweater: a ribbed neck, hem and cuffs
  const sweater = tag('body', 'top', cut(CUT.sweater));
  band(b, sweater, ring(5, 0.836, 0.049, 0.038, 0.044), ring(5, 0.858, 0.034, 0.033, 0.036));
  band(b, sweater, ring(n, 0.474, 0.098, 0.063, 0.064, 0, 0, 0.8), ring(n, 0.500, 0.108, 0.071, 0.070, 0, 0, 0.8));
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const x = s * (BODY.shoulderX + 0.019);
    band(b, tag(`foreArm${side}`, 'top', cut(CUT.sweater)), ring(4, 0.480, 0.019, 0.019, 0.019, x), ring(4, 0.506, 0.0235, 0.0235, 0.0235, x));
  }
}

function backpack(b, level) {
  const bag = tag('body', 'bag', OPT.backpack);
  // a bag is rounded at the bottom and the top and lies against the back
  if (level === 2) {
    const [a, c, d, e] = [[-0.085, 0.610, 0.062], [0.085, 0.610, 0.062], [0.080, 0.790, 0.055], [-0.080, 0.790, 0.055]];
    const out = [0, 0.685, 0.128];
    for (const face of [[a, c, out], [c, d, out], [d, e, out], [e, a, out]]) b.flat(face, bag);
    return;
  }
  if (level === 1) {
    // narrower at the top, as a filled bag sits
    const [w, v, lo, hi, on, out] = [0.078, 0.052, 0.608, 0.798, 0.050, 0.122];
    const low = [[-w, lo, on], [w, lo, on], [w, lo, out], [-w, lo, out]], high = [[-v, hi, on], [v, hi, on], [v, hi, out - 0.022], [-v, hi, out - 0.022]];
    const [a, c, d, e] = low, [f, g, h, k] = high;
    for (const face of [[e, d, h, k], [k, h, g, f], [a, c, d, e], [d, c, g, h], [a, e, k, f]]) b.flat(face, bag);
    return;
  }
  const r = (y, rx, deep) => ring(6, y, rx, 0.012, deep, 0, 0.054, 0.6);
  b.loft([r(0.622, 0.082, 0.064), r(0.750, 0.078, 0.060), r(0.794, 0.052, 0.030)], bag, { from: [0, 0.600, 0.070], to: [0, 0.806, 0.064] });
  // its straps, over the shoulders and down the chest
  for (const s of [-1, 1]) {
    const path = [[0.052, 0.792, 0.062], [0.059, 0.844, 0.018], [0.064, 0.815, -0.059], [0.076, 0.660, -0.068]];
    for (let j = 0; j + 1 < path.length; j++) {
      const [x0, y0, z0] = path[j], [x1, y1, z1] = path[j + 1];
      const quad = [[s * (x0 - 0.005), y0, z0], [s * (x0 + 0.005), y0, z0], [s * (x1 + 0.005), y1, z1], [s * (x1 - 0.005), y1, z1]];
      b.flat(s > 0 ? quad : [...quad].reverse(), bag);
    }
  }
}

// figure(level: 0 near, 1 mid, 2 far) -> BufferGeometry, 1 high, feet at y 0, facing -z (left is -x), standing straight with
// the arms hanging, its joints where people-look.js's BODY has them. Attributes, all Float32: position, normal, aPart,
// aRole, aOpt (PART, ROLE, OPT). Every head style, cut, bag and boot is in it, and the shader hides what is not worn. At
// most 1100, 350 and 100 triangles, counting all of them. Eyes only at level 0.
//
// A walker's vertex in the world: pos + turn(x * width * height, y * height, z * height), where turn(x, y, z) =
// (x cos yaw - z sin yaw, y, x sin yaw + z cos yaw).
export function figure(level) {
  const b = builder();
  for (const piece of [torso, legs, feet, arms, head, heads, cuts, backpack]) piece(b, level);
  return b.geometry();
}
