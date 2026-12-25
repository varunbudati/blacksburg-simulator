// lanes.js on hand roads: which side and lane a car keeps to, where it may go on, and the paths through crossings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handNet } from './hand-roads.js';
import { graphOf } from '../../tools/lib/roads/index.mjs';
import { parseKey } from '../../src/shared/tilegrid.js';
import { createRoads } from '../../src/shared/lanes.js';
import { FLAG, makeLine, netToRoads, roadSurface, roadTiles, decodeRoads } from '../../src/shared/road.js';

// A hand scene as the browser has it: the graph, its roads and traffic.json with the arms given as
// [edge, end, control, stop_dm] at the scene's node 0 (or those of `crossings`).
function scene(name, { change, arms, crossings, restrictions, tiles = false } = {}) {
  const made = handNet(name);
  change?.(made.net);
  const { net, junctions, walks } = made;
  const graph = graphOf(net, restrictions && { list: restrictions.list, ways: restrictions.ways }).graph;
  const places = [...net.nodes.keys()].sort((a, b) => a - b);
  const j = crossings ?? (arms ? [{ n: [places.indexOf(0)], i: [], a: arms.map((a) => [...a, 0]) }] : []);
  const traffic = { v: 1, off: [], j };
  const decoded = netToRoads(net, junctions, walks);
  const roads = createRoads(graph, traffic);
  if (!tiles) roads.addPieces('all', decoded.edges);
  return { roads, graph, traffic, decoded };
}

const points = (p) => Array.from({ length: p.n }, (_, i) => ({ x: p.x[i], y: p.y[i], z: p.z[i], s: p.s[i] }));
const atS = (p, s) => {
  let i = 0;
  while (i + 2 < p.n && p.s[i + 1] < s) i++;
  const t = (s - p.s[i]) / (p.s[i + 1] - p.s[i] || 1);
  return { x: p.x[i] + (p.x[i + 1] - p.x[i]) * t, y: p.y[i] + (p.y[i + 1] - p.y[i]) * t, z: p.z[i] + (p.z[i + 1] - p.z[i]) * t };
};
// the biggest step and the sharpest change of heading between steps
function roughness(p) {
  let step = 0, kink = 0, before = null;
  for (let i = 1; i < p.n; i++) {
    const dx = p.x[i] - p.x[i - 1], dz = p.z[i] - p.z[i - 1];
    step = Math.max(step, Math.hypot(dx, dz));
    const h = Math.atan2(dz, dx);
    if (before !== null) kink = Math.max(kink, Math.abs(Math.atan2(Math.sin(h - before), Math.cos(h - before))));
    before = h;
  }
  return { step, kink: (kink * 180) / Math.PI };
}

// every movement of a scene: continuous, smooth, and the next path starts where this one is at boxTo
function drive(roads, graph) {
  let seen = 0;
  for (let d = 0; d < (graph.e.length / 9) * 2; d++) {
    for (const d2 of roads.next(d)) {
      for (const d3 of [...roads.next(d2), undefined].slice(0, 2)) {
        const p = roads.path(d, d2, d3, 0, {});
        const { step, kink } = roughness(p);
        assert.ok(step <= 2.1, `${p.move} steps ${step}`);
        assert.ok(kink < 25, `${p.move} kinks ${kink}`);
        assert.ok(p.boxFrom >= 0 && p.boxTo > p.boxFrom && p.boxTo <= p.s[p.n - 1] + 1e-3, `${p.move} box`);
        seen++;
        if (d3 === undefined) continue;
        const k2 = Number(p.move.split('>')[2]);
        const [d4] = roads.next(d3);
        const q = roads.path(d2, d3, d4, k2, {});
        const a = atS(p, p.boxTo);
        assert.ok(Math.hypot(a.x - q.x[0], a.y - q.y[0], a.z - q.z[0]) < 0.1, `${p.move} then ${q.move} jumps`);
      }
    }
  }
  assert.ok(seen > 0);
}

// cross: edges 0 west (1>0), 1 east (0>2), 2 north (3>0), 3 south (0>4). tee: 0 west, 1 east, 2 south (3>0).
const W = 0, E = 1, N = 2, S = 3;

