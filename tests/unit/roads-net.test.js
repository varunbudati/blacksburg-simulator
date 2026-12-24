// The road network made from the map's ways: which are driven, widths, curves, parking and car parks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSES, CONTROL, FLAG, offsetPoint, project, sample } from '../../src/shared/road.js';
import { buildNet, checkOverrides } from '../../tools/lib/roads/net.mjs';
import { roadCut } from './hand-roads.js';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const length = (e) => e.line.s[e.line.n - 1];
const box = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];

// specs: [{ pts: [[x, z], ...], tags, id }]; points at the same place are the same node
function input(specs, more = {}) {
  const nodes = new Map(), at = new Map();
  const node = ([x, z]) => {
    const key = `${x},${z}`;
    if (!at.has(key)) { at.set(key, at.size + 1); nodes.set(at.size, { x, z }); }
    return at.get(key);
  };
  const ways = specs.map((s, i) => ({ id: s.id ?? 100 + i, nodes: s.pts.map(node), tags: { highway: 'residential', ...s.tags } }));
  return { ways, nodes, tagged: new Map(), restrictions: [], overrides: { v: 1, ways: {} }, buildings: [], areas: [], ...more, node };
}
const straight = (tags, more) => buildNet(input([{ pts: [[0, 0], [100, 0]], tags }], more)).edges[0];

test('a class sets the lanes, the width and the speed', () => {
  const home = straight({});
  near(home.nom, 3.6);
  assert.deepEqual(home.lanes, [1, 1]);
  assert.equal(home.speed, 25);
  assert.equal(home.cls, CLASSES.indexOf('residential'));
  near(straight({ highway: 'primary' }).nom, 3.8);
  near(straight({ highway: 'service', service: 'parking_aisle' }).nom, 3);
  assert.equal(straight({ highway: 'service', service: 'parking_aisle' }).speed, 10);
  near(straight({ highway: 'service', service: 'driveway' }).nom, 1.5);
  near(straight({ oneway: 'yes' }).nom, 2.4);
  const link = straight({ highway: 'motorway_link' });
  near(link.nom, 2.4);
  assert.equal(link.flags & (FLAG.LINK | FLAG.ONEWAY), FLAG.LINK | FLAG.ONEWAY);
  assert.equal(link.speed, 35);
  near(straight({ junction: 'roundabout' }).nom, 2.75);
});

test('tags win over class defaults', () => {
  const e = straight({ highway: 'tertiary', width: '9', lanes: '3', 'lanes:forward': '2', 'lanes:backward': '1', maxspeed: '35 mph', surface: 'concrete' });
  near(e.nom, 4.5);
  assert.deepEqual(e.lanes, [2, 1]);
  assert.equal(e.speed, 35);
  assert.ok(e.flags & FLAG.CONCRETE);
  assert.equal(straight({ maxspeed: '40' }).speed, 25); // km/h
  assert.equal(straight({ highway: 'tertiary', lane_markings: 'no' }).lines, false);
  assert.equal(straight({ lane_markings: 'yes' }).lines, true);
  assert.equal(straight({ highway: 'tertiary' }).lines, true);
  assert.equal(straight({}).lines, false);
});

test('a width in feet is metres', () => {
  near(straight({ width: "20'" }).nom, 3.048);
  near(straight({ width: '16 ft' }).nom, 2.438);
});

test('a oneway against its way is turned round, with its sides', () => {
  const e = straight({ oneway: '-1', 'parking:left': 'lane' });
  assert.ok(e.line.x[0] > e.line.x[e.line.n - 1]);
  assert.ok(e.flags & FLAG.ONEWAY);
  assert.deepEqual(e.lanes, [1, 0]);
  assert.equal(e.parking[0][2], 1);
});

