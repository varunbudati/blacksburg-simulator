// Plane geometry on flat [x, z, x, z, ...] arrays. Rings are open: the closing edge is implied.
// No DOM, no three.js, no Node.

// Shoelace sum on (x, z). Positive when the ring runs clockwise on a north-up map (z grows south).
export function ringArea(f) {
  let s = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) s += f[j] * f[i + 1] - f[i] * f[j + 1];
  return s / 2;
}

export function ringCentroid(f) {
  const n = f.length;
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const cr = f[j] * f[i + 1] - f[i] * f[j + 1];
    a += cr;
    cx += (f[j] + f[i]) * cr;
    cz += (f[j + 1] + f[i + 1]) * cr;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sz = 0;
    for (let i = 0; i < n; i += 2) { sx += f[i]; sz += f[i + 1]; }
    return [sx / (n / 2), sz / (n / 2)];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

// Even-odd: a point inside a hole, or inside an island of a hole, is counted by crossings alone.
export function pointInRings(rings, x, z) {
  let inside = false;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const zi = f[i + 1], zj = f[j + 1];
      if ((zi > z) !== (zj > z) && x < ((f[j] - f[i]) * (z - zi)) / (zj - zi) + f[i]) inside = !inside;
    }
  }
  return inside;
}

// The same for one ring, with no array to make: for code that runs every frame.
export function pointInRing(f, x, z) {
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const zi = f[i + 1], zj = f[j + 1];
    if ((zi > z) !== (zj > z) && x < ((f[j] - f[i]) * (z - zi)) / (zj - zi) + f[i]) inside = !inside;
  }
  return inside;
}

// A point for which pointInRings is true: the middle of the widest span on a few scan lines.
export function pointInside(rings) {
  let minZ = Infinity, maxZ = -Infinity;
  for (const f of rings) for (let i = 1; i < f.length; i += 2) { minZ = Math.min(minZ, f[i]); maxZ = Math.max(maxZ, f[i]); }
  let best = null, bestW = -1;
  for (const t of [0.5, 0.37, 0.63, 0.25, 0.75, 0.13, 0.87, 0.31, 0.69]) {
    const z = minZ + (maxZ - minZ) * t + 1e-7;
    const xs = [];
    for (const f of rings) {
      for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
        const zi = f[i + 1], zj = f[j + 1];
        if ((zi > z) !== (zj > z)) xs.push(((f[j] - f[i]) * (z - zi)) / (zj - zi) + f[i]);
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      if (w > bestW) { bestW = w; best = [(xs[k] + xs[k + 1]) / 2, z]; }
    }
  }
  if (best && pointInRings(rings, best[0], best[1])) return best;
  const f = rings[0];
  return [f[0], f[1]];
}

function dpRange(f, lo, hi, tol, keep) {
  const stack = [[lo, hi]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const ax = f[2 * a], az = f[2 * a + 1], dx = f[2 * b] - ax, dz = f[2 * b + 1] - az;
    const l2 = dx * dx + dz * dz;
    let far = -1, fd = t2;
    for (let i = a + 1; i < b; i++) {
      const px = f[2 * i] - ax, pz = f[2 * i + 1] - az;
      let d2;
      if (l2 === 0) d2 = px * px + pz * pz;
      else {
        const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / l2));
        const ex = px - t * dx, ez = pz - t * dz;
        d2 = ex * ex + ez * ez;
      }
      if (d2 > fd) { fd = d2; far = i; }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
}

