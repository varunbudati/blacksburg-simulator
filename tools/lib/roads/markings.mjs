// markings.mjs: lines, crosswalks, bars and arrows. Bake only. Paint goes only where the map gives a reason for it:
// a guessed stop bar lands across slip lanes.
import { ARROW, CONTROL, FLAG, MARK, project, sample } from '../../../src/shared/road.js';
import { rankOf } from './junctions.mjs';

const LINES_RANK = 5;  // tertiary and up have lines unless the map says no
const EDGES_RANK = 6;  // secondary and up have edge lines
const WALK_HALF = 1.5; // half the length of a crosswalk
const CLEAR = 2.6;     // no lines this far either side of a crosswalk's middle
const PUSH = 1.7;      // a crosswalk keeps this far from the end of the ribbon
const BAR_HALF = 0.2, BAR_GAP = 1.2;
const CONTROL_REACH = 25;
const ARROW_BACK = 8;

const lengthOf = (e) => e.line.s[e.line.n - 1] - e.line.s[0];

function lineFlags(e) {
  if (e.flags & FLAG.GRAVEL) return 0; // loose stone takes no paint
  // a link has the lines of the class it serves
  const rank = Math.ceil(rankOf(e));
  // the network has read the map's lane_markings and the override; a net made by hand goes by class
  if (!(e.lines ?? rank >= LINES_RANK)) return 0;
  const [f, b] = e.lanes;
  return (f && b ? FLAG.CENTRE : 0) | (f > 1 || b > 1 ? FLAG.DASHES : 0) | (rank >= EDGES_RANK ? FLAG.EDGES : 0);
}

// What is painted at a crossing node, or null.
function crosswalk(tags, brick) {
  const marks = tags['crossing:markings'], type = tags.crossing;
  if (marks === 'no' || type === 'unmarked') return null;
  if (brick) return MARK.BRICK;
  if (marks) return /zebra|ladder/.test(marks) ? MARK.LADDER : MARK.LINES;
  if (type === 'zebra' || tags.crossing_ref === 'zebra') return MARK.LADDER;
  return ['traffic_signals', 'marked', 'uncontrolled'].includes(type) ? MARK.LINES : null;
}

// s of the map node on an edge, or null when its place is not known
function nodeAt(net, e, id) {
  const n = net.nodes.get(id);
  return n ? project(e.line, n.x, n.z).s : null;
}

function addGap(e, a, b) {
  const all = [...e.gaps, [Math.max(a, e.line.s[0]), Math.min(b, e.line.s[e.line.n - 1])]].sort((p, q) => p[0] - q[0]);
  const out = [all[0].slice()];
  for (const [p, q] of all.slice(1)) {
    const last = out[out.length - 1];
    if (p <= last[1]) last[1] = Math.max(last[1], q); else out.push([p, q]);
  }
  e.gaps = out;
}

const inLot = (e, s) => e.lot?.some(([a, b]) => s >= a && s <= b);

function crosswalks(net, e, tagged, done) {
  const s0 = e.line.s[0], s1 = e.line.s[e.line.n - 1];
  // the stretch a crosswalk's middle may take: clear of a junction, or whole on the road
  const lo = s0 + (e.trim[0] > 0 ? e.trim[0] + PUSH : WALK_HALF), hi = s1 - (e.trim[1] > 0 ? e.trim[1] + PUSH : WALK_HALF);
  for (const id of e.ids) {
    const tags = tagged.get(id);
    if (e.flags & FLAG.GRAVEL || tags?.highway !== 'crossing' || done.has(id) || (net.nodes.get(id)?.arms.length ?? 0) > 2) continue;
    const kind = crosswalk(tags, net.brickCrossings.has(id));
    const found = kind && nodeAt(net, e, id);
    if (found === null || found === undefined || lo > hi) continue;
    done.add(id);
    const s = Math.min(Math.max(found, lo), hi);
    if (inLot(e, s) || e.marks.some((m) => Math.abs(m[0] - s) < 2 * WALK_HALF)) continue;
    e.marks.push([s, kind, 0, 0]);
    addGap(e, s - CLEAR, s + CLEAR);
  }
}