test('only driven ways are roads; paths are kept for the heights', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [20, 0]] }, { pts: [[0, 10], [20, 10]], tags: { highway: 'footway' } },
    { pts: [[0, 20], [20, 20]], tags: { highway: 'track' } }, { pts: [[0, 30], [20, 30]], tags: { area: 'yes', highway: 'service' } },
    { pts: [[0, 40], [20, 40]], tags: { tunnel: 'yes' } }, { pts: [[0, 50], [20, 50]], tags: { tunnel: 'building_passage' } },
    { pts: [[0, 60], [20, 60]], tags: { highway: 'footway', bridge: 'yes' } },
  ]));
  assert.deepEqual(net.edges.map((e) => e.way), [100, 105]);
  assert.ok(net.edges[1].flags & FLAG.PASSAGE);
  assert.deepEqual(net.paths.map((p) => p.id), [101, 102]);
  assert.deepEqual(net.paths[0].pts, [0, 10, 20, 10]);
});

test('ways are cut where three meet and joined where two alike carry on', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [50, 0]] }, { pts: [[100, 0], [50, 0]] }, // drawn towards each other
    { pts: [[100, 0], [150, 0], [200, 0]] }, { pts: [[150, 0], [150, 50]] },
  ]));
  assert.equal(net.edges.length, 3);
  const [first] = net.edges;
  near(length(first), 150);
  assert.equal(first.ids.length, 4);
  assert.equal(net.nodes.size, 4);
  assert.equal(net.nodes.get(first.b).arms.length, 3);
  for (const node of net.nodes.values()) for (const { edge, end } of node.arms) assert.equal(end ? edge.b : edge.a, node.id);
  assert.equal(net.edges[0].id, 0);
});

test('straights stay straight and a corner is an arc', () => {
  const [e] = buildNet(input([{ pts: [[0, 0], [60, 0], [60, 60]] }])).edges;
  const q = {};
  for (let i = 0; i + 1 < e.line.n; i++) assert.ok(e.line.s[i + 1] - e.line.s[i] <= 2.5 + 1e-9, 'vertices too far apart');
  for (let s = 0; s <= 45; s += 1) near(sample(e.line, s, q).z, 0, 0.05);
  // the corner itself is cut off by about radius * (sqrt 2 - 1)
  const d = project(e.line, 60, 0).dist;
  assert.ok(d > 1 && d < 3, `the corner is ${d} from the line`);
  for (let i = 0; i + 2 < e.line.n; i++) {
    const turn = Math.abs(Math.atan2(e.line.tz[i + 1], e.line.tx[i + 1]) - Math.atan2(e.line.tz[i], e.line.tx[i]));
    assert.ok(turn < 0.7, `a kink of ${turn}`);
  }
});

test('where a road carries on both pieces share the heading and the width, with no notch', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [40, 0]], tags: { highway: 'tertiary' } },
    { pts: [[40, 0], [80, 16]], tags: { highway: 'residential' } },
  ]));
  const [a, b] = net.edges;
  near(a.line.head1, b.line.head0, 1e-6);
  const half = (3.8 + 3.6) / 2;
  near(a.line.hl[a.line.n - 1], half, 1e-6);
  near(b.line.hr[0], half, 1e-6);
  near(a.line.hl[0], 3.8, 1e-6);
  near(sample(b.line, 13).hl, 3.6, 1e-6);
});

test('the through road at a junction keeps one heading across it', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [40, 0]], tags: { highway: 'secondary' } }, { pts: [[40, 0], [80, 10]], tags: { highway: 'secondary' } },
    { pts: [[40, 0], [40, 40]] },
  ]));
  near(net.edges[0].line.head1, net.edges[1].line.head0, 1e-6);
  near(net.edges[2].line.head0, Math.PI / 2, 0.01);
});

test('a fold is clamped', () => {
  // a hairpin far tighter than the road is wide
  const net = buildNet(input([{ pts: [[0, 0], [30, 0], [31, 1], [30, 2], [0, 2]], tags: { width: '8' } }]));
  const [e] = net.edges;
  assert.ok(net.folds > 0);
  for (const [side, half] of [[-1, e.line.hl], [1, e.line.hr]]) {
    for (let i = 0; i + 1 < e.line.n; i++) {
      const p = offsetPoint({ x: e.line.x[i], z: e.line.z[i], tx: e.line.tx[i], tz: e.line.tz[i] }, side * half[i]);
      const q = offsetPoint({ x: e.line.x[i + 1], z: e.line.z[i + 1], tx: e.line.tx[i + 1], tz: e.line.tz[i + 1] }, side * half[i + 1]);
      const along = (q[0] - p[0]) * (e.line.x[i + 1] - e.line.x[i]) + (q[1] - p[1]) * (e.line.z[i + 1] - e.line.z[i]);
      assert.ok(along > -1e-6, `the side ${side} goes back at ${e.line.s[i]}`);
    }
  }
});

