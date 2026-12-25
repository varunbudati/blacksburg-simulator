// car-walls.js: what a car is pushed out of, kept in a grid so that a substep looks only at what is near. Pure.
// A wall set is a flat array of x0, z0, x1, z1 as in collide.js; a circle set is a flat array of x, z, r (tree trunks,
// cars). World metres.

export const CELL = 16;
const PASSES = 2;       // as resolveCircle: a corner of two walls settles
const key = (i, j) => i * 100003 + j;

// The grid of some wall sets, circle sets and box sets. A box set is a flat array of x, z, yaw, half length, half width,
// y, height (parked cars). The arrays are kept, not copied: a grid is built again when they change.
export function makeGrid(wallSets, circleSets = [], boxSets = []) {
  const walls = [], circles = [], boxes = [], wallCells = new Map(), circleCells = new Map(), boxCells = new Map();
  const file = (cells, index, x0, z0, x1, z1) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = key(i, j), list = cells.get(k);
        if (list) list.push(index); else cells.set(k, [index]);
      }
    }
  };
  for (const w of wallSets) {
    for (let i = 0; i + 3 < w.length; i += 4) {
      const ax = w[i], az = w[i + 1], bx = w[i + 2], bz = w[i + 3];
      file(wallCells, walls.length / 4, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
      walls.push(ax, az, bx, bz);
    }
  }
  for (const c of circleSets) {
    for (let i = 0; i + 2 < c.length; i += 3) {
      const x = c[i], z = c[i + 1], r = c[i + 2];
      file(circleCells, circles.length / 3, x - r, z - r, x + r, z + r);
      circles.push(x, z, r);
    }
  }
  for (const b of boxSets) {
    for (let i = 0; i + 6 < b.length; i += 7) {
      const x = b[i], z = b[i + 1], reach = Math.hypot(b[i + 3], b[i + 4]);
      file(boxCells, boxes.length, x - reach, z - reach, x + reach, z + reach);
      boxes.push([x, z, b[i + 2], b[i + 3], b[i + 4]]);
    }
  }
  return {
    walls, circles, boxes, wallCells, circleCells, boxCells,
    seenWall: new Uint32Array(walls.length / 4), seenCircle: new Uint32Array(circles.length / 3), seenBox: new Uint32Array(boxes.length), stamp: 0,
  };
}

// What the cells under a square name, each once and in the order it was given, written into `out`.
const nearWalls = [], nearCircles = [], nearBoxes = [];
function gather(cells, seen, stamp, x, z, reach, out) {
  out.length = 0;
  for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
    for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
      const list = cells.get(key(i, j));
      if (!list) continue;
      for (const n of list) {
        if (seen[n] === stamp) continue;
        seen[n] = stamp;
        let at = out.length;
        while (at > 0 && out[at - 1] > n) { out[at] = out[at - 1]; at--; }
        out[at] = n;
      }
    }
  }
  return out;
}

// Push a circle out along the line from the centre of another; on that centre, toward +x.
function outOfCircle(at, r, list, i) {
  const dx = at[0] - list[i], dz = at[1] - list[i + 1], reach = r + list[i + 2], d2 = dx * dx + dz * dz;
  if (d2 >= reach * reach) return false;
  const d = Math.sqrt(d2);
  if (d > 1e-9) { at[0] += dx * ((reach - d) / d); at[1] += dz * ((reach - d) / d); } else at[0] += reach;
  return true;
}

// The walls of the grid that hold a car no longer, as a set of their numbers, or null: when one crosses its middle line,
// from (ax, az) to (bx, bz), those that cross it and those within r of either end or of the middle (the rest of the
// same rail). A wall through a car cannot be pushed away from it: the car's two ends are on its two sides.
export function crossed(grid, ax, az, bx, bz, r = 0) {
  const { walls } = grid, mx = (ax + bx) / 2, mz = (az + bz) / 2;
  let found = null;
  gather(grid.wallCells, grid.seenWall, ++grid.stamp, mx, mz, Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / 2 + r, nearWalls);
  const side = (px, pz, qx, qz, x, z) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  for (const n of nearWalls) {
    const i = 4 * n, cx = walls[i], cz = walls[i + 1], dx = walls[i + 2], dz = walls[i + 3];
    if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) (found ??= new Set()).add(n);
  }
  if (!found) return null;
  for (const n of nearWalls) {
    const i = 4 * n, cx = walls[i], cz = walls[i + 1], dx = walls[i + 2] - cx, dz = walls[i + 3] - cz, l2 = dx * dx + dz * dz;
    for (const [px, pz] of [[ax, az], [mx, mz], [bx, bz]]) {
      const t = l2 > 0 ? Math.min(Math.max(((px - cx) * dx + (pz - cz) * dz) / l2, 0), 1) : 0;
      if (Math.hypot(px - cx - dx * t, pz - cz - dz * t) < r) found.add(n);
    }
  }
  return found;
}

