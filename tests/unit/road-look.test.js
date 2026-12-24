// What the roads look like and stop: walls where decks part, gravel ways, lines that run on where a street changes,
// arrows of their own lanes, and a tile's roads made ready in pieces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tinyNet } from './tiny-net.js';
import { handRoads } from './hand-roads.js';
import { markings } from '../../tools/lib/roads/markings.mjs';
import { roadArrays, ROLE, NO_EDGE } from '../../src/shared/road-mesh.js';
import {
  ARROW, FLAG, MARK, SURFACE, makeLine, netToRoads, encodeRoads, decodeRoads, roadSurface, roadRails, decodingRoads, surfacing, railing,
} from '../../src/shared/road.js';

const run = (gen) => { let step = gen.next(), n = 1; while (!step.done) { step = gen.next(); n++; } return { value: step.value, n }; };
const mesh = (d) => run(roadArrays(d, () => 0)).value;
const painted = (specs, tagged = new Map()) => {
  const out = tinyNet(specs);
  markings(out.net, out.junctions, tagged);
  return out;
};

// -- walls ----------------------------------------------------------------------------------

const deck = (id, pts, over = {}) => {
  const x = pts.map((p) => p[0]), same = (v) => x.map(() => v);
  const line = makeLine(x, pts.map((p) => p[1]), over.y ?? same(6), same(3), same(3), 0);
  return {
    id, cls: 6, flags: FLAG.BRIDGE, lanes: [1, 1], nom: 3, line, o: [0, line.s[line.n - 1]], ends: [0, line.s[line.n - 1]],
    parking: [], gaps: [], lot: [], marks: [], piers: [], skirt: [], ...over,
  };
};
const wallsOf = (rails) => rails.filter((r) => Number.isFinite(r.y0))
  .flatMap((r) => Array.from({ length: r.walls.length / 4 }, (_, i) => r.walls.slice(4 * i, 4 * i + 4)));
// points along every wall
const along = (walls) => walls.flatMap(([ax, az, bx, bz]) => [0.02, 0.25, 0.5, 0.75, 0.98].map((t) => [ax + (bx - ax) * t, az + (bz - az) * t]));

