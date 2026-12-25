// The traffic lights, signs and bus stop posts: how many, where they stand, what they cost and what the lamps show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createStreetSigns, shapes, SIGNS } from '../../src/world/street-signs.js';
import { makeLine } from '../../src/shared/road.js';
import { shippedWorld } from './shipped-world.js';
import { signalPlan } from '../../src/shared/signals.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { pointInRing } from '../../src/shared/poly.js';
import { palette } from '../../src/world/look.js';

// A crossroads of two-lane roads at (128, 128), its arms 90 m long, the west one with a left-turn lane of its own; and a
// side road 40 m south of the north end of the north arm would be too near, so the stop, give way and bus stop stand on a
// street of their own further off, at (128, 60).
const HALF = 3.5;
const LINES = [ // from, to, lanes, half width
  [[128, 128], [128, 38], [1, 1]],  // 0 north
  [[128, 128], [218, 128], [1, 1]], // 1 east
  [[128, 128], [128, 218], [1, 1]], // 2 south
  [[38, 128], [128, 128], [2, 1]],  // 3 west, towards the crossing: a left lane and one straight on
];
const graph = (lines) => ({
  v: 1, n: lines.flatMap(([a, b]) => [a[0] * 10, a[1] * 10, 0, 0, b[0] * 10, b[1] * 10, 0, 0]), u: { 3: 'left|through;right' }, t: [],
  e: lines.flatMap(([a, b, l], i) => [2 * i, 2 * i + 1, Math.hypot(b[0] - a[0], b[1] - a[1]) * 10, 4, 0, l[0], l[1], 25, HALF * 10]),
});
const piece = ([a, b, l, half = HALF], id) => ({
  id, lanes: l, nom: half, flags: 0, o: [0, Math.hypot(b[0] - a[0], b[1] - a[1])],
  line: makeLine([a[0], b[0]], [a[1], b[1]], [0, 0], [half, half], [half, half]),
});
const tileData = (edges, { walks = [], records = [], t = [] } = {}) =>
  ({ tx: 0, tz: 0, json: { t, p: [], a: [] }, records, roads: { edges, polys: [{ p: [124.5, 124.5, 131.5, 124.5, 131.5, 131.5, 124.5, 131.5], t: [0, 1, 2, 0, 2, 3], y: [0, 0, 0, 0] }], walks } });

const crossroads = { n: [0], i: [], g: [1, 1, 1, 0], l: [1, 0], a: [[0, 0, 4, 80, 0], [1, 0, 4, 80, 0], [2, 0, 4, 80, 0], [3, 1, 4, 820, 0]] };
const signals = (more = {}) => {
  const signs = createStreetSigns({ graph: graph(LINES), traffic: { j: [crossroads] }, palette, has: (k) => k === '0_0', heightAt: () => 0, ...more });
  signs.addTile('0_0', tileData(LINES.map(piece), more.tile));
  return signs;
};

// Where a place is, seen driving an item's way: metres ahead of and right of a point.
const seen = (from, fx, fz, x, z) => ({ ahead: (x - from[0]) * fx + (z - from[1]) * fz, right: (z - from[1]) * fx - (x - from[0]) * fz });
const onRoads = (lines, x, z) => lines.some(([a, b, , half = HALF]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), s = ((x - a[0]) * dx + (z - a[1]) * dz) / L;
  return s >= 0 && s <= L && Math.abs((z - a[1]) * dx - (x - a[0]) * dz) / L <= half;
});

test('a pole at the far right corner of each approach, off the carriageway', () => {
  const items = signals().items();
  assert.equal(items.length, 4);
  for (const it of items) {
    assert.equal(it.kind, 'signal');
    const at = seen([128, 128], it.fx, it.fz, it.x, it.z);
    assert.ok(at.ahead > HALF && at.ahead < 16, `${it.edge}: ${at.ahead} m past the middle`);
    assert.ok(at.right > HALF && at.right < 9, `${it.edge}: ${at.right} m right`);
    assert.ok(!onRoads(LINES, it.x, it.z), `${it.edge}: on the road`);
  }
});

test('a head a lane and at least two, over the lanes, bottom 4.6 m over the road', () => {
  for (const it of signals().items()) {
    assert.equal(it.heads.length, 2, `edge ${it.edge}`);
    for (const h of it.heads) {
      assert.ok(Math.abs(h.bottom - SIGNS.under) < 1e-6 && SIGNS.under === 4.6, `edge ${it.edge}: ${h.bottom}`);
      const at = seen([128, 128], it.fx, it.fz, h.x, h.z);
      assert.ok(at.right > -HALF && at.right < HALF, `edge ${it.edge}: a head ${at.right} m right of the middle`);
    }
    const right = it.heads.map((h) => seen([128, 128], it.fx, it.fz, h.x, h.z).right).sort((a, b) => a - b);
    assert.ok(right[1] - right[0] > 1.5, `edge ${it.edge}: heads ${right}`);
  }
});

