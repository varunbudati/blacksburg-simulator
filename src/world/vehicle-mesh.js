// vehicle-mesh.js: the two cars to look at, built in code: a pickup and a small hatchback of no maker's shape. Each is
// one mesh and so one draw call, wheels and glass included: every vertex says what it is made of and which moving part
// it belongs to, and the vertex shader rolls and steers the wheels and turns the steering wheel. The painted shade under
// the car comes first in the mesh, then everything solid, then the glass, so that the seats show through the windows.
// A face seen from behind is the car seen from inside, and takes the colour of the cabin: the driver has walls, pillars
// and a roof without a triangle more.
//
// Frame: built facing -z with +x to the right and y = 0 where the tyres stand, origin as the car's (drive.js). Below, a
// point is [right, up, forward].
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';
import { CARS } from '../shared/drive.js';

// CABIN is what the driver sits among: it is shaded by the way it faces and hardly by the sun, so that its parts keep
// their tones whichever way the car is headed.
export const MAT = { MATTE: 0, PAINT: 1, GLASS: 2, LAMP: 3, SHADE: 4, TAIL: 5, CABIN: 6, ROOF: 7, LINING: 8 };
// ROOF is paint seen from outside and lining from inside; LINING is lining from both sides, its alpha attribute saying how
// light it is, as the thing itself is opaque.
const PART = { BODY: 0, REAR: 1, FRONT: 2, HELM: 3, NEEDLE: 4 }; // and 5: the second dial's needle
const DIAL_ZERO = -0.75 * Math.PI;   // where a needle rests: down and to the left, clockwise from up
const DIAL_SWEEP = 1.5 * Math.PI;    // and how far it goes, for 80 mph
const DIAL_TOP = 80 * 0.44704;       // m/s
const STEERING_RATIO = 8;       // turns of the steering wheel to one of the front wheels
const CREASE = Math.cos((50 * Math.PI) / 180); // faces that meet at less than this angle share their normals

// What differs between the two beside CARS. `body` and `roof` are half widths at the belt line and at the roof, `belt`
// the foot of the windows, `floor` the cabin's; `screen` is [forward at the belt, forward at the roof] of the
// windscreen and `back` the same of the rear window; `post` is the forward end of the pillar between the side windows.
const SHAPE = {
  pickup: {
    body: 0.93, roof: 0.74, belt: 1.08, sill: 0.42, floor: 0.56, tyre: 0.25, arch: 0.49, flare: 0.985,
    screen: [1.05, 0.52], back: [-0.98, -0.9], post: [-0.14, -0.24], rearPillar: 0.12,
    mirror: { r: -0.1, y: 1.565, f: 0.65, w: 0.18, h: 0.058 }, visor: [1.665, 0.6], cabinEnd: -0.93,
    wing: { back: 0.14, up: 0.1 },
  },
  small: {
    body: 0.855, roof: 0.66, belt: 0.95, sill: 0.3, floor: 0.4, tyre: 0.21, arch: 0.4, flare: 0.89,
    screen: [0.82, 0.05], back: [-2.0, -1.45], post: [-0.42, -0.52], rearPillar: 0.3,
    mirror: { r: -0.2, y: 1.325, f: 0.17, w: 0.095, h: 0.034 }, visor: null, cabinEnd: -0.95,
    wing: { back: 0.27, up: 0.09 }, // far enough behind the pillar's foot to be seen whole through the side window
  },
};

const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Collects triangles. Every one is given the direction it faces, roughly, and is wound to suit, so that front and back
// are never left to the order its corners happen to be written in.
export function shell(palette) {
  const tris = [], colours = new Map();
  const colourOf = (role) => {
    let c = colours.get(role);
    if (!c) colours.set(role, (c = new THREE.Color(palette[role])));
    return c;
  };
  let group = 0, part = PART.BODY, pivot = [0, 0, 0];

  function tri(a, b, c, out, role, mat = MAT.MATTE, alpha = [1, 1, 1]) {
    const p = [a, b, c].map(([r, y, f]) => [r, y, -f]);
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (len < 1e-7) return; // two corners in one place: nothing to draw
    const flip = n[0] * out[0] + n[1] * out[1] - n[2] * out[2] < 0;
    const order = flip ? [0, 2, 1] : [0, 1, 2];
    const k = (flip ? -1 : 1) / len;
    tris.push({
      p: order.map((i) => p[i]), a: order.map((i) => alpha[i]), n: [n[0] * k, n[1] * k, n[2] * k],
      colour: colourOf(role), mat, group, part, pivot: [pivot[0], pivot[1], -pivot[2]],
    });
  }
  const quad = (a, b, c, d, out, role, mat, alpha = [1, 1, 1, 1]) => {
    tri(a, b, c, out, role, mat, [alpha[0], alpha[1], alpha[2]]);
    tri(a, c, d, out, role, mat, [alpha[0], alpha[2], alpha[3]]);
  };

  // A box with its edges cut off: eight corners in each of the two faces across each axis. `tilt` turns it about the
  // across axis, positive leaning its top to the back.
  function block([cr, cy, cf], [w, h, d], cut, role, mat, tilt = 0) {
    group++;
    const half = [w / 2, h / 2, d / 2], c = Math.min(cut, w / 2.05, h / 2.05, d / 2.05);
    const s = Math.sin(tilt), co = Math.cos(tilt);
    const turn = ([x, y, z]) => [x, y * co + z * s, z * co - y * s];
    const at = (v) => { const t = turn(v); return [cr + t[0], cy + t[1], cf + t[2]]; };
    // the corner (sx, sy, sz) has three points, each pulled in from the box along one axis
    const pt = (sign, axis) => sign.map((g, i) => g * (half[i] - (i === axis ? 0 : c)));
    const signs = [-1, 1];
    for (let axis = 0; axis < 3; axis++) {
      const [i, j] = [0, 1, 2].filter((k) => k !== axis);
      for (const g of signs) {
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
          const sign = [0, 0, 0];
          sign[axis] = g; sign[i] = a; sign[j] = b;
          return at(pt(sign, axis));
        });
        const out = [0, 0, 0];
        out[axis] = g;
        quad(...ring, turn(out), role, mat);
      }
      if (!c) continue; // a plain box, for what is never near enough for its edges to show
      for (const a of signs) {
        for (const b of signs) { // the cut edge that runs along `axis`
          const s0 = [0, 0, 0], s1 = [0, 0, 0];
          s0[axis] = -1; s1[axis] = 1;
          s0[i] = s1[i] = a; s0[j] = s1[j] = b;
          const out = [0, 0, 0];
          out[i] = a; out[j] = b;
          quad(at(pt(s0, i)), at(pt(s1, i)), at(pt(s1, j)), at(pt(s0, j)), turn(out), role, mat);
        }
      }
    }
    for (const x of c ? signs : []) for (const y of signs) for (const z of signs) {
      tri(at(pt([x, y, z], 0)), at(pt([x, y, z], 1)), at(pt([x, y, z], 2)), turn([x, y, z]), role, mat);
    }
  }

  function geometry(order) {
    const sorted = [...tris].sort((a, b) => order(a.mat) - order(b.mat)); // stable
    const at = new Map();
    const key = (t, p) => `${t.group}|${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`;
    for (const t of sorted) for (const p of t.p) {
      const k = key(t, p);
      let list = at.get(k);
      if (!list) at.set(k, (list = []));
      list.push(t.n);
    }
    const n = sorted.length * 3;
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), color = new Float32Array(n * 3);
    const made = new Float32Array(n * 2), moving = new Float32Array(n * 4);
    let i = 0;
    for (const t of sorted) {
      for (let k = 0; k < 3; k++, i++) {
        const p = t.p[k], sum = [0, 0, 0];
        for (const m of at.get(key(t, p))) {
          if (m[0] * t.n[0] + m[1] * t.n[1] + m[2] * t.n[2] < CREASE) continue;
          sum[0] += m[0]; sum[1] += m[1]; sum[2] += m[2];
        }
        const len = Math.hypot(...sum) || 1;
        position.set(p, i * 3);
        normal.set(sum.map((v) => v / len), i * 3);
        color.set([t.colour.r, t.colour.g, t.colour.b], i * 3);
        made.set([t.mat, t.a[k]], i * 2);
        moving.set([...t.pivot, t.part], i * 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aMat', new THREE.BufferAttribute(made, 2));
    geo.setAttribute('aMove', new THREE.BufferAttribute(moving, 4));
    geo.computeBoundingSphere();
    return geo;
  }

  return {
    tri, quad, block, geometry,
    smooth: () => { group++; },
    moving: (id, at, fn) => { part = id; pivot = at; fn(); part = PART.BODY; pivot = [0, 0, 0]; },
  };
}

// A wheel about its own middle: a tyre with rounded shoulders, a bright rim, a dark dish and five spokes, so that its
// turning shows.
function wheel(S, side, [r, y, f], radius, width) {
  const N = 14, out = side; // out: the way the face of the wheel looks
  const ring = (rad, x, i) => {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2; // one corner at the foot, on the ground
    return [r + side * x, y + rad * Math.sin(a), f + rad * Math.cos(a)];
  };
  const bands = [ // [radius, outward from the middle plane] from the inner side to the dish, and what each band is
    [radius - 0.045, -width / 2, 'tyre'], [radius, -width / 2 + 0.045, 'tyre'],
    [radius, width / 2 - 0.045, 'tyre'], [radius - 0.045, width / 2, 'tyre'], [radius * 0.67, width / 2, 'rim'],
    [radius * 0.57, width / 2 - 0.005, 'carTrim'], [radius * 0.5, width / 2 - 0.05, null],
  ];
  S.smooth();
  for (let k = 0; k + 1 < bands.length; k++) {
    const [r0, x0, role] = bands[k], [r1, x1] = bands[k + 1];
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2 - Math.PI / 2;
      const radial = r1 - r0, along = x1 - x0;
      // away from the axle on the tread, along it on the sides
      const facing = [side * (k < 1 ? -1 : k > 1 ? 1 : 0), Math.sin(a) * (along > 0.02 ? 1 : radial * 0.01), Math.cos(a) * (along > 0.02 ? 1 : radial * 0.01)];
      S.quad(ring(r0, x0, i), ring(r1, x1, i), ring(r1, x1, i + 1), ring(r0, x0, i + 1), facing, role);
    }
  }
  S.smooth();
  const dish = [r + side * (width / 2 - 0.05), y, f];
  for (let i = 0; i < N; i++) S.tri(ring(radius * 0.5, width / 2 - 0.05, i), ring(radius * 0.5, width / 2 - 0.05, i + 1), dish, [out, 0, 0], 'carTrim');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const p = (rad, da, x) => [r + side * x, y + rad * Math.sin(a + da), f + rad * Math.cos(a + da)];
    S.quad(p(radius * 0.1, -0.7, width / 2 + 0.002), p(radius * 0.58, -0.17, width / 2 - 0.004),
      p(radius * 0.58, 0.17, width / 2 - 0.004), p(radius * 0.1, 0.7, width / 2 + 0.002), [out, 0, 0], 'rim');
  }
  const cap = [r + side * (width / 2 + 0.018), y, f];
  for (let i = 0; i < 6; i++) {
    const p = (j) => [r + side * (width / 2 + 0.004), y + radius * 0.17 * Math.sin((j / 6) * Math.PI * 2), f + radius * 0.17 * Math.cos((j / 6) * Math.PI * 2)];
    S.tri(p(i), p(i + 1), cap, [out, 0, 0], 'rim');
  }
  // the inner face, seen from under the car
  const inner = [r - side * (width / 2), y, f];
  for (let i = 0; i < N; i += 2) S.tri(ring(radius - 0.045, -width / 2, i), ring(radius - 0.045, -width / 2, i + 2), inner, [-out, 0, 0], 'tyre');
}

