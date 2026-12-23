// roofs.js: a building's roof as the tiles hold it, turned into faces, outline loops and steps in world metres, and the
// rules a roof has to keep. No DOM, no three.js, no Node.
//
// f = { v: [x, z, y, ...], f: [[vertex, ...], ...] }: x, z in decimetres from the same corner as the rings, y in
// centimetres above the record's y. Faces go the same way round as the outer ring (clockwise on a north-up map), so a
// face is on the right hand of anyone who walks its edges. Everything that compares positions or heights does so on
// these whole numbers, before any division.
import { clipRing, passageReach, pointInRing, ringArea, ringCentroid } from './poly.js';

const LOW = 150, HIGH = 7000; // cm: lowest vertex above the lowest ground, highest above the record's y

// A number for a point seen from above. Numbers, not strings: every building of a tile is decoded as it streams in.
// Exact for whole x and z up to 2^20 either way, which is far more than a tile.
const spot = (x, z) => x * 2097152 + z;

// The edges of every face, each in the direction its face runs. p and q number its two ends as seen from above.
function faceEdges({ v, f }) {
  const out = [], numbers = new Map();
  const number = (x, z) => {
    const at = spot(x, z);
    let n = numbers.get(at);
    if (n === undefined) numbers.set(at, (n = numbers.size));
    return n;
  };
  const at = new Array(v.length / 3);
  f.forEach((face, i) => face.forEach((a, n) => {
    const b = face[(n + 1) % face.length];
    const p = (at[a] ??= number(v[3 * a], v[3 * a + 1])), q = (at[b] ??= number(v[3 * b], v[3 * b + 1]));
    out.push({ x0: v[3 * a], z0: v[3 * a + 1], y0: v[3 * a + 2], x1: v[3 * b], z1: v[3 * b + 1], y1: v[3 * b + 2], face: i, p, q });
  }));
  return out;
}

// Edges by their ends as seen from above, so that the face on the other side of e is at .get(back(e)).
const ahead = (e) => e.p * 2097152 + e.q;
const back = (e) => e.q * 2097152 + e.p;
const byEnds = (edges) => new Map(edges.map((e) => [ahead(e), e]));

// The sign says which side of the line a to b the point p is on.
const turn = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
// True when p is on the segment a-b; `inside` leaves out the two ends.
const onSegment = (ax, az, bx, bz, px, pz, inside = false) => {
  const d = (px - ax) * (px - bx) + (pz - az) * (pz - bz);
  return turn(ax, az, bx, bz, px, pz) === 0 && (inside ? d < 0 : d <= 0);
};

// True when p is within 1 dm of the segment a-b.
function nearSegment(ax, az, bx, bz, px, pz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz, t = (px - ax) * dx + (pz - az) * dz;
  if (t <= 0) return (px - ax) ** 2 + (pz - az) ** 2 <= 1;
  if (t >= len2) return (px - bx) ** 2 + (pz - bz) ** 2 <= 1;
  return turn(ax, az, bx, bz, px, pz) ** 2 <= len2;
}

// Follows the outer edges (those with no face on the other side) along each ring, corner by corner. loops[k] holds the
// edges of ring k, each with `side`, the number of the ring's edge it lies on. `lost` names the rings where the edges
// stop before the next corner; `left` counts the outer edges that no ring took.
function ringLoops(edges, rings) {
  const all = byEnds(edges), from = new Map();
  let left = 0;
  for (const e of edges) {
    if (all.has(back(e))) continue;
    const key = spot(e.x0, e.z0);
    if (!from.has(key)) from.set(key, []);
    from.get(key).push(e);
    left++;
  }
  const lost = [];
  const loops = rings.map((ring, k) => {
    const loop = [];
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1];
      let x = ax, z = az;
      while (x !== bx || z !== bz) {
        // where two parts of the outline touch there are two ways on: take the one along this side
        const ways = from.get(spot(x, z)) ?? [];
        let at = -1, off = Infinity;
        ways.forEach((e, n) => {
          const d = Math.abs(turn(ax, az, bx, bz, e.x1, e.z1));
          if (d < off && nearSegment(ax, az, bx, bz, e.x1, e.z1)) { at = n; off = d; }
        });
        if (at < 0) { lost.push(k); return loop; }
        const [e] = ways.splice(at, 1);
        loop.push({ ...e, side: i / 2 });
        left--;
        x = e.x1; z = e.z1;
      }
    }
    return loop;
  });
  return { loops, lost, left };
}

