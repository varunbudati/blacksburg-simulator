// site.js: what stands round a building, and which of its walls is the front one. The roads and footprints come from the
// tile data as it is shipped, so that a door, porch or eave also knows what is across a tile edge. No DOM, no three.js.
import { pointInRings, passageReach } from '../shared/poly.js';
import { tileKey, tileOrigin, parseKey, TILE_SIZE } from '../shared/tilegrid.js';
import { roadPaths, decodingRoads, surfacing, drain } from '../shared/road.js';

const MIN_WALL = 2.2;    // m: a shorter wall gets no door
const CLEAR = 1;         // m: a door keeps this far from a passage
const PROBE = 0.6;       // m out from a wall: ground that has to be free
const STREET = 40;       // m: a road further off does not turn the front of a building
const FACING = 0.3;      // how squarely a wall has to look at a road
const EDGE = 0.5;        // m kept free beside a road
const NO_ROAD = 6;       // m of room where no road says otherwise
const SPILL = 24;        // m a tile's road record may reach past the tile
const OVER = 1.5;        // m over the ground that a walk before a door may lie

// tiles = [{ tx, tz, json }], or a book (json(key)) whose tiles come and go. Gives around(tx, tz) ->
// { roads: [{ pts, w }], records: [{ id, rings }], paving(x, z, ground) } in world metres, from the 3 x 3 tiles round
// (tx, tz), all of which that have files have to be there by then. paving is the height of the highest walk or junction
// there within ${OVER} m over `ground`, else `ground`. around.forget(tx, tz, reach) drops what was worked out for tiles further off.
export function surroundings(tiles) {
  const list = Array.isArray(tiles) ? new Map(tiles.map((t) => [tileKey(t.tx, t.tz), t.json])) : null;
  const jsonOf = list ? (key) => list.get(key) : (key) => tiles.json(key);
  const own = new Map(); // key -> the tile's roads and records
  const read = (tx, tz) => {
    const key = tileKey(tx, tz);
    let got = own.get(key);
    if (got) return got;
    const json = jsonOf(key);
    if (json === undefined) return null;
    const [ox, oz] = tileOrigin(tx, tz);
    const world = (f) => f.map((v, i) => (i % 2 ? oz : ox) + v / 10);
    own.set(key, got = {
      roads: [...(json?.p ?? []), ...roadPaths(json?.r)].filter((p) => p.k === 'road').map((p) => ({ pts: world(p.pts), w: p.w })),
      records: (json?.b ?? []).map((b) => ({ id: b.id, rings: b.r.map(world) })),
      surface: undefined, // of its road record, made when first asked for
      *make() {
        if (this.surface === undefined) this.surface = json?.r ? yield* surfacing(yield* decodingRoads(json.r, tx, tz)) : null;
        return this.surface;
      },
    });
    return got;
  };
  // the tiles of a 3 x 3 whose roads can reach the point
  function* reaching(tx, tz, x, z) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [ox, oz] = tileOrigin(tx + dx, tz + dz);
        if (x < ox - SPILL || x > ox + TILE_SIZE + SPILL || z < oz - SPILL || z > oz + TILE_SIZE + SPILL) continue;
        const tile = read(tx + dx, tz + dz);
        if (tile) yield tile;
      }
    }
  }
  const made = new Map();
  const around = (tx, tz) => {
    const key = tileKey(tx, tz);
    let got = made.get(key);
    if (!got) {
      got = { roads: [], records: [] };
      got.paving = (x, z, ground) => {
        let best = -Infinity;
        for (const tile of reaching(tx, tz, x, z)) {
          const hit = drain(tile.make())?.at(x, z, ground + OVER);
          if (hit && (hit.kind === 'walk' || hit.kind === 'junction')) best = Math.max(best, hit.h);
        }
        return best === -Infinity ? ground : best;
      };
      // Takes this tile's own road surface where the roads' layer has made it, so that it is not made twice.
      got.use = (surface) => {
        const tile = read(tx, tz);
        if (tile && surface && tile.surface === undefined) tile.surface = surface;
      };
      // Makes the surfaces that paving() will need round (x, z), in steps, so that no frame has to make one whole.
      got.prepare = function* (x, z) {
        for (const tile of reaching(tx, tz, x, z)) yield* tile.make();
      };
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tile = read(tx + dx, tz + dz);
          if (!tile) continue;
          got.roads.push(...tile.roads);
          got.records.push(...tile.records);
        }
      }
      made.set(key, got);
    }
    return got;
  };
  around.forget = (tx, tz, reach) => {
    for (const map of [own, made]) {
      for (const key of map.keys()) {
        const [x, z] = parseKey(key);
        if (Math.max(Math.abs(x - tx), Math.abs(z - tz)) > reach) map.delete(key);
      }
    }
  };
  return around;
}