// How high the arch over a wheel stands at `f`, 0 clear of both.
function archAt(f, axles, hub, arch) {
  for (const a of axles) if (Math.abs(f - a) < arch - 1e-6) return hub + Math.sqrt(arch * arch - (f - a) * (f - a));
  return 0;
}
const ARCH = 7; // pieces to an arch
const archCuts = (axle, arch) => Array.from({ length: ARCH + 1 }, (_, i) => axle - arch * Math.cos((i / ARCH) * Math.PI));

// The sides of the lower body between stations. `stations` run from the front to the back as
// { f, w: half width, low, top: the belt or the bonnet's edge }. Sections are cut at every arch, where the lower edge
// rises over the wheel and leaves a real gap. Returns the sections as [right, up] profiles from the lower edge up.
function sections(stations, axles, hub, arch) {
  const cuts = new Set(stations.map((s) => s.f));
  for (const a of axles) for (const f of archCuts(a, arch)) cuts.add(+f.toFixed(4));
  const front = stations[0].f, back = stations[stations.length - 1].f;
  return [...cuts].filter((f) => f <= front && f >= back).sort((a, b) => b - a).map((f) => {
    let i = 0;
    while (i < stations.length - 2 && stations[i + 1].f > f) i++;
    const a = stations[i], b = stations[i + 1], t = (a.f - f) / (a.f - b.f);
    const w = lerp(a.w, b.w, t), top = lerp(a.top, b.top, t);
    const low = Math.max(lerp(a.low, b.low, t), archAt(f, axles, hub, arch));
    const mid = Math.max(low + 0.1, lerp(low, top, 0.55));
    const shoulder = Math.max(top - 0.08, mid + 0.02);
    return {
      f, w, top, low,
      line: [[w - 0.055, low], [w, mid], [w - 0.018, shoulder], [w - 0.065, Math.max(top, shoulder + 0.01)]],
    };
  });
}
const SIDE_OUT = [[1, -0.4, 0], [1, 0.2, 0], [1, 0.9, 0]];

function sides(S, list, role = 'paint') {
  for (const side of [-1, 1]) {
    S.smooth();
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i], b = list[i + 1];
      for (let k = 0; k < 3; k++) {
        const p = (s, j) => [side * s.line[j][0], s.line[j][1], s.f];
        S.quad(p(a, k), p(b, k), p(b, k + 1), p(a, k + 1), [side * SIDE_OUT[k][0], SIDE_OUT[k][1], 0], role, MAT.PAINT);
      }
    }
  }
}

// The closing face of the body at one end.
function cap(S, s, out, role = 'paint', crown = 0) {
  const right = s.line.map(([r, y]) => [r, y, s.f]);
  if (crown) right.push([s.w * 0.5, s.line[3][1] + crown * 0.8, s.f]);
  const ring = [...right, [0, s.line[3][1] + crown, s.f], ...right.map(([r, y, f]) => [-r, y, f]).reverse()];
  const middle = [0, (s.low + s.top) / 2, s.f];
  S.smooth();
  for (let i = 0; i < ring.length; i++) S.tri(ring[i], ring[(i + 1) % ring.length], middle, [0, 0, out], role, MAT.PAINT);
}

// A bonnet or a deck: across the top between the two sides, crowned.
function lid(S, list, crown) {
  S.smooth();
  const across = (s) => {
    const w = s.line[3][0], y = s.line[3][1];
    return [[-w, y], [-w * 0.55, y + crown * 0.8], [0, y + crown], [w * 0.55, y + crown * 0.8], [w, y]].map(([r, h]) => [r, h, s.f]);
  };
  for (let i = 0; i + 1 < list.length; i++) {
    const a = across(list[i]), b = across(list[i + 1]);
    for (let k = 0; k < 4; k++) S.quad(a[k], b[k], b[k + 1], a[k + 1], [0, 1, 0], 'paint', MAT.PAINT);
  }
}

// The dark inside of each arch and the flare round its edge.
function arches(S, axles, hub, arch, w, flare, inner) {
  for (const axle of axles) {
    const cuts = archCuts(axle, arch), N = cuts.length - 1;
    for (const side of [-1, 1]) {
      for (let i = 0; i < N; i++) {
        const a0 = Math.PI * (i / N), a1 = Math.PI * ((i + 1) / N);
        const p = (a, rad, r) => [side * r, hub + rad * Math.sin(a), axle - rad * Math.cos(a)];
        const down = [0, -1, 0];
        S.smooth();
        S.quad(p(a0, arch, w - 0.01), p(a1, arch, w - 0.01), p(a1, arch, inner), p(a0, arch, inner), down, 'carTrim');
        // the well's inner wall: the arch stands above the cabin's floor, and without it the ground shows from inside
        S.tri(p(a0, arch, inner), p(a1, arch, inner), [side * inner, hub, axle], [side, 0, 0], 'carTrim');
        const face = [side, 0, 0], up = [0, Math.sin((a0 + a1) / 2), -Math.cos((a0 + a1) / 2)];
        S.quad(p(a0, arch - 0.015, flare), p(a1, arch - 0.015, flare), p(a1, arch + 0.075, flare - 0.008), p(a0, arch + 0.075, flare - 0.008), face, 'carTrim');
        S.quad(p(a0, arch + 0.075, flare - 0.008), p(a1, arch + 0.075, flare - 0.008), p(a1, arch + 0.095, w - 0.025), p(a0, arch + 0.095, w - 0.025), up, 'carTrim');
      }
    }
  }
}

// How solid the rear window is at least, seen from outside: clear, it makes the cab look open from behind.
const REAR_TINT = 0.8;

