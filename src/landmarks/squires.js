// squires.js: Squires Student Center by hand: brick with cream concrete, ribbon windows, the recessed ground floor and
// glazed gable of the south-east entrance with its white columns and broad steps, the blank south-west box with its
// pilasters and dark canopy, and the glass ridges of the atrium. Heights and roofs are the record's scan roof; the form is
// from photos. The north-west and north-east faces, the doors there, the canopy and the steps are estimated.
//
// Drawn in the world's own frame (kit.js worldFrame(0)): a point is [x, height, -z].
import { worldFrame, walls, bays, roofMassing, column, beam } from './kit.js';
import { Mesh3, surfaces, coursed, hokieStone, edge, low, lerp } from './shared.js';

// ---- where things are ------------------------------------------------------------------------------------------------

const ENTRANCE = [393.3, -196];          // a point on the south-east face at the middle of the gable
const CENTRE = 17.5;                     // s of that middle along the face, which runs from north-east to south-west
const RECESS = { from: 2, to: 34, deep: 1.5, half: 7 }; // the ground floor set back, two storeys high within `half` of the middle
const HEAD = { side: 9.2, middle: 12.7 };               // the underside of the brick over it
const GABLE = { half: 5.2, back: 6.5, eaves: 19.3, apex: 22.3 }; // the glass slot between the brick wings, gabled at the top
const COLUMN = { r: 0.36, in: 0.22, tall: 5.6, short: 11.5 };
const BANDS = [[7.1, 9.0], [11.1, 12.7], [14.9, 16.6]]; // the ribbon windows: sill and head
const CANOPY = { at: [323.7, -176.7], from: 3, to: 19, deep: 3.6, eaves: 2.8, top: 4.4 };
const SEAT = { from: [312.6, -169.2], to: [317.2, -163.4], wide: 0.55, high: 0.55 };
const DOORS = [[[331, -231.2], 6], [[447.5, -231], 3.4]]; // the north-west and College Avenue doors: where, how wide
// The broad flight: from a line along the face to one straight foot line where the slope ends, which is nearer the face at
// the north-east end (`foot` out at the middle, `skew` more for each metre toward the south-west).
const FLIGHT = { from: 2.4, foot: 9.6, skew: 0.3, half: 8, count: 21, parts: 10, lift: 0.015, line: 0.07 };

const distanceTo = (f, x, z) => {
  const [ax, , ad] = f.at(0, 0), [bx, , bd] = f.at(f.length, 0), dx = bx - ax, dz = -bd + ad;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z + ad) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z + ad - dz * t);
};
// The ring's edge a map point lies on: { i, f }, i the number of the edge and of the corner it starts at.
function sideAt(ring, [x, z]) {
  let best = null;
  for (let i = 0; 2 * i < ring.length; i++) {
    const j = (2 * i + 2) % ring.length, f = edge([ring[2 * i], -ring[2 * i + 1]], [ring[j], -ring[j + 1]]), d = distanceTo(f, x, z);
    if (!best || d < best.d) best = { i, f, d };
  }
  return best;
}
// The world point of s along a face, p out from it.
const plan = (f, s, p = 0) => { const q = f.at(s, 0, p); return [q[0], -q[2]]; };
const groundBy = (f, heightAt, s, p = 0.4) => heightAt(...plan(f, s, p));

// The entrance, the canopy and the other doors, for the collision, the arrival and the tests.
export function entrance(rings) {
  const { i, f } = sideAt(rings[0], ENTRANCE), sw = sideAt(rings[0], CANOPY.at).f;
  const rect = (g, s0, s1, p0, p1) => [[s0, p0], [s1, p0], [s1, p1], [s0, p1]].flatMap(([s, p]) => plan(g, s, p));
  return {
    side: i, face: f, west: sw,
    middle: plan(f, CENTRE), out: [f.out[0], -f.out[2]],
    canopy: rect(sw, CANOPY.from, CANOPY.to, 0.05, CANOPY.deep),
    columns: [[-COLUMN.short, HEAD.side], [-COLUMN.tall, HEAD.middle], [COLUMN.tall, HEAD.middle], [COLUMN.short, HEAD.side]]
      .map(([ds, top]) => ({ at: plan(f, CENTRE + ds, -COLUMN.in), top })),
  };
}

