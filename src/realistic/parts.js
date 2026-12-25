// parts.js: the shapes the Realistic look adds to a building, all by rule: the door with steps, a porch or a hood, the
// eaves of pitched roofs, the coping or cornice along parapets and the chimney. They go into the same mesh as the walls.
// None of it is solid. No colour is chosen here: every one comes with the dress.
import { inset, hash } from '../world/buildings.js';
import { roofHeightAt } from '../shared/roofs.js';
import { pointInRings, pointInRing, ringCentroid } from '../shared/poly.js';
import { boxOf, recordsBy } from './site.js';

// Door leaf and the casing or surround round it, metres. A garage door is as wide as its wall allows.
const DOORS = { house: { w: 0.95, h: 2.1, edge: 0.1 }, hall: { w: 2, h: 2.6, edge: 0.25 }, shop: { w: 1.2, h: 2.4, edge: 0.1 }, garage: { w: 2.8, h: 2.2, edge: 0.1 } };
const PROUD = 0.12;                  // how far a door frame stands out of the wall
const LOWEST_DOOR = 1.9;             // under this there is no door in that wall
const RISE = 0.17, TREAD = 0.3, MOST_STEPS = 8, FEW_STEPS = 3, SUNK = 0.25, LEVEL = 0.12;
const STEPS_W = 1.4, HALL_STEPS_W = 3;
const PORCH_D = 1.8, PORCH_LEAST = 1.2, PORCH_ROOM = 1.6, PORCH_WALL = 4, PORCH_WIDE = 9, PORCH_PART = 4.5;
const PORCH_UP = 0.45, ROOF_WALL = 2.75, ROOF_FRONT = 2.5, OVERHANG = 0.2, SLAB = 0.14;
const LOW_ROOF = 2.6;                // m: a porch roof may come down this far at the wall to clear an eave or a window
const SLIGHT = 0.1;                  // m: a porch may cover this much of a window's frame
const POST = 0.14, POST_GAP = 3, BEAM = 0.16, BALUSTER_GAP = 0.3;
const HOOD_D = 0.8;
const TOO_HIGH = 1;                  // m: a shop or hall door further over the ground than this stands on the ground
const NEARLY = 0.6;                  // m: another wall on a road this near the floor takes it instead
const CORNER = 0.15;                 // m between a shop's door and the end of its wall
const COPING_OUT = 0.12, COPING_H = 0.18, COPING_IN = 0.3, BAND = 0.3;
const BLOCK_W = 0.14, BLOCK_H = 0.25, BLOCK_OUT = 0.24, MOST_BLOCKS = 24;
const CHIMNEY_W = 0.7, CHIMNEY_D = 0.5;
const STEPS_OVER = 1.5;              // m over a floor that a road or walk may lie and still be the ground at its door

// -- what may not be built on ---------------------------------------------------------------

const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
const cross = (p, q, ax, az, bx, bz) => side(p[0], p[1], q[0], q[1], ax, az) * side(p[0], p[1], q[0], q[1], bx, bz) < 0
  && side(ax, az, bx, bz, p[0], p[1]) * side(ax, az, bx, bz, q[0], q[1]) < 0;

// True when the four-cornered piece of ground meets the rings: a corner in them, one of theirs in it, or edges crossing.
function meets(corners, rings) {
  // nothing of the kind can be while their boxes are apart, as most are
  const [x0, z0, x1, z1] = boxOf(rings[0]), [a, b, c, d] = corners;
  if (Math.min(a[0], b[0], c[0], d[0]) > x1 || Math.max(a[0], b[0], c[0], d[0]) < x0
    || Math.min(a[1], b[1], c[1], d[1]) > z1 || Math.max(a[1], b[1], c[1], d[1]) < z0) return false;
  if (corners.some(([x, z]) => pointInRings(rings, x, z))) return true;
  const own = corners.flat();
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (pointInRing(own, r[i], r[i + 1])) return true;
      if (corners.some((p, k) => cross(p, corners[(k + 1) % 4], r[j], r[j + 1], r[i], r[i + 1]))) return true;
    }
  }
  return false;
}

// What stands near this building: its own footprint, the others within reach of anything it grows, and the plain ground.
function obstacles(rec, records, plain) {
  const near = recordsBy(records, rec.rings[0], rec.id, 6);
  const flat = plain ?? [];
  return {
    ground: (corners) => flat.every((ring) => !meets(corners, [ring])),
    free: (corners) => flat.every((ring) => !meets(corners, [ring])) && !meets(corners, rec.rings) && near.every((r) => !meets(corners, r.rings)),
    open: (x, z) => !flat.some((ring) => pointInRing(ring, x, z)) && !pointInRings(rec.rings, x, z) && !near.some((r) => pointInRings(r.rings, x, z)),
  };
}

