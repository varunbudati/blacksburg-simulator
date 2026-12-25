// parking.js: where parked cars stand in a tile, from what the tile holds, and where the player's car is left out of the
// lanes. Pure: no DOM, no three.js. Seeded by place, so a tile looks the same every time. A car is kept only where its
// whole outline is free.
//
// - On streets, the record's parking stretches: parallel, 6 m apart, in the middle of the parking lane, only where the
//   paving is in fact widened for one, along the traffic.
// - In car parks with aisles, at right angles on both sides of the aisles, 2.7 m apart.
// - In car parks without, rows along the longest side: two bays back to back and a 7 m lane. Shallower than 15 m: one
//   row, and along the side if under 4.5 m deep.
import { sample, offsetPoint, laneOffset, CLASSES, FLAG, MARK } from './road.js';
import { trunksOf } from './trunks.js';
import { pointInRings, pointInRing, simplifyDP } from './poly.js';
import { tileOrigin, TILE_SIZE, CLIP_MARGIN } from './tilegrid.js';

// The shapes, in the order of `kind`. Metres.
export const PARKED = {
  sedan: { length: 4.4, width: 1.8, height: 1.45, wheelbase: 2.6 },
  wagon: { length: 4.5, width: 1.84, height: 1.66, wheelbase: 2.65 },
  pickup: { length: 5.3, width: 2.0, height: 1.86, wheelbase: 3.4 },
  van: { length: 5.05, width: 1.98, height: 2.1, wheelbase: 3.05 },
};
export const KINDS = Object.keys(PARKED);
const KIND_SHARE = [0.42, 0.3, 0.18, 0.1];
// how often each of the style's `parkedPaint` colours is seen: white, grey, black, silver, blue, red
const COLOUR_SHARE = [0.25, 0.22, 0.18, 0.18, 0.1, 0.07];
export const ALLOWED = {
  colours: COLOUR_SHARE.length,
  taken: 0.65,       // of the bays
  tileCap: 120,      // cars a tile may have
  plain: 50,         // m: no car this near the plain ground
  noDrive: 25,       // m: or this near a no-drive ring
  keep: 4,           // m round a kept point (an arrival, the player's own cars)
};

// `mirror` is how far a mirror reaches past the body: as much of a car may hang over a walk or the paved edge, and no more.
const STREET = { pitch: 6, in: 1.1, widened: 1.9, crossing: 4.5 };
// m, from the middle of a bay on to the middle of what is painted ahead of it, on the driver's side: nobody parks just
// before a crosswalk, and further back before a stop or give way bar, so that the sign is seen
const BEFORE = { walk: 10, bar: 24 };
const MIRROR = 0.12, SAMPLE = 0.4; // m, and the spacing of the points of a car's body that are tried on the road surfaces
// Each car keeps this far inside its tile, so that two of neighbouring tiles never stand in each other, whatever the
// other tile holds; in a car park further, clear of the next tile's trees.
const EDGE = { street: 0.15, lot: 0.6 };
const BAY = { pitch: 2.7, out: 2.8, first: 2.9, module: 18, second: 15.5, third: 21 };
const AISLE = CLASSES.indexOf('aisle');
const SERVICE = CLASSES.indexOf('service'); // from this class on no traffic drives
const WALKED = new Set(['walk', 'steps', 'mall', 'stream']);
const CELL = 8;