test('where two decks part no wall stands on either, and both walls start once the gap is open', () => {
  const k = 0.2, a = deck(0, [[0, 0], [60, 0]]), b = deck(1, [[0, 0], [60, 60 * k]]);
  const walls = wallsOf(roadRails({ edges: [a, b], walks: [], polys: [] }));
  const n = Math.hypot(1, k);
  for (const [x, z] of along(walls)) {
    assert.ok(!(x > 0.5 && x < 59.5 && Math.abs(z) < 2.98), `a wall on the first deck at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    assert.ok(!(x > 0.5 && x < 59.5 && Math.abs(z - k * x) / n < 2.98), `a wall on the second deck at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
  // the paved edges are 0.3 m apart from about x = 32 on
  const inner = along(walls).filter(([x, z]) => x > 36 && z > 2.9 && z < k * x - 2.9);
  assert.ok(inner.some(([, z]) => Math.abs(z - 3) < 0.05), 'the first deck walls its inner side');
  assert.ok(inner.some(([x, z]) => Math.abs((k * x - z) / n - 3) < 0.05), 'and so does the second');
});

test('a ramp that leaves a bridge a little lower has no wall across it, drawn or solid', () => {
  const a = deck(0, [[0, 0], [60, 0]]);
  const ramp = deck(1, [[0, 6], [60, 6]], { flags: 0, y: [5.2, 5.2] });
  const d = { edges: [a, ramp], walks: [], polys: [] };
  assert.ok(wallsOf(roadRails(d)).every(([, az]) => az < 0), 'only the far side is walled');
  const out = mesh(d).deck;
  for (let i = 0; i < out.position.length; i += 3) assert.ok(out.position[i + 2] < 3.01 || out.position[i + 1] <= 6 + 1e-3, 'nothing stands up on the ramp side');
});

// -- gravel ---------------------------------------------------------------------------------

test('a way the map calls unpaved is gravel, with no paint', () => {
  for (const surface of ['unpaved', 'gravel', 'fine_gravel', 'compacted', 'dirt', 'ground', 'grass']) {
    const { net } = painted([{ pts: [[-60, 0], [60, 0]], tags: { highway: 'tertiary', surface } }]);
    assert.ok(net.edges[0].flags & FLAG.GRAVEL, surface);
    assert.equal(net.edges[0].flags & (FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES), 0);
  }
  const { net } = painted([{ pts: [[-60, 0], [60, 0]], tags: { highway: 'tertiary', surface: 'grass_paver' } }]);
  assert.equal(net.edges[0].flags & FLAG.GRAVEL, 0);
});

test('a gravel road is drawn as gravel, its skirt and junction too', () => {
  const { net, junctions } = painted([
    { pts: [[-60, 0], [0, 0], [60, 0]], tags: { highway: 'tertiary', surface: 'gravel' } },
    { pts: [[0, 60], [0, 0]], tags: { surface: 'gravel' } },
  ]);
  assert.ok(junctions.list.flatMap((j) => j.polys).every((p) => p.c === SURFACE.GRAVEL));
  const out = mesh(netToRoads(net, junctions)).ground;
  for (let i = 3; i < out.paint.length; i += 4) assert.equal(Math.floor(out.paint[i] + 0.1), ROLE.GRAVEL);
});

// -- lines ----------------------------------------------------------------------------------

test('where the lanes change the lines shift along both halves instead of jumping', () => {
  const { net, junctions } = painted([
    { pts: [[-60, 0], [0, 0]], tags: { highway: 'tertiary', lanes: '2' } },
    { pts: [[0, 0], [60, 0]], tags: { highway: 'tertiary', lanes: '3', 'lanes:forward': '2', 'lanes:backward': '1' } },
  ]);
  const [a, b] = net.edges;
  const end = (e, s) => e.ease.find((v) => Math.abs(v[0] - s) < 1e-6);
  const atA = end(a, a.line.s[a.line.n - 1]), atB = end(b, 0);
  assert.ok(atA && atB);
  assert.ok(Math.abs(atA[1] - atB[1]) < 1e-9 && Math.abs(atA[2] - atB[2]) < 1e-9, 'one width and one divider at the joint');
  assert.ok(Math.abs(atA[2] - (0 + (-b.nom + (2 * b.nom) / 3)) / 2) < 1e-9, 'half way between the two');
  assert.ok(a.ease[0][0] <= a.line.s[a.line.n - 1] - 10 + 1e-6);
  // the record keeps it
  const back = decodeRoads(JSON.parse(JSON.stringify(encodeRoads(netToRoads(net, junctions), 0, 0))), 0, 0);
  assert.equal(back.edges[0].ease.length, a.ease.length);
  assert.ok(Math.abs(back.edges[0].ease.at(-1)[2] - atA[2]) < 0.01);
  // in the mesh the paint's own centre line (u as at the divider) lies at the joint's divider on both sides
  const out = mesh(netToRoads(net, junctions)).ground;
  for (let i = 0; i < out.paint.length / 4; i++) {
    const [x, , z] = out.position.slice(3 * i, 3 * i + 3), [u, , nom] = out.paint.slice(4 * i, 4 * i + 3);
    const lanes = out.info[4 * i + 1], f = Math.floor(lanes / 8), k = lanes - 8 * f;
    const divider = -nom + (k * 2 * nom) / (f + k);
    if (Math.abs(x) < 0.01 && Math.abs(u - divider) < 1e-3) assert.ok(Math.abs(z - atA[2]) < 0.01, `divider at z ${z}`);
  }
});

test('a street that does not change has no easing', () => {
  const { net } = painted([{ pts: [[-60, 0], [0, 0]], tags: { highway: 'tertiary' } }, { pts: [[0, 0], [60, 0]], tags: { highway: 'tertiary', name: 'x' } }]);
  for (const e of net.edges) assert.equal(e.ease, undefined);
});

test('the edge line stops at the mouth of a road that joins, and only on that side', () => {
  const { net, junctions } = painted([
    { pts: [[-60, 0], [0, 0], [60, 0]], tags: { highway: 'secondary' } },
    { pts: [[0, 60], [0, 0]], tags: {} },
  ]);
  const gaps = net.edges.filter((e) => e.way === 100).map((e) => e.gaps.filter((g) => g[2]));
  assert.deepEqual(gaps.map((g) => g.length), [1, 1]);
  // the side road comes from the south: right of a road that runs east
  for (const [[from, to, side]] of gaps) { assert.equal(side, 1); assert.ok(to - from > 1); }
  const back = decodeRoads(JSON.parse(JSON.stringify(encodeRoads(netToRoads(net, junctions), 0, 0))), 0, 0);
  assert.ok(back.edges.some((e) => e.gaps.some((g) => g[2] === 1)));
  const out = mesh(back).ground;
  const flags = new Set(Array.from({ length: out.info.length / 4 }, (_, i) => out.info[4 * i] & (NO_EDGE[0] | NO_EDGE[1])));
  assert.deepEqual([...flags].sort(), [0, NO_EDGE[1]]);
});

// -- arrows ---------------------------------------------------------------------------------

const arrowsOf = (tags) => painted([{ pts: [[-60, 0], [0, 0]], tags: { highway: 'tertiary', ...tags } }, { pts: [[0, 0], [0, 60]], tags: { highway: 'tertiary' } }, { pts: [[0, 0], [60, 0]], tags: { highway: 'tertiary' } }])
  .net.edges[0].marks.filter((m) => m[1] === MARK.ARROW);

test('each lane gets the arrow of its own directions', () => {
  const [[, , side, arg]] = arrowsOf({ lanes: '3', 'lanes:forward': '2', 'turn:lanes:forward': 'left|through;right' });
  assert.equal(side, 1);
  assert.equal(arg, ARROW.LEFT | ((ARROW.THROUGH | ARROW.RIGHT) << 3));
  assert.equal(arrowsOf({ oneway: 'yes', lanes: '2', 'turn:lanes': 'left|' })[0][2], 1);
});

test('no arrow where the lanes\' directions are not known', () => {
  assert.equal(arrowsOf({ lanes: '4', 'turn:lanes:forward': 'left' }).length, 0, 'fewer entries than lanes');
  assert.equal(arrowsOf({ lanes: '4', 'turn:lanes:forward': 'through|through' }).length, 0, 'straight on alone');
  assert.equal(arrowsOf({ lanes: '4', 'turn:lanes:forward': 'none|' }).length, 0);
});

// -- in pieces ------------------------------------------------------------------------------

test('a tile\'s roads are made ready in pieces that come to the same', () => {
  for (const name of ['bridge', 'walk', 'cross', 'tee']) {
    const r = JSON.parse(JSON.stringify(encodeRoads(handRoads(name), 0, 0)));
    const whole = decodeRoads(r, 0, 0), decoded = run(decodingRoads(r, 0, 0));
    assert.deepEqual(decoded.value, whole);
    assert.ok(decoded.n > 1);
    const a = run(surfacing(whole)).value, b = roadSurface(whole);
    assert.deepEqual(a.box, b.box);
    for (let x = -40; x <= 40; x += 3.7) for (let z = -20; z <= 20; z += 2.3) assert.deepEqual(a.at(x, z), b.at(x, z));
    assert.deepEqual(run(railing(whole, [])).value, roadRails(whole, []));
  }
});