// The treads of the broad flight, four [x, y, z] corners each: the two at the back, then the two at the front. Every step's
// edge is one straight line in plan, fanned from the line at the top to the foot line, so that the lines run about as the
// ground's own levels do. A tread is level from back to front, follows the ground along its length, and nowhere sinks
// into it.
export function flight(rings, heightAt) {
  const { face } = entrance(rings), { from, foot, skew, half, count, parts, lift } = FLIGHT;
  const ds = Array.from({ length: parts + 1 }, (_, i) => -half + (2 * half * i) / parts);
  const out = (d, k) => lerp(from, foot + skew * d, k / count);
  const at = (d, p) => plan(face, CENTRE + d, p);
  const ground = (d, p) => heightAt(...at(d, p));
  const heights = []; // of tread k, at each ds
  for (let k = count - 1; k >= 0; k--) {
    const h = ds.map(d => Math.max(ground(d, out(d, k)), ground(d, out(d, k + 1))) + lift);
    // the ground may bulge between two corners: both are raised by what it stands above the straight line there
    for (let i = 0; i < parts; i++) {
      let short = 0;
      for (let u = 0; u <= 1.001; u += 0.125) {
        const d = lerp(ds[i], ds[i + 1], u);
        for (let v = 0; v <= 1.001; v += 0.25) short = Math.max(short, ground(d, lerp(out(d, k), out(d, k + 1), v)) + 0.015 - lerp(h[i], h[i + 1], u));
      }
      h[i] += short;
      h[i + 1] += short;
    }
    // never under the step below, so that every upright faces down the flight
    heights[k] = k + 1 < count ? h.map((y, i) => Math.max(y, heights[k + 1][i])) : h;
  }
  const treads = [];
  for (let k = 0; k < count; k++) {
    for (let i = 0; i < parts; i++) {
      treads.push([[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]].map(([j, line]) => {
        const [x, z] = at(ds[j], out(ds[j], line));
        return [x, heights[k][j], z];
      }));
    }
  }
  return treads;
}

// ---- colours ---------------------------------------------------------------------------------------------------------

function colours(THREE, palette) {
  const c = v => new THREE.Color(v), dim = (v, k) => c(v).multiplyScalar(k), mix = (a, b, t) => c(a).lerp(c(b), t);
  const C = {
    brick: c(palette.redBrick), cream: mix(palette.trim, palette.wallAlt, 0.18), column: dim(palette.trim, 1.08),
    glass: dim(palette.glass, 0.42), frame: dim(palette.roof, 0.42), roofGlass: dim(palette.glass, 0.6),
    flat: mix(palette.roof, palette.trim, 0.25), step: mix(palette.steps, palette.base, 0.3), paving: c(palette.paving),
    darkRoof: dim(palette.trunk, 0.34),
    stone: hokieStone(THREE, palette), cap: mix(palette.trim, palette.base, 0.2), soffit: mix(palette.trim, palette.base, 0.4),
  };
  C.riser = C.step.clone().multiplyScalar(0.78); // the uprights
  C.nosing = C.step.clone().multiplyScalar(0.64); // and, darker, the line along each step's edge
  return surfaces(C, {
    brick: ['brick'], cream: ['cream'], column: ['column'], glazing: ['glass', 'roofGlass'], darkSteel: ['frame'], canopyRoof: ['darkRoof'],
    flatRoof: ['flat'], precast: ['soffit', 'paving'], concrete: ['step', 'riser', 'nosing'], hokie: ['stone'], limestone: ['cap'],
  });
}

// ---- windows, copings ------------------------------------------------------------------------------------------------

// Dark glass from s0 to s1, h0 to h1, p out of the face, with mullions about every 1.5 m and, in close, a sill and a head.
function glazed(M, C, f, s0, s1, h0, h1, p = 0.03, frames = true) {
  if (s1 - s0 < 0.1 || h1 - h0 < 0.1) return;
  M.rect(f, s0, s1, h0, h1, p, C.glass);
  const n = Math.max(1, Math.round((s1 - s0) / 1.5));
  for (let k = 0; k <= n; k++) {
    const s = Math.max(s0 + 0.04, Math.min(s1 - 0.04, lerp(s0, s1, k / n)));
    M.rect(f, s - 0.04, s + 0.04, h0, h1, p + 0.02, C.frame);
  }
  if (frames && M.dress?.fine > 1) {
    M.block(f, s0, s1, h0 - 0.08, h0 + 0.03, 0, p + 0.07, C.cream);
    M.rect(f, s0, s1, h1 - 0.09, h1, p + 0.025, C.frame);
    M.rect(f, s0, s1, lerp(h0, h1, 0.74) - 0.025, lerp(h0, h1, 0.74) + 0.025, p + 0.025, C.frame);
  }
}