// 0..1 from a place and a salt.
function hash(x, z, salt) {
  let h = Math.imul(Math.round(x * 10), 374761393) + Math.imul(Math.round(z * 10), 668265263) + Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function choose(share, roll) {
  let i = 0;
  for (let sum = share[0]; i + 1 < share.length && roll >= sum; sum += share[++i]);
  return i;
}

// ---- the outline of a car: { x, z, fx, fz, l, w } with the half length and half width -----------------------------

export const outline = (x, z, yaw, kind) => {
  const k = PARKED[KINDS[kind]];
  return { x, z, fx: Math.sin(yaw), fz: -Math.cos(yaw), l: k.length / 2, w: k.width / 2 };
};
const along = (o, x, z) => (x - o.x) * o.fx + (z - o.z) * o.fz;
const across = (o, x, z) => (z - o.z) * o.fx - (x - o.x) * o.fz;
const reachX = (o) => Math.abs(o.fx) * o.l + Math.abs(o.fz) * o.w;
const reachZ = (o) => Math.abs(o.fz) * o.l + Math.abs(o.fx) * o.w;
// a mesh of points over the body, without what a mirror may hang over
function body(o) {
  const l = o.l - MIRROR, w = o.w - MIRROR, m = Math.ceil((2 * l) / SAMPLE), n = Math.ceil((2 * w) / SAMPLE), out = [];
  for (let i = 0; i <= m; i++) {
    const u = -l + (2 * l * i) / m;
    for (let j = 0; j <= n; j++) {
      const v = -w + (2 * w * j) / n;
      out.push([o.x + o.fx * u - o.fz * v, o.z + o.fz * u + o.fx * v]);
    }
  }
  return out;
}
// the four corners and the middle
const points = (o) => [[0, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [o.x + o.fx * o.l * a - o.fz * o.w * b, o.z + o.fz * o.l * a + o.fx * o.w * b]);

// Whether the segment comes within `grow` of the outline.
function meets(o, ax, az, bx, bz, grow) {
  const u = along(o, ax, az), v = across(o, ax, az), du = along(o, bx, bz) - u, dv = across(o, bx, bz) - v;
  let t0 = 0, t1 = 1;
  for (const [p, d, m] of [[u, du, o.l + grow], [v, dv, o.w + grow]]) {
    if (Math.abs(d) < 1e-9) { if (p < -m || p > m) return false; continue; }
    const a = (-m - p) / d, b = (m - p) / d;
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return false;
  }
  return true;
}
export const distanceTo = (o, x, z) => Math.hypot(Math.max(Math.abs(along(o, x, z)) - o.l, 0), Math.max(Math.abs(across(o, x, z)) - o.w, 0));

// Whether two outlines are nearer than `gap`: separating axes.
export function collide(a, b, gap) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [ax, az] of [[a.fx, a.fz], [-a.fz, a.fx], [b.fx, b.fz], [-b.fz, b.fx]]) {
    const ra = Math.abs(a.fx * ax + a.fz * az) * a.l + Math.abs(a.fx * az - a.fz * ax) * a.w;
    const rb = Math.abs(b.fx * ax + b.fz * az) * b.l + Math.abs(b.fx * az - b.fz * ax) * b.w;
    if (Math.abs(dx * ax + dz * az) > ra + rb + gap) return false;
  }
  return true;
}

// Things filed by the 8 m cells their box reaches; near(o) gives those by an outline, some of them twice.
function grid() {
  const cells = new Map(), found = [];
  const each = (x0, z0, x1, z1, fn) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) fn(i * 100003 + j);
  };
  return {
    add(item, x0, z0, x1, z1) {
      each(x0, z0, x1, z1, (k) => { const list = cells.get(k); if (list) list.push(item); else cells.set(k, [item]); });
    },
    near(o) {
      found.length = 0;
      each(o.x - reachX(o), o.z - reachZ(o), o.x + reachX(o), o.z + reachZ(o), (k) => { for (const item of cells.get(k) ?? []) found.push(item); });
      return found;
    },
  };
}

