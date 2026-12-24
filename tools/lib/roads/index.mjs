// index.mjs: the whole road build in order, once per run, with its report and the town-wide graph. Bake only.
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

// The graph file: nodes, edges, turn lanes and turn restrictions, for the map and the traffic. An edge's place in `e` is
// its id in the tiles; `a` and `b` are places in `n`.
export function graphOf(net, restrictions = []) {
  const n = [], place = new Map();
  for (const node of [...net.nodes.values()].filter((v) => v.arms.length).sort((a, b) => a.id - b.id)) {
    const { edge, end } = node.arms[0];
    place.set(node.id, place.size);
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

  // a restriction names ways; here it is between the two edges that leave its node along them
  const byWay = new Map(); // way -> the pairs of nodes it joins
  for (const w of restrictions.ways ?? []) byWay.set(w.id, new Set(w.nodes.slice(1).map((id, i) => `${w.nodes[i]} ${id}`)));
  const t = [];
  let skipped = 0;
  for (const r of restrictions.list ?? []) {
    const member = (role) => r.members.find((m) => m.role === role);
    const from = member('from'), via = member('via'), to = member('to');
    const node = via?.type === 'node' && net.nodes.get(via.ref);
    const edgeAlong = (way) => node?.arms?.find(({ edge, end }) => {
      const ids = edge.ids, [p, q] = end ? [ids[ids.length - 1], ids[ids.length - 2]] : [ids[0], ids[1]];
      return byWay.get(way)?.has(`${p} ${q}`) || byWay.get(way)?.has(`${q} ${p}`);
    })?.edge;
    const A = from && edgeAlong(from.ref), B = to && edgeAlong(to.ref);
    if (!A || !B) { skipped++; continue; }
    t.push(A.id, place.get(node.id), B.id, /^only_/.test(r.tags.restriction ?? '') ? 1 : 0);
  }
  return { graph: { v: 1, n, e, u, t }, skipped };
}

const done = new WeakMap();

// input: { ways, nodes, tagged, restrictions, overrides, buildings, areas, grid, plain, protect }, and as options
// `footways` (else taken from the ways), `keys` (the baked tiles: records of others are dropped) and `onStage(name)`.
// -> { net, junctions, walks, used, lattice, tiles: Map(key -> r), graph, report }
export function buildRoads(input) {
  if (done.has(input)) return done.get(input);
  const { tagged = new Map(), overrides = { v: 1, ways: {} }, buildings = [], areas = [], grid, plain = [], protect = [], keys, onStage = () => {} } = input;
  const net = buildNet({ ...input, tagged, overrides, buildings, areas });
  onStage('net');
  const joins = junctions(net, tagged);
  onStage('junctions');
  markings(net, joins, tagged);
  onStage('markings');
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
  const out = { net, junctions: joins, walks, used, lattice: shaped.lattice, tiles, graph, report };
  done.set(input, out);
  return out;
}
