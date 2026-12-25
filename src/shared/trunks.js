// trunks.js: the trunks of a tile's trees, solid to walkers and cars, and the rule for which of them are not. Pure.
//
// A trunk is solid only where there is room to walk all round it. Those that are kept stand apart from every wall and
// from each other by more than a walker is wide, so no way is closed and nobody is caught between two things: taking
// such discs out of open ground never parts it. A tree that does not qualify is still drawn, and is walked through.
import { MOVE } from './move.js';
import { roadPaths } from './road.js';
import { tileOrigin } from './tilegrid.js';

// Over FULL metres a tree grows in width by only SLIM of what it grows in height: tall ones stand close and are slender.
const FULL = 14, SLIM = 0.5;
export const widthAt = h => Math.min(h, FULL) + Math.max(h - FULL, 0) * SLIM;

// A trunk's radius in metres: perMetre of the tree's width, held between min and max. It is the flat sides of Classic's
// trunks; the Realistic look's are about half as thick.
export const TRUNK = { perMetre: 0.028, min: 0.15, max: 0.5 };

// The room a solid trunk leaves, from its surface: to a wall or another trunk, enough to walk through with some to
// spare; to the middle of a mapped walk or road, enough to walk straight along it.
export const ROOM = { wall: 2 * MOVE.RADIUS + 0.2, line: MOVE.RADIUS + 0.1 };

const CELL = 8;

// The circle set of a tile's trees, a Float32Array [x, z, r, ...] in world metres, from the tile JSON's `t`
// ([x dm, z dm, height m, kind, ...] from the tile's corner). Empty when there are no trees. All of them: see
// clearTrunks for the solid ones.
export function trunksOf(json, tx, tz) {
  const t = json?.t ?? [], [ox, oz] = tileOrigin(tx, tz);
  const out = new Float32Array(3 * Math.floor(t.length / 4));
  for (let i = 0, k = 0; k < out.length; i += 4, k += 3) {
    out[k] = ox + t[i] / 10;
    out[k + 1] = oz + t[i + 1] / 10;
    out[k + 2] = Math.min(Math.max(TRUNK.perMetre * widthAt(t[i + 2]), TRUNK.min), TRUNK.max);
  }
  return out;
}

// The middle lines of a tile's mapped paths, roads and walks, as segments x0, z0, x1, z1 in world metres. A tile has
// what reaches into its margin too, which is further than any trunk here reaches.
export function walkLines(json, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz), out = [];
  for (const list of [json?.p ?? [], roadPaths(json?.r)]) {
    for (const { pts } of list) {
      for (let i = 2; i + 1 < pts.length; i += 2) out.push(ox + pts[i - 2] / 10, oz + pts[i - 1] / 10, ox + pts[i] / 10, oz + pts[i + 1] / 10);
    }
  }
  return Float32Array.from(out);
}

const key = (i, j) => i * 100003 + j;

// Those of `trunks` that are solid. `walls` and `lines` are segment sets (x0, z0, x1, z1) and `others` circle sets
// (x, z, r): every trunk round about, `trunks` themselves among them. Of two too close, the thicker stays, else the
// western, else the northern, so the answer does not hang on which tile came first.
export function clearTrunks(trunks, { walls = [], lines = [], others = [] }) {
  const cells = new Map(), dropped = new Uint8Array(trunks.length / 3);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let k = 0; k < trunks.length; k += 3) {
    const x = trunks[k], z = trunks[k + 1];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    const c = key(Math.floor(x / CELL), Math.floor(z / CELL)), list = cells.get(c);
    if (list) list.push(k); else cells.set(c, [k]);
  }
  // Calls fn with each trunk that may lie within `reach` of the box.
  const near = (x0, z0, x1, z1, reach, fn) => {
    x0 = Math.max(x0 - reach, minX); x1 = Math.min(x1 + reach, maxX); z0 = Math.max(z0 - reach, minZ); z1 = Math.min(z1 + reach, maxZ);
    if (x0 > x1 || z0 > z1) return;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (const k of cells.get(key(i, j)) ?? []) fn(k);
    }
  };
  const beside = (sets, room) => {
    for (const s of sets) {
      for (let n = 0; n + 3 < s.length; n += 4) {
        const ax = s[n], az = s[n + 1], dx = s[n + 2] - ax, dz = s[n + 3] - az, l2 = dx * dx + dz * dz;
        near(Math.min(ax, ax + dx), Math.min(az, az + dz), Math.max(ax, ax + dx), Math.max(az, az + dz), TRUNK.max + room, (k) => {
          const x = trunks[k] - ax, z = trunks[k + 1] - az;
          const t = l2 > 0 ? Math.min(Math.max((x * dx + z * dz) / l2, 0), 1) : 0;
          if (Math.hypot(x - dx * t, z - dz * t) < trunks[k + 2] + room) dropped[k / 3] = 1;
        });
      }
    }
  };
  beside(walls, ROOM.wall);
  beside(lines, ROOM.line);
  for (const s of others) {
    for (let n = 0; n + 2 < s.length; n += 3) {
      const x = s[n], z = s[n + 1], r = s[n + 2];
      near(x, z, x, z, r + TRUNK.max + ROOM.wall, (k) => {
        const ox = trunks[k], oz = trunks[k + 1], own = trunks[k + 2];
        if (Math.hypot(ox - x, oz - z) - own - r >= ROOM.wall) return;
        if (r > own || (r === own && (x < ox || (x === ox && z < oz)))) dropped[k / 3] = 1; // never itself
      });
    }
  }
  const out = [];
  for (let k = 0; k < trunks.length; k += 3) if (!dropped[k / 3]) out.push(trunks[k], trunks[k + 1], trunks[k + 2]);
  return Float32Array.from(out);
}
