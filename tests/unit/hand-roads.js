// hand-roads.js: small made-up road networks in the bake's shapes, so that each builder, the mesh and walking can be
// tested on its own. Not a test file.
//
//   handNet(name, { slope, stage }) -> { net, junctions, walks, footways, buildings, areas, grid }
//   handRoads(name, options)        -> the finished net as decoded roads { edges, polys, walks }
//   roadCut(name)                   -> a map cut of tests/fixtures/roads/ as buildRoads takes it, plus footways
// name: straight, tee, cross, walk, bridge, carpark. stage: how far the bake has run: 'net', 'junctions', 'markings',
// 'profiles', 'walks' or 'skirts' (all of it, the default). slope: rise per metre eastward (half of it southward).
import { readFileSync } from 'node:fs';
import { ShapeUtils, Vector2 } from 'three';
import { makeProjector } from '../../src/shared/geo.js';
import { CLASSES, FLAG, MARK, makeLine, netToRoads, sample } from '../../src/shared/road.js';
import { ringArea } from '../../src/shared/poly.js';

export const STAGES = ['net', 'junctions', 'markings', 'profiles', 'walks', 'skirts'];
const cls = (name) => CLASSES.indexOf(name);

// points at most 2 m apart along a polyline [[x, z], ...]
function dense(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

const lineOf = (pts, half) => {
  const p = dense(pts), all = (v) => p.map(() => v);
  return makeLine(p.map((q) => q[0]), p.map((q) => q[1]), all(0), all(half), all(half), 0);
};

function makeNet(specs) {
  const nodes = new Map();
  const node = (id, x, z) => nodes.get(id) ?? nodes.set(id, { id, x, z, control: 0, arms: [] }).get(id);
  const edges = specs.map((spec, id) => {
    const { a, b, pts, type = 'residential', nom = 3.6, lanes = [1, 1], flags = 0, name = '', way = 100 + id } = spec;
    const edge = {
      id, way, a, b, ids: [a, b], cls: cls(type), flags, lanes, nom, speed: 25, layer: flags & FLAG.BRIDGE ? 1 : 0, name,
      line: lineOf(pts, nom), trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [],
    };
    node(a, ...pts[0]).arms.push({ edge, end: 0 });
    node(b, ...pts[pts.length - 1]).arms.push({ edge, end: 1 });
    return edge;
  });
  return { edges, nodes, paths: [], brickCrossings: new Set() };
}

// a quadratic curve without its first point
const curve = (a, c, b, n = 6) => Array.from({ length: n }, (_, i) => {
  const t = (i + 1) / n, u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
});

// A polygon from its ring [[x, z], ...], counter-clockwise seen from above, with triangles wound the same way.
function makePoly(id, ring) {
  const p = ring.flat();
  const t = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), []).flatMap(([a, b, c]) =>
    (ringArea([...ring[a], ...ring[b], ...ring[c]]) < 0 ? [a, b, c] : [a, c, b]));
  return { id, c: 0, p, y: ring.map(() => 0), t, skirt: [] };
}

// the apron of a side road of half width `half` that meets a through road's edge at |z| = edge, coming from `from`
// (1 the south, -1 the north), trimmed at |z| = edge + r
function apron(id, half, edge, r, from) {
  const mouthA = [-half * from, (edge + r) * from], mouthB = [half * from, (edge + r) * from];
  const onA = [-(half + r) * from, edge * from], onB = [(half + r) * from, edge * from];
  const right = curve(mouthB, [half * from, edge * from], onB), left = curve(onA, [-half * from, edge * from], mouthA);
  const ring = [mouthA, mouthB, ...right, onA, ...left.slice(0, -1)];
  const free = [...right.map((_, i) => 1 + i), ...left.map((_, i) => 2 + right.length + i)];
  return { poly: makePoly(id, ring), free };
}

