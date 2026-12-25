// newman-library.js: Newman Library. The curved addition toward the south-east (bands of windows over an open row of
// round columns), the older wings with buttresses and merlons, and the two wooden doors on the side by the Drillfield.
// Heights and roofs come from the record's scan roof; what the faces look like comes from photos. Nothing here reads
// which look is on: a `dress` only changes what Mesh3 writes.
//
// World frame throughout: h is world y. The record's curve has nine long chords; it is redrawn here as a round drum of
// short ones, one window bay each, so that no window is bent or cut by a corner.

import { surface, surfaces, Mesh3, hokieStone, hash, edge } from './shared.js';
import { worldFrame, windowAt, archPoints, roofMassing, column } from './kit.js';

const ID = 'r548450';

// Places of the map, by which the ring's vertices are found again after a rebake.
const CURVE_FROM = [305.4, -147.1], CURVE_TO = [253.8, -95.6];    // the drum: from the north turret round to the south wing
const CURVE_ON = [306.2, -140.4];                                 // the first vertex of the outline along it
const DOOR_A = [226.9, -127.3];                                    // where the face with the wooden doors begins
const PITCH = 3.8;                                                // a window bay round the drum
const PIER = 0.9;                                                 // between two windows
const HEAD = 28.4, FLOOR = 3.9, HIGH = 1.8;                       // the five window bands: heads, floor to floor, height
const SOFFIT = 8.2, DEEP = 2.5;                                   // the colonnade: its ceiling and how far in the glass stands
const OPEN_BELOW = 5.8;                                           // the ground has to be this low to walk under it
const COLUMN = 0.35;
const ARRIVE = [268, -48], LOOK = [276, -112];                    // where a jump stands, and what it looks at

const near = (ring, [x, z]) => {
  let best = 0;
  for (let i = 1; i < ring.length / 2; i++) if (Math.hypot(ring[2 * i] - x, ring[2 * i + 1] - z) < Math.hypot(ring[2 * best] - x, ring[2 * best + 1] - z)) best = i;
  return best;
};