// The glass house: windscreen, side windows between their pillars, rear window and a rounded roof.
function cabin(S, G, roofY) {
  const { body, roof, belt, screen, back, post, rearPillar } = G;
  const foot = body - 0.065;
  const t = (y) => (y - belt) / (roofY - belt);
  const across = (y) => lerp(foot, roof, t(y));
  const front = (y) => lerp(screen[0], screen[1], t(y));
  const rear = (y) => lerp(back[0], back[1], t(y));
  const centre = lerp(post[0], post[1], 0.5);
  const y0 = belt, y1 = belt + 0.018, y2 = roofY - 0.06, y3 = roofY;

  for (const side of [-1, 1]) {
    const at = (y, f, inset = 0) => [side * (across(y) - inset), y, f];
    const out = [side, 0.25, 0];
    // a band of the side between two lines of forward positions, at two heights
    const band = (ya, yb, a, b, role, mat, inset) => S.quad(at(ya, a(ya), inset), at(yb, a(yb), inset), at(yb, b(yb), inset), at(ya, b(ya), inset), out, role, mat);
    const off = (line, d) => (y) => line(y) + d;
    const flat = (f) => () => f;
    const B0 = off(flat(centre), 0.05), B1 = off(flat(centre), -0.05);
    S.smooth();
    band(y0, y3, front, off(front, -0.085), 'paint', MAT.PAINT);                     // the front pillar
    band(y0, y3, off(rear, rearPillar), rear, 'paint', MAT.PAINT);                    // the rear one
    for (const [a, b] of [[off(front, -0.085), B0], [B1, off(rear, rearPillar)]]) {
      band(y0, y1, a, b, 'carTrim', MAT.MATTE);                                        // the seal at the foot
      band(y1, y2, a, b, 'carGlass', MAT.GLASS, 0.008);
      band(y2, y3, a, b, 'paint', MAT.ROOF);                                           // the rail under the roof
    }
    band(y0, y3, B0, B1, 'carTrim', MAT.MATTE);
  }

  // windscreen and rear window, bowed
  const bow = [-1, -0.55, 0, 0.55, 1];
  const screenPane = (line, belly, out, tint = 1) => {
    const at = (y, s, inner) => [s * (across(y) - (inner ? 0.05 : 0)), y, line(y) + belly * (1 - s * s)];
    for (let k = 0; k < 4; k++) {
      const a = bow[k], b = bow[k + 1];
      S.smooth();
      S.quad(at(y0, a), at(y1, a), at(y1, b), at(y0, b), out, 'carTrim');
      S.quad(at(y1, a), at(y2, a), at(y2, b), at(y1, b), out, 'carGlass', MAT.GLASS, [tint, tint, tint, tint]);
      S.quad(at(y2, a), at(y3, a), at(y3, b), at(y2, b), out, 'paint', MAT.ROOF);
    }
  };
  screenPane(front, 0.07, [0, 0.7, 1]);
  screenPane(rear, -0.04, [0, 0.4, -1], REAR_TINT);
  // the cowl: from the bonnet's edge, which runs straight across, to the bowed foot of the windscreen
  const edge = (s) => [s * foot, belt + [0.04, 0.032, 0][s ? (Math.abs(s) < 1 ? 1 : 2) : 0], screen[0]];
  for (let k = 0; k < 4; k++) {
    const a = bow[k], b = bow[k + 1], base = (s) => [s * foot, belt, screen[0] + 0.07 * (1 - s * s)];
    S.smooth();
    S.quad(edge(a), base(a), base(b), edge(b), [0, 1, 0.2], 'carTrim');
    // and the same ledge under the rear window, over the back of the cab
    const top = (s) => [s * foot, belt, back[0]], pane = (s) => [s * foot, belt, back[0] - 0.04 * (1 - s * s)];
    S.quad(top(a), pane(a), pane(b), top(b), [0, 1, -0.2], 'carTrim');
  }

  // the roof: its edges turned down to the rails
  const profile = (f, belly) => bow.map((s) => [s * roof, y3, f + belly * (1 - s * s)]);
  const crown = (f, belly, inset) => bow.map((s) => [s * (roof - inset), y3 + (s ? (Math.abs(s) < 1 ? 0.033 : 0.028) : 0.04), f + belly * (1 - s * s)]);
  const rows = [
    profile(screen[1], 0.07), crown(screen[1] - 0.07, 0.06, 0.05), crown(back[1] + 0.07, -0.03, 0.05), profile(back[1], -0.04),
  ];
  S.smooth();
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let k = 0; k < 4; k++) S.quad(rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1], [0, 1, 0], 'paint', MAT.ROOF);
  }
  for (const side of [-1, 1]) { // the gap the inset leaves between roof and rail
    const k = side < 0 ? 0 : 4;
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i][k], b = rows[i + 1][k];
      S.quad([side * roof, y3, a[2]], [side * roof, y3, b[2]], b, a, [side, 0.6, 0], 'paint', MAT.ROOF);
    }
  }
  return { across, front, rear };
}

function seat(S, r, f, floor) {
  S.block([r, floor + 0.17, f + 0.06], [0.46, 0.14, 0.48], 0, 'carSeat');
  S.block([r, floor + 0.47, f - 0.22], [0.46, 0.58, 0.15], 0.065, 'carSeat', MAT.MATTE, 0.14);
  S.block([r, floor + 0.83, f - 0.28], [0.25, 0.17, 0.09], 0, 'carSeat', MAT.MATTE, 0.08);
}

// The radio of the pickup or the screen of the small car, on the dash's face: [right, up, forward, half width, half height].
function radioAt(kind, G, face) {
  const [drop, hw, hh] = kind === 'pickup' ? [0.12, 0.15, 0.035] : [0.11, 0.14, 0.052];
  return [0, G.belt - drop, face - 0.006, hw, hh];
}

// Where the things the driver looks at are, in the model as [right, up, forward]: the two dials behind the wheel, the
// middle of the steering wheel, the inside mirror and the one on the left door. All are placed from the eye.
export function cabinPoints(kind) {
  const { eye, width, height } = CARS[kind], G = SHAPE[kind];
  const under = (d, degrees) => eye.up - d * Math.tan((degrees * Math.PI) / 180); // at d m ahead, so far below level
  const dialY = under(0.845, 20.8);
  return {
    dials: [-1, 1].map((side) => [eye.right + side * 0.05, dialY, eye.forward + 0.845]),
    helm: [eye.right, under(0.74, 26.4), eye.forward + 0.74],
    hood: [eye.right, under(0.815, 15.4), eye.forward + 0.815],
    face: eye.forward + 0.86,
    mirror: [G.mirror.r, G.mirror.y, G.mirror.f],
    wing: [-(width / 2 - 0.075), G.belt + G.wing.up, G.screen[0] - G.wing.back - 0.055], // on the glass
    radio: radioAt(kind, G, eye.forward + 0.86),
    tall: height > 1.7,
  };
}

// A round, flat thing that faces the driver.
function disc(S, [r, y, f], radius, role, mat = MAT.CABIN, n = 24) {
  const at = (i) => [r + radius * Math.sin((i / n) * Math.PI * 2), y + radius * Math.cos((i / n) * Math.PI * 2), f];
  for (let i = 0; i < n; i++) S.tri(at(i), at(i + 1), [r, y, f], [0, 0, -1], role, mat);
}

// A ring in the same way, from one radius to another.
function annulus(S, [r, y, f], inner, outer, role, mat = MAT.CABIN, n = 24) {
  const at = (i, rad) => [r + rad * Math.sin((i / n) * Math.PI * 2), y + rad * Math.cos((i / n) * Math.PI * 2), f];
  for (let i = 0; i < n; i++) S.quad(at(i, inner), at(i + 1, inner), at(i + 1, outer), at(i, outer), [0, 0, -1], role, mat);
}

// A mirror's glass with no mirroring in it: the sky above and the road below, split by a line that drops to one side.
// `at(x, y)` gives the point so far right and up of the glass's middle.
function glassInMirror(S, at, w, h, tip, out) {
  const l = -w / 2, r = w / 2, t = h / 2, low = -h / 2, a = tip * h, b = -tip * h;
  S.quad(at(l, a), at(r, b), at(r, t), at(l, t), out, 'skyMid', MAT.LAMP);
  S.quad(at(l, low), at(r, low), at(r, b), at(l, a), out, 'road', MAT.LAMP);
}