test('a driveway stops at the wall', () => {
  const buildings = [{ id: 'w1', rings: [box(40, -5, 60, 5)] }];
  const net = buildNet(input([
    { pts: [[0, 0], [0, 40]] }, { pts: [[0, 0], [0, -40]] },
    { pts: [[0, 0], [50, 0]], tags: { highway: 'service', service: 'driveway' } },
  ], { buildings }));
  const drive = net.edges[2];
  near(length(drive), 40, 0.05);
  near(net.nodes.get(drive.b).x, 40, 0.05);
  assert.deepEqual(net.under, []);
});

test('a street under a building is listed, not cut; a passage is not', () => {
  const buildings = [{ id: 'w1', rings: [box(40, -5, 60, 5)] }];
  const net = buildNet(input([{ pts: [[0, 0], [100, 0]] }], { buildings }));
  near(length(net.edges[0]), 100, 0.05);
  assert.deepEqual(net.under, [{ way: 100, building: 'w1' }]);
  assert.deepEqual(buildNet(input([{ pts: [[0, 0], [100, 0]], tags: { tunnel: 'building_passage' } }], { buildings })).under, []);
});

test('parking:right=lane widens the right and is recorded in q', () => {
  const e = straight({ 'parking:right': 'lane' });
  near(sample(e.line, 50).hr, 5.8);
  near(sample(e.line, 50).hl, 3.6);
  near(e.nom, 3.6);
  assert.deepEqual(e.parking.map(([a, b, side]) => [Math.round(a), Math.round(b), side]), [[0, 100, 1]]);
  assert.deepEqual(straight({ 'parking:both': 'street_side' }).parking.map((p) => p[2]).sort(), [-1, 1]);
  assert.deepEqual(straight({ 'parking:both': 'no' }).parking, []);
});

test('widening stops short of a junction and tapers', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [100, 0]], tags: { 'parking:right': 'lane' } }, { pts: [[100, 0], [100, 50]] }, { pts: [[100, 0], [150, 0]] },
  ]));
  const [e] = net.edges;
  near(sample(e.line, 95).hr, 3.6);
  near(sample(e.line, 85).hr, 5.8);
  assert.ok(sample(e.line, 1).hr < 5);
});

test('parking carries on over a joint without narrowing', () => {
  const net = buildNet(input([
    { pts: [[0, 0], [50, 0]], tags: { 'parking:right': 'lane', name: 'A' } },
    { pts: [[100, 0], [50, 0]], tags: { 'parking:left': 'lane' } },
  ]));
  assert.equal(net.edges.length, 2);
  near(sample(net.edges[0].line, 50).hr, 5.8);
  near(net.edges[1].line.hl[net.edges[1].line.n - 1], 5.8);
});

test('a parking strip widens one side only', () => {
  // 30 m of bays, 5 m deep, 1 m from the right-hand edge of an eastward street (south)
  const areas = [{ id: 'w1', k: 'parking', rings: [box(30, 4.6, 60, 9.6)] }];
  const e = straight({}, { areas });
  near(sample(e.line, 45).hr, 9.6, 0.05);
  near(sample(e.line, 45).hl, 3.6);
  near(sample(e.line, 20).hr, 3.6);
  near(e.nom, 3.6);
  assert.deepEqual(e.parking, []);
  assert.deepEqual(e.lot, []);
  // a short one, a deep lot and one too far off are left alone
  for (const ring of [box(30, 4.6, 36, 9.6), box(30, 4.6, 60, 30), box(30, 7, 60, 12)]) {
    near(sample(straight({}, { areas: [{ id: 'w1', k: 'parking', rings: [ring] }] }).line, 33).hr, 3.6);
  }
});