test('a car keeps right of the centre line', () => {
  const { roads } = scene('straight');
  const east = roads.path(0, undefined, undefined, 0, {});
  assert.equal(east, null); // nothing carries on from a dead end
  const { roads: tee } = scene('tee');
  const p = tee.path(W * 2, E * 2, undefined, 0, {});
  for (const q of points(p)) assert.ok(Math.abs(q.z - 1.85) < 0.01, `eastward ${q.z}`);
  const back = tee.path(E * 2 + 1, W * 2 + 1, undefined, 0, {});
  for (const q of points(back)) assert.ok(Math.abs(q.z + 1.85) < 0.01, `westward ${q.z}`);
  assert.ok(back.x[0] > back.x[back.n - 1]);
});

test('a one-way road uses every lane', () => {
  const { roads } = scene('cross', { change: (net) => { for (const e of [net.edges[W], net.edges[E]]) { e.flags |= FLAG.ONEWAY; e.lanes = [2, 0]; } } });
  assert.deepEqual([roads.lane(W * 2, E * 2, 0), roads.lane(W * 2, E * 2, 0.99)], [0, 1]);
  const z = [0, 1].map((k) => roads.path(W * 2, E * 2, undefined, k, {}).z[0]);
  assert.ok(Math.abs(z[0] + 1.8) < 0.01 && Math.abs(z[1] - 1.8) < 0.01, `${z}`);
  assert.ok(!roads.next(N * 2).includes(W * 2 + 1), 'against the one way');
});

test('a turn lane is chosen', () => {
  const { roads } = scene('cross', { change: (net) => { const e = net.edges[W]; e.lanes = [2, 1]; e.turn = ['left|through;right', '']; } });
  assert.equal(roads.lane(W * 2, N * 2 + 1, 0.9), 0);
  assert.equal(roads.lane(W * 2, E * 2, 0.9), 1);
  assert.equal(roads.lane(W * 2, E * 2, 0), 1);
  assert.equal(roads.lane(W * 2, S * 2, 0), 1);
});

test('with no turn lanes a left turn takes the left lane, a right turn the right one, straight on the same', () => {
  const lanes = (net) => { for (const e of net.edges) e.lanes = [2, 2]; };
  const { roads } = scene('cross', { change: lanes });
  assert.equal(roads.lane(W * 2, N * 2 + 1, 0.9), 0);
  assert.equal(roads.lane(W * 2, S * 2, 0), 1);
  for (const k of [0, 1]) assert.equal(Number(roads.path(W * 2, E * 2, undefined, k, {}).move.split('>')[2]), k);
});

test('turn() reads the change of heading', () => {
  const { roads } = scene('cross');
  assert.deepEqual([N * 2 + 1, E * 2, S * 2].map((d2) => roads.turn(W * 2, d2)), ['left', 'through', 'right']);
});

test('no U-turn, and restrictions are kept', () => {
  const restrictions = {
    list: [{ members: [{ role: 'from', type: 'way', ref: 100 }, { role: 'via', type: 'node', ref: 0 }, { role: 'to', type: 'way', ref: 103 }], tags: { restriction: 'no_right_turn' } }],
    ways: [{ id: 100, nodes: [1, 0] }, { id: 103, nodes: [0, 4] }],
  };
  const { roads } = scene('cross', { change: (net) => { for (const e of net.edges) e.ids = [e.a, e.b]; }, restrictions });
  assert.deepEqual([...roads.next(W * 2)].sort(), [E * 2, N * 2 + 1].sort());
  assert.deepEqual([...roads.next(E * 2 + 1)].sort(), [W * 2 + 1, N * 2 + 1, S * 2].sort());
});

test('a path is continuous through a cross, a tee and a mouth', () => {
  for (const name of ['cross', 'tee', 'carpark']) {
    const { roads, graph } = scene(name);
    drive(roads, graph);
  }
});

test('a turn begins before the node on an uncut through road', () => {
  const { roads } = scene('tee');
  const p = roads.path(W * 2, 2 * 2 + 1, undefined, 0, {}); // right, to the south
  const box = atS(p, p.boxFrom);
  assert.ok(Math.abs(box.x + 7) < 0.05, `cut at ${box.x}`);
  const off = points(p).find((q) => q.z > 1.95);
  assert.ok(off.x < -3, `turning from ${off.x}`);
  assert.ok(p.z[p.n - 1] > 20);
});

