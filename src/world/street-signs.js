// street-signs.js: the traffic lights, the stop and give way signs and the bus stop posts, as a tile layer fills and
// empties it. Where each stands is worked out from the road graph, traffic.json and the loaded tiles; what the lamps
// show from shared/signals.js. All that stands still is one BatchedMesh and every lamp one InstancedMesh. The only
// lettering is the two road words, built of strokes.
//
// An item's frame: fx, fz is the way of the traffic it speaks to, right of it is (-fz, fx). A shape is built facing
// +z, towards that traffic, with +x its reader's right and y = 0 at its place. A part or lamp marked `about` faces the
// other way.
//
// Two draw calls, where the browser has WEBGL_multi_draw; without it three.js draws each part of the batch by itself,
// which near the densest crossings is some 90 calls.
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';
import { sample, project, laneOffset, edgeRuns } from '../shared/road.js';
import { arrowFor, lightAt, walkAt } from '../shared/signals.js';
import { trunksOf } from '../shared/trunks.js';
import { blockedAt, RIM } from '../shared/nodrive.js';
import { pointInRing, pointInRings } from '../shared/poly.js';
import { tileKey, tileOrigin, TILE_SIZE } from '../shared/tilegrid.js';

export const SIGNS = {
  far: 200,            // m: further than this nothing is drawn
  triangles: 10_000,   // and never more than this, the nearest first
  under: 4.6,          // m from the road to the bottom of a signal head
  sign: 2.1,           // m to the bottom of a sign
  before: 1,           // m a sign stands before its line
  stagger: 7,          // s: crossing j is this much times j further in its cycle
};
const PITCH = 0.36, LENS = 0.32, RIMMED = 0.07; // m between a head's lamps, across a lens, and of backplate round a head
const ARM = 5.45;                // m of the mast arm over the road
const OFF = 0.2;                 // m a head's housing starts ahead of the arm's axis
const APART = 2.7;               // m between the two heads over one lane
const REACH = 21;                // m: no arm is longer
const OVER = 10;
const CROWDED = 100;             // what a pole near another of its crossing, or an arm across one, counts for
const APIECE = 3;                // m at least between the poles of one crossing
const HIDDEN = 8;                // m out of the way a sign rather stands than behind a trunk
const PLATE = { stop: 0.375, yield: 0.45, bus: 0.22 }; // half as wide as each
const PARTS = 1800, LAMPS = 800; // shapes and lamps that can be drawn at once
const MOVED = 6;                 // m the eye moves before what is drawn is chosen again
const NEED = { signal: 45, sign: 20 }; // m round a place whose tiles must be there before it is built
const WIDE = 1.5, PAST = 1.2;    // m: the narrowest paving a post may stand on, and what it leaves to pass by
const SHAPE = { DISC: 0, ARROW: 1, HAND: 2, WALKER: 3 };

// ---- the shapes ---------------------------------------------------------------------------------------------------------

function builder(palette) {
  const position = [], normal = [], colour = [], colours = new Map();
  const colourOf = (role) => colours.get(role) ?? colours.set(role, new THREE.Color(palette[role])).get(role);
  const push = (p, n, c) => { position.push(...p); normal.push(...n); colour.push(c.r, c.g, c.b); };
  // a triangle wound to face its normals
  const tri = (a, b, c, na, role, nb = na, nc = na) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const d = (u[1] * v[2] - u[2] * v[1]) * na[0] + (u[2] * v[0] - u[0] * v[2]) * na[1] + (u[0] * v[1] - u[1] * v[0]) * na[2];
    const k = colourOf(role);
    push(a, na, k);
    if (d < 0) { push(c, nc, k); push(b, nb, k); } else { push(b, nb, k); push(c, nc, k); }
  };
  const quad = (a, b, c, d, n, role) => { tri(a, b, c, n, role); tri(a, c, d, n, role); };
  const box = (x0, x1, y0, y1, z0, z1, role) => {
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], role);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], role);
    quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], role);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], role);
    quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], role);
    quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], role);
  };
  // a round bar from a to b, along x or y, of radius ra to rb, closed at b
  const bar = (a, b, ra, rb, sides, role) => {
    const axis = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1;
    const n = (i) => {
      const t = (i / sides) * Math.PI * 2, out = [0, 0, Math.sin(t)];
      out[1 - axis] = Math.cos(t);
      return out;
    };
    const at = (c, r, i) => n(i).map((v, k) => c[k] + v * r);
    const end = [0, 0, 0];
    end[axis] = Math.sign(b[axis] - a[axis]);
    for (let i = 0; i < sides; i++) {
      tri(at(a, ra, i), at(b, rb, i), at(b, rb, i + 1), n(i), role, n(i), n(i + 1));
      tri(at(a, ra, i), at(b, rb, i + 1), at(a, ra, i + 1), n(i), role, n(i + 1), n(i + 1));
      tri(b, at(b, rb, i), at(b, rb, i + 1), end, role);
    }
  };
  // a flat convex face at z, facing +z or -z: points [x, y]
  const face = (points, z, role, way = 1) => {
    for (let i = 1; i + 1 < points.length; i++) tri([...points[0], z], [...points[i], z], [...points[i + 1], z], [0, 0, way], role);
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    return g;
  };
  return { tri, quad, box, bar, face, geometry };
}