test('an aisle inside a car park is a lot stretch', () => {
  const areas = [{ id: 'w1', k: 'parking', rings: [box(40, -20, 80, 20)] }];
  const aisle = straight({ highway: 'service', service: 'parking_aisle' }, { areas });
  assert.equal(aisle.lot.length, 1);
  near(aisle.lot[0][0], 40, 0.5);
  near(aisle.lot[0][1], 80, 0.5);
});

test('a street through a car park is part of it too; one that only clips it is not', () => {
  const through = straight({}, { areas: [{ id: 'w1', k: 'parking', rings: [box(40, -20, 80, 20)] }] });
  assert.deepEqual(through.lot.map((r) => r.map(Math.round)), [[40, 80]]);
  // the outline reaches over the centre line, not over the far edge of the street
  assert.deepEqual(straight({}, { areas: [{ id: 'w1', k: 'parking', rings: [box(40, -1, 80, 20)] }] }).lot, []);
});

test('controls come from the node or an approach to it', () => {
  const make = (tags) => {
    const data = input([{ pts: [[0, 0], [30, 0], [40, 0]] }, { pts: [[40, 0], [80, 0]] }, { pts: [[40, 0], [40, 40]] }]);
    data.tagged.set(data.node([30, 0]), tags);
    return buildNet(data).nodes.get(data.node([40, 0])).control;
  };
  assert.equal(make({ highway: 'stop' }), CONTROL.STOP);
  assert.equal(make({ highway: 'stop', stop: 'all' }), CONTROL.ALL_WAY);
  assert.equal(make({ highway: 'traffic_signals' }), CONTROL.SIGNAL);
  assert.equal(make({ highway: 'give_way' }), CONTROL.GIVE_WAY);
  assert.equal(make({ highway: 'crossing' }), CONTROL.NONE);
});

test('turning circles and brick crosswalks are marked', () => {
  const data = input([
    { pts: [[0, 0], [20, 0], [40, 0]] }, { pts: [[20, -8], [20, 0], [20, 8]], tags: { highway: 'footway', footway: 'crossing', surface: 'paving_stones' } },
  ]);
  data.tagged.set(data.node([40, 0]), { highway: 'turning_circle' });
  const net = buildNet(data);
  assert.equal(net.nodes.get(data.node([40, 0])).circle, true);
  assert.equal(net.nodes.get(data.node([0, 0])).circle, undefined);
  assert.deepEqual([...net.brickCrossings], [data.node([20, 0])]);
});

test('an override without a source is refused', () => {
  assert.throws(() => checkOverrides({ v: 1, ways: { w5: { width: 6 } } }), /w5.*source/);
  assert.throws(() => checkOverrides({ v: 1, ways: { w5: { witdh: 6, source: 'x' } } }), /witdh/);
  assert.throws(() => checkOverrides({ v: 2, ways: {} }), /version/);
  assert.throws(() => checkOverrides({ v: 1, ways: { 5: { source: 'x' } } }), /"5"/);
  assert.throws(() => straight({}, { overrides: { v: 1, ways: { w100: { width: 6 } } } }), /source/);
});

test('the committed overrides are accepted', () => {
  const file = JSON.parse(readFileSync(new URL('../../tools/roads.json', import.meta.url), 'utf8'));
  assert.doesNotThrow(() => checkOverrides(file));
  assert.ok(Object.keys(file.ways).length >= 6);
});

test('an override wins over the tags and keeps its way apart', () => {
  const overrides = { v: 1, ways: { w101: { width: 10, lanes: 2, lines: true, surface: 'brick', source: 'a test' } } };
  const net = buildNet(input([{ pts: [[0, 0], [50, 0]] }, { pts: [[50, 0], [100, 0]], tags: { width: '5' } }], { overrides }));
  assert.deepEqual(net.edges.map((e) => e.way), [100, 101]);
  near(net.edges[1].nom, 5);
  assert.equal(net.edges[1].lines, true);
  assert.ok(net.edges[1].flags & FLAG.BRICK);
  const same = { v: 1, ways: { w101: { lift: 1, source: 'a test' } } };
  assert.equal(buildNet(input([{ pts: [[0, 0], [50, 0]] }, { pts: [[50, 0], [100, 0]] }], { overrides: same })).edges.length, 2);
});