// The ground in front of a door: downtown the terrain lies under the paving, so the road's surface wins where it is
// higher. base is the building's: a deck well over it is a bridge, not the doorstep.
export function overRoads(heightAt, surface, base) {
  if (!surface) return heightAt;
  return (x, z) => Math.max(heightAt(x, z), surface.heightAt(x, z, base + STEPS_OVER));
}

// -- shapes ---------------------------------------------------------------------------------

// The side of a flat face that `toward` is on.
function facing(p0, p1, p2, toward) {
  const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const k = (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0 ? -1 : 1) / (Math.hypot(n[0], n[1], n[2]) || 1); // spreading n here was slow
  return [n[0] * k, n[1] * k, n[2] * k];
}
const face = (B, p0, p1, p2, p3, toward, { col, layer }) => B.quad3(p0, p1, p2, p3, facing(p0, p1, p2, toward), col, layer);

// The frame of one front wall: s runs along the wall from the door's middle toward b, o out from the wall.
export function frame(B, f, heightAt) {
  const tx = -f.nz, tz = f.nx;
  const at = (s, y, o) => [f.x + tx * s + f.nx * o, y, f.z + tz * s + f.nz * o];
  const ground = (s, o) => { const p = at(s, 0, o); return heightAt(p[0], p[2]); };
  return {
    at, ground,
    plan: (s0, s1, o0, o1) => [[s0, o0], [s1, o0], [s1, o1], [s0, o1]].map(([s, o]) => { const p = at(s, 0, o); return [p[0], p[2]]; }),
    // the lowest ground under a rectangle of the wall's frame
    low: (s0, s1, o0, o1) => Math.min(ground(s0, o0), ground(s1, o0), ground(s0, o1), ground(s1, o1), ground((s0 + s1) / 2, o1)),
    box: (s0, s1, y0, y1, o0, o1, { col, layer }, skip) =>
      B.box(at(s0, y0, o0), [tx * (s1 - s0), 0, tz * (s1 - s0)], [0, y1 - y0, 0], [f.nx * (o1 - o0), 0, f.nz * (o1 - o0)], col, layer, skip),
    // an upright rectangle at o, seen from outside
    pane: (s0, s1, y0, y1, o, what) => face(B, at(s0, y0, o), at(s1, y0, o), at(s1, y1, o), at(s0, y1, o), [f.nx, 0, f.nz], what),
    face: (p0, p1, p2, p3, [s, y, o], what) => face(B, p0, p1, p2, p3, [tx * s + f.nx * o, y, tz * s + f.nz * o], what),
  };
}

// The lowest top of the wall between s0 and s1 of the front: walls reach the roof line, or the record's top without one.
// With `eave` it is the underside of the eave that hangs in front of the wall, that far out.
export function wallTop(rec, f, s0, s1, eave = 0) {
  if (!rec.roof) return rec.top;
  const tx = -f.nz, tz = f.nx, loop = rec.roof.loops[0], n = loop.y.length;
  let low = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [p, q] = [i, j].map((k) => {
      const dx = loop.xz[2 * k] - f.x, dz = loop.xz[2 * k + 1] - f.z;
      return { s: dx * tx + dz * tz, o: dx * f.nx + dz * f.nz };
    });
    if (Math.abs(p.o) > 0.15 || Math.abs(q.o) > 0.15 || Math.abs(q.s - p.s) < 1e-6) continue;
    const from = Math.max(s0, Math.min(p.s, q.s)), to = Math.min(s1, Math.max(p.s, q.s));
    if (to - from < 0.01) continue;
    const [y0, y1] = loop.y[i], slope = rec.roof.faces[loop.face[i]];
    let drop = 0;
    if (eave && !slope.flat) {
      const [nx, ny, nz] = slope.normal;
      drop = SLAB + (Math.max(0, nx * f.nx + nz * f.nz) * eave) / ny; // under a gable the eave comes out level
    }
    for (const s of [from, to]) low = Math.min(low, y0 + ((y1 - y0) * (s - p.s)) / (q.s - p.s) - drop);
  }
  return low === Infinity ? rec.top : low;
}

// -- doors, steps, porches ------------------------------------------------------------------