// The point of the segment a-b nearest to p.
function nearest(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return [ax + dx * t, az + dz * t];
}

const off = (px, pz, ax, az, bx, bz) => { const [x, z] = nearest(px, pz, ax, az, bx, bz); return Math.hypot(px - x, pz - z); };

// The distance between the segments a-b and c-d.
function apart(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(off(...a, ...c, ...d), off(...b, ...c, ...d), off(...c, ...a, ...b), off(...d, ...a, ...b));
}

const inPassage = (rec, a, b) => (rec.gaps ?? []).some((g) => {
  const r = passageReach(g);
  return apart(a, b, [r.ax, r.az], [r.bx, r.bz]) < g.w / 2 + CLEAR;
});

// The road a wall looks at from its middle: { dist, w } of the nearest one within reach, or null. roads are what
// roadsBy gave: one segment each.
function street(front, roads) {
  const { x, z, nx, nz } = front;
  let best = null;
  for (const { pts, w } of roads) {
    const ax = pts[0], az = pts[1], sx = pts[2] - ax, sz = pts[3] - az, len2 = sx * sx + sz * sz;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / len2)) : 0;
    const dx = ax + sx * t - x, dz = az + sz * t - z;
    // most are plainly too far, and Math.hypot is slow
    const reach = best ? best.dist : STREET;
    if (dx * dx + dz * dz > reach * reach * 1.001) continue;
    const dist = Math.hypot(dx, dz);
    if (dist > STREET || (best && dist >= best.dist) || dist === 0 || (dx * nx + dz * nz) / dist < FACING) continue;
    best = { dist, w };
  }
  return best;
}

// How far out from the whole wall the ground is free of roads. A road at an angle, or a side road at a corner, comes much
// nearer to one end of a wall than to its middle, and a porch is as wide as the wall.
function clearOfRoads(front, roads) {
  const { a, len, nx, nz } = front, tx = -nz, tz = nx; // along the wall, from a to b
  let room = Infinity;
  for (const { pts, w } of roads) {
    const half = w / 2 + EDGE;
    // the segment's ends as along and out, then cut to the strip in front of the wall
    const x0 = pts[0] - a[0], z0 = pts[1] - a[1], x1 = pts[2] - a[0], z1 = pts[3] - a[1];
    const s0 = x0 * tx + z0 * tz, p0 = x0 * nx + z0 * nz, s1 = x1 * tx + z1 * tz, p1 = x1 * nx + z1 * nz;
    let t0 = 0, t1 = 1;
    const ds = s1 - s0;
    if (ds === 0) { if (s0 < -half || s0 > len + half) continue; }
    else {
      const u = (-half - s0) / ds, v = (len + half - s0) / ds;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      if (t0 > t1) continue;
    }
    const o0 = p0 + (p1 - p0) * t0, o1 = p0 + (p1 - p0) * t1;
    if (Math.max(o0, o1) <= 0) continue; // behind the wall
    room = Math.min(room, Math.max(0, Math.min(o0, o1)) - half);
  }
  return room;
}

const boxes = new WeakMap(); // outline -> [minx, minz, maxx, maxz]
export function boxOf(ring) {
  let box = boxes.get(ring);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]);
      box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]);
    }
    boxes.set(ring, box);
  }
  return box;
}

// The same list of nine tiles' footprints is gone through for every building of a tile, so their boxes are laid out
// once, side by side.
const laidOut = new WeakMap(); // records -> Float64Array, four numbers each

function lay(records) {
  let flat = laidOut.get(records);
  if (!flat) {
    flat = new Float64Array(4 * records.length);
    records.forEach((r, i) => flat.set(boxOf(r.rings[0]), 4 * i));
    laidOut.set(records, flat);
  }
  return flat;
}