// Points at equal steps along the smooth curve through `pts` ([x, z]), the ends kept.
function rounded(pts) {
  const n = pts.length, ghost = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const all = [ghost(pts[0], pts[1]), ...pts, ghost(pts[n - 1], pts[n - 2])], fine = [pts[0]];
  for (let i = 1; i < n; i++) {
    const [a, b, c, d] = all.slice(i - 1, i + 3);
    for (let k = 1; k <= 20; k++) {
      const t = k / 20, f = j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      fine.push([f(0), f(1)]);
    }
  }
  const at = [0];
  for (let i = 1; i < fine.length; i++) at.push(at[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const L = at[at.length - 1], count = Math.round(L / PITCH), out = [pts[0]];
  for (let k = 1, i = 1; k < count; k++) {
    const want = (L * k) / count;
    while (at[i] < want) i++;
    const t = (want - at[i - 1]) / (at[i] - at[i - 1]);
    out.push([0, 1].map(j => fine[i - 1][j] + (fine[i][j] - fine[i - 1][j]) * t));
  }
  out.push(pts[n - 1]);
  return out;
}

// The record with the drum's short chords in the place of the map's long ones: in the outline, in the loop its walls
// follow and in the roof face they carry. { rec, first, count }: the drum is edges first .. first + count - 1 of ring 0.
function reshaped(record) {
  // the drum begins at the north turret's corner, where the roof changes height and the outline has no vertex
  const ring = record.rings[0], from = near(ring, CURVE_ON), to = near(ring, CURVE_TO);
  const P = rounded([CURVE_FROM, ...Array.from({ length: to - from + 1 }, (_, i) => [ring[2 * (from + i)], ring[2 * (from + i) + 1]])]);
  const count = P.length - 1;
  const rings = [[...ring.slice(0, 2 * from), ...P.flat(), ...ring.slice(2 * to + 2)], ...record.rings.slice(1)];

  const same = (x, z, [a, b]) => Math.hypot(x - a, z - b) < 0.3;
  const faces = record.roof.faces.map(face => {
    const n = face.y.length, pts = Array.from({ length: n }, (_, i) => [face.xz[2 * i], face.xz[2 * i + 1], face.y[i]]);
    const i = pts.findIndex(([x, z]) => same(x, z, P[0])), j = pts.findIndex(([x, z]) => same(x, z, P[count]));
    if (i < 0 || j < 0 || (j - i + n) % n < to - from) return face; // not the roof of the drum
    const turned = [...pts.slice(i), ...pts.slice(0, i)], rest = turned.slice((j - i + n) % n + 1), h = pts[i][2];
    const next = [...P.map(p => [p[0], p[1], h]), ...rest];
    return { ...face, xz: next.flatMap(p => [p[0], p[1]]), y: next.map(p => p[2]) };
  });

  const loops = record.roof.loops.map((loop, k) => {
    if (k) return loop;
    const side = [], xz = [], y = [];
    const push = (s, x, z, h) => { side.push(s); xz.push(x, z); y.push(h); };
    let done = false;
    loop.side.forEach((s, i) => {
      if ((s >= from && s < to) || same(loop.xz[2 * i], loop.xz[2 * i + 1], CURVE_FROM)) {
        if (!done) for (let c = 0; c < count; c++) push(from + c, P[c][0], P[c][1], loop.y[i]);
        done = true;
      } else push(s >= to ? s - (to - from) + count : s, loop.xz[2 * i], loop.xz[2 * i + 1], loop.y[i]);
    });
    return { ...loop, side, xz, y };
  });
  return { rec: { ...record, rings, roof: { ...record.roof, faces, loops } }, first: from, count, P };
}

// How a polyline [[x, z], ...] with the building on its right looks outward, and the point `p` out from vertex i, on the
// line of both its stretches.
function offsets(pts) {
  const normal = i => {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz);
    return [dz / L, -dx / L];
  };
  return (i, p) => {
    const a = i > 0 ? normal(i - 1) : normal(0), b = i < pts.length - 1 ? normal(i) : a, k = p / (1 + a[0] * b[0] + a[1] * b[1]);
    return [pts[i][0] + (a[0] + b[0]) * k, pts[i][1] + (a[1] + b[1]) * k];
  };
}

// Everything the model and its walls share.
function layout(records, heightAt) {
  const record = records.find(r => r.id === ID) ?? records[0];
  const { rec, first, count, P } = reshaped(record);
  const off = offsets(P), inner = P.map((_, i) => off(i, -DEEP));
  // the bays the colonnade is open in: the longest run with the ground low enough, a solid bay left at each end
  const lowBay = k => [P[k], P[k + 1], inner[k], inner[k + 1], off(k, -DEEP / 2)].every(([x, z]) => heightAt(x, z) <= OPEN_BELOW);
  let a = 0, b = 0;
  for (let k = 1, start = 1; k < count - 1; k++) {
    if (!lowBay(k)) start = k + 1;
    else if (k + 1 - start > b - a) { a = start; b = k + 1; }
  }
  const columns = [];
  for (let k = a + 2; k < b; k += 2) columns.push(off(k, -COLUMN - 0.05));
  const ring = rec.rings[0];
  const doorEdge = near(ring, DOOR_A);
  return { rec, first, count, P, off, inner, a, b, columns, doorEdge, heightAt };
}

// ---- colours ----------------------------------------------------------------------------------------------------

function colours(THREE, palette) {
  const c = v => new THREE.Color(v);
  const grey = hokieStone(THREE, palette);
  // the drum's stone is warmer and darker than the dressings: more tan and rose, a little brown
  const buff = c(palette.wall).lerp(c(palette.wallAlt), 0.55).multiplyScalar(0.9);
  const warm = [buff, buff.clone().lerp(c(palette.roof), 0.2), c(palette.wallAlt).lerp(buff, 0.35), c(palette.wallRose).lerp(buff, 0.4)];
  const s = surface;
  const lime = c(palette.trim).multiplyScalar(0.93);
  // The Realistic look takes a stone's colour from its surface and reads only how light the model's colour is beside
  // `ref`: `dim` above 1 makes it darker there.
  const drum = warm.map(col => s(col.clone(), 'hokieBuff', buff.clone().multiplyScalar(1.3)));
  // single stones laid on the drum where there is a stone material: cool grey, light tan, brown and blue-grey
  const mix = [[grey[0], 'hokie', 1.12], [buff, 'hokieBuff', 0.98], [warm[1], 'hokieBuff', 1.55], [grey[1], 'memorialDark', 0.96]]
    .map(([col, name, dim]) => s(col.clone(), name, col.clone().multiplyScalar(dim)));
  const C = surfaces({
    old: grey,
    cream: s(c(palette.trim).lerp(c(palette.wall), 0.18), 'cream'),
    lime: s(lime, 'limestone'),
    shade: s(lime.clone().multiplyScalar(0.5), 'limestone', lime),      // the shadow line of a carved head
    pane: s(c(palette.trim).multiplyScalar(0.8), 'paint'),             // the lanterns' pale glass
    roof: s(c(palette.roof), 'flatRoof'),
    glass: s(c(palette.glass).multiplyScalar(0.55), 'glazing'),
    shop: s(c(palette.glass).multiplyScalar(0.3), 'glazing'),
    paving: s(c(palette.paving), 'concrete'),
    bar: s(c(palette.wall).lerp(c(palette.glass), 0.4), 'steel'),
    dark: s(c(palette.roof).multiplyScalar(0.35), 'darkSteel'),
    soffit: s(c(palette.wall).lerp(c(palette.trim), 0.3), 'precast'),
    column: s(c(palette.trim).multiplyScalar(0.96), 'cream'),
    wood: s(c(palette.accent2).lerp(c(palette.trunk), 0.45), 'memorialWood'), // the doors are light, oiled wood
  }, { hokie: ['old'] });
  return Object.assign(C, { buff: drum, mix });
}

// ---- small parts ------------------------------------------------------------------------------------------------

// A face of stonework in the lead one of `tones`. The Realistic material lays the blocks; there is no room for them as
// triangles, so Classic gets the colour.
const stone = (M, tones, f, s0, s1, h0, h1) => M.rect(f, s0, s1, h0, h1, 0, tones[0]);

// A window in a stone surround. Close up in the detailed look the surround stands out with its sides; elsewhere it is
// the glass and bars over a flat slab of stone.
function framed(M, C, f, s, { w, sill, head, surround, recess, lights, transom }, col) {
  const glass = { glass: C.glass, frame: col === C.lime ? C.lime : C.bar, surround: col };
  if (M.dress?.fine > 1) return windowAt(M, glass, f, s, { w, sill, head, lights, transom, surround, recess });
  M.rect(f, s - w / 2 - surround, s + w / 2 + surround, sill - surround, head + surround, 0.015, col);
  windowAt(M, glass, f, s, { w, sill, head, lights, transom });
}

// A closed band along a polyline, from p0 to p1 out of it and h0 to h1. With p0 = 0 its back is the wall itself.
function ribbon(M, pts, p0, p1, h0, h1, col) {
  const off = offsets(pts), at = (i, p, h) => { const [x, z] = off(i, p); return [x, h, -z]; };
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz), out = [dz / L, 0, dx / L];
    M.poly([at(i, p1, h0), at(i + 1, p1, h0), at(i + 1, p1, h1), at(i, p1, h1)], out, col);
    M.poly([at(i, p0, h1), at(i + 1, p0, h1), at(i + 1, p1, h1), at(i, p1, h1)], [0, 1, 0], col);
    M.poly([at(i, p0, h0), at(i + 1, p0, h0), at(i + 1, p1, h0), at(i, p1, h0)], [0, -1, 0], col);
    if (p0 < 0) M.poly([at(i, p0, h0), at(i + 1, p0, h0), at(i + 1, p0, h1), at(i, p0, h1)], [-out[0], 0, -out[2]], col);
  }
  for (const [i, j, way] of [[0, 1, -1], [pts.length - 1, pts.length - 2, -1]]) {
    const dx = pts[j][0] - pts[i][0], dz = pts[j][1] - pts[i][1], L = Math.hypot(dx, dz);
    M.poly([at(i, p0, h0), at(i, p1, h0), at(i, p1, h1), at(i, p0, h1)], [(way * dx) / L, 0, (-way * dz) / L], col);
  }
}

