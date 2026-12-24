import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoads } from '../../tools/lib/roads/index.mjs';
import { CONTROL, MARK, decodeRoads, roadRails } from '../../src/shared/road.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { ringCentroid } from '../../src/shared/poly.js';
import { tileOrigin } from '../../src/shared/tilegrid.js';
import { roadCut } from './hand-roads.js';
import { tinyInput } from './tiny-net.js';

const cut = roadCut('college-main');
const out = buildRoads(cut);

test('the roads are built once per input, with their records and report', () => {
  assert.equal(buildRoads(cut), out);
  assert.ok(out.tiles.size > 0);
  for (const [key, r] of out.tiles) assert.doesNotThrow(() => decodeRoads(r, ...key.split('_').map(Number)));
  const j = out.report.junctions;
  assert.equal(j.mouth + j.area + j.plain + j.landing + j.slope, out.junctions.list.length);
  assert.ok(out.report.km > 0 && out.report.walkKm > 0);
});

test('only the records of the baked tiles are kept', () => {
  const [first] = out.tiles.keys();
  assert.deepEqual([...buildRoads({ ...cut, keys: new Set([first]) }).tiles.keys()], [first]);
});

test('the graph names every edge by its id', () => {
  const { n, e } = out.graph, { edges, nodes } = out.net;
  assert.equal(e.length, 9 * edges.length);
  assert.equal(n.length, 4 * [...nodes.values()].filter((v) => v.arms.length).length);
  for (const edge of edges) assert.equal(e[9 * edge.id + 3], edge.cls);
});

test('a mapped crossing along a street is painted, and a marked street has its lines', () => {
  // the map tags its crossings at nodes that end no edge
  assert.ok([...out.net.nodes.values()].some((v) => !v.arms.length && v.control === CONTROL.NONE));
  assert.ok(out.net.edges.some((e) => e.marks.some((m) => m[1] === MARK.LADDER || m[1] === MARK.LINES)));
  assert.ok(out.net.edges.some((e) => e.lines === true && e.cls >= 5 && (e.flags & 224)));
});

test('a turn restriction is between the two edges that leave its node along its ways', () => {
  const { net } = out;
  const node = [...net.nodes.values()].find((v) => new Set(v.arms.map((a) => a.edge.way)).size >= 2);
  const [a, b] = node.arms;
  // an edge may join several ways, so the way is the one that holds its first pair of nodes from here
  const wayOf = ({ edge, end }) => {
    const next = edge.ids[end ? edge.ids.length - 2 : 1];
    return cut.ways.find((w) => w.nodes.some((id, i) => id === node.id && (w.nodes[i - 1] === next || w.nodes[i + 1] === next))).id;
  };
  const restriction = { tags: { restriction: 'only_left_turn' }, members: [{ role: 'from', type: 'way', ref: wayOf(a) }, { role: 'via', type: 'node', ref: node.id }, { role: 'to', type: 'way', ref: wayOf(b) }] };
  const lost = { tags: { restriction: 'no_u_turn' }, members: [{ role: 'from', type: 'way', ref: wayOf(a) }, { role: 'via', type: 'way', ref: wayOf(b) }] };
  const { graph, report } = buildRoads({ ...cut, restrictions: [restriction, lost] });
  assert.equal(graph.t.length, 4);
  assert.deepEqual([graph.t[0], graph.t[2], graph.t[3], report.restrictionsSkipped], [a.edge.id, b.edge.id, 1, 1]);
});

test('a junction on decks alone keeps its deck through the record: walls, the shore under it, no skirt', () => {
  // four bridges that meet over water
  const bridge = { bridge: 'yes', layer: '1' };
  const made = buildRoads(tinyInput([[-60, 0], [60, 0], [0, -60], [0, 60]].map((end) => ({ pts: [[0, 0], end], tags: bridge }))));
  assert.ok(made.junctions.list.some((j) => j.polys.some((p) => p.deck)));
  const [key, r] = [...made.tiles].find(([, t]) => t.j?.some((p) => p.d));
  const [tx, tz] = key.split('_').map(Number);
  const decoded = decodeRoads(r, tx, tz), poly = decoded.polys.find((p) => p.deck);
  assert.ok(poly.free.length > 0 && !poly.skirt.length);
  assert.ok(roadRails({ edges: [], walks: [], polys: [poly] }).length > 0);
  // a shore that runs under the junction stops no one on it, in a tile that has nothing but the junction
  const [ox, oz] = tileOrigin(tx, tz), mid = ringCentroid(poly.p);
  const dmx = (x) => Math.round((x - ox) * 10), dmz = (z) => Math.round((z - oz) * 10);
  const water = [dmx(mid[0] - 1), dmz(mid[1]), dmx(mid[0] + 1), dmz(mid[1]), dmx(mid[0]), dmz(mid[1] + 1)];
  const walls = buildTileWalls([], { a: [{ k: 'water', r: [water] }], r: { v: 1, j: r.j.filter((p) => p.d) } }, tx, tz);
  assert.equal(walls.length, 0);
});
