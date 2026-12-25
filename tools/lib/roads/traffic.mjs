// traffic.mjs: what the traffic needs beyond the road graph: which nodes make one crossing, who stops on each arm, and
// which directions of which edges cars drive, the lights' groups and the town bus's loop. Bake only.
//
// traffic.json, beside roads.graph.json. Nodes are places in graph.n, edges are graph edge ids, and a directed edge is
// d = edge * 2 + dir (dir 0 runs from a to b, 1 from b to a).
//   { "v": 1,
//     "off": [d, ...],                        directed edges no car uses
//     "j": [ { "n": [node, ...], "i": [edge, ...],          one crossing: its nodes and the edges inside it
//              "a": [ [edge, end, control, stop_dm, sign], ... ],       arms cars come in by; end 0 = at a, 1 = at b
//              "g": [0|1, ...], "l": [0|1, 0|1],                        signals only: the group of each arm of a,
//              "x": deg, "w": [dm, dm],                                 whether each has a protected left, the way of
//                                                                       group 0's road and each one's longest walk
//              "c": [ [x_dm, z_dm, group|-1], ... ] } ],                crosswalks not walked with the group of their
//                                                                       way (-1: never), by their middles; left out if none
//     "no": [[d, d2], ...],                   ways through a crossing no car takes
//     "bus": { "route": [d, ...], "stops": [[routeIndex, s_dm], ...] } } the loop, each d one that may follow the one
//                                                                       before (inner edges left out), and where the
//                                                                       bus stands: s on that edge from a, as stop_dm
// control: 0 goes first, 1 stop, 2 give way, 3 all-way stop, 4 signal, 5 equal (slow and yield, no stop).
// stop_dm: s of the stop line on the edge, decimetres from a. sign 1: draw the sign.
import { BUS } from '../../../src/shared/bus.js';
import { readFileSync } from 'node:fs';
import { createRoads } from '../../../src/shared/lanes.js';
import { CLASSES, CONTROL, FLAG, MARK, decodeRoads, project, sample } from '../../../src/shared/road.js';
import { CROSSWALK, walkGroup } from '../../../src/shared/signals.js';
import { WALK_FLAG_BITS, crosswalkOf } from '../../../src/shared/walk-graph.js';
import { tileKey, TILE_SIZE } from '../../../src/shared/tilegrid.js';
import { rankOf } from './junctions.mjs';
import { barAt } from './markings.mjs';

export const DRIVES = { FIRST: 0, STOP: 1, GIVE: 2, ALL_WAY: 3, SIGNAL: 4, EQUAL: 5 };
const PUBLIC = CLASSES.indexOf('living_street'); // cars keep to this class and above
const JOIN = 25;                                 // metres: a shorter piece of road makes two junctions one crossing
const STRAIGHT = (145 * Math.PI) / 180;          // two arms at more than this to each other are one road
const CUT = 7, BEYOND = 0.7;                     // metres: where a lane is cut before a node, and a bare stop line past that
const AXIS = Math.PI / 4;                        // an arm at less than this to a road's axis is lit with it
const BACK = (135 * Math.PI) / 180;              // a change of heading over this turns back, as lanes.js has it
const INNER = 3;                                 // inner edges on one way through a crossing, as lanes.js has it
const ASTRAY = 10;                               // what a metre off the bus's streets costs
const BUS_CLEAR = 0.5;                           // metres the standing bus keeps from a crosswalk and a crossing behind
const WALK_HALF = 1.5;                           // half the breadth of a crosswalk along the road
const REACH = 60;                                // metres along the loop a stop may be moved
const SERVICE = CLASSES.indexOf('service');      // from here up a third road makes a place the bus does not stand in

const lengthOf = (e) => e.line.s[e.line.n - 1] - e.line.s[0];

// The place of each node in graph.n: the nodes with arms, by id.
export function nodePlaces(net) {
  return new Map([...net.nodes.values()].filter((v) => v.arms.length).sort((a, b) => a.id - b.id).map((v, i) => [v.id, i]));
}

// A restriction names ways; here it is between the two edges that leave its node along them.
// -> { list: [{ from, via, to, only }] with from and to edge ids and via a node id, skipped }
export function restrictionsOf(net, restrictions = [], ways = []) {
  const byWay = new Map(); // way -> the pairs of nodes it joins
  for (const w of ways) byWay.set(w.id, new Set(w.nodes.slice(1).map((id, i) => `${w.nodes[i]} ${id}`)));
  const list = [];
  let skipped = 0;
  for (const r of restrictions) {
    const member = (role) => r.members.find((m) => m.role === role);
    const from = member('from'), via = member('via'), to = member('to');
    const node = via?.type === 'node' && net.nodes.get(via.ref);
    const edgeAlong = (way) => node?.arms?.find(({ edge, end }) => {
      const ids = edge.ids, [p, q] = end ? [ids[ids.length - 1], ids[ids.length - 2]] : [ids[0], ids[1]];
      return byWay.get(way)?.has(`${p} ${q}`) || byWay.get(way)?.has(`${q} ${p}`);
    })?.edge;
    const A = from && edgeAlong(from.ref), B = to && edgeAlong(to.ref);
    if (!A || !B) { skipped++; continue; }
    list.push({ from: A.id, via: node.id, to: B.id, only: /^only_/.test(r.tags.restriction ?? '') });
  }
  return { list, skipped };
}

