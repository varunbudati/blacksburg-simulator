// hand-walk.js: a small made-up place for the walk graph, the crowd and the drawer to be tested on. Not a test file.
// Metres, +x east, +z south, ground at 0.
//
//   street A: a carriageway |z| < 4, x -100..100, a sidewalk each side at z = -6 and z = 6, a crossing at x = 0
//   street B: a carriageway 56 < x < 64 running north from A, sidewalks at x = 54 and x = 66 (to z = -90), and A's north
//             sidewalk crosses it
//   narrow path   x = -60, 1 m wide, south from z = 6 to 40
//   walled path   x = -30, south from z = 6 to 30, a wall across it at z = 18
//   tight side    a wall 0.7 m south of the south sidewalk, x -50..-40
//   trunk         0.7 m south of the south sidewalk at x = -10
//   door spur     x = -30, north from z = -6 to the wall of a hall at z = -30
//   footbridge    x = -80, 5 m up over street A and both sidewalks, steps at both ends
//   plaza         an outline x 10..30, z 20..40, 3 m wide; a landmark ring lies on its west side
//   plain square  x 32..48, z 10..26, kept plain; a 1 m path runs along its north side
//   dead ends     both sidewalks of A at x = -100 and 100, B's at z = -90, the narrow path at z = 40
//   nothing at all round (0, 300): woods
import { decodeWalk, WALK_FLAG_BITS as F } from '../../src/shared/walk-graph.js';

// lines = [{ pts: [[x, z, y?], ...], w: width m, flags, weight: per cent }] -> walk.graph.json. Lines join where their
// ends are the same place (and height); points between are put at most 8 m apart.
export function walkJson(lines) {
  const n = [], e = [], p = [], at = new Map();
  const units = ([x, z, y = 0]) => [Math.round(x * 10), Math.round(z * 10), Math.round(y * 100)];
  const node = (pt) => {
    const u = units(pt), key = u.join();
    if (!at.has(key)) { at.set(key, at.size); n.push(...u); }
    return at.get(key);
  };
  for (const { pts, w = 2, flags = 0, weight = 100 } of lines) {
    const between = [];
    let length = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az, ay = 0] = pts[i - 1], [bx, bz, by = 0] = pts[i], d = Math.hypot(bx - ax, bz - az), k = Math.ceil(d / 8);
      length += d;
      for (let j = 1; j <= k; j++) between.push([ax + ((bx - ax) * j) / k, az + ((bz - az) * j) / k, ay + ((by - ay) * j) / k]);
    }
    if (length > 100) throw new Error(`an edge of ${length} m: at most 100`);
    between.pop(); // the far end is node b
    e.push(node(pts[0]), node(pts[pts.length - 1]), Math.round(w * 10), flags, weight, p.length / 3, between.length);
    for (const pt of between) p.push(...units(pt));
  }
  return { v: 1, n, e, p };
}

export const walkGraphOf = (lines) => decodeWalk(walkJson(lines));

const BY_PLAIN = F.NOSTAND | F.KEEP;
const line = (pts, more) => ({ pts, ...more });

export const HAND_LINES = [
  // north sidewalk of A, west to east
  line([[-100, -6], [-72, -6]]), line([[-72, -6], [-30, -6]]), line([[-30, -6], [0, -6]]), line([[0, -6], [54, -6]]),
  line([[54, -6], [56, -6]]), line([[56, -6], [64, -6]], { flags: F.CROSSING }), line([[64, -6], [66, -6]]), line([[66, -6], [100, -6]]),
  // B's sidewalks
  line([[54, -6], [54, -90]]), line([[66, -6], [66, -90]]),
  // the crossing of A, kerb to kerb, and its two ends
  line([[0, -6], [0, -4]]), line([[0, -4], [0, 4]], { flags: F.CROSSING, w: 3 }), line([[0, 4], [0, 6]]),
  // south sidewalk of A, west to east
  line([[-100, 6], [-72, 6]]), line([[-72, 6], [-60, 6]]), line([[-60, 6], [-30, 6]]), line([[-30, 6], [0, 6]]), line([[0, 6], [20, 6]]),
  line([[20, 6], [30, 6]], { flags: BY_PLAIN }), line([[30, 6], [50, 6]], { flags: BY_PLAIN }), line([[50, 6], [60, 6]], { flags: BY_PLAIN }),
  line([[60, 6], [100, 6]]),
  // beside the plain square
  line([[30, 6], [30, 8.5], [50, 8.5], [50, 6]], { flags: BY_PLAIN, w: 1 }),
  // narrow path, walled path, door spur
  line([[-60, 6], [-60, 40]], { w: 1 }), line([[-30, 6], [-30, 30]]), line([[-30, -6], [-30, -30]], { flags: F.DOOR_B | F.HALL }),
  // footbridge: steps, deck, steps
  line([[-72, -6], [-80, -12, 5]], { flags: F.STEPS }), line([[-80, -12, 5], [-80, 12, 5]], { flags: F.BRIDGE, w: 3 }),
  line([[-80, 12, 5], [-72, 6]], { flags: F.STEPS }),
  // plaza: its link and its outline, the east side beside the plain square
  line([[20, 6], [20, 20]]),
  line([[20, 20], [10, 20], [10, 40], [20, 40]], { w: 3 }),
  line([[20, 40], [30, 40], [30, 20], [20, 20]], { w: 3, flags: BY_PLAIN }),
];

