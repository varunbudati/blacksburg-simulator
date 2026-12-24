// site.js: what stands round a building, and which of its walls is the front one. The roads and footprints come from the
// tile data as it is shipped, so that a door, porch or eave also knows what is across a tile edge. No DOM, no three.js.
import { pointInRings, passageReach } from '../shared/poly.js';
import { tileKey, tileOrigin } from '../shared/tilegrid.js';

const MIN_WALL = 2.2;    // m: a shorter wall gets no door
const CLEAR = 1;         // m: a door keeps this far from a passage
const PROBE = 0.6;       // m out from a wall: ground that has to be free
const STREET = 40;       // m: a road further off does not turn the front of a building
const FACING = 0.3;      // how squarely a wall has to look at a road
const EDGE = 0.5;        // m kept free beside a road
const NO_ROAD = 6;       // m of room where no road says otherwise

// tiles = [{ tx, tz, json }]. Gives around(tx, tz) -> { roads: [{ pts, w }], records: [{ id, rings }] } in world metres,
// from the 3 x 3 tiles round (tx, tz).
export function surroundings(tiles) {
  const own = new Map();
  for (const { tx, tz, json } of tiles) {
    const [ox, oz] = tileOrigin(tx, tz);
    const world = (f) => f.map((v, i) => (i % 2 ? oz : ox) + v / 10);
    own.set(tileKey(tx, tz), {
      roads: (json?.p ?? []).filter((p) => p.k === 'road').map((p) => ({ pts: world(p.pts), w: p.w })),
      records: (json?.b ?? []).map((b) => ({ id: b.id, rings: b.r.map(world) })),
    });
  }
  const made = new Map();
  return (tx, tz) => {
    const key = tileKey(tx, tz);
    let got = made.get(key);
    if (!got) {
      got = { roads: [], records: [] };
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tile = own.get(tileKey(tx + dx, tz + dz));
          if (!tile) continue;
          got.roads.push(...tile.roads);
          got.records.push(...tile.records);
        }
      }
      made.set(key, got);
    }
    return got;
  };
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

// The road a wall looks at from its middle: { dist, w } of the nearest one within reach, or null.
function street(front, roads) {
  let best = null;
  for (const { pts, w } of roads) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [x, z] = nearest(front.x, front.z, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
      const dx = x - front.x, dz = z - front.z, dist = Math.hypot(dx, dz);
      if (dist > STREET || (best && dist >= best.dist) || dist === 0 || (dx * front.nx + dz * front.nz) / dist < FACING) continue;
      best = { dist, w };
    }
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
    for (let i = 0; i + 3 < pts.length; i += 2) {
      // the segment as [along, out], cut to the strip in front of the wall
      const s = [0, 2].map((k) => {
        const x = pts[i + k] - a[0], z = pts[i + k + 1] - a[1];
        return [x * tx + z * tz, x * nx + z * nz];
      });
      let t0 = 0, t1 = 1;
      const ds = s[1][0] - s[0][0];
      if (ds === 0) { if (s[0][0] < -half || s[0][0] > len + half) continue; }
      else {
        const u = (-half - s[0][0]) / ds, v = (len + half - s[0][0]) / ds;
        t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
        if (t0 > t1) continue;
      }
      const o0 = s[0][1] + (s[1][1] - s[0][1]) * t0, o1 = s[0][1] + (s[1][1] - s[0][1]) * t1;
      if (Math.max(o0, o1) <= 0) continue; // behind the wall
      room = Math.min(room, Math.max(0, Math.min(o0, o1)) - half);
    }
  }
  return room;
}

const boxes = new WeakMap(); // outline -> [minx, minz, maxx, maxz]
function boxOf(ring) {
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

// The road segments that pass within reach of a building, each as a road of two points. Looking at every road of nine
// tiles from every wall is most of the time a tile takes to build.
function roadsBy(ring, roads) {
  const [x0, z0, x1, z1] = boxOf(ring);
  const near = [];
  for (const { pts, w } of roads) {
    const reach = STREET + w / 2 + EDGE;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      if (Math.min(ax, bx) > x1 + reach || Math.max(ax, bx) < x0 - reach || Math.min(az, bz) > z1 + reach || Math.max(az, bz) < z0 - reach) continue;
      near.push({ pts: [ax, az, bx, bz], w });
    }
  }
  return near;
}

// The wall of a building that gets the door: Front = { x, z, nx, nz, len, a, b, ground, room } (door point, outward
// normal, wall ends, ground 0.3 m out, free space before the road), or null. near is around(tx, tz). `others` of the
// front lists the other walls that could take a door, best first, for when the door does not fit under this one.
export function frontOf(rec, near, heightAt) {
  const ring = rec.rings[0], n = ring.length, walls = [];
  // only a footprint whose box comes near this one's can hold a point just outside its walls
  const [x0, z0, x1, z1] = boxOf(ring);
  const others = near.records.filter((r) => {
    if (r.id === rec.id) return false;
    const b = boxOf(r.rings[0]);
    return b[0] < x1 + PROBE && b[2] > x0 - PROBE && b[1] < z1 + PROBE && b[3] > z0 - PROBE;
  });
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
      ground: heightAt(wall.x + wall.nx * 0.3, wall.z + wall.nz * 0.3),
      room: Math.max(0, Math.min(toRoad, clearOfRoads(wall, roads))),
    };
  });
  return { ...front, others: rest };
}