// -- which directions cars drive ------------------------------------------------------------

// The strongly connected parts of nodes 0..n-1 with the links next[v] (Tarjan, without recursion).
function parts(n, next) {
  const index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), stack = [], out = [];
  let count = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] >= 0) continue;
    const work = [[root, 0]];
    index[root] = low[root] = count++; stack.push(root); on[root] = 1;
    while (work.length) {
      const top = work[work.length - 1], [v] = top;
      if (top[1] < next[v].length) {
        const w = next[v][top[1]++];
        if (index[w] < 0) { index[w] = low[w] = count++; stack.push(w); on[w] = 1; work.push([w, 0]); } else if (on[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
      if (low[v] !== index[v]) continue;
      const part = [];
      let w;
      do { w = stack.pop(); on[w] = 0; part.push(w); } while (w !== v);
      out.push(part);
    }
  }
  return out;
}

// The directed edges cars use: the largest strongly connected part of the movements between public edges that lie in the
// baked tiles and are not private. So each of them has a next one.
function used(net, { ways, keys, restrictions }) {
  const shut = new Set(), shutWays = new Set();
  for (const w of ways) {
    if (w.tags?.access !== 'private' && w.tags?.access !== 'no') continue;
    shutWays.add(w.id);
    for (let i = 1; i < w.nodes.length; i++) { shut.add(`${w.nodes[i - 1]} ${w.nodes[i]}`); shut.add(`${w.nodes[i]} ${w.nodes[i - 1]}`); }
  }
  const inside = ({ line }) => !keys || line.x.every((x, i) => keys.has(tileKey(Math.floor(x / TILE_SIZE), Math.floor(line.z[i] / TILE_SIZE))));
  const open = (e) => e.cls <= PUBLIC && !shutWays.has(e.way) && !e.ids.some((id, i) => i && shut.has(`${e.ids[i - 1]} ${id}`)) && inside(e);

  const usable = new Uint8Array(net.edges.length * 2), leaving = new Map(); // node -> the directed edges from it
  for (const e of net.edges) {
    if (!open(e)) continue;
    for (const dir of e.flags & FLAG.ONEWAY ? [0] : [0, 1]) {
      const d = e.id * 2 + dir, from = dir ? e.b : e.a;
      usable[d] = 1;
      if (!leaving.has(from)) leaving.set(from, []);
      leaving.get(from).push(d);
    }
  }
  const rules = new Map(); // "edge node" -> { only: Set or null, no: Set }
  for (const r of restrictionsOf(net, restrictions, ways).list) {
    const key = `${r.from} ${r.via}`;
    if (!rules.has(key)) rules.set(key, { only: null, no: new Set() });
    if (r.only) (rules.get(key).only ??= new Set()).add(r.to); else rules.get(key).no.add(r.to);
  }
  const next = Array.from(usable, (u, d) => {
    if (!u) return [];
    const e = net.edges[d >> 1], via = d & 1 ? e.a : e.b, rule = rules.get(`${e.id} ${via}`);
    // no U-turn
    return (leaving.get(via) ?? []).filter((d2) => d2 !== (d ^ 1) && !(rule && (rule.no.has(d2 >> 1) || (rule.only && !rule.only.has(d2 >> 1)))));
  });

  const km = (part) => part.reduce((sum, d) => sum + lengthOf(net.edges[d >> 1]), 0);
  let best = [], most = 0;
  for (const part of parts(usable.length, next)) {
    // a part of one is a way in or a way out, not somewhere to drive round
    if (part.length < 2 || !usable[part[0]]) continue;
    const long = km(part);
    if (long > most) { best = part; most = long; }
  }
  const out = new Uint8Array(usable.length);
  for (const d of best) out[d] = 1;
  return out;
}

// -- crossings and who stops ----------------------------------------------------------------

// The direction of an arm away from its node, radians.
function heading({ edge, end }) {
  const L = lengthOf(edge), d = Math.min(6, L);
  const a = sample(edge.line, end ? L : 0), b = sample(edge.line, end ? L - d : d);
  return Math.atan2(b.z - a.z, b.x - a.x);
}
const angleOf = (a, b) => { const d = Math.abs(heading(a) - heading(b)) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

// The arms of the bigger road: those of the highest rank, and when that is one arm, the one that carries it straight on.
function majorArms(arms) {
  const best = Math.max(...arms.map((a) => rankOf(a.edge)));
  const major = arms.filter((a) => rankOf(a.edge) === best);
  if (major.length === 1) {
    const on = arms.filter((a) => a !== major[0] && angleOf(a, major[0]) > STRAIGHT)
      .sort((a, b) => rankOf(b.edge) - rankOf(a.edge) || angleOf(b, major[0]) - angleOf(a, major[0]))[0];
    if (on) major.push(on);
  }
  return major;
}

// Of three arms, the one that is not in the straightest pair.
function stemOf(arms) {
  const [a, b, c] = arms;
  return [[a, angleOf(b, c)], [b, angleOf(a, c)], [c, angleOf(a, b)]].sort((p, q) => q[1] - p[1])[0][0];
}

// s of the stop line at this end of an edge, metres from a.
function stopLine(e, end) {
  const L = lengthOf(e), side = e.flags & FLAG.ONEWAY ? 0 : end ? 1 : -1;
  const bar = (e.marks ?? []).find((m) => (m[1] === MARK.STOP || m[1] === MARK.GIVE) && m[2] === side);
  if (bar) return bar[0];
  const d = Math.min(Math.max(e.trim[end], Math.min(CUT, L / 2)) + BEYOND, L);
  return end ? L - d : d;
}

// Each arm of one crossing as [control, sign]. arms: every arm cars drive; kindAt: node id -> the junction's kind.
function controls(net, arms, nodes, inner, tagged, kindAt) {
  const all = (control, sign) => arms.map(() => [control, sign]);
  const on = nodes.map((id) => net.nodes.get(id));
  const signalled = on.some((n) => n.control === CONTROL.SIGNAL) || inner.some((e) => e.ids.some((id) => tagged.get(id)?.highway === 'traffic_signals'));
  if (signalled) return all(DRIVES.SIGNAL, 0);

  const best = Math.max(...arms.map((a) => rankOf(a.edge)));
  const mapped = arms.map(({ edge, end }) => {
    const kind = kindAt.get(end ? edge.b : edge.a);
    // the road that carries on through a mouth is not cut: a sign on the node is not meant for it
    const minor = kind === 'mouth' ? edge.trim[end] > 0 : rankOf(edge) < best;
    return barAt(net, { nodes, kind, arms }, edge, end, tagged, minor);
  });
  const ring = arms.some((a) => a.edge.flags & FLAG.RING) || inner.some((e) => e.flags & FLAG.RING);
  const major = majorArms(arms);
  const equal = major.length === arms.length;
  const stem = equal && arms.length === 3 ? stemOf(arms) : null;
  // a stop on the bigger road is the map saying who goes first: nothing is added to it
  const settled = mapped.some((m, i) => m && major.includes(arms[i]));

  // an all-way stop needs no rule of its own: barAt gives every arm a stop, and trafficOf makes all stops all-way
  return arms.map((arm, i) => {
    if (mapped[i]) return [mapped[i] === MARK.STOP ? DRIVES.STOP : DRIVES.GIVE, 1];
    if (ring) return arm.edge.flags & FLAG.RING ? [DRIVES.FIRST, 0] : [DRIVES.GIVE, 1];
    if (settled) return [DRIVES.FIRST, 0];
    if (equal) {
      if (mapped.some(Boolean)) return [DRIVES.FIRST, 0];
      // nothing stands at a crossing of equals, so nothing is there to stop for
      if (stem) return [arm === stem ? DRIVES.GIVE : DRIVES.FIRST, 0];
      return [DRIVES.EQUAL, 0];
    }
    if (major.includes(arm)) return [DRIVES.FIRST, 0];
    return [arm.edge.flags & FLAG.LINK ? DRIVES.GIVE : DRIVES.STOP, 1];
  });
}

// -- lights ---------------------------------------------------------------------------------

// the lanes of an arm, driving in by it
const turnLanes = ({ edge, end }) => (edge.turn?.[end ? 0 : 1] ? edge.turn[end ? 0 : 1].split('|') : []);
// a lane nothing goes from but to the left: a fork's slight left is no left turn
const leftOnly = (lane) => {
  const words = lane.split(';');
  return words.some((w) => w === 'left' || w === 'sharp_left') && words.every((w) => w === 'left' || w === 'sharp_left' || w === 'reverse');
};

// The two groups of a signal crossing. crossing: its arms [{ edge, end }], in the order of j.a.
// -> { g: the group of each arm, l: whether each group has a left-only lane, x }. Group 0 is the road of the biggest arm,
// which runs x degrees from +x.
export function lightGroups(crossing) {
  const lead = [...crossing].sort((a, b) => rankOf(b.edge) - rankOf(a.edge) || b.edge.lanes[0] + b.edge.lanes[1] - a.edge.lanes[0] - a.edge.lanes[1] || a.edge.id - b.edge.id)[0];
  const g = crossing.map((arm) => { const d = angleOf(arm, lead); return Math.min(d, Math.PI - d) <= AXIS ? 0 : 1; });
  const x = Math.round((heading(lead) * 180) / Math.PI + 360) % 180;
  return { g, l: [0, 1].map((group) => (crossing.some((arm, i) => g[i] === group && turnLanes(arm).some(leftOnly)) ? 1 : 0)), x };
}

// -- the crosswalks ---------------------------------------------------------------------------

const BEND = Math.cos((35 * Math.PI) / 180); // a crosswalk goes on where the walk turns less than this

// The crosswalks of the walk graph (decodeWalk's): its crossing edges, joined where one goes straight on into the next,
// so that the two that meet at a corner are two. -> [{ x, z (the middle), dx, dz (from end to end), len }]
export function crosswalks(walk) {
  const { edges } = walk;
  // the end of edge k at node n, and the way from that node along it
  const out = (k, n) => {
    const { a, pts } = edges[k], last = pts.length - 3, [i, o] = a === n ? [0, last] : [last, 0];
    const dx = pts[o] - pts[i], dz = pts[o + 2] - pts[i + 2], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  const on = new Map(); // node -> the crossing edges there
  edges.forEach((e, k) => {
    if (e.flags & WALK_FLAG_BITS.CROSSING) for (const n of [e.a, e.b]) { if (!on.has(n)) on.set(n, []); on.get(n).push(k); }
  });
  const onward = new Map(); // "edge node" -> the edge it goes straight on into
  for (const [n, list] of on) {
    const pairs = [];
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        const [ax, az] = out(list[i], n), [bx, bz] = out(list[k], n), along = -(ax * bx + az * bz);
        if (along > BEND) pairs.push([along, list[i], list[k]]);
      }
    }
    pairs.sort((p, q) => q[0] - p[0]);
    for (const [, i, k] of pairs) {
      if (onward.has(`${i} ${n}`) || onward.has(`${k} ${n}`)) continue;
      onward.set(`${i} ${n}`, k); onward.set(`${k} ${n}`, i);
    }
  }
  const done = new Set(), found = [];
  // from the ends first, so that no chain is begun in its middle
  const ends = [...on].flatMap(([n, list]) => list.filter((k) => !onward.has(`${k} ${n}`)).map((k) => [k, n]));
  for (const [first, from] of ends) {
    if (done.has(first)) continue;
    let k = first, n = from, len = 0, mx = 0, mz = 0;
    for (; k !== undefined && !done.has(k); k = onward.get(`${k} ${n}`)) {
      const e = edges[k], last = e.pts.length - 3;
      done.add(k);
      len += e.len;
      mx += (e.len * (e.pts[0] + e.pts[last])) / 2; mz += (e.len * (e.pts[2] + e.pts[last + 2])) / 2;
      n = e.a === n ? e.b : e.a;
    }
    const x = walk.nodes[3 * from], z = walk.nodes[3 * from + 2];
    if (len) found.push({ x: mx / len, z: mz / len, dx: walk.nodes[3 * n] - x, dz: walk.nodes[3 * n + 2] - z, len });
  }
  return found;
}

// The lanes of the baked roads, all tiles loaded. data: the URL or folder of public/data/.
export function lanesOf(graph, traffic, data) {
  const read = (name) => JSON.parse(readFileSync(new URL(name, data), 'utf8'));
  const roads = createRoads(graph, traffic);
  for (const key of Object.keys(read('manifest.json').tiles)) {
    const tile = read(`t/${key}.json`);
    if (!tile.r) continue;
    const { edges, polys } = decodeRoads(tile.r, ...key.split('_').map(Number));
    roads.addPieces(key, edges, polys);
  }
  return roads;
}

const PAST = 25; // m beyond its box that a way through a crossing is still the crossing's

// do the segments p q and r s cross, in plan
function cross(px, pz, qx, qz, rx, rz, sx, sz) {
  const d = (qx - px) * (sz - rz) - (qz - pz) * (sx - rx);
  if (Math.abs(d) < 1e-12) return false;
  const u = ((rx - px) * (sz - rz) - (rz - pz) * (sx - rx)) / d, v = ((rx - px) * (qz - pz) - (rz - pz) * (qx - px)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

// The groups of a signal crossing whose traffic the walk edges `ids` are laid across while it has green: any lane on the
// way in or out, and the ways straight through the middle. A turn inside the crossing gives way to whoever walks.
export function crossedBy(roads, j, walk, ids) {
  const found = new Set(), runs = ids.map((id) => walk.edges[id].pts);
  const laid = (p, i) => runs.some((q) => {
    for (let o = 0; o + 5 < q.length; o += 3) {
      if (Math.abs(p.y[i] - q[o + 1]) < 2.5 && cross(p.x[i], p.z[i], p.x[i + 1], p.z[i + 1], q[o], q[o + 2], q[o + 3], q[o + 5])) return true;
    }
    return false;
  });
  j.a.forEach(([edge, end], arm) => {
    const d = edge * 2 + (end ? 0 : 1), path = {};
    for (const d2 of roads.next(d)) {
      const through = roads.turn(d, d2) === 'through', out = j.a.findIndex((a) => a[0] === d2 >> 1);
      // every lane of the widest road in
      for (let k = 0; k < 6; k++) {
        const p = roads.path(d, d2, roads.next(d2)[0], k, path);
        if (!p) continue;
        for (let i = 0; i + 1 < p.n && p.s[i] <= p.boxTo + PAST; i++) {
          const leaving = p.s[i] > p.boxTo;
          if (!leaving && p.s[i] >= p.boxFrom && !through) continue;
          if (laid(p, i)) found.add(!leaving ? j.g[arm] : out >= 0 ? j.g[out] : walkGroup(j, p.x[i + 1] - p.x[i], p.z[i + 1] - p.z[i]));
        }
      }
    }
  });
  return found;
}

// Gives each signal crossing its w and c, from the walk graph: the lights are timed by how far there is to walk, and a
// crosswalk that would be walked across a road on green is walked with the other group, or never. graph:
// roads.graph.json's object, for the places of the nodes. roads: lanesOf, or none (no crosswalk is set apart then).
export function signalWalks(traffic, graph, walk, roads = null) {
  const lit = traffic.j.filter((j) => j.g), seen = new Set();
  for (const j of lit) { j.w = [0, 0]; delete j.c; }
  for (let id = 0; id < walk.edges.length; id++) {
    if (!(walk.edges[id].flags & WALK_FLAG_BITS.CROSSING)) continue;
    const c = crosswalkOf(walk, id), x = Math.round(c.x * 10), z = Math.round(c.z * 10);
    if (seen.has(`${x} ${z}`)) continue;
    seen.add(`${x} ${z}`);
    let best = CROSSWALK, at;
    for (const j of lit) {
      for (const k of j.n) {
        const d = Math.hypot(graph.n[4 * k] / 10 - c.x, graph.n[4 * k + 1] / 10 - c.z);
        if (d <= best) { best = d; at = j; }
      }
    }
    if (!at) continue;
    let g = walkGroup(at, c.dx, c.dz);
    const cut = roads && crossedBy(roads, at, walk, c.ids);
    if (cut?.has(g)) {
      g = cut.has(1 - g) ? -1 : 1 - g;
      (at.c ??= []).push([x, z, g]);
    }
    if (g >= 0) at.w[g] = Math.max(at.w[g], Math.ceil(c.len * 10));
  }
  return traffic;
}

// -- the bus --------------------------------------------------------------------------------

// the ways on from d, through the edges inside a crossing: as next(d) of lanes.js, with the edges between
function onward(net, off, inner, rules) {
  const leaving = new Map();
  for (const e of net.edges) {
    for (const dir of e.flags & FLAG.ONEWAY ? [0] : [0, 1]) {
      const d = e.id * 2 + dir, from = dir ? e.b : e.a;
      if (off.has(d)) continue;
      if (!leaving.has(from)) leaving.set(from, []);
      leaving.get(from).push(d);
    }
  }
  // the heading of travel as d is left (end 1) or entered (end 0)
  const way = (d, end) => heading({ edge: net.edges[d >> 1], end: end ^ (d & 1) }) + (end ? Math.PI : 0);
  const found = new Map();
  return (d) => {
    let list = found.get(d);
    if (list) return list;
    const by = new Map(); // d2 -> the metres of the edges on the shortest way to it
    const walk = (from, via) => {
      const e = net.edges[from >> 1], node = from & 1 ? e.a : e.b, rule = rules.get(`${e.id} ${node}`);
      for (const d2 of leaving.get(node) ?? []) {
        const id = d2 >> 1;
        if (d2 === (from ^ 1) || d2 === (d ^ 1) || (rule && (rule.no.has(id) || (rule.only && !rule.only.has(id))))) continue;
        if (!inner.has(id)) {
          if (!by.has(d2) || via.length < by.get(d2).length) by.set(d2, via);
        } else if (via.length < INNER && id !== d >> 1 && !via.some((v) => v >> 1 === id)) walk(d2, [...via, d2]);
      }
    };
    walk(d, []);
    const all = [...by].map(([d2, via]) => ({ d2, via }));
    const turn = ({ d2 }) => Math.abs(Math.atan2(Math.sin(way(d2, 0) - way(d, 1)), Math.cos(way(d2, 0) - way(d, 1))));
    const ahead = all.filter((v) => turn(v) <= BACK);
    found.set(d, (list = ahead.length ? ahead : all));
    return list;
  };
}

// The cheapest way from d to goal, at least one move long: [.., goal] without d, or null.
function cheapest(next, cost, d, goal) {
  const best = new Map(), back = new Map(), open = [[0, d]];
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0] || (open[i][0] === open[k][0] && open[i][1] < open[k][1])) k = i;
    const [far, at] = open[k];
    open[k] = open[open.length - 1];
    open.pop();
    if (far > (at === d ? 0 : best.get(at))) continue;
    if (at === goal && far > 0) break;
    for (const { d2, via } of next(at)) {
      const to = far + cost(d2) + via.reduce((sum, v) => sum + cost(v), 0);
      if (best.has(d2) && best.get(d2) <= to) continue;
      best.set(d2, to); back.set(d2, at); open.push([to, d2]);
    }
  }
  if (!back.has(goal)) return null;
  const out = [goal];
  for (let at = back.get(goal); at !== d; at = back.get(at)) out.unshift(at);
  return out;
}

