import test from 'node:test';
import assert from 'node:assert/strict';
import { tinyInput } from './tiny-net.js';
import { buildNet } from '../../tools/lib/roads/net.mjs';
import { junctions } from '../../tools/lib/roads/junctions.mjs';
import { markings } from '../../tools/lib/roads/markings.mjs';
import { busLoop, nodePlaces, trafficOf } from '../../tools/lib/roads/traffic.mjs';
import { MARK, project, sample } from '../../src/shared/road.js';

// signs: [[x, z, tags]] on nodes of the ways; the rest goes to trafficOf
function make(specs, { signs = [], keys, restrict } = {}) {
  const input = tinyInput(specs);
  const idAt = (x, z) => [...input.nodes].find(([, p]) => p.x === x && p.z === z)[0];
  for (const [x, z, tags] of signs) input.tagged.set(idAt(x, z), tags);
  const restrictions = restrict ? restrict(input, idAt) : [];
  const net = buildNet(input), joins = junctions(net, input.tagged);
  markings(net, joins, input.tagged);
  const traffic = trafficOf(net, joins.list, { tagged: input.tagged, ways: input.ways, keys, restrictions });
  const place = nodePlaces(net);
  const nodeAt = (x, z) => place.get([...net.nodes.values()].find((n) => n.arms.length && Math.hypot(n.x - x, n.z - z) < 0.5).id);
  const crossingAt = (x, z) => traffic.j.find((j) => j.n.includes(nodeAt(x, z)));
  // the arm of a crossing whose edge runs towards (x, z) from it
  const armTo = (j, x, z) => {
    const toward = ([edge, end]) => {
      const { line } = net.edges[edge], k = end ? Math.max(line.n - 8, 0) : Math.min(7, line.n - 1), o = end ? line.n - 1 : 0;
      const dx = line.x[k] - line.x[o], dz = line.z[k] - line.z[o];
      return (dx * x + dz * z) / Math.hypot(dx, dz) / Math.hypot(x, z);
    };
    return j.a.find((a) => toward(a) > 0.9);
  };
  return { ...input, net, traffic, crossingAt, armTo };
}

// roads from (0, 0) out to a square round them, so that every one of them leads somewhere
const N = [0, -60], E = [60, 0], S = [0, 60], W = [-60, 0];
const ring = (tags) => [[N, [60, -60], E], [E, [60, 60], S], [S, [-60, 60], W], [W, [-60, -60], N]].map((pts) => ({ pts, tags }));
const spoke = (to, tags, mid = []) => ({ pts: [[0, 0], ...mid, to], tags });
const controlsOf = (j) => j.a.map((a) => a[2]).sort();

test('a mapped stop is on its own arm only', () => {
  const t = make([spoke(N), spoke(E), spoke(S, {}, [[0, 14]]), spoke(W), ...ring()], { signs: [[0, 14, { highway: 'stop' }]] });
  const j = t.crossingAt(0, 0);
  assert.deepEqual(t.armTo(j, 0, 1).slice(2).filter((_, i) => i !== 1), [1, 1], 'control 1, sign 1');
  for (const [x, z] of [[0, -1], [1, 0], [-1, 0]]) assert.equal(t.armTo(j, x, z)[2], 0);
});

test('the stop line is on the arm, past where the lane is cut', () => {
  const t = make([spoke(N), spoke(E), spoke(S), spoke(W), ...ring()]);
  for (const [edge, end, , stop] of t.crossingAt(0, 0).a) {
    const L = t.net.edges[edge].line.s[t.net.edges[edge].line.n - 1], d = (end ? L - stop / 10 : stop / 10);
    assert.ok(d >= 7 && d < 16, `stop ${d} m from the node`);
  }
});

test("a silent T's stem gives way", () => {
  const t = make([spoke(E), spoke(W), spoke(S), { pts: [W, [-60, -60], [60, -60], E] }, { pts: [E, [60, 60], S] }, { pts: [S, [-60, 60], W] }]);
  const j = t.crossingAt(0, 0);
  assert.deepEqual(t.armTo(j, 0, 1).filter((_, i) => i !== 3).slice(2), [2, 0], 'give way, no sign');
  assert.equal(t.armTo(j, 1, 0)[2], 0);
  assert.equal(t.armTo(j, -1, 0)[2], 0);
});

