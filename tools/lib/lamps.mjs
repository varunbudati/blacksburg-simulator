// lamps.mjs: where the street lamps stand. tools/lamps.json says along which stretches and how far apart; this spaces
// them behind the kerb of the baked roads and keeps each off whatever it must not stand on or before, moving it along
// its stretch by up to a third of the spacing, or leaving it out. The same data gives the same list.
import { readFileSync } from 'node:fs';
import { G, config, DATA } from './terrain.mjs';
import { readPack } from '../../src/shared/binpack.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { decodeRoads, roadSurface, roadRails, project, sample, offsetPoint } from '../../src/shared/road.js';
import { decodeWalk, WALK_FLAG_BITS } from '../../src/shared/walk-graph.js';
import { bays, keepPoints, outline, distanceTo, ALLOWED } from '../../src/shared/parking.js';
import { blockedAt, RIM } from '../../src/shared/nodrive.js';
import { pointInRings } from '../../src/shared/poly.js';
import { trunksOf, ROOM } from '../../src/shared/trunks.js';
import { makeProjector } from '../../src/shared/geo.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { makeStore } from '../../src/world/store.js';
import { groundOf, around } from '../../src/world/standing.js';
import { createStreetSigns } from '../../src/world/street-signs.js';
import { palette } from '../../src/world/look.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { FRONTS } from '../../src/realistic/fronts-data.js';
import { doorways } from '../../src/realistic/fronts.js';
import { PLACES, arrivalPoint, arrivalBlocked, standingSpot } from '../../src/ui/places.js';

export const FOOT = 0.22, HEIGHT = 4;

// m, from a lamp's middle unless said otherwise
export const CLEAR = {
  out: 0.6,       // behind the kerb face, or as near to that as OUT allows
  pass: 1.2,      // paving left between its foot and a wall
  trunk: 1,       // from the face of a trunk; never less than clearTrunks leaves between two
  post: 2.5,      // from a light pole, a sign or a bus stop
  door: 1.2,      // to either side of a shop door, and round an arrival and the way 4 m behind it
  body: 0.45,     // between its foot and the body of a car in a bay, for the door
  walk: 0.63,     // from the middle of a walk, or the crowd could not go along it
  crossing: 1.5,  // and from a crosswalk
  car: 3,         // from where one of your own cars first stands
  apart: 6,       // from another lamp
};
const OUT = [CLEAR.out, 0.5, 0.75, 0.45, 0.9, 0.4, 1.05];
// a stretch marked `back`: a walk runs along its lamp line, so a lamp may also stand on the far side of it
const BACK = [...OUT, 1.5, 2, 2.5];
const DOOR_DEEP = 9;   // m before a door that are still before it: further than any kerb
const SNAP = 3.5;      // m a stretch may lie off its kerb and still be put behind it
const STEP = 0.5;      // m between the places tried along a stretch

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const bytes = (path) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const gapTo = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

export const stretches = () => read('tools/lamps.json').stretches;

