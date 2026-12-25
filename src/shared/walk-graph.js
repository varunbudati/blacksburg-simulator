// walk-graph.js: the graph of the mapped walks that people go along, read from walk.graph.json. Pure: no DOM, no three.js.
//
// The file (the bake writes it, tools/lib/walk.mjs):
//   { v: 1, n: [x_dm, z_dm, y_cm, ...],                                    3 a node
//     e: [a, b, width_dm, flags, weight_pct, first, count, ...],           7 an edge; a, b are node numbers
//     p: [x_dm, z_dm, y_cm, ...] }                                         the points between an edge's ends: `count` of
//                                                                          them from point number `first`
// Decoded, everything is in metres and in the world's axes: +x east, +z south, y up from the origin's height.

// STEPS; CROSSING: on a carriageway, an edge runs from kerb to kerb; BRIDGE; PASSAGE: through a building; NOSTAND: nobody
// halts or stands; KEEP: nobody steps far off the walk; DOOR_A, DOOR_B: the end at `a` or `b` meets a building wall;
// HALL: that door is a campus hall's. A door end lies on its wall: a test for walls across a walk leaves that end out.
export const WALK_FLAG_BITS = { STEPS: 1, CROSSING: 2, BRIDGE: 4, PASSAGE: 8, NOSTAND: 16, KEEP: 32, DOOR_A: 64, DOOR_B: 128, HALL: 256 };

const BEND = Math.cos((35 * Math.PI) / 180); // a crosswalk goes on where the walk turns less than this (as the bake has it)

// The crossing edge that goes straight on from crossing `id` at `node`, or -1.
export function straightOn(graph, id, node) {
  const E = graph.edges, G = graph.nodes, list = graph.at(node), m = 3 * (E[id].a === node ? E[id].b : E[id].a);
  const ax = G[m] - G[3 * node], az = G[m + 2] - G[3 * node + 2];
  let found = -1, most = BEND * Math.hypot(ax, az);
  for (let i = 0; i < list.length; i++) {
    const k = list[i];
    if (k === id || !(E[k].flags & WALK_FLAG_BITS.CROSSING)) continue;
    const o = 3 * (E[k].a === node ? E[k].b : E[k].a), bx = G[o] - G[3 * node], bz = G[o + 2] - G[3 * node + 2];
    const along = -(ax * bx + az * bz) / (Math.hypot(bx, bz) || 1);
    if (along > most) { most = along; found = k; }
  }
  return found;
}

// The crosswalk that crossing `id` is part of: the straight run of crossings both ways from it, over islands too. This is
// what walkers ask the lights about. -> { ids, x, z (its middle), dx, dz (from end to end), len, a, b (the end nodes) }
export function crosswalkOf(graph, id) {
  const E = graph.edges, ids = [];
  let x = 0, z = 0, len = 0;
  const add = (k) => {
    const q = E[k].pts, end = q.length - 3;
    ids.push(k);
    x += (E[k].len * (q[0] + q[end])) / 2; z += (E[k].len * (q[2] + q[end + 2])) / 2; len += E[k].len;
  };
  const to = (k, node) => { // to the far end, from edge k towards `node`
    for (let n = 0; n < 8; n++) {
      const on = straightOn(graph, k, node);
      if (on < 0) break;
      add(on);
      k = on; node = E[on].a === node ? E[on].b : E[on].a;
    }
    return node;
  };
  add(id);
  const b = to(id, E[id].b), a = to(id, E[id].a);
  return { ids, x: x / (len || 1), z: z / (len || 1), dx: graph.nodes[3 * b] - graph.nodes[3 * a], dz: graph.nodes[3 * b + 2] - graph.nodes[3 * a + 2], len, a, b };
}

const CELL = 64; // metres a side of near()'s grid
const cellKey = (i, j) => i * 65536 + j;

// decodeWalk(json) -> {
//   nodes: Float32Array, x, y, z a node
//   edges: [{ a, b, width (m), flags, weight (0..1), pts: Float32Array x, y, z from node a to node b, ends included,
//             len (m, measured in plan: heights do not count) }]
//   at(node) -> the numbers of the edges that end there, an edge from a node to itself once (the graph's array: read only)
//   near(x, z, r, out) -> out, emptied and filled with the numbers of the edges that come within r m of (x, z) in plan,
//             at any height; each once, in no order; allocates nothing once `out` has room
// }
export function decodeWalk(json) {
  if (json?.v !== 1) throw new Error('walk.graph.json: another version');
  const { n, e, p } = json;
  const nodes = new Float32Array(n.length);
  for (let i = 0; i < n.length; i += 3) { nodes[i] = n[i] / 10; nodes[i + 1] = n[i + 2] / 100; nodes[i + 2] = n[i + 1] / 10; }

  const atNode = Array.from({ length: n.length / 3 }, () => []);
  const cells = new Map();
  const edges = [];
  for (let k = 0; k < e.length; k += 7) {
    const [a, b, width, flags, weight, first, count] = e.slice(k, k + 7), id = edges.length;
    const pts = new Float32Array(3 * (count + 2));
    pts.set(nodes.subarray(3 * a, 3 * a + 3), 0);
    for (let i = 0; i < count; i++) {
      const s = 3 * (first + i);
      pts[3 * i + 3] = p[s] / 10; pts[3 * i + 4] = p[s + 2] / 100; pts[3 * i + 5] = p[s + 1] / 10;
    }
    pts.set(nodes.subarray(3 * b, 3 * b + 3), 3 * count + 3);
    let len = 0;
    for (let i = 3; i < pts.length; i += 3) {
      const ax = pts[i - 3], az = pts[i - 1], bx = pts[i], bz = pts[i + 2];
      len += Math.hypot(bx - ax, bz - az);
      for (let ci = Math.floor(Math.min(ax, bx) / CELL); ci <= Math.floor(Math.max(ax, bx) / CELL); ci++) {
        for (let cj = Math.floor(Math.min(az, bz) / CELL); cj <= Math.floor(Math.max(az, bz) / CELL); cj++) {
          const key = cellKey(ci, cj), list = cells.get(key);
          if (!list) cells.set(key, [id]);
          else if (list[list.length - 1] !== id) list.push(id);
        }
      }
    }
    atNode[a].push(id);
    if (b !== a) atNode[b].push(id);
    edges.push({ a, b, width: width / 10, flags, weight: weight / 100, pts, len });
  }

  const looked = new Int32Array(edges.length); // the call that last looked at each edge
  let call = 0;
  const comesNear = (pts, x, z, r2) => {
    for (let i = 3; i < pts.length; i += 3) {
      const ax = pts[i - 3], az = pts[i - 1], dx = pts[i] - ax, dz = pts[i + 2] - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ez = z - az - dz * t;
      if (ex * ex + ez * ez <= r2) return true;
    }
    return false;
  };

  return {
    nodes, edges,
    at: (node) => atNode[node],
    near(x, z, r, out) {
      out.length = 0;
      call++;
      const i1 = Math.floor((x + r) / CELL), j1 = Math.floor((z + r) / CELL);
      for (let i = Math.floor((x - r) / CELL); i <= i1; i++) {
        for (let j = Math.floor((z - r) / CELL); j <= j1; j++) {
          const list = cells.get(cellKey(i, j));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const id = list[k];
            if (looked[id] === call) continue;
            looked[id] = call;
            if (comesNear(edges[id].pts, x, z, r * r)) out.push(id);
          }
        }
      }
      return out;
    },
  };
}