test('a lower class arm stops', () => {
  const main = { highway: 'tertiary' };
  const t = make([spoke(E, main), spoke(W, main), spoke(S), { pts: [W, [-60, -60], [60, -60], E] }, { pts: [E, [60, 60], S] }, { pts: [S, [-60, 60], W] }]);
  const stem = t.armTo(t.crossingAt(0, 0), 0, 1);
  assert.deepEqual([stem[2], stem[4]], [1, 1]);
  assert.equal(t.armTo(t.crossingAt(0, 0), 1, 0)[2], 0);
});

test('a road that carries on in a lower class does not stop', () => {
  const t = make([spoke(E, { highway: 'tertiary' }), spoke(W), spoke(S), { pts: [W, [-60, -60], [60, -60], E] }, { pts: [E, [60, 60], S] }, { pts: [S, [-60, 60], W] }]);
  const j = t.crossingAt(0, 0);
  assert.equal(t.armTo(j, -1, 0)[2], 0);
  assert.equal(t.armTo(j, 0, 1)[2], 1);
});

test('a silent equal crossroads is all 5', () => {
  const j = make([spoke(N), spoke(E), spoke(S), spoke(W), ...ring()]).crossingAt(0, 0);
  assert.deepEqual(controlsOf(j), [5, 5, 5, 5]);
  assert.ok(j.a.every((a) => a[4] === 0));
});

test('a signal makes every arm a signal, stop=all an all-way stop', () => {
  const roads = [spoke(N), spoke(E), spoke(S, {}, [[0, 14]]), spoke(W), ...ring()];
  assert.deepEqual(controlsOf(make(roads, { signs: [[0, 0, { highway: 'traffic_signals' }]] }).crossingAt(0, 0)), [4, 4, 4, 4]);
  assert.deepEqual(controlsOf(make(roads, { signs: [[0, 14, { highway: 'stop', stop: 'all' }]] }).crossingAt(0, 0)), [3, 3, 3, 3]);
});

test('entering a ring yields', () => {
  const on = { junction: 'roundabout' };
  const at = [[0, -18], [18, 0], [0, 18], [-18, 0]];
  const t = make([
    ...at.map((p, i) => ({ pts: [p, [13 * [1, 1, -1, -1][i], 13 * [-1, 1, 1, -1][i]], at[(i + 1) % 4]], tags: on })),
    ...[N, E, S, W].map((to, i) => ({ pts: [at[i], to] })), ...ring(),
  ]);
  for (const [i, [x, z]] of at.entries()) {
    const j = t.crossingAt(x, z), out = [N, E, S, W][i];
    assert.equal(j.n.length, 1, 'each entry is its own crossing');
    assert.equal(t.armTo(j, ...out.map(Math.sign))[2], 2);
    assert.deepEqual(j.a.filter((a) => t.net.edges[a[0]].flags & 2).map((a) => a[2]), [0]);
  }
});

test('two nodes 20 m apart are one crossing', () => {
  // two side streets that do not quite meet
  const t = make([
    { pts: [[0, 0], [20, 0]] }, { pts: [[0, 0], N] }, { pts: [[20, 0], [20, 60]] }, { pts: [W, [0, 0]] }, { pts: [[20, 0], E] },
    { pts: [N, [60, -60], E] }, { pts: [E, [60, 60], [20, 60]] }, { pts: [[20, 60], [-60, 60], W] }, { pts: [W, [-60, -60], N] },
  ]);
  const j = t.crossingAt(0, 0);
  assert.equal(j, t.crossingAt(20, 0));
  assert.equal(j.n.length, 2);
  assert.equal(j.i.length, 1);
  assert.equal(j.a.length, 4);
});

test('a drive beside a crossing does not join it', () => {
  const t = make([spoke(N), spoke(E, {}, [[15, 0]]), spoke(S), spoke(W), ...ring(), { pts: [[15, 0], [15, 20]], tags: { highway: 'service' } }]);
  const j = t.crossingAt(0, 0);
  assert.equal(j.n.length, 1);
  assert.equal(j.a.length, 4);
  assert.equal(t.traffic.j.filter((v) => v.n.length > 1).length, 0);
});

const blocks = [spoke(N), spoke(E), spoke(S), spoke(W), ...ring(), { pts: [E, [110, 0]] }]; // the last is a dead end