// What the map says stops traffic coming to this end of an edge: MARK.STOP, MARK.GIVE or 0. `minor` is a side road of
// the junction: a stop or give way mapped on the junction node is meant for those.
export function barAt(net, junction, e, end, tagged, minor) {
  const nodes = junction.nodes.map((id) => net.nodes.get(id));
  if (nodes.some((n) => n.control === CONTROL.SIGNAL || n.control === CONTROL.ALL_WAY)) return MARK.STOP;
  let give = minor && nodes.some((n) => n.control === CONTROL.GIVE_WAY);
  if (minor && nodes.some((n) => n.control === CONTROL.STOP)) return MARK.STOP;
  for (const id of e.ids) {
    const type = tagged.get(id)?.highway;
    if (type !== 'stop' && type !== 'give_way' && type !== 'traffic_signals') continue;
    if (junction.nodes.includes(id)) continue;
    const s = nodeAt(net, e, id);
    if (s === null) continue;
    const d = end ? e.line.s[e.line.n - 1] - s : s - e.line.s[0];
    // the nearer end of the edge is the one it stands for
    if (d > CONTROL_REACH || d > lengthOf(e) / 2 + 0.01) continue;
    if (type === 'give_way') give = true; else return MARK.STOP;
  }
  return give ? MARK.GIVE : 0;
}

const turnBits = (lane) => lane.split(';').reduce((bits, t) => bits
  | (/left/.test(t) && !/merge/.test(t) ? ARROW.LEFT : 0)
  | (/right/.test(t) && !/merge/.test(t) ? ARROW.RIGHT : 0)
  | (t === 'through' ? ARROW.THROUGH : 0), 0);

// What turn:lanes says of each of n lanes, listed from the left as their driver sees them: three bits a lane, the
// leftmost in the lowest, or 0 where the lanes' directions are not known or all go straight on.
function arrowsOf(turn, n) {
  const lanes = turn ? turn.split('|') : [];
  if (lanes.length !== n || n > 4) return 0;
  const bits = lanes.map(turnBits);
  return bits.every((b) => !b || b === ARROW.THROUGH) ? 0 : bits.reduce((all, b, k) => all | (b << (3 * k)), 0);
}

// bars and arrows for the traffic that comes to one end of an edge
function approach(net, junction, e, end, tagged) {
  const oneway = e.flags & FLAG.ONEWAY;
  if (oneway && !end) return; // nothing comes this way
  const forward = end ? 1 : -1, side = oneway ? 0 : forward;
  const s0 = e.line.s[0], s1 = e.line.s[e.line.n - 1];
  // distances from this end of the edge
  const at = (d) => (end ? s1 - d : s0 + d), from = (s) => (end ? s1 - s : s - s0);
  const trim = e.trim[end], room = lengthOf(e) - e.trim[1 - end];
  const best = Math.max(...junction.arms.map((a) => rankOf(a.edge)));
  // the road that carries on through a mouth is not cut: nothing stops it
  const through = junction.kind === 'mouth' && trim === 0;
  let line = trim; // where the arrows are measured from
  const kind = through || e.flags & FLAG.GRAVEL ? 0 : barAt(net, junction, e, end, tagged, junction.kind === 'mouth' || rankOf(e) < best);
  if (kind) {
    const walk = e.marks.filter(([s, k]) => k <= MARK.BRICK && from(s) >= trim && from(s) <= trim + CONTROL_REACH).sort((a, b) => from(a[0]) - from(b[0]))[0];
    const d = walk ? from(walk[0]) + WALK_HALF + BAR_GAP + BAR_HALF : trim + BAR_GAP + BAR_HALF;
    if (d < room - BAR_HALF && !inLot(e, at(d))) {
      e.marks.push([at(d), kind, side, 0]);
      line = d;
    }
  }
  const arrows = e.flags & FLAG.GRAVEL ? 0 : arrowsOf(e.turn?.[end ? 0 : 1], e.lanes[end ? 0 : 1]);
  const d = line + ARROW_BACK;
  // on a oneway the whole road is the forward half
  if (arrows && d < room - 1.5 && !inLot(e, at(d))) e.marks.push([at(d), MARK.ARROW, forward, arrows]);
}