// The ribbons of one stretch of wall, wherever there is room under the top and the ground is 0.3 below the sill.
function ribbons(M, C, f, from, to, h0, top, heightAt, bands = BANDS) {
  for (const [sill, head] of bands) {
    if (head > top - 0.8 || sill < h0 + 0.3) continue;
    const step = 0.5, n = Math.floor((to - from) / step);
    let start = null;
    for (let k = 0; k <= n + 1; k++) {
      const s = from + k * step;
      const clear = k <= n && Math.max(groundBy(f, heightAt, s), groundBy(f, heightAt, Math.min(to, s + step))) <= sill - 0.3;
      if (clear && start === null) start = s;
      if (!clear && start !== null) {
        const end = k > n ? to : s;
        if (end - start >= 1.4) glazed(M, C, f, start, end, sill, head);
        start = null;
      }
    }
  }
}

// How far a band standing `p` out from an edge must run past its end to meet the next one round the corner: out at a
// convex corner, short at a concave one.
function mitre(ring, i, p) {
  const n = ring.length / 2, at = k => [ring[2 * (k % n)], ring[2 * (k % n) + 1]];
  const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
  const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
  const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
  return p * Math.tan(Math.max(-1.2, Math.min(1.2, turn)) / 2) * (Math.abs(turn) > 0.02 ? 1 : 0);
}

// A cream band along the top of a stretch: a ledge standing out of the face, seen from below and from the roof too.
function coping(M, C, f, s0, s1, top, deep, out) {
  const h0 = top - deep, h1 = top + 0.18;
  if (s1 - s0 < 0.05) return;
  M.block(f, s0, s1, h0, h1, -0.2, out, C.cream);
}

// ---- the walls -------------------------------------------------------------------------------------------------------

// Which stretches are the blank brick box of the south-west end: the tall roofs, and what faces south-east or south-west
// at that end.
function blank(e, f) {
  const out = [f.out[0], -f.out[2]], along = 0.788 * (e.x0 + e.x1) / 2 - 0.616 * (e.z0 + e.z1) / 2;
  if (along < 372) return true; // the returns of the south-west end, whichever way they face
  return Math.max(...e.top) > 19.5 ? along < 420 : along < 412 && out[0] * 0.616 + out[1] * 0.788 > -0.5;
}

// The cream pilasters of the blank box, every 5 m or so, from the ground to the band at the top.
function pilasters(M, C, f, h0, top, heightAt) {
  const n = Math.round(f.length / 5);
  if (f.length < 2.5) return;
  for (let k = 0; k <= n; k++) {
    const s = Math.max(0.24, Math.min(f.length - 0.24, (f.length * k) / Math.max(1, n)));
    const foot = Math.max(h0, groundBy(f, heightAt, s) - 0.4);
    if (top - 1.1 - foot > 0.6) M.block(f, s - 0.23, s + 0.23, foot, top - 1.1, 0, 0.17, C.cream);
  }
}

// Glazed double doors in a cream surround, on a face at s.
function doors(M, C, f, s, w, ground) {
  const h0 = ground - 0.3, h1 = ground + 2.7;
  M.block(f, s - w / 2 - 0.25, s + w / 2 + 0.25, h1, h1 + 0.35, 0, 0.5, C.cream);
  for (const way of [-1, 1]) M.block(f, s + way * (w / 2 + 0.12) - 0.13, s + way * (w / 2 + 0.12) + 0.13, h0, h1, 0, 0.14, C.cream);
  M.rect(f, s - w / 2, s + w / 2, h0, h1, 0.04, C.glass);
  const n = Math.max(2, Math.round(w / 1.1));
  for (let k = 0; k <= n; k++) {
    const x = s - w / 2 + 0.05 + ((w - 0.1) * k) / n;
    M.rect(f, x - 0.05, x + 0.05, h0, h1, 0.06, C.frame);
  }
  M.rect(f, s - w / 2, s + w / 2, ground + 2.25, ground + 2.35, 0.065, C.frame);
}

