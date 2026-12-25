// solids.js: what the store answers to things that move: the trunks and parked cars near a point, the walls, trunks and
// parked cars round a car in a grid, and the road surfaces and edges near a point. Pure: no DOM, no three.js. Part of the store.
// The street lamps are among the trunks: whatever a trunk stops, a lamp stops. The mast poles of the lights stop you and
// your car the same way, but the crowd (trunksWithin) is not told of them: many of its walks pass where they stand, and
// a walk with something on its middle is closed.
//
// Which trunks are solid (clearTrunks) depends on the walls and paths round about, which arrive tile by tile: it is
// worked out for a tile when first asked for, and again when one of the nine tiles round it arrives, leaves or gets
// other walls. More walls only ever take trunks away, and a walker found inside one is pushed out.
import { tileKey, TILE_SIZE } from '../shared/tilegrid.js';
import { trunksOf, walkLines, clearTrunks, TRUNK, ROOM } from '../shared/trunks.js';
import { makeGrid } from '../shared/car-walls.js';
import { DRIVE } from '../shared/drive.js';
import { LAMP, LAMPS } from '../shared/lamp-posts.js';

const CELL = 8;          // the cells a tile's solid trunks are filed in
const NEAR = 1;          // trunksNear answers for circles up to this radius at the point: a walker and its step
const REACH = TRUNK.max + NEAR;
const CAR_REACH = 8;     // a parked car of a tile (tileData.parked, world/parked.js) may stand this far past its edge
const STEPS_HALF = 1.2;  // a flight of mapped steps is a wall to cars, this far either side of its line
const PIECE = 1;         // its sides are cut this finely where a road crosses
const GRIDS = 4;         // grids kept: each car at its place and height
// m under a rail's own range that it already holds a car: with under 2.5 m up to the deck it cannot pass under, and
// ground that climbs there brings the parapet down among its wheels
const UNDER = 2;
const holds = (rail, y) => y >= rail.y0 - UNDER && y <= rail.y1;
const NONE = new Float32Array(0);
const cellKey = (i, j) => i * 100003 + j;
const POLE = 0.27;       // m: the radius of a mast pole's foot, as street-signs.js draws it