// Puts each stop on the loop as near its map place (of: [{ x, z }]) as will do, where the whole standing bus is clear: its rear out of the
// crossing behind (and off the mouth of a service road, as broad as that road), no crosswalk under it, its front short of the stop line ahead.
function clearStops(net, traffic, route, places, walked, of) {
  const place = nodePlaces(net), nodes = new Set(traffic.j.flatMap((j) => j.n));
  // place -> half the breadth of the narrowest road at a mouth that is no crossing: that is the side road, and the road
  // that carries on is not cut for it
  const mouths = new Map();
  for (const [id, v] of net.nodes) {
    const roads = v.arms.filter((a) => a.edge.cls <= SERVICE);
    if (roads.length >= 3 && !nodes.has(place.get(id))) mouths.set(place.get(id), Math.min(...roads.map((a) => a.edge.nom)));
  }
  const arms = new Map(traffic.j.flatMap((j) => j.a).map((a) => [`${a[0]} ${a[1]}`, a[3] / 10]));
  const legs = [], zones = []; // zones: [from, to, behind], where no part of the bus may stand
  let total = 0;
  for (const d of route) {
    const e = net.edges[d >> 1], dir = d & 1, L = lengthOf(e), from = total;
    const cut = (end) => Math.max(e.trim[end], Math.min(CUT, L / 2));
    const along = (s) => from + (dir ? L - s : s);
    total += L;
    // where the front may be, short of the next road's lane and of the line
    const arm = arms.get(`${e.id} ${1 - dir}`);
    legs.push({ from, to: total, last: arm === undefined ? total - Math.min(CUT, L / 2) : along(arm) });
    const first = place.get(dir ? e.b : e.a), next = place.get(dir ? e.a : e.b);
    if (nodes.has(first)) zones.push([from, from + cut(dir) + BUS_CLEAR]);
    else if (mouths.has(first)) zones.push([from, from + mouths.get(first) + BUS_CLEAR]);
    if (nodes.has(next)) zones.push([arm === undefined ? total - cut(1 - dir) : along(arm), total]);
    else if (mouths.has(next)) zones.push([total - mouths.get(next), total]);
    const hit = {};
    const found = (e.marks ?? []).filter((m) => m[1] === MARK.LADDER || m[1] === MARK.LINES || m[1] === MARK.BRICK).map((m) => m[0]);
    for (const c of walked) {
      project(e.line, c.x, c.z, hit);
      if (hit.dist < (e.nom ?? 0) + 1) found.push(hit.s);
    }
    for (const s of found) zones.push([along(s) - WALK_HALF - BUS_CLEAR, along(s) + WALK_HALF + BUS_CLEAR]);
  }
  const wrap = (u) => ((u % total) + total) % total;
  const legAt = (u) => legs.findIndex((l) => u < l.to);
  // the bus from u - its length to u, against every zone, round the end of the loop as well
  const clear = (u) => u <= legs[legAt(u)].last + 1e-6 && zones.every(([a, b]) => [-total, 0, total].every((k) => u <= a + k + 1e-6 || u - BUS.length >= b + k - 1e-6));
  const q = {};
  return places.map(([i, s], n) => {
    const e = net.edges[route[i] >> 1], was = legs[i].from + (route[i] & 1 ? lengthOf(e) - s / 10 : s / 10);
    // each place where it could first be clear (just behind a zone, or the whole bus just past one), and every half
    // metre round where it was: the loop may bend back nearer the map place than a step along it
    const tries = [was, ...zones.flatMap(([a, b]) => [a, b + BUS.length]), ...legs.map((l) => l.last)];
    for (let d = -REACH; d <= REACH; d += 0.5) tries.push(was + d);
    let u = was, least = Infinity;
    for (const t of tries.map(wrap)) {
      if (Math.min(wrap(t - was), wrap(was - t)) > REACH || !clear(t)) continue;
      const k = legAt(t), edge = net.edges[route[k] >> 1], on = t - legs[k].from;
      sample(edge.line, edge.line.s[0] + (route[k] & 1 ? lengthOf(edge) - on : on), q);
      const far = Math.hypot(q.x - of[n].x, q.z - of[n].z);
      if (far < least) [u, least] = [t, far];
    }
    const k = legAt(u), leg = net.edges[route[k] >> 1], on = u - legs[k].from;
    // whole decimetres, never past the zone it was set against
    const dm = route[k] & 1 ? Math.ceil((lengthOf(leg) - on) * 10 - 1e-6) : Math.floor(on * 10 + 1e-6);
    return [k, dm];
  });
}