// The south-east face at the entrance, whole: two brick wings above a ground floor set back behind the columns, and
// between the wings the glass, in one plane from the doors to the gable's peak.
function southEast(M, C, f, h0, top, heightAt) {
  const L = f.length, { from, to, deep, half } = RECESS, a = CENTRE - half, b = CENTRE + half;
  const e = CENTRE - GABLE.half, g = CENTRE + GABLE.half;
  const floor = groundBy(f, heightAt, CENTRE, 0), foot = floor - 0.4;
  // the brick, round the porches and the glass
  for (const [s0, s1, low_] of [[0, from, h0], [from, a, HEAD.side], [a, e, HEAD.middle], [g, b, HEAD.middle], [b, to, HEAD.side], [to, L, h0]]) {
    M.rect(f, s0, s1, low_, top, 0, C.brick);
  }
  // the porches' sides and the steps in their undersides, then the undersides themselves
  const wall = (s, way, h0_, h1_, col) => M.poly([f.at(s, h0_, -deep), f.at(s, h0_), f.at(s, h1_), f.at(s, h1_, -deep)], f.along.map(v => v * way), col);
  wall(from, 1, foot, HEAD.side, C.brick);
  wall(to, -1, foot, HEAD.side, C.brick);
  wall(a, 1, HEAD.side, HEAD.middle, C.brick);
  wall(b, -1, HEAD.side, HEAD.middle, C.brick);
  // the glass turns back into each porch, from the front pane itself, so that no slit is left at the corner
  for (const [s, way] of [[e, -1], [g, 1]]) M.poly([f.at(s, foot, -deep), f.at(s, foot), f.at(s, HEAD.middle), f.at(s, HEAD.middle, -deep)], f.along.map(v => v * way), C.glass);
  for (const [s, way] of [[e, -1], [g, 1]]) {
    for (const h of [floor + 2.6, floor + 3.3, 9.0]) {
      M.poly([f.at(s + way * 0.02, h - 0.05, -deep), f.at(s + way * 0.02, h - 0.05), f.at(s + way * 0.02, h + 0.05), f.at(s + way * 0.02, h + 0.05, -deep)], f.along.map(v => v * way), C.frame);
    }
  }
  const under = (s0, s1, h) => {
    M.poly([f.at(s0, h, -deep), f.at(s1, h, -deep), f.at(s1, h), f.at(s0, h)], [0, -1, 0], C.soffit);
    M.rect(f, s0, s1, h, h + 0.3, 0.05, C.cream); // the edge of the floor above
  };
  under(from, a, HEAD.side);
  under(a, e, HEAD.middle);
  under(g, b, HEAD.middle);
  under(b, to, HEAD.side);
  // the floors of the porches, over the ground there
  for (const [p0, p1] of [[from, e], [g, to]]) {
    for (let s = p0; s < p1 - 0.01; s += 4) {
      const s1 = Math.min(p1, s + 4), y = (q, p) => groundBy(f, heightAt, q, p) + 0.03;
      M.poly([f.at(s, y(s, -deep), -deep), f.at(s1, y(s1, -deep), -deep), f.at(s1, y(s1, 0), 0), f.at(s, y(s, 0), 0)], [0, 1, 0], C.paving);
    }
  }
  // the glass walls at the back of the porches
  const back = (s0, s1, h1) => {
    glazed(M, C, f, s0, s1, foot, h1, 0.04 - deep, false);
    for (const h of [floor + 2.6, floor + 3.3]) if (h < h1) M.rect(f, s0, s1, h - 0.05, h + 0.05, 0.08 - deep, C.frame);
  };
  back(from, a, HEAD.side);
  back(a, e, HEAD.middle);
  back(g, b, HEAD.middle);
  back(b, to, HEAD.side);
  // the windows of the wings
  glazed(M, C, f, 0.6, a - 0.6, ...BANDS[1]);
  glazed(M, C, f, b + 0.6, L - 0.6, ...BANDS[1]);
  glazed(M, C, f, 0.6, e - 0.4, ...BANDS[2]);
  glazed(M, C, f, g + 0.4, L - 0.6, ...BANDS[2]);
  coping(M, C, f, 0, e, top, 0.4, 0.15);
  coping(M, C, f, g, L, top, 0.4, 0.15);
  // round columns: the tall pair at the wings' edges
  const sides = M.dress?.fine > 1 ? 14 : 8;
  for (const [ds, h] of [[-COLUMN.short, HEAD.side], [-COLUMN.tall, HEAD.middle], [COLUMN.tall, HEAD.middle], [COLUMN.short, HEAD.side]]) {
    const [x, z] = plan(f, CENTRE + ds, -COLUMN.in);
    column(M, x, z, COLUMN.r, foot, h, sides, C.column);
  }
  entranceGlass(M, C, f, foot, floor, top);
}