// A buttress on a face, s its middle, up to h1 and `proud` out, with a sloped limestone cap. Its foot is in the ground.
function buttress(M, C, f, s, w, proud, h0, h1, cap = 0.8) {
  const a = s - w / 2, b = s + w / 2;
  stone(M, C.old, edgeAt(f, a, b, proud), 0, w, h0, h1);
  for (const [x, way] of [[a, -1], [b, 1]]) {
    M.poly([f.at(x, h0), f.at(x, h0, proud), f.at(x, h1, proud), f.at(x, h1)], f.along.map(v => way * v), C.old[0]);
    M.poly([f.at(x, h1), f.at(x, h1, proud), f.at(x, h1 + cap)], f.along.map(v => way * v), C.lime);
  }
  M.poly([f.at(a, h1, proud), f.at(b, h1, proud), f.at(b, h1 + cap), f.at(a, h1 + cap)], [f.out[0] * cap, proud, f.out[2] * cap], C.lime);
}
// The front of something standing `p` out from a face, between s = a and b, as a face of its own.
const edgeAt = (f, a, b, p) => ({ at: (s, h, q = 0) => f.at(a + s, h, p + q), out: f.out, along: f.along, length: b - a });

// Narrow windows side by side in one limestone surround: the old wings.
function group(M, C, f, s, lights, sill, head) {
  const w = lights * 0.62;
  framed(M, C, f, s, { w, sill, head, lights, transom: head - sill > 2.4 ? head - 0.7 : undefined, surround: 0.2, recess: 0.08 }, C.lime);
}

// The old wings' storeys, [sill, head]; the basement shows where the ground falls.
const STOREYS = [[6.7, 8.0], [9.8, 11.9], [13.3, 16.2], [17.5, 19.6]];

// Windows in three storeys and a buttress between bays, over one face of an old wing from s0 to s1. `ground(s)` is the
// ground just in front; windows that would be in it are left out.
function oldBays(M, C, f, s0, s1, ground, { buttresses = true, top = 20.5, foot }) {
  const L = s1 - s0, n = Math.max(1, Math.round(L / 6.5)), bay = L / n;
  if (L < 3.5) return;
  for (let i = 0; i < n; i++) {
    const s = s0 + (i + 0.5) * bay, lights = bay > 5.6 ? 3 : bay > 3.9 ? 2 : 1;
    const g = Math.max(ground(s - 1.3), ground(s), ground(s + 1.3));
    for (const [sill, head] of STOREYS) if (sill > g + 0.5) group(M, C, f, s, lights, sill, head);
  }
  if (!buttresses) return;
  for (let i = 0; i <= n; i++) {
    const s = Math.min(s1 - 0.96, Math.max(s0 + 0.96, s0 + i * bay));
    buttress(M, C, f, s, 0.8, 0.55, foot, 15.2, 0.9);
    buttress(M, C, f, s, 0.6, 0.3, 15.2, top - 1, 1);
  }
}

// ---- the drum ---------------------------------------------------------------------------------------------------

// The five bands of windows round the drum: a window to a bay, a splayed cream pier on every joint and an unbroken cream
// course along the heads and the sills.
function bands(M, C, L) {
  const { P, off, count, heightAt } = L;
  const faces = Array.from({ length: count }, (_, k) => edge([P[k][0], -P[k][1]], [P[k + 1][0], -P[k + 1][1]]));
  const front = 0.3, half = PIER / 2, proud = 0.14;
  for (let j = 0; j < 5; j++) {
    const head = HEAD - FLOOR * j, sill = head - HIGH;
    const ground = k => Math.max(heightAt(...P[k]), heightAt(...P[k + 1]));
    faces.forEach((f, k) => {
      if (sill < ground(k) + 0.5) return;
      windowAt(M, { glass: C.glass, frame: C.bar }, f, f.length / 2, { w: f.length - PIER, sill, head, lights: 3, transom: sill + 0.65 });
    });
    for (let k = 0; k <= count; k++) {
      // the pier on joint k, the half on each side of it
      const corner = off(k, proud), mid = [corner[0], -corner[1]];
      for (const [f, at, way] of [[faces[k - 1], faces[k - 1]?.length, -1], [faces[k], 0, 1]]) {
        if (!f) continue;
        const inS = at + way * front, outS = at + way * half;
        const c = h => [mid[0], h, mid[1]];
        M.poly([c(sill), f.at(inS, sill, proud), f.at(inS, head, proud), c(head)], f.out, C.cream);
        const n = f.out.map((v, i) => v * (half - front) + f.along[i] * way * proud); // square to the slope
        M.poly([f.at(inS, sill, proud), f.at(outS, sill), f.at(outS, head), f.at(inS, head, proud)], n, C.cream);
      }
    }
    ribbon(M, P, 0, 0.2, head, head + 0.25, C.cream);
    ribbon(M, P, 0, 0.2, sill - 0.25, sill, C.cream);
  }
}

