// kit.js: the parts the hand-built models of the stadium, the bridge, the library and Squires are made of. Everything is
// in the world's own frame: a Mesh3 (shared.js) made with worldFrame(y0) takes points [x, h, -z], h above y0. Plan
// outlines are flat lists [x, z, ...] in world metres. Every colour drawn has to name its surface (surface() in
// shared.js), or the Realistic look refuses it.
import { boxUv, edge, lerp } from './shared.js';
import { triangulate } from '../world/roofs.js';

export const worldFrame = y0 => ({ ox: 0, oz: 0, cos: 1, sin: 0, y0 });

// The edges of a ring with the building on the right of travel (as a record's rings run, holes too), each a face to draw
// on that looks outward: s runs along it from its first point, over `length`.
export function walls(ring) {
  const faces = [];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    if (Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]) > 0.01) faces.push(edge([ring[i], -ring[i + 1]], [ring[j], -ring[j + 1]]));
  }
  return faces;
}

// The middles of the whole bays of `pitch` that fit along `length`, the lot of them centred.
export function bays(length, pitch) {
  const n = Math.max(0, Math.floor(length / pitch + 1e-9)), first = (length - n * pitch + pitch) / 2;
  return Array.from({ length: n }, (_, i) => first + i * pitch);
}

// n + 1 points [s, h] along a segmental arch: `w` wide round s, springing at `spring`, `rise` high at the middle. No more
// than a half circle; with no rise, a straight line.
export function archPoints(s, w, spring, rise, n) {
  const a = w / 2, r = Math.min(rise, a);
  if (!(r > 0)) return Array.from({ length: n + 1 }, (_, i) => [s - a + (w * i) / n, spring]);
  const R = (a * a + r * r) / (2 * r), centre = spring + r - R, half = Math.asin(Math.min(1, a / R));
  return Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0 || i === n) return [i ? s + a : s - a, spring];
    const t = half * ((2 * i) / n - 1);
    return [s + R * Math.sin(t), centre + R * Math.cos(t)];
  });
}

// ---- windows

const PANES = new Set(['glass', 'doorGlass', 'memorialGlass']); // surfaces whose small panes are drawn from a place on the pane
const GLASS = 0.03;                                            // m the glass stands proud of the wall, so it cannot flicker
const BAR = 0.08;                                              // m a mullion or transom is wide

// A window on the face `f`, its middle at s: `w` wide, from `sill` to `head` (both heights, h), of `lights` side by side
// with a bar at the height `transom`. With `rise` the head is an arch that high, its crown at `head`. The wall behind stays
// whole: `surround` is the width of a stone frame round the glass, and `recess` how far that frame stands out past the
// glass, which is how deep the window looks set (with no surround given, a 0.1 m rim). C is { glass, frame, surround },
// `surround` falling back to `frame`.
export function windowAt(M, C, f, s, { w, sill, head, lights = 1, transom, rise = 0, recess = 0, surround = 0 }) {
  const a = w / 2, r = Math.max(0, Math.min(rise, a)), spring = head - r;
  const inner = [[s - a, sill], [s + a, sill], ...archPoints(s, w, spring, r, r ? 6 : 1).reverse()];
  M.on(f, inner, GLASS, C.glass, PANES.has(M.mat ?? C.glass.mat) ? boxUv(inner) : undefined);
  const R = r ? (a * a + r * r) / (2 * r) : 0;
  const top = x => (r ? head - R + Math.sqrt(R * R - (x - s) ** 2) : head);
  for (let k = 1; k < lights; k++) {
    const x = s - a + (w * k) / lights;
    M.rect(f, x - BAR / 2, x + BAR / 2, sill, top(x), GLASS + 0.015, C.frame);
  }
  if (transom !== undefined) {
    const up = transom + BAR / 2, half = r && up > spring ? Math.sqrt(Math.max(0, R * R - (up - head + R) ** 2)) : a; // no wider than the arch there
    M.rect(f, s - half, s + half, transom - BAR / 2, up, GLASS + 0.02, C.frame);
  }

  const t = surround || (recess > 0 ? 0.1 : 0);
  if (!t) return;
  const col = C.surround ?? C.frame, out = GLASS + Math.max(recess, 0.05);
  const outer = inner.map(([x, h], i) => [s + ((x - s) * (a + t)) / a, i < 2 ? sill - t : h + t]);
  // the face of the frame, and its two sides: the one into the opening and the one onto the wall
  const side = (p, q, way) => {
    const ds = q[0] - p[0], dh = q[1] - p[1], L = Math.hypot(ds, dh);
    if (L < 1e-6) return;
    const ns = (-dh / L) * way, nh = (ds / L) * way; // the loop runs anticlockwise, so way 1 is into the opening
    M.poly([f.at(p[0], p[1]), f.at(q[0], q[1]), f.at(q[0], q[1], out), f.at(p[0], p[1], out)], [f.along[0] * ns, nh, f.along[2] * ns], col);
  };
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    M.on(f, [inner[i], outer[i], outer[j], inner[j]], out, col);
    side(inner[i], inner[j], 1);
    side(outer[i], outer[j], -1);
  }
}