// The edge lines and the grit of a road stop where another road joins it: gaps of the third kind, [s0, s1, side], side
// 1 right of the direction of s, -1 left.
function mouths(junction) {
  if (junction.kind !== 'mouth') return;
  for (const { edge: e, end } of junction.arms) {
    if (e.trim[end] > 0) continue;
    const found = {};
    for (const poly of junction.polys) {
      for (let i = 0; i < poly.p.length; i += 2) {
        const q = project(e.line, poly.p[i], poly.p[i + 1]);
        const at = sample(e.line, q.s), half = q.off < 0 ? at.hl : at.hr;
        // only the corners that lie on this road's edge
        if (Math.abs(q.off) > half + 0.4 || q.dist > half + 0.6 || Math.abs(q.off) < half - 0.6) continue;
        const run = (found[Math.sign(q.off)] ??= [q.s, q.s]);
        run[0] = Math.min(run[0], q.s); run[1] = Math.max(run[1], q.s);
      }
    }
    for (const [side, [a, b]] of Object.entries(found)) if (b - a > 0.5) e.gaps.push([a, b, +side]);
  }
}

// Where two pieces of a street carry on from one another with another width or divider, the lines of both are laid out
// from the mean of the two at the joint and from their own EASE metres along: edge.ease, [[s, half width, divider]].
const EASE = 10;
const LINES = FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES;
function eases(net) {
  const ends = new Map(); // edge -> [the joint at a, the joint at b]
  const dividerOf = (e) => -e.nom + (2 * e.nom * e.lanes[1]) / Math.max(e.lanes[0] + e.lanes[1], 1);
  for (const node of net.nodes.values()) {
    const on = node.arms.filter(({ edge, end }) => edge.trim[end] === 0);
    if (on.length !== 2) continue;
    const [a, b] = on, A = a.edge, B = b.edge;
    if (A === B || !(A.flags & LINES) || !(B.flags & LINES) || (A.flags & FLAG.ONEWAY) !== (B.flags & FLAG.ONEWAY)) continue;
    const away = ({ edge: { line }, end }) => (end ? [-line.tx[line.n - 1], -line.tz[line.n - 1]] : [line.tx[0], line.tz[0]]);
    const [ux, uz] = away(a), [vx, vz] = away(b);
    if (ux * vx + uz * vz > -0.8) continue; // they do not carry on: a corner
    // whether the other one's s runs against this one's
    const turned = a.end === b.end ? -1 : 1;
    const oneway = (A.flags & FLAG.ONEWAY) !== 0;
    if (oneway && turned < 0) continue;
    const half = (A.nom + B.nom) / 2, divider = oneway ? -half : (dividerOf(A) + turned * dividerOf(B)) / 2;
    if (Math.abs(A.nom - B.nom) < 0.05 && (oneway || Math.abs(dividerOf(A) - turned * dividerOf(B)) < 0.05)) continue;
    for (const [{ edge, end }, d] of [[a, divider], [b, oneway ? divider : turned * divider]]) {
      if (!ends.has(edge)) ends.set(edge, []);
      ends.get(edge)[end] = [half, d];
    }
  }
  for (const [e, joints] of ends) {
    const s0 = e.line.s[0], s1 = e.line.s[e.line.n - 1], run = Math.min(EASE, (s1 - s0) / 2);
    const own = [e.nom, dividerOf(e)];
    e.ease = [
      ...(joints[0] ? [[s0, ...joints[0]], [s0 + run, ...own]] : []),
      ...(joints[1] ? [[s1 - run, ...own], [s1, ...joints[1]]] : []),
    ];
  }
}

// Adds FLAG.CENTRE, DASHES and EDGES to edge.flags, and sets edge.gaps, edge.marks and, where the layout shifts, edge.ease.
export function markings(net, junctions, tagged) {
  const done = new Set();
  for (const e of net.edges) {
    e.gaps ??= [];
    e.marks = [];
    e.flags |= lineFlags(e);
    crosswalks(net, e, tagged, done);
  }
  for (const junction of junctions.list) {
    if (junction.kind === 'plain') continue;
    for (const { edge, end } of junction.arms) approach(net, junction, edge, end, tagged);
    mouths(junction);
  }
  eases(net);
  for (const e of net.edges) e.marks.sort((a, b) => a[0] - b[0]);
}