// The glass between the wings, from the ground to the gable's peak, with the doors at its foot and two dark roof slopes
// that run back into the atrium.
function entranceGlass(M, C, f, ground, floor, roof) {
  const { half, back, eaves, apex } = GABLE, s0 = CENTRE - half, s1 = CENTRE + half;
  const slope = s => eaves + (apex - eaves) * (1 - Math.abs(s - CENTRE) / half);
  // in the brick's own plane, edge to edge with it: standing proud it would leave a slit at each side
  M.rect(f, s0, s1, ground, roof, 0, C.glass);
  M.on(f, [[s0, roof], [s1, roof], [s1, eaves], [CENTRE, apex], [s0, eaves]], 0, C.glass);
  // its back and sides where it stands above the roof
  M.poly([[s0, roof], [s1, roof], [s1, eaves], [CENTRE, apex], [s0, eaves]].map(([s, h]) => f.at(s, h, -back)), f.out.map(v => -v), C.glass);
  for (const [s, way] of [[s0, -1], [s1, 1]]) {
    M.poly([f.at(s, roof, -back), f.at(s, roof), f.at(s, eaves), f.at(s, eaves, -back)], f.along.map(v => v * way), C.glass);
  }
  // mullions about every 1.3 m, and a transom at each floor and window line
  for (let k = 0; k <= 8; k++) {
    const s = Math.max(s0 + 0.07, Math.min(s1 - 0.07, s0 + (2 * half * k) / 8));
    M.rect(f, s - 0.05, s + 0.05, ground, slope(s), 0.02, C.frame);
  }
  for (const h of [floor + 3.3, 9.0, 11.1, 12.7, 14.9, 16.6, 18.3, eaves]) M.rect(f, s0, s1, h - 0.05, h + 0.05, 0.03, C.frame);
  // the doors: four leaves in pale frames under a dark head
  M.rect(f, CENTRE - 2.9, CENTRE + 2.9, floor + 2.6, floor + 3.3, 0.05, C.frame);
  for (let k = 0; k <= 4; k++) M.rect(f, CENTRE - 2.6 + 1.3 * k - 0.07, CENTRE - 2.6 + 1.3 * k + 0.07, ground, floor + 2.6, 0.05, C.cream);
  M.rect(f, CENTRE - 2.6, CENTRE + 2.6, floor + 1.0, floor + 1.08, 0.055, C.cream);
  // the roof: two slopes with a dark edge along the rake, out over the glass
  const eave = 0.45, lowest = slope(s0) - (apex - eaves) * (eave / half), proud = 0.55;
  for (const way of [-1, 1]) {
    const s = CENTRE + way * (half + eave), n = [f.along[0] * way * 0.58, 0.81, f.along[2] * way * 0.58];
    const slopeAt = (up, p) => [f.at(s, lowest + up, p), f.at(CENTRE, apex + up, p)];
    const [e, r] = slopeAt(0.24, proud), [e1, r1] = slopeAt(0.24, -back);
    M.poly([e, r, r1, e1], n, C.darkRoof);
    const [u, v] = slopeAt(0, proud), [u1, v1] = slopeAt(0, -back);
    M.poly([u, v, v1, u1], n.map(x => -x), C.darkRoof);
    M.poly([u, v, r, e], f.out, C.darkRoof);
    M.poly([u1, v1, r1, e1], f.out.map(x => -x), C.darkRoof);
    M.poly([u, e, e1, u1], f.along.map(x => x * way), C.darkRoof);
  }
}