// ---- massing from a scan roof

const key = (x, z) => `${Math.round(x * 10)},${Math.round(z * 10)}`; // the tiles hold decimetres

// The roof's points that lie on the outline, moved exactly onto it: the grid leaves some a few centimetres off, and a
// window drawn on the outline's edge would then be behind the wall. Gives (x, z) -> [x, z] for every point of the roof.
function onOutline(rec) {
  const moved = new Map();
  rec.roof.loops.forEach((loop, k) => {
    const ring = rec.rings[k];
    loop.side.forEach((side, i) => {
      const a = 2 * side, b = (a + 2) % ring.length, dx = ring[b] - ring[a], dz = ring[b + 1] - ring[a + 1];
      const x = loop.xz[2 * i], z = loop.xz[2 * i + 1], t = ((x - ring[a]) * dx + (z - ring[a + 1]) * dz) / (dx * dx + dz * dz);
      moved.set(key(x, z), [ring[a] + dx * t, ring[a + 1] + dz * t]);
    });
  });
  return (x, z) => moved.get(key(x, z)) ?? [x, z];
}

const level = h => Math.abs(h[0] - h[1]) < 0.001;
const same = (g, h) => level(g) && level(h) && Math.abs(g[0] - h[0]) < 0.001;
// True when stretch q carries straight on from p under the same level top and bottom, so that the two are one wall.
function carriesOn(p, q) {
  if (p.kind !== q.kind || p.ring !== q.ring || p.side !== q.side || !same(p.top, q.top) || !same(p.bottom, q.bottom)) return false;
  const ax = p.x1 - p.x0, az = p.z1 - p.z0, bx = q.x1 - q.x0, bz = q.z1 - q.z0;
  return Math.hypot(q.x0 - p.x1, q.z0 - p.z1) < 0.001 && ax * bx + az * bz > 0 && Math.abs(ax * bz - az * bx) < 0.001 * Math.hypot(ax, az);
}

// Joins such stretches, however the list is ordered.
function joined(list) {
  const from = new Map(list.map(p => [key(p.x0, p.z0) + p.top[0].toFixed(3), p])), next = new Map(), led = new Set();
  for (const p of list) {
    const q = from.get(key(p.x1, p.z1) + p.top[1].toFixed(3));
    if (q && q !== p && !led.has(q) && carriesOn(p, q)) { next.set(p, q); led.add(q); }
  }
  return list.filter(p => !led.has(p)).map(first => {
    let last = first;
    while (next.has(last)) last = next.get(last);
    return { ...first, x1: last.x1, z1: last.z1 };
  });
}

// The building of a record with a scan roof: its roof faces in the colour `roof`, and its walls, along the outline from
// under the lowest ground up to the roof, and between parts of different height. `wall(M, face, h0, h1, edge)` draws one
// stretch: the face runs `face.length` along it and looks out, h0 to h1 are its level foot and top. What lies above h1 or
// below h0, where the roof slopes, is filled here in the colour wall() returns (the roof's, if it returns none). `edge` is
// { kind: 'outline' | 'step', x0, z0, x1, z1, top: [at s 0, at the end], bottom: [..] } and, on the outline, the `ring`
// and the `side` (the number of the ring's edge) it lies on. Heights are above y0.
export function roofMassing(M, rec, y0, { wall, roof }) {
  const move = onOutline(rec);
  for (const face of rec.roof.faces) {
    // cut up in the grid's whole numbers, then each corner taken where it has been moved to
    const corners = face.y.map((y, i) => {
      const [x, z] = move(face.xz[2 * i], face.xz[2 * i + 1]);
      return [x, y - y0, -z];
    });
    const [nx, ny, nz] = face.normal;
    for (const tri of triangulate(face.xz.map(v => Math.round(v * 10)))) M.poly(tri.map(i => corners[i]), [nx, ny, -nz], roof);
  }

  const stretch = (kind, p, q, top, bottom, more) => {
    const [x0, z0] = move(...p), [x1, z1] = move(...q);
    return { kind, x0, z0, x1, z1, top, bottom, ...more };
  };
  const foot = rec.foot - y0, outline = [];
  rec.roof.loops.forEach((loop, ring) => {
    const n = loop.side.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      outline.push(stretch('outline', [loop.xz[2 * i], loop.xz[2 * i + 1]], [loop.xz[2 * j], loop.xz[2 * j + 1]],
        loop.y[i].map(y => y - y0), [foot, foot], { ring, side: loop.side[i] }));
    }
  });
  const steps = rec.roof.steps.map(s => stretch('step', [s.x0, s.z0], [s.x1, s.z1], s.hi.map(y => y - y0), s.lo.map(y => y - y0)));

  for (const e of [...joined(outline), ...joined(steps)]) {
    if (Math.hypot(e.x1 - e.x0, e.z1 - e.z0) < 0.01) continue;
    const f = edge([e.x0, -e.z0], [e.x1, -e.z1]), L = f.length, [b0, b1] = e.bottom, [t0, t1] = e.top;
    const h0 = Math.max(b0, b1), low = Math.min(t0, t1), h1 = Math.max(h0, low);
    const col = wall(M, f, h0, h1, e) || roof;
    if (low < h0) M.on(f, [[0, b0], [L, b1], [L, t1], [0, t0]], 0, col); // no level band fits
    else {
      if (b0 !== b1) M.on(f, [[0, b0], [L, b1], [L, h0], [0, h0]], 0, col);
      if (t0 !== t1) M.on(f, [[0, h1], [L, h1], [L, t1], [0, t0]], 0, col);
    }
  }
}

