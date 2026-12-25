// drive-env.js: what stepCar asks of the world (drive.js says what each answers), from the store. Pure.
import { CARS, DRIVE } from '../shared/drive.js';
import { blockedAt, bodyCount, bodyOver, RIM } from '../shared/nodrive.js';
import { tileKey, TILE_SIZE } from '../shared/tilegrid.js';

const DRIVEN = new Set(['road', 'junction', 'deck']); // the road surfaces that are carriageway

const SQUARE = 16, REACH = 3; // m: the side of a square, and the widest circle (or half a car's diagonal) one answers for
const TOL = -0.01;            // m a car's body is tried inside its outline; less than 0, so outside it: a notch of kept
                              // ground narrower than the outline's points are apart is still found before the car is over it

// Whether the box of a ring comes within REACH of the square that starts at (x0, z0).
function reaches(ring, x0, z0) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]);
    minZ = Math.min(minZ, ring[i + 1]); maxZ = Math.max(maxZ, ring[i + 1]);
  }
  return maxX >= x0 - REACH && minX <= x0 + SQUARE + REACH && maxZ >= z0 - REACH && minZ <= z0 + SQUARE + REACH;
}

// noDrive and plain are the configured rings no car goes into; landmarks' walked floors are added to them from the
// tiles. The caller sets `env.others` to the circle set of the car that is not being driven.
export function driveEnv(store, { noDrive = [], plain = [], tileSize = TILE_SIZE }) {
  const b = store.worldBounds, m = DRIVE.edgeMargin;
  const carriageway = (x, z, maxY) => DRIVEN.has(store.roadAt(x, z, maxY)?.kind);

  // The areas near a point: of the configured ones and the floors of the 3 x 3 tiles (many hundreds of rings by a big
  // landmark), those whose box reaches the point's square. Kept by square until a tile's list of floors changes.
  const areas = [...noDrive, ...plain], seen = [], squares = new Map();
  const areasAt = (x, z, r) => {
    const near = store.tilesNear(x, z);
    let same = seen.length === near.length;
    for (let n = 0; same && n < near.length; n++) same = seen[n] === near[n].surfaces;
    if (!same) {
      seen.length = near.length;
      areas.length = noDrive.length + plain.length;
      for (let n = 0; n < near.length; n++) for (const floor of (seen[n] = near[n].surfaces) ?? []) areas.push(floor.ring);
      squares.clear();
    }
    if (r > REACH) return areas;
    const i = Math.floor(x / SQUARE), j = Math.floor(z / SQUARE), key = i * 100003 + j;
    let list = squares.get(key);
    if (!list) squares.set(key, (list = areas.filter((ring) => reaches(ring, i * SQUARE, j * SQUARE))));
    return list;
  };

  const rings = [...noDrive, ...plain];

  // Whether a part of the body of a car of this size at (x, z, yaw) is over ground that is kept from cars.
  const over = (x, z, yaw, y, { length, width }) => {
    const halfL = length / 2 - TOL, halfW = width / 2 - TOL;
    return bodyOver(x, z, yaw, halfL, halfW, areasAt(x, z, Math.hypot(halfL, halfW)), (px, pz) => carriageway(px, pz, y + DRIVE.rayUp));
  };

  // Whether neither front tyre, turned to `angle`, is over ground that is kept from cars.
  const wheelClear = ({ kind, x, z, yaw, gy }, angle) => {
    const { wheelbase, track, wheel, tyre } = CARS[kind], size = { length: 2 * wheel, width: tyre };
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), mx = x + (fx * wheelbase) / 2, mz = z + (fz * wheelbase) / 2;
    return [-1, 1].every((side) => !over(mx - (fz * side * track) / 2, mz + (fx * side * track) / 2, yaw + angle, gy, size));
  };

  return {
    others: undefined,
    over,
    wheelClear,
    // A front wheel that is turned stands out past the body, which is what is held off such ground: the angle the two
    // are drawn at is the car's steer, or as near to it as neither tyre is over.
    wheelAngle(car) {
      for (let n = 8; n > 0 && car.steer; n--) {
        const angle = (car.steer * n) / 8;
        if (wheelClear(car, angle)) return angle;
      }
      return 0;
    },
    // Whether a part of the body is in a configured ring at all, a road through it or not: no car is set down there.
    ringed(x, z, yaw, { length, width }) {
      return bodyOver(x, z, yaw, length / 2 - TOL, width / 2 - TOL, rings, () => false);
    },
    // How much of it is, to compare two places by.
    overBy(x, z, yaw, y, { length, width }) {
      const halfL = length / 2 - TOL, halfW = width / 2 - TOL;
      return bodyCount(x, z, yaw, halfL, halfW, areasAt(x, z, Math.hypot(halfL, halfW)), (px, pz) => carriageway(px, pz, y + DRIVE.rayUp));
    },
    ground(x, z, fromY) {
      const road = store.roadAt(x, z, fromY), land = store.heightAt(x, z);
      return { h: road && road.h > land ? road.h : land, paved: DRIVEN.has(road?.kind) || store.coverAt(x, z) === 'parking' };
    },
    beside(x, z, y, r) {
      const top = y + DRIVE.rayUp;
      return carriageway(x, z, top) || (r > 0 && RIM.some(([c, s]) => carriageway(x + c * r, z + s * r, top)));
    },
    solids: (x, z, y) => store.solidsNear(x, z, y),
    blocked(x, z, y, r) {
      const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize), key = tileKey(tx, tz);
      // a tile without files is plain land; one with files is not driven on before it is there
      if (store.has(key) && !store.tile(key)?.ready) return 'unloaded';
      if (x - r < b.minX + m || x + r > b.maxX - m || z - r < b.minZ + m || z + r > b.maxZ - m) return 'edge';
      if (store.inside(x, z, y)) return 'water';
      return blockedAt(x, z, r, areasAt(x, z, r), (px, pz) => carriageway(px, pz, y + DRIVE.rayUp)) ? 'keep' : null;
    },
  };
}