// The bus's loop. spec: { streets: [name, ...], stops: [[mapNodeId, headingDeg], ...], nodes: id -> { x, z },
// restrictions: restrictionsOf's list }. Each stop is put on the driven edge nearest its node that runs within 90
// degrees of its heading (compass), in the lane of that edge, short of its crossing's line, and the loop is the cheapest way through them in order (the
// stops are then moved along it to where the standing bus is clear: crosswalks: [{ x, z }] of the walk graph, where there is one): a named street that is not
// listed costs ASTRAY times its length. -> { route, stops }, or null where a stop or a way on to the next is missing (a
// cut of the map, or a map that has changed: the report says so, and a test holds that the shipped file has its loop).
export function busLoop(net, traffic, { streets, stops, nodes, restrictions = [], crosswalks: walked = [] }) {
  if (!stops.every(([id]) => nodes.has(id))) return null;
  const off = new Set(traffic.off), inner = new Set(traffic.j.flatMap((j) => j.i)), rules = new Map();
  for (const r of restrictions) {
    const key = `${r.from} ${r.via}`;
    if (!rules.has(key)) rules.set(key, { only: null, no: new Set() });
    if (r.only) (rules.get(key).only ??= new Set()).add(r.to); else rules.get(key).no.add(r.to);
  }
  const listed = new Set(streets), hit = {}, q = {};
  const at = stops.map(([id, deg]) => {
    const p = nodes.get(id);
    let found = null;
    for (const e of net.edges) {
      if (inner.has(e.id)) continue;
      project(e.line, p.x, p.z, hit);
      sample(e.line, hit.s, q);
      const along = Math.cos(Math.atan2(q.tx, -q.tz) - (deg * Math.PI) / 180);
      // as near: an edge of a listed street before another, and the one that runs the stop's way before one across it
      const near = hit.dist + (listed.has(e.name) ? 0 : 1) + 1 - Math.abs(along);
      if (found && near >= found.near) continue;
      const d = e.id * 2 + (along > 0 ? 0 : 1);
      if (!off.has(d)) found = { d, s: hit.s, near };
    }
    if (!found) return found;
    // between the cuts, where lanes.js has a lane of this edge, and not past the line of a crossing
    const e = net.edges[found.d >> 1], dir = found.d & 1, L = lengthOf(e), cut = Math.min(CUT, L / 2);
    const arm = traffic.j.flatMap((j) => j.a).find((a) => a[0] === e.id && a[1] === 1 - dir);
    const last = arm ? (dir ? L - arm[3] / 10 : arm[3] / 10) : L - cut;
    const u = Math.max(Math.min(dir ? L - found.s : found.s, last), Math.min(cut, last));
    return { d: found.d, s: dir ? L - u : u };
  });
  if (at.includes(null)) return null;
  const next = onward(net, off, inner, rules);
  const cost = (d) => { const e = net.edges[d >> 1]; return lengthOf(e) * (e.name && !listed.has(e.name) ? ASTRAY : 1); };
  const route = [at[0].d], places = [];
  for (let i = 0; i < at.length; i++) {
    places.push([route.length - 1, Math.round(at[i].s * 10)]);
    const from = at[i], to = at[(i + 1) % at.length];
    // the next stop is further along the same edge
    if (i + 1 < at.length && to.d === from.d && (from.d & 1 ? to.s < from.s : to.s > from.s)) continue;
    const path = cheapest(next, cost, from.d, to.d);
    if (!path) return null;
    route.push(...path);
  }
  route.pop(); // the first again
  return { route, stops: clearStops(net, traffic, route, places, walked, stops.map(([id]) => nodes.get(id))) };
}