// The unit normal of a face, pointing up (Newell's sum, so a face that is not quite flat gets its average).
function faceNormal(xz, y) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < y.length; i++) {
    const j = (i + 1) % y.length;
    const xi = xz[2 * i] - xz[0], zi = xz[2 * i + 1] - xz[1], yi = y[i] - y[0];
    const xj = xz[2 * j] - xz[0], zj = xz[2 * j + 1] - xz[1], yj = y[j] - y[0];
    nx -= (yi - yj) * (zi + zj);
    ny -= (zi - zj) * (xi + xj);
    nz -= (xi - xj) * (yi + yj);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l + 0, ny / l, nz / l + 0]; // + 0 turns -0 into 0
}

// Where two faces meet at different heights. Each stretch runs the way its higher face runs that edge, so the higher
// face is on the right hand and wall() (src/world/buildings.js), which faces left, faces the lower one.
function stepsOf(edges, X, Z, Y) {
  const all = byEnds(edges), out = [];
  for (const e of edges) {
    const o = all.get(back(e));
    if (!o) continue;
    const d0 = e.y0 - o.y1, d1 = e.y1 - o.y0; // how much higher this face is at each end
    if (d0 <= 0 && d1 <= 0) continue;         // the other face's turn, or no step
    // keep only the stretch where this face is higher; where it is not at an end, the two cross in between
    const cross = d0 / (d0 - d1), t0 = d0 < 0 ? cross : 0, t1 = d1 < 0 ? cross : 1;
    const along = (a, b, t) => (t === 0 ? a : t === 1 ? b : a + (b - a) * t);
    const hi = [Y(along(e.y0, e.y1, t0)), Y(along(e.y0, e.y1, t1))];
    out.push({
      x0: X(along(e.x0, e.x1, t0)), z0: Z(along(e.z0, e.z1, t0)), x1: X(along(e.x0, e.x1, t1)), z1: Z(along(e.z0, e.z1, t1)),
      hi, lo: [d0 < 0 ? hi[0] : Y(o.y1), d1 < 0 ? hi[1] : Y(o.y0)], face: e.face, other: o.face,
    });
  }
  return out;
}

// The roof in world metres. ox, oz is the corner the decimetres count from, base the record's y, rings the record's
// rings as the tile holds them.
//   faces: [{ xz, y, flat, normal }]
//   loops: per ring, { xz, y: [[y0, y1]], face, side }: the ring with the roof's extra points; for its edge n the roof
//          heights at both ends, the face above it and the number of the outline edge it lies on
//   steps: [{ x0, z0, x1, z1, hi: [y0, y1], lo: [y0, y1], face, other }]: see stepsOf; face is the higher one
export function decodeRoof(f, ox, oz, base, rings) {
  const X = (v) => ox + v / 10, Z = (v) => oz + v / 10, Y = (v) => base + v / 100;
  const faces = f.f.map((face) => {
    const xz = face.flatMap((i) => [X(f.v[3 * i]), Z(f.v[3 * i + 1])]);
    const y = face.map((i) => Y(f.v[3 * i + 2]));
    const flat = face.every((i) => f.v[3 * i + 2] === f.v[3 * face[0] + 2]);
    return { xz, y, flat, normal: flat ? [0, 1, 0] : faceNormal(xz, y) };
  });
  const edges = faceEdges(f);
  const loops = ringLoops(edges, rings).loops.map((loop) => ({
    xz: loop.flatMap((e) => [X(e.x0), Z(e.z0)]),
    y: loop.map((e) => [Y(e.y0), Y(e.y1)]),
    face: loop.map((e) => e.face),
    side: loop.map((e) => e.side),
  }));
  return { faces, loops, steps: stepsOf(edges, X, Z, Y) };
}