// The dash: one shape drawn out across the car, its far edge bowed as the foot of the windscreen is.
function dash(S, G, face, foot) {
  const { belt, floor, screen } = G, cowl = screen[0];
  const profile = [ // [forward, up, what the piece that ends here is]
    // the top falls toward the driver and ends in a rounded lip, so that its depth is seen
    [null, belt], [face + 0.022, belt - 0.028, 'carCabin'], [face + 0.006, belt - 0.035, 'carSeat'],
    [face, belt - 0.047, 'carCabin'], [face + 0.006, belt - 0.058, 'tyre'], [face + 0.012, belt - 0.19, 'carTrim'],
    [face + 0.03, belt - 0.215, 'carTrim'], [face + 0.07, belt - 0.27, 'carTrim'], [cowl - 0.01, floor, 'tyre'],
  ];
  const cuts = [-1, -0.55, 0, 0.55, 1]; // where the ledge under the windscreen has its corners, so that the two meet
  const at = ([f, y], s) => [s * foot, y, f ?? cowl + 0.07 * (1 - s * s)];
  S.smooth();
  for (let k = 0; k + 1 < profile.length; k++) {
    const p = profile[k], q = profile[k + 1];
    const out = [0, k < 3 ? 1 : 0.15, k < 1 ? 0 : -1];
    for (let i = 0; i + 1 < cuts.length; i++) S.quad(at(p, cuts[i]), at(p, cuts[i + 1]), at(q, cuts[i + 1]), at(q, cuts[i]), out, q[2], MAT.CABIN);
  }
  S.quad([-foot, floor, cowl], [foot, floor, cowl], [foot, belt - 0.035, cowl], [-foot, belt - 0.035, cowl], [0, 0, -1], 'tyre', MAT.CABIN); // behind it all, under the top
  for (const side of [-1, 1]) { // the ends
    for (let k = 1; k + 1 < profile.length; k++) S.tri(at(profile[0], side), at(profile[k], side), at(profile[k + 1], side), [-side, 0, 0], 'carCabin', MAT.CABIN);
  }
}

// The hood over the dials: an arch drawn back from the dash, with the dials' dark back inside it.
function instruments(S, kind) {
  const { dials, hood, face } = cabinPoints(kind), [r, top, lip] = hood;
  const [, y, f] = dials[0], foot = y - 0.065, deep = face + 0.03;
  const half = 0.135, thick = 0.014;
  const arch = (w, h) => Array.from({ length: 17 }, (_, i) => { // over the top, from the left foot to the right one
    const a = (i / 16) * Math.PI - Math.PI / 2, s = Math.sin(a), c = Math.cos(a);
    return [r + w * Math.sign(s) * Math.abs(s) ** 0.45, foot + (h - foot) * Math.abs(c) ** 0.45];
  });
  const out = arch(half, top), inn = arch(half - thick, top - thick);
  S.smooth();
  for (let i = 0; i < 16; i++) {
    const [ax, ay] = out[i], [bx, by] = out[i + 1], [cx, cy] = inn[i], [dx, dy] = inn[i + 1];
    const mx = (ax + bx) / 2 - r, my = (ay + by) / 2 - foot;
    S.quad([ax, ay, lip], [bx, by, lip], [bx, by - 0.028, deep], [ax, ay - 0.028, deep], [mx, my, 0], 'carTrim', MAT.CABIN);
    S.quad([cx, cy, lip], [dx, dy, lip], [dx, dy, deep], [cx, cy, deep], [-mx, -my, 0], 'tyre', MAT.CABIN);
    S.quad([ax, ay, lip], [bx, by, lip], [dx, dy, lip], [cx, cy, lip], [0, 0, -1], 'carSeat', MAT.CABIN); // its edge
    S.tri([cx, cy, f + 0.008], [dx, dy, f + 0.008], [r, foot, f + 0.008], [0, 0, -1], 'tyre', MAT.CABIN);
  }
  for (const [i, c] of dials.entries()) {
    const [x, cy, cf] = c;
    disc(S, c, 0.043, 'carTrim');
    annulus(S, [x, cy, cf - 0.002], 0.04, 0.047, 'rim');
    // marks round three quarters of it, and the hand
    const way = (a, rad) => [x + rad * Math.sin(a), cy + rad * Math.cos(a)];
    for (let k = 0; k <= 8; k++) {
      const a = (-135 + k * 33.75) * (Math.PI / 180), long = k % 2 ? 0.029 : 0.025;
      const p = (rad, da) => [...way(a + da, rad), cf - 0.004];
      S.quad(p(long, -0.045), p(0.037, -0.032), p(0.037, 0.032), p(long, 0.045), [0, 0, -1], 'lampHead', MAT.LAMP);
    }
    const hand = (rad, da) => [...way(DIAL_ZERO + da, rad), cf - 0.006]; // at zero: the shader turns it
    S.moving(PART.NEEDLE + i, c, () => S.tri(hand(0.033, 0), hand(0.008, 1.9), hand(0.008, -1.9), [0, 0, -1], 'lampBrake', MAT.LAMP));
    disc(S, [x, cy, cf - 0.008], 0.007, 'rim', MAT.CABIN, 10);
  }
}

// A vent: a bright frame round a dark mouth with slats.
function vent(S, x, y, f, w, h) {
  panel(S, -1, f, x - w / 2 - 0.007, x + w / 2 + 0.007, y - h / 2 - 0.007, y + h / 2 + 0.007, 'rim', MAT.CABIN);
  panel(S, -1, f - 0.002, x - w / 2, x + w / 2, y - h / 2, y + h / 2, 'tyre', MAT.CABIN);
  for (const k of [-0.25, 0.25]) panel(S, -1, f - 0.004, x - w / 2 + 0.004, x + w / 2 - 0.004, y + k * h - 0.003, y + k * h + 0.003, 'carSeat', MAT.CABIN);
}

// On the dash's face: a vent at each end and two in the middle, over the radio of the pickup or the screen of the small
// car, and the lid of the box before the passenger.
function fittings(S, kind, G, face, foot) {
  const { belt } = G, f = face - 0.006;
  const [, y, , hw, hh] = radioAt(kind, G, face);
  for (const side of [-1, 1]) vent(S, side * (foot - 0.11), belt - 0.105, f, 0.085, 0.055);
  for (const side of [-1, 1]) vent(S, side * (hw + 0.055), belt - 0.105, f, 0.08, 0.042);
  if (kind === 'pickup') {
    panel(S, -1, f, -hw, hw, y - hh, y + hh, 'rim', MAT.CABIN);
    panel(S, -1, f - 0.002, -hw + 0.007, hw - 0.007, y - hh + 0.007, y + hh - 0.007, 'tyre', MAT.CABIN);
    for (const side of [-1, 1]) {
      annulus(S, [side * 0.11, y, f - 0.006], 0, 0.02, 'rim', MAT.CABIN, 12);
      disc(S, [side * 0.11, y, f - 0.008], 0.009, 'carTrim', MAT.CABIN, 10);
    }
    panel(S, -1, f - 0.004, -0.07, 0.07, y + 0.003, y + 0.021, 'carGlass', MAT.LAMP);
    for (let k = -2; k <= 2; k++) panel(S, -1, f - 0.004, k * 0.028 - 0.01, k * 0.028 + 0.01, y - 0.02, y - 0.01, 'carSeat', MAT.CABIN);
  } else {
    panel(S, -1, f, -hw, hw, y - hh, y + hh, 'tyre', MAT.CABIN);
    panel(S, -1, f - 0.004, -hw + 0.013, hw - 0.013, y - hh + 0.011, y + hh - 0.011, 'carGlass', MAT.LAMP);
  }
  const x = foot - 0.36;
  panel(S, -1, f, x - 0.19, x + 0.19, belt - 0.198, belt - 0.138, 'carTrim', MAT.CABIN);
  panel(S, -1, f - 0.002, x - 0.183, x + 0.183, belt - 0.192, belt - 0.144, 'carCabin', MAT.CABIN);
  panel(S, -1, f - 0.004, x - 0.04, x + 0.04, belt - 0.158, belt - 0.148, 'rim', MAT.CABIN);
}

// The top and the lining of each front door, with an armrest.
function doorTops(S, G, face, foot) {
  const { belt, floor, cabinEnd } = G, front = Math.min(face + 0.1, G.screen[0] - 0.01);
  const lip = belt + 0.002; // over the dash's top, so that the two are never in one plane
  for (const side of [-1, 1]) {
    const at = (x, y, f) => [side * x, y, f], inn = [-side, 0, 0];
    S.smooth();
    S.quad(at(foot, lip, front), at(foot - 0.035, lip, front), at(foot - 0.035, lip, cabinEnd), at(foot, lip, cabinEnd), [0, 1, 0], 'carCabin', MAT.CABIN);
    S.quad(at(foot - 0.035, lip, front), at(foot - 0.05, belt - 0.03, front), at(foot - 0.05, belt - 0.03, cabinEnd), at(foot - 0.035, lip, cabinEnd), [-side, 1, 0], 'carTrim', MAT.CABIN);
    S.quad(at(foot - 0.05, belt - 0.03, front), at(foot - 0.04, belt - 0.16, front), at(foot - 0.04, belt - 0.16, cabinEnd), at(foot - 0.05, belt - 0.03, cabinEnd), inn, 'carTrim', MAT.CABIN);
    S.quad(at(foot - 0.04, belt - 0.16, front), at(foot - 0.04, floor, front), at(foot - 0.04, floor, cabinEnd), at(foot - 0.04, belt - 0.16, cabinEnd), inn, 'carCabin', MAT.CABIN);
    S.block(at(foot - 0.075, belt - 0.25, G.screen[0] - 0.75), [0.08, 0.055, 0.56], 0.018, 'carTrim', MAT.CABIN);
    S.block(at(foot - 0.06, belt - 0.16, G.screen[0] - 0.56), [0.022, 0.03, 0.11], 0.008, 'rim', MAT.CABIN);
  }
}