// Douglas-Peucker. A closed ring (open representation) is split at the vertex farthest from vertex 0.
export function simplifyDP(f, tol, closed) {
  const n = f.length / 2;
  if (n < 3) return f.slice();
  const keep = new Uint8Array(n);
  if (!closed) {
    keep[0] = 1; keep[n - 1] = 1;
    dpRange(f, 0, n - 1, tol, keep);
  } else {
    let k = 1, kd = -1;
    for (let i = 1; i < n; i++) {
      const d = (f[2 * i] - f[0]) ** 2 + (f[2 * i + 1] - f[1]) ** 2;
      if (d > kd) { kd = d; k = i; }
    }
    keep[0] = 1; keep[k] = 1;
    dpRange(f, 0, k, tol, keep);
    const g = f.slice(2 * k).concat(f.slice(0, 2), []);
    const gk = new Uint8Array(g.length / 2);
    gk[0] = 1; gk[gk.length - 1] = 1;
    dpRange(g, 0, gk.length - 1, tol, gk);
    for (let i = 1; i < gk.length - 1; i++) if (gk[i]) keep[k + i] = 1;
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(f[2 * i], f[2 * i + 1]);
  return closed && out.length < 6 ? f.slice() : out;
}

// Liang-Barsky for one segment: [t0, t1] inside the rectangle, or null.
function segmentInRect(ax, az, bx, bz, r) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - r.minX, r.maxX - ax, az - r.minZ, r.maxZ - az];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [t0, t1];
}

export function clipLineToRect(f, rect) {
  const pieces = [];
  let cur = [];
  const flush = () => {
    if (cur.length >= 4 && (cur[0] !== cur[cur.length - 2] || cur[1] !== cur[cur.length - 1] || cur.length > 4)) pieces.push(cur);
    cur = [];
  };
  for (let i = 0; i + 3 < f.length; i += 2) {
    const ax = f[i], az = f[i + 1], bx = f[i + 2], bz = f[i + 3];
    const t = segmentInRect(ax, az, bx, bz, rect);
    if (!t) { flush(); continue; }
    const [t0, t1] = t;
    const px = t0 === 0 ? ax : ax + (bx - ax) * t0, pz = t0 === 0 ? az : az + (bz - az) * t0;
    const qx = t1 === 1 ? bx : ax + (bx - ax) * t1, qz = t1 === 1 ? bz : az + (bz - az) * t1;
    if (t0 > 0) flush();
    if (!cur.length) cur.push(px, pz);
    if (qx !== cur[cur.length - 2] || qz !== cur[cur.length - 1]) cur.push(qx, qz);
    if (t1 < 1) flush();
  }
  flush();
  return pieces;
}