// A run of glass roof from a to b (map points): a low brick curb, two slopes, glazed ends and dark ribs.
function ridge(M, C, a, b, half, curb, top, base = 18.2) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-d[1], d[0]];
  const at = (s, v, h) => [a[0] + d[0] * s + n[0] * v, h, -(a[1] + d[1] * s + n[1] * v)];
  const out = v => [n[0] * v, 0, -n[1] * v], along = v => [d[0] * v, 0, -d[1] * v];
  for (const way of [-1, 1]) {
    const v = way * half;
    M.poly([at(0, v, base), at(L, v, base), at(L, v, curb), at(0, v, curb)], out(way), C.cream);
    M.poly([at(0, v, curb), at(L, v, curb), at(L, 0, top), at(0, 0, top)], [n[0] * way * 0.66, 0.75, -n[1] * way * 0.66], C.roofGlass);
  }
  for (const [s, way] of [[0, -1], [L, 1]]) {
    M.poly([at(s, -half, base), at(s, half, base), at(s, half, curb), at(s, -half, curb)], along(way), C.cream);
    M.poly([at(s, -half, curb), at(s, half, curb), at(s, 0, top)], along(way), C.glass);
  }
  const ribs = bays(L, 2);
  for (const s of [0.06, ...ribs.map(r => r + 1), L - 0.06]) {
    if (s > L) continue;
    for (const way of [-1, 1]) beam(M, at(s, way * half, curb + 0.03), at(s, 0, top + 0.03), 0.09, 0.07, C.frame);
  }
  beam(M, at(0, 0, top + 0.05), at(L, 0, top + 0.05), 0.25, 0.12, C.frame);
}

// The atrium's glass, where the scan's beams went through the roof.
function atrium(M, C, f) {
  ridge(M, C, plan(f, CENTRE + 9, -7), plan(f, -8, -7), 3.2, 18.75, 21.3);
  ridge(M, C, [362, -203.5], [383, -219.9], 2.6, 18.6, 20.2);
  ridge(M, C, [386.5, -245], [402.5, -224.5], 2.6, 18.6, 20.3);
}

// The dark glazed pavilion at the foot of the south-west end: glass walls and a hipped roof.
function canopy(M, C, f, heightAt) {
  const { from, to, deep, eaves, top } = CANOPY;
  const grounds = [from, (from + to) / 2, to].flatMap(s => [0, deep].map(p => heightAt(...plan(f, s, p))));
  const foot = Math.min(...grounds) - 0.4, floor = Math.max(...grounds), eave = floor + eaves, high = floor + top;
  
  const round = [plan(f, from, 0), plan(f, from, deep), plan(f, to, deep), plan(f, to, 0)].flat(); // the wall behind is left out
  for (const g of walls(round).slice(0, 3)) {
    glazed(M, C, g, 0, g.length, foot, eave, 0, false);
    M.rect(g, 0, g.length, floor + 2.2, floor + 2.32, 0.03, C.frame);
    M.block(g, -0.02, g.length + 0.02, eave - 0.15, eave + 0.12, -0.1, 0.1, C.frame);
  }
  // the roof, hipped at both ends, meeting the wall
  const o = 0.35, inset = 2.4;
  const e0 = f.at(from - o, eave, deep + o), e1 = f.at(to + o, eave, deep + o);
  const w0 = f.at(from - o, eave, 0.02), w1 = f.at(to + o, eave, 0.02);
  const r0 = f.at(from + inset, high, 0.02), r1 = f.at(to - inset, high, 0.02);
  M.poly([e0, e1, r1, r0], [f.out[0] * 0.4, 0.9, f.out[2] * 0.4], C.darkRoof);
  M.poly([w0, e0, r0], [-f.along[0] * 0.5, 0.85, -f.along[2] * 0.5], C.darkRoof);
  M.poly([e1, w1, r1], [f.along[0] * 0.5, 0.85, f.along[2] * 0.5], C.darkRoof);
  M.poly([w0, w1, e1, e0], [0, -1, 0], C.frame);
  M.poly([w0, w1, r1, r0], f.out.map(v => -v), C.frame);
  for (let s = from + inset; s <= to - inset + 0.01; s += (to - from - 2 * inset) / 6) {
    beam(M, f.at(s, eave + 0.03, deep + o), f.at(s, high + 0.03, 0.04), 0.09, 0.07, C.frame);
  }
  beam(M, e0, r0, 0.14, 0.1, C.frame);
  beam(M, e1, r1, 0.14, 0.1, C.frame);
  beam(M, r0, r1, 0.2, 0.12, C.frame);
}

