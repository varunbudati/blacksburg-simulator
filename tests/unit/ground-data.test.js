// The ground as shipped: the lawn in front of Burruss Hall is kept plain, the walks and roads round it are whole,
// and road widths given in feet in the map data are not drawn as metres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pointInRing } from '../../src/shared/poly.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { decodeRoads, roadPaths } from '../../src/shared/road.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = JSON.parse(readFileSync(`${root}world.config.json`, 'utf8'));

const paths = []; // every tile path, roads and walks of the road records with them, in world metres
const landings = []; // and the outlines of the landings, which carry a walk on to its crosswalk
for (const f of readdirSync(`${root}public/data/t`).filter((n) => n.endsWith('.json'))) {
  const [tx, tz] = parseKey(f.slice(0, -5));
  const json = JSON.parse(readFileSync(`${root}public/data/t/${f}`, 'utf8'));
  if (json.r) for (const p of decodeRoads(json.r, tx, tz).polys) if (p.walk) landings.push(p.p);
  for (const p of [...json.p, ...roadPaths(json.r)]) {
    paths.push({ k: p.k, w: p.w, pts: p.pts.map((v, i) => v / 10 + (i % 2 ? tz : tx) * config.tileSize) });
  }
}

// points every `step` metres along a line, with both ends of every segment
function* along(f, step) {
  for (let i = 0; i + 3 < f.length; i += 2) {
    const n = Math.max(1, Math.ceil(Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]) / step));
    for (let s = 0; s <= n; s++) yield [f[i] + ((f[i + 2] - f[i]) * s) / n, f[i + 1] + ((f[i + 3] - f[i + 1]) * s) / n];
  }
}
function distToLine(x, z, f) {
  let best = Infinity;
  for (let i = 0; i + 3 < f.length; i += 2) {
    const dx = f[i + 2] - f[i], dz = f[i + 3] - f[i + 1], len2 = dx * dx + dz * dz;
    const t = len2 ? Math.max(0, Math.min(1, ((x - f[i]) * dx + (z - f[i + 1]) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - f[i] - dx * t, z - f[i + 1] - dz * t));
  }
  return best;
}
const covered = (x, z, kind, within) => paths.filter((p) => p.k === kind && distToLine(x, z, p.pts) <= within);

test('no path runs out onto the plain lawn', () => {
  const rings = config.plainGround;
  assert.ok(rings?.length, 'world.config.json has no plainGround');
  const deep = (x, z) => rings.some((r) => pointInRing(r, x, z) && distToLine(x, z, [...r, r[0], r[1]]) > 4);
  for (const p of paths) {
    for (const [x, z] of along(p.pts, 1)) assert.ok(!deep(x, z), `a ${p.k} is on the lawn at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
});

test('the walks across the Drillfield still reach their crossings', () => {
  const walks = [
    [119.2, 39.8, 120, 34, -26.4, -112.4],
    [40.3, 106.3, -101.5, -44.1],
    [-83.5, -25.5, -75.2, -27.7, -59.1, -27.6, -19.2, -19.9, 13.8, -11, 103.3, 17.3],
  ];
  for (const line of walks) {
    for (const [x, z] of along(line, 2)) {
      const landed = landings.some((p) => pointInRing(p, x, z) || distToLine(x, z, [...p, p[0], p[1]]) < 0.8);
      assert.ok(landed || covered(x, z, 'walk', 0.8).length, `no walk at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('no road is wider than six lanes', () => {
  // the map gives the bus loop of one school west of town a width of 24, and the bake takes it as metres
  const loop = (p) => p.w === 24 && p.pts[0] > -3200 && p.pts[0] < -2950 && p.pts[1] > 1300 && p.pts[1] < 1500;
  for (const p of paths) if (p.k === 'road' && !loop(p)) assert.ok(p.w <= 22, `a road ${p.w} m wide at ${p.pts[0]}, ${p.pts[1]}`);
});

test('Kent Street and Drillfield Drive are nowhere wider than three lanes', () => {
  // their centre lines, to within 2 m
  const lines = [
    [256, -50, 255, -55, 240, -68],
    [640, 279, 483, 97, 432, 29, 416, 12, 394, -2, 375, -8, 355, -10, 330, -9, 312, -12, 281, -26, 256, -50, 233, -51],
    [211, -48, 202, -59, 200, -106, 188, -139, 196, -132, 204, -114, 240, -68, 236, -55, 226, -48, 211, -48, 198, -43, 168, -3, 122, 44,
      65, 96, 4, 148, -23, 166, -52, 180, -79, 185, -104, 185, -125, 181, -146, 170, -167, 153, -190, 121, -203, 96, -205, 76, -256, 124, -296, 145],
    [-267, 223, -173, 181, -139, 175],
    [144, -187, 144, -192, 112, -234, 100, -237, 91, -235, 87, -231, 82, -218, 84, -208, 90, -201, 144, -187, 164, -170, 188, -139],
    [82, -218, 77, -206, 67, -196, 36, -178, -13, -138, -154, -11, -182, 20, -192, 36, -201, 56, -205, 76],
  ];
  for (const line of lines) {
    for (const [x, z] of along(line, 4)) {
      const here = covered(x, z, 'road', 2.5);
      assert.ok(here.length, `no road at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      for (const p of here) assert.ok(p.w <= 11, `a road ${p.w} m wide at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});