test('the stop line of an arm, never past the cut', () => {
  const { roads } = scene('cross', { arms: [[W, 1, 1, 493], [E, 0, 0, 40]] });
  const p = roads.path(W * 2, E * 2, undefined, 0, {});
  assert.ok(Math.abs(atS(p, p.stopAt).x - (-60 + 49.3)) < 0.05, `${p.stopAt}`);
  const q = roads.path(E * 2 + 1, W * 2 + 1, undefined, 0, {}); // its line lies in the box
  assert.equal(q.stopAt, q.boxFrom);
  assert.equal(roads.path(N * 2, S * 2, undefined, 0, {}).stopAt, -1);
});

test('on the bridge the path has the deck\'s height', () => {
  // the bridge's roads are edges 1 (west), 2 (the deck) and 3 (east)
  const { roads } = scene('bridge');
  const on = roads.path(1 * 2, 2 * 2, 3 * 2, 0, {}), over = roads.path(2 * 2, 3 * 2, undefined, 0, {});
  for (const q of [...points(on), ...points(over)]) assert.ok(Math.abs(q.y - 6) < 0.05, `${q.x}: ${q.y}`);
});

test('an edge in two tiles reads as one', () => {
  const { roads, decoded } = scene('tee', { tiles: true });
  const whole = scene('tee').roads.path(W * 2, E * 2, undefined, 0, {});
  const tiles = [...roadTiles(decoded)].map(([key, r]) => [key, decodeRoads(r, ...key.split('_').map(Number)).edges]);
  assert.ok(tiles.length > 1);
  assert.equal(roads.loaded(W * 2), false);
  assert.equal(roads.path(W * 2, E * 2, undefined, 0, {}), null);
  for (const [key, edges] of tiles) roads.addPieces(key, edges);
  assert.equal(roads.loaded(W * 2), true);
  const p = roads.path(W * 2, E * 2, undefined, 0, {});
  assert.ok(Math.abs(p.s[p.n - 1] - whole.s[whole.n - 1]) < 0.15);
  for (const s of [0, p.boxFrom, p.boxTo, 80]) {
    const a = atS(p, s), b = atS(whole, s);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.1, `at ${s}`);
  }
  for (const [key] of tiles) roads.dropPieces(key);
  assert.equal(roads.loaded(W * 2), false);
});

// flat streets between nodes { id: [x, z] }, pairs [a, b] in the order of their edge ids, and one crossing
function made(nodes, pairs, crossing, change) {
  const edge = ([a, b], id) => {
    const [ax, az] = nodes[a], [bx, bz] = nodes[b], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
    const at = (p, q) => Array.from({ length: n + 1 }, (_, i) => p + ((q - p) * i) / n), same = (v) => at(v, v);
    const line = makeLine(at(ax, bx), at(az, bz), same(0), same(3.6), same(3.6), 0);
    return { id, way: id, a, b, ids: [a, b], cls: 6, flags: 0, lanes: [1, 1], nom: 3.6, speed: 25, line, trim: [0, 0] };
  };
  const edges = pairs.map(edge);
  change?.(edges);
  const map = new Map(Object.entries(nodes).map(([id, [x, z]]) => [Number(id), { id: Number(id), x, z, arms: [] }]));
  for (const e of edges) { map.get(e.a).arms.push({ edge: e, end: 0 }); map.get(e.b).arms.push({ edge: e, end: 1 }); }
  const graph = graphOf({ edges, nodes: map }).graph;
  const places = Object.keys(nodes).map(Number).sort((a, b) => a - b);
  const j = { ...crossing, n: crossing.n.map((id) => places.indexOf(id)) };
  const roads = createRoads(graph, { v: 1, off: [], j: [j] });
  roads.addPieces('all', netToRoads({ edges }, { list: [] }).edges);
  return { roads, graph };
}

// two side streets on a main one, 12 m apart: one crossing with a piece of road inside it
const jog = () => made(
  { 1: [-60, 0], 2: [-6, 0], 3: [6, 0], 4: [60, 0], 5: [-6, -60], 6: [6, 60] },
  [[1, 2], [2, 3], [3, 4], [5, 2], [3, 6]],
  { n: [2, 3], i: [1], a: [[0, 1, 0, 500, 0], [3, 1, 1, 500, 1]] },
);