const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const edgesOf = (ring) => ring.flatMap((_, i) => (i % 2 ? [] : [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]]));

export const PLAIN = rect(32, 10, 48, 26);
export const LANDMARK = rect(8, 30, 14, 36);
export const HALL_WALLS = edgesOf(rect(-35, -40, -25, -30));
export const WALLS = [-34, 18, -26, 18, -50, 6.7, -40, 6.7, ...HALL_WALLS];
export const TRUNKS = [-10, 6.7, 0.2];
// raised walks as [x0, z0, y0, x1, z1, y1, half width]
export const DECKS = [[-72, -6, 0, -80, -12, 5, 1], [-80, -12, 5, -80, 12, 5, 1.5], [-80, 12, 5, -72, 6, 0, 1]];
export const ROADS = [[-100, -4, 100, 4], [56, -100, 64, -4]]; // carriageways as [minX, minZ, maxX, maxZ]

// The crowd's env. With no options it is flat open ground with nothing on it. walls: x0, z0, x1, z1 ...; trunks:
// x, z, r ...; rings: landmark surface rings; decks and roads as above. Give env.ready another function to unload ground.
export function handEnv({ walls = [], trunks = [], rings = [], decks = [], roads = [] } = {}) {
  const wallSets = [Float32Array.from(walls)], circles = Float32Array.from(trunks), surfaces = rings.map((ring) => ({ ring }));
  return {
    ready: () => true,
    ground(x, z, y) {
      let best = 0;
      for (const [ax, az, ay, bx, bz, by, half] of decks) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        const h = ay + (by - ay) * t;
        if (h > best && h <= y + 0.45 && Math.hypot(x - ax - dx * t, z - az - dz * t) <= half) best = h;
      }
      return best;
    },
    walls: () => wallSets,
    trunks: () => circles,
    surfaces: () => surfaces,
    road: (x, z, y) => y < 1 && roads.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1),
  };
}

// The whole place: its graph file, the decoded graph and its env.
export function handWalk() {
  const json = walkJson(HAND_LINES);
  return { json, graph: decodeWalk(json), env: handEnv({ walls: WALLS, trunks: TRUNKS, rings: [LANDMARK], decks: DECKS, roads: ROADS }) };
}

// A dense place for a full crowd: walks every 20 m both ways, -80..80 (2.9 km of them).
export function denseWalk() {
  const lines = [];
  for (let a = -80; a <= 80; a += 20) for (let b = -80; b < 80; b += 20) lines.push(line([[b, a], [b + 20, a]]), line([[a, b], [a, b + 20]]));
  return walkGraphOf(lines);
}

// What crowd.step and crowd.reset take. By default the player is far off in a car nobody sees, and the camera stands
// 2 km south looking south, so people may appear anywhere.
export function handWorld(env, { player, cars = [], view } = {}) {
  return {
    player: player ?? { x: 0, y: 0, z: 2000, vx: 0, vz: 0, onFoot: false },
    cars,
    view: view ?? { x: 0, z: 2000, dx: 0, dz: 1, cosHalf: 0.64 },
    env,
  };
}

// A car at (x, z) heading yaw (0 north, pi / 2 east) at u m/s.
export const handCar = (x, z, yaw, u = 0, more) => ({ kind: 'pickup', x, y: 0, z, yaw, u, w: 0, length: 5.3, width: 2, ...more });

// A crowd with nothing behind it, for the drawer: `count` people standing 2 m apart along x, facing north, 1.71 m tall.
export function handCrowd(cap, count = cap) {
  const floats = () => new Float32Array(cap);
  const c = {
    count, target: count, alpha: 1,
    x: floats(), y: floats(), z: floats(), yaw: floats(), v: floats(), phase: floats(), amp: floats(), fade: floats(), height: floats(), width: floats(),
    px: floats(), py: floats(), pz: floats(), pyaw: floats(), wait: floats(),
    look: new Uint8Array(6 * cap), state: new Uint8Array(cap), edge: new Int32Array(cap), cross: new Int32Array(cap).fill(-1),
  };
  for (let i = 0; i < count; i++) {
    c.x[i] = c.px[i] = 2 * i;
    c.fade[i] = c.width[i] = 1;
    c.height[i] = 1.71;
  }
  return c;
}
