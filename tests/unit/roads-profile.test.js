import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, FLAG, makeLine, offsetPoint, project, sample } from '../../src/shared/road.js';
import { profiles } from '../../tools/lib/roads/profile.mjs';
import { handNet } from './hand-roads.js';
import { tinyNet } from './tiny-net.js';

const near = (a, b, tol = 0.02, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const L = (e) => e.line.s[e.line.n - 1];
const y = (e, s) => sample(e.line, s).y;
const grade = (e) => Math.max(...Array.from({ length: e.line.n - 1 }, (_, i) => Math.abs(e.line.y[i + 1] - e.line.y[i]) / (e.line.s[i + 1] - e.line.s[i])));
const none = { v: 1, ways: {} };

// a hand-made net as the markings leave it, on the ground given
function build(name, { ground, overrides = none, slope, change } = {}) {
  const hand = handNet(name, { slope, stage: 'markings' });
  if (ground) hand.grid.at = ground;
  change?.(hand);
  const report = profiles(hand.net, hand.junctions, hand.grid, overrides);
  return { ...hand, report };
}

// every polygon's vertices agree with the arm ends they stand on
function mouthsMeet({ junctions }) {
  let met = 0;
  for (const j of junctions.list) {
    for (const { edge, end } of j.arms) {
      if (!edge.trim[end]) continue;
      const q = sample(edge.line, end ? L(edge) - edge.trim[end] : edge.trim[end]);
      for (const [x, z] of [offsetPoint(q, -q.hl), offsetPoint(q, q.hr)]) {
        for (const p of j.polys) {
          for (let v = 0; v < p.y.length; v++) {
            if (Math.hypot(p.p[2 * v] - x, p.p[2 * v + 1] - z) < 0.05) { near(p.y[v], q.y, 0.005, 'mouth'); met++; }
          }
        }
      }
    }
  }
  return met;
}

test('one height at a node', () => {
  const bumpy = (x, z) => 0.05 * x + 0.03 * z + 0.6 * Math.sin(x / 7) * Math.cos(z / 9);
  for (const name of ['tee', 'cross', 'bridge', 'carpark']) {
    const { net } = build(name, name === 'bridge' || name === 'carpark' ? {} : { ground: bumpy });
    for (const node of net.nodes.values()) {
      const at = node.arms.map(({ edge, end }) => y(edge, end ? L(edge) : 0));
      for (const h of at) near(h, at[0], 0.005, `${name} node ${node.id}`);
    }
  }
});

test('a straight road on a straight slope keeps it, and a bump is smoothed', () => {
  const [e] = build('straight', { slope: 0.1 }).net.edges;
  for (const s of [0, 17, 60, 119]) near(y(e, s), 0.1 * (s - 60), 0.01);
  const [f] = build('straight', { ground: (x) => (Math.abs(x) < 2 ? 1 : 0) }).net.edges;
  assert.ok(y(f, 60) > 0.1 && y(f, 60) < 0.5, `${y(f, 60)}`);
});

test('a junction plane is at most 8%, and its mouths are level with the arms', () => {
  const made = build('cross', { ground: (x, z) => 0.15 * x + 0.1 * z });
  assert.ok(mouthsMeet(made) >= 8);
  const [poly] = made.junctions.list[0].polys;
  for (let v = 0; v < poly.y.length; v++) near(poly.y[v], 0, 0.09 * Math.hypot(poly.p[2 * v], poly.p[2 * v + 1]), `vertex ${v}`);
  for (const e of made.net.edges) {
    const end = e.trim[1] ? 1 : 0;
    near(Math.abs(y(e, end ? L(e) - 9 : 9) - y(e, end ? L(e) : 0)), 0, 0.08 * 9 + 0.005, `arm ${e.id}`);
    // and further out it is back on the ground
    near(y(e, end ? L(e) - 40 : 40), 0.15 * sample(e.line, end ? L(e) - 40 : 40).x + 0.1 * sample(e.line, end ? L(e) - 40 : 40).z, 0.02);
  }
});

test('a side road joins the height of the road it ends on', () => {
  const made = build('tee', { ground: (x, z) => 0.08 * x + 0.1 * Math.max(z - 4, 0) });
  const [w, east, south] = made.net.edges;
  near(y(south, L(south) - 2), y(w, L(w)), 0.005);
  assert.ok(mouthsMeet(made) >= 2);
  const [poly] = made.junctions.list[0].polys;
  let on = 0;
  for (let v = 0; v < poly.y.length; v++) {
    const x = poly.p[2 * v], z = poly.p[2 * v + 1];
    if (Math.abs(z - 3.7) > 0.01) continue;
    const e = x < 0 ? w : east;
    near(poly.y[v], y(e, project(e.line, x, z).s), 0.005, `vertex ${v}`);
    on++;
  }
  assert.ok(on >= 2);
});

test('grade is at most 22%', () => {
  const made = build('straight', { ground: (x) => (x < 0 ? 0 : 8) });
  const [e] = made.net.edges;
  assert.ok(grade(e) <= 0.2201, `${grade(e)}`);
  near(y(e, 0), 0);
  near(y(e, 120), 8);
  assert.deepEqual(made.report.clamped, [0]);
  assert.deepEqual(build('straight', { slope: 0.1 }).report.clamped, []);
});

test('a deck spans a dip straight', () => {
  const { net, report } = build('bridge');
  const [street, west, deck, east] = net.edges;
  for (const s of [0, 13, 20, 40]) near(y(deck, s), 6);
  near(y(west, L(west)), 6);
  near(y(east, 0), 6);
  near(y(street, 60), 0);
  assert.deepEqual(report.clearance, [{ way: 102, under: 'road', clear: 5 }]);
  assert.deepEqual(deck.piers, [10, 30]);
});

test('an abutment takes the higher ground behind it', () => {
  // the ground falls away just before the deck starts
  const { net } = build('bridge', { ground: (x) => 6 * Math.min(Math.max((Math.abs(x) - 19) / 2.5, 0), 1) });
  near(y(net.edges[2], 0), 6);
  near(y(net.edges[1], L(net.edges[1])), 6);
});

test('a deck in two pieces is straight from end to end', () => {
  const { net } = build('bridge', {
    ground: (x) => (x < -12 ? 6 : x > 12 ? 8 : 0),
    change: ({ net: n }) => { n.edges[3].flags |= FLAG.BRIDGE; },
  });
  const [, , deck, second] = net.edges;
  near(y(deck, 0), 6);
  near(y(deck, 40), 6 + (2 * 40) / 120);
  near(y(second, 0), y(deck, 40));
  near(y(second, L(second)), 8);
});

test('a pier is left out where something passes under it', () => {
  const { net } = build('bridge', { change: ({ net: n }) => n.paths.push({ id: 7, pts: [-10, -30, -10, 30] }) });
  assert.deepEqual(net.edges[2].piers, [30]);
});

test('a short clearance fails unless overridden', () => {
  const shallow = (x) => (Math.abs(x) < 12 ? 2 : 6);
  assert.throws(() => build('bridge', { ground: shallow }), /w102 .* m over a road/);
  const { report } = build('bridge', { ground: shallow, overrides: { v: 1, ways: { w102: { lift: 1.5, source: 'test' } } } });
  near(report.clearance[0].clear, 4.5, 0.02);
});

test('a path needs less room than a road', () => {
  const path = ({ net: n }) => { n.edges.splice(0, 1); n.edges.forEach((e, i) => { e.id = i; }); n.paths.push({ id: 7, pts: [0, -30, 0, 30] }); };
  const room = (h) => build('bridge', { ground: (x) => (Math.abs(x) < 12 ? 6 - h : 6), change: (hand) => { path(hand); for (const node of hand.net.nodes.values()) node.arms = node.arms.filter((a) => hand.net.edges.includes(a.edge)); } });
  assert.deepEqual(room(3.5).report.clearance, [{ way: 102, under: 'path', clear: 2.5 }]);
  assert.throws(() => room(3.3), /path/);
});

test('a lift eases over 20 m', () => {
  const { net } = build('bridge', { overrides: { v: 1, ways: { w102: { lift: 1.4, source: 'test' } } } });
  const [street, west, deck, east] = net.edges;
  near(y(deck, 0), 7.4);
  near(y(deck, 40), 7.4);
  near(y(west, L(west)), 7.4);
  near(y(west, L(west) - 10), 6.7);
  near(y(west, L(west) - 20), 6);
  near(y(east, 20), 6);
  near(y(street, 60), 0);
  assert.ok(grade(west) < 0.11);
});

test('dipBelow lowers the road under the bridge', () => {
  const { net, report } = build('bridge', { overrides: { v: 1, ways: { w102: { dipBelow: 0.4, source: 'test' } } } });
  const [street, , deck] = net.edges;
  near(y(deck, 20), 6);
  near(y(street, 60), -0.4);
  near(y(street, 63), -0.4);
  near(y(street, 30), 0);
  near(y(street, 90), 0);
  near(report.clearance[0].clear, 5.4, 0.02);
});

test('atGrade drops the bridge', () => {
  const made = build('bridge', { overrides: { v: 1, ways: { w102: { atGrade: true, source: 'test' } } }, ground: () => 1 });
  const deck = made.net.edges[2];
  assert.equal(deck.flags & FLAG.BRIDGE, 0);
  near(y(deck, 20), 1);
  assert.deepEqual(made.report.clearance, []);
});

test('a road entering a lot comes down to the ground', () => {
  // the street stands on the ground; the car park falls away north of it
  const ground = (x, z) => (z > -4 ? 1 : Math.max(1 + 0.3 * (z + 4), -1));
  const made = build('carpark', { ground });
  const [, , aisle] = made.net.edges;
  for (const s of [0, 20, 38, 42, 44]) {
    const q = sample(aisle.line, s);
    near(q.y, ground(q.x, q.z), 0.02, `s ${s}`);
  }
  near(y(aisle, 50), 1);
  assert.ok(mouthsMeet(made) >= 2);
});

test('a turning circle lies on the plane of its one road', () => {
  const made = build('straight', {
    slope: 0.05,
    change: ({ net, junctions }) => {
      const [edge] = net.edges;
      const p = [];
      for (let k = 0; k < 12; k++) p.push(60 + 9 * Math.cos((-k * Math.PI) / 6), 9 * Math.sin((-k * Math.PI) / 6));
      junctions.list.push({ id: 0, kind: 'area', nodes: [2], arms: [{ edge, end: 1 }], polys: [{ id: 0, c: 0, p, y: new Array(12).fill(0), t: [] }] });
    },
  });
  const [poly] = made.junctions.list[0].polys;
  for (let v = 0; v < 12; v++) near(poly.y[v], 0.05 * (poly.p[2 * v] - 0), 0.03 + 0.03 * Math.abs(poly.p[2 * v + 1]), `vertex ${v}`);
});

test('a short side road on a bank slopes instead of stepping', () => {
  // the side road ends on the through road 13 m short of its own 16 m, and its far end lies 3 m lower
  const made = build('tee', {
    ground: (x, z) => -3 * Math.min(Math.max((z - 3) / 11, 0), 1),
    change: ({ net, junctions }) => {
      const south = net.edges[2], line = south.line;
      const cut = line.z.findIndex((z) => z <= 16);
      south.line = makeLine(line.x.slice(cut), line.z.slice(cut), line.y.slice(cut), line.hl.slice(cut), line.hr.slice(cut), 0);
      south.trim = [0, 13];
      junctions.list[0].polys = [];
    },
  });
  assert.ok(grade(made.net.edges[2]) <= 0.2201, `${grade(made.net.edges[2])}`);
});

// the heights of a net made by the bake's own modules
function heights(specs, ground) {
  const made = tinyNet(specs, { ground });
  profiles(made.net, made.junctions, made.grid, none);
  return made;
}

test('roads that lie against each other have one height there', () => {
  // two roads fork off a third at a narrow angle across a side slope, one up the slope and one down it
  const { net } = heights([
    { pts: [[-80, 0], [0, 0]] },
    { pts: [[0, 0], [70, 9]] },
    { pts: [[0, 0], [70, -9]] },
  ], (x, z) => 0.15 * z);
  const [, up, down] = net.edges;
  let beside = 0;
  for (let s = down.trim[0]; s < L(down); s += 1) {
    const q = sample(down.line, s), p = project(up.line, q.x, q.z), o = sample(up.line, p.s);
    if (p.s <= up.trim[0] || p.dist - o.hl - q.hr > 0.5) continue;
    near(q.y, o.y, 0.15, `at ${s}`);
    beside++;
  }
  assert.ok(beside > 8, `${beside}`);
  near(y(up, L(up)), 0.15 * 9, 0.3, 'far apart each is on its ground');
  near(y(down, L(down)), -0.15 * 9, 0.3);
});

test('a clamp never takes a drive far from its ground', () => {
  // steeper than 22% from end to end, with a swelling half way
  const ground = (x) => 0.3 * x + 6 * Math.exp(-((x / 14) ** 2));
  const [e] = build('straight', { ground, change: ({ net }) => { net.edges[0].cls = CLASSES.indexOf('driveway'); } }).net.edges;
  for (let s = 0; s <= L(e); s += 2) assert.ok(y(e, s) > ground(sample(e.line, s).x) - 4.2, `a cut of ${ground(sample(e.line, s).x) - y(e, s)} m at ${s}`);
});

test('a junction whose arms are all decks is a deck itself', () => {
  const all = build('cross', { change: ({ net }) => { for (const e of net.edges) e.flags |= FLAG.BRIDGE; } });
  assert.ok(all.junctions.list[0].polys.every((p) => p.deck === true));
  const one = build('cross', { change: ({ net }) => { net.edges[0].flags |= FLAG.BRIDGE; } });
  assert.ok(one.junctions.list[0].polys.every((p) => !p.deck));
});