// The letters of the two road words as strokes on a square, [x, y] from the lower left.
const LETTERS = {
  S: [[[1, 0.84], [0.76, 1], [0.24, 1], [0, 0.84], [0, 0.66], [0.2, 0.54], [0.8, 0.46], [1, 0.34], [1, 0.16], [0.76, 0], [0.24, 0], [0, 0.16]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  O: [[[0.25, 0], [0.75, 0], [1, 0.18], [1, 0.82], [0.75, 1], [0.25, 1], [0, 0.82], [0, 0.18], [0.25, 0]]],
  P: [[[0, 0], [0, 1], [0.74, 1], [1, 0.85], [1, 0.62], [0.74, 0.46], [0, 0.46]]],
  Y: [[[0, 1], [0.5, 0.5], [1, 1]], [[0.5, 0.5], [0.5, 0]]],
  I: [[[0.5, 1], [0.5, 0]]],
  E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, 0.52], [0.8, 0.52]]],
  L: [[[0, 1], [0, 0], [1, 0]]],
  D: [[[0, 0], [0, 1], [0.6, 1], [1, 0.74], [1, 0.26], [0.6, 0], [0, 0]]],
};

// a word centred on x = 0 with its foot at y: letters w wide and h high, of strokes t thick, `gap` apart
function word(B, text, y, w, h, t, gap, z, role) {
  const wide = (c) => (c === 'I' ? t : w);
  let x = -([...text].reduce((sum, c) => sum + wide(c) + gap, -gap)) / 2;
  for (const c of text) {
    for (const line of LETTERS[c]) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]].map(([u, v]) => [x + t / 2 + u * (wide(c) - t), y + t / 2 + v * (h - t)]);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = ((b[0] - a[0]) / L) * (t / 2), uy = ((b[1] - a[1]) / L) * (t / 2);
        B.face([[a[0] - ux + uy, a[1] - uy - ux], [b[0] + ux + uy, b[1] + uy - ux], [b[0] + ux - uy, b[1] + uy + ux], [a[0] - ux - uy, a[1] - uy + ux]], z, role);
      }
    }
    x += wide(c) + gap;
  }
}

const headHeight = (lamps) => lamps * PITCH + 0.04;

// a head of `lamps` lenses about its middle: the backplate, the housing and a hood over each lens. From behind, where
// there is nothing lit, a yellow edge and a round cover a lamp say that it is a light.
function head(palette, lamps) {
  const B = builder(palette), h = headHeight(lamps) / 2;
  // thick, from the arm forward: the depth buffer cannot tell a thin plate from the arm behind it at 90 m
  B.box(-0.2 - RIMMED, 0.2 + RIMMED, -h - RIMMED, h + RIMMED, -0.09, 0.05, 'signalPlate');
  B.box(-0.2, 0.2, -h, h, -0.01, 0.16, 'signalHead');
  const w = 0.2 + RIMMED, t = h + RIMMED, edge = 0.045;
  B.face([[-w, -t], [w, -t], [w, t], [-w, t]], -0.095, 'signalRim', -1);
  B.face([[edge - w, edge - t], [w - edge, edge - t], [w - edge, t - edge], [edge - w, t - edge]], -0.115, 'signalPlate', -1);
  for (let i = 0; i < lamps; i++) {
    const y = ((lamps - 1) / 2 - i) * PITCH;
    B.face(Array.from({ length: 6 }, (_, k) => [0.13 * Math.cos((k * Math.PI) / 3), y + 0.13 * Math.sin((k * Math.PI) / 3)]), -0.135, 'signalPole', -1);
  }
  for (let i = 0; i < lamps; i++) {
    const y = ((lamps - 1) / 2 - i) * PITCH, r = LENS / 2 + 0.015;
    const rim = [-10, 30, 90, 150, 190].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]);
    for (let k = 1; k < rim.length; k++) {
      const [c0, s0] = rim[k - 1], [c1, s1] = rim[k];
      const p = [[r * c0, y + r * s0, 0.16], [r * c1, y + r * s1, 0.16], [r * c1, y + r * s1, 0.33], [r * c0, y + r * s0, 0.33]];
      const out = [(c0 + c1) / 2, (s0 + s1) / 2, 0];
      B.quad(...p, out, 'signalPlate');
      B.quad(...p, out.map((v) => -v), 'signalPlate'); // its underside
    }
  }
  return B.geometry();
}