test('the left lane has a head of its own with an arrow, where its group has a protected left', () => {
  const west = signals().items().find((it) => it.edge === 3);
  assert.deepEqual(west.heads.map((h) => [h.move, h.arrow]), [['left', true], ['through', false]]);
  for (const it of signals().items()) if (it.edge !== 3) assert.ok(it.heads.every((h) => !h.arrow), `edge ${it.edge}`);
});

// the crossroads with a protected left for both roads: only the west arm has a lane of its own for it
const both = { ...crossroads, l: [1, 1] };
const protectedLefts = (u = {}) => {
  const signs = createStreetSigns({ graph: { ...graph(LINES), u: { 3: 'left|through;right', ...u } }, traffic: { j: [both] }, palette, has: (k) => k === '0_0', heightAt: () => 0 });
  signs.addTile('0_0', tileData(LINES.map(piece)));
  return signs;
};

test('every arm that can turn left in a protected group has one arrow, over its leftmost lane', () => {
  for (const it of protectedLefts().items()) {
    assert.deepEqual(it.heads.map((h) => h.arrow), [true, false], `edge ${it.edge}`);
    assert.equal(it.lamps.filter((l) => l.role === 'arrow').length, 1);
  }
  // marked as going straight on or right only: no left, no arrow
  const north = protectedLefts({ '0r': 'through;right' }).items().find((it) => it.edge === 0);
  assert.ok(north.heads.every((h) => !h.arrow));
});

test('a head over a lane that others share shows the arrow beside its red', () => {
  const signs = protectedLefts(), approaches = both.a.map(() => ({ rank: 7, width: 7, speed: 11 }));
  const plan = signalPlan(both, approaches), north = signs.items().find((it) => it.edge === 0);
  const at = (t) => { signs.update(128, 128, t, [plan]); return lit(signs, north).filter((n) => !['lampHand', 'lampWalk'].includes(n)); };
  const { arrow, yellow, green } = plan.turns[1];
  assert.deepEqual(at(arrow + 1), ['lampGreen', 'lampRed', 'lampRed']);
  assert.deepEqual(at(arrow + 10 + yellow / 2), ['lampRed', 'lampRed', 'lampYellow']);
  assert.deepEqual(at(green + 1), ['lampGreen', 'lampGreen']);
});

test('the lamps stand well proud of their housings, and are drawn towards the eye', () => {
  const signs = signals(), material = signs.object.children[1].material;
  assert.match(material.vertexShader, /mv\.xyz \*= 1\.0 - /);
  for (const it of signs.items()) {
    for (const l of it.lamps) {
      // the housing behind it: the one at the same place across, on the same side
      const of = it.parts.filter((p) => (l.role === 'ped' ? p.shape === 'ped' : p.shape.startsWith('head')));
      const gap = Math.min(...of.map((p) => {
        const front = seen([p.at[0], p.at[2]], it.fx, it.fz, l.at[0], l.at[2]);
        return Math.abs(front.right) < 0.01 ? Math.abs(front.ahead) - (l.role === 'ped' ? 0.09 : 0.16) : Infinity;
      }));
      assert.ok(gap >= 0.06 && gap < 0.17, `${l.role} ${gap} m off its face`);
    }
  }
});

test('a walker has a head ahead whichever way the crosswalk is taken', () => {
  for (const it of signals().items()) {
    const peds = it.parts.filter((p) => p.shape === 'ped').map((p) => ({ ...seen([128, 128], it.fx, it.fz, p.at[0], p.at[2]), about: !!p.about, at: p.at }));
    assert.deepEqual(peds.map((p) => p.about), [false, true], `edge ${it.edge}`);
    assert.ok(peds[0].ahead > 0 && peds[1].ahead < 0, `edge ${it.edge}: ${peds.map((p) => p.ahead)}`);
    assert.ok(peds[1].right > HALF && !onRoads(LINES, peds[1].at[0], peds[1].at[2]));
    assert.equal(it.lamps.filter((l) => l.role === 'ped').length, 2);
  }
});

