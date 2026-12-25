// lanes.js: the lanes cars drive and the paths through crossings, from the road graph, traffic.json and the road pieces
// of the loaded tiles. Pure: no DOM, no three.js.
//
// World axes as everywhere: +x east, +z south, y metres above originElevM. A heading is atan2(tz, tx) in radians, so
// right of travel is (-tz, tx) and a positive change of heading is a right turn. Lengths and s are metres.
// d = edge * 2 + dir, a directed edge: dir 0 runs from a to b (the way of the edge's s), 1 from b to a.
// Lane k counts from the divider outward, as laneOffset in road.js and the entries of a turn-lane string.
// traffic.json: off = the d no car uses; no = the [d, d2] through a crossing no car takes; j = the crossings, each with inner edges j[].i and arms j[].a =
// [edge, end, control, stop_dm (decimetres of the edge's s, from a), sign], end 0 at a, 1 at b.
//
// A car is never on an inner edge as its d: a crossing with inner edges is one crossing. next(d) gives the arms a car can
// leave by, through any inner edges (there are up to three on a way), and path() follows their lanes in between.
import { FLAG, laneOffset, project, sample, valueAt } from './road.js';

const CUT = 7;         // metres: where a lane is cut before a node, at most
// the handles of a curve through a crossing, at its two ends, of the chord: the first pair that keeps the longest car on
// the paving and does not whip it round. The first is the usual one; long ones turn late, round the outside of a sharp
// corner.
const HANDLES = [[0.4, 0.4], [0.55, 0.55], [0.15, 0.15], [0.75, 0.75], [0.95, 0.75], [0.45, 0.95], [0.95, 0.15]];
const BODY = { length: 5.9, width: 2.05 }; // the longest car
const OVER = 0.15;     // metres a corner may stand off the paving before a curve is changed
const FAR = 0.5;       // metres off that no way is driven with, while there is another
const TIGHT = 4.5;     // metres: a car swung round on less than this radius slides sideways
const STEP = 2;        // metres between a lane's places, at most
const CURVE_STEP = 1;  // the same through a crossing
const INNER = 3;       // inner edges on one way through a crossing
const TURN = (40 * Math.PI) / 180;
const BACK = (135 * Math.PI) / 180; // a change of heading over this turns back
const CELL = 32;       // metres, the grid of the junctions
const NEAR = 1.5;      // metres: paving further than this above or below a path is another road's
const SHORT = 1;       // metres an edge's pieces may fall short of its length and still be all of it
// where a car may wait: clear of every way through the crossing from another lane, or whoever drives that way stops
// behind it for good
const CLEAR = 2.2;     // metres between the middle of the waiting lane and of the way
const BEHIND = 30;     // metres before the cut that a queue is looked at
const PAST = 10;       // metres past its box that a way is still looked at
const SPACING = 0.5;   // metres between the places compared