// The door itself, its bottom at D: a frame that stands proud of the wall and a leaf set back inside it.
function drawDoor(S, dress, type, w, h, head, D) {
  const { edge } = DOORS[type], half = w / 2 + edge, trim = { col: dress.trim, layer: dress.trimLayer };
  S.box(-half, -w / 2, D, D + h, 0, PROUD, trim, 'back bottom top');
  S.box(w / 2, half, D, D + h, 0, PROUD, trim, 'back bottom top');
  S.box(-half, half, D + h, D + h + head, 0, PROUD, trim, 'back');
  S.pane(-w / 2, w / 2, D, D + h, 0.06, dress.door);
  if (type === 'hall') S.pane(-0.025, 0.025, D, D + h, 0.065, trim);
  if (type === 'shop') S.pane(-w / 2 + 0.14, w / 2 - 0.14, D + 0.3, D + h - 0.14, 0.065, dress.glass);
  if (type === 'garage') for (let k = 1; k < 4; k++) S.pane(-w / 2, w / 2, D + (h * k) / 4, D + (h * k) / 4 + 0.03, 0.065, trim);
}

const risersFor = (height) => Math.ceil(height / RISE - 1e-6) - 1;

// How many steps there is room and free ground for, from o0 out from the wall.
function stepRoom(S, free, width, o0, room, detail) {
  let most = Math.min(detail ? MOST_STEPS : FEW_STEPS, Math.floor((room - o0 + 1e-6) / TREAD));
  while (most > 0 && !free(S.plan(-width / 2, width / 2, o0 + 0.02, o0 + most * TREAD))) most--;
  return Math.max(0, most);
}

// The heights over the floor of the building that a row of house windows takes up, with its frame, for every row
// the wall is high enough to have. The shader draws the same rows (material.js).
function houseRows(dress, top) {
  const fh = dress.style[0], sill = 0.28 * fh, tall = 0.52 * fh, rows = [];
  for (let base = 0; top - 0.6 - base - sill >= 0.6 * tall; base += fh) {
    rows.push([base + sill - 0.07, base + Math.min(sill + tall, top - 0.6 - base) + 0.07]);
  }
  return rows;
}

// Steps from a floor at `top`, o0 out from the wall, down to the ground, no further out than `room`. Each is a solid
// block that reaches into the ground, so that on a slope none hangs in the air.
function drawSteps(S, free, dress, top, width, o0, room, detail) {
  const half = width / 2, most = stepRoom(S, free, width, o0, room, detail);
  if (most < 1) return;
  let n = 1;
  // further out the ground is lower, or higher: count again with the height where the flight ends
  for (let k = 0; k < 3; k++) n = Math.max(n, Math.min(most, risersFor(top - S.low(-half, half, o0 + n * TREAD, o0 + n * TREAD))));
  const rise = (top - S.low(-half, half, o0 + n * TREAD, o0 + n * TREAD)) / (n + 1);
  for (let k = 0; k < n; k++) {
    const a = o0 + k * TREAD, b = a + TREAD, y = top - (k + 1) * rise, foot = S.low(-half, half, a, b) - SUNK;
    if (y > foot) S.box(-half, half, foot, y, a, b, dress.step, 'back bottom');
  }
}

// Where the porch of a house could stand: { half, depth, D, roof }, with D its floor and roof the height of its roof over
// that at the wall, or null when it fits neither the wall nor the ground, or would cover a row of windows.
function porchFor(rec, dress, f, S, free) {
  if (f.len < PORCH_WALL || f.room < PORCH_ROOM) return null;
  for (const width of f.len <= PORCH_WIDE ? [f.len] : [PORCH_PART]) {
    const half = width / 2;
    const rows = dress.windowType === 1 ? houseRows(dress, wallTop(rec, f, -half, half) - rec.base) : [];
    // the floor comes down, no lower than a step over the ground, to stay under the ground-floor windows
    const sill = rows.length ? rec.base + rows[0][0] : Infinity;
    const D = Math.max(rec.base, f.ground + RISE, Math.min(f.ground + PORCH_UP, sill));
    if (D > sill + SLIGHT) continue;
    const up = D - rec.base;
    let roof = Math.min(ROOF_WALL, wallTop(rec, f, -half, half, dress.eave) - D);
    for (const [low] of rows.slice(1)) if (low + SLIGHT > up + LOW_ROOF) roof = Math.min(roof, low + SLIGHT - up);
    if (roof < LOW_ROOF - 0.001) continue;
    // a row that the roof cannot go under has to end below the roof
    if (rows.slice(1).some(([low, high]) => low + SLIGHT <= up + LOW_ROOF && high - SLIGHT > up + roof - (ROOF_WALL - ROOF_FRONT) - SLAB)) continue;
    let depth = Math.min(PORCH_D, f.room);
    // the steps stand in front of the porch and may not pass the road either
    const need = Math.min(MOST_STEPS, Math.max(1, risersFor(D - S.ground(0, depth + TREAD))));
    if (f.room - depth < need * TREAD) depth = Math.max(PORCH_LEAST, f.room - need * TREAD);
    if (free(S.plan(-half - OVERHANG, half + OVERHANG, 0.02, Math.min(f.room, depth + OVERHANG)))) return { half, depth, D, roof };
  }
  return null;
}