// the lines the shipped data is held to, ground-data.test.js
const HELD = [
  [256, -50, 255, -55, 240, -68],
  [640, 279, 483, 97, 432, 29, 416, 12, 394, -2, 375, -8, 355, -10, 330, -9, 312, -12, 281, -26, 256, -50, 233, -51],
  [211, -48, 202, -59, 200, -106, 188, -139, 196, -132, 204, -114, 240, -68, 236, -55, 226, -48, 211, -48, 198, -43, 168, -3, 122, 44,
    65, 96, 4, 148, -23, 166, -52, 180, -79, 185, -104, 185, -125, 181, -146, 170, -167, 153, -190, 121, -203, 96, -205, 76, -256, 124, -296, 145],
  [-267, 223, -173, 181, -139, 175],
  [144, -187, 144, -192, 112, -234, 100, -237, 91, -235, 87, -231, 82, -218, 84, -208, 90, -201, 144, -187, 164, -170, 188, -139],
  [82, -218, 77, -206, 67, -196, 36, -178, -13, -138, -154, -11, -182, 20, -192, 36, -201, 56, -205, 76],
];

test('Kent Street and Drillfield Drive stay within 2.5 m of the lines in ground-data.test.js', () => {
  let tried = 0;
  for (const name of ['drillfield-east', 'drillfield-west-campus']) {
    const cut = roadCut(name), { minX, minZ, maxX, maxZ } = cut.grid.bounds;
    const { edges } = buildNet(cut);
    for (const line of HELD) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const n = Math.ceil(Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) / 4);
        for (let k = 0; k <= n; k++) {
          const x = line[i] + ((line[i + 2] - line[i]) * k) / n, z = line[i + 1] + ((line[i + 3] - line[i + 1]) * k) / n;
          if (x < minX + 5 || x > maxX - 5 || z < minZ + 5 || z > maxZ - 5) continue;
          const here = edges.filter((e) => project(e.line, x, z).dist <= 2.5);
          assert.ok(here.length, `${name}: no road at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          for (const e of here) if (/Kent Street|Drillfield Drive/.test(e.name)) assert.ok(2 * e.nom <= 10, `${name}: a road ${2 * e.nom} m wide at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          tried++;
        }
      }
    }
  }
  assert.ok(tried > 60, `only ${tried} points tried`);
});

test('every cut makes a sound network', () => {
  for (const name of ['college-main', 'prices-fork-460', 'southgate-roundabout', 'highland-circle', 'southgate-bridges', 'crossing-polygon', 'overlap', 'tight-curve']) {
    const net = buildNet(roadCut(name));
    assert.ok(net.edges.length, name);
    for (const e of net.edges) {
      assert.ok(net.nodes.has(e.a) && net.nodes.has(e.b), name);
      for (let i = 0; i < e.line.n; i++) {
        assert.ok(Number.isFinite(e.line.x[i] + e.line.z[i] + e.line.hl[i] + e.line.hr[i]), `${name}: edge ${e.id}`);
        if (i) assert.ok(e.line.s[i] - e.line.s[i - 1] <= 2.5 + 1e-9, `${name}: edge ${e.id} has a gap`);
      }
      for (const [a, b] of [...e.lot, ...e.parking]) assert.ok(a >= 0 && b > a && b <= length(e) + 1e-6, `${name}: edge ${e.id}`);
    }
  }
});

test('a bend tighter than the road is wide is eased, not pinched', () => {
  // a right angle turned within two metres
  const [e] = buildNet(input([{ pts: [[0, 0], [30, 0], [31.4, 0.6], [32, 2], [32, 30]] }])).edges;
  for (let i = 0; i < e.line.n; i++) {
    assert.ok(Math.min(e.line.hl[i], e.line.hr[i]) > e.nom - 0.4, `pinched to ${Math.min(e.line.hl[i], e.line.hr[i])} of ${e.nom} at ${e.line.s[i]}`);
  }
  near(e.line.x[0], 0);
  near(e.line.z[e.line.n - 1], 30);
  assert.ok(project(e.line, 30, 0).dist < 2.5, 'the bend stays where the map has it');
});

const SERVICE_WAY = { highway: 'service' };