// The shipped town round the stretches as the game holds it, with all that a lamp keeps off.
export function loadTown(list) {
  const manifest = read('public/data/manifest.json');
  const store = makeStore(manifest, readPack(bytes(`${DATA}far.bin`)));
  const landmarks = landmarksLayer({ heightAt: store.heightAt });
  const ends = list.flatMap((s) => [s.from, s.to]).map(([x, z]) => tileOf(x, z));
  const [x0, x1, z0, z1] = [0, 0, 1, 1].map((i, n) => (n % 2 ? Math.max : Math.min)(...ends.map((t) => t[i])));
  const tiles = [];
  for (let tx = x0 - 1; tx <= x1 + 1; tx++) {
    for (let tz = z0 - 1; tz <= z1 + 1; tz++) {
      const key = tileKey(tx, tz);
      if (!manifest.tiles[key]) continue;
      const json = read(`public/data/t/${key}.json`);
      const data = { key, tx, tz, json, heights: new Int16Array(bytes(`${DATA}t/${key}.h.bin`)), walls: [], records: [], ready: true };
      store.addTile(key, data);
      data.records = decodeBuildings(json, tx, tz, store.heightAt);
      data.walls = buildTileWalls(data.records, json, tx, tz);
      if (json.r) {
        const water = (json.a ?? []).filter((a) => a.k === 'water' && a.r?.[0]).map((a) => a.r[0].map((v, i) => (i % 2 ? tz : tx) * G.tileSize + v / 10));
        data.roads = decodeRoads(json.r, tx, tz);
        data.roadSurface = roadSurface(data.roads);
        data.ranged = roadRails(data.roads, water);
      }
      landmarks.prepare(data);
      tiles.push(data);
    }
  }

  const kept = [...config.noDrive, ...config.plainGround];
  const projector = makeProjector(config);
  const signs = createStreetSigns({
    graph: read('public/data/roads.graph.json'), traffic: read('public/data/traffic.json'), palette, keep: kept,
    has: (k) => k in manifest.tiles, heightAt: store.heightAt,
  });
  for (const t of tiles) signs.addTile(t.key, t);
  const posts = signs.items().flatMap((it) => [[it.x, it.z], ...it.parts.filter((p) => p.shape === 'pole').map((p) => [p.at[0], p.at[2]])]);
  signs.dispose();

  // every bay a car may be in, whether or not one is taken today
  const areas = { noDrive: config.noDrive, plain: config.plainGround, keep: keepPoints(config, PLACES, projector) };
  const parked = tiles.flatMap((t) => [ALLOWED.taken, 1].flatMap((taken) => bays(t, areas, { taken, cap: Infinity })))
    .map((c) => outline(c.x, c.z, c.yaw, c.kind));

  const records = tiles.flatMap((t) => t.records);
  const fronts = FRONTS.flatMap((e) => { const rec = records.find((r) => r.id === e.id); return rec ? doorways(e, rec) : []; });
  const here = (x, z) => tiles.some((t) => t.key === tileKey(...tileOf(x, z)));
  const arrivals = [
    ...read('public/data/food.json').spots.map((s) => ({ x: s[6], z: s[7], yaw: s[8] })),
    ...PLACES.filter((p) => !p.landmark && here(...projector.toWorld(p.lat, p.lon)))
      .map((p) => standingSpot(store, arrivalPoint(p, projector, arrivalBlocked(store)))),
  ].filter((a) => here(a.x, a.z));

  const walls = [];
  for (const t of tiles) for (const set of [t.walls, ...(t.ranged ?? []).map((r) => r.walls)]) for (let i = 0; i + 3 < set.length; i += 4) walls.push(set.slice(i, i + 4));
  const walks = decodeWalk(read('public/data/walk.graph.json')).edges.filter((e) => here(e.pts[0], e.pts[2]));
  const trunks = tiles.flatMap((t) => { const c = trunksOf(t.json, t.tx, t.tz); return Array.from({ length: c.length / 3 }, (_, i) => c.subarray(3 * i, 3 * i + 3)); });

  const all = tiles.map((t) => groundOf(t)), ask = around(new Map(all.map((g, i) => [i, g])), all.map((_, i) => i), kept, store.heightAt);
  return { store, tiles, records, ask, kept, posts, parked, fronts, arrivals, walls, walks, trunks, cars: config.cars.map((c) => [c[1], c[2]]) };
}