// The places of the posts along the porch front: the two ends, one at each side of the steps, and more where they would
// stand over POST_GAP apart.
function postsFor(half, detail) {
  const end = half - POST / 2;
  if (!detail) return [-end, end];
  const stair = STEPS_W / 2 + POST / 2 + 0.03;
  const fixed = end - stair > 0.5 ? [-end, -stair, stair, end] : [-end, end];
  const out = [fixed[0]];
  for (let i = 1; i < fixed.length; i++) {
    const a = fixed[i - 1], b = fixed[i], parts = Math.max(1, Math.ceil((b - a) / POST_GAP));
    for (let k = 1; k <= parts; k++) out.push(a + ((b - a) * k) / parts);
  }
  return out;
}

// A rail from a to b along one side of the porch, with balusters that are only their two faces.
function drawRail(S, dress, D, a, b, o, alongFront) {
  if (b - a < 0.2) return;
  const put = (s0, s1, y0, y1, half, skip) => (alongFront
    ? S.box(s0, s1, y0, y1, o - half, o + half, dress.post, skip)
    : S.box(o - half, o + half, y0, y1, s0, s1, dress.post, skip));
  put(a, b, D + 0.86, D + 0.93, 0.035, alongFront ? 'left right' : 'front back');
  put(a, b, D + 0.1, D + 0.15, 0.025, alongFront ? 'left right bottom' : 'front back bottom');
  const n = Math.floor((b - a) / BALUSTER_GAP);
  for (let k = 1; k <= n; k++) {
    const c = a + ((b - a) * k) / (n + 1);
    for (const way of [-1, 1]) {
      const p = (d, y) => (alongFront ? S.at(c + d, y, o + way * 0.02) : S.at(o + way * 0.02, y, c + d));
      S.face(p(-0.025, D + 0.15), p(0.025, D + 0.15), p(0.025, D + 0.86), p(-0.025, D + 0.86), alongFront ? [0, 0, way] : [way, 0, 0], dress.post);
    }
  }
}

function drawPorch(S, free, dress, f, { half, depth, D, roof: rise }, detail) {
  const w = half + OVERHANG, front = Math.min(f.room, depth + OVERHANG);
  const roof = { col: dress.roof, layer: dress.roofLayer }, under = (o) => D + rise - ((ROOF_WALL - ROOF_FRONT) * o) / front - SLAB;
  S.box(-half, half, S.low(-half, half, 0, depth) - SUNK, D, 0, depth, dress.step, 'back bottom');
  // the roof: its top, its underside, the board along the front and the two ends
  const top = (s, o) => S.at(s, under(o) + SLAB, o), low = (s, o) => S.at(s, under(o), o);
  S.face(top(-w, 0), top(w, 0), top(w, front), top(-w, front), [0, 1, 0], roof);
  S.face(low(-w, 0), low(w, 0), low(w, front), low(-w, front), [0, -1, 0], dress.post);
  S.face(low(-w, front), low(w, front), top(w, front), top(-w, front), [0, 0, 1], dress.post);
  for (const s of [-1, 1]) S.face(low(s * w, 0), low(s * w, front), top(s * w, front), top(s * w, 0), [s, 0, 0], dress.post);

  const o = depth - 0.12, beam = under(o) - BEAM;
  S.box(-half, half, beam, under(o) + 0.02, o - POST / 2, o + POST / 2, dress.post, 'top');
  const posts = postsFor(half, detail);
  for (const s of posts) S.box(s - POST / 2, s + POST / 2, D, beam, o - POST / 2, o + POST / 2, dress.post, 'top bottom');
  if (detail) {
    const stair = STEPS_W / 2;
    for (let i = 1; i < posts.length; i++) {
      const a = posts[i - 1] + POST / 2, b = posts[i] - POST / 2;
      if (b <= -stair || a >= stair) drawRail(S, dress, D, a, b, o, true);
      else { drawRail(S, dress, D, a, -stair, o, true); drawRail(S, dress, D, stair, b, o, true); }
    }
    for (const s of [-1, 1]) drawRail(S, dress, D, 0.02, o - POST / 2, s * (half - POST / 2), false);
  }
  drawSteps(S, free, dress, D, STEPS_W, depth, f.room, detail);
}

