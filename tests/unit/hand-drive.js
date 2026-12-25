// hand-drive.js: a small made-up place to drive in, in the form stepCar asks its env for. Not a test file.
//
//   handDrive() -> { env, edges, roads, surface, walls, rails, trunks, rings, heightAt, roadAt }
//   handCar(kind, over) -> a car at the origin as createCar makes it, with `over` laid on it
//
// The place, heading east being +x and south +z, the ground flat at 0 but for two banks:
//   street  along z = 0 from x = -110 to 100, 7.2 m wide
//   walk    south of it, z 3.6 to 5.4, 0.15 high (a kerb at z = 3.6), up to x = 60, its skirt down beyond it
//   deck    along x = 40 over the street, z -20 to 20, at 6 m, with parapets and piers at z = -15 and 15; a 10% ramp
//           runs from each end down to the ground at z = -80 and 80
//   banks   north of z = -10, rising northward: 25% for x -70 to -55, 50% for x -45 to -30 (12 m of run)
//   wall    across the street at x = 70, z -12 to 12
//   trunk   at (-10, 8), 0.3 m
//   blocked 'keep' x -20 to 0 and 'water' x 10 to 30, both z -30 to -8; 'unloaded' west of x = -100; 'edge' past 120
import { CARS, createCar } from '../../src/shared/drive.js';
import { makeGrid } from '../../src/shared/car-walls.js';
import { blockedAt } from '../../src/shared/nodrive.js';
import { CLASSES, FLAG, makeLine, roadRails, roadSurface } from '../../src/shared/road.js';
import { pointInRing } from '../../src/shared/poly.js';

// an edge in the form decodeRoads gives, from a(t) = [x, y, z] sampled about every 2 m
function edge(id, from, to, { half = 3.6, flags = 0, piers = [], skirt = [] } = {}) {
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / 2);
  const at = (k) => Array.from({ length: n + 1 }, (_, i) => from[k] + ((to[k] - from[k]) * i) / n);
  const all = (v) => Array.from({ length: n + 1 }, () => v);
  const line = makeLine(at(0), at(2), at(1), all(half), all(half));
  const L = line.s[n];
  return {
    id, s: 0, o: [0, L], cls: CLASSES.indexOf('tertiary'), flags, lanes: [1, 1], nom: half, line, ends: [0, L],
    parking: [], gaps: [], lot: [], marks: [], piers, skirt,
  };
}

const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const bank = (x, z) => {
  const slope = x >= -70 && x <= -55 ? 0.25 : x >= -45 && x <= -30 ? 0.5 : 0;
  return slope * Math.min(Math.max(-10 - z, 0), 12);
};

export function handDrive() {
  const street = edge(0, [-110, 0, 0], [100, 0, 0], { skirt: [[0, 0.5, -0.22, 0, -0.22]] });
  const edges = [
    street,
    edge(1, [40, 0, -80], [40, 6, -20], { half: 3.8 }),
    edge(2, [40, 6, -20], [40, 6, 20], { half: 3.8, flags: FLAG.BRIDGE, piers: [5, 35] }),
    edge(3, [40, 6, 20], [40, 0, 80], { half: 3.8 }),
  ];
  const xs = Array.from({ length: 86 }, (_, i) => -110 + i * 2), all = (v) => xs.map(() => v);
  const walk = {
    o: [0, 170], c: 1, width: 1.8, flags: 0, road: -1, line: makeLine(xs, all(4.5), all(0.15), all(0.9), all(0.9)),
    strip: [[0, 0, 1]], pave: [], drops: [], skirt: [[0, 0.5, -0.22], [170, 0.5, -0.22]],
  };
  const roads = { edges, polys: [], walks: [walk] };
  const surface = roadSurface(roads), rails = roadRails(roads);
  const walls = Float32Array.of(70, -12, 70, 12);
  const trunks = Float32Array.of(-10, 8, 0.3);
  const rings = { keep: rect(-20, -30, 0, -8), water: rect(10, -30, 30, -8) };

  const roadAt = (x, z, maxY = Infinity) => surface.at(x, z, maxY);
  const carriageway = (x, z, maxY) => ['road', 'junction', 'deck'].includes(roadAt(x, z, maxY)?.kind);
  const heightAt = (x, z, fromY = Infinity) => Math.max(bank(x, z), surface.heightAt(x, z, fromY));

  const grids = new Map(); // by which rails hold the height
  const env = {
    ground: (x, z, fromY) => ({ h: heightAt(x, z, fromY), paved: carriageway(x, z, fromY) }),
    solids(x, z, y) {
      const held = rails.filter((r) => y >= r.y0 && y <= r.y1), id = held.map((r) => rails.indexOf(r)).join();
      if (!grids.has(id)) grids.set(id, makeGrid([walls, ...held.map((r) => r.walls)], [trunks]));
      return grids.get(id);
    },
    blocked(x, z, y, r) {
      if (x < -100) return 'unloaded';
      if (Math.abs(x) > 120 || Math.abs(z) > 120) return 'edge';
      const onRoad = (px, pz) => carriageway(px, pz, y + 0.45);
      if (blockedAt(x, z, r, [rings.water], onRoad)) return 'water';
      return blockedAt(x, z, r, [rings.keep], onRoad) ? 'keep' : null;
    },
  };
  return { env, edges, roads, surface, walls, rails, trunks, rings, heightAt, roadAt };
}

export function handCar(kind = 'pickup', over = {}) {
  if (!CARS[kind]) throw new Error(`no car ${kind}`);
  return { ...createCar(kind, 0, 0, 0, 0), ...over };
}