// The height of the face's plane at (x, z), never outside the face's own heights.
function heightOn({ xz, y, normal: [nx, ny, nz] }, x, z) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < y.length; i++) { cx += xz[2 * i] / y.length; cy += y[i] / y.length; cz += xz[2 * i + 1] / y.length; }
  const h = cy - (nx * (x - cx) + nz * (z - cz)) / ny;
  return Math.min(Math.max(...y), Math.max(Math.min(...y), h));
}

export function roofHeightAt(roof, x, z) {
  const face = roof.faces.find((f) => pointInRing(f.xz, x, z));
  return face ? heightOn(face, x, z) : null;
}

export function meanRoofHeight(roof) {
  let sum = 0, area = 0;
  for (const face of roof.faces) {
    const a = Math.abs(ringArea(face.xz)), [x, z] = ringCentroid(face.xz);
    sum += a * heightOn(face, x, z);
    area += a;
  }
  return sum / area;
}

// True when (x, z), in metres, is inside the ring or on its edge.
function onFace(ring, x, z) {
  if (pointInRing(ring, x, z)) return true;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], px = x - ring[j], pz = z - ring[j + 1];
    const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(px - t * dx, pz - t * dz) < 1e-6) return true;
  }
  return false;
}

// The lowest roof over the band of a passage ({ ax, az, bx, bz, w }, world metres); null where the band misses the roof.
export function lowestRoofOver(roof, gap) {
  const { ax, az, bx, bz } = passageReach(gap), L = Math.hypot(bx - ax, bz - az);
  if (L < 1e-6) return null;
  const nx = ((bz - az) / L) * (gap.w / 2), nz = (-(bx - ax) / L) * (gap.w / 2);
  const band = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
  let low = null;
  for (const face of roof.faces) {
    const under = clipRing(face.xz, band);
    if (!under || Math.abs(ringArea(under)) < 0.01) continue; // a face that only touches the band is not over it
    for (let i = 0; i < under.length; i += 2) {
      // clipping a face with a dent leaves points outside it, where its plane says nothing about the roof
      if (!onFace(face.xz, under[i], under[i + 1])) continue;
      const h = heightOn(face, under[i], under[i + 1]);
      if (low === null || h < low) low = h;
    }
  }
  return low;
}

// The rings where the outer edges turn back along a side of the outline by more than half a decimetre, measured along
// that side: the wall would overlap itself there. Less is what the grid may jog.
function turnedBack(loops, rings) {
  return loops.flatMap((loop, k) => {
    const ring = rings[k];
    let side = -1, done = 0; // how far along this side the loop has come
    const turns = loop.some((e) => {
      if (e.side !== side) { side = e.side; done = 0; }
      const i = 2 * side, j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1];
      const along = (e.x1 - ring[i]) * dx + (e.z1 - ring[i + 1]) * dz; // times the side's length, so it stays whole
      const goesBack = along < done && 4 * (done - along) ** 2 > dx * dx + dz * dz;
      done = along;
      return goesBack;
    });
    return turns ? [k] : [];
  });
}

// -- the rules ------------------------------------------------------------------------------

const whole = (list) => Array.isArray(list) && list.every(Number.isInteger);

// True when the ring ([x, z, ...]) meets itself: two edges that do not follow each other touch or cross, or two that
// do fold back onto each other.
function meetsItself(r) {
  const n = r.length / 2, at = (i) => [r[2 * (i % n)], r[2 * (i % n) + 1]];
  for (let i = 0; i < n; i++) {
    const [ax, az] = at(i), [bx, bz] = at(i + 1);
    const [px, pz] = at(i + n - 1);
    if (turn(ax, az, bx, bz, px, pz) === 0 && (px - ax) * (bx - ax) + (pz - az) * (bz - az) > 0) return true;
    for (let j = i + 2; j < n && (j + 1) % n !== i; j++) {
      const [cx, cz] = at(j), [dx, dz] = at(j + 1);
      if (turn(ax, az, bx, bz, cx, cz) * turn(ax, az, bx, bz, dx, dz) < 0 && turn(cx, cz, dx, dz, ax, az) * turn(cx, cz, dx, dz, bx, bz) < 0) return true;
      if (onSegment(ax, az, bx, bz, cx, cz) || onSegment(ax, az, bx, bz, dx, dz)
        || onSegment(cx, cz, dx, dz, ax, az) || onSegment(cx, cz, dx, dz, bx, bz)) return true;
    }
  }
  return false;
}