// A small roof over a door that has no porch: it sits between the head of the door frame and the top of the wall.
function drawHood(S, free, dress, f, half, above, top) {
  const out = Math.min(HOOD_D, f.room), w = half + 0.2;
  const y = Math.min(above + 0.28, top - 0.02);
  if (out < 0.3 || y - 0.18 < above || !free(S.plan(-w, w, 0.02, out))) return null;
  const p = (s, o, d = 0) => S.at(s, y - (0.1 * o) / out - d, o);
  S.face(p(-w, 0), p(w, 0), p(w, out), p(-w, out), [0, 1, 0], { col: dress.roof, layer: dress.roofLayer });
  S.face(p(-w, 0, 0.08), p(w, 0, 0.08), p(w, out, 0.08), p(-w, out, 0.08), [0, -1, 0], dress.post);
  S.face(p(-w, out, 0.08), p(w, out, 0.08), p(w, out), p(-w, out), [0, 0, 1], dress.post);
  for (const s of [-1, 1]) S.face(p(s * w, 0, 0.08), p(s * w, out, 0.08), p(s * w, out), p(s * w, 0), [s, 0, 0], dress.post);
  return y;
}

// Where along a wall a door may stand, metres from its middle, best first. A shop's goes toward one end where that
// leaves a window beside it: on a narrow front a door in the middle would take the only one.
function places(rec, dress, f, half) {
  const end = f.len / 2 - half - CORNER;
  if (dress.door.type !== 'shop' || dress.windowType !== 4 || end <= 0) return [0];
  const bay = dress.style[2], count = Math.floor((f.len - 1) / bay);
  const clear = half + (bay - 0.5) / 2 + 0.2; // as the shader judges it (material.js)
  const kept = (s) => Array.from({ length: count }, (_, k) => (k + 0.5 - count / 2) * bay).some((mid) => Math.abs(mid - s) >= clear);
  const ends = hash(`${rec.id}e`) < 0.5 ? [-end, end] : [end, -end];
  return [...ends.filter(kept), 0];
}

// The door as it would stand in this wall, or null when the wall cannot take one. With `onGround` it stands on the ground
// whatever the floor of the building is.
function fitDoor(B, rec, dress, f, heightAt, near, onGround) {
  const type = dress.door.type, size = DOORS[type];
  const w = type === 'garage' ? Math.min(size.w, f.len - 0.6) : size.w, half = w / 2 + size.edge;
  if (2 * half > f.len - 0.05) return null;
  for (const s of places(rec, dress, f, half)) {
    const x = f.x - f.nz * s, z = f.z + f.nx * s;
    const g = s ? { ...f, x, z, ground: heightAt(x + f.nx * 0.3, z + f.nz * 0.3) } : f;
    const S = frame(B, g, heightAt);
    // a wall off centre is a shorter run either side of its door, so nothing that needs the whole wall goes there
    const porch = !onGround && type === 'house' && dress.porch ? porchFor(rec, dress, g, S, near.free) : null;
    // a garage door stands on the ground; every other door is never below the floor of its building unless said so
    const D = porch ? porch.D : type === 'garage' || onGround ? g.ground : Math.max(rec.base, g.ground);
    const top = wallTop(rec, g, -half, half), h = Math.min(size.h, top - D - 0.15);
    if (h < LOWEST_DOOR || !near.free(S.plan(-half, half, 0.02, PROUD))) continue;
    return { f, g, S, porch, D, top, h, w, half, type };
  }
  return null;
}

const stairs = (type, len) => Math.min(type === 'hall' ? HALL_STEPS_W : STEPS_W, len);