// A scatter of single stones of other tones on the plain stone between the drum's bands. Classic has no stone material,
// so they are its whole mix; in the Realistic look they break the even tone of the sheet, more of them close up. Each
// stone has a cell of its own, so that no two lie on each other.
function speckle(M, C, L) {
  const rows = [[SOFFIT + 0.4, HEAD - 4 * FLOOR - HIGH - 0.35], [HEAD + 0.35, 29.9]];
  for (let j = 1; j < 5; j++) rows.push([HEAD - FLOOR * j + 0.35, HEAD - FLOOR * (j - 1) - HIGH - 0.35]);
  const share = !M.dress ? 0 : M.dress.fine > 1 ? 0.32 : 0.06;
  for (let k = 0; k < L.count; k++) {
    const f = edge([L.P[k][0], -L.P[k][1]], [L.P[k + 1][0], -L.P[k + 1][1]]);
    rows.forEach(([h0, h1], j) => {
      if (!M.dress) {
        const n = Math.round((h1 - h0) * 0.95);
        for (let i = 0; i < n; i++) {
          if (hash(j, k, i + 40) < 0.3) continue;
          const s = 0.1 + hash(k, j, i) * (f.length - 1.2), h = h0 + ((h1 - h0 - 0.34) * (i + 0.5 * hash(i, k, j))) / n;
          M.rect(f, s, s + 0.55 + 0.5 * hash(j, i, k), h, h + 0.34, 0.02, C.buff[1 + Math.floor(hash(k + 7, j, i) * 3)]);
        }
        return;
      }
      const down = Math.floor((h1 - h0) / 0.36), across = Math.floor((f.length - 0.2) / 0.85), wide = (f.length - 0.2) / across;
      for (let i = 0; i < down; i++) {
        for (let n = 0; n < across; n++) {
          if (hash(k * 31 + n, j, i) >= share) continue;
          const long = 0.3 + (wide - 0.34) * hash(j, i, k * 31 + n), s = 0.1 + n * wide + (wide - long - 0.02) * hash(i, k, n + 13 * j);
          const h = h0 + i * 0.36;
          M.rect(f, s, s + long, h, h + 0.33, 0.02, C.mix[Math.floor(hash(n + 5, k, i + 17 * j) * C.mix.length)]);
        }
      }
    });
  }
}

// Paving under the colonnade, laid on the ground in small pieces.
function paving(M, C, L) {
  const { P, inner, a, b, heightAt } = L;
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  for (let k = a; k < b; k++) {
    const at = (i, j) => {
      const [x, z] = mix(mix(P[k], P[k + 1], i / 3), mix(inner[k], inner[k + 1], i / 3), j / 2);
      return [x, heightAt(x, z) + 0.06, -z];
    };
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        M.poly([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [0, 1, 0], C.paving);
        M.poly([at(i, j), at(i + 1, j + 1), at(i, j + 1)], [0, 1, 0], C.paving);
      }
    }
  }
}

// The open ground floor: a ceiling over it, dark glass set back, end walls and round columns.
function colonnade(M, C, L) {
  const { P, inner, a, b, columns, rec } = L, foot = rec.foot;
  if (b <= a) return;
  for (let k = a; k < b; k++) {
    const p = P[k], q = P[k + 1], m = inner[k], n = inner[k + 1];
    M.poly([[p[0], SOFFIT, -p[1]], [q[0], SOFFIT, -q[1]], [n[0], SOFFIT, -n[1]], [m[0], SOFFIT, -m[1]]], [0, -1, 0], C.soffit);
    const f = edge([m[0], -m[1]], [n[0], -n[1]]);
    M.rect(f, 0, f.length, foot, SOFFIT - 0.35, 0, C.shop);
    M.rect(f, 0, f.length, SOFFIT - 0.35, SOFFIT, 0, C.soffit);
    for (let i = 0; i < 3; i++) {
      const s = 0.05 + ((f.length - 0.1) * i) / 3;
      M.rect(f, s - 0.04, s + 0.04, foot, SOFFIT - 0.35, 0.03, C.bar);
    }
    M.rect(f, 0, f.length, SOFFIT - 0.39, SOFFIT - 0.31, 0.045, C.bar);
  }
  for (const [from, to] of [[P[a], inner[a]], [inner[b], P[b]]]) {
    const f = edge([from[0], -from[1]], [to[0], -to[1]]);
    stone(M, C.buff, f, 0, f.length, foot, SOFFIT);
  }
  ribbon(M, P.slice(a, b + 1), 0, 0.05, SOFFIT, SOFFIT + 0.18, C.cream);
  for (const [x, z] of columns) column(M, x, z, COLUMN, foot, SOFFIT, M.dress?.fine > 1 ? 14 : 10, C.column);
}

// ---- the doors --------------------------------------------------------------------------------------------------