// What a lamp at (x, z) would do wrong: a test each, by name.
export function rulesOf(town) {
  const { ask, kept, records, posts, parked, fronts, arrivals, walls, walks, trunks, cars } = town;
  return {
    carriageway: (x, z) => [[0, 0], ...RIM].some(([c, s]) => ask.onRoad(x + c * (FOOT + 0.15), z + s * (FOOT + 0.15))),
    // a walk it would narrow too much, or a kerb's drop, a crossing's or a driveway's
    pavement: (x, z) => !ask.walkable(x, z, FOOT),
    kept: (x, z) => !!blockedAt(x, z, FOOT + 0.3, kept, () => false),
    building: (x, z) => records.some((r) => r.rings?.length && pointInRings(r.rings, x, z)),
    wall: (x, z) => walls.some((w) => gapTo(x, z, w[0], w[1], w[2], w[3]) < FOOT + CLEAR.pass),
    tree: (x, z) => trunks.some(([a, b, r]) => Math.hypot(x - a, z - b) < r + Math.max(CLEAR.trunk, FOOT + ROOM.wall)),
    post: (x, z) => posts.some(([a, b]) => Math.hypot(x - a, z - b) < CLEAR.post),
    door: (x, z) => fronts.some(([ax, az, bx, bz]) => {
      // along the front from its left end, and out from it
      const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      const s = (x - ax) * ux + (z - az) * uz, out = (z - az) * ux - (x - ax) * uz;
      return s > -CLEAR.door && s < L + CLEAR.door && out > -1 && out < DOOR_DEEP;
    }),
    arrival: (x, z) => arrivals.some((a) => gapTo(x, z, a.x, a.z, a.x - Math.sin(a.yaw) * 4, a.z + Math.cos(a.yaw) * 4) < CLEAR.door),
    bay: (x, z) => parked.some((o) => distanceTo(o, x, z) < FOOT + CLEAR.body),
    walk: (x, z) => walks.some(({ pts, flags }) => {
      const room = flags & WALK_FLAG_BITS.CROSSING ? CLEAR.crossing : CLEAR.walk;
      for (let i = 3; i < pts.length; i += 3) if (gapTo(x, z, pts[i - 3], pts[i - 1], pts[i], pts[i + 2]) < room) return true;
      return false;
    }),
    car: (x, z) => cars.some(([a, b]) => Math.hypot(x - a, z - b) < CLEAR.car),
  };
}

// The point of a stretch `s` m from its first end, moved to `out` m behind the kerb that runs along it there.
function behindKerb(town, { from: [ax, az], to: [bx, bz] }, s, out) {
  const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, x = ax + ux * s, z = az + uz * s;
  let best = null;
  for (const t of town.store.tilesNear(x, z)) {
    for (const p of t.roads?.edges ?? []) {
      const h = project(p.line, x, z, {});
      if (h.s <= p.line.s[0] + 0.01 || h.s >= p.line.s[p.line.n - 1] - 0.01) continue;
      const q = sample(p.line, h.s);
      if (Math.abs(q.tx * ux + q.tz * uz) < 0.85 || (best && h.dist >= best.dist)) continue;
      best = { q, dist: h.dist, side: h.off > 0 ? 1 : -1, half: h.off > 0 ? q.hr : q.hl };
    }
  }
  return best && Math.abs(best.dist - best.half - CLEAR.out) <= SNAP ? offsetPoint(best.q, best.side * (best.half + out)) : [x, z];
}

const cm = (v) => Math.round(v * 100) / 100;

// The lamps of the stretches, [[x, z], ...], in their order.
export function placeLamps(list, town = loadTown(list)) {
  const rules = Object.values(rulesOf(town)), out = [];
  const fits = (x, z) => out.every(([a, b]) => Math.hypot(x - a, z - b) >= CLEAR.apart) && !rules.some((broken) => broken(x, z));
  for (const stretch of list) {
    const { from, to, spacing, back } = stretch, L = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const moves = [0];
    for (let d = STEP; d <= spacing / 3; d += STEP) moves.push(d, -d);
    for (let k = 0; k <= Math.floor(L / spacing + 1 / 3); k++) {
      search: for (const d of moves) {
        for (const off of back ? BACK : OUT) {
          const [x, z] = behindKerb(town, stretch, k * spacing + d, off).map(cm);
          if (!fits(x, z)) continue;
          out.push([x, z]);
          break search;
        }
      }
    }
  }
  return out;
}

// src/shared/lamp-posts.js as it is written.
export function moduleText(lamps) {
  const rows = [];
  for (let i = 0; i < lamps.length; i += 4) rows.push(`  ${lamps.slice(i, i + 4).map(([x, z]) => `${x}, ${z}`).join(',  ')},`);
  return [
    '// lamp-posts.js: the street lamps downtown, [x, z, x, z, ...] in world metres. Made by tools/lamps.mjs from',
    '// tools/lamps.json: do not edit. A lamp has no direction, and the height of its ground is asked at run time.',
    `export const LAMP = { foot: ${FOOT}, height: ${HEIGHT} }; // m: the radius that is solid, and the height to the tip`,
    'export const LAMPS = Float32Array.of(',
    ...rows,
    ');',
    '',
  ].join('\r\n');
}
