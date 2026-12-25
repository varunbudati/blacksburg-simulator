import test from 'node:test';
import assert from 'node:assert/strict';
import { tinyInput } from './tiny-net.js';
import { buildNet } from '../../tools/lib/roads/net.mjs';
import { junctions } from '../../tools/lib/roads/junctions.mjs';
import { markings } from '../../tools/lib/roads/markings.mjs';
import { nodePlaces, trafficOf } from '../../tools/lib/roads/traffic.mjs';
import { MARK } from '../../src/shared/road.js';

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