test('a turn back is a way on only when there is no other', () => {
  // edge 2 comes back to the crossing at a sharp angle to edge 0
  const { roads } = made({ 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [-60, 15] }, [[1, 2], [2, 3], [4, 2]], { n: [2], i: [], a: [] });
  assert.deepEqual(roads.next(2 * 2), [1 * 2]);
  assert.deepEqual([...roads.next(1 * 2 + 1)].sort(), [1, 5]);
});

test('a short piece before a crossing gives the turn most of it', () => {
  const { roads, graph } = made({ 1: [-60, 0], 2: [-8, 0], 3: [0, 0], 4: [60, 0], 5: [0, 60] }, [[1, 2], [2, 3], [3, 4], [3, 5]], { n: [3], i: [], a: [] });
  const p = roads.path(1 * 2, 3 * 2, undefined, 0, {});
  assert.ok(Math.abs(p.x[0] + 6) < 0.05, `cut at ${p.x[0]}`);
  drive(roads, graph);
});

test('through a crossing the path lies on the junction\'s paving', () => {
  const { roads, decoded } = scene('cross', { tiles: true });
  roads.addPieces('all', decoded.edges, decoded.polys.map((p) => ({ ...p, y: p.y.map(() => 0.3) })));
  const p = roads.path(W * 2, E * 2, undefined, 0, {});
  for (const q of points(p)) if (q.s > p.boxFrom + 0.1 && q.s < p.boxTo - 0.1) assert.ok(Math.abs(q.y - 0.3) < 1e-4, `${q.x}: ${q.y}`);
  roads.dropPieces('all');
  roads.addPieces('all', decoded.edges);
  assert.ok(roads.path(W * 2, E * 2, undefined, 0, {}).y.every((y) => Math.abs(y) < 1e-6));
});

test('a crossing with a road inside it is left by its arms, along that road', () => {
  const { roads, graph } = jog();
  assert.deepEqual([...roads.next(0)].sort((a, b) => a - b), [4, 7, 8]);
  assert.ok(!roads.next(0).includes(2));
  const p = roads.path(0, 4, undefined, 0, {});
  for (const q of points(p)) assert.ok(Math.abs(q.z - 1.8) < 0.05, `straight through ${q.z}`);
  assert.ok(Math.abs(atS(p, p.boxTo).x - 13) < 0.1);
  drive(roads, graph);
});

// metres from a car's middle line, front at s with a queue behind, to the way another car drives from its own place on
function clearance(mine, other) {
  let best = Infinity;
  for (let u = Math.max(mine.stopAt - 20, 0); u <= mine.stopAt + 1e-6; u += 0.25) {
    const a = atS(mine, u);
    for (let v = other.hold; v <= other.s[other.n - 1]; v += 0.25) {
      const b = atS(other, v);
      best = Math.min(best, Math.hypot(a.x - b.x, a.z - b.z));
    }
  }
  return best;
}

test('a car waiting where two roads meet at a sharp angle is clear of the other\'s way', () => {
  const { roads } = made(
    { 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [-60, -14] }, [[1, 2], [2, 3], [4, 2]],
    { n: [2], i: [], a: [[0, 1, 0, 530, 0], [2, 1, 1, 560, 1]] },
  );
  const main = roads.path(0, 2, undefined, 0, {}), side = roads.path(2 * 2, 2, undefined, 0, {});
  for (const p of [main, side]) assert.ok(p.stopAt <= p.hold && p.hold <= p.boxFrom, `${p.move} ${p.stopAt} ${p.hold} ${p.boxFrom}`);
  assert.ok(side.hold < side.boxFrom - 2, `held at ${side.hold}, cut at ${side.boxFrom}`);
  assert.ok(clearance(side, main) > 1.9, `${clearance(side, main)}`);
  assert.ok(clearance(main, side) > 1.9, `${clearance(main, side)}`);
});