// The roof's edge over the windscreen and the mirror that hangs from it.
function overhead(S, kind, G, glass, roofY) {
  const { eye } = CARS[kind], { across, front } = glass;
  const bow = [-1, -0.55, 0, 0.55, 1];
  const at = (y, s, back) => [s * (across(y) - 0.055), y, front(y) + 0.07 * (1 - s * s) - back];
  S.smooth();
  for (let k = 0; k < 4; k++) {
    const a = bow[k], b = bow[k + 1];
    S.quad(at(roofY - 0.072, a, 0.03), at(roofY - 0.072, b, 0.03), at(roofY - 0.012, b, 0.045), at(roofY - 0.012, a, 0.045), [0, -0.3, -1], 'carSeat', MAT.LINING);
    S.quad(at(roofY - 0.072, a, 0.012), at(roofY - 0.072, b, 0.012), at(roofY - 0.072, b, 0.03), at(roofY - 0.072, a, 0.03), [0, -1, 0], 'carTrim', MAT.CABIN);
  }
  // where the eye is far under the roof, its lining comes down to where it is seen: a headliner across the car, with the
  // two visors folded up on it
  if (G.visor) {
    const [low, f] = G.visor, top = roofY - 0.012, back = G.screen[1] - 0.04;
    const w = across(low) - 0.012, up = across(top) - 0.012;
    const tone = (t) => [t, t, t, t];
    S.smooth();
    S.quad([-w, low, f], [w, low, f], [up, top, back], [-up, top, back], [0, -0.5, -1], 'carSeat', MAT.LINING);
    S.quad([-w, low, f], [w, low, f], [w, low + 0.01, f + 0.035], [-w, low + 0.01, f + 0.035], [0, -1, 0], 'carSeat', MAT.LINING, tone(0.7));
    // a point of the headliner: so far across and so far up it, `lift` proud of it
    const on = (x, k, lift) => [x, lerp(low, top, k) - lift * 0.45, lerp(f, back, k) - lift];
    for (const side of [-1, 1]) {
      const x = side * Math.abs(eye.right);
      const pad = (hw, k0, k1, cut, lift, t) => { // a rounded pad, as eight corners
        const c = cut / Math.hypot(top - low, back - f);
        const ring = [[-hw + cut, k1], [hw - cut, k1], [hw, k1 - c], [hw, k0 + c], [hw - cut, k0], [-hw + cut, k0], [-hw, k0 + c], [-hw, k1 - c]]
          .map(([dx, k]) => on(x + dx, k, lift));
        S.smooth();
        for (let i = 0; i < 8; i++) S.tri(ring[i], ring[(i + 1) % 8], on(x, (k0 + k1) / 2, lift), [0, -0.5, -1], 'carSeat', MAT.LINING, [t, t, t]);
      };
      pad(0.185, 0.17, 0.8, 0.045, 0.006, 0.62); // the gap round it
      pad(0.174, 0.2, 0.77, 0.038, 0.01, 0.87);  // the visor
      pad(0.06, 0.8, 0.86, 0.008, 0.008, 0.6);   // its hinge
    }
  }

  // the inside mirror, turned to the driver
  const { r, y, f, w, h } = G.mirror;
  const n = new THREE.Vector3(eye.right - r, (eye.up - y) * 0.6, eye.forward - f).normalize(); // [right, up, forward]
  const right = new THREE.Vector3(-n.z, 0, n.x).normalize(), up = new THREE.Vector3().crossVectors(right, n);
  if (up.y < 0) up.negate();
  if (right.x < 0) right.negate();
  const c = new THREE.Vector3(r, y, f);
  const on = (x, v, out) => c.clone().addScaledVector(right, x).addScaledVector(up, v).addScaledVector(n, out).toArray();
  const octagon = (hw, hh, cut, out) => [[-hw + cut, hh], [hw - cut, hh], [hw, hh - cut], [hw, -hh + cut], [hw - cut, -hh], [-hw + cut, -hh], [-hw, -hh + cut], [-hw, hh - cut]].map(([x, v]) => on(x, v, out));
  const rim = octagon(w / 2 + 0.008, h / 2 + 0.007, 0.012, 0), rear = octagon(w / 2 - 0.012, h / 2 - 0.006, 0.01, -0.018);
  const face = n.toArray(), away = [-n.x, -n.y, -n.z];
  S.smooth();
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    S.tri(rim[i], rim[j], on(0, 0, 0), face, 'tyre', MAT.CABIN);
    const mid = [(rim[i][0] + rim[j][0]) / 2 - r, (rim[i][1] + rim[j][1]) / 2 - y, (rim[i][2] + rim[j][2]) / 2 - f];
    S.quad(rim[i], rim[j], rear[j], rear[i], mid, 'carTrim', MAT.CABIN);
    S.tri(rear[i], rear[j], on(0, 0, -0.018), away, 'carTrim', MAT.CABIN);
  }
  glassInMirror(S, (x, v) => on(x, v, 0.002), w - 0.006, h - 0.004, 0.14, face);
  // its stalk, straight up to the roof's edge
  const [, , neckF] = on(0, 0, -0.012), top = G.visor ? G.visor[0] + 0.006 : roofY - 0.066, topF = G.visor ? G.visor[1] : G.screen[1] + 0.04;
  for (const [back, out] of [[-0.004, [0, 0, -1]], [0.004, [0, 0, 1]]]) {
    S.quad([r - 0.009, y + h / 2, neckF + back], [r + 0.009, y + h / 2, neckF + back], [r + 0.009, top, topF + back], [r - 0.009, top, topF + back], out, 'carTrim', MAT.CABIN);
  }
}

// The steering wheel: a round ring with three spokes and a hub, on a column that leans away from the driver.
function helm(S, kind, face) {
  const hub = cabinPoints(kind).helm, lean = 0.34; // from upright, its top away
  const up = [0, Math.cos(lean), Math.sin(lean)];
  const R = 0.142, TUBE = 0.015, N = 40, M = 8;
  S.moving(PART.HELM, hub, () => {
    // `a` round from the top, clockwise to the driver; `depth` away from the driver
    const at = (a, rad, depth) => [hub[0] + rad * Math.sin(a), hub[1] + up[1] * rad * Math.cos(a) - up[2] * depth, hub[2] + up[2] * rad * Math.cos(a) + up[1] * depth];
    const toDriver = [0, up[2], -up[1]];
    S.smooth();
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
      for (let k = 0; k < M; k++) {
        const t = (k / M) * Math.PI * 2, u = ((k + 1) / M) * Math.PI * 2, m = (t + u) / 2, mid = (a + b) / 2;
        const p = (round, v) => at(round, R + TUBE * Math.cos(v), TUBE * Math.sin(v));
        const c = Math.cos(m), d = Math.sin(m);
        const out = [Math.sin(mid) * c, up[1] * Math.cos(mid) * c - up[2] * d, up[2] * Math.cos(mid) * c + up[1] * d];
        S.quad(p(a, t), p(b, t), p(b, u), p(a, u), out, 'tyre', MAT.CABIN);
      }
    }
    for (const deg of [97, 180, 263]) { // the spokes: narrower to the rim, with sides
      const a = (deg * Math.PI) / 180, side = a + Math.PI / 2;
      const p = (rad, w, depth) => {
        const q = at(a, rad, depth), o = at(side, w, 0);
        return [q[0] + o[0] - hub[0], q[1] + o[1] - hub[1], q[2] + o[2] - hub[2]];
      };
      const sideways = (s) => { const o = at(side, s, 0); return [o[0] - hub[0], o[1] - hub[1], o[2] - hub[2]]; };
      S.smooth();
      S.quad(p(0.02, -0.032, -0.008), p(R, -0.016, -0.006), p(R, 0.016, -0.006), p(0.02, 0.032, -0.008), toDriver, 'carTrim', MAT.CABIN);
      for (const s of [-1, 1]) S.quad(p(0.02, s * 0.032, -0.008), p(R, s * 0.016, -0.006), p(R, s * 0.016, 0.01), p(0.02, s * 0.032, 0.012), sideways(s), 'tyre', MAT.CABIN);
    }
    const ring = (i, rad, depth) => at((i / 24) * Math.PI * 2, rad, depth);
    S.smooth();
    for (let i = 0; i < 24; i++) {
      const a = ((i + 0.5) / 24) * Math.PI * 2, out = [Math.sin(a), Math.cos(a) * up[1], Math.cos(a) * up[2]];
      S.tri(ring(i, 0.032, -0.022), ring(i + 1, 0.032, -0.022), at(0, 0, -0.026), toDriver, 'carCabin', MAT.CABIN);
      S.quad(ring(i, 0.032, -0.022), ring(i + 1, 0.032, -0.022), ring(i + 1, 0.046, -0.008), ring(i, 0.046, -0.008), toDriver, 'carTrim', MAT.CABIN);
      S.quad(ring(i, 0.046, -0.008), ring(i + 1, 0.046, -0.008), ring(i + 1, 0.046, 0.016), ring(i, 0.046, 0.016), out, 'carTrim', MAT.CABIN);
    }
  });
  S.block([hub[0], hub[1] - 0.02, (hub[2] + 0.02 + face) / 2], [0.08, 0.07, face - hub[2] - 0.02], 0.02, 'carTrim', MAT.CABIN);
  return up;
}

