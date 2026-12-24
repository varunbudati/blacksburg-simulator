// overlaps.js: the faces of a landmark that would flicker: of different colours or surfaces, looking the same way, over
// each other and no more than `apart` metres from one another. toLocal turns world x and z into the model's own, to say
// where.
export function overlaps(geometry, toLocal, apart = 0.003) {
  const P = geometry.attributes.position.array, C = geometry.attributes.color.array, ix = geometry.index.array;
  const M = geometry.attributes.aMat?.array; // the surface, in the Realistic look
  const tris = [], cells = new Map();
  for (let t = 0; t < ix.length; t += 3) {
    const v = [0, 1, 2].map(k => [P[3 * ix[t + k]], P[3 * ix[t + k] + 1], P[3 * ix[t + k] + 2]]);
    const u = v[1].map((x, k) => x - v[0][k]), w = v[2].map((x, k) => x - v[0][k]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n);
    if (l < 1e-6) continue;
    n = n.map(x => x / l);
    const min = [0, 1, 2].map(k => Math.min(v[0][k], v[1][k], v[2][k])), max = [0, 1, 2].map(k => Math.max(v[0][k], v[1][k], v[2][k]));
    const i = 3 * ix[t], colour = [C[i], C[i + 1], C[i + 2], ...(M ? [M[i], M[i + 1], M[i + 2]] : [])];
    const tri = { v, n, min, max, colour };
    const id = tris.push(tri) - 1;
    for (let x = Math.floor(min[0]); x <= Math.floor(max[0]); x++) {
      for (let z = Math.floor(min[2]); z <= Math.floor(max[2]); z++) {
        if (!cells.has(`${x},${z}`)) cells.set(`${x},${z}`, []);
        cells.get(`${x},${z}`).push(id);
      }
    }
  }
  // the area two triangles share, seen along the normal of the first: one cut to the inside of the other
  const shared = (p, q) => {
    const drop = p.n.map(Math.abs).indexOf(Math.max(...p.n.map(Math.abs)));
    const flat = v => v.filter((_, k) => k !== drop);
    const turn = ([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const clip = q.v.map(flat);
    if (turn(clip) < 0) clip.reverse();
    let out = p.v.map(flat);
    for (let e = 0; e < 3 && out.length; e++) {
      const a = clip[e], b = clip[(e + 1) % 3];
      const side = c => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
      const next = [];
      out.forEach((c, i) => {
        const d = out[(i + 1) % out.length], sc = side(c), sd = side(d);
        if (sc >= 0) next.push(c);
        if ((sc >= 0) !== (sd >= 0)) next.push(c.map((x, k) => x + ((d[k] - x) * sc) / (sc - sd)));
      });
      out = next;
    }
    let area = 0;
    for (let i = 1; i + 1 < out.length; i++) area += Math.abs(turn([out[0], out[i], out[i + 1]])) / 2;
    return area / Math.abs(p.n[drop]);
  };
  const seen = new Set(), found = [];
  for (const ids of cells.values()) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const p = tris[ids[i]], q = tris[ids[j]];
        if (p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2] < 0.9999) continue;
        if ([0, 1, 2].some(k => p.min[k] > q.max[k] + apart || q.min[k] > p.max[k] + apart)) continue;
        if (p.colour.every((x, k) => Math.abs(x - q.colour[k]) < 0.004)) continue;
        if (q.v.some(v => Math.abs(p.n[0] * (v[0] - p.v[0][0]) + p.n[1] * (v[1] - p.v[0][1]) + p.n[2] * (v[2] - p.v[0][2])) > apart)) continue;
        const key = ids[i] * 100000 + ids[j];
        if (seen.has(key)) continue;
        seen.add(key);
        const area = shared(p, q);
        if (area > 0.002) {
          const c = [0, 1, 2].map(k => (p.min[k] + p.max[k]) / 2), [a, b] = toLocal(c[0], c[2]);
          found.push({ a, b, h: c[1], up: p.n[1], n: p.n, area });
        }
      }
    }
  }
  return found;
}