const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// graph: roads.graph.json. traffic: traffic.json.
export function createRoads(graph, traffic) {
  const E = graph.e, lengthOf = (e) => E[9 * e + 2] / 10;
  const startNode = (d) => E[9 * (d >> 1) + (d & 1)], endNode = (d) => E[9 * (d >> 1) + 1 - (d & 1)];
  const off = new Set(traffic.off);
  const inner = new Set(traffic.j.flatMap((j) => j.i));
  const crossing = new Set(traffic.j.flatMap((j) => j.n)); // the nodes of crossings
  const stops = new Map(); // d -> s of its stop line, from a
  const armOf = new Map(); // d -> the crossing it leads into
  for (const j of traffic.j) {
    for (const [edge, end, , stop] of j.a) { const d = edge * 2 + (end ? 0 : 1); stops.set(d, stop / 10); armOf.set(d, j); }
  }
  // all kept until the pieces change
  const holds = new Map();  // crossing -> Map(its lanes -> s up to which a car there is clear)
  const shapes = new Map(); // way -> [by lanes: { h: its handles, far: the car's places it leaves over FAR off }]
  const traced = new Map(); // way -> [by lanes: the path]
  const turns = new Map();  // way -> the lanes of d that may be taken for it
  const fitting = new Map(); // way -> boolean
  const forget = () => { holds.clear(); shapes.clear(); traced.clear(); turns.clear(); fitting.clear(); };
  // d and d2 as one number (there are under 32768 of each), and the two lanes as another
  const wayKey = (d, d2) => d * 32768 + d2;
  const barred = new Set((traffic.no ?? []).map(([d, d2]) => wayKey(d, d2))); // ways through a crossing no car takes
  const laneKey = (k, k2) => k * 16 + k2;
  const leaving = new Map(); // node -> the d cars may take from it
  const into = new Map();    // node -> the edges that meet it
  for (let e = 0; e < E.length / 9; e++) {
    for (const node of [E[9 * e], E[9 * e + 1]]) { if (!into.has(node)) into.set(node, []); into.get(node).push(e); }
    for (const dir of E[9 * e + 4] & FLAG.ONEWAY ? [0] : [0, 1]) {
      const d = e * 2 + dir;
      if (off.has(d)) continue;
      if (!leaving.has(startNode(d))) leaving.set(startNode(d), []);
      leaving.get(startNode(d)).push(d);
    }
  }
  const rules = new Map(); // "edge node" -> { only: Set or null, no: Set }
  for (let i = 0; i < graph.t.length; i += 4) {
    const [from, via, to, only] = graph.t.slice(i, i + 4), key = `${from} ${via}`;
    if (!rules.has(key)) rules.set(key, { only: null, no: new Set() });
    if (only) (rules.get(key).only ??= new Set()).add(to); else rules.get(key).no.add(to);
  }

  // d -> Map(d2 -> the inner d between them), the shortest such way
  const ways = new Map();
  const waysOf = (d) => {
    let found = ways.get(d);
    if (found) return found;
    ways.set(d, (found = new Map()));
    const long = (via) => via.reduce((sum, v) => sum + lengthOf(v >> 1), 0);
    const walk = (from, via) => {
      const node = endNode(from), rule = rules.get(`${from >> 1} ${node}`);
      for (const d2 of leaving.get(node) ?? []) {
        const e = d2 >> 1;
        // no U-turn, here or back along the road it came by
        if (d2 === (from ^ 1) || d2 === (d ^ 1) || (rule && (rule.no.has(e) || (rule.only && !rule.only.has(e))))) continue;
        if (!inner.has(e)) {
          if (!barred.has(wayKey(d, d2)) && (!found.has(d2) || long(via) < long(found.get(d2)))) found.set(d2, via);
        } else if (via.length < INNER && e !== d >> 1 && !via.some((v) => v >> 1 === e)) walk(d2, [...via, d2]);
      }
    };
    walk(d, []);
    return found;
  };
  const after = new Map(); // d -> [d2, ...]
  const every = new Map(); // the same before the turns back are taken out, for while the roads are not loaded

  // -- the pieces -----------------------------------------------------------------------------
  const edges = new Map(); // edge -> { pieces: [{ key, p }], cut0, cut1, length, whole }
  const held = new Map();  // key -> the edges it has pieces of

  // the junctions' paving, by cell: [{ key, p }]
  const cells = new Map(), covered = new Map(); // key -> the cells it has junctions in
  const cellOf = (i, j) => i * 100003 + j;
  const addPolys = (key, polys) => {
    const mine = new Set();
    for (const p of polys) {
      if (p.walk) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < p.p.length; i += 2) {
        x0 = Math.min(x0, p.p[i]); x1 = Math.max(x1, p.p[i]); z0 = Math.min(z0, p.p[i + 1]); z1 = Math.max(z1, p.p[i + 1]);
      }
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const c = cellOf(i, j);
          if (!cells.has(c)) cells.set(c, []);
          cells.get(c).push({ key, p });
          mine.add(c);
        }
      }
    }
    covered.set(key, mine);
  };

  // The height of the paving at (x, z) beside a path: the highest of the junctions there and of the ribbons of the edges
  // given, as a walker would stand on it; y, the guess from the lines, where there is neither.
  const paving = (x, z, y, ids) => {
    let best = -Infinity;
    const take = (h) => { if (h > best && Math.abs(h - y) < NEAR) best = h; };
    for (const { p } of cells.get(cellOf(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      for (let i = 0; i + 2 < p.t.length; i += 3) {
        const a = p.t[i], b = p.t[i + 1], c = p.t[i + 2], ax = p.p[2 * a], az = p.p[2 * a + 1];
        const bx = p.p[2 * b] - ax, bz = p.p[2 * b + 1] - az, cx = p.p[2 * c] - ax, cz = p.p[2 * c + 1] - az;
        const area = bx * cz - bz * cx;
        const u = ((x - ax) * cz - (z - az) * cx) / area, v = (bx * (z - az) - bz * (x - ax)) / area;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) take(p.y[a] + u * (p.y[b] - p.y[a]) + v * (p.y[c] - p.y[a]));
      }
    }
    for (const id of ids) {
      for (const { p } of edges.get(id)?.pieces ?? []) {
        project(p.line, x, z, hit);
        if (hit.s <= p.ends[0] + 1e-3 || hit.s >= p.ends[1] - 1e-3) continue;
        sample(p.line, hit.s, q);
        if (hit.dist <= (hit.off > 0 ? q.hr : q.hl) + 0.01) take(q.y);
      }
    }
    return best === -Infinity ? y : best;
  };

  const measure = (E2, e) => {
    const L = lengthOf(e);
    let reach = 0, length = 0;
    E2.pieces.sort((a, b) => a.p.o[0] - b.p.o[0]);
    for (const { p } of E2.pieces) {
      if (p.o[0] <= reach + SHORT) reach = Math.max(reach, p.o[1]);
      length = Math.max(length, p.line.s[p.line.n - 1]);
    }
    E2.whole = reach >= L - Math.min(SHORT, L / 2);
    if (!E2.whole) return;
    E2.length = length;
    // a piece knows the trim of an end it holds
    let t0 = 0, t1 = 0;
    for (const { p } of E2.pieces) {
      if (p.line.s[0] < 0.05) t0 = Math.max(t0, p.ends[0]);
      if (p.line.s[p.line.n - 1] > length - 0.05) t1 = Math.max(t1, length - p.ends[1]);
    }
    let room0 = length / 2, room1 = length / 2;
    // a short piece between a crossing and a node where the road only carries on: the turn gets most of it
    const a = crossing.has(E[9 * e]), b = crossing.has(E[9 * e + 1]);
    if (a !== b && length < 2 * CUT) { room0 = length * (a ? 0.75 : 0.25); room1 = length - room0; }
    let c0 = Math.max(t0, Math.min(CUT, room0)), c1 = Math.max(t1, Math.min(CUT, room1));
    if (c0 + c1 > length) { if (t0 >= t1) c1 = Math.max(length - c0, 0); else c0 = Math.max(length - c1, 0); }
    E2.cut0 = Math.min(c0, length); E2.cut1 = Math.min(c1, length);
  };

  // the piece that draws s of an edge
  const pieceAt = (E2, s) => {
    let best = null, near = Infinity;
    for (const { p } of E2.pieces) {
      const miss = Math.max(p.o[0] - s, s - p.o[1], 0);
      if (miss < near) { best = p; near = miss; }
      if (!miss) break;
    }
    return best;
  };

  // metres right of the line of the middle of lane k going dir, following the paint where the lines shift
  const offsetOf = (p, s, k, dir, q) => {
    if (!p.ease) return laneOffset(p, k, dir ? -1 : 1);
    const [f, b] = p.lanes;
    const half = Math.min(valueAt(p.ease, s, 1), (q.hl + q.hr) / 2);
    const middle = f > 0 && b > 0 ? valueAt(p.ease, s, 2) : -half + (2 * half * b) / Math.max(f + b, 1);
    const back = (dir ? b : f) > 0 ? dir === 1 : dir === 0;
    const n = Math.max(back ? b : f, 1), i = Math.min(Math.max(k, 0), n - 1);
    return back ? middle - ((i + 0.5) * (middle + half)) / n : middle + ((i + 0.5) * (half - middle)) / n;
  };

  const q = {}, hit = {};
  // lane k of d at u metres along the travel: its place and the unit heading of travel
  const place = (d, k, u, out) => {
    const E2 = edges.get(d >> 1), dir = d & 1, s = dir ? E2.length - u : u, p = pieceAt(E2, s);
    sample(p.line, s, q);
    const offset = offsetOf(p, s, k, dir, q);
    out.x = q.x - q.tz * offset; out.z = q.z + q.tx * offset; out.y = q.y;
    out.tx = dir ? -q.tx : q.tx; out.tz = dir ? -q.tz : q.tz;
    return out;
  };
  const from = (d) => { const E2 = edges.get(d >> 1); return d & 1 ? E2.cut1 : E2.cut0; };
  const to = (d) => { const E2 = edges.get(d >> 1); return E2.length - (d & 1 ? E2.cut0 : E2.cut1); };

  // -- the path being written -----------------------------------------------------------------
  const xs = [], ys = [], zs = [], us = [], ss = [];
  let n = 0, run = 0;
  const add = (x, y, z, u) => {
    if (n) {
      const step = Math.hypot(x - xs[n - 1], z - zs[n - 1]);
      if (step < 0.02) return;
      run += step;
    }
    xs[n] = x; ys[n] = y; zs[n] = z; us[n] = u; ss[n] = run; n++;
  };

  const at = {}, stations = [];
  // the places of lane k of d from cut to cut; their u is kept for the stop line
  const lane = (d, k, a, b) => {
    const E2 = edges.get(d >> 1), dir = d & 1;
    stations.length = 0;
    stations.push(a, b);
    for (const { p } of E2.pieces) {
      for (let i = 0; i < p.line.n; i++) {
        const s = p.line.s[i], u = dir ? E2.length - s : s;
        if (u > a + 0.05 && u < b - 0.05 && s >= p.o[0] - 1e-3 && s <= p.o[1] + 1e-3) stations.push(u);
      }
    }
    stations.sort((x, y) => x - y);
    for (let i = 0; i < stations.length; i++) {
      const u0 = i ? stations[i - 1] : stations[0], u1 = stations[i], steps = Math.max(Math.ceil((u1 - u0) / STEP), 1);
      for (let j = i ? 1 : steps; j <= steps; j++) {
        place(d, k, u0 + ((u1 - u0) * j) / steps, at);
        add(at.x, at.y, at.z, u0 + ((u1 - u0) * j) / steps);
      }
    }
  };

  // the height of an edge's line beside (x, z)
  const heightOf = (d, x, z) => {
    const E2 = edges.get(d >> 1);
    let best = Infinity, y = 0;
    for (const { p } of E2.pieces) {
      project(p.line, x, z, hit);
      if (hit.dist < best) { best = hit.dist; y = sample(p.line, hit.s, q).y; }
    }
    return y;
  };

  // a cubic from the last place of lane d to the first of lane d2
  const start = {}, end = {};
  const curve = (d, k, d2, k2, arms, [h0, h1]) => {
    place(d, k, to(d), start);
    place(d2, k2, from(d2), end);
    const chord = Math.hypot(end.x - start.x, end.z - start.z);
    const ax = start.x + start.tx * h0 * chord, az = start.z + start.tz * h0 * chord;
    const bx = end.x - end.tx * h1 * chord, bz = end.z - end.tz * h1 * chord;
    const steps = Math.max(Math.ceil((chord * 1.2) / CURVE_STEP), 2);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, v = 1 - t, c0 = v * v * v, c1 = 3 * v * v * t, c2 = 3 * v * t * t, c3 = t * t * t;
      const x = c0 * start.x + c1 * ax + c2 * bx + c3 * end.x, z = c0 * start.z + c1 * az + c2 * bz + c3 * end.z;
      add(x, paving(x, z, v * heightOf(d, x, z) + t * heightOf(d2, x, z), arms), z, NaN);
    }
  };

  // -- lanes ------------------------------------------------------------------------------------
  const lanesOf = (d) => Math.max(E[9 * (d >> 1) + 5 + (d & 1)], 1);
  // the heading of d where it is cut before its end, or of d2 where it is cut after its start
  const headingAt = (d, atEnd) => {
    if (edges.get(d >> 1)?.whole) { place(d, 0, atEnd ? to(d) : from(d), at); return Math.atan2(at.tz, at.tx); }
    const a = 4 * startNode(d), b = 4 * endNode(d);
    return Math.atan2(graph.n[b + 1] - graph.n[a + 1], graph.n[b] - graph.n[a]);
  };
  const change = (d, d2) => { const h = headingAt(d, true); return angle(headingAt(d2, false) - h); };
  const turnOf = (by) => (by > TURN ? 'right' : by < -TURN ? 'left' : 'through');

  // the lanes of d that may be taken when d2 is next: by the turn lanes, else by the side the turn is to
  const sides = (d, d2) => {
    const count = lanesOf(d), by = change(d, d2), turn = turnOf(by), text = graph.u[`${d >> 1}${d & 1 ? 'r' : ''}`];
    if (text) {
      const lists = text.split('|').map((entry) => entry.split(';'));
      const pick = (fits) => [...new Set(lists.flatMap((list, i) => (list.some(fits) ? [Math.min(i, count - 1)] : [])))];
      // a fork has only slight lanes: each takes its own side
      let found = pick((w) => w === turn);
      if (!found.length) found = pick((w) => w === `slight_${turn === 'through' ? (by < 0 ? 'left' : 'right') : turn}`);
      if (!found.length) found = pick((w) => w === '' || w === 'none' || w.startsWith('merge') || (turn === 'through' && w.startsWith('slight')));
      if (found.length) return found;
    }
    if (turn === 'right') return [count - 1];
    if (turn === 'left') return [0];
    return Array.from({ length: count }, (_, i) => i);
  };
  const allowed = (d, d2) => {
    let list = turns.get(wayKey(d, d2));
    if (!list) turns.set(wayKey(d, d2), (list = sides(d, d2)));
    return list;
  };
  // the allowed lane nearest to k
  const nearest = (d, d2, k) => {
    const want = Math.min(Math.max(k, 0), lanesOf(d) - 1);
    if (d2 === undefined || d2 === null) return want;
    const list = allowed(d, d2);
    let best = list[0];
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i] - want) < Math.abs(best - want)) best = list[i];
    return best;
  };

  const loaded = (d) => edges.get(d >> 1)?.whole === true;

  // next(d)
  const roadsAhead = (d) => {
    let list = after.get(d);
    if (list) return list;
    let all = every.get(d);
    if (!all) every.set(d, (all = [...waysOf(d).keys()]));
    // a turn back, round an island or a hairpin, is no way on while there is another: the roads tell which one is
    if (!loaded(d) || !all.every(loaded)) return all;
    const on = all.filter((d2) => Math.abs(change(d, d2)) <= BACK);
    after.set(d, (list = on.length ? on : all));
    return list;
  };

  // lane k of d, the curve through the crossing by the inner edges via, lane k2 of d2; h: the curves' handles
  const trace = (d, via, d2, k, k2, out, h) => {
    n = 0; run = 0;
    // the edges whose ribbons may lie under the way through: those at its nodes
    const arms = new Set([d >> 1, d2 >> 1]);
    for (const v of [d, ...via]) for (const e of into.get(endNode(v))) arms.add(e);
    lane(d, k, from(d), to(d));
    const boxFrom = run, first = n;
    let last = d, lastLane = k;
    for (let i = 0; i <= via.length; i++) {
      const e = i < via.length ? via[i] : d2;
      const eLane = i < via.length ? nearest(e, via[i + 1] ?? d2, lastLane) : k2;
      curve(last, lastLane, e, eLane, arms, h);
      if (i < via.length) lane(e, eLane, from(e), to(e));
      last = e; lastLane = eLane;
    }
    place(d2, k2, from(d2), at);
    add(at.x, at.y, at.z, NaN);
    const boxTo = run;
    lane(d2, k2, from(d2), to(d2));

    if (!out.s || out.s.length < n) {
      const room = Math.max(256, 2 ** Math.ceil(Math.log2(n)));
      for (const key of ['x', 'y', 'z', 's']) out[key] = new Float32Array(room);
    }
    for (let i = 0; i < n; i++) { out.x[i] = xs[i]; out.y[i] = ys[i]; out.z[i] = zs[i]; out.s[i] = ss[i]; }
    out.n = n;
    // as the Float32 places have them
    out.boxFrom = Math.fround(boxFrom); out.boxTo = Math.fround(boxTo);
    out.stopAt = -1;
    const stop = stops.get(d);
    if (stop !== undefined) {
      // u runs from the end the car starts at
      const u = d & 1 ? edges.get(d >> 1).length - stop : stop;
      let i = 0;
      while (i < first && us[i] < u) i++;
      out.stopAt = i === 0 ? 0 : i === first ? out.boxFrom : Math.fround(ss[i - 1] + (ss[i] - ss[i - 1]) * ((u - us[i - 1]) / (us[i] - us[i - 1])));
    }
    out.move = `${d}>${d2}:${k}>${k2}`;
    return out;
  };

  const through = (d, d2) => {
    const via = waysOf(d).get(d2);
    return via && loaded(d) && loaded(d2) && via.every(loaded) ? via : null;
  };

  // -- the car on the paving --------------------------------------------------------------------

  // the paving near a way's curves, twelve numbers a triangle (its box grown by FAR: x0, x1, z0, z1; then ax, az, bx,
  // bz, cx, cz, and its height and half its rise): the junctions' and the ribbons of the edges given, those that lie in
  // a car park too
  const near = [];
  const gather = (p, ids) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.n; i++) {
      if (p.s[i] < p.boxFrom - BODY.length || p.s[i] > p.boxTo + BODY.length) continue;
      x0 = Math.min(x0, p.x[i] - BODY.length); x1 = Math.max(x1, p.x[i] + BODY.length);
      z0 = Math.min(z0, p.z[i] - BODY.length); z1 = Math.max(z1, p.z[i] + BODY.length);
    }
    near.length = 0;
    const take = (ax, az, bx, bz, cx, cz, ya, yb, yc) => {
      const l = Math.min(ax, bx, cx), r = Math.max(ax, bx, cx), t = Math.min(az, bz, cz), b = Math.max(az, bz, cz);
      if (r < x0 || l > x1 || b < z0 || t > z1) return;
      const low = Math.min(ya, yb, yc), high = Math.max(ya, yb, yc);
      near.push(l - FAR, r + FAR, t - FAR, b + FAR, ax, az, bx, bz, cx, cz, (low + high) / 2, (high - low) / 2);
    };
    // the ribbon of a line from s0 to s1
    const ribbon = (line, s0, s1) => {
      for (let i = 0; i + 1 < line.n; i++) {
        if (line.s[i + 1] <= s0 + 1e-3 || line.s[i] >= s1 - 1e-3) continue;
        const a = sample(line, Math.max(line.s[i], s0), q), b = sample(line, Math.min(line.s[i + 1], s1), hit);
        const lx = a.x + a.tz * a.hl, lz = a.z - a.tx * a.hl, rx = a.x - a.tz * a.hr, rz = a.z + a.tx * a.hr;
        const mx = b.x + b.tz * b.hl, mz = b.z - b.tx * b.hl, nx = b.x - b.tz * b.hr, nz = b.z + b.tx * b.hr;
        take(lx, lz, rx, rz, nx, nz, a.y, a.y, b.y);
        take(lx, lz, nx, nz, mx, mz, a.y, b.y, b.y);
      }
    };
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        for (const { p: poly } of cells.get(cellOf(i, j)) ?? []) {
          const v = poly.p, t = poly.t;
          for (let m = 0; m + 2 < t.length; m += 3) {
            const a = t[m], b = t[m + 1], c = t[m + 2];
            take(v[2 * a], v[2 * a + 1], v[2 * b], v[2 * b + 1], v[2 * c], v[2 * c + 1], poly.y[a], poly.y[b], poly.y[c]);
          }
        }
      }
    }
    for (const id of ids) {
      for (const { p: { line, ends, lot } } of edges.get(id)?.pieces ?? []) {
        ribbon(line, ends[0], ends[1]);
        for (const [a, b] of lot ?? []) ribbon(line, a, b);
      }
    }
  };
  // metres squared from (x, z) to the piece from the origin to (dx, dz)
  const toSide = (x, z, dx, dz) => {
    const t = Math.min(Math.max((x * dx + z * dz) / (dx * dx + dz * dz || 1), 0), 1);
    return (x - dx * t) ** 2 + (z - dz * t) ** 2;
  };
  // -> how far (x, z), at height y, is off that paving, squared: 0 on it, and never over FAR * FAR * 2
  const offPaving = (x, z, y) => {
    let best = 2 * FAR * FAR;
    for (let i = 0; i < near.length; i += 12) {
      if (x < near[i] || x > near[i + 1] || z < near[i + 2] || z > near[i + 3] || Math.abs(near[i + 10] - y) > near[i + 11] + NEAR) continue;
      const ax = near[i + 4], az = near[i + 5], bx = near[i + 6] - ax, bz = near[i + 7] - az, cx = near[i + 8] - ax, cz = near[i + 9] - az;
      const px = x - ax, pz = z - az, area = bx * cz - bz * cx;
      const u = (px * cz - pz * cx) / area, v = (bx * pz - bz * px) / area;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return 0;
      best = Math.min(best, toSide(px, pz, bx, bz), toSide(px, pz, cx, cz), toSide(px - bx, pz - bz, cx - bx, cz - bz));
    }
    return best;
  };

  // -> how badly the longest car leaves the paving on its way through p: 1000 a place over FAR off, 1 a place only over
  // OVER. Stops counting at `enough`. `swung` is left at the most it turns over 2 m, radians.
  const fore = {}, aft = {};
  const atS = (p, s, out) => {
    let i = 1;
    while (i < p.n - 1 && p.s[i] < s) i++;
    const t = Math.min(Math.max((s - p.s[i - 1]) / (p.s[i] - p.s[i - 1] || 1), 0), 1);
    out.x = p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t; out.y = p.y[i]; out.z = p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t;
  };
  let swung = 0;
  const past = [0, 0, 0, 0];
  const strays = (p, ids, enough) => {
    gather(p, ids);
    let bad = 0, i = 0;
    swung = 0;
    const last = Math.min(p.boxTo + BODY.length, p.s[p.n - 1]), inset = 0.18 * BODY.length;
    for (let u = Math.max(p.boxFrom, BODY.length); u <= last && bad < enough; u += 0.5, i++) {
      atS(p, u - inset, fore); atS(p, u - BODY.length + inset, aft);
      const L = Math.hypot(fore.x - aft.x, fore.z - aft.z) || 1, fx = (fore.x - aft.x) / L, fz = (fore.z - aft.z) / L;
      const x = (fore.x + aft.x) / 2, y = (fore.y + aft.y) / 2, z = (fore.z + aft.z) / 2;
      const heading = Math.atan2(fz, fx);
      if (i >= 4) swung = Math.max(swung, Math.abs(angle(heading - past[i % 4])));
      past[i % 4] = heading;
      for (let a = -1; a <= 1; a += 0.5) {
        for (let b = -1; b <= 1; b += 2) {
          const off = offPaving(x + (a * fx * BODY.length - b * fz * BODY.width) / 2, z + (a * fz * BODY.length + b * fx * BODY.width) / 2, y);
          if (off > OVER * OVER) bad += off > FAR * FAR ? 1000 : 1;
        }
      }
    }
    return bad;
  };

  // is there any junction paving to go by at the end of d
  const paved = (d) => {
    const a = 4 * endNode(d);
    return cells.has(cellOf(Math.floor(graph.n[a] / 10 / CELL), Math.floor(graph.n[a + 1] / 10 / CELL)));
  };

  // the handles of a way's curves, and whether the car keeps to the paving on them
  const tried = {};
  const shapeOf = (d, via, d2, k, k2) => {
    let of = shapes.get(wayKey(d, d2));
    if (!of) shapes.set(wayKey(d, d2), (of = []));
    let found = of[laneKey(k, k2)];
    if (found) return found;
    found = of[laneKey(k, k2)] = { h: HANDLES[0], far: false };
    if (!paved(d)) return found;
    const ids = new Set([d >> 1, d2 >> 1]);
    for (const v of [d, ...via]) for (const e of into.get(endNode(v))) ids.add(e);
    // never over FAR off comes first, then not whipping round, then how little it is over at all. Not on a road of two
    // lanes or more, where a wider swing runs into the car waiting in the next one.
    const swings = lanesOf(d) > 1 ? Infinity : 2 / TIGHT;
    let far = true, tight = Infinity, least = Infinity;
    for (const h of HANDLES) {
      const bad = strays(trace(d, via, d2, k, k2, tried, h), ids, far ? Math.max(least, 1000) : 1000);
      const off = bad >= 1000, over = Math.max(swung - swings, 0);
      if (off > far || (off === far && (off ? bad >= least : over > tight || (over === tight && bad >= least)))) continue;
      far = off; tight = over; least = bad; found.h = h;
      if (!bad && !over) break;
    }
    found.far = far;
    return found;
  };

  // does the longest car keep to the paving from every lane of d that leads to d2
  const fits = (d, d2) => {
    let ok = fitting.get(wayKey(d, d2));
    if (ok !== undefined) return ok;
    const via = through(d, d2);
    if (!via) return true;
    const on = roadsAhead(d2);
    ok = allowed(d, d2).every((k) => (on.length ? on : [undefined]).every((d3) => !shapeOf(d, via, d2, k, nearest(d2, d3, k)).far));
    fitting.set(wayKey(d, d2), ok);
    return ok;
  };

  // -- where to wait ----------------------------------------------------------------------------
  const spot = {};
  const pointAt = (p, s) => {
    let i = 1;
    while (i < p.n - 1 && p.s[i] < s) i++;
    const t = Math.min(Math.max((s - p.s[i - 1]) / (p.s[i] - p.s[i - 1] || 1), 0), 1);
    return [p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t, p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t];
  };
  // f(s, x, z) every SPACING metres of a path from a to b
  const walkPath = (p, a, b, f) => { for (let s = a; s <= b; s += SPACING) f(s, ...pointAt(p, s)); };
  // For every lane into crossing j, the furthest s at which a car, and the queue behind it, is on no way through j from
  // another lane (as far as that way is driven from its own holding place on).
  const holdsOf = (j) => {
    let found = holds.get(j);
    if (found) return found;
    holds.set(j, (found = new Map()));
    const lanes = [], movements = [], cells = new Map();
    for (const [edge, end] of j.a) {
      const d = edge * 2 + (end ? 0 : 1);
      // (a way that no car takes, another of d fitting, is in nobody's way)
      const some = roadsAhead(d).some((d2) => fits(d, d2));
      for (const d2 of roadsAhead(d)) {
        const via = through(d, d2);
        if (!via || (some && !fits(d, d2))) continue;
        for (let k = 0; k < lanesOf(d); k++) {
          const name = `${d}:${k}`;
          const seen = new Set();
          for (const d3 of roadsAhead(d2).length ? roadsAhead(d2) : [undefined]) {
            const k2 = nearest(d2, d3, k);
            if (seen.has(k2)) continue;
            seen.add(k2);
            const p = trace(d, via, d2, k, k2, spot, shapeOf(d, via, d2, k, k2).h);
            let own = lanes.findIndex((l) => l.name === name);
            if (own < 0) {
              own = lanes.push({ name, hold: p.boxFrom, near: [], points: [] }) - 1;
              walkPath(p, Math.max(p.boxFrom - BEHIND, 0), p.boxFrom, (s, x, z) => lanes[own].points.push(s, x, z));
              lanes[own].points.push(p.boxFrom, ...pointAt(p, p.boxFrom));
            }
            // where it leads into a lane of the crossing (a road that leads back to it), what waits there is ahead of it
            const movement = movements.push({ own, into: `${d2}:${k2}`, end: p.boxTo - 2 * CLEAR }) - 1;
            walkPath(p, Math.max(p.boxFrom - BEHIND, 0), Math.min(p.boxTo + PAST, p.s[p.n - 1]), (s, x, z) => {
              const c = Math.floor(x / CLEAR) * 100003 + Math.floor(z / CLEAR);
              if (!cells.has(c)) cells.set(c, []);
              cells.get(c).push(movement, s, x, z);
            });
          }
        }
      }
    }
    // for every place of a lane, how far along each other lane's ways come within CLEAR of it: [s, lane, its s]
    for (const [own, l] of lanes.entries()) {
      for (let i = 0; i < l.points.length; i += 3) {
        const [s, x, z] = [l.points[i], l.points[i + 1], l.points[i + 2]], reach = new Map();
        for (let a = -1; a <= 1; a++) {
          for (let b = -1; b <= 1; b++) {
            const list = cells.get((Math.floor(x / CLEAR) + a) * 100003 + Math.floor(z / CLEAR) + b) ?? [];
            for (let m = 0; m < list.length; m += 4) {
              const { own: other, into, end } = movements[list[m]];
              if (other === own || (into === l.name && list[m + 1] > end) || Math.hypot(list[m + 2] - x, list[m + 3] - z) >= CLEAR) continue;
              if (!(reach.get(other) >= list[m + 1])) reach.set(other, list[m + 1]);
            }
          }
        }
        for (const [other, far] of reach) l.near.push(s, other, far);
      }
    }
    // pulling one back shows more of its ways to the others: until nothing moves
    for (let moved = true; moved;) {
      moved = false;
      for (const l of lanes) {
        for (let i = 0; i < l.near.length; i += 3) {
          const s = l.near[i];
          if (s > l.hold) break;
          if (l.near[i + 2] < lanes[l.near[i + 1]].hold) continue;
          const back = Math.max(s - SPACING, 0);
          if (back < l.hold) { l.hold = back; moved = true; }
          break;
        }
      }
    }
    for (const l of lanes) found.set(l.name, l.hold);
    return found;
  };

  // the path of path(), worked out: its places cut to size
  const made = {};
  const make = (d, via, d2, k, k2) => {
    const arm = armOf.get(d);
    // the holding places first: finding them writes paths of its own
    const hold = arm ? holdsOf(arm).get(`${d}:${k}`) : undefined;
    const p = trace(d, via, d2, k, k2, made, shapeOf(d, via, d2, k, k2).h);
    const kept = {
      n: p.n, x: p.x.slice(0, p.n), y: p.y.slice(0, p.n), z: p.z.slice(0, p.n), s: p.s.slice(0, p.n),
      boxFrom: p.boxFrom, boxTo: p.boxTo, stopAt: p.stopAt, move: p.move,
      hold: hold === undefined ? p.boxFrom : Math.min(Math.fround(hold), p.boxFrom),
    };
    if (kept.stopAt >= 0) kept.stopAt = Math.min(kept.stopAt, kept.hold);
    return kept;
  };

  return {
    // key: a tile; decodedEdges and polys: decodeRoads(...) of it. An edge in two tiles reads as one. With the junction
    // polygons a path through a crossing lies on their paving; without them its height is read from the lines.
    addPieces(key, decodedEdges, polys = []) {
      this.dropPieces(key);
      const ids = new Set();
      for (const p of decodedEdges) {
        if (!edges.has(p.id)) edges.set(p.id, { pieces: [], whole: false, length: 0, cut0: 0, cut1: 0 });
        edges.get(p.id).pieces.push({ key, p });
        ids.add(p.id);
      }
      for (const id of ids) measure(edges.get(id), id);
      held.set(key, ids);
      addPolys(key, polys);
      forget();
    },
    dropPieces(key) {
      forget();
      for (const id of held.get(key) ?? []) {
        const E2 = edges.get(id);
        E2.pieces = E2.pieces.filter((v) => v.key !== key);
        if (E2.pieces.length) measure(E2, id); else edges.delete(id);
      }
      held.delete(key);
      for (const c of covered.get(key) ?? []) {
        const left = cells.get(c).filter((v) => v.key !== key);
        if (left.length) cells.set(c, left); else cells.delete(c);
      }
      covered.delete(key);
    },
    // -> boolean: all of d's line is in loaded tiles
    loaded,
    // -> [d2, ...]: in traffic use, no U-turn (d2 !== d ^ 1), one way and restrictions kept, and once the roads are loaded
    // none that turns back over 135 degrees while there is another
    next: roadsAhead,
    // -> 'left' | 'through' | 'right', by the change of heading: over +40 degrees right, under -40 left
    turn: (d, d2) => turnOf(change(d, d2)),
    // -> boolean: the longest car keeps to the paving from every lane of d that leads to d2, to within half a metre
    // (true where the roads are not loaded). A way that does not is for when there is no other.
    fits,
    // -> k, the lane to take on d when d2 is next; rand in [0, 1)
    lane(d, d2, rand) {
      const list = allowed(d, d2);
      return list[Math.min(Math.floor(rand * list.length), list.length - 1)];
    },
    // Fills and returns out: lane k of d, the curve through the crossing, lane of d2 (chosen with d3).
    //   { n, x, y, z, s (Float32Array, n places), stopAt, hold, boxFrom, boxTo, move: "d>d2:k>k2" }
    // null when d2 is not in next(d) or a road of the way is not loaded.
    // The lane is cut at max(trim, min(7, length / 2)) from a node. s = 0 is the cut where lane k of d begins, the same
    // for every path from (d, k). boxFrom is s of the cut where d ends, boxTo of the cut where d2 begins, so a car
    // moves on to its next path at boxTo and takes boxTo off its s.
    // hold: the furthest s at which a car on lane k of d, and the queue behind it, is on no way through the crossing from
    // another lane; never past boxFrom, and at boxFrom where nothing comes near. Past it the car is in the crossing.
    // stopAt: s of the stop line, never past hold (painted lines inside the cut, and arms at a sharp angle); -1 when
    // traffic.j has no arm for d.
    path(d, d2, d3, k, out) {
      const via = through(d, d2);
      if (!via) return null;
      const k2 = nearest(d2, d3, k);
      let of = traced.get(wayKey(d, d2));
      if (!of) traced.set(wayKey(d, d2), (of = []));
      const kept = of[laneKey(k, k2)] ?? (of[laneKey(k, k2)] = make(d, via, d2, k, k2));
      if (!out.s || out.s.length < kept.n) {
        const room = Math.max(256, 2 ** Math.ceil(Math.log2(kept.n)));
        out.x = new Float32Array(room); out.y = new Float32Array(room); out.z = new Float32Array(room); out.s = new Float32Array(room);
      }
      out.x.set(kept.x); out.y.set(kept.y); out.z.set(kept.z); out.s.set(kept.s);
      out.n = kept.n;
      out.boxFrom = kept.boxFrom; out.boxTo = kept.boxTo; out.stopAt = kept.stopAt; out.hold = kept.hold;
      out.move = kept.move;
      return out;
    },
  };
}
