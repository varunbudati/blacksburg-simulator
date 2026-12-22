// A hit this far outside a front face still counts (0.1 mm on a 5 m triangle): positions are single precision, so two
// triangles that share an edge can miss each other by less than any pixel. Back faces get no such margin.
const EDGE = 2e-5;

// A small ray tree over a mesh's triangles, so a test can cast hundreds of thousands of rays at it.
export function rayTree(geometry) {
  const p = geometry.attributes.position.array, ix = geometry.index.array, count = ix.length / 3;
  const T = new Float64Array(count * 9), centre = new Float64Array(count * 3);
  for (let t = 0; t < count; t++) {
    for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) T[9 * t + 3 * v + k] = p[3 * ix[3 * t + v] + k];
    for (let k = 0; k < 3; k++) centre[3 * t + k] = (T[9 * t + k] + T[9 * t + 3 + k] + T[9 * t + 6 + k]) / 3;
  }
  const build = list => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (let i = 0; i < 9; i++) { const k = i % 3, v = T[9 * t + i]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    if (list.length <= 6) return { min, max, list };
    const size = max.map((v, k) => v - min[k]), axis = size.indexOf(Math.max(...size));
    list.sort((a, b) => centre[3 * a + axis] - centre[3 * b + axis]);
    return { min, max, a: build(list.slice(0, list.length >> 1)), b: build(list.slice(list.length >> 1)) };
  };
  const root = build([...Array(count).keys()]);

  // The nearest front-facing and back-facing hits of the ray from o along the unit vector d, up to `far`.
  const out = { front: Infinity, back: Infinity, frontTri: -1, backTri: -1 };
  const stack = [];
  return function cast(o, d, far = Infinity) {
    out.front = out.back = far; out.frontTri = out.backTri = -1;
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    stack.length = 0; stack.push(root);
    while (stack.length) {
      const node = stack.pop();
      let near = 0, away = Math.min(out.front, out.back) + 0.01;
      for (let k = 0; k < 3 && near <= away; k++) {
        let a = (node.min[k] - o[k]) * inv[k], b = (node.max[k] - o[k]) * inv[k];
        if (a > b) [a, b] = [b, a];
        if (a > near) near = a;
        if (b < away) away = b;
      }
      if (near > away) continue;
      if (!node.list) { stack.push(node.a, node.b); continue; }
      for (const t of node.list) {
        const i = 9 * t;
        const ax = T[i], ay = T[i + 1], az = T[i + 2];
        const ux = T[i + 3] - ax, uy = T[i + 4] - ay, uz = T[i + 5] - az, vx = T[i + 6] - ax, vy = T[i + 7] - ay, vz = T[i + 8] - az;
        const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx;
        const det = ux * px + uy * py + uz * pz; // positive when the ray meets the front of the triangle
        if (det > -1e-12 && det < 1e-12) continue;
        const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
        const s = (sx * px + sy * py + sz * pz) / det, margin = det > 0 ? EDGE : -EDGE;
        if (s < -margin || s > 1 + margin) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
        const r = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (r < -margin || s + r > 1 + margin) continue;
        const dist = (vx * qx + vy * qy + vz * qz) / det;
        if (dist <= 1e-6) continue;
        if (det > 0) { if (dist < out.front) { out.front = dist; out.frontTri = t; } }
        else if (dist < out.back) { out.back = dist; out.backTri = t; }
      }
    }
    return out;
  };
}

// The edges where a flat surface stops: where cracks can be. An edge with more of the same plane just beyond it (the joint
// between two stone blocks) is not one. Returns [[ax, ay, az], [bx, by, bz]] pairs.
export function rimEdges(geometry, cast) {
  const p = geometry.attributes.position.array, ix = geometry.index.array, edges = [];
  for (let t = 0; t < ix.length; t += 3) {
    const v = [0, 1, 2].map(k => [p[3 * ix[t + k]], p[3 * ix[t + k] + 1], p[3 * ix[t + k] + 2]]);
    const u = v[1].map((c, k) => c - v[0][k]), w = v[2].map((c, k) => c - v[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const nl = Math.hypot(...n);
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3];
      const along = b.map((x, k) => x - a[k]), length = Math.hypot(...along);
      if (length < 0.05) continue;
      // in the plane, square to the edge, away from the third corner
      let side = [along[1] * n[2] - along[2] * n[1], along[2] * n[0] - along[0] * n[2], along[0] * n[1] - along[1] * n[0]];
      const sl = Math.hypot(...side);
      side = side.map(x => x / sl);
      if (side.reduce((sum, x, k) => sum + x * (c[k] - a[k]), 0) > 0) side = side.map(x => -x);
      const unit = n.map(x => x / nl);
      const covered = [0.25, 0.5, 0.75].every(f => {
        const from = a.map((x, k) => x + along[k] * f + side[k] * 0.004 + unit[k] * 0.002);
        const hit = cast(from, unit.map(x => -x), 0.004);
        return hit.front < 0.004;
      });
      if (!covered) edges.push([a, b]);
    }
  }
  return edges;
}

// 0..1, the same sequence on every run.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
