// index.mjs: the whole road build in order, once per run, with its report and the town-wide graph. Bake only.
import { readFileSync } from 'node:fs';
import { CONTROL, netToRoads, roadTiles } from '../../../src/shared/road.js';
import { buildNet } from './net.mjs';
import { junctions, tidyPolys } from './junctions.mjs';
import { fillGaps } from './gaps.mjs';
import { markings } from './markings.mjs';
import { profiles } from './profile.mjs';
import { sidewalks } from './walks.mjs';
import { shapeGround, skirts } from './ground.mjs';
import { closeSides, lowerLandings, slopeToLots } from './lotslopes.mjs';
import { meetPlain } from './rim.mjs';
import { busLoop, nodePlaces, restrictionsOf, trafficOf } from './traffic.mjs';

const WALKABLE = new Set(['footway', 'path', 'cycleway', 'pedestrian']);

const dm = (v) => Math.round(v * 10);

// The ways that can become sidewalks, with their places.
function footwaysOf({ ways, nodes }) {
  const out = [];
  for (const w of ways.slice().sort((a, b) => a.id - b.id)) {
    if (!WALKABLE.has(w.tags?.highway)) continue;
    const ids = w.nodes.filter((id) => nodes.has(id));
    if (ids.length > 1) out.push({ id: w.id, tags: w.tags, nodes: ids, pts: ids.flatMap((id) => [nodes.get(id).x, nodes.get(id).z]) });
  }
  return out;
}

const BUS = new URL('../../bus.json', import.meta.url);

// traffic.json's content: the crossings, and the bus loop where the net has its stops.
function trafficFor(net, joins, { tagged, ways, nodes, keys, restrictions, crosswalks, noCars }) {
  const traffic = trafficOf(net, joins.list, { tagged, ways, keys, restrictions, noCars });
  const bus = busLoop(net, traffic, { ...JSON.parse(readFileSync(BUS, 'utf8')), nodes, crosswalks, restrictions: restrictionsOf(net, restrictions, ways).list });
  return bus ? { ...traffic, bus } : traffic;
}

// The graph file: nodes, edges, turn lanes and turn restrictions, for the map and the traffic. An edge's place in `e` is
// its id in the tiles; `a` and `b` are places in `n`.
export function graphOf(net, restrictions = []) {
  const n = [], place = nodePlaces(net);
  for (const id of place.keys()) {
    const node = net.nodes.get(id), { edge, end } = node.arms[0];
    n.push(dm(node.x), dm(node.z), Math.round(edge.line.y[end ? edge.line.n - 1 : 0] * 100), node.control ?? CONTROL.NONE);
  }
  const e = [], u = {};
  for (const edge of net.edges) {
    e.push(place.get(edge.a), place.get(edge.b), dm(edge.line.s[edge.line.n - 1]), edge.cls, edge.flags, edge.lanes[0], edge.lanes[1], edge.speed, dm(edge.nom));
    // turn lanes arriving at b, and under "<id>r" those arriving at a
    const [forward, back] = edge.turn ?? [];
    if (forward) u[edge.id] = forward;
    if (back) u[`${edge.id}r`] = back;
  }

  const { list, skipped } = restrictionsOf(net, restrictions.list, restrictions.ways);
  const t = list.flatMap((r) => [r.from, place.get(r.via), r.to, r.only ? 1 : 0]);
  return { graph: { v: 1, n, e, u, t }, skipped };
}

// The network as far as the traffic needs it, without any ground: what traffic.json and the graph's topology come from.
export function buildTraffic(input) {
  const { tagged = new Map(), overrides = { v: 1, ways: {} }, buildings = [], areas = [], keys, restrictions = [], crosswalks } = input;
  const net = buildNet({ ...input, tagged, overrides, buildings, areas });
  const joins = junctions(net, tagged);
  markings(net, joins, tagged);
  const traffic = trafficFor(net, joins, { tagged, ways: input.ways, nodes: input.nodes, keys, restrictions, crosswalks, noCars: overrides.noCars });
  // the graph's heights are the lines', flat until the profiles
  return { traffic, graph: graphOf(net, { list: restrictions, ways: input.ways }).graph };
}

const done = new WeakMap();

// input: { ways, nodes, tagged, restrictions, overrides, buildings, areas, grid, plain, protect }, and as options
// `footways` (else taken from the ways), `keys` (the baked tiles: records of others are dropped) and `onStage(name)`.
// -> { net, junctions, walks, used, lattice, tiles: Map(key -> r), graph, traffic, report }
export function buildRoads(input) {
  if (done.has(input)) return done.get(input);
  const { tagged = new Map(), overrides = { v: 1, ways: {} }, buildings = [], areas = [], grid, plain = [], protect = [], keys, onStage = () => {} } = input;
  const net = buildNet({ ...input, tagged, overrides, buildings, areas });
  onStage('net');
  const joins = junctions(net, tagged);
  onStage('junctions');
  markings(net, joins, tagged);
  onStage('markings');
  // before the walks add their landings to the junctions, as the traffic stage has it
  const traffic = trafficFor(net, joins, { tagged, ways: input.ways, nodes: input.nodes, keys, restrictions: input.restrictions, crosswalks: input.crosswalks, noCars: overrides.noCars });
  const heights = profiles(net, joins, grid, overrides);
  tidyPolys(joins.list);
  fillGaps(net, joins, { plain });
  onStage('profiles');
  const { walks, used } = sidewalks(net, joins, input.footways ?? footwaysOf(input), { buildings, areas, overrides, plain, open: input.open });
  onStage('walks');
  const shaped = shapeGround(net, joins, walks, grid, { protect, plain, buildings, keep: [...areas.map((a) => a.rings[0]), ...(input.open ?? [])], used });
  const rim = keys ? meetPlain(shaped.lattice, keys) : null;
  onStage('ground');
  lowerLandings(joins, walks, shaped.lattice);
  const ramps = skirts(net, joins, walks, shaped.lattice);
  slopeToLots(net, joins, walks, shaped.lattice);
  closeSides(net, joins, walks, shaped.lattice);
  onStage('skirts');
  const tiles = roadTiles(netToRoads(net, joins, walks));
  if (keys) for (const key of [...tiles.keys()]) if (!keys.has(key)) tiles.delete(key);
  onStage('tiles');
  const { graph, skipped } = graphOf(net, { list: input.restrictions ?? [], ways: input.ways });
  const report = {
    edges: net.edges.length,
    km: net.edges.reduce((sum, e) => sum + e.line.s[e.line.n - 1], 0) / 1000,
    junctions: { mouth: 0, area: 0, plain: 0, landing: 0, slope: 0 },
    walkKm: walks.reduce((sum, w) => sum + w.line.s[w.line.n - 1], 0) / 1000,
    fallbacks: joins.fallbacks,
    overlaps: joins.overlaps,
    under: net.under,
    folds: net.folds,
    clearance: heights.clearance,
    clamped: heights.clamped,
    moved: shaped.moved,
    capped: shaped.report.capped,
    poke: shaped.report.poke,
    steepSkirts: ramps.capped,
    rim,
    restrictionsSkipped: skipped,
  };
  for (const j of joins.list) report.junctions[j.kind]++;
  const out = { net, junctions: joins, walks, used, lattice: shaped.lattice, tiles, graph, traffic, report };
  done.set(input, out);
  return out;
}