// next(d) as the browser will work it out: no U-turn, one way, off
function successors(t, d) {
  const off = new Set(t.traffic.off), e = t.net.edges[d >> 1], via = d & 1 ? e.a : e.b;
  return t.net.edges.flatMap((f) => [0, 1].map((dir) => f.id * 2 + dir))
    .filter((d2) => !off.has(d2) && d2 !== (d ^ 1) && (d2 & 1 ? t.net.edges[d2 >> 1].b : t.net.edges[d2 >> 1].a) === via);
}
const usedOf = (t) => t.net.edges.flatMap((e) => [e.id * 2, e.id * 2 + 1]).filter((d) => !t.traffic.off.includes(d));

test('every usable directed edge has a usable successor', () => {
  const t = make(blocks);
  assert.ok(usedOf(t).length > 10);
  for (const d of usedOf(t)) assert.ok(successors(t, d).length, `${d} leads nowhere`);
  const dead = t.net.edges.find((e) => e.line.x.some((x) => x > 100));
  assert.ok(t.traffic.off.includes(dead.id * 2) && t.traffic.off.includes(dead.id * 2 + 1));
});

test('one way is one direction', () => {
  const t = make([spoke(N, { oneway: 'yes' }), spoke(E), spoke(S), spoke(W), ...ring()]);
  const e = t.net.edges.find((f) => f.flags & 1);
  assert.ok(!t.traffic.off.includes(e.id * 2) && t.traffic.off.includes(e.id * 2 + 1));
  // nothing comes in by it, so it has no arm entry
  assert.equal(t.crossingAt(0, 0).a.length, 3);
});

test('no private or outside edge is usable', () => {
  const t = make([spoke(N, { access: 'private' }), spoke(E), spoke(S), spoke(W), ...ring(), { pts: [W, [-90, 0]], tags: { highway: 'service' } }]);
  const north = t.net.edges.find((e) => e.line.z.every((z) => z <= 0) && e.line.x.every((x) => Math.abs(x) < 1));
  assert.ok(t.traffic.off.includes(north.id * 2) && t.traffic.off.includes(north.id * 2 + 1));
  for (const e of t.net.edges.filter((f) => f.cls > 7)) assert.ok(t.traffic.off.includes(e.id * 2) && t.traffic.off.includes(e.id * 2 + 1));
  // keys: only the tiles east of x = 0, z = 0 are baked
  const half = make([spoke(N), spoke(E), spoke(S), spoke(W), ...ring()], { keys: new Set(['0_-1', '0_0']) });
  for (const d of usedOf(half)) assert.ok(half.net.edges[d >> 1].line.x.every((x) => x >= 0));
});

test('restrictions are obeyed', () => {
  // one way in from the north, one way out to the east and one to the west; names keep them from becoming one edge
  const roads = [
    { pts: [N, [0, 0]], tags: { oneway: 'yes', name: 'a' } }, spoke(E, { oneway: 'yes', name: 'b' }), spoke(W, { oneway: 'yes', name: 'c' }), ...ring(),
  ];
  const turns = (...list) => ({ restrict: (input, idAt) => list.map(([restriction, to]) => ({
    type: 'relation', tags: { restriction },
    members: [{ role: 'from', type: 'way', ref: 100 }, { role: 'via', type: 'node', ref: idAt(0, 0) }, { role: 'to', type: 'way', ref: 100 + to }],
  })) });
  const used = (more) => { const t = make(roads, more); return [0, 1, 2].map((w) => !t.traffic.off.includes(t.net.edges.find((e) => e.way === 100 + w).id * 2)); };
  assert.deepEqual(used(), [true, true, true]);
  // each way out starts at this node, so the north road is all that feeds it
  assert.deepEqual(used(turns(['only_left_turn', 1])), [true, true, false]);
  assert.deepEqual(used(turns(['no_left_turn', 1])), [true, false, true]);
  // with both ways on forbidden the road in leads nowhere
  assert.equal(used(turns(['no_left_turn', 1], ['no_right_turn', 2]))[0], false);
});

test('cars keep to the public classes', () => {
  // a service road from the west spoke's end to the south one's leads somewhere, and is still no road for them
  const t = make([...blocks, { pts: [W, [-30, 30], S], tags: { highway: 'service' } }]);
  const drive = t.net.edges.find((e) => e.line.x.some((x, i) => Math.abs(x + 30) < 1 && Math.abs(e.line.z[i] - 30) < 1));
  assert.ok(t.traffic.off.includes(drive.id * 2) && t.traffic.off.includes(drive.id * 2 + 1));
});