// ---- stands, columns, beams

// A stepped bank of seats between the lines `foot` and `rim`, of the same number of points, rising from h0 on the one to h1
// on the other (each a number, or one per point) in `steps` steps: `riser` is the colour of the upright faces, which look
// toward the foot, and `tread` of the level ones. Its ends and its underside are the caller's to close. Either colour may
// be a function of the stretch's number (from point i to i + 1): an aisle stripe is two more points on each line and
// another colour between them. A second tier laid over the first would flicker, its uprights in the same planes.
export function tier(M, foot, rim, h0, h1, steps, tread, riser) {
  const height = (h, i) => (Array.isArray(h) ? h[i] : h), shade = (c, i) => (typeof c === 'function' ? c(i) : c);
  // point i of the line `t` of the way from foot to rim, at the height of step line k
  const at = (i, t, k) => [lerp(foot[2 * i], rim[2 * i], t), lerp(height(h0, i), height(h1, i), k), -lerp(foot[2 * i + 1], rim[2 * i + 1], t)];
  for (let i = 0; 2 * i + 2 < foot.length; i++) {
    const back = [0, 1].map(c => rim[2 * i + c] + rim[2 * i + 2 + c] - foot[2 * i + c] - foot[2 * i + 2 + c]);
    for (let s = 0; s < steps; s++) {
      const a = s / steps, b = (s + 1) / steps, p = at(i, a, a), q = at(i + 1, a, a);
      let nx = -(q[2] - p[2]), nz = q[0] - p[0]; // square to the step, in the frame's [x, h, -z]
      if (nx * back[0] - nz * back[1] > 0) { nx = -nx; nz = -nz; }
      M.poly([p, q, at(i + 1, a, b), at(i, a, b)], [nx, 0, nz], shade(riser, i));
      M.poly([at(i, a, b), at(i + 1, a, b), at(i + 1, b, b), at(i, b, b)], [0, 1, 0], shade(tread, i));
    }
  }
}

// An upright prism of `sides` flat faces round (x, z), from h0 to h1, with its top. `r` reaches its corners; with four
// sides it is square to the world's axes.
export function column(M, x, z, r, h0, h1, sides, col) {
  const turn = i => (2 * Math.PI * i) / sides;
  const corner = (i, h) => [x + r * Math.cos(turn(i + 0.5)), h, -z + r * Math.sin(turn(i + 0.5))];
  for (let i = 0; i < sides; i++) M.poly([corner(i - 1, h0), corner(i, h0), corner(i, h1), corner(i - 1, h1)], [Math.cos(turn(i)), 0, Math.sin(turn(i))], col);
  M.poly(Array.from({ length: sides }, (_, i) => corner(i, h1)), [0, 1, 0], col);
}

// A closed square-cut bar from p to q (frame points [x, h, -z]), `w` wide across and `h` deep.
export function beam(M, p, q, w, h, col) {
  const unit = v => v.map(c => c / Math.hypot(...v));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const along = unit(q.map((v, k) => v - p[k]));
  const side = Math.abs(along[1]) > 0.999 ? [1, 0, 0] : unit(cross(along, [0, 1, 0])), up = cross(side, along);
  const [a, b] = [p, q].map(end => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => end.map((v, k) => v + (side[k] * i * w + up[k] * j * h) / 2)));
  const minus = v => v.map(c => -c);
  [minus(up), side, up, minus(side)].forEach((out, i) => M.poly([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], out, col));
  M.poly(a, minus(along), col);
  M.poly(b, along, col);
}