// Dash, instruments, steering wheel and column, doors' tops, the roof's edge, mirror, seats, console and floor.
function interior(S, kind, G, glass, roofY) {
  const { eye } = CARS[kind], { body, floor, screen } = G, cowl = screen[0], w = body - 0.08, foot = body - 0.07;
  const rearEnd = kind === 'pickup' ? G.back[0] + 0.05 : -1.75, { face } = cabinPoints(kind);
  S.smooth();
  S.quad([-w, floor, cowl], [w, floor, cowl], [w, floor, rearEnd], [-w, floor, rearEnd], [0, 1, 0], 'carCabin');
  dash(S, G, face, body - 0.065);
  instruments(S, kind);
  fittings(S, kind, G, face, foot);
  doorTops(S, G, face, foot);
  overhead(S, kind, G, glass, roofY);
  S.block([0, floor + 0.13, eye.forward + 0.15], [0.2, 0.24, 0.8], 0.03, 'carTrim', MAT.CABIN);
  for (const side of [-1, 1]) seat(S, side * Math.abs(eye.right), eye.forward - 0.05, floor);
  if (kind === 'small') {
    S.block([0, floor + 0.2, -1.22], [1.4, 0.16, 0.46], 0, 'carSeat');
    S.block([0, floor + 0.46, -1.52], [1.42, 0.52, 0.14], 0.06, 'carSeat', MAT.MATTE, 0.2);
    for (const side of [-1, 1]) S.block([side * 0.4, floor + 0.78, -1.6], [0.22, 0.12, 0.09], 0.035, 'carSeat');
  }
  return helm(S, kind, face);
}

// A mirror on each front door, its glass toward the back: a painted housing, rounded to the front, and on its back a
// dark frame with the glass in it.
function mirrors(S, G, size) {
  for (const side of [-1, 1]) {
    const r = side * (size.width / 2 - 0.075), y = G.belt + G.wing.up, f = G.screen[0] - G.wing.back, tall = size.height > 1.7;
    const inner = G.body - 0.068; // the arm starts at the foot of the window: none of it shows inside
    S.block([side * (inner + 0.05), G.belt + 0.03, f], [0.1, 0.035, 0.05], 0.012, 'carTrim');
    const hw = 0.075, hh = tall ? 0.105 : 0.075;
    const ring = (w, h, cut, at) => [[-w + cut, h], [w - cut, h], [w, h - cut], [w, -h + cut], [w - cut, -h], [-w + cut, -h], [-w, -h + cut], [-w, h - cut]]
      .map(([x, v]) => [r + x, y + v, at]);
    const rings = [ring(hw - 0.006, hh - 0.006, 0.03, f - 0.05), ring(hw, hh, 0.034, f - 0.025), ring(hw, hh, 0.04, f + 0.012), ring(hw - 0.03, hh - 0.03, 0.03, f + 0.05)];
    S.smooth();
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8, a = rings[k][i], b = rings[k][j];
        S.quad(a, b, rings[k + 1][j], rings[k + 1][i], [(a[0] + b[0]) / 2 - r, (a[1] + b[1]) / 2 - y, (k - 1) * 0.04], 'paint', MAT.PAINT);
      }
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      S.tri(rings[3][i], rings[3][j], [r, y, f + 0.05], [0, 0, 1], 'paint', MAT.PAINT);
      S.tri(rings[0][i], rings[0][j], [r, y, f - 0.05], [0, 0, -1], 'carTrim');
    }
    glassInMirror(S, (x, v) => [r + x, y + v, f - 0.053], 0.108, 2 * hh - 0.05, -0.12 * side, [0, 0, -1]);
  }
}

// A bumper across one end: rounded in section, its ends drawn back along the body.
function bumper(S, f, dir, y, height, half, role = 'carTrim') {
  const along = [-1, -0.88, 0, 0.88, 1];
  const back = (s) => (Math.abs(s) === 1 ? 0.2 : Math.abs(s) === 0.88 ? 0.05 : 0);
  const profile = [[-0.16, -0.5], [-0.03, -0.5], [0, -0.28], [0, 0.28], [-0.035, 0.5], [-0.16, 0.5]];
  const out = [[0, -1, 0], [0, -0.6, 1], [0, 0, 1], [0, 0.6, 1], [0, 1, 0]];
  S.smooth();
  const at = (s, [d, h]) => [s * half, y + h * height, f + dir * (d - back(s))];
  for (let i = 0; i + 1 < along.length; i++) {
    for (let k = 0; k + 1 < profile.length; k++) {
      S.quad(at(along[i], profile[k]), at(along[i + 1], profile[k]), at(along[i + 1], profile[k + 1]), at(along[i], profile[k + 1]),
        [0, out[k][1], out[k][2] * dir], role);
    }
  }
  for (const s of [-1, 1]) {
    for (let k = 1; k + 1 < profile.length; k++) S.tri(at(s, profile[0]), at(s, profile[k]), at(s, profile[k + 1]), [s, 0, 0], role);
  }
}

// A dark line on the side of the body, standing just off it: a door's edge.
function seam(S, list, side, f, fromY, toY) {
  const i = Math.max(0, list.findIndex((s) => s.f <= f) - 1);
  const a = list[i], b = list[i + 1] ?? a, t = a === b ? 0 : (a.f - f) / (a.f - b.f);
  const line = a.line.map((p, k) => [lerp(p[0], b.line[k][0], t), lerp(p[1], b.line[k][1], t)]);
  for (let k = 0; k < 3; k++) {
    const lo = Math.max(line[k][1], fromY), hi = Math.min(line[k + 1][1], toY);
    if (hi - lo < 0.005) continue;
    const at = (y, df) => [side * (lerp(line[k][0], line[k + 1][0], (y - line[k][1]) / (line[k + 1][1] - line[k][1])) + 0.004), y, f + df];
    S.quad(at(lo, -0.008), at(hi, -0.008), at(hi, 0.008), at(lo, 0.008), [side, SIDE_OUT[k][1], 0], 'carTrim');
  }
}

// A flat panel on an end face, `lift` proud of it.
function panel(S, out, f, r0, r1, y0, y1, role, mat) {
  S.quad([r0, y0, f], [r1, y0, f], [r1, y1, f], [r0, y1, f], [0, 0, out], role, mat);
}

// The soft shade painted on the ground: darkest under the middle, gone a little outside the car.
function shade(S, size) {
  const hw = size.width / 2, hl = size.length / 2;
  const ring = (w, l, c) => [[w - c, l], [w, l - c], [w, -l + c], [w - c, -l], [-w + c, -l], [-w, -l + c], [-w, l - c], [-w + c, l]]
    .map(([r, f]) => [r, 0.025, f]);
  const rings = [ring(hw - 0.3, hl - 0.4, 0.2), ring(hw - 0.02, hl - 0.08, 0.35), ring(hw + 0.28, hl + 0.24, 0.55)];
  const alpha = [0.52, 0.36, 0];
  S.smooth();
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    S.tri([0, 0.025, 0], rings[0][i], rings[0][j], [0, 1, 0], 'carShade', MAT.SHADE, [0.52, 0.52, 0.52]);
    for (let k = 0; k < 2; k++) {
      S.quad(rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j], [0, 1, 0], 'carShade', MAT.SHADE, [alpha[k], alpha[k + 1], alpha[k + 1], alpha[k]]);
    }
  }
}

// The dark frame under the floor, which keeps the wheel wells and the view from below closed.
function chassis(S, G, axles, size, floor) {
  const w = size.track / 2 - G.tyre / 2 - 0.02, front = axles[0] + G.arch, back = axles[1] - G.arch;
  S.block([0, (G.sill - 0.06 + floor) / 2, (front + back) / 2], [2 * w, floor - G.sill + 0.04, front - back], 0, 'carTrim');
}