test('a way in off a bigger road yields to the ring too, and two entries of a small ring are two crossings', () => {
  const on = { junction: 'roundabout' }, main = { highway: 'tertiary' };
  const at = [[0, -10], [10, 0], [0, 10], [-10, 0]];
  const t = make([
    ...at.map((p, i) => ({ pts: [p, [7 * [1, 1, -1, -1][i], 7 * [-1, 1, 1, -1][i]], at[(i + 1) % 4]], tags: on })),
    ...[N, E, S, W].map((to, i) => ({ pts: [at[i], to], tags: main })), ...ring(),
  ]);
  for (const [i, [x, z]] of at.entries()) {
    const j = t.crossingAt(x, z), out = [N, E, S, W][i];
    assert.equal(j.n.length, 1, 'not joined over the ring');
    assert.deepEqual(t.armTo(j, ...out.map(Math.sign)).slice(2).filter((_, k) => k !== 1), [2, 1], 'gives way, with a sign');
    assert.deepEqual(j.a.filter((a) => t.net.edges[a[0]].flags & 2).map((a) => a[2]), [0]);
  }
});

test('a slip lane gives way', () => {
  const main = { highway: 'primary' };
  const t = make([spoke(E, main), spoke(W, main), spoke(S, { highway: 'tertiary_link' }), { pts: [W, [-60, -60], [60, -60], E] }, { pts: [E, [60, 60], S] }, { pts: [S, [-60, 60], W] }]);
  const slip = t.armTo(t.crossingAt(0, 0), 0, 1);
  assert.deepEqual([slip[2], slip[4]], [2, 1]);
});

test('a painted stop line is where its arm stops', () => {
  const t = make([spoke(N), spoke(E), spoke(S, {}, [[0, 14]]), spoke(W), ...ring()], { signs: [[0, 14, { highway: 'stop' }]] });
  const [edge, end, , stop] = t.armTo(t.crossingAt(0, 0), 0, 1), e = t.net.edges[edge];
  const bar = e.marks.find((m) => m[1] === MARK.STOP);
  assert.ok(bar, 'the scene has a painted line');
  assert.equal(stop, Math.round(bar[0] * 10));
  const d = end ? e.line.s[e.line.n - 1] - stop / 10 : stop / 10;
  assert.ok(Math.abs(d - 7.7) > 0.3, `${d} m, where a bare line would be 7.7`);
});

test('where cars have fewer than three arms there is no crossing', () => {
  // the stem is a dead end, so only the road that goes past it is driven
  const t = make([spoke(E), spoke(W), spoke([0, 40]), { pts: [W, [-60, -60], [60, -60], E] }]);
  assert.equal(t.traffic.j.filter((j) => j.n.length === 1 && j.a.length < 3).length, 0);
  assert.equal(t.crossingAt(0, 0), undefined);
});

test('where every arm cars come in by has a stop, it is an all-way stop', () => {
  // the north road only leads away, so three arms stop, of four at the node
  const roads = [spoke(N, { oneway: 'yes' }), ...[E, S, W].map((to) => spoke(to, {}, [[to[0] / 4, to[1] / 4]]))];
  const signs = [E, S, W].map((to) => [to[0] / 4 + 0, to[1] / 4 + 0, { highway: 'stop' }]);
  assert.deepEqual(controlsOf(make([...roads, ...ring()], { signs }).crossingAt(0, 0)), [3, 3, 3]);
});

const SIGNAL = { signs: [[0, 0, { highway: 'traffic_signals' }]] };
const groupOf = (t, j, x, z) => j.g[j.a.indexOf(t.armTo(j, x, z))];

test('a signal crossing has its arms in two groups, one for each road through it', () => {
  const t = make([spoke(N), spoke(E, { highway: 'tertiary' }), spoke(S), spoke(W, { highway: 'tertiary' }), ...ring()], SIGNAL);
  const j = t.crossingAt(0, 0);
  // the bigger road is group 0
  assert.deepEqual([[1, 0], [-1, 0], [0, -1], [0, 1]].map(([x, z]) => groupOf(t, j, x, z)), [0, 0, 1, 1]);
  assert.deepEqual(j.l, [0, 0]);
});

test('a road that meets another at a slant within 40 degrees is in its group', () => {
  const t = make([spoke(N), spoke(E), spoke(S), spoke([-52, 30]), { pts: [N, [60, -60], E] }, { pts: [E, [60, 60], S] }, { pts: [S, [-52, 30]] }, { pts: [[-52, 30], [-60, -60], N] }], SIGNAL);
  const j = t.crossingAt(0, 0);
  assert.equal(groupOf(t, j, -52, 30), groupOf(t, j, 1, 0));
  assert.notEqual(groupOf(t, j, 0, 1), groupOf(t, j, 1, 0));
});