test('at a square crossroads a car waits at the cut', () => {
  const { roads } = scene('cross', { arms: [[W, 1, 1, 530], [E, 0, 0, 70], [N, 1, 0, 530], [S, 0, 1, 70]] });
  for (const d of [W * 2, E * 2 + 1, N * 2, S * 2 + 1]) {
    for (const d2 of roads.next(d)) {
      const p = roads.path(d, d2, undefined, 0, {});
      assert.equal(p.hold, p.boxFrom, p.move);
    }
  }
});

// -- the plan's numbers ------------------------------------------------------------------------

// a road in from the west, and one out at `degrees` to the right of straight on
function bend(degrees, turn) {
  const a = (degrees * Math.PI) / 180;
  return made(
    { 1: [-60, 0], 2: [0, 0], 3: [60 * Math.cos(a), 60 * Math.sin(a)], 4: [0, -60] }, [[1, 2], [2, 3], [4, 2]], { n: [2], i: [], a: [] },
    turn && ((edges) => { edges[0].lanes = [3, 1]; edges[0].turn = [turn, '']; }),
  );
}

test('a turn is over 40 degrees', () => {
  for (const [degrees, turn] of [[35, 'through'], [45, 'right'], [-35, 'through'], [-45, 'left']]) assert.equal(bend(degrees).roads.turn(0, 2), turn, `${degrees}`);
});

test('a slight lane counts as through, a merge lane allows anything, and the nearest allowed lane is taken', () => {
  const lanesFor = (roads, d2) => [...new Set([0, 0.34, 0.67, 0.99].map((r) => roads.lane(0, d2, r)))];
  assert.deepEqual(lanesFor(bend(0, 'left|slight_right|right').roads, 2), [1]);
  assert.deepEqual(lanesFor(bend(10, 'left|slight_left|right').roads, 2), [1]);
  assert.deepEqual(lanesFor(bend(0, 'left|merge_to_left|right').roads, 2), [1]);
  assert.deepEqual(lanesFor(bend(90, 'left|merge_to_left|through').roads, 2), [1]);
  // straight on may take any of three lanes: a car keeps the one it is in
  const two = made({ 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [120, 0] }, [[1, 2], [2, 3], [3, 4]], { n: [2], i: [], a: [] }, (edges) => { for (const e of edges) e.lanes = [3, 3]; });
  for (const k of [0, 1, 2]) assert.equal(two.roads.path(0, 2, 4, k, {}).move, `0>2:${k}>${k}`);
});

test('a direction no car uses is no way on', () => {
  const { roads, graph } = scene('cross');
  const without = createRoads(graph, { v: 1, off: [N * 2 + 1], j: [] });
  assert.ok(roads.next(W * 2).includes(N * 2 + 1));
  assert.ok(!without.next(W * 2).includes(N * 2 + 1));
});

test('the lane is cut no nearer to the node than the trim', () => {
  const { roads } = scene('cross'); // trimmed 9.6 m from the node
  const p = roads.path(W * 2, E * 2, undefined, 0, {});
  assert.ok(Math.abs(atS(p, p.boxFrom).x + 9.6) < 0.05, `${atS(p, p.boxFrom).x}`);
  assert.ok(Math.abs(atS(p, p.boxTo).x - 9.6) < 0.05, `${atS(p, p.boxTo).x}`);
});

// -- on the shipped town --------------------------------------------------------------------------