test('a bay has a straight outer edge at one depth, whatever its outline does', () => {
  // 40 m of bays whose far edge wanders by half a metre
  const ring = [30, 4.4, 70, 4.4, 70, 9.2, 60, 9.8, 50, 9.3, 40, 9.9, 30, 9.4];
  const e = straight({}, { areas: [{ id: 'w1', k: 'parking', rings: [ring] }] });
  const depths = [];
  for (let s = 34; s <= 66; s += 1) depths.push(sample(e.line, s).hr);
  assert.ok(Math.max(...depths) - Math.min(...depths) < 0.02, `from ${Math.min(...depths)} to ${Math.max(...depths)}`);
});

test('a parking area that ends up under the widened road is not drawn as well', () => {
  const data = input([{ pts: [[0, 0], [100, 0]] }], { areas: [{ id: 'w1', k: 'parking', rings: [box(30, 2.5, 60, 8.6)] }] });
  assert.deepEqual([...buildNet(data).joined], ['w1']);
});

test('a way that runs through a building gets an opening, one that ends inside it stops at the wall', () => {
  const buildings = [{ id: 'w1', rings: [box(40, -5, 60, 5)] }];
  const through = buildNet(input([{ pts: [[0, 0], [30, 0], [50, 0], [70, 0], [100, 0]], tags: SERVICE_WAY }], { buildings }));
  assert.ok(through.openings.length > 0);
  assert.ok(through.openings.every((o) => o.only.has('w1')));
  assert.deepEqual(through.under, []);
  const inside = buildNet(input([{ pts: [[0, 0], [30, 0], [50, 0]], tags: SERVICE_WAY }], { buildings }));
  near(length(inside.edges[0]), 40, 0.05);
  assert.deepEqual(inside.openings, []);
});

test('a way that clips a corner of a building is pushed off it, by no more than 1.5 m', () => {
  const buildings = [{ id: 'w1', rings: [box(40, 1, 60, 10)] }];
  const [e] = buildNet(input([{ pts: [[0, 0], [30, 0], [50, 0], [70, 0], [100, 0]], tags: SERVICE_WAY }], { buildings })).edges;
  const at = sample(e.line, 50);
  assert.ok(at.z + at.hr <= 1.01, `the edge reaches ${at.z + at.hr}`);
  assert.ok(at.z >= -1.5 - 1e-6 && at.hr >= 1);
});

test('a turning circle against a house is not drawn as a disc', () => {
  const data = input([{ pts: [[0, 0], [20, 0], [40, 0]] }], { buildings: [{ id: 'w1', rings: [box(44, -5, 60, 5)] }] });
  data.tagged.set(data.node([40, 0]), { highway: 'turning_circle' });
  assert.equal(buildNet(data).nodes.get(data.node([40, 0])).circle, false);
});

test('where two pieces of a street meet, the paved edges meet and head the same way, whatever else joins there', () => {
  const net = buildNet(input([
    { pts: [[-40, 3], [0, 0]], tags: { highway: 'tertiary', lanes: '4' } },
    { pts: [[0, 0], [40, 5]], tags: { highway: 'tertiary', lanes: '5' } },
    { pts: [[0, 0], [40, -12]], tags: { highway: 'primary_link', oneway: 'yes' } },
  ]));
  const [a, b] = net.edges.filter((e) => e.cls === CLASSES.indexOf('tertiary'));
  const n = a.line.n - 1;
  near(a.line.tx[n], b.line.tx[0]); near(a.line.tz[n], b.line.tz[0]);
  near(a.line.hl[n], b.line.hl[0]); near(a.line.hr[n], b.line.hr[0]);
});

test('a bay on one piece only ends over the metres before the joint, not in a step at it', () => {
  const net = buildNet(input([
    { pts: [[-50, 0], [0, 0]] },
    { pts: [[0, 0], [50, 0]], tags: { surface: 'concrete' } },
  ], { areas: [{ id: 'w9', k: 'parking', rings: [box(-40, 3.6, 0, 8)] }] }));
  const [a, b] = net.edges, n = a.line.n - 1;
  assert.ok(Math.max(...a.line.hr) > 7, 'the bay is road');
  near(a.line.hr[n], b.line.hr[0], 0.05);
  near(a.line.hl[n], b.line.hl[0], 0.05);
});