// Which wall gets the door and how high it stands there. A door over the ground needs steps up to it: a wall with no
// room for one passes it on to the next. A shop's or hall's door far over the ground stands on the ground, unless another
// wall on a road is nearly level with the floor.
function chooseDoor(B, rec, dress, fronts, heightAt, near, detail) {
  const fits = fronts.map((f) => fitDoor(B, rec, dress, f, heightAt, near, false)).filter(Boolean);
  const reached = (c) => c.porch || c.type === 'garage' || c.D - c.g.ground <= LEVEL
    || stepRoom(c.S, near.free, stairs(c.type, c.g.len), 0, c.g.room, detail) > 0;
  const tooHigh = (c) => (c.type === 'shop' || c.type === 'hall') && c.D - c.g.ground > TOO_HIGH;
  const [first] = fits;
  if (first && !tooHigh(first) && reached(first)) return first;
  const level = (c) => c.g.road && Math.abs(c.g.ground - rec.base) <= NEARLY;
  const other = fits.find((c) => !tooHigh(c) && reached(c) && (!first || !tooHigh(first) || level(c)));
  if (other) return other;
  // on the ground, in the wall that would have had it, or in the first that can
  for (const f of first ? [first.f, ...fronts] : fronts) {
    const c = fitDoor(B, rec, dress, f, heightAt, near, true);
    if (c) return c;
  }
  return null;
}

// The door with whatever leads up to it. Gives { door, front }, or null.
function addDoor(B, rec, dress, fronts, heightAt, near, detail) {
  if (!dress.door) return null;
  const c = chooseDoor(B, rec, dress, fronts, heightAt, near, detail);
  if (!c) return null;
  const { g: f, S, porch, D, top, h, w, half, type } = c, house = type === 'house';
  const head = Math.min(type === 'hall' ? DOORS[type].edge : 0.14, top - D - h - 0.02);
  drawDoor(S, dress, type, w, h, head, D);
  let high = D + h + head;
  if (porch) drawPorch(S, near.free, dress, f, porch, detail);
  else if (type !== 'garage') {
    const width = stairs(type, f.len);
    if (D - f.ground > LEVEL) drawSteps(S, near.free, dress, D, width, 0, f.room, detail);
    else if (house && f.room >= TREAD && near.free(S.plan(-width / 2, width / 2, 0.02, TREAD))) {
      // on level ground a house still has its doorstep
      const low = S.low(-width / 2, width / 2, 0, TREAD);
      S.box(-width / 2, width / 2, low - SUNK, Math.max(D, f.ground + 0.06), 0, TREAD, dress.step, 'back bottom');
    }
    // where the ground falls away across a door that stands on it, a sill keeps it from hanging
    const low = S.low(-half, half, 0, PROUD);
    if (!house && D - f.ground <= LEVEL && D - low > 0.05 && near.free(S.plan(-half, half, 0.02, PROUD))) {
      S.box(-half, half, low - SUNK, D, 0, PROUD, dress.step, 'back bottom');
    }
    if (house && dress.porch) {
      const under = wallTop(rec, f, -half - 0.2, half + 0.2, dress.eave);
      high = Math.max(high, drawHood(S, near.free, dress, f, half, high, under) ?? high);
    }
  }
  // no window is drawn where the door or its hood is: low and high say how much of the wall that is, from the floor
  return { door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz, half, low: D - rec.base, high: high - rec.base }, front: c.f };
}

// True when the stretch from (x0, z0) to (x1, z1) lies on one of the pieces of wall that a hand-made front tops itself.
const lies = (skip, x0, z0, x1, z1) => skip.some(({ lx, lz, nx, nz, len }) => [[x0, z0], [x1, z1]].every(([x, z]) => {
  const s = (x - lx) * nz - (z - lz) * nx;
  return Math.abs((x - lx) * nx + (z - lz) * nz) < 0.15 && s > -0.2 && s < len + 0.2;
}));

// -- eaves ----------------------------------------------------------------------------------

// The height of a pitched face's plane, also outside the face.
function planeY({ xz, y, normal: [nx, ny, nz] }, x, z) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < y.length; i++) { cx += xz[2 * i] / y.length; cy += y[i] / y.length; cz += xz[2 * i + 1] / y.length; }
  return cy - (nx * (x - cx) + nz * (z - cz)) / ny;
}