// The low Hokie Stone seat wall of the south-west plaza.
function seatRing() {
  const [ax, az] = SEAT.from, [bx, bz] = SEAT.to, L = Math.hypot(bx - ax, bz - az), n = [-(bz - az) / L, (bx - ax) / L], w = SEAT.wide / 2;
  return [ax - n[0] * w, az - n[1] * w, bx - n[0] * w, bz - n[1] * w, bx + n[0] * w, bz + n[1] * w, ax + n[0] * w, az + n[1] * w];
}

function seatWall(M, C, heightAt) {
  const ring = seatRing();
  const grounds = [0, 2, 4, 6].map(i => heightAt(ring[i], ring[i + 1])), top = Math.max(...grounds) + SEAT.high, foot = Math.min(...grounds) - 0.3;
  for (const f of walls(ring)) {
    coursed(M, f, 0, f.length, foot, top - 0.1, { course: 0.2, length: 0.45, tone: (k, t) => C.stone[k].clone().multiplyScalar(0.9 + 0.2 * t), mix: [0.66, 0.2, 0.1, 0.04], mat: 'hokie' });
  }
  const at = i => [ring[i], top, -ring[i + 1]];
  M.poly([at(0), at(2), at(4), at(6)], [0, 1, 0], C.cap);
  for (const f of walls(ring)) M.rect(f, 0, f.length, top - 0.1, top, 0, C.cap);
}

// The flight: level treads, each with a dark line along its nosing over a dark upright, and straight open ends.
function steps(M, C, rings, heightAt) {
  const treads = flight(rings, heightAt), { face } = entrance(rings), { parts, count, line } = FLIGHT;
  const q = ([x, y, z]) => [x, y, -z], down = ([x, , z]) => [x, heightAt(x, z) - 0.08, -z];
  const out = face.out, along = face.along;
  treads.forEach(([a, b, c, d], n) => {
    const k = Math.floor(n / parts), i = n % parts;
    // the line is the last few centimetres of the tread itself, so that nothing lies over anything
    const near = (back, front) => {
      const t = 1 - line / Math.hypot(front[0] - back[0], front[2] - back[2]);
      return back.map((v, j) => lerp(v, front[j], t));
    };
    const d1 = near(a, d), c1 = near(b, c);
    M.poly([q(a), q(b), q(c1), q(d1)], [0, 1, 0], C.step);
    M.poly([q(d1), q(c1), q(c), q(d)], [0, 1, 0], C.nosing);
    // down to the next tread, or into the lawn at the foot
    const [u, v] = k + 1 < count ? [treads[n + parts][0], treads[n + parts][1]] : [down(d), down(c)].map(([x, y, z]) => [x, y, -z]);
    M.poly([q(d), q(c), q(v), q(u)], out, C.riser);
    if (i === parts - 1) M.poly([q(b), q(c), down(c), down(b)], along, C.riser);
    if (i === 0) M.poly([q(a), q(d), down(d), down(a)], along.map(x => -x), C.riser);
  });
}

// ---- the whole --------------------------------------------------------------------------------------------------------

function draw(M, C, rec, heightAt) {
  const ring = rec.rings[0], door = entrance(rec.rings);
  const doorSides = DOORS.map(([at, w]) => ({ ...sideAt(ring, at), at, w }));
  const wallOf = (M_, f, h0, h1, e) => {
    const L = f.length;
    if (e.kind === 'outline' && e.side === door.side) { southEast(M, C, f, h0, h1, heightAt); return C.brick; }
    M.rect(f, 0, L, h0, h1, 0, C.brick);
    const top = h1, plain = blank(e, f);
    if (e.kind === 'outline') {
      // where the stretch ends at the ring's own corner, the bands run round it
      const ends = [ring[2 * ((e.side + 1) % (ring.length / 2))], ring[2 * ((e.side + 1) % (ring.length / 2)) + 1]];
      const atCorner = Math.hypot(e.x1 - ends[0], e.z1 - ends[1]) < 0.05;
      const out = plain ? 0.22 : 0.14;
      coping(M, C, f, 0, L + (atCorner ? mitre(ring, e.side, out) : 0), top, plain ? 1.1 : 0.4, out);
      const lids = doorSides.find(d => d.i === e.side);
      if (lids) {
        const [x, z] = lids.at, [ax, az] = [e.x0, e.z0], s = (x - ax) * f.along[0] - (z - az) * f.along[2];
        if (s > 0 && s < L) {
          doors(M, C, f, s, lids.w, groundBy(f, heightAt, s));
          ribbons(M, C, f, 0.6, s - lids.w / 2 - 0.6, h0, top, heightAt, BANDS.slice(2));
          ribbons(M, C, f, s + lids.w / 2 + 0.6, L - 0.6, h0, top, heightAt, BANDS.slice(2));
          return C.brick;
        }
      }
      if (plain) pilasters(M, C, f, h0, top, heightAt);
      else if (L > 2.6) ribbons(M, C, f, 0.6, L - 0.6, h0, top, heightAt);
    } else if (top - h0 > 0.6) {
      coping(M, C, f, 0, L, top, plain ? 0.7 : 0.3, 0.1);
      if (!plain && L > 4 && h0 <= 15) ribbons(M, C, f, 0.6, L - 0.6, h0 - 0.3, top, () => 0, [BANDS[2]]);
    }
    return C.brick;
  };
  roofMassing(M, rec, 0, { wall: wallOf, roof: C.flat });
  steps(M, C, rec.rings, heightAt);
  atrium(M, C, door.face);
  canopy(M, C, door.west, heightAt);
  seatWall(M, C, heightAt);
}