test('only signal crossings have groups', () => {
  const j = make([spoke(N), spoke(E), spoke(S), spoke(W), ...ring()]).crossingAt(0, 0);
  assert.equal(j.g, undefined);
  assert.equal(j.l, undefined);
});

test('a left-only lane gives its group a protected left', () => {
  const lanes = (text) => ({ highway: 'tertiary', lanes: '3', 'lanes:forward': '1', 'lanes:backward': '2', 'turn:lanes:backward': text });
  const roads = (text) => [spoke(N), spoke(E, lanes(text)), spoke(S), spoke(W), ...ring()];
  const l = (text) => { const t = make(roads(text), SIGNAL), j = t.crossingAt(0, 0); return j.l[groupOf(t, j, 1, 0)] + 10 * j.l[groupOf(t, j, 0, 1)]; };
  assert.equal(l('left|through;right'), 1);
  assert.equal(l('left;through|right'), 0);
  assert.equal(l('slight_left|through'), 0);
});

// a square of streets, 'up' and 'over' named, and a short cut across it that is not on the list
const P = [0, 0], Q = [100, 0], R = [100, 100], T = [0, 100];
const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const square = [
  ...[[P, Q], [Q, R], [R, T], [T, P]].map(([a, b]) => ({ pts: [a, half(a, b), b], tags: { name: 'Ring Road' } })),
  { pts: [P, [60, 40], R], tags: { name: 'Short Cut' } }, { pts: [Q, [160, 0]], tags: { name: 'Ring Road' } },
];
function loop(t, stops, streets = ['Ring Road'], restrictions, crosswalks) {
  const idAt = ([x, z]) => [...t.nodes].find(([, p]) => p.x === x && p.z === z)[0];
  return busLoop(t.net, t.traffic, { streets, stops: stops.map(([at, heading]) => [idAt(at), heading]), nodes: t.nodes, restrictions, crosswalks });
}
const headingAt = (t, d, s) => {
  const { line } = t.net.edges[d >> 1];
  let i = 1;
  while (i < line.n - 1 && line.s[i] < s) i++;
  const dx = (line.x[i] - line.x[i - 1]) * (d & 1 ? -1 : 1), dz = (line.z[i] - line.z[i - 1]) * (d & 1 ? -1 : 1);
  return ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
};

test('the bus loop closes, has no U-turn and passes its stops the right way, on the streets listed', () => {
  const t = make(square);
  // north on the west side, then west on the south side: the short cut lies between them
  const stops = [[half(T, P), 0], [half(R, T), 270]];
  const bus = loop(t, stops);
  assert.equal(bus.stops.length, 2);
  bus.route.forEach((d, i) => {
    const d2 = bus.route[(i + 1) % bus.route.length];
    assert.ok(!t.traffic.off.includes(d));
    assert.ok(successors(t, d).includes(d2), `${d} to ${d2}`);
    assert.notEqual(t.net.edges[d >> 1].name, 'Short Cut');
  });
  assert.ok(bus.stops[0][0] < bus.stops[1][0], 'in order');
  bus.stops.forEach(([i, s], k) => {
    const turn = Math.abs(headingAt(t, bus.route[i], s / 10) - stops[k][1]) % 360;
    assert.ok(Math.min(turn, 360 - turn) < 90, `stop ${k}`);
    const p = sample(t.net.edges[bus.route[i] >> 1].line, s / 10), [x, z] = stops[k][0];
    assert.ok(Math.hypot(p.x - x, p.z - z) < 1, `stop ${k} at ${p.x}, ${p.z}`);
  });
  // nothing listed: the short cut is as good as any, and shorter
  const free = loop(t, stops, []);
  assert.ok(free.route.some((d) => t.net.edges[d >> 1].name === 'Short Cut'));
});

test('a stop on a node of the road is moved back to where a lane is: behind the line of a crossing', () => {
  const t = make(square);
  // P is a crossing, and the bus comes to it going north
  const bus = loop(t, [[P, 0], [half(R, T), 270]]), [[i, s]] = bus.stops, d = bus.route[i];
  const L = t.net.edges[d >> 1].line.s[t.net.edges[d >> 1].line.n - 1], to = d & 1 ? s / 10 : L - s / 10;
  const [, , , line] = t.traffic.j.flatMap((j) => j.a).find((a) => a[0] === d >> 1 && a[1] === 1 - (d & 1));
  assert.equal(s, line);
  assert.ok(to >= 7, `${to} m short of the node`);
});

