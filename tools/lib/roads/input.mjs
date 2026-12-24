// input.mjs: what the road build is handed from the map, and what the rest of the bake takes back from it. Bake only.
import { FLAG, WALK_FLAG, netToRoads, offsetPoint, project, roadSurface, walkSection } from '../../../src/shared/road.js';
import { pointInRings, simplifyDP } from '../../../src/shared/poly.js';
import memorial, { toLocal, toWorld as memorialAt } from '../../../src/landmarks/war-memorial.js';
import { buildRoads } from './index.mjs';
import { keepsPlain } from '../classify.mjs';

const BURRUSS = 'Burruss Hall';
export const PROTECT = { burruss: 10, memorial: 4 }; // metres round each that the ground never moves
const SHORTEST_PIECE = 1; // metres of a footway left over beside a walk that are not worth drawing

// The ground that never moves: round Burruss Hall's outline, and under the War Memorial's layout.
export function protectOf(burruss = []) {
  const rings = memorial.collision({ heightAt: () => 0 }).map((r) => r.ring ?? r);
  const local = rings.flatMap((ring) => { const out = []; for (let i = 0; i < ring.length; i += 2) out.push(toLocal(ring[i], ring[i + 1])); return out; });
  const span = (k) => [Math.min(...local.map((p) => p[k])), Math.max(...local.map((p) => p[k]))];
  const [a0, a1] = span(0), [b0, b1] = span(1);
  return [
    ...burruss.map((ring) => ({ ring, pad: PROTECT.burruss })),
    { ring: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].flatMap(([a, b]) => memorialAt(a, b)), pad: PROTECT.memorial },
  ];
}