// What is wrong with a roof, as a list of sentences that start with the rule's number; empty when it is valid.
// rings and f as the tile holds them, y and y0 the record's, in metres.
export function roofProblems(rings, f, y, y0) {
  // 1. vertices and faces
  const v = f?.v, faces = f?.f, count = v?.length / 3;
  if (!whole(v) || !Number.isInteger(count) || !Array.isArray(faces) || !faces.length
    || !faces.every((face) => whole(face) && face.every((i) => i >= 0 && i < count))) return ['rule 1: the vertices or faces are not lists of whole numbers'];
  const found = [];
  const points = new Set();
  for (let i = 0; i < v.length; i += 3) points.add(`${v[i]},${v[i + 1]},${v[i + 2]}`);
  if (points.size !== count) found.push('rule 1: two vertices are the same');
  let twice = 0;
  faces.forEach((face, n) => {
    const xz = face.flatMap((i) => [v[3 * i], v[3 * i + 1]]);
    const corners = new Set(face.map((i) => `${v[3 * i]},${v[3 * i + 1]}`));
    const area = face.length < 3 ? 0 : 2 * ringArea(xz);
    twice += area;
    if (face.length < 3) found.push(`rule 1: face ${n} has fewer than 3 corners`);
    else if (corners.size !== face.length) found.push(`rule 1: face ${n} repeats a corner`);
    else if (area <= 0) found.push(`rule 1: face ${n} has no positive area`);
    else if (meetsItself(xz)) found.push(`rule 1: face ${n} crosses or touches itself`);
  });
  if (found.length) return found; // the later rules mean nothing for faces like these

  // 2. every edge is shared with one face, which runs it the other way, or is an outer edge
  const edges = faceEdges(f), all = byEnds(edges);
  if (all.size !== edges.length) found.push('rule 2: two faces run the same edge the same way');
  const corners = faces.flat().map((i) => [v[3 * i], v[3 * i + 1]]);
  for (const e of edges) {
    if (all.has(back(e))) continue;
    const c = corners.find(([x, z]) => onSegment(e.x0, e.z0, e.x1, e.z1, x, z, true));
    if (c) { found.push(`rule 2: a corner at ${c} lies in the middle of an edge of face ${e.face}`); break; }
  }

  // 3. the outer edges are one loop per ring of the outline
  const { loops, lost, left } = ringLoops(edges, rings);
  for (const k of turnedBack(loops, rings)) found.push(`rule 3: the outer edges turn back along ring ${k} of the outline`);
  for (const k of lost) found.push(`rule 3: the outer edges do not follow ring ${k} of the outline`);
  if (!lost.length && left) found.push(`rule 3: ${left} outer edges are not on the outline`);

  // 4. the areas
  const outline = 2 * rings.reduce((s, r) => s + ringArea(r), 0);
  if (100 * Math.abs(twice - outline) > outline) found.push(`rule 4: the faces cover ${twice / 200} m2, the outline ${outline / 200} m2`);

  // 5. heights, of the vertices the faces use
  const heights = faces.flat().map((i) => v[3 * i + 2]);
  const lowest = Math.min(...heights), highest = Math.max(...heights);
  if (lowest < Math.round((y0 - y) * 100) + LOW) found.push(`rule 5: a vertex is less than 1.5 m above the lowest ground (${lowest} cm from y)`);
  if (highest > HIGH) found.push(`rule 5: a vertex is more than 70 m above y (${highest} cm)`);
  return found;
}