export function shapes(palette) {
  const make = (fn) => { const B = builder(palette); fn(B); return B.geometry(); };
  const around = (n, r, from) => Array.from({ length: n }, (_, i) => { const t = from + (i / n) * Math.PI * 2; return [r * Math.cos(t), r * Math.sin(t)]; });
  return {
    // 1 m high, scaled to the height it needs
    pole: make((B) => { B.bar([0, 0, 0], [0, 1, 0], 0.16, 0.11, 8, 'signalPole'); }),
    base: make((B) => { B.bar([0, -0.3, 0], [0, 0.22, 0], 0.27, 0.25, 8, 'signalPole'); }),
    // 1 m long to the left, scaled to the length it needs
    arm: make((B) => { B.bar([0, 0, 0], [-1, 0, 0], 0.13, 0.075, 8, 'signalPole'); }),
    collar: make((B) => { B.box(-0.2, 0.17, -0.22, 0.22, -0.17, 0.17, 'signalPole'); }),
    head3: head(palette, 3),
    head4: head(palette, 4),
    ped: make((B) => {
      B.box(-0.23, 0.23, -0.23, 0.23, -0.09, 0.09, 'signalHead');
      B.box(-0.23, 0.23, 0.21, 0.25, 0.09, 0.2, 'signalPlate');
      B.box(-0.05, 0.05, -0.05, 0.05, -0.27, -0.09, 'signalPole'); // to the pole behind it
    }),
    // octagon 0.75 m across its flats, 2.1 m to 2.85 m
    stop: make((B) => {
      const y = SIGNS.sign + 0.375, oct = (flat) => around(8, flat / 2 / Math.cos(Math.PI / 8), Math.PI / 8).map(([a, b]) => [a, b + y]);
      B.box(-0.035, 0.035, -0.3, SIGNS.sign + 0.06, -0.1, -0.035, 'signalPole');
      B.face(oct(0.75), -0.01, 'signBack', -1);
      B.face(oct(0.75), 0, 'signWhite');
      B.face(oct(0.69), 0.03, 'signRed');
      word(B, 'STOP', y - 0.125, 0.13, 0.25, 0.038, 0.027, 0.06, 'signWhite');
    }),
    // 0.9 m a side, point down, 2.1 m to 2.88 m
    yield: make((B) => {
      const tall = 0.45 * Math.sqrt(3), top = SIGNS.sign + tall;
      const tri = (inset) => [[-0.45 + inset * Math.sqrt(3), top - inset], [0.45 - inset * Math.sqrt(3), top - inset], [0, SIGNS.sign + 2 * inset]];
      B.box(-0.035, 0.035, -0.3, SIGNS.sign + 0.12, -0.1, -0.035, 'signalPole');
      B.face(tri(0), -0.01, 'signBack', -1);
      B.face(tri(0), 0, 'signRed');
      B.face(tri(0.1), 0.03, 'signWhite');
      word(B, 'YIELD', top - 0.255, 0.062, 0.125, 0.022, 0.012, 0.06, 'signRed');
    }),
    // a plain post with the picture of a bus on its plate, both ways, and no lettering
    post: make((B) => {
      B.bar([0, -0.3, 0], [0, 2.6, 0], 0.035, 0.035, 6, 'signalPole');
      B.box(-0.22, 0.22, 2.02, 2.62, 0.07, 0.08, 'stopRim');
      const rect = (x0, x1, y0, y1, z, role, way) => B.face([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z, role, way);
      for (const [z, way] of [[0.11, 1], [0.044, -1]]) {
        rect(-0.19, 0.19, 2.05, 2.59, z, 'stopPlate', way);
        // the bus from the front: body, windscreen, lamps and wheels, each a little proud of what it lies on
        rect(-0.13, 0.13, 2.18, 2.5, z + 0.022 * way, 'signWhite', way);
        rect(-0.1, 0.1, 2.33, 2.46, z + 0.044 * way, 'stopPlate', way);
        for (const x of [-0.08, 0.08]) rect(x - 0.022, x + 0.022, 2.23, 2.27, z + 0.044 * way, 'stopPlate', way);
        for (const x of [-0.08, 0.08]) rect(x - 0.03, x + 0.03, 2.12, 2.18, z + 0.022 * way, 'signWhite', way);
      }
    }),
  };
}

// ---- materials ----------------------------------------------------------------------------------------------------------

const vertexShader = /* glsl */`
  #include <batching_pars_vertex>
  varying vec3 vCol, vN, vWorld;
  void main() {
    #include <batching_vertex>
    mat4 m = modelMatrix;
    #ifdef USE_BATCHING
    m = m * batchingMatrix;
    #endif
    vCol = color;
    vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
    vN = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const fragmentShader = /* glsl */`
  varying vec3 vCol, vN, vWorld;
  void main() {
    gl_FragColor = vec4(fog(twoTone(vCol, normalize(vN), 1.0), vWorld), 1.0);
    #include <colorspace_fragment>
  }`;

// A lamp is a square facing +z: its instance colour is what is lit, the rest of it a dark lens.
const lampVertex = /* glsl */`
  attribute float aShape;
  varying vec2 vAt;
  varying vec3 vLit;
  varying float vShape;
  void main() {
    vAt = position.xy * 2.0; vLit = instanceColor; vShape = aShape;
    // drawn towards the eye along its own line of sight, so it stays put but wins over its housing far off, where the
    // depth buffer cannot tell the two apart: 4 cm at 45 m, 45 cm at 150 m
    vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    mv.xyz *= 1.0 - min(-mv.z * 2e-5, 0.005);
    gl_Position = projectionMatrix * mv;
  }`;
const lampFragment = /* glsl */`
  uniform vec3 uDark;
  varying vec2 vAt;
  varying vec3 vLit;
  varying float vShape;
  float seg(vec2 p, vec2 a, vec2 b, float r) {
    vec2 q = p - a, d = b - a;
    return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)) - r;
  }
  void main() {
    vec2 p = vAt;
    float shape = floor(vShape + 0.5), d;
    if (shape < 0.5) d = length(p) - 0.96;
    else if (shape < 1.5) d = min(seg(p, vec2(-0.55, 0.0), vec2(0.66, 0.0), 0.17),
      min(seg(p, vec2(-0.66, 0.0), vec2(-0.08, 0.56), 0.16), seg(p, vec2(-0.66, 0.0), vec2(-0.08, -0.56), 0.16)));
    else if (shape < 2.5) {                                   // a hand
      d = seg(p, vec2(-0.14, -0.42), vec2(0.18, -0.42), 0.27);
      for (int i = 0; i < 4; i++) {
        float x = -0.33 + 0.22 * float(i);
        d = min(d, seg(p, vec2(x, -0.3), vec2(x * 1.08, i == 1 || i == 2 ? 0.7 : 0.54), 0.085));
      }
      d = min(d, seg(p, vec2(0.34, -0.45), vec2(0.66, -0.02), 0.1));
    } else {                                                  // a walking figure
      d = length(p - vec2(0.08, 0.68)) - 0.17;
      d = min(d, seg(p, vec2(0.05, 0.36), vec2(-0.06, -0.1), 0.14));
      d = min(d, seg(p, vec2(-0.06, -0.1), vec2(0.22, -0.45), 0.11));
      d = min(d, seg(p, vec2(0.22, -0.45), vec2(0.28, -0.82), 0.1));
      d = min(d, seg(p, vec2(-0.06, -0.1), vec2(-0.2, -0.48), 0.11));
      d = min(d, seg(p, vec2(-0.2, -0.48), vec2(-0.48, -0.78), 0.1));
      d = min(d, seg(p, vec2(0.05, 0.34), vec2(0.42, 0.06), 0.075));
      d = min(d, seg(p, vec2(0.03, 0.34), vec2(-0.36, 0.1), 0.075));
    }
    float on = 1.0 - smoothstep(-0.5, 0.5, d / max(fwidth(d), 1e-4));
    if (shape < 1.5 && length(p) > 0.96) discard;             // a ball and an arrow are on a round lens
    gl_FragColor = vec4(mix(uDark, vLit, on), 1.0);
    #include <colorspace_fragment>
  }`;

function solid(makeMaterial) {
  if (!makeMaterial) {
    return new THREE.ShaderMaterial({ uniforms: { ...U }, vertexColors: true, vertexShader, fragmentShader: `${LIGHT}${FOG}${fragmentShader}` });
  }
  // the look's material takes a figure's swing and lift too, which nothing here reads
  const material = makeMaterial({ value: null }, { value: null }, vertexShader);
  material.vertexColors = true;
  return material;
}

// ---- where they stand -----------------------------------------------------------------------------------------------------

const leftOnly = (entry) => {
  const words = entry.split(';');
  return words.some((w) => w === 'left' || w === 'sharp_left') && words.every((w) => w === 'left' || w === 'sharp_left' || w === 'reverse');
};

// do the ways a to b and c to d cross
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crossing = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

const boxOf = (xs, zs, pad = 0) => [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad];
const outside = (b, x, z, r) => x + r < b[0] || z + r < b[1] || x - r > b[2] || z - r > b[3];
const inPoly = (p, x, z) => {
  for (let i = 0; i + 2 < p.t.length; i += 3) {
    const a = p.t[i], b = p.t[i + 1], c = p.t[i + 2], ax = p.p[2 * a], az = p.p[2 * a + 1];
    const bx = p.p[2 * b] - ax, bz = p.p[2 * b + 1] - az, cx = p.p[2 * c] - ax, cz = p.p[2 * c + 1] - az;
    const area = bx * cz - bz * cx, u = ((x - ax) * cz - (z - az) * cx) / area, v = (bx * (z - az) - bz * (x - ax)) / area;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return true;
  }
  return false;
};

// what of a tile a post must keep clear of
function groundOf(data) {
  const { tx, tz, json, records = [], roads = {}, roadSurface = null } = data, [ox, oz] = tileOrigin(tx, tz);
  const world = (pts, o) => pts.map((v, i) => o[i % 2] + v / 10);
  const byId = new Map(); // edge -> its pieces
  for (const p of roads.edges ?? []) byId.set(p.id, [...(byId.get(p.id) ?? []), p]);
  return {
    byId,
    surface: roadSurface,
    edges: (roads.edges ?? []).map((p) => ({ p, box: boxOf(p.line.x, p.line.z, 12), runs: edgeRuns(p) })),
    polys: (roads.polys ?? []).filter((p) => !p.walk).map((p) => ({ p, box: boxOf(p.p.filter((_, i) => !(i % 2)), p.p.filter((_, i) => i % 2)) })),
    walks: (roads.walks ?? []).map((w) => ({ w, box: boxOf(w.line.x, w.line.z, 8) })),
    paths: (json?.p ?? []).map((v) => ({ w: v.w ?? 1.8, pts: world(v.pts, [ox, oz]) })),
    water: (json?.a ?? []).filter((a) => a.k === 'water' && a.r?.[0]).map((a) => world(a.r[0], [ox, oz])),
    houses: records.filter((v) => v.rings?.length).map((v) => ({ rings: v.rings, box: boxOf(v.rings[0].filter((_, i) => !(i % 2)), v.rings[0].filter((_, i) => i % 2)) })),
    trunks: trunksOf(json, tx, tz),
  };
}

// The questions asked of the tiles round a place.
function around(tiles, keys, keep, heightAt) {
  const near = keys.map((k) => tiles.get(k));
  const hit = {};
  // carriageway; with `across`, only road that runs across the way (fx, fz)
  const onRoad = (x, z, across) => {
    for (const t of near) {
      for (const { p, box, runs } of t.edges) {
        if (outside(box, x, z, 0)) continue;
        project(p.line, x, z, hit);
        if (hit.dist > 15 || !runs.some(([a, b]) => hit.s >= a - 1e-3 && hit.s <= b + 1e-3)) continue;
        const q = sample(p.line, hit.s);
        if (hit.dist > (hit.off > 0 ? q.hr : q.hl)) continue;
        if (!across || Math.abs(q.tx * across[0] + q.tz * across[1]) < 0.8) return true;
      }
      if (across) continue;
      for (const { p, box } of t.polys) if (!outside(box, x, z, 0) && inPoly(p, x, z)) return true;
    }
    return false;
  };
  const rim = (x, z, r, f) => f(x, z) || RIM.some(([c, s]) => f(x + c * r, z + s * r));
  // room on the paving: false where the post would stand in a way it narrows too much, or in a kerb's drop
  const walkable = (x, z, r) => {
    for (const t of near) {
      for (const { w, box } of t.walks) {
        if (outside(box, x, z, r)) continue;
        project(w.line, x, z, hit);
        const s = hit.s;
        if (s <= w.line.s[0] + 1e-3 || s >= w.line.s[w.line.n - 1] - 1e-3) continue;
        const half = w.width / 2, value = (list) => (list.length ? list.reduce((v, b) => (b[0] <= s ? b : v), list[0]) : null);
        const strip = value(w.strip), pave = value(w.pave)?.[1] ?? 0;
        // offsets along the line, positive to its right: from the road's side of the paving to its back
        const front = w.road * (half + (strip?.[2] ? strip[1] : 0)), back = -w.road * (half + pave);
        const lo = Math.min(front, back), hi = Math.max(front, back), off = hit.off;
        if (off < lo - r || off > hi + r) continue;
        if (hi - lo < WIDE || Math.max(off - r - lo, hi - off - r) < PAST) return false;
        if (w.drops.some(([a, b]) => s > a - 1 && s < b + 1)) return false;
      }
      for (const { w, pts } of t.paths) {
        for (let i = 2; i < pts.length; i += 2) {
          const ax = pts[i - 2], az = pts[i - 1], dx = pts[i] - ax, dz = pts[i + 1] - az;
          const k = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
          const d = Math.hypot(x - ax - dx * k, z - az - dz * k);
          if (d < w / 2 + r && (w < WIDE || w / 2 + d - r < PAST)) return false;
        }
      }
    }
    return true;
  };
  const height = (x, z, roadY) => {
    let best = -Infinity;
    for (const t of near) {
      const h = t.surface?.heightAt(x, z, roadY + 1.5) ?? -Infinity;
      if (h > best) best = h;
    }
    return best > -Infinity ? best : heightAt(x, z);
  };
  // may a post of radius r stand here, beside a road at height roadY: its ground's height, or null
  const spot = (x, z, r, roadY) => {
    if (rim(x, z, r + 0.15, (a, b) => onRoad(a, b)) || blockedAt(x, z, r + 0.3, keep, () => false)) return null;
    for (const t of near) {
      if (t.water.some((ring) => pointInRing(ring, x, z))) return null;
      for (const { rings, box } of t.houses) if (!outside(box, x, z, r + 0.25) && rim(x, z, r + 0.25, (a, b) => pointInRings(rings, a, b))) return null;
      for (let i = 0; i < t.trunks.length; i += 3) if (Math.hypot(t.trunks[i] - x, t.trunks[i + 1] - z) < t.trunks[i + 2] + r + 0.15) return null;
    }
    if (!walkable(x, z, r)) return null;
    const y = height(x, z, roadY);
    return Math.abs(y - roadY) < 1.5 ? y : null;
  };
  // does a trunk come within `room` of the straight way from a to b
  const trunkIn = ([ax, az], [bx, bz], room) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    return near.some(({ trunks }) => {
      for (let i = 0; i < trunks.length; i += 3) {
        const k = Math.min(Math.max(((trunks[i] - ax) * dx + (trunks[i + 1] - az) * dz) / l2, 0), 1);
        if (Math.hypot(trunks[i] - ax - dx * k, trunks[i + 1] - az - dz * k) < trunks[i + 2] + room) return true;
      }
      return false;
    });
  };
  return { onRoad, spot, height, trunkIn };
}

// ---- the layer --------------------------------------------------------------------------------------------------------------

// graph: roads.graph.json. traffic: traffic.json. keep: rings of ground nothing stands on. has(key): the tile has files.
// makeMaterial: the look's factory, as buildVehicle takes it (nothing in Classic).
export function createStreetSigns({ graph, traffic, palette, makeMaterial, keep = [], has, heightAt, cap = SIGNS.triangles }) {
  const E = graph.e, lengthOf = (e) => E[9 * e + 2] / 10;

  // ---- what there is to put up, by edge
  const wanted = new Map(); // edge -> [{ kind, edge, dir, s, j, arm }]
  const want = (v) => { if (!wanted.has(v.edge)) wanted.set(v.edge, []); wanted.get(v.edge).push(v); };
  traffic.j.forEach((c, j) => c.a.forEach(([edge, end, control, stop, sign], arm) => {
    const dir = end ? 0 : 1;
    if (control === 4) want({ kind: 'signal', edge, dir, s: end ? lengthOf(edge) : 0, j, arm });
    else if (sign) want({ kind: control === 2 ? 'yield' : 'stop', edge, dir, s: stop / 10, j, arm });
  }));
  for (const [i, s] of traffic.bus?.stops ?? []) {
    const d = traffic.bus.route[i];
    want({ kind: 'bus', edge: d >> 1, dir: d & 1, s: s / 10 });
  }

  // ---- what is put up
  const tiles = new Map();   // key -> groundOf
  const known = new Map();   // the wanted entry -> { keys, piece tile, item (undefined until built, null where no spot) }
  const atCrossing = new Map(); // crossing -> its signals as built, which the next one keeps clear of
  let present = [], gone = [], dirty = true;

  const keysRound = (x, z, r) => {
    const keys = [];
    for (let tx = Math.floor((x - r) / TILE_SIZE); tx <= Math.floor((x + r) / TILE_SIZE); tx++) {
      for (let tz = Math.floor((z - r) / TILE_SIZE); tz <= Math.floor((z + r) / TILE_SIZE); tz++) if (has(tileKey(tx, tz))) keys.push(tileKey(tx, tz));
    }
    return keys;
  };

  // the way of the traffic at s of a piece
  const heading = (p, s, dir) => { const q = sample(p.line, s), k = dir ? -1 : 1; return { q, fx: q.tx * k, fz: q.tz * k }; };

  // a signal's approach: the pole at the far right corner, the arm back over the lanes, a head a lane
  function signal(v, p, ground) {
    const c = traffic.j[v.j], L = lengthOf(v.edge), end = v.dir ? 0 : 1;
    const probe = end ? Math.max(L - 10, L / 2) : Math.min(10, L / 2);
    const { q, fx, fz } = heading(p, probe, v.dir), last = sample(p.line, v.s);
    const rx = -fz, rz = fx;
    const at = (s, o) => [last.x + fx * s + rx * o, last.z + fz * s + rz * o];
    const right = v.dir ? q.hl : q.hr, left = v.dir ? q.hr : q.hl;

    // past the far kerb: the furthest node of the crossing, and the last road that runs across the way
    let far = 0, short = 0;
    for (const n of c.n) {
      const s = (graph.n[4 * n] / 10 - last.x) * fx + (graph.n[4 * n + 1] / 10 - last.z) * fz;
      far = Math.max(far, s);
      short = Math.min(short, s);
    }
    let kerb = far + 2, near = short - 2; // the far side of the road across and the near one
    for (let s = 1; s < far + 22; s += 0.5) {
      for (const o of [right + 0.8, -left - 0.8]) if (ground.onRoad(...at(s, o), [fx, fz])) kerb = Math.max(kerb, s);
    }
    for (let s = 0; s > short - 16; s -= 0.5) if (ground.onRoad(...at(s, right + 0.8), [fx, fz])) near = Math.min(near, s);

    // off the road past that kerb and right of the approach, the nearest first
    const spots = [];
    for (let s = Math.max(far + 2, 3); s <= kerb + 14; s += 0.75) {
      for (let o = right + 0.7; o <= right + 16; o += 0.5) {
        const short = kerb + 1 - s; // before the kerb only where nothing past it will do
        spots.push([(short > 0 ? 3 + 2 * short : -short) + o - right, s, o]);
      }
    }
    spots.sort((a, b) => a[0] - b[0]);

    const lanes = Math.max(E[9 * v.edge + 5 + v.dir], 1);
    const offsets = Array.from({ length: lanes }, (_, k) => (v.dir ? -laneOffset(p, k, -1) : laneOffset(p, k, 1)));
    const turns = graph.u[`${v.edge}${v.dir ? 'r' : ''}`]?.split('|') ?? [];
    const group = c.g[v.arm];
    const heads = offsets.map((o, k) => ({ lane: k, o, arrow: !!c.l[group] && leftOnly(turns[k] ?? '') }));
    if (lanes === 1) heads.unshift({ ...heads[0], o: heads[0].o - APART });
    // the arrow is for both lefts of a group: with no lane of its own here, it goes beside the balls of the leftmost one
    if (c.l[group] && arrowFor(graph.u[`${v.edge}${v.dir ? 'r' : ''}`]) && !heads.some((h) => h.arrow)) heads[0] = { ...heads[0], arrow: true, shared: true };
    const reach = Math.min(...heads.map((h) => h.o));

    // the nearest of them whose heads hang over road: a head over none counts as OVER metres further
    const over = (s, o) => [0, -1.5, 1.5].some((d) => ground.onRoad(...at(s + d, o)));
    const others = atCrossing.get(v.j) ?? atCrossing.set(v.j, []).get(v.j);
    const crowded = (x, z, s) => {
      const end = at(s, reach);
      return others.some((it) => Math.hypot(it.x - x, it.z - z) < APIECE || crossing([x, z], end, [it.x, it.z], it.end)
        || it.parts.some((p) => p.about && p.shape === 'pole' && Math.hypot(p.at[0] - x, p.at[2] - z) < APIECE / 2));
    };
    let best = null, least = Infinity;
    for (const [cost, s, o] of spots) {
      if (cost >= least) break;
      if (o - reach > REACH) continue;
      let worth = cost + OVER * heads.filter((h) => !over(s, h.o)).length;
      if (worth >= least) continue;
      const [x, z] = at(s, o);
      if (crowded(x, z, s)) worth += CROWDED;
      if (worth >= least) continue;
      const y = ground.spot(x, z, 0.27, last.y);
      if (y !== null) [best, least] = [[s, o, x, y, z], worth];
    }
    if (best) {
      const [s, o, x, y, z] = best;
      // the heads are measured from the highest paving under them
      const road = Math.max(last.y, ...heads.map((h) => ground.height(...at(s, h.o), last.y)));
      const item = { kind: 'signal', edge: v.edge, dir: v.dir, j: v.j, group, x, y, z, fx, fz, end: at(s, reach), heads: [], parts: [], lamps: [] };
      // local: right of the pole, over the road at the arm, towards the drivers
      const place = (right1, up, back) => [x + rx * right1 - fx * back, up, z + rz * right1 - fz * back];
      const add = (shape, right1, up, back, sx = 1, sy = 1) => item.parts.push({ shape, at: place(right1, up, back), sx, sy });
      const lamp = (right1, up, back, size, move, role, shape, more) => item.lamps.push({ at: place(right1, up, back), size, move, role, shape, ...more });
      const top = road + ARM, long = o - reach + 0.35;
      add('pole', 0, y, 0, 1, top + 0.65 - y);
      add('base', 0, y, 0);
      add('collar', 0, top, 0);
      add('arm', 0, top, 0, long, 1);
      for (const h of heads) {
        const n = h.arrow ? 4 : 3, tall = headHeight(n), mid = road + SIGNS.under + RIMMED + tall / 2, across = h.o - o;
        add(`head${n}`, across, mid, OFF);
        const [hx, , hz] = place(across, mid, OFF);
        const move = h.arrow && !h.shared ? 'left' : 'through';
        item.heads.push({ lane: h.lane, move, arrow: h.arrow, x: hx, y: mid, z: hz, bottom: mid - tall / 2 - RIMMED - road });
        ['red', 'yellow', 'green', 'arrow'].slice(0, n).forEach((role, i) => {
          // 9 cm proud of the housing, under the hood: any nearer and the face shows through from far off
          const arrow = role === 'arrow', y1 = mid + ((n - 1) / 2 - i) * PITCH;
          lamp(across, y1, OFF + 0.25, LENS, arrow ? 'left' : move, role, arrow ? SHAPE.ARROW : SHAPE.DISC, arrow && h.shared ? { shared: true } : null);
        });
      }
      add('ped', 0, y + 2.85, 0.36);
      lamp(0, y + 2.85, 0.52, 0.38, null, 'ped', SHAPE.HAND);
      nearHead(item, ground, at, near, right, last.y);
      others.push(item);
      return item;
    }
    return null;
  }

  // The other end of the crosswalk along the right of an approach: a head on a short post at the near corner, for those
  // who walk it against the traffic.
  function nearHead(item, ground, at, near, right, roadY) {
    const spots = [];
    for (let back = 0.8; back <= 20; back += 0.6) for (let out = 0.6; out <= 9; out += 0.6) spots.push([back + out, near - back, right + out]);
    spots.sort((a, b) => a[0] - b[0]);
    let found = null;
    for (const [, s, o] of spots) {
      const [x, z] = at(s, o), y = ground.spot(x, z, 0.18, roadY);
      if (y === null) continue;
      found ??= [x, y, z];
      if ((atCrossing.get(item.j) ?? []).some((it) => Math.hypot(it.x - x, it.z - z) < APIECE / 2)) continue;
      found = [x, y, z];
      break;
    }
    if (!found) return;
    const [x, y, z] = found, to = (d) => [x + item.fx * d, y + 2.85, z + item.fz * d];
    item.parts.push({ shape: 'pole', at: [x, y, z], sx: 1, sy: 3.1, about: true }, { shape: 'ped', at: to(0.36), sx: 1, sy: 1, about: true });
    item.lamps.push({ at: to(0.52), size: 0.38, move: null, role: 'ped', shape: SHAPE.HAND, about: true });
  }

  // a sign or a post: right of the road at s of its edge, facing the traffic
  function upright(v, p, ground) {
    const L = lengthOf(v.edge), travel = v.dir ? -1 : 1, bus = v.kind === 'bus';
    const s0 = bus ? v.s : Math.min(Math.max(v.s - travel * SIGNS.before, 0.3), L - 0.3);
    const half = PLATE[v.kind], spots = [];
    // ds: metres on in the way of travel; out: from the kerb to the post. The plate keeps 0.3 m off the road, and hangs
    // nearer to it only where nothing else will do.
    for (const ds of bus ? [0, -1, 1, -2, 2, -3.5, 3.5, -5, 5] : [0, -0.7, -1.5, 0.6, -2.5, -4, -6, -9, -12, -16]) {
      for (const out of [half + 0.3, half + 0.6, 1.4, 2, 2.8, 3.6, 5, 6.5, 8]) spots.push([Math.abs(ds) + out, ds, out]);
      spots.push([CROWDED + Math.abs(ds), ds, half + 0.05]);
    }
    spots.sort((a, b) => a[0] - b[0]);
    let best = null, least = Infinity;
    for (const [cost, ds, out] of spots) {
      if (cost >= least) break;
      const s = Math.min(Math.max(s0 + travel * ds, 0), L);
      const { q, fx, fz } = heading(p, s, v.dir);
      const wide = v.dir ? q.hl : q.hr, x = q.x - fz * (wide + out), z = q.z + fx * (wide + out);
      if ([-half, half].some((d) => ground.onRoad(x - fz * d, z + fx * d))) continue;
      const y = ground.spot(x, z, 0.08, q.y);
      if (y === null) continue;
      // a trunk between a driver 20 m short of it and the plate
      const eye = [q.x - fx * 20 - fz * (wide / 2), q.z - fz * 20 + fx * (wide / 2)];
      const worth = cost + (!bus && ground.trunkIn(eye, [x, z], 0.35) ? HIDDEN : 0);
      if (worth < least) [best, least] = [[x, y, z, fx, fz], worth];
    }
    if (!best) return null;
    const [x, y, z, fx, fz] = best;
    const item = { kind: v.kind, edge: v.edge, dir: v.dir, j: v.j, x, y, z, fx, fz, heads: [], parts: [], lamps: [] };
    item.parts.push({ shape: bus ? 'post' : v.kind, at: [x, y, z], sx: 1, sy: 1 });
    return item;
  }

  // what is known of a wanted place once all the ground round it is here, else null
  function ready(v) {
    let found = known.get(v);
    if (!found) {
      let piece = null;
      for (const t of tiles.values()) if ((piece = t.byId.get(v.edge)?.find((p) => v.s >= p.o[0] - 0.6 && v.s <= p.o[1] + 0.6))) break;
      if (!piece) return null;
      const q = sample(piece.line, v.s);
      known.set(v, (found = { piece, keys: keysRound(q.x, q.z, v.kind === 'signal' ? NEED.signal : NEED.sign) }));
    }
    return found.keys.length && found.keys.every((k) => tiles.has(k)) ? found : null;
  }

  function build(v, found) {
    found.item = (v.kind === 'signal' ? signal : upright)(v, found.piece, around(tiles, found.keys, keep, heightAt));
    found.piece = null;
  }

  // Builds what now has all its ground, and keeps what still has.
  function settle() {
    present = []; gone = [];
    for (const list of wanted.values()) {
      for (const v of list) {
        const found = ready(v);
        if (!found) continue;
        if (found.item === undefined) build(v, found);
        if (found.item) present.push(found.item); else gone.push(v);
      }
    }
    dirty = true;
  }

  // a tile comes in: a step for each place that it lets be worked out, so that a layer can spread them over frames
  function* filling(key, tileData) {
    tiles.set(key, groundOf(tileData));
    for (const list of wanted.values()) {
      for (const v of list) {
        const found = ready(v);
        if (!found || found.item !== undefined) continue;
        build(v, found);
        yield;
      }
    }
    settle();
  }

  // ---- what is drawn
  const geometry = shapes(palette);
  const names = Object.keys(geometry);
  const count = Object.fromEntries(names.map((n) => [n, geometry[n].attributes.position.count]));
  const material = solid(makeMaterial);
  const batch = new THREE.BatchedMesh(PARTS, names.reduce((sum, n) => sum + count[n], 0), 0, material);
  batch.name = 'street-signs';
  batch.sortObjects = false;
  batch.frustumCulled = false; // each shape is culled by itself
  const ids = Object.fromEntries(names.map((n) => [n, batch.addGeometry(geometry[n])]));
  for (const n of names) geometry[n].dispose();
  for (let i = 0; i < PARTS; i++) { batch.addInstance(ids.pole); batch.setVisibleAt(i, false); }

  const square = new THREE.PlaneGeometry(1, 1);
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS), 1);
  square.setAttribute('aShape', shape);
  const lamps = new THREE.InstancedMesh(square, new THREE.ShaderMaterial({
    uniforms: { uDark: { value: new THREE.Color(palette.lensOff) } }, vertexShader: lampVertex, fragmentShader: lampFragment,
  }), LAMPS);
  lamps.name = 'signal-lamps';
  lamps.frustumCulled = false;
  const dark = new THREE.Color(palette.lensOff);
  const lit = { red: 'lampRed', yellow: 'lampYellow', green: 'lampGreen', arrow: 'lampGreen', hand: 'lampHand', walker: 'lampWalk' };
  for (const k of Object.keys(lit)) lit[k] = new THREE.Color(palette[lit[k]]);
  for (let i = 0; i < LAMPS; i++) lamps.setColorAt(i, dark);
  lamps.count = 0;

  const object = new THREE.Group();
  object.add(batch, lamps);

  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), about = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3(), size = new THREE.Vector3();
  let used = 0, shown = [], triangles = 0, atX = Infinity, atZ = Infinity;

  function choose(x, z) {
    atX = x; atZ = z;
    const near = [];
    for (const item of present) {
      const d = Math.hypot(item.x - x, item.z - z);
      if (d < SIGNS.far) near.push([d, item]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let parts = 0, lit1 = 0;
    triangles = 0;
    shown = [];
    for (const [, item] of near) {
      const cost = item.parts.reduce((sum, p) => sum + count[p.shape] / 3, 0) + 2 * item.lamps.length;
      if (triangles + cost > cap || parts + item.parts.length > PARTS || lit1 + item.lamps.length > LAMPS) break;
      triangles += cost;
      item.first = lit1;
      shown.push(item);
      const yaw = Math.atan2(-item.fx, -item.fz);
      turn.setFromAxisAngle(up, yaw);
      about.setFromAxisAngle(up, yaw + Math.PI);
      for (const p of item.parts) {
        batch.setGeometryIdAt(parts, ids[p.shape]);
        batch.setMatrixAt(parts, matrix.compose(pos.set(...p.at), p.about ? about : turn, size.set(p.sx, p.sy, 1)));
        batch.setVisibleAt(parts, true);
        parts++;
      }
      for (const l of item.lamps) {
        lamps.setMatrixAt(lit1, matrix.compose(pos.set(...l.at), l.about ? about : turn, size.set(l.size, l.size, 1)));
        shape.array[lit1++] = l.shape;
      }
    }
    for (let i = parts; i < used; i++) batch.setVisibleAt(i, false);
    used = parts;
    lamps.count = lit1;
    lamps.instanceMatrix.needsUpdate = true;
    shape.needsUpdate = true;
  }

  // what each lamp shows at simulated time t: plans[j] is signalPlan of crossing j; without one its lamps are dark
  function show(t, plans) {
    for (const item of shown) {
      if (!item.lamps.length) continue;
      const plan = plans?.[item.j], at = t + SIGNS.stagger * item.j;
      for (let i = 0; i < item.lamps.length; i++) {
        const l = item.lamps[i], index = item.first + i;
        let colour = dark, form = l.shape;
        if (plan && l.role === 'ped') {
          const walk = walkAt(plan, at, item.group);
          form = walk === 'walk' ? SHAPE.WALKER : SHAPE.HAND;
          if (walk === 'walk') colour = lit.walker;
          else if (walk === 'wait' || Math.floor(t * 2) % 2 === 0) colour = lit.hand; // flashing, once a second
        } else if (plan) {
          const state = lightAt(plan, at, item.group, l.move);
          if (state === l.role) colour = lit[l.role];
          // beside a red ball the arrow turns yellow by itself
          else if (l.shared && state === 'yellow' && lightAt(plan, at, item.group, 'through') === 'red') colour = lit.yellow;
        }
        lamps.setColorAt(index, colour);
        if (shape.array[index] !== form) { shape.array[index] = form; shape.needsUpdate = true; }
      }
    }
    lamps.instanceColor.needsUpdate = true;
  }

  return {
    object,
    // tileData as the streamer's layers have it: { tx, tz, json, records, roads, roadSurface }
    filling,
    addTile(key, tileData) {
      for (const step of filling(key, tileData)) void step;
    },
    dropTile(key) {
      if (tiles.delete(key)) settle();
    },
    // before each picture: (x, z) where it is seen from, t the simulation's seconds
    update(x, z, t, plans) {
      if (dirty || Math.hypot(x - atX, z - atZ) > MOVED) { choose(x, z); dirty = false; }
      show(t, plans);
    },
    // what stands, and what had no place to stand
    items: () => present,
    missed: () => gone,
    lampsOf: (item) => (shown.includes(item) ? item.lamps.map((l, i) => ({ index: item.first + i, role: l.role })) : []),
    shownTriangles: () => triangles,
    dispose() {
      batch.dispose();
      material.dispose();
      square.dispose();
      lamps.material.dispose();
      lamps.dispose();
    },
  };
}