// Sutherland-Hodgman. Returns [] when nothing is left.
export function clipRingToRect(f, rect) {
  const edges = [
    (x, z) => x - rect.minX, (x, z) => rect.maxX - x,
    (x, z) => z - rect.minZ, (x, z) => rect.maxZ - z,
  ];
  let pts = [];
  for (let i = 0; i < f.length; i += 2) pts.push([f[i], f[i + 1]]);
  for (const side of edges) {
    if (!pts.length) break;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i];
      const da = side(a[0], a[1]), db = side(b[0], b[1]);
      if (db >= 0) {
        if (da < 0) out.push(cut(a, b, da, db));
        out.push(b);
      } else if (da >= 0) out.push(cut(a, b, da, db));
    }
    pts = out;
  }
  const res = [];
  for (const [x, z] of pts) {
    if (res.length >= 2 && res[res.length - 2] === x && res[res.length - 1] === z) continue;
    res.push(x, z);
  }
  if (res.length > 2 && res[0] === res[res.length - 2] && res[1] === res[res.length - 1]) res.length -= 2;
  return res.length >= 6 ? res : [];
}
function cut(a, b, da, db) {
  const t = da / (da - db);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Minimum-area oriented box. halfW >= halfD, angle is the direction of the long side in (x, z), in [0, pi).
export function obb(f) {
  const n = f.length / 2;
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([f[2 * i], f[2 * i + 1]]);
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const hull = [];
  for (const p of pts) {
    while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  const lower = hull.length + 1;
  for (let i = pts.length - 2; i >= 0; i--) {
    const p = pts[i];
    while (hull.length >= lower && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  hull.pop();
  const use = hull.length >= 3 ? hull : pts;
  let best = null;
  const angles = hull.length >= 3 ? use.map((p, i) => { const q = use[(i + 1) % use.length]; return Math.atan2(q[1] - p[1], q[0] - p[0]); }) : [0];
  for (const th of angles) {
    const c = Math.cos(th), s = Math.sin(th);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of use) {
      const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u;
      if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area - 1e-9) best = { area, th, c, s, u0, u1, v0, v1 };
  }
  const um = (best.u0 + best.u1) / 2, vm = (best.v0 + best.v1) / 2;
  let halfW = (best.u1 - best.u0) / 2, halfD = (best.v1 - best.v0) / 2;
  let angle = best.th;
  if (halfD > halfW) { [halfW, halfD] = [halfD, halfW]; angle += Math.PI / 2; }
  angle = ((angle % Math.PI) + Math.PI) % Math.PI;
  return { cx: um * best.c - vm * best.s, cz: um * best.s + vm * best.c, halfW, halfD, angle };
}

// Splits the segment a-b by the rectangle of half-width band.halfW around the line band.a to band.b.
export function splitSegmentByBand(ax, az, bx, bz, band) {
  const dx = band.bx - band.ax, dz = band.bz - band.az;
  const L = Math.hypot(dx, dz);
  const whole = { inside: [], outside: [[ax, az, bx, bz]] };
  if (L === 0) return whole;
  const ux = dx / L, uz = dz / L;
  const loc = (x, z) => [(x - band.ax) * ux + (z - band.az) * uz, -(x - band.ax) * uz + (z - band.az) * ux];
  const [pu, pv] = loc(ax, az), [qu, qv] = loc(bx, bz);
  const t = segmentInRect(pu, pv, qu, qv, { minX: 0, maxX: L, minZ: -band.halfW, maxZ: band.halfW });
  if (!t || t[1] - t[0] <= 1e-12) return whole;
  const at = (s) => [ax + (bx - ax) * s, az + (bz - az) * s];
  const [t0, t1] = t;
  const inside = [[...at(t0), ...at(t1)]];
  const outside = [];
  if (t0 > 1e-9) outside.push([ax, az, ...at(t0)]);
  if (t1 < 1 - 1e-9) outside.push([...at(t1), bx, bz]);
  return { inside, outside };
}

// Sutherland-Hodgman: the flat ring clipped to the convex polygon `clip` ([x, z] corners, any orientation). The result
// can be empty, and for a concave ring it may carry zero-width bridges along the clip edges, which cost no area.
export function clipRing(ring, clip) {
  let area = 0;
  for (let i = 0, j = clip.length - 1; i < clip.length; j = i++) area += clip[j][0] * clip[i][1] - clip[i][0] * clip[j][1];
  const sign = area >= 0 ? 1 : -1;
  let out = [];
  for (let i = 0; i < ring.length; i += 2) out.push([ring[i], ring[i + 1]]);
  for (let e = 0; e < clip.length && out.length; e++) {
    const a = clip[e], b = clip[(e + 1) % clip.length];
    const side = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = out[(i + 1) % out.length], sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    out = next;
  }
  return out.length >= 3 ? out.flat() : null;
}

// A passage's baked ends lie near the outline, on either side of it (measured over the whole map: 0.26 to 11.5 m from the
// outer ring; an end lies at most 0.54 m outside it, and some lie about 1.1 m inside). The band reaches this far beyond each end along its line, so the wall it
// crosses is always cut. wallSpans, passageParts, ceilingAt, passageCeiling and
// lowestRoofOver all use this one value; collision does too.
export const BAND_REACH = 1.5;

export function passageReach(g) {
  const dx = g.bx - g.ax, dz = g.bz - g.az, L = Math.hypot(dx, dz);
  if (L < 1e-6) return { ax: g.ax, az: g.az, bx: g.bx, bz: g.bz };
  const k = BAND_REACH / L;
  return { ax: g.ax - dx * k, az: g.az - dz * k, bx: g.bx + dx * k, bz: g.bz + dz * k };
}
