// nodrive.js: where no car goes. An area is a flat world ring [x, z, ...]; a carriageway that runs into one stays open.
// Pure.
import { pointInRing } from './poly.js';

export const RIM = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

const boxes = new WeakMap(); // ring -> [minX, minZ, maxX, maxZ]: most questions are far from every area
function boxOf(ring) {
  let b = boxes.get(ring);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      b[0] = Math.min(b[0], ring[i]); b[1] = Math.min(b[1], ring[i + 1]);
      b[2] = Math.max(b[2], ring[i]); b[3] = Math.max(b[3], ring[i + 1]);
    }
    boxes.set(ring, b);
  }
  return b;
}

// True where the circle of radius r reaches into an area at a point that is not on a carriageway: the centre and eight
// points of the rim are tried. onRoad(x, z) says what is carriageway.
export function blockedAt(x, z, r, areas, onRoad) {
  for (const ring of areas) {
    const b = boxOf(ring);
    if (x + r < b[0] || x - r > b[2] || z + r < b[1] || z - r > b[3]) continue;
    if (pointInRing(ring, x, z) && !onRoad(x, z)) return true;
    if (r <= 0) continue;
    for (const [c, s] of RIM) {
      const px = x + c * r, pz = z + s * r;
      if (pointInRing(ring, px, pz) && !onRoad(px, pz)) return true;
    }
  }
  return false;
}

// The same for a car's body, a rectangle halfLength along `yaw` (0 north, clockwise) by halfWidth across, about (x, z):
// true where a part of it is in an area and not on a carriageway. Its outline is tried STEP apart, the corners among
// them, and on both sides of where an area's edge crosses it, so that a sliver left beside a carriageway is found; and the
// corners an area turns inside it: an area cuts deepest into a rectangle at one of these.
const STEP = 0.02;
export function bodyOver(x, z, yaw, halfLength, halfWidth, areas, onRoad) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), reach = Math.hypot(halfLength, halfWidth);
  for (const ring of areas) {
    const b = boxOf(ring);
    if (x + reach < b[0] || x - reach > b[2] || z + reach < b[1] || z - reach > b[3]) continue;
    // whether an edge of the area comes to the rectangle, and whether its middle is in the area
    let crosses = false, inside = false;
    cuts.length = 0;
    for (const line of sides) line.length = 0;
    let pu = 0, pv = 0;
    for (let n = 0; n <= ring.length; n += 2) {
      const i = n % ring.length, dx = ring[i] - x, dz = ring[i + 1] - z;
      const u = dx * fx + dz * fz, v = dz * fx - dx * fz; // the corner of the area, along the car and to its right
      if (n > 0) {
        if ((pv > 0) !== (v > 0) && pu + ((u - pu) * -pv) / (v - pv) > 0) inside = !inside;
        // where the area's edge crosses the lines of the four sides: what is in the area along a side follows from these
        for (let k = 0; k < 2; k++) {
          const c = k ? halfWidth : -halfWidth;
          if ((pv > c) !== (v > c)) sides[k].push(pu + ((u - pu) * (c - pv)) / (v - pv));
          const d = k ? halfLength : -halfLength;
          if ((pu > d) !== (u > d)) sides[2 + k].push(pv + ((v - pv) * (d - pu)) / (u - pu));
        }
        if (meets(pu, pv, u, v, halfLength, halfWidth)) {
          crosses = true;
          for (const t of span) cuts.push(pu + (u - pu) * t, pv + (v - pv) * t);
        }
        if (Math.abs(u) <= halfLength && Math.abs(v) <= halfWidth && !onRoad(ring[i], ring[i + 1])) return true;
      }
      pu = u; pv = v;
    }
    if (!crosses && !inside) continue;
    const over = (u, v) => {
      const px = x + fx * u - fz * v, pz = z + fz * u + fx * v;
      return (!crosses || pointInRing(ring, px, pz)) && !onRoad(px, pz);
    };
    // whether the point t along side k is in the area: an odd number of its crossings lie further on
    const within = (k, t) => {
      const line = sides[k];
      let odd = false;
      for (let n = 0; n < line.length; n++) if (line[n] > t) odd = !odd;
      return odd;
    };
    const off = (u, v) => !onRoad(x + fx * u - fz * v, z + fz * u + fx * v);
    const nu = Math.ceil((2 * halfLength) / STEP), nv = Math.ceil((2 * halfWidth) / STEP);
    for (let i = 0; i <= nu; i++) {
      const u = -halfLength + (2 * halfLength * i) / nu;
      if ((within(0, u) && off(u, -halfWidth)) || (within(1, u) && off(u, halfWidth))) return true;
    }
    for (let i = 1; i < nv; i++) {
      const v = -halfWidth + (2 * halfWidth * i) / nv;
      if ((within(2, v) && off(-halfLength, v)) || (within(3, v) && off(halfLength, v))) return true;
    }
    if (over(0, 0)) return true;
    for (let i = 0; i < cuts.length; i += 2) {
      const u = cuts[i], v = cuts[i + 1];
      if (halfWidth - Math.abs(v) < 1e-9) {
        if (over(Math.max(u - NUDGE, -halfLength), v) || over(Math.min(u + NUDGE, halfLength), v)) return true;
      } else if (halfLength - Math.abs(u) < 1e-9) {
        if (over(u, Math.max(v - NUDGE, -halfWidth)) || over(u, Math.min(v + NUDGE, halfWidth))) return true;
      }
    }
  }
  return false;
}

const NUDGE = 0.005;
const cuts = [], span = [0, 1], sides = [[], [], [], []];

// Whether the segment (u0, v0)-(u1, v1) has a point within |u| <= a, |v| <= b; `span` takes the part of it that does.
function meets(u0, v0, u1, v1, a, b) {
  let t0 = 0, t1 = 1;
  for (let axis = 0; axis < 2; axis++) {
    const from = axis ? v0 : u0, by = (axis ? v1 : u1) - from, most = axis ? b : a;
    if (by === 0) { if (from < -most || from > most) return false; continue; }
    let near = (-most - from) / by, far = (most - from) / by;
    if (near > far) { const s = near; near = far; far = s; }
    if (near > t0) t0 = near;
    if (far < t1) t1 = far;
    if (t0 > t1) return false;
  }
  span[0] = t0; span[1] = t1;
  return true;
}

// How much of the same rectangle is over kept ground: the points of a grid of it, edges included, SPACE apart at most.
// Two places of a car are compared by it, so that one that stands over such ground already goes no further in.
const SPACE = 0.12;
export function bodyCount(x, z, yaw, halfLength, halfWidth, areas, onRoad) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), reach = Math.hypot(halfLength, halfWidth);
  const near = areas.filter((ring) => {
    const b = boxOf(ring);
    return !(x + reach < b[0] || x - reach > b[2] || z + reach < b[1] || z - reach > b[3]);
  });
  if (!near.length) return 0;
  const nu = Math.ceil((2 * halfLength) / SPACE), nv = Math.ceil((2 * halfWidth) / SPACE);
  let count = 0;
  for (let i = 0; i <= nu; i++) {
    const u = -halfLength + (2 * halfLength * i) / nu;
    for (let j = 0; j <= nv; j++) {
      const v = -halfWidth + (2 * halfWidth * j) / nv;
      const px = x + fx * u - fz * v, pz = z + fz * u + fx * v;
      if (near.some((ring) => pointInRing(ring, px, pz)) && !onRoad(px, pz)) count++;
    }
  }
  return count;
}