const boxOf = (rings) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of rings) for (let i = 0; i < f.length; i += 2) {
    b[0] = Math.min(b[0], f[i]); b[1] = Math.min(b[1], f[i + 1]); b[2] = Math.max(b[2], f[i]); b[3] = Math.max(b[3], f[i + 1]);
  }
  return b;
};
const shape = (rings) => ({ rings, box: boxOf(rings) });
const byBox = (s, o) => o.x + reachX(o) >= s.box[0] && o.x - reachX(o) <= s.box[2] && o.z + reachZ(o) >= s.box[1] && o.z - reachZ(o) <= s.box[3];
const crossed = (rings, o, grow) => {
  for (const f of rings) for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if (meets(o, f[j], f[j + 1], f[i], f[i + 1], grow)) return true;
  return false;
};
// a part of the outline is in the shape, or its edge runs through the outline
const touches = (s, o) => byBox(s, o) && (crossed(s.rings, o, 0) || points(o).some(([x, z]) => pointInRings(s.rings, x, z)));
const holds = (s, o) => byBox(s, o) && points(o).every(([x, z]) => pointInRings(s.rings, x, z)) && !crossed(s.rings, o, -0.02);

function ringDistance(ring, x, z) {
  if (pointInRing(ring, x, z)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(Math.max(((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / l2, 0), 1) : 0;
    best = Math.min(best, Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t));
  }
  return best;
}

// ---- the lanes ---------------------------------------------------------------------------------------------------------

const LANE = { level: 2.5, bay: 2.25 }; // m: a lane further off in height is another's; from its middle to a street bay's
const isCrossing = (m) => m[1] === MARK.LADDER || m[1] === MARK.LINES || m[1] === MARK.BRICK;
const isBar = (m) => m[1] === MARK.STOP || m[1] === MARK.GIVE;

// The metres from (x, z) to the middle of the nearest lane that cars drive, of the lanes of `edges` near height y.
export function fromLanes(edges, x, z, y) {
  let best = Infinity;
  for (const e of edges) {
    if (e.cls >= SERVICE) continue;
    const l = e.line;
    for (let i = 0; i + 1 < l.n; i++) {
      const ax = l.x[i], az = l.z[i], dx = l.x[i + 1] - ax, dz = l.z[i + 1] - az, long = Math.sqrt(dx * dx + dz * dz);
      if (!(long > 0) || Math.abs(l.y[i] - y) > LANE.level) continue;
      const u = ((x - ax) * dx + (z - az) * dz) / long, off = (dx * (z - az) - dz * (x - ax)) / long;
      const past = Math.max(-u, u - long, 0);
      if (past >= best || Math.abs(off) - e.nom >= best) continue;
      for (let dir = 0; dir < 2; dir++) {
        for (let k = 0; k < e.lanes[dir]; k++) best = Math.min(best, Math.hypot(past, off - laneOffset(e, k, dir ? -1 : 1)));
      }
    }
  }
  return best;
}

// ---- where a car is left ---------------------------------------------------------------------------------------------

// near: m within which a parking stretch or a car park is taken before the side of a road; step: between the places
// tried; end: from an edge's ends, where the ways through a crossing leave the lanes; clear: from a lane's middle to a
// circle's edge: more than half the widest car of the traffic, or that car stops behind it for good
const KERB_SPOT = { near: 60, step: 3, end: 12, clear: 1.25 };

// Where an empty car of this size ({ length, width, radius, offsets }) is left, out of every lane: { x, y, z, yaw } or
// null. In a parking stretch or a car park near (x, z), else beside a road within `far`. edges: decoded road edges;
// cover(x, z), height(x, z): the store's; yaw: the way a car in a car park faces; free(x, z, yaw, y): whether it can
// stand there.
export function kerbSpot({ edges, cover, height }, size, x, z, yaw, far, free) {
  const { length, width, radius, offsets } = size;
  const roads = edges.filter((e) => e.cls < SERVICE && !(e.flags & FLAG.BRIDGE) && e.line.n > 1), q = {};
  const outOfLanes = (c) => offsets.every((a) => fromLanes(edges, c.x + Math.sin(c.yaw) * a, c.z - Math.cos(c.yaw) * a, c.y) > KERB_SPOT.clear + radius);
  let list = [];
  const add = (px, pz, facing, py, most) => {
    const d = Math.hypot(px - x, pz - z);
    if (d <= most) list.push({ x: px, y: py, z: pz, yaw: facing, d });
  };
  const nearest = () => list.sort((a, b) => a.d - b.d).find((c) => outOfLanes(c) && free(c.x, c.z, c.yaw, c.y));
  // along the line at s, `off` metres right of it, headed the way dir goes
  const beside = (s, off, dir, most) => {
    const [px, pz] = offsetPoint(q, off);
    add(px, pz, Math.atan2(q.tx * dir, -q.tz * dir), q.y, most);
  };

  const near = Math.min(KERB_SPOT.near, far);
  for (const e of roads) {
    const crossings = (e.marks ?? []).filter(isCrossing);
    for (const [a, b, side] of e.parking ?? []) {
      for (let s = a + length / 2; s <= b - length / 2; s += KERB_SPOT.step / 2) {
        if (crossings.some((m) => Math.abs(m[0] - s) < STREET.crossing)) continue;
        sample(e.line, s, q);
        const half = side > 0 ? q.hr : q.hl, off = Math.max(half - STREET.in, e.nom + width / 2 + 0.02);
        if (half < e.nom + STREET.widened || off + width / 2 > half + MIRROR) continue;
        beside(s, side * off, side > 0 || e.flags & FLAG.ONEWAY ? 1 : -1, near);
      }
    }
  }
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  const corners = [[0, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (let i = -near; i <= near; i += KERB_SPOT.step) {
    for (let j = -near; j <= near; j += KERB_SPOT.step) {
      const px = x + i, pz = z + j;
      if (corners.every(([u, v]) => cover(px + (fx * u * length) / 2 - (fz * v * width) / 2, pz + (fz * u * length) / 2 + (fx * v * width) / 2) === 'parking')) add(px, pz, yaw, height(px, pz), near);
    }
  }
  const parked = nearest();
  if (parked) return { x: parked.x, y: parked.y, z: parked.z, yaw: parked.yaw };

  list = [];
  for (const e of roads) {
    const from = Math.max(e.line.s[0], (e.ends?.[0] ?? -Infinity) + KERB_SPOT.end), to = Math.min(e.line.s[e.line.n - 1], (e.ends?.[1] ?? Infinity) - KERB_SPOT.end);
    for (let s = from; s <= to; s += KERB_SPOT.step) {
      sample(e.line, s, q);
      for (const dir of [1, -1]) {
        const lanes = e.lanes[dir > 0 ? 0 : 1];
        if (!lanes) continue;
        // past the outer lane, and past what the paving is widened by, where the painted lanes lie further out
        const out = Math.max((dir > 0 ? q.hr : q.hl) - e.nom, 0) + KERB_SPOT.clear + radius + 0.05;
        beside(s, laneOffset(e, lanes - 1, dir) + dir * out, dir, far);
      }
    }
  }
  const found = nearest();
  return found ? { x: found.x, y: found.y, z: found.z, yaw: found.yaw } : null;
}

// ---- what is in the way ----------------------------------------------------------------------------------------------

function* obstacles(data, areas) {
  const { tx, tz, json } = data, [ox, oz] = tileOrigin(tx, tz);
  const world = (r) => r.map((v, i) => (i % 2 ? oz : ox) + v / 10);
  const lines = grid(), trunks = grid(), cars = grid();
  const line = (ax, az, bx, bz, half, edge = null) =>
    lines.add({ ax, az, bx, bz, half, edge }, Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half);

  // walls, and of the rails under decks those that stand on the ground (piers and shores)
  for (const set of [data.walls ?? [], ...(data.ranged ?? []).filter((r) => r.y0 === -Infinity).map((r) => r.walls)]) {
    for (let i = 0; i + 3 < set.length; i += 4) line(set[i], set[i + 1], set[i + 2], set[i + 3], 0.3);
  }
  yield;
  for (const p of json?.p ?? []) {
    if (!WALKED.has(p.k)) continue;
    const q = world(p.pts);
    for (let i = 2; i + 1 < q.length; i += 2) line(q[i - 2], q[i - 1], q[i], q[i + 1], (p.w ?? 1.8) / 2);
  }
  for (const e of data.roads?.edges ?? []) {
    const l = e.line;
    for (let i = 0; i + 1 < l.n; i++) line(l.x[i], l.z[i], l.x[i + 1], l.z[i + 1], Math.max(l.hl[i], l.hr[i], l.hl[i + 1], l.hr[i + 1]), e);
  }

  yield;
  const t = json?.t ?? [], circles = trunksOf(json, tx, tz);
  for (let k = 0; k < circles.length; k += 3) {
    const h = t[(k / 3) * 4 + 2], conifer = t[(k / 3) * 4 + 3] === 1;
    // a low crown is in the way as far as it spreads
    const crown = conifer ? (h < 10.5 ? 0.22 * h : 0) : h < 4.7 ? 0.28 * h : 0;
    const x = circles[k], z = circles[k + 1], r = Math.max(circles[k + 2] + 0.2, crown);
    trunks.add({ x, z, r }, x - r, z - r, x + r, z + r);
  }

  // ground that is something else, floors of landmarks, buildings and junctions
  yield;
  const solid = grid();
  const fill = (rings) => { const s = shape(rings); solid.add(s, ...s.box); };
  for (const a of json?.a ?? []) if (a.k === 'water' || a.k === 'paving' || a.k === 'pitch') fill(a.r.map(world));
  for (const floor of data.surfaces ?? []) fill([floor.ring]);
  for (const record of data.records ?? []) fill((record.solid || record).rings);
  for (const p of data.roads?.polys ?? []) fill([p.p]);
  const kept = [...(areas.plain ?? []).map((ring) => [ring, ALLOWED.plain]), ...(areas.noDrive ?? []).map((ring) => [ring, ALLOWED.noDrive])]
    .map(([ring, m]) => ({ ring, m, box: boxOf([ring]) }));

  // `own` is the road the car is parked on, or null off the roads
  const free = (o, own) => {
    for (const k of kept) {
      if (o.x < k.box[0] - k.m || o.x > k.box[2] + k.m || o.z < k.box[1] - k.m || o.z > k.box[3] + k.m) continue;
      if (ringDistance(k.ring, o.x, o.z) < k.m) return false;
    }
    for (const [x, z] of areas.keep ?? []) if (distanceTo(o, x, z) < ALLOWED.keep) return false;
    for (const c of cars.near(o)) if (collide(o, c, 0.25)) return false;
    for (const s of lines.near(o)) {
      // of its own road a car keeps out of the travel lanes; of everything else, off all of it
      if (meets(o, s.ax, s.az, s.bx, s.bz, s.edge && s.edge === own ? own.nom - 0.005 : s.half)) return false;
    }
    for (const c of trunks.near(o)) if (distanceTo(o, c.x, c.z) < c.r) return false;
    for (const s of solid.near(o)) if (touches(s, o)) return false;
    if (data.roadSurface) {
      for (const [x, z] of body(o)) {
        const kind = data.roadSurface.at(x, z)?.kind;
        if (own ? kind !== 'road' : kind && kind !== 'skirt') return false;
      }
    }
    return true;
  };
  return { free, add: (o) => cars.add(o, o.x - reachX(o), o.z - reachZ(o), o.x + reachX(o), o.z + reachZ(o)), world };
}

// ---- the bays ---------------------------------------------------------------------------------------------------------

// The same as bays(), in pieces: yields now and then and returns the list.
export function* parkingBays(data, areas, { cap = ALLOWED.tileCap, taken = ALLOWED.taken } = {}) {
  const { tx, tz, json } = data, [ox, oz] = tileOrigin(tx, tz);
  const O = yield* obstacles(data, areas), out = [];
  let tried = 0;
  const inTile = (o, m) => o.x - reachX(o) > ox + m && o.x + reachX(o) < ox + TILE_SIZE - m && o.z - reachZ(o) > oz + m && o.z + reachZ(o) < oz + TILE_SIZE - m;
  // a car in the bay at (x, z), if the bay is taken and free; `place`, when given, says where in it a car of its width goes
  const put = (x, z, yaw, own, inside, place) => {
    if (hash(x, z, 11) >= taken) return;
    const kind = choose(KIND_SHARE, hash(x, z, 12));
    if (place) {
      const at = place(PARKED[KINDS[kind]].width);
      if (!at) return;
      [x, z] = at;
    }
    const o = outline(x, z, yaw, kind);
    if ((inside && !inside(o)) || !O.free(o, own)) return;
    O.add(o);
    out.push({ x, z, yaw, kind, colour: choose(COLOUR_SHARE, hash(x, z, 13)) });
  };
  yield;

  // along the streets
  for (const e of data.roads?.edges ?? []) {
    if (!e.parking?.length || e.flags & FLAG.BRIDGE) continue;
    const crossings = (e.marks ?? []).filter(isCrossing), bars = (e.marks ?? []).filter(isBar);
    for (const [a, b, side] of e.parking) {
      // the way the cars here are headed, and whether they stand on the right of it, where the signs are
      const forward = side > 0 || e.flags & FLAG.ONEWAY ? 1 : -1, right = side * forward > 0;
      const before = (s) => right && (crossings.some((m) => (m[0] - s) * forward > 0 && (m[0] - s) * forward < BEFORE.walk)
        || bars.some((m) => (!m[2] || m[2] === forward) && (m[0] - s) * forward > 0 && (m[0] - s) * forward < BEFORE.bar));
      const reach = STREET.pitch / 2 - 0.3;
      for (let k = Math.max(0, Math.ceil((a + reach - STREET.pitch / 2) / STREET.pitch)); ; k++) {
        const s = k * STREET.pitch + STREET.pitch / 2;
        if (s + reach > b) break;
        if (++tried % 8 === 0) yield;
        if (s < e.o[0] || s >= e.o[1] || crossings.some((m) => Math.abs(m[0] - s) < STREET.crossing) || before(s)) continue;
        const wide = (at) => { const q = sample(e.line, at); return (side > 0 ? q.hr : q.hl) >= e.nom + STREET.widened; };
        if (!wide(s - reach) || !wide(s) || !wide(s + reach)) continue;
        const q = sample(e.line, s), half = side > 0 ? q.hr : q.hl, [x, z] = offsetPoint(q, side * (half - STREET.in));
        // in the middle of the parking lane, or further out so as not to reach into the travel lane
        const lane = (width) => {
          const off = Math.max(half - STREET.in, e.nom + width / 2 + 0.02);
          return off + width / 2 > half + MIRROR ? null : offsetPoint(q, side * off);
        };
        // and never by the middle of a lane, its own road's or another's: a narrow road's lanes leave less room
        const clear = (o) => inTile(o, EDGE.street) && fromLanes(data.roads.edges, o.x, o.z, q.y) >= LANE.bay;
        put(x, z, Math.atan2(q.tx * forward, -q.tz * forward), e, clear, lane);
      }
    }
  }

  const lots = (json?.a ?? []).filter((a) => a.k === 'parking').map((a) => ({ ...shape(a.r.map(O.world)), local: a.r[0] }));

  // beside the aisles
  const aisled = new Set();
  const aisles = (data.roads?.edges ?? []).filter((e) => e.cls === AISLE);
  for (const e of aisles) {
    yield;
    const from = e.line.s[0], to = e.line.s[e.line.n - 1];
    for (let s = from; s <= to; s += 2) {
      const q = sample(e.line, s);
      for (const lot of lots) if (!aisled.has(lot) && pointInRings(lot.rings, q.x, q.z)) aisled.add(lot);
    }
    for (let k = Math.floor(e.o[0] / BAY.pitch); ; k++) {
      const s = (k + 0.5) * BAY.pitch;
      if (s >= e.o[1]) break;
      if (s < e.o[0]) continue;
      const q = sample(e.line, s);
      for (const side of [-1, 1]) {
        if (++tried % 8 === 0) yield;
        const [x, z] = offsetPoint(q, side * ((side > 0 ? q.hr : q.hl) + BAY.out));
        const nose = hash(x, z, 14) < 0.5 ? 1 : -1; // headed in, or backed in
        put(x, z, Math.atan2(-q.tz * side * nose, -q.tx * side * nose), null, (o) => inTile(o, EDGE.lot) && lots.some((lot) => holds(lot, o)));
      }
    }
  }

  // rows in the car parks that have none
  for (const lot of lots) {
    if (aisled.has(lot)) continue;
    const ring = lot.rings[0], side = longestSide(lot);
    if (!side) continue;
    const [ax, az, dx, dz] = side;
    let nx = -dz, nz = dx;
    const mx = ax + dx * side[4] / 2, mz = az + dz * side[4] / 2;
    if (!pointInRings(lot.rings, mx + nx * 0.5, mz + nz * 0.5)) { nx = -nx; nz = -nz; }
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const u = (ring[i] - ax) * dx + (ring[i + 1] - az) * dz, v = (ring[i] - ax) * nx + (ring[i + 1] - az) * nz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const depth = v1 - v0, flat = depth < 4.5;
    const rows = flat ? [depth / 2] : [BAY.first];
    if (depth > 15) for (let v = 0; v < depth; v += BAY.module) rows.push(v + BAY.second, v + BAY.third);
    const pitch = flat ? STREET.pitch : BAY.pitch;
    for (const v of rows) {
      if (!flat && v > depth - 2.6) continue;
      for (let u = u0 + 0.4 + pitch / 2; u < u1; u += pitch) {
        if (++tried % 8 === 0) yield;
        const x = ax + dx * u + nx * (v0 + v), z = az + dz * u + nz * (v0 + v);
        const nose = hash(x, z, 14) < 0.5 ? 1 : -1;
        const fx = flat ? dx : nx, fz = flat ? dz : nz;
        put(x, z, Math.atan2(fx * nose, -fz * nose), null, (o) => inTile(o, EDGE.lot) && holds(lot, o));
      }
    }
    yield;
  }

  if (out.length <= cap) return out;
  // over the cap, the ones left out are spread over the tile
  const order = out.map((c) => hash(c.x, c.z, 15));
  const limit = [...order].sort((a, b) => a - b)[cap];
  return out.filter((c, i) => order[i] < limit);
}

// The longest straight side of a car park that the tile's clipping did not make: [x, z, unit x, unit z, length].
function longestSide(lot) {
  const ring = simplifyDP(lot.rings[0], 0.5, true);
  const lo = -CLIP_MARGIN * 10, hi = (TILE_SIZE + CLIP_MARGIN) * 10;
  const [ox, oz] = [lot.rings[0][0] - lot.local[0] / 10, lot.rings[0][1] - lot.local[1] / 10];
  const cut = (a, b) => (a === b && (a === lo || a === hi));
  let best = null;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((cut(Math.round((ring[j] - ox) * 10), Math.round((ring[i] - ox) * 10)) || cut(Math.round((ring[j + 1] - oz) * 10), Math.round((ring[i + 1] - oz) * 10)))) continue;
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], length = Math.hypot(dx, dz);
    if (length > (best?.[4] ?? 1)) best = [ring[j], ring[j + 1], dx / length, dz / length, length];
  }
  return best;
}

// The parked cars of a tile: [{ x, z, yaw, kind, colour }], in world metres, yaw as a view's (0 north, clockwise).
// `areas` is { noDrive, plain, keep }: rings as in world.config.json, and points [[x, z], ...] to leave clear.
export function bays(data, areas, options) {
  const work = parkingBays(data, areas, options);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

// The points to leave clear: the player's own cars, the places of the map, and arrivals that fall in a car park
// (`noParking` in world.config.json).
export function keepPoints(config, places, projector) {
  return [...(config.cars ?? []).map((c) => [c[1], c[2]]), ...places.map((p) => projector.toWorld(p.lat, p.lon)), ...(config.noParking ?? [])];
}
