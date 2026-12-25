// traffic.mjs: what the traffic needs beyond the road graph: which nodes make one crossing, who stops on each arm, and
// which directions of which edges cars drive. Bake only.
//
// traffic.json, beside roads.graph.json. Nodes are places in graph.n, edges are graph edge ids, and a directed edge is
// d = edge * 2 + dir (dir 0 runs from a to b, 1 from b to a).
//   { "v": 1,
//     "off": [d, ...],                        directed edges no car uses
//     "j": [ { "n": [node, ...], "i": [edge, ...],          one crossing: its nodes and the edges inside it
//              "a": [ [edge, end, control, stop_dm, sign], ... ] } ],    arms cars come in by; end 0 = at a, 1 = at b
//     "no": [[d, d2], ...] }                  ways through a crossing no car takes
// control: 0 goes first, 1 stop, 2 give way, 3 all-way stop, 4 signal, 5 equal (slow and yield, no stop).
// stop_dm: s of the stop line on the edge, decimetres from a. sign 1: draw the sign.
import { CLASSES, CONTROL, FLAG, MARK, sample } from '../../../src/shared/road.js';
import { tileKey, TILE_SIZE } from '../../../src/shared/tilegrid.js';
import { rankOf } from './junctions.mjs';
import { barAt } from './markings.mjs';

export const DRIVES = { FIRST: 0, STOP: 1, GIVE: 2, ALL_WAY: 3, SIGNAL: 4, EQUAL: 5 };
const PUBLIC = CLASSES.indexOf('living_street'); // cars keep to this class and above
const JOIN = 25;                                 // metres: a shorter piece of road makes two junctions one crossing
const STRAIGHT = (145 * Math.PI) / 180;          // two arms at more than this to each other are one road
const CUT = 7, BEYOND = 0.7;                     // metres: where a lane is cut before a node, and a bare stop line past that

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

const WHO = ['goes first', 'stop', 'give way', 'all-way stop', 'signal', 'equal'];

// What a run says about the file: its crossings, its arms by control, and the road cars can use.
export function trafficReport(traffic, graph) {
  const arms = traffic.j.flatMap((j) => j.a), off = new Set(traffic.off), edges = graph.e.length / 9;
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
    // one or two arms: nothing can cross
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
    const a = arms.flatMap(({ edge, end }, i) => (drive[edge.id * 2 + 1 - end]
      ? [[edge.id, end, who[i][0], Math.round(stopLine(edge, end) * 10), who[i][1]]] : []));
    if (a.length > 1 && a.every((arm) => arm[2] === DRIVES.STOP)) for (const arm of a) arm[2] = DRIVES.ALL_WAY;
    out.push({
      n: nodes.map((id) => place.get(id)).sort((p, q) => p - q),
      i: [...inner].filter(driven).map((e) => e.id).sort((p, q) => p - q),
      a: a.sort((p, q) => p[0] - q[0] || p[1] - q[1]),
    });
  }
  out.sort((p, q) => p.n[0] - q.n[0]);
  return { v: 1, off: [...drive.keys()].filter((d) => !drive[d]), ...(no.length && { no }), j: out };
}