// The roof carried out past the walls of every pitched face, mitred at the corners, with a board along its edge.
function addEaves(B, rec, dress, near, detail, skip) {
  const { roof } = rec, lift = hash(rec.id) * 0.05; // the roof is drawn that much higher (buildings.js)
  const top = { col: dress.roof, layer: dress.roofLayer }, trim = { col: dress.trim, layer: dress.trimLayer };
  for (const loop of roof.loops) {
    const n = loop.y.length, xz = loop.xz, out = inset(xz, -dress.eave);
    const planes = loop.face.map((i) => roof.faces[i]);
    // the height of the outer corner k as edge i sees it, shared with the pitched edge on its other side
    const height = (i, k) => {
      const other = (k === i ? i + n - 1 : i + 1) % n, x = out[2 * k], z = out[2 * k + 1];
      const own = planeY(planes[i], x, z);
      if (planes[other].flat) return own;
      const beside = planeY(planes[other], x, z);
      return Math.abs(beside - own) < 0.5 ? (own + beside) / 2 : own;
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (planes[i].flat || lies(skip, xz[2 * i], xz[2 * i + 1], xz[2 * j], xz[2 * j + 1])) continue;
      const ax = xz[2 * i], az = xz[2 * i + 1], bx = xz[2 * j], bz = xz[2 * j + 1];
      const cx = out[2 * i], cz = out[2 * i + 1], dx = out[2 * j], dz = out[2 * j + 1];
      const L = Math.hypot(bx - ax, bz - az);
      // a short jog can turn the outer edge backwards
      if (L < 0.15 || (dx - cx) * (bx - ax) + (dz - cz) * (bz - az) <= 0) continue;
      if (![[cx, cz], [(cx + dx) / 2, (cz + dz) / 2], [dx, dz]].every(([x, z]) => near.open(x, z))) continue;
      const p = [ax, loop.y[i][0] + lift, az], q = [bx, loop.y[i][1] + lift, bz];
      const r = [dx, height(i, j) + lift, dz], s = [cx, height(i, i) + lift, cz];
      const down = (v) => [v[0], v[1] - SLAB, v[2]], away = [(bz - az) / L, 0, -(bx - ax) / L];
      face(B, p, q, r, s, [0, 1, 0], top);
      face(B, s, r, down(r), down(s), away, trim);
      if (detail) face(B, down(p), down(q), down(r), down(s), [0, -1, 0], trim);
    }
  }
}

// -- copings and cornices -------------------------------------------------------------------

// Along the parapet tops that were really drawn: a sloped coping, and under it on a bracket cornice a band, with small
// blocks under the band on the front wall.
function addCornice(B, dress, front, near, detail, skip) {
  const trim = { col: dress.trim, layer: dress.trimLayer };
  const edges = B.parapetEdges.map((e) => {
    const L = Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
    return { ...e, L, n: [(e.z1 - e.z0) / L, -(e.x1 - e.x0) / L] };
  }).filter((e) => e.L >= 0.05 && !lies(skip, e.x0, e.z0, e.x1, e.z1));
  const key = (x, z, y) => `${x.toFixed(2)},${z.toFixed(2)},${y.toFixed(2)}`;
  const starts = new Map(edges.map((e) => [key(e.x0, e.z0, e.y), e])), ends = new Map(edges.map((e) => [key(e.x1, e.z1, e.y), e]));
  // how far a corner moves for one metre out, so that two stretches meet in one point
  const mitre = (a, b) => {
    const d = b ? 1 + a[0] * b[0] + a[1] * b[1] : 0;
    return d > 0.4 ? [(a[0] + b[0]) / d, (a[1] + b[1]) / d] : a;
  };
  let blocks = 0;
  for (const e of edges) {
    const { x0, z0, x1, z1, y, n } = e;
    const m0 = mitre(n, ends.get(key(x0, z0, y))?.n), m1 = mitre(n, starts.get(key(x1, z1, y))?.n);
    const a = (o, h) => [x0 + m0[0] * o, h, z0 + m0[1] * o], b = (o, h) => [x1 + m1[0] * o, h, z1 + m1[1] * o];
    const away = [n[0], 0, n[1]], deep = dress.cornice === 'bracket' ? BAND : COPING_OUT;
    if (!near.ground([[x0, z0], [x1, z1], [b(deep, y)[0], b(deep, y)[2]], [a(deep, y)[0], a(deep, y)[2]]])) continue;
    face(B, a(COPING_OUT, y), b(COPING_OUT, y), b(COPING_OUT, y + COPING_H), a(COPING_OUT, y + COPING_H), away, trim);
    face(B, a(COPING_OUT, y + COPING_H), b(COPING_OUT, y + COPING_H), b(-COPING_IN, y + 0.01), a(-COPING_IN, y + 0.01), [0, 1, 0], trim);
    face(B, a(0, y), b(0, y), b(COPING_OUT, y), a(COPING_OUT, y), [0, -1, 0], trim);
    if (dress.cornice !== 'bracket') continue;
    face(B, a(BAND, y - BAND), b(BAND, y - BAND), b(BAND, y), a(BAND, y), away, trim);
    face(B, a(0, y), b(0, y), b(BAND, y), a(BAND, y), [0, 1, 0], trim);
    face(B, a(0, y - BAND), b(0, y - BAND), b(BAND, y - BAND), a(BAND, y - BAND), [0, -1, 0], trim);

    if (!detail || !front || n[0] * front.nx + n[1] * front.nz < 0.99) continue;
    if (Math.abs((x0 - front.x) * front.nx + (z0 - front.z) * front.nz) > 0.1) continue;
    // one rhythm along the whole wall, however many stretches its parapet is drawn in
    const S = frame(B, front, () => 0), gap = Math.max(0.6, front.len / MOST_BLOCKS), along = (x, z) => (x - front.x) * -front.nz + (z - front.z) * front.nx;
    const from = along(x0, z0), to = along(x1, z1);
    for (let s = -front.len / 2 + gap / 2; s < front.len / 2 && blocks < MOST_BLOCKS; s += gap) {
      if (s - BLOCK_W / 2 < from || s + BLOCK_W / 2 > to) continue;
      S.box(s - BLOCK_W / 2, s + BLOCK_W / 2, y - BAND - BLOCK_H, y - BAND, 0, BLOCK_OUT, trim, 'back top');
      blocks++;
    }
  }
}