export function makeSolids({ tiles, tileSize = TILE_SIZE, worldBounds: b, heightAt, nearTiles, wallsNear, version, posts = LAMPS }) {
  // [x, z, ...] as circle sets of radius r, by tile
  const byTile = (xz, r) => {
    const sets = new Map();
    for (let i = 0; i < xz.length; i += 2) {
      const key = tileKey(Math.floor(xz[i] / tileSize), Math.floor(xz[i + 1] / tileSize));
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(xz[i], xz[i + 1], r);
    }
    return sets;
  };
  // The lamps' places leave the room round them that a trunk must (tools/lib/lamps.mjs).
  const lamps = byTile(posts, LAMP.foot);
  // The mast poles stand as the tiles come: street-signs.js gives all there are, [x, z, ...], and those that leave room
  // are solid. A tile whose poles are the same keeps its list, so that nothing is worked out again for it.
  let poles = new Map();
  const setPoles = (xz) => {
    const next = byTile(xz, POLE);
    for (const [key, set] of next) if (String(set) === String(poles.get(key))) next.set(key, poles.get(key));
    poles = next;
  };
  // The edge of the area, where walkers and cars stop: a wall to the trunks, so none holds anyone against it.
  const m = DRIVE.edgeMargin;
  const edge = Float32Array.of(
    b.minX + m, b.minZ + m, b.maxX - m, b.minZ + m, b.maxX - m, b.minZ + m, b.maxX - m, b.maxZ - m,
    b.maxX - m, b.maxZ - m, b.minX + m, b.maxZ - m, b.minX + m, b.maxZ - m, b.minX + m, b.minZ + m);

  const raw = new WeakMap();    // tile data -> { circles, lines }
  const rawOf = (t) => {
    let r = raw.get(t);
    if (!r || r.json !== t.json) raw.set(t, (r = { json: t.json, circles: trunksOf(t.json, t.tx, t.tz), lines: walkLines(t.json, t.tx, t.tz) }));
    return r;
  };

  const cache = new WeakMap();  // tile data -> { version, near, walls, ranged, solid, cells }
  const trunksOfTile = (t) => {
    let c = cache.get(t);
    if (!c) cache.set(t, (c = { version: -1, near: [], walls: [], ranged: [], solid: NONE, all: NONE, cells: new Map() }));
    let stale = false;
    if (c.version !== version()) {
      c.version = version();
      for (let n = 0; n < 9; n++) {
        const other = tiles.get(tileKey(t.tx + (n % 3) - 1, t.tz + Math.floor(n / 3) - 1));
        if (other !== c.near[n]) { c.near[n] = other; stale = true; }
      }
      stale ||= c.walls.length === 0;
    }
    const mine = poles.get(tileKey(t.tx, t.tz));
    if (c.poles !== mine) { c.poles = mine; stale = true; }
    for (let n = 0; n < 9; n++) {
      const other = c.near[n];
      if (c.walls[n] !== other?.walls || c.ranged[n] !== other?.ranged) { c.walls[n] = other?.walls; c.ranged[n] = other?.ranged; stale = true; }
    }
    if (stale) clear(t, c);
    return c;
  };

  const clear = (t, c) => {
    const own = rawOf(t).circles, standing = lamps.get(tileKey(t.tx, t.tz)) ?? NONE;
    c.cells.clear();
    let trunks = NONE, masts = NONE;
    if (own.length || c.poles) {
      const walls = [edge], lines = [], others = [];
      for (const other of c.near) {
        if (!other) continue;
        if (other.walls) walls.push(other.walls);
        for (const rail of other.ranged ?? []) walls.push(rail.walls); // at any height: a trunk is as solid on a deck
        const r = rawOf(other);
        lines.push(r.lines);
        others.push(r.circles);
      }
      if (own.length) trunks = clearTrunks(own, { walls, lines, others });
      // a pole gives way to every trunk and lamp round about, never they to it
      if (c.poles) masts = apart(clearTrunks(Float32Array.from(c.poles), { walls, lines }), [...others, ...c.near.map((o) => o && lamps.get(tileKey(o.tx, o.tz)))]);
    }
    c.solid = standing.length ? Float32Array.of(...trunks, ...standing) : trunks;
    c.all = masts.length ? Float32Array.of(...c.solid, ...masts) : c.solid;
    for (const [key, list] of fileCircles(c.all)) c.cells.set(key, list);
  };

  // those of `circles` with room to walk between each and every circle of `sets`
  const apart = (circles, sets) => {
    const out = [];
    for (let k = 0; k < circles.length; k += 3) {
      const [x, z, r] = circles.subarray(k, k + 3);
      const close = sets.some((s) => {
        for (let n = 0; n < (s?.length ?? 0); n += 3) if (Math.hypot(s[n] - x, s[n + 1] - z) - s[n + 2] - r < ROOM.wall) return true;
        return false;
      });
      if (!close) out.push(x, z, r);
    }
    return Float32Array.from(out);
  };

  // A circle set by the cells a walker may meet each circle from.
  const fileCircles = (circles) => {
    const filed = new Map(), cells = new Map();
    for (let k = 0; k < circles.length; k += 3) {
      const x = circles[k], z = circles[k + 1], reach = circles[k + 2] + NEAR;
      for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
        for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
          const key = cellKey(i, j), list = filed.get(key);
          if (list) list.push(x, z, circles[k + 2]); else filed.set(key, [x, z, circles[k + 2]]);
        }
      }
    }
    for (const [key, list] of filed) cells.set(key, Float32Array.from(list));
    return cells;
  };

  // A tile's parked cars (tileData.parked: see makeGrid's box sets), each filed by the cells a walker may meet it from.
  const carCells = new WeakMap();
  const carsIn = (parked) => {
    let out = carCells.get(parked);
    if (out) return out;
    out = { all: [], cells: new Map() };
    carCells.set(parked, out);
    for (let i = 0; i + 6 < parked.length; i += 7) {
      const [x, z, yaw, halfLength, halfWidth, y, height] = parked.subarray(i, i + 7);
      const reach = Math.hypot(halfLength, halfWidth);
      const car = { x, z, yaw, halfLength, halfWidth, y, roof: y + height, reach };
      out.all.push(car);
      for (let i = Math.floor((x - reach - NEAR) / CELL); i <= Math.floor((x + reach + NEAR) / CELL); i++) {
        for (let j = Math.floor((z - reach - NEAR) / CELL); j <= Math.floor((z + reach + NEAR) / CELL); j++) {
          const key = cellKey(i, j), list = out.cells.get(key);
          if (list) list.push(car); else out.cells.set(key, [car]);
        }
      }
    }
    return out;
  };
  const eachParked = (x, z, reach, fn) => {
    for (let tx = Math.floor((x - reach) / tileSize); tx <= Math.floor((x + reach) / tileSize); tx++) {
      for (let tz = Math.floor((z - reach) / tileSize); tz <= Math.floor((z + reach) / tileSize); tz++) {
        const parked = tiles.get(tileKey(tx, tz))?.parked;
        if (parked) fn(carsIn(parked));
      }
    }
  };
  // The parked cars near a point, { x, z, yaw, halfLength, halfWidth, y, roof }: every one within NEAR of it, and some
  // further off. The list is reused.
  const beside = [];
  const parkedNear = (x, z) => {
    beside.length = 0;
    const cell = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    eachParked(x, z, CAR_REACH, ({ cells }) => { for (const car of cells.get(cell) ?? []) beside.push(car); });
    return beside;
  };
  // Those that come within `reach` of a point, into `out`.
  const parkedWithin = (x, z, reach, out) => {
    eachParked(x, z, reach + CAR_REACH, ({ all }) => { for (const car of all) if (Math.hypot(car.x - x, car.z - z) < reach + car.reach) out.push(car); });
    return out;
  };

  // The solid trunks and lamps that come within `reach` of a point, x, z, r each, into `out`: what the crowd keeps off.
  const trunksWithin = (x, z, reach, out) => {
    const far = reach + TRUNK.max;
    for (let tx = Math.floor((x - far) / tileSize); tx <= Math.floor((x + far) / tileSize); tx++) {
      for (let tz = Math.floor((z - far) / tileSize); tz <= Math.floor((z + far) / tileSize); tz++) {
        const t = tiles.get(tileKey(tx, tz));
        if (!t) continue;
        const { solid } = trunksOfTile(t);
        for (let k = 0; k < solid.length; k += 3) {
          const m = reach + solid[k + 2];
          if ((solid[k] - x) ** 2 + (solid[k + 1] - z) ** 2 < m * m) out.push(solid[k], solid[k + 1], solid[k + 2]);
        }
      }
    }
    return out;
  };

  // The solid trunks near a point, as circle sets for resolveCircle: every one within NEAR of the point, and some
  // further off. The list is reused: read it before the next call.
  const nearSets = [];
  const trunksNear = (x, z) => {
    nearSets.length = 0;
    const cell = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    for (let tx = Math.floor((x - REACH) / tileSize); tx <= Math.floor((x + REACH) / tileSize); tx++) {
      for (let tz = Math.floor((z - REACH) / tileSize); tz <= Math.floor((z + REACH) / tileSize); tz++) {
        const t = tiles.get(tileKey(tx, tz));
        if (!t) continue;
        const set = trunksOfTile(t).cells.get(cell);
        if (set) nearSets.push(set);
      }
    }
    return nearSets;
  };

  // The decoded road edges of the 3 x 3 tiles; a long road comes as a piece for each tile. The list is reused.
  const edges = [];
  const roadsNear = (x, z) => {
    edges.length = 0;
    for (const t of nearTiles(x, z).tiles) for (const e of t.roads?.edges ?? []) edges.push(e);
    return edges;
  };

  const highest = (near, x, z, maxY) => {
    let best = null;
    for (let i = 0; i < near.length; i++) {
      const road = near[i].roadSurface;
      if (!road || x < road.box.minX || z < road.box.minZ || x > road.box.maxX || z > road.box.maxZ) continue;
      const hit = road.at(x, z, maxY);
      if (hit && (!best || hit.h > best.h)) best = hit;
    }
    return best;
  };
  // The highest road, walk or deck at or under maxY: { h, kind, edge, s }, or null.
  const roadAt = (x, z, maxY = Infinity) => highest(nearTiles(x, z).tiles, x, z, maxY);

  // The sides and ends of the mapped flights of steps, without what lies on a carriageway.
  const stepWalls = (near) => {
    const out = [];
    const add = (x0, z0, x1, z1) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / PIECE));
      for (let i = 0; i < n; i++) {
        const ax = x0 + ((x1 - x0) * i) / n, az = z0 + ((z1 - z0) * i) / n, bx = x0 + ((x1 - x0) * (i + 1)) / n, bz = z0 + ((z1 - z0) * (i + 1)) / n;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, kind = highest(near, mx, mz, heightAt(mx, mz) + 1)?.kind;
        if (kind !== 'road' && kind !== 'junction' && kind !== 'deck') out.push(ax, az, bx, bz);
      }
    };
    for (const t of near) {
      const ox = t.tx * tileSize, oz = t.tz * tileSize;
      for (const path of t.json?.p ?? []) {
        if (path.k !== 'steps') continue;
        const p = path.pts.map((v, i) => (i % 2 ? oz : ox) + v / 10), last = p.length - 2;
        for (let i = 0; i < last; i += 2) {
          const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], l = Math.hypot(bx - ax, bz - az);
          if (!(l > 0)) continue;
          const nx = (-(bz - az) / l) * STEPS_HALF, nz = ((bx - ax) / l) * STEPS_HALF;
          add(ax + nx, az + nz, bx + nx, bz + nz);
          add(ax - nx, az - nz, bx - nx, bz - nz);
          if (i === 0) add(ax + nx, az + nz, ax - nx, az - nz);
          if (i + 2 === last) add(bx + nx, bz + nz, bx - nx, bz - nz);
        }
      }
    }
    return Float32Array.from(out);
  };

  // What a car at height y is pushed out of, as a grid of car-walls.js: the walls of the 3 x 3 tiles, the rails that
  // hold that height, the solid trunks and the flights of steps. Kept for as long as all of those are the same.
  const kept = [], parts = [];
  const same = (a) => a.length === parts.length && a.every((v, i) => v === parts[i]);
  const solidsNear = (x, z, y) => {
    const walls = wallsNear(x, z), near = nearTiles(x, z).tiles;
    parts.length = 0;
    for (let i = 0; i < near.length; i++) {
      parts.push(near[i], walls[i], trunksOfTile(near[i]).all, near[i].roadSurface, near[i].parked);
      for (const rail of near[i].ranged ?? []) if (holds(rail, y)) parts.push(rail.walls);
    }
    for (let i = 0; i < kept.length; i++) if (same(kept[i].parts)) return kept[i].grid;
    const wallSets = [], circles = [], boxes = [];
    for (let i = 0; i < near.length; i++) {
      wallSets.push(walls[i]);
      circles.push(trunksOfTile(near[i]).all);
      if (near[i].parked) boxes.push(near[i].parked);
      for (const rail of near[i].ranged ?? []) if (holds(rail, y)) wallSets.push(rail.walls);
    }
    wallSets.push(stepWalls(near));
    const grid = makeGrid(wallSets, circles, boxes);
    kept.unshift({ parts: parts.slice(), grid });
    if (kept.length > GRIDS) kept.pop();
    return grid;
  };

  return { setPoles, trunksNear, trunksWithin, parkedNear, parkedWithin, solidsNear, roadsNear, roadAt };
}