function pickup(S, size, G) {
  const { body: w, belt, sill, arch, screen, back } = G, hub = size.wheel, half = size.length / 2;
  const axles = [size.wheelbase / 2, -size.wheelbase / 2];
  const bedFront = back[0], bedBack = -half + 0.07, bedFloor = 0.8;

  const nose = sections([
    { f: half - 0.09, w: w - 0.1, low: 0.55, top: belt - 0.14 }, { f: half - 0.22, w: w - 0.025, low: sill + 0.06, top: belt - 0.1 },
    { f: half - 0.55, w, low: sill, top: belt - 0.08 }, { f: screen[0], w, low: sill, top: belt },
  ], axles, hub, arch);
  const doors = sections([{ f: screen[0], w, low: sill, top: belt }, { f: bedFront, w, low: sill, top: belt }], axles, hub, arch);
  const bed = sections([
    { f: bedFront, w, low: sill, top: belt }, { f: -half + 0.42, w, low: sill + 0.06, top: belt }, { f: bedBack, w: w - 0.03, low: 0.6, top: belt },
  ], axles, hub, arch);
  sides(S, nose); sides(S, doors); sides(S, bed);
  cap(S, nose[0], 1, 'paint', 0.04);
  lid(S, nose, 0.04);
  cap(S, bed[bed.length - 1], -1);
  arches(S, axles, hub, arch, w, G.flare, size.track / 2 - G.tyre / 2 - 0.02);

  // the load bed: rail caps, inner walls and floor, a front wall and a tailgate
  const inner = w - 0.17;
  for (const side of [-1, 1]) {
    S.smooth();
    for (let i = 0; i + 1 < bed.length; i++) {
      const a = bed[i], b = bed[i + 1];
      S.quad([side * a.line[3][0], belt, a.f], [side * b.line[3][0], belt, b.f], [side * inner, belt, b.f], [side * inner, belt, a.f], [0, 1, 0], 'carTrim');
      S.quad([side * inner, belt, a.f], [side * inner, belt, b.f], [side * inner, bedFloor, b.f], [side * inner, bedFloor, a.f], [-side, 0, 0], 'paint', MAT.PAINT);
    }
    S.block([side * (inner - 0.055), bedFloor + 0.07, axles[1]], [0.12, 0.16, 2 * arch - 0.04], 0, 'carTrim'); // over the wheel
  }
  S.smooth();
  S.quad([-inner, bedFloor, bedFront], [inner, bedFloor, bedFront], [inner, bedFloor, bedBack], [-inner, bedFloor, bedBack], [0, 1, 0], 'carTrim');
  for (const r of [-0.45, -0.15, 0.15, 0.45]) { // the floor's ribs
    S.quad([r - 0.03, bedFloor + 0.006, bedFront - 0.1], [r + 0.03, bedFloor + 0.006, bedFront - 0.1], [r + 0.03, bedFloor + 0.006, bedBack + 0.1], [r - 0.03, bedFloor + 0.006, bedBack + 0.1], [0, 1, 0], 'carCabin');
  }
  cap(S, doors[doors.length - 1], -1); // the back of the cab, as wide as the body at every height
  S.block([0, (bedFloor + belt) / 2 - 0.02, bedBack + 0.04], [2 * w - 0.34, belt - bedFloor + 0.04, 0.09], 0.025, 'paint', MAT.PAINT); // the tailgate
  panel(S, -1, bedBack - 0.008, -0.13, 0.13, belt - 0.15, belt - 0.09, 'carTrim');

  // the face: grille with bright bars, lamps, bumper
  const face = half - 0.088;
  panel(S, 1, face, -0.48, 0.48, 0.66, 0.96, 'carTrim');
  for (const y of [0.73, 0.81, 0.89]) panel(S, 1, face + 0.005, -0.44, 0.44, y - 0.012, y + 0.012, 'rim');
  for (const side of [-1, 1]) {
    S.block([side * 0.64, 0.89, face - 0.005], [0.25, 0.14, 0.05], 0.022, 'lampHead', MAT.LAMP);
    S.block([side * 0.64, 0.74, face - 0.008], [0.25, 0.08, 0.035], 0, 'rim');
    S.block([side * (w - 0.1), 0.93, bedBack - 0.012], [0.11, 0.33, 0.045], 0, 'lampTail', MAT.TAIL);
  }
  bumper(S, half, 1, 0.56, 0.2, w - 0.02);
  bumper(S, -half, -1, 0.6, 0.16, w - 0.03);

  for (const side of [-1, 1]) {
    for (const f of [screen[0] - 0.09, -0.2, bedFront + 0.09]) seam(S, doors, side, f, sill + 0.08, belt);
    for (const f of [0.02, -0.64]) S.block([side * (w - 0.004), belt - 0.15, f], [0.025, 0.04, 0.15], 0, 'carTrim');
    S.block([side * (w - 0.03), sill + 0.015, 0], [0.09, 0.08, size.wheelbase - 2 * arch - 0.06], 0, 'carTrim'); // the step
  }
  return { axles };
}

function small(S, size, G) {
  const { body: w, belt, sill, arch, screen, back } = G, hub = size.wheel, half = size.length / 2;
  const axles = [size.wheelbase / 2, -size.wheelbase / 2];
  const nose = sections([
    { f: half - 0.05, w: w - 0.17, low: 0.36, top: belt - 0.21 }, { f: half - 0.17, w: w - 0.06, low: sill, top: belt - 0.12 },
    { f: half - 0.45, w: w - 0.008, low: sill, top: belt - 0.055 }, { f: screen[0], w, low: sill, top: belt },
  ], axles, hub, arch);
  const rest = sections([
    { f: screen[0], w, low: sill, top: belt }, { f: -1.4, w, low: sill, top: belt }, { f: back[0], w: w - 0.04, low: sill + 0.04, top: belt },
    { f: -half + 0.04, w: w - 0.1, low: 0.4, top: belt - 0.08 },
  ], axles, hub, arch);
  sides(S, nose); sides(S, rest);
  cap(S, nose[0], 1, 'paint', 0.04);
  lid(S, nose, 0.04);
  cap(S, rest[rest.length - 1], -1);
  lid(S, rest.filter((s) => s.f <= back[0]), 0); // the ledge of the hatch
  arches(S, axles, hub, arch, w, G.flare, size.track / 2 - G.tyre / 2 - 0.02);

  const face = half - 0.048, tail = -half + 0.038;
  panel(S, 1, face, -0.66, 0.66, 0.53, 0.68, 'carTrim');
  panel(S, 1, face + 0.004, -0.29, 0.29, 0.598, 0.613, 'rim');
  panel(S, 1, face, -0.32, 0.32, 0.45, 0.5, 'carTrim');
  for (const side of [-1, 1]) {
    S.block([side * 0.48, 0.605, face - 0.006], [0.27, 0.1, 0.045], 0.025, 'lampHead', MAT.LAMP);
    S.block([side * (w - 0.17), 0.76, tail - 0.004], [0.13, 0.19, 0.04], 0.022, 'lampTail', MAT.TAIL);
    for (const f of [screen[0] - 0.08, -0.46]) seam(S, rest, side, f, sill + 0.08, belt);
    S.block([side * (w - 0.004), belt - 0.13, -0.3], [0.025, 0.035, 0.13], 0, 'carTrim');
    S.block([side * (w - 0.035), sill + 0.025, 0], [0.075, 0.08, size.wheelbase - 2 * arch - 0.04], 0, 'carTrim');
  }
  panel(S, -1, tail - 0.006, -0.3, 0.3, 0.56, 0.7, 'carTrim');
  bumper(S, half, 1, 0.37, 0.18, w - 0.11);
  bumper(S, -half, -1, 0.43, 0.2, w - 0.07);
  S.block([0, size.height - 0.075, back[1] - 0.02], [0.9, 0.035, 0.13], 0, 'carTrim'); // the lip over the hatch
  return { axles };
}

// The mesh of one car. `palette` gives the colours by role; its own paint is pickupPaint or smallPaint.
function carGeometry(kind, palette) {
  const size = CARS[kind], G = SHAPE[kind];
  const S = shell({ ...palette, paint: palette[`${kind}Paint`] });
  shade(S, size);
  const { axles } = (kind === 'pickup' ? pickup : small)(S, size, G);
  chassis(S, G, axles, size, G.floor);
  const glass = cabin(S, G, size.height - 0.045);
  const column = interior(S, kind, G, glass, size.height - 0.045);
  mirrors(S, G, size);
  for (const [i, axle] of axles.entries()) {
    for (const side of [-1, 1]) {
      const at = [side * size.track / 2, size.wheel, axle];
      S.moving(i === 0 ? PART.FRONT : PART.REAR, at, () => wheel(S, side, at, size.wheel, G.tyre));
    }
  }
  // the shade lies under everything and glass is blended over everything, so they are the first and the last
  const geo = S.geometry((mat) => (mat === MAT.SHADE ? 0 : mat === MAT.GLASS ? 2 : 1));
  return { geo, column };
}