// The old entrance, on the face `f` with its middle at s and its sill at the height d: two pairs of wooden doors with
// black strap hinges, a pier between, a stone balcony, the tall window of five lights under its arch and buttresses with
// gabled caps at both sides. The stone is cut flat: no carving, no shield, no lettering.
const DOOR = { out: 3.55, buttress: 0.7, upper: 0.45 }; // the outer buttresses: from the middle, and how far out
function entrance(M, C, f, s, d, foot) {
  const up = h => d + h;
  // the stone front behind the doors and the doors themselves, in their own frames
  M.rect(f, s - 3.1, s + 3.1, d - 0.4, up(5.4), 0.03, C.lime);
  for (const way of [-1, 1]) {
    const c = s + way * 1.4;
    M.rect(f, c - 1, c + 1, d - 0.3, up(2.95), 0.06, C.wood);
    M.rect(f, c - 0.015, c + 0.015, d, up(2.95), 0.075, C.dark);
    for (let i = -3; i <= 3; i += 2) M.rect(f, c + i * 0.25 - 0.008, c + i * 0.25 + 0.008, d, up(2.95), 0.07, C.dark);
    for (const leaf of [-0.5, 0.5]) {
      for (const h of [0.55, 2.05]) {
        M.rect(f, c + leaf - 0.4, c + leaf + 0.4, up(h), up(h + 0.2), 0.09, C.dark);
        medallion(M, C, f, c + leaf, up(h + 0.1));
      }
      M.on(f, [[c + leaf - 0.18, up(2.65)], [c + leaf, up(2.56)], [c + leaf + 0.18, up(2.65)], [c + leaf, up(2.74)]], 0.09, C.dark);
      M.rect(f, c + leaf * 0.24 - 0.03, c + leaf * 0.24 + 0.03, up(1.15), up(1.45), 0.09, C.dark);
    }
    for (const x of [c - 1.15, c + 1.01]) M.block(f, x, x + 0.14, d - 0.3, up(3.1), 0, 0.3, C.lime);
    M.block(f, c - 1.15, c + 1.15, up(2.95), up(3.1), 0, 0.3, C.lime);
    M.block(f, c - 1.25, c + 1.25, up(3.1), up(3.4), 0, 0.42, C.lime);
  }
  M.block(f, s - 0.22, s + 0.22, d - 0.3, up(5.35), 0, 0.5, C.lime);

  // the balcony: a ledge, a parapet with small pointed openings and its coping
  M.block(f, s - 3.1, s + 3.1, up(3.4), up(3.65), 0, 0.62, C.lime);
  M.block(f, s - 2.8, s + 2.8, up(3.65), up(4.85), 0.3, 0.52, C.lime);
  const holes = edgeAt(f, 0, f.length, 0.52);
  for (let i = 0; i < 12; i++) {
    const x = s - 2.58 + i * 0.47;
    if (Math.abs(x - s) < 0.35) continue;
    M.on(holes, [[x - 0.13, up(3.85)], [x + 0.13, up(3.85)], [x + 0.13, up(4.4)], [x, up(4.65)], [x - 0.13, up(4.4)]], 0.02, C.dark);
  }
  M.block(f, s - 2.9, s + 2.9, up(4.85), up(5.05), 0.25, 0.62, C.lime);
  M.block(f, s - 0.2, s + 0.2, up(3.65), up(5.35), 0.3, 0.7, C.lime);

  // the tall window: a stone panel under a flat arch, five lights in three tiers
  const panel = [[s - 2.1, up(5.05)], [s + 2.1, up(5.05)], ...archPoints(s, 4.2, up(11.6), 0.9, 8).reverse()];
  M.on(f, panel, 0.04, C.lime);
  const crown = x => archPoints(s, 3.3, up(11.3), 0.7, 40).reduce((best, p) => (Math.abs(p[0] - x) < Math.abs(best[0] - x) ? p : best))[1];
  const light = 0.5, gap = 0.16, x0 = s - (5 * light + 4 * gap) / 2;
  for (let i = 0; i < 5; i++) {
    const a = x0 + i * (light + gap), b = a + light;
    M.rect(f, a, b, up(5.35), up(7.6), 0.07, C.glass);
    M.on(f, [[a, up(8.65)], [b, up(8.65)], [b, crown(b)], [(a + b) / 2, crown((a + b) / 2)], [a, crown(a)]], 0.07, C.glass);
    carved(M, C, f, a, b, up(7.75));
    M.rect(f, a - 0.02, b + 0.02, up(10.75), up(10.87), 0.085, C.lime);
  }
  // the hood over the arch
  const arch = archPoints(s, 4.2, up(11.6), 0.9, 8);
  for (let i = 0; i + 1 < arch.length; i++) {
    const [p, q] = [arch[i], arch[i + 1]], at = (r, h, out) => f.at(r[0], r[1] + h, out);
    M.poly([at(p, 0, 0.28), at(q, 0, 0.28), at(q, 0.28, 0.28), at(p, 0.28, 0.28)], f.out, C.lime);
    M.poly([at(p, 0, 0), at(q, 0, 0), at(q, 0, 0.28), at(p, 0, 0.28)], [0, -1, 0], C.lime);
    M.poly([at(p, 0.28, 0), at(q, 0.28, 0), at(q, 0.28, 0.28), at(p, 0.28, 0.28)], [0, 1, 0], C.lime);
  }
  for (const [p, way] of [[arch[0], -1], [arch.at(-1), 1]]) {
    M.poly([f.at(p[0], p[1]), f.at(p[0], p[1], 0.28), f.at(p[0], p[1] + 0.28, 0.28), f.at(p[0], p[1] + 0.28)], f.along.map(v => way * v), C.lime);
  }

  for (const way of [-1, 1]) {
    // low buttresses beside the doors with their lanterns, tall ones beside the window
    const low = s + way * DOOR.out, high = s + way * 2.6;
    buttress(M, C, f, low, 0.9, DOOR.buttress, foot, up(3.7), 0.3);
    M.block(f, low - 0.32, low + 0.32, up(4), up(4.9), 0, 0.4, C.lime);
    gable(M, C, f, low, 0.82, up(4.9), 0.75, 0.44);
    M.block(f, low - 0.16, low + 0.16, up(2.3), up(2.95), DOOR.buttress, DOOR.buttress + 0.24, C.dark);
    lantern(M, C, f, low, up(2.3), up(2.95));
    buttress(M, C, f, high, 0.75, DOOR.upper, up(5), up(12.2), 0.5);
    gable(M, C, f, high, 0.75, up(12.2), 1.1, DOOR.upper + 0.05);
  }
}
// The carved panel of one light, between the two rows: pale stone, a small pointed head picked out by its shadow with a
// knob over it, and a sill line under it.
function carved(M, C, f, a, b, h) {
  const m = (a + b) / 2, t = 0.09;
  M.on(f, [[a + 0.04, h + 0.24], [m, h + 0.5], [m, h + 0.5 + t], [a + 0.04, h + 0.24 + t]], 0.07, C.shade);
  M.on(f, [[m, h + 0.5], [b - 0.04, h + 0.24], [b - 0.04, h + 0.24 + t], [m, h + 0.5 + t]], 0.07, C.shade);
  M.on(f, [[m - 0.05, h + 0.66], [m, h + 0.59], [m + 0.05, h + 0.66], [m, h + 0.73]], 0.07, C.shade);
  M.rect(f, a, b, h, h + 0.05, 0.07, C.shade);
}