const WHO = ['goes first', 'stop', 'give way', 'all-way stop', 'signal', 'equal'];

// What a run says about the file: its crossings, its arms by control, and the road cars can use.
export function trafficReport(traffic, graph) {
  const bus = traffic.bus, arms = traffic.j.flatMap((j) => j.a), off = new Set(traffic.off), edges = graph.e.length / 9;
  let either = 0, both = 0;
  for (let e = 0; e < edges; e++) {
    const km = graph.e[9 * e + 2] / 10000, ways = [0, 1].filter((dir) => !off.has(2 * e + dir)).length;
    if (ways) either += km;
    both += km * ways;
  }
  return [
    `${traffic.j.length} crossings, ${arms.length} arms: ${WHO.map((name, c) => `${arms.filter((a) => a[2] === c).length} ${name}`).join(', ')}`,
    `${arms.filter((a) => a[4]).length} signs to draw; ${traffic.j.filter((j) => j.a.some((a) => a[2] === DRIVES.SIGNAL)).length} signalled crossings`,
    `${either.toFixed(1)} km of road with cars, ${both.toFixed(1)} km counting each direction`,
    bus ? `bus loop: ${(bus.route.reduce((sum, d) => sum + graph.e[9 * (d >> 1) + 2], 0) / 10000).toFixed(2)} km of edges, ${bus.stops.length} stops` : 'no bus loop',
  ];
}