// metres along the way of travel of the first stop
const alongOf = (t, bus) => {
  const [[i, s]] = bus.stops, d = bus.route[i], { line } = t.net.edges[d >> 1];
  return d & 1 ? line.s[line.n - 1] - s / 10 : s / 10;
};

test('a bus standing at a stop is clear of the crossing behind it and of crosswalks', () => {
  // the square again, with places to stop at 10 m on from the crossing R and by the middle of the west side. T is a
  // plain corner, so the road from R round to P is one of 200 m
  const south = { pts: [R, [90, 100], half(R, T), T], tags: { name: 'Ring Road' } };
  const west = { pts: [T, [0, 52], half(T, P), P], tags: { name: 'Ring Road' } };
  const t = make(square.map((w, i) => (i === 2 ? south : i === 3 ? west : w)));
  const other = [[90, 100], 270];
  // the rear would stand in the crossing behind
  const bus = loop(t, [other, [half(T, P), 0]]), from = bus.route[bus.stops[0][0]];
  const cut = Math.max(7, t.net.edges[from >> 1].trim[from & 1]), near = alongOf(t, bus);
  assert.ok(near >= cut + 12.2 && near < cut + 13.5, `${near} after a cut of ${cut}`);
  // a crosswalk of the walk graph across the middle of the west side, going north: stop short of it, or wholly past it
  const stops = [[half(T, P), 0], other];
  const front = (bus) => sample(t.net.edges[bus.route[0] >> 1].line, bus.stops[0][1] / 10);
  const short = front(loop(t, stops, ['Ring Road'], [], [{ x: 0, z: 50 }]));
  assert.ok(short.z >= 50 + 1.5 && short.z < 55, `${short.z}`);
  // the same for one painted on the road
  const d = loop(t, stops).route[0], e = t.net.edges[d >> 1];
  e.marks.push([project(e.line, 0, 50).s, MARK.LINES, 0, 0]);
  const painted = front(loop(t, stops));
  assert.ok(painted.z >= 50 + 1.5 && painted.z < 55, `${painted.z}`);
});

test('the bus takes no turn that is banned, however much shorter', () => {
  const t = make(square);
  const stops = [[half(T, P), 0], [half(R, T), 270]];
  const turns = (bus) => bus.route.map((d, i) => [d, bus.route[(i + 1) % bus.route.length]]);
  const [from, to] = turns(loop(t, stops, [])).find(([, d]) => t.net.edges[d >> 1].name === 'Short Cut');
  const e = t.net.edges[from >> 1];
  const banned = loop(t, stops, [], [{ from: from >> 1, via: from & 1 ? e.a : e.b, to: to >> 1, only: false }]);
  assert.ok(banned, 'there is a way round');
  assert.ok(!turns(banned).some(([a, b]) => a === from && b === to), 'the banned turn');
});

test('the bus never turns back the way it came, even where the only other way on is a hairpin', () => {
  // at X the road on goes almost straight back, so no way on is ahead: turning round would be the short way
  // the lollipop north of A is where a bus can come round to go the other way
  const A = [0, 0], X = [100, 0], B = [0, 20], C = [-30, 10], mid = half(A, X), E = [0, -60], F = [0, -110];
  const t = make([
    { pts: [A, mid, X], tags: { name: 'a' } }, { pts: [X, B], tags: { name: 'b' } }, { pts: [B, C, A], tags: { name: 'c' } },
    { pts: [A, E], tags: { name: 'stick' } }, { pts: [E, [30, -90], F], tags: { name: 'd' } }, { pts: [F, [-30, -90], E], tags: { name: 'e' } },
  ]);
  const bus = loop(t, [[mid, 90], [mid, 270]], []);
  assert.ok(bus.route.length > 4);
  bus.route.forEach((d, i) => assert.notEqual(bus.route[(i + 1) % bus.route.length], d ^ 1, `turns back at ${i}`));
});

test('a net without every stop, as a cut of the map is, has no loop', () => {
  const t = make(square);
  assert.equal(busLoop(t.net, t.traffic, { streets: [], stops: [[99999, 0]], nodes: t.nodes }), null);
  const idAt = [...t.nodes][0][0];
  assert.equal(busLoop(t.net, t.traffic, { streets: [], stops: [[idAt, 0], [99999, 0]], nodes: t.nodes }), null);
});
