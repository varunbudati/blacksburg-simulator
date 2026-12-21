import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { pointInRings } from '../../src/shared/poly.js';
import { decodeBuildings, wallSpans, passageParts, BAND_REACH } from '../../src/shared/tiledata.js';

// For every passage in the baked map: each end that lies within BAND_REACH of the outer ring must open the wall the
// passage crosses nearest that end. Baked ends sit on either side of the wall, so this guards the reach.
const dir = fileURLToPath(new URL('../../public/data/t/', import.meta.url));

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

// Where segment p->q crosses edge a->b, as a point, or null.
function cross(px, pz, qx, qz, ax, az, bx, bz) {
  const dx = qx - px, dz = qz - pz, ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((ax - px) * ez - (az - pz) * ex) / den, u = ((ax - px) * dz - (az - pz) * dx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [px + dx * t, pz + dz * t] : null;
}

test('every passage end near the outline opens the wall it crosses', () => {
  let checked = 0, passages = 0;
  const failures = [];
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const [tx, tz] = f.replace('.json', '').split('_').map(Number);
    for (const rec of decodeBuildings(JSON.parse(readFileSync(dir + f, 'utf8')), tx, tz)) {
      const ring = rec.rings[0];
      rec.gaps.forEach((g, gi) => {
        passages++;
        const L = Math.hypot(g.bx - g.ax, g.bz - g.az), ux = (g.bx - g.ax) / L, uz = (g.bz - g.az) / L;
        const p = [g.ax - ux * BAND_REACH, g.az - uz * BAND_REACH], q = [g.bx + ux * BAND_REACH, g.bz + uz * BAND_REACH];
        for (const [ex, ez] of [[g.ax, g.az], [g.bx, g.bz]]) {
          let near = Infinity;
          for (let i = 0; i < ring.length; i += 2) near = Math.min(near, distToSegment(ex, ez, ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]));
          if (near > BAND_REACH) continue;
          checked++;
          let best = null, bestD = Infinity;
          for (let i = 0; i < ring.length; i += 2) {
            const e = [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
            const hit = cross(p[0], p[1], q[0], q[1], ...e);
            if (hit && Math.hypot(hit[0] - ex, hit[1] - ez) < bestD) { bestD = Math.hypot(hit[0] - ex, hit[1] - ez); best = e; }
          }
          // wallSpans closes a ring, so two points give that edge and its reverse
          if (!best || !wallSpans(best, [g]).some(s => s.raised)) failures.push(`${rec.id}#${gi} end (${ex.toFixed(1)}, ${ez.toFixed(1)}), ${near.toFixed(2)} m from the outline`);
        }
      });
    }
  }
  console.log(`passages-data: ${passages} passages, ${checked} ends within ${BAND_REACH} m of the outline checked`);
  assert.ok(checked > 20, 'found ends to check');
  assert.deepEqual(failures, []);
});

// Every passage's ceiling covers the part of its band (with the reach) that lies inside the footprint.
test('every passage has a ceiling over its band inside the footprint', () => {
  const V = THREE.Vector2, pts = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new V(r[i], r[i + 1])); return o; };
  let lowest = Infinity, lowestId = '', count = 0;
  const bad = [];
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const [tx, tz] = f.replace('.json', '').split('_').map(Number);
    for (const rec of decodeBuildings(JSON.parse(readFileSync(dir + f, 'utf8')), tx, tz)) {
      rec.gaps.forEach((g, gi) => {
        // area of the ceiling triangles
        let cover = 0;
        for (const poly of passageParts(rec.rings, g).ceilings) {
          const contour = pts(poly[0]), holes = poly.slice(1).map(pts), all = [contour, ...holes].flat();
          for (const t of THREE.ShapeUtils.triangulateShape(contour, holes)) {
            const [a, b, c] = t.map(i => all[i]);
            cover += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
          }
        }
        // the same area by sampling the band on a 0.2 m grid
        const L = Math.hypot(g.bx - g.ax, g.bz - g.az), ux = (g.bx - g.ax) / L, uz = (g.bz - g.az) / L, hw = g.w / 2, step = 0.2;
        let inside = 0;
        for (let u = -BAND_REACH + step / 2; u < L + BAND_REACH; u += step) {
          for (let v = -hw + step / 2; v < hw; v += step) {
            if (pointInRings(rec.rings, g.ax + ux * u + uz * v, g.az + uz * u - ux * v)) inside += step * step;
          }
        }
        count++;
        const ratio = inside > 0 ? cover / inside : 1;
        if (ratio < lowest) { lowest = ratio; lowestId = `${rec.id}#${gi}`; }
        if (ratio < 0.95) bad.push(`${rec.id}#${gi}: ceiling ${cover.toFixed(1)} of ${inside.toFixed(1)} m2`);
      });
    }
  }
  console.log(`passages-data: ${count} ceilings, lowest coverage ratio ${lowest.toFixed(3)} (${lowestId})`);
  assert.deepEqual(bad, []);
});
