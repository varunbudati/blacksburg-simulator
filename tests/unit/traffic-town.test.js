// The lanes and the crossings together, on the whole town as it is shipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeRoads } from '../../src/shared/road.js';
import { createRoads } from '../../src/shared/lanes.js';
import { conflicts } from '../../src/shared/junction.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), traffic = read('traffic.json');
const roads = createRoads(graph, traffic);
for (const key of Object.keys(read('manifest.json').tiles)) {
  const { r } = read(`t/${key}.json`);
  if (!r) continue;
  const { edges, polys } = decodeRoads(r, ...key.split('_').map(Number));
  roads.addPieces(key, edges, polys);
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