// net and junctionList: the road build's, after its markings. keys: the baked tiles (all, when left out).
export function trafficOf(net, junctionList, { tagged = new Map(), ways = [], keys, restrictions = [], noCars = [] } = {}) {
  const drive = used(net, { ways, keys, restrictions });
  const driven = (e) => drive[e.id * 2] || drive[e.id * 2 + 1];

  const list = junctionList.filter((j) => j.arms?.length);
  const at = new Map(list.flatMap((j, i) => j.nodes.map((id) => [id, i]))); // node -> junction
  const kindAt = new Map(list.flatMap((j) => j.nodes.map((id) => [id, j.kind])));
  // Junctions joined over a short piece of road. Only those where cars have three ways: where a drive meets a street is
  // no crossing, and a row of them would make one of a whole block. Not over a ring, whose every entry yields by itself.
  const meets = list.map((j) => j.nodes.reduce((n, id) => n + net.nodes.get(id).arms.filter((a) => driven(a.edge) && !(j.nodes.includes(a.edge.a) && j.nodes.includes(a.edge.b))).length, 0) >= 3);
  const head = list.map((_, i) => i);
  const find = (i) => { while (head[i] !== i) i = head[i] = head[head[i]]; return i; };
  for (const e of net.edges) {
    const A = at.get(e.a), B = at.get(e.b);
    if (A === undefined || B === undefined || !meets[A] || !meets[B] || !driven(e) || e.flags & FLAG.RING || lengthOf(e) > JOIN) continue;
    head[find(A)] = find(B);
  }
  const groups = new Map();
  list.forEach((j, i) => { const root = find(i); if (!groups.has(root)) groups.set(root, []); groups.get(root).push(...j.nodes); });

  const place = nodePlaces(net), out = [], no = [];
  for (const nodes of groups.values()) {
    const ids = new Set(nodes), arms = [], inner = new Set();
    for (const id of nodes) {
      for (const { edge, end } of net.nodes.get(id).arms) {
        // a long way round from the crossing back to it is a road like any other
        if (ids.has(edge.a) && ids.has(edge.b) && lengthOf(edge) <= JOIN) inner.add(edge);
        else if (driven(edge)) arms.push({ edge, end });
      }
    }
    // one or two arms: nothing can cross. So a mapped signal where only service roads leave the through road has no lights:
    // cars do not use them, and it is left out on purpose.
    if (arms.length < 3) continue;
    // the ways through it that tools/roads.json keeps cars off, each { from, to } an OSM way
    for (const rule of noCars) {
      for (const a of arms) {
        for (const b of arms) {
          if (a !== b && `w${a.edge.way}` === rule.from && `w${b.edge.way}` === rule.to) no.push([a.edge.id * 2 + 1 - a.end, b.edge.id * 2 + b.end]);
        }
      }
    }
    const who = controls(net, arms, nodes, [...inner], tagged, kindAt);
    const into = arms.map((arm, i) => ({ ...arm, who: who[i] })).filter(({ edge, end }) => drive[edge.id * 2 + 1 - end])
      .sort((p, q) => p.edge.id - q.edge.id || p.end - q.end);
    const a = into.map(({ edge, end, who: [control, sign] }) => [edge.id, end, control, Math.round(stopLine(edge, end) * 10), sign]);
    if (a.length > 1 && a.every((arm) => arm[2] === DRIVES.STOP)) for (const arm of a) arm[2] = DRIVES.ALL_WAY;
    out.push({
      n: nodes.map((id) => place.get(id)).sort((p, q) => p - q),
      i: [...inner].filter(driven).map((e) => e.id).sort((p, q) => p - q),
      a,
      ...(a.some((arm) => arm[2] === DRIVES.SIGNAL) && lightGroups(into)),
    });
  }
  out.sort((p, q) => p.n[0] - q.n[0]);
  return { v: 1, off: [...drive.keys()].filter((d) => !drive[d]), ...(no.length && { no }), j: out };
}