// The round medallion in the middle of a strap: a black ring with a cross in it.
function medallion(M, C, f, s, h) {
  const round = (r, p, col) => M.on(f, Array.from({ length: 8 }, (_, i) => {
    const t = (Math.PI * (2 * i + 1)) / 8;
    return [s + r * Math.cos(t), h + r * Math.sin(t)];
  }), p, col);
  // close up a ring of wood shows round the cross; otherwise the cross alone is cut out of the black
  round(0.2, 0.095, C.dark);
  const fine = M.dress?.fine > 1;
  if (fine) round(0.14, 0.098, C.wood);
  // a bar from corner to corner, and the other in two halves that stop at it
  const at = (u, v) => [s + (u - v) * Math.SQRT1_2, h + (u + v) * Math.SQRT1_2], w = 0.022, r = 0.13;
  const col = fine ? C.dark : C.wood;
  M.on(f, [at(-r, -w), at(r, -w), at(r, w), at(-r, w)], 0.101, col);
  for (const [v0, v1] of [[w, r], [-r, -w]]) M.on(f, [at(-w, v0), at(w, v0), at(w, v1), at(-w, v1)], 0.101, col);
}

// A lantern's pale panes and its little roof, on the dark box from s - 0.16 to s + 0.16 and h0 to h1.
function lantern(M, C, f, s, h0, h1) {
  const back = DOOR.buttress, front = back + 0.24, mid = back + 0.12, over = 0.012;
  M.rect(f, s - 0.11, s + 0.11, h0 + 0.1, h1 - 0.08, front + over, C.pane);
  for (const way of [-1, 1]) {
    const x = s + way * (0.16 + over);
    M.poly([f.at(x, h0 + 0.1, back + 0.05), f.at(x, h0 + 0.1, front - 0.05), f.at(x, h1 - 0.08, front - 0.05), f.at(x, h1 - 0.08, back + 0.05)], f.along.map(v => way * v), C.pane);
  }
  const eaves = [f.at(s - 0.22, h1, back - 0.04), f.at(s + 0.22, h1, back - 0.04), f.at(s + 0.22, h1, front + 0.05), f.at(s - 0.22, h1, front + 0.05)];
  const top = f.at(s, h1 + 0.28, mid);
  const ways = [f.out.map(v => -v), f.along, f.out, f.along.map(v => -v)];
  eaves.forEach((p, i) => M.poly([p, eaves[(i + 1) % 4], top], [ways[i][0], 0.6, ways[i][2]], C.dark));
  M.poly(eaves, [0, -1, 0], C.dark);
}

// A small pointed stone cap: a gable `high` on a block's top, standing `proud`.
function gable(M, C, f, s, w, h, high, proud) {
  const a = s - w / 2, b = s + w / 2;
  M.poly([f.at(a, h, proud), f.at(b, h, proud), f.at(s, h + high, proud)], f.out, C.lime);
  for (const [x, way] of [[a, -1], [b, 1]]) {
    M.poly([f.at(x, h), f.at(x, h, proud), f.at(s, h + high, proud), f.at(s, h + high)], [f.along[0] * way * high, w / 2, f.along[2] * way * high], C.lime);
  }
  M.poly([f.at(a, h), f.at(b, h), f.at(b, h, proud), f.at(a, h, proud)], [0, -1, 0], C.lime);
}

