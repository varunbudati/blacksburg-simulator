// The ray test of the hand-built models, shared: from viewpoints outside, no ray may reach the back of a surface before
// a front one. Rays go past every edge where a surface stops, and at random points all through the model's box.
import { rayTree, rimEdges, seeded } from './rays.js';

// Flat pieces a few centimetres proud of a wall, with no sides (glass, mullions): seen edge-on from beyond the wall's
// corner they are simply not there. Recognised by the wall right behind, facing the same way.
export const flatDressing = (cast, point, normal) => cast(point.map((v, k) => v - normal[k] * 1e-4), normal.map(v => -v), 0.2).front < 0.2;

function boxOf(geometry) {
  const p = geometry.attributes.position.array, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const i of geometry.index.array) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[3 * i + k]); max[k] = Math.max(max[k], p[3 * i + k]); }
  return { min, max };
}

// `count` points round the model, each at a walker's eye and again from above it.
export function eyesRound(geometry, heightAt = null, count = 24) {
  const { min, max } = boxOf(geometry), cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  const radius = Math.hypot(max[0] - min[0], max[2] - min[2]) / 2 + 12, eyes = [];
  for (let i = 0; i < count; i++) {
    const a = ((i + 0.25) * 2 * Math.PI) / count, x = cx + radius * Math.cos(a), z = cz + radius * Math.sin(a);
    eyes.push([x, (heightAt ? heightAt(x, z) : min[1]) + 1.7, z], [x, max[1] + 25, z]);
  }
  return eyes;
}

// { rays, leaks }: `leaks` has a line for each metre of the model where something got through. With `heightAt`, a ray
// that dips under the ground on the way does not count. `open` are tests (cast, point, normal) of what may be seen from behind.
export function watertight(geometry, { heightAt = null, eyes = eyesRound(geometry, heightAt), open = [flatDressing], samples = 8000, step = 0.9, seed = 1 } = {}) {
  const cast = rayTree(geometry), random = seeded(seed), { min, max } = boxOf(geometry), bad = [];
  const ix = geometry.index.array, pos = geometry.attributes.position.array;
  let rays = 0;
  const underground = (eye, d, far) => {
    if (!heightAt) return false;
    for (let t = 0.5; t < far + 0.5; t += 0.5) {
      const s = Math.min(t, far);
      if (eye[1] + d[1] * s < heightAt(eye[0] + d[0] * s, eye[2] + d[2] * s) - 0.02) return true;
    }
    return false;
  };
  const look = (eye, at) => {
    const d = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], far = Math.hypot(...d);
    for (let k = 0; k < 3; k++) d[k] /= far;
    const hit = cast(eye, d);
    rays++;
    if (!(hit.back < hit.front - 0.002)) return;
    const dist = hit.back, tri = hit.backTri;
    if (underground(eye, d, dist)) return;
    const point = eye.map((v, k) => v + d[k] * dist);
    // the way the triangle faces, from its corners (the normals stored for light can differ)
    const [a, b, c] = [0, 1, 2].map(v => [0, 1, 2].map(k => pos[3 * ix[3 * tri + v] + k]));
    const e1 = b.map((v, k) => v - a[k]), e2 = c.map((v, k) => v - a[k]);
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const size = Math.hypot(...cross), normal = cross.map(v => v / size);
    if (open.some(holds => holds(cast, point, normal))) return;
    bad.push([point, eye]);
  };
  const any = () => eyes[Math.floor(random() * eyes.length)];
  for (const [a, b] of rimEdges(geometry, cast)) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let t = random() * step; t < length; t += step) {
      const at = a.map((v, k) => v + ((b[k] - v) * t) / length + (random() - 0.5) * 0.05);
      for (let n = 0; n < 3; n++) look(any(), at);
    }
  }
  for (let i = 0; i < samples; i++) {
    const at = [0, 1, 2].map(k => min[k] + (max[k] - min[k]) * random());
    for (let n = 0; n < 4; n++) look(any(), at);
  }
  const metre = p => p.map(Math.round).join(',');
  const leaks = [...new Map(bad.map(([p, eye]) => [metre(p), `at ${p.map(v => v.toFixed(2)).join(' ')} from ${eye.map(Math.round).join(' ')}`])).values()];
  return { rays, leaks };
}