test('the layers of a sign are far enough apart to be told apart from far off, and its post stays behind', () => {
  const geometry = shapes(palette);
  for (const [name, low] of [['stop', SIGNS.sign], ['yield', SIGNS.sign]]) {
    const p = geometry[name].attributes.position, n = geometry[name].attributes.normal;
    const c = geometry[name].attributes.color, pole = new THREE.Color(palette.signalPole);
    const layers = new Set();
    let back = Infinity, front = -Infinity, top = -Infinity;
    for (let i = 0; i < p.count; i++) {
      const post = Math.abs(c.getX(i) - pole.r) < 1e-4 && Math.abs(c.getY(i) - pole.g) < 1e-4;
      if (post) { front = Math.max(front, p.getZ(i)); top = Math.max(top, p.getY(i)); } else if (n.getZ(i) > 0.5) layers.add(+p.getZ(i).toFixed(3));
      else back = Math.min(back, p.getZ(i));
    }
    const z = [...layers].sort((a, b) => a - b);
    assert.equal(z.length, 3, `${name}: ${z}`);
    for (let i = 1; i < z.length; i++) assert.ok(z[i] - z[i - 1] >= 0.025, `${name}: ${z}`);
    assert.ok(back - front >= 0.02, `${name}: the post ${back - front} m behind`);
    assert.ok(top <= low + 0.15, `${name}: the post reaches ${top}`);
  }
});

// the colours of the lamps lit on an item, as names of the palette's roles
const lit = (signs, it) => {
  const lamps = signs.object.children[1], colour = new THREE.Color(), out = [];
  const names = ['lampRed', 'lampYellow', 'lampGreen', 'lampHand', 'lampWalk'];
  for (const { index } of signs.lampsOf(it)) {
    lamps.getColorAt(index, colour);
    const name = names.find((n) => new THREE.Color(palette[n]).getHexString() === colour.getHexString());
    if (name) out.push(name);
  }
  return out.sort();
};

test('the lamps show what the plan says, and only red on top of a dark head', () => {
  const signs = signals(), approaches = crossroads.a.map(() => ({ rank: 7, left: false, width: 7, speed: 11 }));
  const plan = signalPlan(crossroads, approaches), plans = [plan];
  const [north, west] = [0, 3].map((e) => signs.items().find((it) => it.edge === e));
  const at = (t) => { signs.update(128, 128, t, plans); return [lit(signs, north), lit(signs, west)]; };
  const zero = plan.turns[0];
  const stop = ['lampHand', 'lampHand', 'lampRed', 'lampRed'], go = ['lampGreen', 'lampGreen', 'lampWalk', 'lampWalk'];
  assert.deepEqual(at(zero.arrow + 1), [stop, ['lampGreen', 'lampHand', 'lampHand', 'lampRed']]);
  assert.deepEqual(at(zero.green + 1), [stop, go]);
  assert.deepEqual(at(plan.turns[1].green + 1), [go, stop]);
  signs.update(128, 128, 0, undefined);
  assert.deepEqual(lit(signs, north), []);
});

const STREET = [[[60, 60], [200, 60], [1, 1]]]; // one street west to east
const arm = (control, stop, sign) => ({ n: [0], i: [], a: [[0, 1, control, stop, sign]] });
const street = ({ j = [], bus, ...tile } = {}) => {
  const signs = createStreetSigns({ graph: graph(STREET), traffic: { j, ...(bus && { bus }) }, palette, has: (k) => k === '0_0', heightAt: () => 0, ...tile });
  signs.addTile('0_0', tileData(STREET.map(piece), tile.tile));
  return signs;
};

test('a sign only where the file says one is drawn, right of the road, 1 m before the line', () => {
  assert.equal(street({ j: [arm(1, 1200, 0), arm(4, 1200, 0)].slice(0, 1) }).items().length, 0);
  for (const [control, kind] of [[1, 'stop'], [3, 'stop'], [2, 'yield']]) {
    const [it, ...more] = street({ j: [arm(control, 1200, 1)] }).items();
    assert.equal(more.length, 0);
    assert.equal(it.kind, kind);
    assert.ok(Math.abs(it.x - 179) < 0.01, `${it.x} along`);
    // the post far enough out that the plate is well clear of the road
    const half = kind === 'stop' ? 0.375 : 0.45;
    assert.ok(it.z - 60 - half >= HALF + 0.3 - 1e-6 && it.z - 60 < HALF + 1.2, `${it.z - 60} m right`);
    assert.ok(it.fx > 0.999);
  }
});