// The door face and where on it the doors are: { f, s, d }.
function doorway(L) {
  const ring = L.rec.rings[0], n = ring.length / 2, i = L.doorEdge, j = (i + 1) % n;
  const f = edge([ring[2 * i], -ring[2 * i + 1]], [ring[2 * j], -ring[2 * j + 1]]), s = f.length / 2;
  const ground = x => { const p = f.at(x, 0, 0.5); return L.heightAt(p[0], -p[2]); };
  return { f, s, d: Math.max(ground(s - 2.4), ground(s), ground(s + 2.4)), ground };
}

// ---- roofs and walls --------------------------------------------------------------------------------------------

// The stretches of a loop under one level roof, as polylines: [{ pts, h }].
function rooflines(loop) {
  const n = loop.side.length, pt = i => [loop.xz[2 * (i % n)], loop.xz[2 * (i % n) + 1]];
  const hOf = i => loop.y[i % n][0];
  let start = 0;
  while (start < n && Math.abs(hOf(start) - hOf(start + n - 1)) < 0.01) start++;
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = start + k;
    const last = runs.at(-1);
    if (last && Math.abs(last.h - hOf(i)) < 0.01) last.pts.push(pt(i + 1));
    else runs.push({ h: hOf(i), pts: [pt(i), pt(i + 1)] });
  }
  return runs;
}

// Copings round every roof, and merlons over the old wings.
function parapets(M, C, L) {
  for (const loop of L.rec.roof.loops) {
    for (const { pts, h } of rooflines(loop)) {
      const oldWing = h < 23;
      ribbon(M, pts, -0.3, 0.1, h, h + 0.3, oldWing ? C.lime : C.cream);
      if (!oldWing) continue;
      for (let i = 0; i + 1 < pts.length; i++) {
        const f = edge([pts[i][0], -pts[i][1]], [pts[i + 1][0], -pts[i + 1][1]]);
        const count = Math.floor((f.length - 0.3) / 1.9);
        const gap = (f.length - count * 1.15) / (count + 1);
        for (let k = 0; k < count; k++) {
          const s = gap + k * (1.15 + gap);
          M.block(f, s, s + 1.15, h + 0.3, h + 0.82, -0.26, 0.06, C.lime);
        }
      }
    }
  }
  // caps over the two turrets of the drum and the penthouse, which stand free on the roofs
  for (const face of L.rec.roof.faces) {
    const h = face.y[0];
    if (h < 25) continue;
    if (h > 29.9 && h < 30.5) continue;
    const pts = face.y.map((_, i) => [face.xz[2 * i], face.xz[2 * i + 1]]);
    ribbon(M, [...pts, pts[0], pts[1]].slice(0, pts.length + 1), -0.25, 0.08, h, h + 0.25, C.cream);
  }
}

// Upper windows on the walls of the drum that rise out of the old roofs, and in the courtyard.
function upper(M, C, f, lo) {
  if (f.length < 3.4) return;
  const n = Math.floor(f.length / PITCH + 0.2) || 1, bay = f.length / n;
  for (let j = 0; j < 5; j++) {
    const head = HEAD - FLOOR * j, sill = head - HIGH;
    if (sill < lo + 0.5) continue;
    for (let i = 0; i < n; i++) {
      framed(M, C, f, (i + 0.5) * bay, { w: bay - 1.2, sill, head, lights: 3, transom: sill + 0.65, surround: 0.18, recess: 0.07 }, C.cream);
    }
  }
}

function massing(M, C, L) {
  const { rec, first, count, a, b, heightAt } = L;
  const drum = e => e.kind === 'outline' && e.ring === 0 && e.side >= first && e.side < first + count;
  roofMassing(M, rec, 0, {
    roof: C.roof,
    wall: (mesh, f, h0, h1, e) => {
      const tall = Math.max(...e.top) > 24;
      const tones = drum(e) || (tall && !(e.kind === 'step' && h1 < 27)) ? C.buff : C.old;
      const k = e.side - first;
      const bottom = drum(e) && k >= a && k < b ? SOFFIT : h0;
      stone(mesh, tones, f, 0, f.length, bottom, h1);
      // the drum where it looks over the old roofs
      if (e.kind === 'step' && h1 > 29 && h1 < 30.5 && h0 < 23) upper(mesh, C, f, h0);
      return tones[0];
    },
  });
  // the courtyard: the drum's side of it, and plain windows on the old walls
  for (const { pts, h } of rooflines(rec.roof.loops[1])) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const f = edge([pts[i][0], -pts[i][1]], [pts[i + 1][0], -pts[i + 1][1]]);
      const ground = s => { const p = f.at(s, 0, 0.4); return heightAt(p[0], -p[2]); };
      if (h > 24) upper(M, C, f, ground(f.length / 2));
      else oldBays(M, C, f, 0, f.length, ground, { buttresses: false, foot: rec.foot });
    }
  }
  // the north end of the drum, where the ground is high and there is no colonnade: the same bands without their courses
  const ring = rec.rings[0];
  const end = near(ring, [291.1, -155.5]);
  const f = edge([ring[2 * end], -ring[2 * end + 1]], [ring[2 * end + 2], -ring[2 * end + 3]]);
  upper(M, C, { ...f, length: f.length - 3.4 }, 9);
}

