// The lanes and the crossings together, on the whole town as it is shipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeRoads, sample } from '../../src/shared/road.js';
import { makeProjector } from '../../src/shared/geo.js';
import { pointInRing } from '../../src/shared/poly.js';
import { createRoads } from '../../src/shared/lanes.js';
import { conflicts } from '../../src/shared/junction.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), traffic = read('traffic.json');
const roads = createRoads(graph, traffic);
const pieces = new Map(); // edge -> its drawn pieces
for (const key of Object.keys(read('manifest.json').tiles)) {
  const { r } = read(`t/${key}.json`);
  if (!r) continue;
  const { edges, polys } = decodeRoads(r, ...key.split('_').map(Number));
  roads.addPieces(key, edges, polys);
  for (const p of edges) { if (!pieces.has(p.id)) pieces.set(p.id, []); pieces.get(p.id).push(p); }
}

function at(p, s) {
  let i = 1;
  while (i < p.n - 1 && p.s[i] < s) i++;
  const t = Math.min(Math.max((s - p.s[i - 1]) / (p.s[i] - p.s[i - 1] || 1), 0), 1);
  return [p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t, p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t];
}
const along = (p, a, b, step) => {
  const out = [];
  for (let s = a; s <= b; s += step) out.push(at(p, s));
  out.push(at(p, b));
  return out;
};

// every movement of a crossing, from every lane
function movementsOf(j) {
  const out = [];
  for (const [edge, end] of j.a) {
    const d = edge * 2 + (end ? 0 : 1);
    // a way the longest car cannot keep to the paving on is not driven while another can be
    const fitting = roads.next(d).filter((d2) => roads.fits(d, d2));
    for (const d2 of fitting.length ? fitting : roads.next(d)) {
      for (let k = 0; k < Math.max(graph.e[9 * edge + 5 + (d & 1)], 1); k++) {
        const p = roads.path(d, d2, roads.next(d2)[0], k, {});
        if (p) out.push({ d, k, p });
      }
    }
  }
  return out;
}

// A car of 4.8 m waiting at its line, or held short of it, must not be on the way of a car it conflicts with: that one
// would be let in, stop behind it and keep it from ever being let in. At the two places named the road into the
// crossing lies wholly inside its cut, so there is nowhere short of the node to wait.
test('no car waiting at its line stands on the way of one it conflicts with', () => {
  const bad = [];
  let waiting = 0;
  for (const j of traffic.j) {
    const list = movementsOf(j);
    for (const w of list) {
      if (w.p.stopAt < 0) continue;
      waiting++;
      const body = along(w.p, Math.max(w.p.stopAt - 4.8, 0), w.p.stopAt, 0.4);
      const on = list.some((o) => {
        if (o.d === w.d && o.k === w.k) return false;
        // from where it is held: past that it has its grant and drives on
        const way = along(o.p, o.p.hold, o.p.boxTo, 0.5);
        return way.some(([x, z]) => body.some(([u, v]) => Math.abs(x - u) < 1.9 && Math.hypot(x - u, z - v) < 1.9)) && conflicts(o.p, w.p);
      });
      if (on) bad.push(at(w.p, w.p.stopAt).map(Math.round).join());
    }
  }
  assert.ok(waiting > 3000, `${waiting} movements`);
  const known = [[252, -53], [155, -1207]];
  const far = bad.filter((v) => !known.some(([x, z]) => Math.hypot(v.split(',')[0] - x, v.split(',')[1] - z) < 12));
  assert.deepEqual(far, [], `${bad.length} movements wait on another's way`);
});

// the road at s of an edge, from the piece that draws it
function roadAt(edge, s) {
  const miss = (p) => Math.max(p.o[0] - s, s - p.o[1], 0);
  return sample(pieces.get(edge).reduce((a, b) => (miss(b) < miss(a) ? b : a)).line, s);
}

test('every signal crossing has its arms in two groups, and no other crossing has any', () => {
  let signals = 0;
  for (const j of traffic.j) {
    if (j.a[0]?.[2] !== 4) { assert.ok(!j.g && !j.l); continue; }
    signals++;
    assert.equal(j.g.length, j.a.length);
    assert.ok(j.g.every((g) => g === 0 || g === 1) && j.g.includes(0));
    assert.ok(j.l.length === 2 && j.l.every((l) => l === 0 || l === 1));
  }
  assert.ok(signals > 30, `${signals} signal crossings`);
  assert.ok(traffic.j.some((j) => j.l?.includes(1)));
});

const { route, stops } = traffic.bus;

test('the bus loop closes, is usable throughout and has no U-turn', () => {
  const off = new Set(traffic.off);
  let km = 0;
  route.forEach((d, i) => {
    const d2 = route[(i + 1) % route.length], d3 = route[(i + 2) % route.length];
    assert.ok(!off.has(d), `${d} is not driven`);
    assert.notEqual(d2, d ^ 1);
    assert.ok(roads.next(d).includes(d2), `${d} to ${d2}`);
    const path = roads.path(d, d2, d3, 0, {});
    assert.ok(path, `no path ${d} to ${d2}`);
    km += path.boxTo / 1000;
  });
  assert.ok(km > 4 && km < 6.5, `${km.toFixed(2)} km`);
});

// the bus stops the map has there, in the order of the loop, and the way each is passed (compass degrees)
const MAPPED = [
  [37.2318479, -80.4163886, 134], [37.2297295, -80.4143552, 134], [37.2322334, -80.4168151, 314],
  [37.233935, -80.4190371, 314], [37.2285298, -80.4197724, 322],
];

test('the loop passes its five stops in order, the right way, and no post would stand on ground kept plain', () => {
  const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
  const { toWorld } = makeProjector(config);
  assert.equal(stops.length, MAPPED.length);
  stops.forEach(([i, s], k) => {
    assert.ok(!k || i > stops[k - 1][0], 'in order');
    const d = route[i], way = d & 1 ? -1 : 1, p = roadAt(d >> 1, s / 10);
    const [lat, lon, deg] = MAPPED[k], [x, z] = toWorld(lat, lon);
    assert.ok(Math.hypot(p.x - x, p.z - z) < 10, `stop ${k} at ${p.x}, ${p.z}`);
    const turn = (Math.atan2(p.tx * way, -p.tz * way) * 180) / Math.PI - deg;
    assert.ok(Math.cos((turn * Math.PI) / 180) > 0, `stop ${k} the other way`);
    // on the right-hand kerb
    const out = (d & 1 ? p.hl : p.hr) + 1, kx = p.x - p.tz * way * out, kz = p.z + p.tx * way * out;
    for (const ring of [...config.noDrive, ...config.plainGround]) assert.ok(!pointInRing(ring, kx, kz), `stop ${k}`);
  });
});