// The records whose outline's box comes within `reach` of the ring's box, without the one called id.
export function recordsBy(records, ring, id, reach) {
  const b = lay(records);
  const [x0, z0, x1, z1] = boxOf(ring);
  const near = [];
  for (let i = 0, k = 0; i < records.length; i++, k += 4) {
    if (b[k] < x1 + reach && b[k + 2] > x0 - reach && b[k + 1] < z1 + reach && b[k + 3] > z0 - reach && records[i].id !== id) near.push(records[i]);
  }
  return near;
}

// A road as its segments, each a road of two points with the box it can count in. A road is in nine neighbourhoods, so
// this is worked out once for it.
const segments = new WeakMap(); // road -> [{ pts, w, x0, z0, x1, z1 }]
function segmentsOf(road) {
  let got = segments.get(road);
  if (!got) {
    const { pts, w } = road, reach = STREET + w / 2 + EDGE;
    got = [];
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      got.push({ pts: [ax, az, bx, bz], w, x0: Math.min(ax, bx) - reach, z0: Math.min(az, bz) - reach, x1: Math.max(ax, bx) + reach, z1: Math.max(az, bz) + reach });
    }
    segments.set(road, got);
  }
  return got;
}

const joined = new WeakMap(); // roads -> { all: their segments, boxes: Float64Array, four numbers each }
function allSegments(roads) {
  let got = joined.get(roads);
  if (!got) {
    const all = roads.flatMap(segmentsOf), boxes = new Float64Array(4 * all.length);
    all.forEach((s, i) => boxes.set([s.x0, s.z0, s.x1, s.z1], 4 * i));
    joined.set(roads, got = { all, boxes });
  }
  return got;
}

// The road segments that pass within reach of a building. Looking at every road of nine tiles from every wall is most of
// the time a tile takes to build.
function roadsBy(ring, roads) {
  const [x0, z0, x1, z1] = boxOf(ring), { all, boxes: b } = allSegments(roads);
  const near = [];
  for (let i = 0, k = 0; i < all.length; i++, k += 4) {
    if (!(b[k] > x1 || b[k + 2] < x0 || b[k + 1] > z1 || b[k + 3] < z0)) near.push(all[i]);
  }
  return near;
}

// The wall of a building that gets the door: Front = { x, z, nx, nz, len, a, b, road, ground, room } (door point,
// outward normal, wall ends, whether it looks at a road, ground 0.3 m out, free space before the road), or null. near is around(tx, tz). `others` of the
// front lists the other walls that could take a door, best first, for when the door does not fit under this one.
export function frontOf(rec, near, heightAt) {
  const ring = rec.rings[0], n = ring.length, walls = [];
  // only a footprint whose box comes near this one's can hold a point just outside its walls
  const others = recordsBy(near.records, ring, rec.id, PROBE);
  const roads = roadsBy(ring, near.roads);
  for (let i = 0; i < n; i += 2) {
    const a = [ring[i], ring[i + 1]], b = [ring[(i + 2) % n], ring[(i + 3) % n]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < MIN_WALL || inPassage(rec, a, b)) continue;
    const nx = (b[1] - a[1]) / len + 0, nz = (a[0] - b[0]) / len + 0; // the way wall() faces, drawn from a to b
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    if (others.some((r) => pointInRings(r.rings, x + nx * PROBE, z + nz * PROBE))) continue;
    walls.push({ x, z, nx, nz, len, a, b });
  }
  if (!walls.length) return null;
  const faced = walls.map((wall) => ({ wall, road: street(wall, roads) }));
  faced.sort((p, q) => (p.road?.dist ?? Infinity) - (q.road?.dist ?? Infinity) || q.wall.len - p.wall.len);
  const [front, ...rest] = faced.map(({ wall, road }) => {
    const toRoad = road ? road.dist - road.w / 2 - EDGE : NO_ROAD;
    return {
      ...wall,
      road: road !== null,
      ground: heightAt(wall.x + wall.nx * 0.3, wall.z + wall.nz * 0.3),
      room: Math.max(0, Math.min(toRoad, clearOfRoads(wall, roads))),
    };
  });
  return { ...front, others: rest };
}