test('a post at each bus stop, on the right-hand kerb', () => {
  const items = street({ bus: { route: [1], stops: [[0, 500]] } }).items(); // westwards, 50 m along the edge
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'bus');
  assert.ok(Math.abs(items[0].x - 110) < 0.01 && items[0].fx < -0.999);
  assert.ok(60 - items[0].z > HALF && 60 - items[0].z < HALF + 1.2, `${items[0].z}`);
});

const free = (it) => ({ x: it.x, z: it.z });
test('a post keeps off kept ground, out of buildings and trunks, and leaves a walk its way', () => {
  const sign = (tile, more = {}) => street({ j: [arm(1, 1200, 1)], tile, ...more }).items()[0];
  const spot = free(sign());
  const near = [spot.x - 1, spot.z - 1, spot.x + 1, spot.z - 1, spot.x + 1, spot.z + 0.6, spot.x - 1, spot.z + 0.6];
  const kept = sign(undefined, { keep: [near] });
  assert.ok(!pointInRing(near, kept.x, kept.z), 'kept ground');
  const house = sign({ records: [{ id: 'h', rings: [near], gaps: [] }] });
  assert.ok(!pointInRing(near, house.x, house.z), 'a building');
  const trunk = sign({ t: [Math.round(spot.x * 10), Math.round(spot.z * 10), 200, 0] });
  assert.ok(Math.hypot(trunk.x - spot.x, trunk.z - spot.z) > 0.6, 'a trunk');
  // a walk 1.2 m wide behind the kerb, along the whole street: nothing stands in it
  const walk = {
    o: [0, 140], width: 1.2, flags: 0, road: -1, strip: [], pave: [], drops: [],
    line: makeLine([60, 200], [60 + HALF + 0.9, 60 + HALF + 0.9], [0, 0], [0.6, 0.6], [0.6, 0.6]),
  };
  const beside = sign({ walks: [walk] });
  assert.ok(Math.abs(beside.z - walk.line.z[0]) > 0.65, `in the walk at ${beside.z}`);
  // nowhere at all: left out, and counted
  const all = [0, 0, 300, 0, 300, 300, 0, 300];
  const none = street({ j: [arm(1, 1200, 1)], keep: [all] });
  assert.equal(none.items().length, 0);
  assert.equal(none.missed().length, 1);
});

test('where there is no room well off the road the plate still does not hang over it', () => {
  // kept ground from just behind the tight spot, all along
  const sign = street({ j: [arm(1, 1200, 1)], keep: [[0, 64.45, 300, 64.45, 300, 80, 0, 80]] }).items()[0];
  assert.ok(sign, 'it stands');
  assert.ok(sign.z - 0.375 > 60 + HALF, `${sign.z - 60} m right`);
});

test('a sign goes further out before it goes far back from its line', () => {
  // the kerb side is taken for 18 m before the line, up to 5.5 m out
  const sign = street({ j: [arm(1, 1200, 1)], keep: [[160, 60, 185, 60, 185, 69, 160, 69]] }).items()[0];
  assert.ok(Math.abs(sign.x - 179) < 3, `${179 - sign.x} m back`);
  assert.ok(sign.z - 60 > HALF + 4, `${sign.z - 60} m right`);
});

test('no trunk stands between the lane and a sign', () => {
  const clear = street({ j: [arm(1, 1200, 1)] }).items()[0];
  // on the line from a driver 20 m back to the sign
  const x = (clear.x - 20 + clear.x) / 2, z = (61.75 + clear.z) / 2;
  const sign = street({ j: [arm(1, 1200, 1)], tile: { t: [Math.round(x * 10), Math.round(z * 10), 120, 0] } }).items()[0];
  const ax = sign.x - 20, k = ((x - ax) * (sign.x - ax) + (z - 61.75) * (sign.z - 61.75)) / ((sign.x - ax) ** 2 + (sign.z - 61.75) ** 2);
  assert.ok(Math.hypot(x - ax - (sign.x - ax) * k, z - 61.75 - (sign.z - 61.75) * k) > 0.5, `at ${sign.x}, ${sign.z}`);
});

test('tiles fill it and empty it, and only what has all its ground is built', () => {
  const signs = street({ j: [arm(1, 1200, 1)] });
  assert.equal(signs.items().length, 1);
  signs.dropTile('0_0');
  assert.equal(signs.items().length, 0);
  signs.update(128, 60, 0);
  assert.equal(signs.shownTriangles(), 0);
  // a tile next door that the sign is near is still missing
  const near = createStreetSigns({ graph: graph(STREET), traffic: { j: [arm(1, 1200, 1)] }, palette, has: () => true, heightAt: () => 0 });
  near.addTile('0_0', tileData(STREET.map(piece)));
  assert.equal(near.items().length, tileOf(179, 60 - 20)[1] === 0 ? 1 : 0);
});