const SCENES = {
  straight: () => ({
    edges: [{ a: 1, b: 2, pts: [[-60, 0], [60, 0]], type: 'tertiary', nom: 3.8 }],
    markings: ([e]) => { e.flags |= FLAG.CENTRE; e.marks = [[60, MARK.LADDER, 0, 0]]; e.gaps = [[57.4, 62.6]]; },
  }),

  walk: () => ({
    ...SCENES.straight(),
    footways: [{ id: 9001, tags: { highway: 'footway', footway: 'sidewalk' }, pts: [[-60, 6.2], [60, 6.2]] }],
    // the road is on the walk's left: the walk is south of a road that runs east
    walks: ([e]) => [{
      edge: e.id, o: [0, 120], c: 1, width: 1.8, flags: 0, road: -1, line: lineOf([[-60, 6.2], [60, 6.2]], 0.9),
      strip: [[0, 1.5, 0]], pave: [], drops: [[58.5, 61.5]], skirt: [],
    }],
  }),

  tee: () => ({
    edges: [
      { a: 1, b: 0, pts: [[-60, 0], [0, 0]], type: 'secondary', nom: 3.7, name: 'Main' },
      { a: 0, b: 2, pts: [[0, 0], [60, 0]], type: 'secondary', nom: 3.7, name: 'Main' },
      { a: 3, b: 0, pts: [[0, 60], [0, 0]] },
    ],
    junctions: ([w, e, s]) => {
      s.trim = [0, 7.7];
      return [{ kind: 'mouth', nodes: [0], arms: [{ edge: w, end: 1 }, { edge: e, end: 0 }, { edge: s, end: 1 }], aprons: [apron(0, 3.6, 3.7, 4, 1)] }];
    },
    markings: ([w, e]) => { w.flags |= FLAG.CENTRE; e.flags |= FLAG.CENTRE; },
  }),

  cross: () => ({
    edges: [
      { a: 1, b: 0, pts: [[-60, 0], [0, 0]] },
      { a: 0, b: 2, pts: [[0, 0], [60, 0]] },
      { a: 3, b: 0, pts: [[0, -60], [0, 0]] },
      { a: 0, b: 4, pts: [[0, 0], [0, 60]] },
    ],
    junctions: ([w, e, n, s]) => {
      w.trim = [0, 9.6]; e.trim = [9.6, 0]; n.trim = [0, 9.6]; s.trim = [9.6, 0];
      const h = 3.6, t = 9.6;
      const ring = [[-h, t], [h, t]], free = [];
      const corner = (c, to) => {
        const from = ring[ring.length - 1];
        for (const q of curve(from, c, to)) { free.push(ring.length - 1); ring.push(q); }
      };
      corner([h, h], [t, h]); ring.push([t, -h]);
      corner([h, -h], [h, -t]); ring.push([-h, -t]);
      corner([-h, -h], [-t, -h]); ring.push([-t, h]);
      corner([-h, h], [-h, t]); ring.pop(); // the last point is the first
      return [{ kind: 'area', nodes: [0], arms: [{ edge: w, end: 1 }, { edge: e, end: 0 }, { edge: n, end: 1 }, { edge: s, end: 0 }], aprons: [{ poly: makePoly(0, ring), free }] }];
    },
  }),

  // a street passes under a bridge; the ground has a cut there, 6 m deep
  bridge: () => ({
    ground: (x) => 6 * Math.min(Math.max((Math.abs(x) - 12) / 8, 0), 1),
    edges: [
      { a: 1, b: 2, pts: [[0, -60], [0, 60]] },
      { a: 3, b: 4, pts: [[-100, 0], [-20, 0]], type: 'tertiary', nom: 3.8 },
      { a: 4, b: 5, pts: [[-20, 0], [20, 0]], type: 'tertiary', nom: 3.8, flags: FLAG.BRIDGE },
      { a: 5, b: 6, pts: [[20, 0], [100, 0]], type: 'tertiary', nom: 3.8 },
    ],
    profiles: ([, , deck], tilt) => {
      for (let i = 0; i < deck.line.n; i++) deck.line.y[i] = 6 + tilt(deck.line.x[i], deck.line.z[i]);
      deck.piers = [10, 30];
    },
  }),

  // an aisle leaves a street into a car park: from z = -6 north it is part of the paving
  carpark: () => ({
    edges: [
      { a: 1, b: 0, pts: [[-60, 0], [0, 0]] },
      { a: 0, b: 2, pts: [[0, 0], [60, 0]] },
      { a: 3, b: 0, pts: [[0, -50], [0, 0]], type: 'aisle', nom: 3 },
    ],
    areas: [{ id: 'w1', k: 'parking', rings: [[-30, -55, -30, -6, 30, -6, 30, -55]] }],
    net: ([w, , aisle]) => { aisle.lot = [[0, 44]]; w.parking = [[0, 60, 1]]; },
    junctions: ([w, e, aisle]) => {
      aisle.trim = [0, 5.6];
      w.parking = [[0, 49, 1]];
      return [{ kind: 'mouth', nodes: [0], arms: [{ edge: w, end: 1 }, { edge: e, end: 0 }, { edge: aisle, end: 1 }], aprons: [apron(0, 3, 3.6, 2, -1)] }];
    },
  }),
};

