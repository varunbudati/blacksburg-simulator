// Nobody waits for ever at the lights: the cars alone, with their lights, at the places where they once did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoads } from '../../src/shared/lanes.js';
import { createJunctions } from '../../src/shared/junction.js';
import { createTraffic } from '../../src/shared/traffic.js';
import { decodeRoads } from '../../src/shared/road.js';
import { lightAt } from '../../src/shared/signals.js';
import { plansOf } from '../../src/traffic.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), traffic = read('traffic.json');
const roads = createRoads(graph, traffic);
for (const key of Object.keys(read('manifest.json').tiles)) {
  const [tx, tz] = key.split('_').map(Number), r = read(`t/${key}.json`).r;
  if (r) { const d = decodeRoads(r, tx, tz); roads.addPieces(key, d.edges, d.polys); }
}
const plans = plansOf(graph, traffic);
const DT = 1 / 30;

// the longest any car stands with the viewer beside crossing j, s
function longest(j, seed, seconds) {
  const n = traffic.j[j].n[0], x = graph.n[4 * n] / 10 + 20, z = graph.n[4 * n + 1] / 10 + 20;
  const sim = createTraffic({ roads, junctions: createJunctions(traffic), graph, traffic, seed, cap: 25, radius: 250, plans, buses: 2 });
  const world = { px: x, pz: z, viewYaw: -0.785, halfFov: 0.8, obstacles: [] };
  sim.step(0, world);
  sim.reset(x, z);
  const stood = new Map();
  let most = 0;
  for (let k = 0; k < seconds / DT; k++) {
    sim.step(DT, world);
    for (const c of sim.cars) {
      const s = c.on && c.v < 0.1 ? (stood.get(c.id) ?? 0) + DT : 0;
      stood.set(c.id, s);
      most = Math.max(most, s);
    }
  }
  return most;
}

// [crossing, seed, seconds run, the most s anybody may stand]: two turns of its lights
for (const [j, seed, seconds, most] of [[644, 28, 600, 150], [177, 7, 900, 190]]) {
  test(`nobody stands longer than two turns of the lights at crossing ${j}`, () => {
    const stood = longest(j, seed, seconds);
    assert.ok(stood < most, `${stood.toFixed(0)} s`);
  });
}

test('two crossings one short road joins go by one clock', () => {
  for (const [a, b] of [[491, 30], [644, 599]]) {
    assert.equal(plans[a].cycle, plans[b].cycle);
    // the road between them: the through light of it is the same at both ends
    const link = traffic.j[b].a.findIndex(([e, end]) => traffic.j[a].n.includes(graph.e[9 * e + (end ? 0 : 1)]));
    const feeds = plans[a].turns.length;
    assert.ok(link >= 0 && feeds === 2);
    for (let t = 0; t < 200; t++) {
      const both = [0, 1].map((g) => lightAt(plans[a], t + 7 * a, g, 'through'));
      assert.ok(both.includes(lightAt(plans[b], t + 7 * b, traffic.j[b].g[link], 'through')), `at ${t}`);
    }
  }
});