// The 2 m grid between its samples, in metres above the origin. g: the grid's rectangle and size.
export function gridGround(samples, g, originElevM) {
  const step = (g.maxX - g.minX) / (g.width - 1);
  const at = (x, z) => {
    const fx = Math.min(Math.max((x - g.minX) / step, 0), g.width - 1.000001), fz = Math.min(Math.max((z - g.minZ) / step, 0), g.height - 1.000001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.width + i;
    return (samples[k] * (1 - u) + samples[k + 1] * u) * (1 - v) + (samples[k + g.width] * (1 - u) + samples[k + g.width + 1] * u) * v - originElevM;
  };
  return { at, bounds: { minX: g.minX, minZ: g.minZ, maxX: g.maxX, maxZ: g.maxZ } };
}

// ways: the map's ways; nodes: Map(id -> { x, z }); extra: the answer with the tagged nodes and turn restrictions.
export function roadInput({ ways, nodes, extra, toWorld, buildings, areas, grid, plain, overrides, keys, open }) {
  const tagged = new Map(), restrictions = [], places = new Map(nodes);
  for (const e of extra.elements) {
    if (e.type === 'relation') restrictions.push(e);
    if (e.type !== 'node') continue;
    const [x, z] = toWorld(e.lat, e.lon);
    places.set(e.id, { x, z });
    if (e.tags) tagged.set(e.id, e.tags);
  }
  // lawns named in the config stay plain: of a way that lies wholly on one, no road and no walk is made
  const flat = (w) => w.nodes.flatMap((id) => { const n = places.get(id); return n ? [n.x, n.z] : []; });
  return {
    ways: ways.filter((w) => w.tags?.highway && !keepsPlain(flat(w), plain)), nodes: places, tagged, restrictions, overrides, buildings, areas, grid, plain, keys, open, // open: rings of water and playing fields
    protect: protectOf(buildings.filter((b) => b.name === BURRUSS).map((b) => b.rings[0])),
  };
}

// The parts of a line (flat [x, z, ...]) outside the stretches `cut`, in metres from its first point.
export function cutLine(pts, cut = []) {
  if (!cut.length) return [pts];
  const at = [0];
  for (let i = 2; i < pts.length; i += 2) at.push(at[at.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  const length = at[at.length - 1];
  const point = (s) => {
    let i = 0;
    while (i + 2 < at.length && at[i + 1] < s) i++;
    const t = at[i + 1] > at[i] ? (s - at[i]) / (at[i + 1] - at[i]) : 0;
    return [pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t, pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t];
  };
  const out = [];
  let from = 0;
  for (const [a, b] of [...cut, [length, length]]) {
    if (Math.min(a, length) - from >= SHORTEST_PIECE) {
      const piece = point(from);
      at.forEach((s, i) => { if (s > from + 0.01 && s < a - 0.01) piece.push(pts[2 * i], pts[2 * i + 1]); });
      piece.push(...point(Math.min(a, length)));
      out.push(piece);
    }
    from = Math.max(from, b);
  }
  return out;
}

const plan = (line) => { const out = []; for (let i = 0; i < line.n; i++) out.push(line.x[i], line.z[i]); return out; };

// Where no trunk may stand: on a carriageway, a deck or a junction.
export function carriageways(net, junctions) {
  const roads = netToRoads(net, junctions, []);
  const surface = roadSurface({
    edges: roads.edges.map((e) => ({ ...e, skirt: [] })),
    polys: roads.polys.map((p) => ({ ...p, skirt: [] })),
    walks: [],
  });
  return (x, z) => surface.heightAt(x, z) > -Infinity;
}

const TRUNK = 0.2;   // metres round a tree's middle that its trunk takes
const PASS = 1.5;    // metres of paving a trunk leaves free beside it
const SHIFT = 3.5;   // metres a tree is moved at most

// Where a tree may stand beside the walks: not in a walk's paving unless one can pass it there, as a street tree does.
// A tree in the way moves along the walk's cross-section, to the verge behind or in front, or is left out.
// taken(x, z): on a carriageway. buildings: [[ring, ...holes]].
export function treePlaces(walks, taken = () => false, buildings = []) {
  const CELL = 16, cells = new Map();
  for (const w of walks) {
    if (w.flags & WALK_FLAG.DECK) continue;
    const l = w.line, reach = w.width / 2 + Math.max(0, ...(w.strip ?? []).map((b) => b[1]), ...(w.pave ?? []).map((b) => b[1])) + TRUNK;
    for (let k = 0; k + 1 < l.n; k++) {
      for (let i = Math.floor((Math.min(l.x[k], l.x[k + 1]) - reach) / CELL); i <= Math.floor((Math.max(l.x[k], l.x[k + 1]) + reach) / CELL); i++) {
        for (let j = Math.floor((Math.min(l.z[k], l.z[k + 1]) - reach) / CELL); j <= Math.floor((Math.max(l.z[k], l.z[k + 1]) + reach) / CELL); j++) {
          const key = `${i} ${j}`;
          if (!cells.has(key)) cells.set(key, new Set());
          cells.get(key).add(w);
        }
      }
    }
  }
  // the cross-sections of the walks abreast of (x, z), each with the point's place across it
  const sections = (x, z) => [...(cells.get(`${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`) ?? [])].flatMap((walk) => {
    const l = walk.line, q = project(l, x, z, {});
    if (q.s <= 0.01 || q.s >= l.s[l.n - 1] - 0.01 || q.dist > Math.abs(q.off) + TRUNK) return [];
    const sec = walkSection(walk, q.s), from = sec.paved ? sec.roadEdge : sec.inner;
    return [{ walk, sec, off: q.off, lo: Math.min(from, sec.back), hi: Math.max(from, sec.back) }];
  });
  const inTheWay = (v) => v.off > v.lo - TRUNK && v.off < v.hi + TRUNK && Math.max(v.off - TRUNK - v.lo, v.hi - v.off - TRUNK) < PASS;
  const onPaving = (x, z) => sections(x, z).some((v) => v.off > v.lo - TRUNK && v.off < v.hi + TRUNK);
  const blocked = (x, z) => sections(x, z).some(inTheWay) || taken(x, z) || buildings.some((rings) => pointInRings(rings, x, z));

  // -> [x, z] where the tree may stand, or null
  const place = (x, z) => {
    const hit = sections(x, z).find(inTheWay);
    if (!hit) return [x, z];
    const { sec, walk, off, lo, hi } = hit, road = walk.road;
    const tries = [];
    if (hi - lo >= PASS + 2 * TRUNK + 0.1) tries.push(lo + 0.3, hi - 0.3);
    tries.push(sec.back - road * 0.6);
    if (!sec.paved && sec.strip >= 0.7) tries.push((sec.roadEdge + sec.inner) / 2);
    for (const to of tries.sort((a, b) => Math.abs(a - off) - Math.abs(b - off))) {
      if (Math.abs(to - off) > SHIFT) continue;
      const [px, pz] = offsetPoint(sec, to);
      if (!blocked(px, pz)) return [px, pz];
    }
    return null;
  };
  place.paved = onPaving;
  return place;
}

// The mapped trees as they stand by the walks, and what keeps a scattered one off the roads and the paving.
export function treesBy(walks, onRoad) {
  const kept = new Set();
  let place = null, paving = () => false;
  return {
    stand(mapped, buildings) {
      place = treePlaces(walks, onRoad, buildings);
      const out = [];
      for (const tree of mapped) {
        const at = place(tree.x, tree.z);
        if (!at) continue;
        kept.add(`${at[0]} ${at[1]}`);
        out.push({ ...tree, x: at[0], z: at[1] });
      }
      return out;
    },
    taken(x, z) {
      if (onRoad(x, z)) return true;
      place ??= treePlaces(walks, onRoad);
      return !kept.has(`${x} ${z}`) && place.paved(x, z);
    },
  };
}

// Builds the roads and hands back what the bake keeps of them; the rest is let go with `input`.
export function shapeRoads(input) {
  const { net, junctions, walks, used, lattice, tiles, graph, report } = buildRoads(input);
  const passages = new Map(); // "node node" -> paved width of the road through a building
  for (const e of net.edges) {
    if (e.flags & FLAG.PASSAGE) e.ids.slice(1).forEach((id, i) => passages.set(`${e.ids[i]} ${id}`, 2 * e.nom));
  }
  const widest = (a) => a.reduce((m, v) => Math.max(m, v), 0);
  const trees = treesBy(walks, carriageways(net, junctions));
  return {
    lattice, tiles, graph, report, used,
    joined: net.joined, // parking areas that are road now
    openings: net.openings, // service ways through buildings that the map does not tag as passages
    // the roads and walks as lines with their widths, for the trees
    lines: [
      ...net.edges.map((e) => ({ k: 'road', w: 2 * Math.max(widest(e.line.hl), widest(e.line.hr)), pts: plan(e.line) })),
      // not 'walk': whether a mapped tree may stand by one is for treePlaces to say, not for the width of its line
      ...walks.map((w) => ({ k: 'sidewalk', w: w.width, pts: plan(w.line) })),
    ],
    // whole edges, for the overview
    roads: net.edges.map((e) => ({ c: e.cls, pts: simplifyDP(plan(e.line), 1, false) })),
    standTrees: trees.stand, onRoad: trees.taken,
    passageWidth: (way) => {
      for (let i = 1; i < way.nodes.length; i++) {
        const w = passages.get(`${way.nodes[i - 1]} ${way.nodes[i]}`) ?? passages.get(`${way.nodes[i]} ${way.nodes[i - 1]}`);
        if (w) return w;
      }
      return null;
    },
  };
}

// What a run says about the roads, a line for each thing to look at.
export function roadReport(report) {
  const place = (v) => `${v.x.toFixed(0)}, ${v.z.toFixed(0)}`;
  const list = (name, items, show) => (items.length ? [`${name}: ${items.length} (${items.slice(0, 12).map(show).join('; ')}${items.length > 12 ? '; ...' : ''})`] : [`${name}: 0`]);
  const j = report.junctions;
  return [
    `${report.edges} edges, ${report.km.toFixed(1)} km, junctions ${j.mouth} mouth, ${j.area} area, ${j.plain} plain; ${report.walkKm.toFixed(1)} km of walks`,
    ...list('plain junctions (fallbacks)', report.fallbacks, place),
    ...list('carriageways over each other', report.overlaps, place),
    ...list('roads under buildings', report.under, (v) => `${v.way} under ${v.building}`),
    `tight bends clamped: ${report.folds}`,
    ...list('bridge crossings', report.clearance, (v) => `${v.way} ${v.under} ${v.clear.toFixed(1)} m`),
    ...list('edges with the grade clamped', report.clamped, String),
    ...list('ground moved over 3 m', report.moved, (v) => `${place(v)} by ${v.by.toFixed(1)}`),
    ...(report.rim ? [`nodes lowered at the edge beside plain land: ${report.rim.lowered}, by ${report.rim.most.toFixed(1)} m at most`] : []),
    ...list('ground raise capped', report.capped, place),
    ...list('ground over a surface that protected ground holds up', report.poke, place),
    ...list('skirts steeper than 45 degrees', report.steepSkirts, place),
    `turn restrictions left out: ${report.restrictionsSkipped}`,
  ];
}