export function handNet(name, { slope = 0, stage = 'skirts' } = {}) {
  const scene = SCENES[name]();
  const done = (s) => STAGES.indexOf(stage) >= STAGES.indexOf(s);
  const tilt = (x, z) => slope * x + (slope / 2) * z;
  const ground = scene.ground ?? (() => 0);
  const grid = { at: (x, z) => ground(x, z) + tilt(x, z), bounds: { minX: -128, minZ: -128, maxX: 128, maxZ: 128 } };
  const net = makeNet(scene.edges);
  scene.net?.(net.edges);
  const junctions = { list: [], fallbacks: [] };
  let walks = [];
  if (done('junctions')) {
    for (const j of scene.junctions?.(net.edges) ?? []) {
      junctions.list.push({ id: junctions.list.length, kind: j.kind, nodes: j.nodes, arms: j.arms, polys: j.aprons.map((a) => ({ ...a.poly, free: a.free })) });
    }
  }
  if (done('markings')) scene.markings?.(net.edges);
  if (done('profiles')) {
    for (const e of net.edges) for (let i = 0; i < e.line.n; i++) e.line.y[i] = grid.at(e.line.x[i], e.line.z[i]);
    scene.profiles?.(net.edges, tilt);
    for (const j of junctions.list) for (const p of j.polys) p.y = p.y.map((_, v) => grid.at(p.p[2 * v], p.p[2 * v + 1]));
  }
  const [main] = net.edges;
  if (done('walks')) {
    walks = scene.walks?.(net.edges) ?? [];
    // 0.15 over the edge of the road beside it
    for (const w of walks) for (let i = 0; i < w.line.n; i++) w.line.y[i] = sample(main.line, w.line.x[i] - main.line.x[0]).y + 0.15;
  }
  // the ground lies 0.2 under the road, and a skirt's foot 2 cm under the ground
  if (done('skirts')) {
    for (const e of net.edges) {
      if (e.flags & FLAG.BRIDGE) continue;
      const L = e.line.s[e.line.n - 1];
      const beside = walks.some((w) => w.edge === e.id);
      e.skirt = [0, L].map((s) => { const y = sample(e.line, s).y - 0.22; return [s, 0.5, y, beside ? 0 : 0.5, y]; });
    }
    for (const w of walks) w.skirt = [0, w.line.s[w.line.n - 1]].map((s) => [s, 0.5, sample(w.line, s).y - 0.37]);
    for (const j of junctions.list) {
      for (const p of j.polys) {
        const n = p.p.length / 2;
        p.skirt = p.free.map((v) => [v, 0.5, p.y[v] - 0.22, 0.5, p.y[(v + 1) % n] - 0.22]);
      }
    }
  }
  const footways = (scene.footways ?? []).map((f) => ({ ...f, nodes: f.pts.map((_, i) => f.id * 10 + i), pts: f.pts.flat() }));
  return { net, junctions, walks, footways, buildings: scene.buildings ?? [], areas: scene.areas ?? [], grid };
}

export function handRoads(name, options) {
  const { net, junctions, walks } = handNet(name, options);
  return netToRoads(net, junctions, walks);
}

const WALKABLE = new Set(['footway', 'path', 'cycleway', 'pedestrian']);

// the heights of a cut, a node every 2 m; a node the cut leaves out takes the nearest one it has
function cutGrid({ minX, minZ, width, height, step, d }) {
  const cm = new Array(width * height).fill(null), queue = [];
  let sum = 0;
  for (let i = 0; i < d.length; i++) if (d[i] !== null) { sum += d[i]; cm[i] = sum; queue.push(i); }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], c = i % width;
    for (const n of [c > 0 ? i - 1 : -1, c + 1 < width ? i + 1 : -1, i - width, i + width]) {
      if (n >= 0 && n < cm.length && cm[n] === null) { cm[n] = cm[i]; queue.push(n); }
    }
  }
  return {
    bounds: { minX, minZ, maxX: minX + (width - 1) * step, maxZ: minZ + (height - 1) * step },
    at(x, z) {
      const fx = Math.min(Math.max((x - minX) / step, 0), width - 1), fz = Math.min(Math.max((z - minZ) / step, 0), height - 1);
      const i = Math.min(Math.floor(fx), width - 2), j = Math.min(Math.floor(fz), height - 2), u = fx - i, v = fz - j, a = j * width + i;
      return ((cm[a] * (1 - u) + cm[a + 1] * u) * (1 - v) + (cm[a + width] * (1 - u) + cm[a + width + 1] * u) * v) / 100;
    },
  };
}

export function roadCut(name) {
  const cut = JSON.parse(readFileSync(new URL(`../fixtures/roads/${name}.json`, import.meta.url), 'utf8'));
  const { toWorld } = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));
  const nodes = new Map(Object.entries(cut.nodes).map(([id, [lat, lon]]) => { const [x, z] = toWorld(lat, lon); return [Number(id), { x, z }]; }));
  const flat = (ring) => { const out = []; for (let i = 0; i < ring.length; i += 2) out.push(...toWorld(ring[i], ring[i + 1])); return out; };
  const outline = (o) => ({ id: o.id, k: o.k, rings: o.rings.map(flat) });
  return {
    ways: cut.ways, nodes, tagged: new Map(Object.entries(cut.tagged).map(([id, tags]) => [Number(id), tags])),
    restrictions: cut.restrictions, overrides: { v: 1, ways: {} }, buildings: cut.buildings.map(outline), areas: cut.areas.map(outline),
    footways: cut.ways.filter((w) => WALKABLE.has(w.tags.highway)).map((w) => ({ ...w, pts: w.nodes.flatMap((id) => [nodes.get(id).x, nodes.get(id).z]) })),
    grid: cutGrid(cut.heights), originElevM: cut.originElevM, plain: [], protect: [],
  };
}