// Built once and kept, as for the other hand-built models. The key is by value: a tile loaded again decodes a new record.
let kept = null;

function build({ THREE, records, heightAt, palette, material, dress }) {
  const rec = records[0];
  const key = JSON.stringify([rec.rings, rec.roof, rec.foot, rec.top]);
  if (!(kept && kept.heightAt === heightAt && kept.palette === palette && kept.dress === dress && kept.key === key)) {
    const M = new Mesh3(worldFrame(0), dress);
    draw(M, colours(THREE, palette), rec, heightAt);
    kept = { heightAt, palette, dress, key, geometry: M.geometry(THREE) };
  }
  const mesh = new THREE.Mesh(kept.geometry, dress?.material ?? material);
  mesh.matrixAutoUpdate = false; // built in world coordinates
  return mesh;
}

// The footprint with the porch cut out of it, the columns, the canopy and the seat wall.
function collision({ records, heightAt }) {
  const [rec] = records, ring = rec.rings[0], door = entrance(rec.rings), f = door.face;
  const notched = [];
  for (let i = 0; 2 * i < ring.length; i++) {
    notched.push(ring[2 * i], ring[2 * i + 1]);
    if (i !== door.side) continue;
    const { from, to, deep } = RECESS;
    const e = CENTRE - GABLE.half, g = CENTRE + GABLE.half; // a porch each side of the glass
    for (const [s0, s1] of [[from, e], [g, to]]) notched.push(...plan(f, s0), ...plan(f, s0, -deep), ...plan(f, s1, -deep), ...plan(f, s1));
  }
  // The canopy is a wall to the camera too. The thin columns are not: they stand on the porches' corners, and a camera
  // pushed out of one came out behind the porch's side wall. A low ring with its top at -Infinity never lifts it either.
  const round = door.columns.map(({ at: [x, z] }) => low(Array.from({ length: 8 }, (_, k) =>
    [x + COLUMN.r * Math.cos((k * Math.PI) / 4), z + COLUMN.r * Math.sin((k * Math.PI) / 4)]).flat(), -Infinity));
  const seat = seatRing();
  const holes = rec.rings.slice(1);
  return [notched, ...holes, ...round, door.canopy, low(seat, heightAt(seat[0], seat[1]) + SEAT.high)];
}

// The camera stays under the brick over the porches. All of it is held under the lower head, the middle too: from under
// the higher one it looked back through the brick step between the two.
function ceilings({ records }) {
  const { face: f } = entrance(records[0].rings), { from, to, deep, half } = RECESS;
  const over = (s0, s1, y) => ({ ring: [[s0, 0.05], [s1, 0.05], [s1, -deep - 0.05], [s0, -deep - 0.05]].flatMap(([s, p]) => plan(f, s, p)), y });
  const e = CENTRE - GABLE.half, g = CENTRE + GABLE.half;
  return [over(from, e, HEAD.side), over(g, to, HEAD.side)];
}

const ARRIVE = [424.5, -165];
const spawn = () => ({ x: ARRIVE[0], z: ARRIVE[1], yaw: Math.atan2(ENTRANCE[0] - ARRIVE[0], ARRIVE[1] - ENTRANCE[1]) });

export default { id: 'squires', name: 'Squires Student Center', osmIds: ['w32937985'], build, collision, ceilings, spawn };