// -- chimney --------------------------------------------------------------------------------

// Near the highest point of the roof, a little way in from it.
function addChimney(B, rec, dress, front) {
  const { roof } = rec;
  let high = null;
  for (const f of roof.faces) {
    if (f.flat) continue;
    f.y.forEach((y, i) => { if (!high || y > high[1]) high = [f.xz[2 * i], y, f.xz[2 * i + 1]]; });
  }
  if (!high) return;
  const [cx, cz] = ringCentroid(rec.rings[0]);
  // square to the front wall, or to the first side of the outline
  const r = rec.rings[0], L = Math.hypot(r[2] - r[0], r[3] - r[1]) || 1;
  const [tx, tz] = front ? [-front.nz, front.nx] : [(r[2] - r[0]) / L, (r[3] - r[1]) / L];
  const w = CHIMNEY_W / 2, d = CHIMNEY_D / 2;
  // all four corners have to stand over roof that is not much lower than under the middle, or part of it would hang past
  // a step or an edge of the roof: a few tries further in, then none
  for (const in_ of [0.12, 0.24, 0.36, 0.48]) {
    const x = high[0] + (cx - high[0]) * in_, z = high[2] + (cz - high[2]) * in_;
    const under = roofHeightAt(roof, x, z);
    if (under === null) continue;
    const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([s, o]) => roofHeightAt(roof, x + tx * s - tz * o, z + tz * s + tx * o));
    if (corners.some((y) => y === null || y < under - 0.5)) continue;
    const lift = hash(rec.id) * 0.05, foot = Math.min(under - 0.4, ...corners.map((y) => y - 0.1)) + lift;
    B.box([x - tx * w + tz * d, foot, z - tz * w - tx * d], [tx * CHIMNEY_W, 0, tz * CHIMNEY_W], [0, high[1] + 0.9 + lift - foot, 0],
      [-tz * CHIMNEY_D, 0, tx * CHIMNEY_D], dress.chimney.col, dress.chimney.layer, 'bottom');
    return;
  }
}

// -- the building ---------------------------------------------------------------------------

// Everything of one building that is not wall or roof. front is what frontOf gave, records the footprints round it,
// plain the rings of ground kept plain, detail 0 or 1. Call it after addBuilding: the cornice follows B.parapetEdges.
// skip: pieces of wall (frontLine) that get no eave or coping here.
// Gives the door that was placed, { x, z, nx, nz, half, low, high } (low and high from the floor), or null.
export function addParts(B, rec, dress, front, { heightAt, records, plain, detail, skip = [] }) {
  const near = obstacles(rec, records, plain);
  const fronts = front ? [front, ...(front.others ?? [])] : [];
  const placed = addDoor(B, rec, dress, fronts, heightAt, near, detail);
  if (rec.roof && dress.eave > 0) addEaves(B, rec, dress, near, detail, skip);
  // the blocks of a bracket cornice go on the wall with the door
  const main = placed ? placed.front : front;
  if (dress.cornice) addCornice(B, dress, main, near, detail, skip);
  if (rec.roof && dress.chimney) addChimney(B, rec, dress, main);
  return placed?.door ?? null;
}