const json = (path) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'));
// the roads of the tiles round (x, z) with their junctions' paving, and the carriageway as it is drawn
function shipped(x, z, over) {
  const roads = createRoads(json('roads.graph.json'), { ...json('traffic.json'), ...over });
  const all = { edges: [], walks: [], polys: [] };
  for (const key of Object.keys(json('manifest.json').tiles)) {
    const [tx, tz] = parseKey(key);
    if (Math.abs(tx * 256 + 128 - x) > 450 || Math.abs(tz * 256 + 128 - z) > 450) continue;
    const record = json(`t/${key}.json`).r;
    if (!record) continue;
    const { edges, polys } = decodeRoads(record, tx, tz);
    roads.addPieces(key, edges, polys);
    all.edges.push(...edges.map((e) => ({ ...e, skirt: [], lot: [] })));
    all.polys.push(...polys.filter((p) => !p.walk).map((p) => ({ ...p, skirt: [] })));
  }
  return { roads, surface: roadSurface(all) };
}
// metres the corners and sides of a 5.9 x 2.05 m car leave the carriageway, at most, driving path p
function leaves(surface, p) {
  const on = (x, z, y) => surface.heightAt(x, z, y + 1.5) > -Infinity;
  const out = (x, z, y) => {
    for (const r of [0, 0.25, 0.5, 1, 2, 4]) for (let i = 0; i < 16; i++) if (on(x + r * Math.cos((i * Math.PI) / 8), z + r * Math.sin((i * Math.PI) / 8), y)) return r;
    return 8;
  };
  let worst = 0;
  for (let u = 5.9; u <= p.s[p.n - 1]; u += 0.5) {
    const front = atS(p, u - 1.06), rear = atS(p, u - 4.84), L = Math.hypot(front.x - rear.x, front.z - rear.z);
    const fx = (front.x - rear.x) / L, fz = (front.z - rear.z) / L, x = (front.x + rear.x) / 2, z = (front.z + rear.z) / 2;
    for (const a of [-2.95, 0, 2.95]) for (const b of [-1.025, 1.025]) worst = Math.max(worst, out(x + a * fx - b * fz, z + a * fz + b * fx, front.y));
  }
  return worst;
}

test('the longest car keeps to the paving through a sharp corner', () => {
  for (const [d, d2, x, z] of [[2912, 15678, 831, -582], [9495, 11583, 110, -1109], [3755, 3684, -2272, -1359]]) {
    const { roads, surface } = shipped(x, z);
    for (const d3 of roads.next(d2)) {
      const p = roads.path(d, d2, d3, roads.lane(d, d2, 0.99), {});
      const by = leaves(surface, p);
      assert.ok(by <= 0.5, `${p.move} leaves it by ${by} m`);
    }
    assert.equal(roads.fits(d, d2), true);
  }
});

test('a way the longest car cannot keep to the paving on does not fit, and there is another that does', () => {
  // round the island at (252, -53)
  const { roads } = shipped(252, -53, { no: [] });
  assert.equal(roads.fits(8024, 7442), false);
  assert.ok(roads.next(8024).some((d2) => roads.fits(8024, d2)));
  // and the shipped file keeps cars off it altogether
  const kept = shipped(252, -53).roads.next(8024);
  assert.ok(kept.length && !kept.includes(7442), `${kept}`);
});

test('the turns by Main Street do not whip a car round', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'));
  const roads = createRoads(read('roads.graph.json'), read('traffic.json'));
  for (const key of Object.keys(read('manifest.json').tiles)) {
    const [tx, tz] = key.split('_').map(Number);
    if (tx < 0 || tx > 4 || tz < -3 || tz > 1) continue;
    const { r } = read(`t/${key}.json`);
    if (r) { const { edges, polys } = decodeRoads(r, tx, tz); roads.addPieces(key, edges, polys); }
  }
  // the heading of a car of 4.8 m with its front at u, from two places in from its ends
  const yaw = (p, u) => {
    const at = (s) => { let i = 1; while (i < p.n - 1 && p.s[i] < s) i++; const t = Math.min((s - p.s[i - 1]) / (p.s[i] - p.s[i - 1] || 1), 1); return [p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t, p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t]; };
    const a = at(u - 0.864), b = at(u - 3.936);
    return Math.atan2(a[1] - b[1], a[0] - b[0]);
  };
  for (const [d, d2, least] of [[14579, 2953, 4], [7548, 12102, 4], [410, 7510, 3.4], [7508, 411, 3.4]]) {
    const p = roads.path(d, d2, roads.next(d2)[0], 0, {});
    assert.ok(p, `${d}>${d2} is there`);
    for (let u = Math.max(4.8, p.boxFrom - 3); u + 2 <= Math.min(p.s[p.n - 1], p.boxTo + 7.8); u += 0.5) {
      const turn = Math.abs(Math.atan2(Math.sin(yaw(p, u + 2) - yaw(p, u)), Math.cos(yaw(p, u + 2) - yaw(p, u))));
      assert.ok(turn <= 2 / least, `${d}>${d2}: a radius of ${(2 / turn).toFixed(1)} m at ${u.toFixed(1)}`);
    }
  }
});