// The circle of radius r at (x, z), pushed out of the walls and circles of the grid, and of `others`, a circle set too
// small or too changeable to file. In each pass the walls have the last word. Against walls alone it answers as resolveCircle over the same sets.
// `skip`, optional: a set of wall numbers, as `crossed` gives them, that are left out.
export function push(grid, x, z, r, others, skip) {
  grid.stamp++;
  const reach = 3 * r + 1; // room for what the pushes themselves bring within reach
  const { walls, circles } = grid;
  gather(grid.wallCells, grid.seenWall, grid.stamp, x, z, reach, nearWalls);
  gather(grid.circleCells, grid.seenCircle, grid.stamp, x, z, reach, nearCircles);
  gather(grid.boxCells, grid.seenBox, grid.stamp, x, z, reach, nearBoxes);
  const at = [x, z], r2 = r * r;
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (const n of nearCircles) moved = outOfCircle(at, r, circles, 3 * n) || moved;
    if (others) for (let i = 0; i + 2 < others.length; i += 3) moved = outOfCircle(at, r, others, i) || moved;
    for (const n of nearBoxes) {
      const out = outOfBox(at[0], at[1], r, ...grid.boxes[n]);
      if (out) { at[0] = out[0]; at[1] = out[1]; moved = true; }
    }
    for (const n of nearWalls) {
      if (skip?.has(n)) continue;
      const i = 4 * n, ax = walls[i], az = walls[i + 1], bx = walls[i + 2], bz = walls[i + 3];
      const px0 = at[0], pz0 = at[1];
      if ((px0 + r < ax && px0 + r < bx) || (px0 - r > ax && px0 - r > bx) || (pz0 + r < az && pz0 + r < bz) || (pz0 - r > az && pz0 - r > bz)) continue;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((px0 - ax) * dx + (pz0 - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = px0 - (ax + dx * t), pz = pz0 - (az + dz * t), d2 = px * px + pz * pz;
      if (d2 >= r2) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-9) { const k = (r - d) / d; at[0] += px * k; at[1] += pz * k; }
      else { const l = Math.sqrt(l2) || 1; at[0] += (dz / l) * r; at[1] += (-dx / l) * r; }
      moved = true;
    }
    if (!moved) break;
  }
  return at;
}

// How far, as [x, z], the rectangle round (x, z), halfLength along `yaw` by halfWidth across (a car's outline), has to move
// to be out of the box `box`, by the shorter way out, or null when the two are apart. By the lines along the sides of both:
// on one of the four the two overlap least.
function boxOut(x, z, yaw, halfLength, halfWidth, [cx, cz, turn, length, width]) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), gx = Math.sin(turn), gz = -Math.cos(turn);
  let least = Infinity, out = null;
  for (const [ax, az] of [[fx, fz], [-fz, fx], [gx, gz], [-gz, gx]]) {
    const apart = (x - cx) * ax + (z - cz) * az;
    const reach = halfLength * Math.abs(fx * ax + fz * az) + halfWidth * Math.abs(fx * az - fz * ax)
      + length * Math.abs(gx * ax + gz * az) + width * Math.abs(gx * az - gz * ax);
    const over = reach - Math.abs(apart);
    if (over <= 1e-9) return null;
    if (over < least) { least = over; out = apart < 0 ? [-ax * over, -az * over] : [ax * over, az * over]; }
  }
  return out;
}

// The same for every box of the grid that the rectangle reaches: a list of the moves that take it out of them, each from
// where the ones before have left it. Circles leave a car's corners, and what is between them, uncovered. others,
// optional: boxes too changeable to file, [x, z, yaw, half length, half width] each: the moving cars.
const nearOutlines = [];
export function pushOutline(grid, x, z, yaw, halfLength, halfWidth, others) {
  gather(grid.boxCells, grid.seenBox, ++grid.stamp, x, z, Math.hypot(halfLength, halfWidth) + 0.5, nearOutlines);
  const moves = [];
  const off = (box) => {
    const out = boxOut(x, z, yaw, halfLength, halfWidth, box);
    if (!out) return;
    x += out[0]; z += out[1];
    moves.push(out);
  };
  for (const n of nearOutlines) off(grid.boxes[n]);
  for (let i = 0; i < (others?.length ?? 0); i++) off(others[i]);
  return moves;
}

// Where a circle of radius r at (x, z) comes to when pushed out of the rectangle round (cx, cz), halfLength along `yaw`
// (0 north, clockwise) by halfWidth across, or null when it is clear of it. A car's outline, for one who walks.
export function outOfBox(x, z, r, cx, cz, yaw, halfLength, halfWidth) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), dx = x - cx, dz = z - cz;
  let u = dx * fx + dz * fz, v = dz * fx - dx * fz; // along the car and to its right
  const nu = Math.min(Math.max(u, -halfLength), halfLength), nv = Math.min(Math.max(v, -halfWidth), halfWidth);
  const d = Math.hypot(u - nu, v - nv);
  if (d >= r - 1e-9) return null;
  if (d > 1e-9) { u = nu + ((u - nu) * r) / d; v = nv + ((v - nv) * r) / d; }
  else if (halfLength - Math.abs(u) < halfWidth - Math.abs(v)) u = (u < 0 ? -1 : 1) * (halfLength + r);
  else v = (v < 0 ? -1 : 1) * (halfWidth + r);
  return [cx + fx * u - fz * v, cz + fz * u + fx * v];
}