test('a tile can be filled a place at a time', () => {
  const signs = createStreetSigns({ graph: graph(LINES), traffic: { j: [crossroads] }, palette, has: (k) => k === '0_0', heightAt: () => 0 });
  const steps = signs.filling('0_0', tileData(LINES.map(piece)));
  let n = 0;
  while (!steps.next().done) n++;
  assert.equal(n, 4);
  assert.equal(signs.items().length, 4);
});

test('two draw calls, and what is far is not drawn', () => {
  const signs = signals();
  signs.update(128, 128, 0);
  const meshes = [];
  signs.object.traverse((o) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 2);
  assert.ok(meshes[0].isBatchedMesh && meshes[1].isInstancedMesh);
  assert.ok(signs.shownTriangles() > 100);
  signs.update(128 + SIGNS.far + 30, 128, 0);
  assert.equal(signs.shownTriangles(), 0);
});

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
// the shipped town round one place, as the layer fills it
function town(at, more = {}) {
  const shipped = read('public/data/roads.graph.json'), traffic = read('public/data/traffic.json'), { tiles } = read('public/data/manifest.json');
  const { store } = shippedWorld(...at, 2);
  const signs = createStreetSigns({ graph: shipped, traffic, palette, has: (k) => k in tiles, heightAt: store.heightAt, ...more });
  const [cx, cz] = tileOf(...at);
  for (let tx = cx - 2; tx <= cx + 2; tx++) {
    for (let tz = cz - 2; tz <= cz + 2; tz++) if (store.tile(tileKey(tx, tz))) signs.addTile(tileKey(tx, tz), store.tile(tileKey(tx, tz)));
  }
  signs.update(at[0], at[1], 0);
  return signs;
}
const placeOf = (j) => {
  const { n } = read('public/data/roads.graph.json'), c = read('public/data/traffic.json').j[j];
  return [n[4 * c.n[0]] / 10, n[4 * c.n[0] + 1] / 10];
};

test('the whole of the densest crossing of the town is within 10,000 triangles', (t) => {
  const traffic = read('public/data/traffic.json');
  const lit = traffic.j.flatMap((j, i) => (j.g ? [placeOf(i)] : []));
  const dense = lit.map((a) => [a, lit.filter((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < SIGNS.far).length]).sort((a, b) => b[1] - a[1])[0][0];
  // with no cap: what there really is within reach
  const all = town(dense, { cap: Infinity });
  assert.ok(all.items().some((it) => it.kind === 'signal'));
  assert.ok(all.shownTriangles() > 1000 && all.shownTriangles() <= 10_000, `${all.shownTriangles()}`);
  t.diagnostic(`${all.shownTriangles()} triangles`);
  assert.equal(SIGNS.triangles, 10_000);
});

test('where the cap bites, what is nearest is what is kept', () => {
  const signs = town(placeOf(360), { cap: 700 }), [x, z] = placeOf(360);
  assert.ok(signs.shownTriangles() <= 700);
  const away = (it) => Math.hypot(it.x - x, it.z - z);
  const drawn = signs.items().filter((it) => signs.lampsOf(it).length).map(away);
  const left = signs.items().filter((it) => it.lamps.length && !signs.lampsOf(it).length && away(it) < SIGNS.far).map(away);
  assert.ok(drawn.length && left.length, `${drawn.length} drawn, ${left.length} left out`);
  assert.ok(Math.max(...drawn) <= Math.min(...left));
});

// the arm of a signal, from its pole to its furthest head
const armOf = (it) => {
  const far = it.heads.reduce((a, h) => (Math.hypot(h.x - it.x, h.z - it.z) > Math.hypot(a.x - it.x, a.z - it.z) ? h : a));
  return [[it.x, it.z], [far.x, far.z]];
};
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const cross = ([a, b], [c, d]) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

test('the poles of one crossing stand apart and their arms do not cross', () => {
  for (const j of [360, 599, 658]) {
    const items = town(placeOf(j)).items().filter((it) => it.kind === 'signal' && it.j === j);
    assert.ok(items.length >= 2, `${j}: ${items.length}`);
    items.forEach((a, i) => {
      for (const b of items.slice(i + 1)) {
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 3, `${j}: poles ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(1)} m apart`);
        assert.ok(!cross(armOf(a), armOf(b)), `${j}: the arms of ${a.edge} and ${b.edge} cross`);
      }
    });
  }
});
