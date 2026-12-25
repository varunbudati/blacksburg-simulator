// hand-town.js: streets on a grid, made by hand, for the tests of the lights. Not a test file.
import { graphOf } from '../../tools/lib/roads/index.mjs';
import { CLASSES, makeLine, netToRoads } from '../../src/shared/road.js';

function lineOf(ax, az, bx, bz, y, half = 3.6) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2) + 1, all = (f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
  return makeLine(all((t) => ax + (bx - ax) * t), all((t) => az + (bz - az) * t), all(y), all(() => half), all(() => half), 0);
}

// controls: (edge runs east, class) -> what stops an arm at a crossing
export function town({ n = 5, step = 150, control = (east) => (east ? 0 : 1), type = 'tertiary' } = {}) {
  const nodes = new Map(), edges = [];
  const node = (i, j) => {
    const id = j * n + i + 1;
    if (!nodes.has(id)) nodes.set(id, { id, x: i * step, z: j * step, control: 0, arms: [] });
    return nodes.get(id);
  };
  const add = (a, b) => {
    const id = edges.length;
    const edge = {
      id, way: 100 + id, a: a.id, b: b.id, ids: [a.id, b.id], cls: CLASSES.indexOf(type), flags: 0, lanes: [1, 1], nom: 3.6, speed: 25,
      layer: 0, name: '', line: lineOf(a.x, a.z, b.x, b.z, () => 0), trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [],
    };
    a.arms.push({ edge, end: 0 });
    b.arms.push({ edge, end: 1 });
    edges.push(edge);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (i + 1 < n) add(node(i, j), node(i + 1, j));
    if (j + 1 < n) add(node(i, j), node(i, j + 1));
  }
  const net = { edges, nodes, paths: [], brickCrossings: new Set() };
  const graph = graphOf(net).graph;
  const j = [];
  const places = [...nodes.keys()].sort((a, b) => a - b);
  for (const v of nodes.values()) {
    if (v.arms.length < 3) continue;
    j.push({
      n: [places.indexOf(v.id)], i: [],
      a: v.arms.map(({ edge, end }) => {
        const east = nodes.get(edge.a).z === nodes.get(edge.b).z;
        return [edge.id, end, control(east, v), end ? Math.round((edge.line.s[edge.line.n - 1] - 7.7) * 10) : 77, 0];
      }),
    });
  }
  const traffic = { v: 1, off: [], j };
  return { graph, traffic, pieces: [['all', netToRoads(net, { list: [], fallbacks: [] }, []).edges]], mid: ((n - 1) * step) / 2 };
}
