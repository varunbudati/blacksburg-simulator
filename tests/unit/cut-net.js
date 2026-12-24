// cut-net.js: a plain road network from streets drawn by hand, so that junctions and markings can be tried on exact
// shapes by themselves: widths, joins and curves in their simplest form. Not a test file.
import { CLASSES, CONTROL, FLAG, makeLine } from '../../src/shared/road.js';

const LANE = [3.6, 3.5, 3.5, 3.4, 3.3, 3.1, 3, 3, 3, 3, 3, 3];
const MARGIN = [2.1, 1, 0.3, 0.3, 0.5, 0.2, 0.6, 0, 0, 0, 0, 0];
const SERVICE = { alley: 'alley', parking_aisle: 'aisle', driveway: 'driveway', 'drive-through': 'driveway' };

function spec(tags) {
  if (!tags.highway || tags.area === 'yes') return null;
  const link = tags.highway.endsWith('_link');
  let name = tags.highway.replace(/_link$/, '');
  if (name === 'service') name = SERVICE[tags.service] ?? 'service';
  const cls = CLASSES.indexOf(name);
  if (cls < 0) return null;
  const ring = tags.junction === 'roundabout', reversed = tags.oneway === '-1';
  const oneway = reversed || ring || tags.oneway === 'yes' || (name === 'motorway' && tags.oneway !== 'no');
  const single = name === 'alley' || name === 'driveway';
  const total = Math.round(Number(tags.lanes)) || (single || link || ring || (oneway && name !== 'primary' && name !== 'motorway') ? 1 : 2);
  const back = oneway ? 0 : Math.floor(total / 2);
  let w = total * (link && total === 1 ? 4.8 : LANE[cls]) + (link || single || name === 'service' ? 0 : 2 * MARGIN[cls]);
  if (ring && total === 1) w = 5.5;
  else if (oneway && total === 1 && !link && !single) w = Math.max(w, name === 'service' ? 4 : 4.8);
  if (single) w = total > 1 ? 6 : name === 'alley' ? 3.6 : 3;
  let flags = (oneway ? FLAG.ONEWAY : 0) | (ring ? FLAG.RING : 0) | (link ? FLAG.LINK : 0);
  if (tags.bridge && tags.bridge !== 'no') flags |= FLAG.BRIDGE;
  if (tags.surface === 'concrete') flags |= FLAG.CONCRETE;
  const turn = [tags['turn:lanes:forward'] ?? (oneway ? tags['turn:lanes'] : undefined), tags['turn:lanes:backward']];
  return {
    cls, flags, lanes: [total - back, back], half: Math.max(w, 3) / 2, name: tags.name ?? '', layer: Number(tags.layer) || (flags & FLAG.BRIDGE ? 1 : 0),
    lines: tags.lane_markings === 'yes' ? true : tags.lane_markings === 'no' ? false : undefined, turn: reversed ? turn.reverse() : turn, reversed,
  };
}

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// centripetal Catmull-Rom at about 2 m steps; long segments get points near their ends, so straights stay straight
function smooth(p, before, after) {
  const q = [p[0]];
  for (let i = 0; i + 1 < p.length; i++) {
    const L = gap(p[i], p[i + 1]), k = Math.min(6, L / 3);
    const at = (d) => [p[i][0] + ((p[i + 1][0] - p[i][0]) * d) / L, p[i][1] + ((p[i + 1][1] - p[i][1]) * d) / L];
    if (L > 12) q.push(at(k), at(L - k));
    q.push(p[i + 1]);
  }
  const out = [q[0]];
  for (let i = 0; i + 1 < q.length; i++) {
    const p1 = q[i], p2 = q[i + 1];
    const p0 = q[i - 1] ?? before ?? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3 = q[i + 2] ?? after ?? [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const n = Math.max(1, Math.ceil(gap(p1, p2) / 2));
    const t1 = Math.sqrt(gap(p0, p1)) || 1e-3, t2 = t1 + (Math.sqrt(gap(p1, p2)) || 1e-3), t3 = t2 + (Math.sqrt(gap(p2, p3)) || 1e-3);
    const lerp = (a, b, ta, tb, t) => [(a[0] * (tb - t) + b[0] * (t - ta)) / (tb - ta), (a[1] * (tb - t) + b[1] * (t - ta)) / (tb - ta)];
    for (let k = 1; k <= n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const a1 = lerp(p0, p1, 0, t1, t), a2 = lerp(p1, p2, t1, t2, t), a3 = lerp(p2, p3, t2, t3, t);
      out.push(lerp(lerp(a1, a2, 0, t2, t), lerp(a2, a3, t1, t3, t), t1, t2, t));
    }
  }
  const apart = out.filter((v, i) => !i || gap(v, out[i - 1]) > 0.05);
  return apart.length > 1 ? apart : [p[0], p[p.length - 1]];
}

const CONTROLS = { traffic_signals: CONTROL.SIGNAL, stop: CONTROL.STOP, give_way: CONTROL.GIVE_WAY };

function netOfCut(cut) {
  const list = [];
  for (const way of cut.ways) {
    const s = spec(way.tags);
    const ids = way.nodes.filter((id) => cut.nodes.has(id));
    if (s && ids.length > 1) list.push({ way: way.id, ids: s.reversed ? ids.reverse() : ids, s });
  }
  const degree = new Map();
  for (const w of list) w.ids.forEach((id, i) => degree.set(id, (degree.get(id) ?? 0) + (i === 0 || i === w.ids.length - 1 ? 1 : 2)));
  // cut at junctions, then join across nodes of two where nothing changes
  const pieces = [];
  for (const w of list) {
    let from = 0;
    for (let i = 1; i < w.ids.length; i++) {
      if (i === w.ids.length - 1 || degree.get(w.ids[i]) >= 3) { pieces.push({ way: w.way, ids: w.ids.slice(from, i + 1), s: w.s }); from = i; }
    }
  }
  const key = (s) => [s.cls, s.flags, s.lanes, s.half, s.name, s.layer, s.lines, s.turn].join();
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < pieces.length && !again; i++) {
      const a = pieces[i], id = a.ids[a.ids.length - 1];
      if (degree.get(id) !== 2) continue;
      const k = pieces.findIndex((b) => b !== a && b.ids[0] === id && key(b.s) === key(a.s));
      if (k < 0) continue;
      pieces[i] = { way: a.way, ids: a.ids.concat(pieces[k].ids.slice(1)), s: a.s };
      pieces.splice(k, 1);
      again = true;
    }
  }
  const nodes = new Map();
  const node = (id) => {
    if (!nodes.has(id)) {
      const t = cut.tagged.get(id), { x, z } = cut.nodes.get(id);
      const control = t?.highway === 'stop' && t.stop === 'all' ? CONTROL.ALL_WAY : CONTROLS[t?.highway] ?? CONTROL.NONE;
      nodes.set(id, { id, x, z, control, arms: [] });
    }
    return nodes.get(id);
  };
  const xz = (id) => [cut.nodes.get(id).x, cut.nodes.get(id).z];
  const ends = new Map();
  for (const p of pieces) for (const end of [0, 1]) {
    const id = p.ids[end ? p.ids.length - 1 : 0];
    if (!ends.has(id)) ends.set(id, []);
    ends.get(id).push({ p, end });
  }
  // where a road carries on, both sides are smoothed with the other's next point and share the heading
  const neighbour = ({ p, end }) => {
    const ids = end ? p.ids.slice().reverse() : p.ids, a = xz(ids[0]), b = xz(ids[1]), L = gap(a, b);
    return L > 8 ? [a[0] + ((b[0] - a[0]) * 6) / L, a[1] + ((b[1] - a[1]) * 6) / L] : b;
  };
  for (const arms of ends.values()) {
    if (arms.length !== 2) continue;
    const [a, b] = arms;
    (a.p.next ??= [])[a.end] = neighbour(b);
    (b.p.next ??= [])[b.end] = neighbour(a);
  }
  const edges = pieces.map((p, id) => {
    const pts = smooth(p.ids.map(xz), p.next?.[0], p.next?.[1]);
    const n = pts.length, all = (v) => pts.map(() => v);
    const heading = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
    const line = makeLine(pts.map((q) => q[0]), pts.map((q) => q[1]), all(0), all(p.s.half), all(p.s.half), 0,
      p.next?.[0] ? heading(p.next[0], pts[1]) : undefined, p.next?.[1] ? heading(pts[n - 2], p.next[1]) : undefined);
    const edge = {
      id, way: p.way, a: p.ids[0], b: p.ids[p.ids.length - 1], ids: p.ids, cls: p.s.cls, flags: p.s.flags, lanes: p.s.lanes, nom: p.s.half,
      speed: 25, layer: p.s.layer, name: p.s.name, lines: p.s.lines, turn: p.s.turn,
      line, trim: [0, 0], parking: [], lot: [], gaps: [], marks: [], piers: [], skirt: [],
    };
    node(edge.a).arms.push({ edge, end: 0 });
    node(edge.b).arms.push({ edge, end: 1 });
    // crossings and controls on the way need their place
    for (const nid of p.ids) if (cut.tagged.has(nid)) node(nid);
    return edge;
  });
  return { edges, nodes, paths: [], brickCrossings: new Set() };
}

// A net from streets drawn by hand: `points` { id: [x, z] }, `ways` [{ path: [ids], highway, ...tags }] and the tags
// of nodes by id.
export function netOfMap(points, ways, tagged = {}) {
  const tags = new Map(Object.entries(tagged).map(([id, t]) => [Number(id), t]));
  const nodes = new Map(Object.entries(points).map(([id, [x, z]]) => [Number(id), { x, z }]));
  const list = ways.map(({ path, ...t }, i) => ({ id: i + 1, nodes: path, tags: t }));
  return { net: netOfCut({ ways: list, nodes, tagged: tags }), tagged: tags };
}