const vertexShader = /* glsl */`
attribute vec2 aMat; attribute vec4 aMove;
uniform vec3 uWheels;      // how far the wheels have rolled, the front wheels' angle, the steering wheel's
uniform vec3 uColumn;      // the steering column, in the model
uniform vec2 uDials;       // how far the two needles have turned from zero, clockwise to the driver
varying vec3 vCol, vN, vWorld; varying vec2 vMat;
vec3 about(vec3 v, vec3 axis, float a) { return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a)); }
void main() {
  vec3 p = position, n = normal;
  if (aMove.w > 0.5) {
    vec3 r = p - aMove.xyz;
    if (aMove.w > 3.5) {
      float turn = aMove.w > 4.5 ? uDials.y : uDials.x;
      r = about(r, vec3(0.0, 0.0, 1.0), -turn);
    } else if (aMove.w > 2.5) {
      r = about(r, uColumn, -uWheels.z); n = about(n, uColumn, -uWheels.z);
    } else {
      r = about(r, vec3(1.0, 0.0, 0.0), -uWheels.x); n = about(n, vec3(1.0, 0.0, 0.0), -uWheels.x);
      if (aMove.w > 1.5) { r = about(r, vec3(0.0, 1.0, 0.0), -uWheels.y); n = about(n, vec3(0.0, 1.0, 0.0), -uWheels.y); }
    }
    p = aMove.xyz + r;
  }
  vCol = color; vMat = aMat;
  vec4 wp = modelMatrix * vec4(p, 1.0); vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// The two fragment shaders read the same things. uTail is the tail lamps' colour now, uInside what a face seen from
// behind shows and uLining what the inside of the roof does; through glass seen from inside there is hardly anything.
// The lining is a light cloth grey whatever the light does outside: it takes no sun, only a little by the way it faces.
const READS = /* glsl */`
uniform vec3 uTail, uInside, uLining;
varying vec3 vCol, vN, vWorld; varying vec2 vMat;`;

const classicFragment = /* glsl */`${READS}
uniform vec3 uSkyMid;
void main() {
  vec3 n = normalize(vN), view = normalize(vWorld - cameraPosition);
  int mat = int(vMat.x + 0.5);
  float alpha = vMat.y;
  vec3 col;
  if (mat == 4) {
    col = fog(vCol, vWorld);
  } else if (mat == 8 || (mat == 7 && !gl_FrontFacing)) {
    col = uLining * (mat == 8 ? alpha : 1.0) * (0.86 + 0.16 * (1.0 - abs(n.y)));
    alpha = 1.0;
  } else if (!gl_FrontFacing) {
    col = mat == 2 ? vCol : uInside;
    if (mat == 2) alpha = 0.07;
  } else if (mat == 2) {
    float glance = pow(1.0 - abs(dot(view, n)), 2.0);
    col = fog(mix(vCol, uSkyMid, 0.2 + 0.6 * glance) , vWorld);
    alpha = 0.55 + 0.35 * glance;
    if (vMat.y < 0.99) { col = mix(col, uInside, 0.35); alpha = max(alpha, vMat.y); }
  } else if (mat == 5) {
    col = fog(uTail, vWorld);
  } else if (mat == 6) {
    col = fog(vCol * (0.9 + 0.22 * max(n.y, 0.0) - 0.12 * max(-n.y, 0.0) + 0.14 * max(dot(n, uSunDir), 0.0)), vWorld);
  } else {
    col = twoTone(vCol, n, 1.0);
    if (mat == 3) col = mix(col, vCol, 0.6);
    col = fog(col, vWorld);
  }
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

// Under Realistic's light: paint and glass mirror its sky, as the shop windows do, and no shadow is read for the sheen.
const realFragment = /* glsl */`${READS}
void main() {
  vec3 n = normalize(vN), view = normalize(vWorld - cameraPosition);
  int mat = int(vMat.x + 0.5);
  float alpha = vMat.y;
  float sh = rlShadow(vWorld, n);
  vec3 col;
  if (mat == 4) {
    col = vec3(0.0);
  } else if (mat == 8 || (mat == 7 && !gl_FrontFacing)) {
    col = uLining * (mat == 8 ? alpha : 1.0) * (0.62 + 0.14 * (1.0 - abs(n.y))); // darker: the sky here is deeper
    alpha = 1.0;
  } else if (!gl_FrontFacing) {
    col = rlFinish(mat == 2 ? vCol : rlLit(uInside, -n, 0.8, sh * 0.4) * 1.6, vWorld);
    if (mat == 2) alpha = 0.05;
  } else {
    float fresnel = 0.05 + 0.9 * pow(clamp(1.0 + dot(view, n), 0.0, 1.0), 4.0);
    vec3 mirror = reflect(view, n);
    // below the horizon a car mirrors the road round it, not the sky
    vec3 seen = mix(uGroundAmb * 0.22, rlSky(vec3(mirror.x, abs(mirror.y), mirror.z)), smoothstep(-0.08, 0.06, mirror.y));
    float glint = pow(max(dot(mirror, uSunDir), 0.0), 120.0) * sh;
    if (mat == 2) {
      col = mix(vCol * 0.12, seen, clamp(0.12 + fresnel, 0.0, 1.0)) + uSunCol * glint;
      alpha = clamp(0.38 + fresnel + glint, 0.0, 1.0);
      if (vMat.y < 0.99) { col *= 0.65; alpha = max(alpha, vMat.y); }
    } else if (mat == 5) {
      col = uTail * 1.5 + seen * fresnel * 0.2;
    } else if (mat == 6) {
      col = rlLit(vCol, n, 1.0, sh * 0.4) * 1.9; // no light is bounced about inside: it is given some
    } else {
      col = rlLit(vCol, n, 1.0, sh);
      if (mat == 1 || mat == 7) col = mix(col, seen, fresnel * 0.55) + uSunCol * glint * 0.6;
      if (mat == 3) col = vCol * 1.3 + seen * fresnel;
    }
    col = rlFinish(col, vWorld);
  }
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

const OWN_MAIN = 'varying vec3 vCol, vN, vWorld;'; // where the fragment shader of a material from makeMaterial begins

function carMaterial(uniforms, makeMaterial) {
  if (!makeMaterial) {
    return new THREE.ShaderMaterial({
      uniforms: { ...U, ...uniforms }, vertexColors: true, vertexShader,
      fragmentShader: `${LIGHT}${FOG}${classicFragment}`,
    });
  }
  // a look with its own light: its material brings the light's uniforms and functions, and this car's own end
  const material = makeMaterial({ value: null }, { value: null }, vertexShader);
  const at = material.fragmentShader.lastIndexOf(OWN_MAIN);
  if (at < 0) throw new Error('the look\'s material has no place for a car\'s shader');
  material.fragmentShader = material.fragmentShader.slice(0, at) + realFragment;
  Object.assign(material.uniforms, uniforms);
  material.vertexColors = true;
  return material;
}

// buildVehicle(kind, palette, makeMaterial) -> { object, update(car, dt, wheels) }. update() places the object as the
// car is, rolls the wheels, turns the front ones to `wheels` radians (the car's steer where not given), turns the needles and lights the lamps, with no allocation. A look with its own light passes the factory the
// figure takes (player/avatar.js). Whoever adds the object says when it is seen; it casts no shadow.
export function buildVehicle(kind, palette, makeMaterial) {
  if (!SHAPE[kind]) throw new Error(`no car ${kind}`);
  const { geo, column } = carGeometry(kind, palette);
  const colour = (role) => new THREE.Color(palette[role]);
  const tail = colour('lampTail'), brake = colour('lampBrake'), reverse = colour('lampReverse');
  const uniforms = {
    uWheels: { value: new THREE.Vector3() },
    uColumn: { value: new THREE.Vector3(0, column[2], column[1]) }, // toward the driver, in the model's frame
    uTail: { value: tail.clone() },
    uInside: { value: colour('carCabin') },
    uLining: { value: colour('carSeat').lerp(colour('rim'), 0.25) },
    uDials: { value: new THREE.Vector2() },
  };
  const material = carMaterial(uniforms, makeMaterial);
  material.transparent = true;      // for the glass and the shade, in one call with the rest
  material.side = THREE.DoubleSide;
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geo, material);
  const object = new THREE.Group();
  object.add(mesh);
  object.rotation.order = 'YXZ';
  const radius = CARS[kind].wheel;
  let rolled = 0;
  return {
    object,
    update(car, dt, wheels = car.steer) {
      object.position.set(car.x, car.y, car.z);
      object.rotation.set(car.pitch, -car.yaw, car.roll);
      rolled = (rolled + (car.u * dt) / radius) % (Math.PI * 2);
      uniforms.uWheels.value.set(rolled, wheels, car.steer * STEERING_RATIO);
      const turned = Math.min(Math.abs(car.u) / DIAL_TOP, 1) * DIAL_SWEEP;
      uniforms.uDials.value.set(turned, turned * 0.75); // the second as a count of revs, which never gets so far
      uniforms.uTail.value.copy(car.reversing ? reverse : car.braking ? brake : tail);
    },
  };
}