// The old wings' outer faces.
function wings(M, C, L) {
  const { rec, first, count, heightAt, doorEdge } = L;
  const ring = rec.rings[0], n = ring.length / 2, drumEnd = near(ring, [291.1, -155.5]);
  const door = doorway(L);
  for (let i = 0; i < n; i++) {
    if ((i >= first && i < first + count) || i === drumEnd || (i > drumEnd && i < first)) continue;
    const j = (i + 1) % n;
    const f = edge([ring[2 * i], -ring[2 * i + 1]], [ring[2 * j], -ring[2 * j + 1]]);
    if (f.length < 4) continue;
    const ground = s => { const p = f.at(s, 0, 0.6); return heightAt(p[0], -p[2]); };
    const options = { foot: rec.foot };
    // the string course, which on the door face stops in the buttresses beside the tall window
    const spans = i === doorEdge ? [[0, door.s - 2.6], [door.s + 2.6, f.length]] : [[0, f.length]];
    for (const span of spans) ribbon(M, span.map(s => { const p = f.at(s, 0); return [p[0], -p[2]]; }), 0, 0.1, 20.25, 20.5, C.lime);
    if (i === doorEdge) {
      oldBays(M, C, f, 0, door.s - 4.1, ground, options);
      oldBays(M, C, f, door.s + 4.1, f.length, ground, options);
    } else oldBays(M, C, f, 0, f.length, ground, options);
  }
  entrance(M, C, door.f, door.s, door.d, rec.foot);
}

// ---- collision --------------------------------------------------------------------------------------------------

// The bumps the buttresses of the old faces add to the outline: [s0, s1, proud] along a face.
function bumps(L, i, f) {
  const drumEnd = near(L.rec.rings[0], [291.1, -155.5]);
  if ((i >= L.first && i < L.first + L.count) || (i >= drumEnd && i < L.first) || f.length < 4) return [];
  const out = [];
  const spans = i === L.doorEdge ? [[0, f.length / 2 - 4.1], [f.length / 2 + 4.1, f.length]] : [[0, f.length]];
  for (const [s0, s1] of spans) {
    if (s1 - s0 < 3.5) continue;
    const n = Math.max(1, Math.round((s1 - s0) / 6.5));
    for (let k = 0; k <= n; k++) {
      const s = Math.min(s1 - 0.96, Math.max(s0 + 0.96, s0 + (k * (s1 - s0)) / n));
      out.push([s - 0.4, s + 0.4, 0.55]);
    }
  }
  if (i === L.doorEdge) {
    const s = f.length / 2, p = DOOR.out;
    out.push([s - p - 0.45, s - p + 0.45, DOOR.buttress], [s - 2.55, s - 2.41, 0.3], [s - 2.41, s - 0.39, 0.1], [s - 0.39, s - 0.25, 0.3], [s - 0.22, s + 0.22, 0.5],
      [s + 0.25, s + 0.39, 0.3], [s + 0.39, s + 2.41, 0.1], [s + 2.41, s + 2.55, 0.3], [s + p - 0.45, s + p + 0.45, DOOR.buttress]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

function collision({ records, heightAt }) {
  const L = layout(records, heightAt), { rec, first, P, inner, a, b, columns } = L;
  const ring = rec.rings[0], n = ring.length / 2, out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push(ring[2 * i], ring[2 * i + 1]);
    const k = i - first;
    if (b > a && k === a) out.push(...inner.slice(a, b + 1).flat(), ...P[b]); // round the back of the colonnade
    if (b > a && k > a && k < b) out.length -= 2;                             // whose drum vertices fall away
    const f = edge([ring[2 * i], -ring[2 * i + 1]], [ring[2 * j], -ring[2 * j + 1]]);
    for (const [s0, s1, p] of bumps(L, i, f)) {
      for (const [s, q] of [[s0, 0], [s0, p], [s1, p], [s1, 0]]) {
        const v = f.at(s, 0, q);
        out.push(v[0], -v[2]);
      }
    }
  }
  // The columns are walls to the camera too: its boom comes in short of one, so that it is never in a column and no
  // column fills the screen between it and the player.
  const posts = columns.map(([x, z]) => Array.from({ length: 8 }, (_, i) => {
    const t = (2 * Math.PI * i) / 8;
    return [x + COLUMN * Math.cos(t), z + COLUMN * Math.sin(t)];
  }).flat());
  return [out, ...posts];
}

function ceilings({ records, heightAt }) {
  const { P, inner, a, b } = layout(records, heightAt);
  if (b <= a) return [];
  return [{ ring: [...P.slice(a, b + 1), ...inner.slice(a, b + 1).reverse()].flat(), y: SOFFIT }];
}

// Out on the paving south-east of the drum, looking back at it, with the old wing beyond.
const spawn = () => ({ x: ARRIVE[0], z: ARRIVE[1], yaw: Math.atan2(LOOK[0] - ARRIVE[0], -(LOOK[1] - ARRIVE[1])) });

// ---- the mesh ---------------------------------------------------------------------------------------------------

let kept = null;

function geometryFor(THREE, records, heightAt, palette, dress) {
  if (kept && kept.heightAt === heightAt && kept.palette === palette && kept.dress === dress) return kept.geometry;
  const M = new Mesh3(worldFrame(0), dress), C = colours(THREE, palette), L = layout(records, heightAt);
  massing(M, C, L);
  parapets(M, C, L);
  bands(M, C, L);
  colonnade(M, C, L);
  paving(M, C, L);
  speckle(M, C, L);
  wings(M, C, L);
  kept = { heightAt, palette, dress, geometry: M.geometry(THREE) };
  return kept.geometry;
}

function build({ THREE, records, heightAt, palette, material, dress }) {
  const mesh = new THREE.Mesh(geometryFor(THREE, records, heightAt, palette, dress), dress?.material ?? material);
  mesh.matrixAutoUpdate = false; // built in world coordinates
  return mesh;
}

export default { id: 'newman-library', name: 'Newman Library', osmIds: [ID], build, collision, ceilings, spawn };
