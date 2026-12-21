import { pointInRings } from '../../src/shared/poly.js';

function polyLength(f) {
  let L = 0;
  for (let i = 0; i + 3 < f.length; i += 2) L += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
  return L;
}

// The point `s` metres along the line, extended along its end segments beyond 0 and the length.
export function pointAt(f, s) {
  const n = f.length;
  const L = polyLength(f);
  const seg = (i) => { const dx = f[i + 2] - f[i], dz = f[i + 3] - f[i + 1]; const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l, Math.hypot(dx, dz)]; };
  if (s <= 0) { const [ux, uz] = seg(0); return [f[0] + ux * s, f[1] + uz * s]; }
  if (s >= L) { const [ux, uz] = seg(n - 4); return [f[n - 2] + ux * (s - L), f[n - 1] + uz * (s - L)]; }
  let acc = 0;
  for (let i = 0; i + 3 < n; i += 2) {
    const [ux, uz, l] = seg(i);
    if (acc + l >= s) return [f[i] + ux * (s - acc), f[i + 1] + uz * (s - acc)];
    acc += l;
  }
  return [f[n - 2], f[n - 1]];
}

// Distances along the line `way` where it crosses the closed ring `ring`, sorted.
export function crossings(way, ring) {
  const out = [];
  let acc = 0;
  for (let i = 0; i + 3 < way.length; i += 2) {
    const px = way[i], pz = way[i + 1], rx = way[i + 2] - px, rz = way[i + 3] - pz;
    const l = Math.hypot(rx, rz);
    for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
      const qx = ring[b], qz = ring[b + 1], sx = ring[a] - qx, sz = ring[a + 1] - qz;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((qx - px) * sz - (qz - pz) * sx) / den;
      const u = ((qx - px) * rz - (qz - pz) * rx) / den;
      if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) out.push(acc + Math.min(1, Math.max(0, t)) * l);
    }
    acc += l;
  }
  return out.sort((x, y) => x - y);
}

// The straight opening where a way passes through a building's outer ring, or null.
// The way must cross the ring at least once and spend at least 1 m inside. Crossings move 0.5 m outward;
// an end of the way that lies inside the ring is the way's own endpoint moved 0.5 m back into the building.
export function passageThrough(way, outer) {
  if (way.length < 4) return null;
  const L = polyLength(way);
  const ev = crossings(way, outer);
  if (!ev.length) return null;
  const startIn = pointInRings([outer], way[0], way[1]);
  const endIn = pointInRings([outer], way[way.length - 2], way[way.length - 1]);
  const sMin = startIn ? 0 : ev[0];
  const sMax = endIn ? L : ev[ev.length - 1];
  if (sMax - sMin < 1) return null;
  return { a: pointAt(way, startIn ? 0.5 : sMin - 0.5), b: pointAt(way, endIn ? L - 0.5 : sMax + 0.5) };
}
