// The shapes the Realistic look adds: doors, steps, porches, eaves, copings and chimneys. The dress is written out here,
// so these do not depend on the rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealBatch } from '../../src/realistic/batch.js';
import { hash } from '../../src/world/buildings.js';
import { addParts, overRoads } from '../../src/realistic/parts.js';
import { frontOf, surroundings } from '../../src/realistic/site.js';
import { addBuilding } from '../../src/world/buildings.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { roofHeightAt } from '../../src/shared/roofs.js';
import { pointInRing } from '../../src/shared/poly.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { HAND, V } from './hand-roofs.js';
import { shippedTiles } from './shipped.js';

const colour = (i) => [i / 20, 0.5, 1 - i / 20];
const DRESS = {
  wall: colour(1), roof: colour(2), flat: colour(3), trim: colour(4),
  wallLayer: 3, roofLayer: 7, flatLayer: 9, trimLayer: 4, windowType: 1, style: [2.9, 1, 2.7, 0], seed: 0.5,
  door: { type: 'house', col: colour(5), layer: 4 },
  glass: { col: colour(6), layer: 4 }, step: { col: colour(7), layer: 5 }, post: { col: colour(8), layer: 4 },
  porch: false, chimney: null, eave: 0, cornice: null,
};
const dress = (over = {}) => ({ ...DRESS, ...over });
const door = (type) => ({ type, col: DRESS.door.col, layer: 4 });
const chimney = { col: colour(9), layer: 1 };

const rect = (x, z, w, d) => [x * 10, z * 10, (x + w) * 10, z * 10, (x + w) * 10, (z + d) * 10, x * 10, (z + d) * 10];
const decode = (b) => decodeBuildings({ b: [b] }, 0, 0, () => b.y0 ?? b.y)[0];
// a 10 m by 8 m house with a flat top, h metres over a pad at 0
const box = (h = 6, over = {}) => decode({ id: 'w1', k: 'house', y: 0, y0: 0, h, r: [rect(0, 0, 10, 8)], ...over });
// the same with a ridge east to west, eaves at `eave` metres
const gabled = (eave = 4, over = {}) => decode({
  id: 'w2', k: 'house', y: 0, y0: 0, h: eave + 2, r: [rect(0, 0, 10, 8)],
  f: { v: V([0, 0, eave * 100], [100, 0, eave * 100], [100, 40, eave * 100 + 200], [0, 40, eave * 100 + 200], [100, 80, eave * 100], [0, 80, eave * 100]), f: [[0, 1, 2, 3], [3, 2, 4, 5]] },
  ...over,
});
const flat = () => 0;
const south = [{ pts: [-20, 20, 30, 20], w: 6 }]; // its edge is 12 - 3 = 9 m from the south wall

// Draws one building and its new shapes. `from` and `tris` mark where the new ones start.
function build(rec, d = dress(), { roads = south, records = [], plain = [], heightAt = flat, detail = 1 } = {}) {
  const B = new RealBatch(), own = structuredClone(d);
  addBuilding(B, rec, 0, () => { B.begin(own); return own; });
  const near = { roads, records: [{ id: rec.id, rings: rec.rings }, ...records] };
  const front = frontOf(rec, near, heightAt);
  const from = B.n, start = B.I.length;
  const placed = addParts(B, rec, own, front, { heightAt, records: near.records, plain, detail });
  return { B, from, start, door: placed, front, tris: (B.I.length - start) / 3, own };
}

const point = (B, i) => [B.P[3 * i], B.P[3 * i + 1], B.P[3 * i + 2]];
// the new vertices of one colour
const of = ({ B, from }, col) => {
  const out = [];
  for (let i = from; i < B.n; i++) if (col.every((v, k) => Math.abs(B.C[3 * i + k] - v) < 1e-9)) out.push(point(B, i));
  return out;
};
const span = (points, k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))];
const close = (a, b, what, within = 1e-6) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not ${b}`);

test('a door stands proud of the wall that faces the road', () => {
  const got = build(box());
  assert.deepEqual(got.door, { x: 5, z: 8, nx: 0, nz: 1, half: 0.575, low: 0, high: 2.1 + 0.14 });
  const leaf = of(got, DRESS.door.col);
  assert.deepEqual(span(leaf, 0).map((v) => +v.toFixed(3)), [4.525, 5.475]);
  assert.deepEqual(span(leaf, 1), [0, 2.1]);
  close(leaf[0][2], 8.06, 'the leaf is in front of the wall');
  close(span(of(got, DRESS.trim), 2)[1], 8.12, 'the casing stands 0.12 m out');
});

test('a hall, a shop and a garage get doors of their own size', () => {
  const size = (type) => { const leaf = of(build(box(), dress({ door: door(type) })), DRESS.door.col); return [span(leaf, 0), span(leaf, 1)].map(([a, b]) => +(b - a).toFixed(3)); };
  assert.deepEqual(size('hall'), [2, 2.6]);
  assert.deepEqual(size('shop'), [1.2, 2.4]);
  assert.deepEqual(size('garage'), [2.8, 2.2]);
  assert.ok(of(build(box(), dress({ door: door('shop') })), DRESS.glass.col).length > 0, 'a shop door has glass');
  assert.equal(of(build(box(), dress({ door: door('garage') })), DRESS.step.col).length, 0, 'no steps to a garage');
  const none = build(box(), dress({ door: null }));
  assert.equal(none.door, null);
  assert.equal(none.tris, 0);
});

test('steps reach the ground on a slope', () => {
  const slope = (x, z) => -(z - 8) * 0.25; // falls away from the south wall
  const got = build(box(6, { y: 0.6, y0: -1 }), dress(), { heightAt: slope });
  const stone = of(got, DRESS.step.col);
  const tops = [...new Set(stone.map((p) => +p[1].toFixed(3)))].sort((a, b) => b - a);
  const far = span(stone, 2)[1];
  close(span(stone, 2)[0], 8, 'from the wall');
  // the lowest tread is no more than one rise over the ground where it ends
  const treads = [...new Set(stone.map((p) => +p[2].toFixed(3)))].length - 1;
  close((far - 8) / 0.3, treads, 'treads of 0.3 m', 1e-3);
  let lowest = Infinity;
  for (const p of stone) if (Math.abs(p[2] - far) < 1e-6) lowest = Math.min(lowest, ...stone.filter((q) => Math.abs(q[2] - far) < 1e-6 && q[1] > slope(0, far)).map((q) => q[1]));
  assert.ok(lowest - slope(0, far) <= 0.175, `the last riser is ${lowest - slope(0, far)}`);
  for (const p of stone) assert.ok(p[1] > slope(p[0], p[2]) - 0.25 - 0.3 * 0.25 - 1e-6, 'sunk, not buried deep');
  // every block goes into the ground, so none hangs in the air
  for (let k = 0; k < treads; k++) assert.ok(stone.some((p) => Math.abs(p[2] - (8 + k * 0.3)) < 1e-6 && p[1] <= slope(0, p[2] + 0.3) - 0.25 + 1e-6), `tread ${k}`);
  assert.ok(tops.length > 2);
  close(tops[0], 0.6 - (tops[0] - tops[1]), 'the first tread is one rise under the door', 0.01);
});

test('a porch never passes the road edge', () => {
  const porch = dress({ porch: true, door: door('house') });
  for (const room of [1.6, 1.8, 2.1, 2.5, 4, 9]) {
    for (const ground of [flat, (x, z) => -(z - 8) * 0.2]) {
      const z = 8 + room + 3 + 0.5; // the road's centre, its edge 0.5 m beyond the room
      const got = build(box(6), porch, { roads: [{ pts: [-20, z, 30, z], w: 6 }], heightAt: ground });
      close(got.front.room, room, 'room', 1e-6);
      for (let i = got.from; i < got.B.n; i++) assert.ok(point(got.B, i)[2] <= 8 + room + 1e-6, `room ${room}: something at ${point(got.B, i)[2]}`);
      assert.ok(of(got, DRESS.post.col).length > 8, `room ${room}: a porch`);
      assert.ok(of(got, DRESS.roof).length > 0, `room ${room}: with a roof`);
    }
  }
});

test('a porch stands on a raised floor, its roof under the wall top, with posts clear of the steps', () => {
  const house = box(6, { r: [rect(0, 0, 8, 8)] });
  const got = build(house, dress({ porch: true }));
  close(span(of(got, DRESS.door.col), 1)[0], 0.45, 'the door is at porch floor height');
  const roof = of(got, DRESS.roof);
  close(span(roof, 1)[1], 0.45 + 2.75, 'roof at the wall');
  assert.deepEqual(span(roof, 0).map((v) => +v.toFixed(2)), [-0.2, 8.2]);
  // along a front of more than 9 m it is 4.5 m round the door
  assert.deepEqual(span(of(build(box(6), dress({ porch: true })), DRESS.roof), 0).map((v) => +v.toFixed(2)), [2.55, 7.45]);
  close(span(roof, 2)[1], 8 + 1.8 + 0.2, 'overhang');
  // nothing of the porch stands in the way up to the door
  const inWay = of(got, DRESS.post.col).filter((p) => Math.abs(p[0] - 4) < 0.69 && p[1] < 2 && p[2] > 8.2);
  assert.equal(inWay.length, 0);
  assert.ok(of(got, DRESS.step.col).some((p) => p[2] > 9.8), 'steps in front of the porch');
  const plainer = build(house, dress({ porch: true }), { detail: 0 });
  assert.ok(plainer.tris < got.tris / 2, `${plainer.tris} against ${got.tris}: no rails, two posts`);
});

test('a house whose porch does not fit gets steps and a hood', () => {
  const porch = dress({ porch: true });
  const narrow = build(box(6), porch, { roads: [{ pts: [-20, 12.5, 30, 12.5], w: 6 }] }); // room 1
  const low = build(box(2.9), porch);
  for (const got of [narrow, low]) {
    assert.ok(got.door);
    const hood = of(got, DRESS.roof);
    assert.ok(hood.length > 0, 'a hood');
    assert.ok(span(hood, 2)[1] <= 8.8 + 1e-6, 'of 0.8 m');
    assert.ok(span(hood, 1)[0] > span(of(got, DRESS.door.col), 1)[1], 'over the door');
    assert.ok(of(got, DRESS.step.col).length > 0, 'and a step');
  }
});

test('a low eave gives a shorter door or none', () => {
  const short = build(gabled(2.2));
  close(span(of(short, DRESS.door.col), 1)[1], 2.2 - 0.15, 'door top');
  assert.ok(span(of(short, DRESS.trim), 1)[1] <= 2.2, 'the frame stays under the wall top');
  // under 1.9 m the walls under the eaves have no door, but a gable is high enough in its middle
  const gable = build(gabled(2));
  assert.equal(Math.abs(gable.door.nx), 1);
  assert.equal(build(box(1.9)).door, null);
});

test('the next wall takes the door when the front one is too low', () => {
  // a shed roof: the south wall is 2 m high, the north wall 4 m
  const rec = decode({
    id: 'w4', k: 'house', y: 0, y0: 0, h: 4, r: [rect(0, 0, 10, 8)],
    f: { v: V([0, 0, 400], [100, 0, 400], [100, 80, 200], [0, 80, 200]), f: [[0, 1, 2, 3]] },
  });
  const got = build(rec);
  assert.deepEqual([got.door.nx, got.door.nz], [0, -1]);
});

test('eaves follow the slope', () => {
  const rec = gabled(4);
  const got = build(rec, dress({ door: null, eave: 0.35 }));
  const top = of(got, DRESS.roof);
  assert.deepEqual(span(top, 0).map((v) => +v.toFixed(3)), [-0.35, 10.35]);
  assert.deepEqual(span(top, 2).map((v) => +v.toFixed(3)), [-0.35, 8.35]);
  const lift = span(top, 1)[1] - 6;
  close(lift, hash(rec.id) * 0.05, 'as high as the roof itself is drawn');
  // the plane of each face, carried on: half a metre of rise for every metre toward the ridge
  for (const [x, y, z] of top) close(y - lift, 6 - Math.abs(z - 4) * 0.5, `at ${x}, ${z}`);
  assert.equal(roofHeightAt(rec.roof, 5, 4), 6);
  const under = of(got, DRESS.trim);
  assert.ok(span(under, 1)[0] < 4 - 0.35 * 0.5 - 0.1, 'a fascia and an underside below');
  assert.ok(build(rec, dress({ door: null, eave: 0.35 }), { detail: 0 }).tris < got.tris, 'no underside at detail 0');
});

test('a flat roof gets no eaves', () => {
  assert.equal(build(box(), dress({ door: null, eave: 0.35 })).tris, 0);
  const flatTop = decode({ id: 'w5', y: 0, y0: 0, h: 5, k: 'yes', r: HAND.court.rings, f: HAND.court.f });
  assert.equal(build(flatTop, dress({ door: null, eave: 0.35 })).tris, 0);
});

test('no eave reaches into a neighbour', () => {
  const next = { id: 'w9', rings: [[10.2, 0, 16, 0, 16, 8, 10.2, 8]] };
  const got = build(gabled(4), dress({ door: null, eave: 0.35 }), { records: [next] });
  assert.ok(span(of(got, DRESS.roof), 0)[1] <= 10 + 0.36);
  assert.ok(!of(got, DRESS.roof).some((p) => p[0] > 10.2 && p[2] > 1 && p[2] < 7), 'the gable end against it has none');
});

test('a chimney stands on the roof near its highest point', () => {
  const got = build(gabled(4), dress({ door: null, chimney }));
  const c = of(got, chimney.col);
  const [x0, x1] = span(c, 0), [z0, z1] = span(c, 2), [y0, y1] = span(c, 1);
  close(Math.max(x1 - x0, z1 - z0), 0.7, 'length');
  close(Math.min(x1 - x0, z1 - z0), 0.5, 'width');
  assert.ok(x0 >= 0 && x1 <= 10 && z0 >= 0 && z1 <= 8, 'inside the outline');
  close(y1, 6 + 0.9, 'top', 0.05);
  assert.ok(y0 < 6 - 0.3, 'foot in the roof');
});

test('coping sits on the drawn parapets only', () => {
  const coping = dress({ door: null, cornice: 'coping' });
  const hall = box(8, { r: [rect(0, 0, 20, 10)] });
  const got = build(hall, coping);
  assert.equal(got.B.parapetEdges.length, 4);
  assert.equal(got.tris, 4 * 6);
  const [e] = got.B.parapetEdges, trim = of(got, DRESS.trim);
  close(span(trim, 1)[0], e.y, 'its underside is on the parapet');
  close(span(trim, 1)[1], e.y + 0.18, 'height');
  // mitred: the corners stand 0.12 m out both ways
  for (const [x, z] of [[-0.12, -0.12], [20.12, -0.12], [20.12, 10.12], [-0.12, 10.12]]) assert.ok(trim.some((p) => Math.hypot(p[0] - x, p[2] - z) < 1e-6), `corner ${x}, ${z}`);
  assert.equal(build(box(8, { r: [rect(0, 0, 8, 8)] }), coping).tris, 0, 'too small for a parapet');
  assert.equal(build(gabled(8), coping).tris, 0, 'a pitched roof has none');
});

test('a bracket cornice has a band, and blocks on the front wall', () => {
  const bracket = dress({ door: door('shop'), cornice: 'bracket' });
  const shop = box(8, { r: [rect(0, 0, 40, 10)] });
  const full = build(shop, bracket), plain = build(shop, bracket, { detail: 0 });
  assert.equal(full.tris - plain.tris, 24 * 8, 'at most 24 blocks of four faces');
  const trim = of(full, DRESS.trim), y = full.B.parapetEdges[0].y;
  const low = trim.filter((p) => p[1] < y - 0.31);
  close(span(low.filter((p) => p[1] > y - 0.56), 1)[0], y - 0.55, 'blocks under the band');
  assert.ok(low.filter((p) => p[1] > 5).every((p) => p[2] >= 10 - 1e-6), 'on the south wall only');
  assert.ok(span(trim, 2)[1] > 10.29, 'the band stands 0.3 m out');
});

test('nothing is built on ground kept plain', () => {
  const lawn = [-20, 8.01, 30, 8.01, 30, 40, -20, 40]; // right up to the south wall
  const d = dress({ porch: true, door: door('house'), eave: 0.35, cornice: 'coping' });
  for (const rec of [box(6), gabled(4), box(8, { r: [rect(0, 0, 20, 8)] })]) {
    const got = build(rec, d, { plain: [lawn], heightAt: (x, z) => (z > 8 ? -0.6 : 0) });
    for (let i = got.from; i < got.B.n; i++) {
      const [x, , z] = point(got.B, i);
      assert.ok(!pointInRing(lawn, x, z), `${rec.id}: something at ${x}, ${z}`);
    }
  }
});

// The new triangles of a build, each with the normal it was given.
function each({ B, start }, check) {
  for (let i = start; i < B.I.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => point(B, B.I[i + k]));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const j = 3 * B.I[i];
    check(n, [B.N[j], B.N[j + 1], B.N[j + 2]]);
  }
}
const everything = dress({ porch: true, chimney, eave: 0.35, cornice: 'bracket' });

test('every triangle\'s winding matches its normal', () => {
  const recs = [box(6), gabled(4), box(8, { r: [rect(0, 0, 20, 10)] }), decode({ id: 'w6', y: 0, y0: 0, h: 6, k: 'yes', r: HAND.gable.rings, f: HAND.gable.f })];
  for (const rec of recs) {
    for (const type of ['house', 'hall', 'shop', 'garage']) {
      const got = build(rec, { ...everything, door: door(type) });
      each(got, (n, given) => {
        const L = Math.hypot(...n);
        assert.ok(L > 1e-9, `${rec.id} ${type}: a triangle without area`);
        const dot = (n[0] * given[0] + n[1] * given[1] + n[2] * given[2]) / L;
        assert.ok(dot > 0.9, `${rec.id} ${type}: ${dot} for ${given}`);
      });
    }
  }
});

test('the same building twice gives the same bytes', () => {
  for (const rec of [box(6), gabled(4)]) {
    const a = build(rec, everything), b = build(rec, everything);
    for (const k of ['P', 'N', 'C', 'F', 'S', 'M', 'I']) assert.deepEqual(a.B[k], b.B[k], k);
  }
});

test('no building adds more than its triangle limit', () => {
  const data = new URL('../../public/data/t/', import.meta.url);
  const tiles = shippedTiles().map((f) => {
    const [tx, tz] = parseKey(f.slice(0, -5));
    return { tx, tz, json: JSON.parse(readFileSync(new URL(f, data), 'utf8')) };
  });
  const around = surroundings(tiles);
  let worst = 0, buildings = 0, doors = 0;
  for (const { tx, tz, json } of tiles) {
    const near = around(tx, tz);
    for (const rec of decodeBuildings(json, tx, tz)) {
      for (const type of ['house', 'hall']) {
        const B = new RealBatch(), own = structuredClone({ ...everything, door: door(type) });
        addBuilding(B, rec, 0, () => { B.begin(own); return own; });
        const heightAt = () => rec.foot + 0.6; // the lowest ground, for the longest steps
        const start = B.I.length;
        const placed = addParts(B, rec, own, frontOf(rec, near, heightAt), { heightAt, records: near.records, plain: [], detail: 1 });
        const stretches = B.parapetEdges.length
          + (rec.roof?.loops ?? []).reduce((sum, l) => sum + l.face.filter((i) => !rec.roof.faces[i].flat).length, 0);
        const tris = (B.I.length - start) / 3;
        assert.ok(tris <= 500 + 12 * stretches, `${rec.id} ${type}: ${tris} triangles for ${stretches} stretches`);
        assert.ok(B.P.every(Number.isFinite), rec.id);
        worst = Math.max(worst, tris - 12 * stretches);
        if (type === 'house') { buildings++; if (placed) doors++; }
      }
    }
  }
  assert.ok(doors > buildings * 0.8, `${doors} doors on ${buildings} buildings`);
  console.log(`# ${doors} doors on ${buildings} buildings; at most ${worst} triangles besides the stretches`);
});

// -- where the door goes when the ground does not suit it -------------------------------------

// the floor is `up` metres over the ground, except where `near` says the ground comes up to it
const raised = (up, over = {}) => box(6, { y: up, y0: -1, h: 6, ...over });
const north = { pts: [-20, -12, 30, -12], w: 6 };
const doorFoot = (got) => span(of(got, DRESS.door.col), 1)[0];

test('a door with no room for a step goes on to the next wall', () => {
  // the road runs right against the south wall; the north one has room
  const got = build(raised(0.8), dress(), { roads: [{ pts: [-20, 11, 30, 11], w: 6 }, north] });
  assert.notEqual(got.door.nz, 1);
  assert.ok(of(got, DRESS.step.col).length > 0, 'with steps');
});

test('a door with no room for a step on any wall is lowered to the ground', () => {
  const next = [ // neighbours all round but the south, which has the road against it
    { id: 'n', rings: [[0, -8, 10, -8, 10, -0.2, 0, -0.2]] },
    { id: 'e', rings: [[10.2, 0, 16, 0, 16, 8, 10.2, 8]] },
    { id: 'w', rings: [[-6, 0, -0.2, 0, -0.2, 8, -6, 8]] },
  ];
  const got = build(raised(0.8), dress(), { roads: [{ pts: [-20, 11, 30, 11], w: 6 }], records: next });
  assert.equal(got.door.nz, 1);
  close(doorFoot(got), 0, 'on the ground');
});

test('a shop or hall door far above the ground stands at ground level instead', () => {
  for (const type of ['shop', 'hall']) {
    const got = build(raised(2), dress({ door: door(type) }));
    assert.equal(got.door.nz, 1);
    close(doorFoot(got), 0, `${type}: on the ground`);
    close(got.door.low, -2, `${type}: below the floor`);
    assert.equal(of(got, DRESS.step.col).length, 0, `${type}: no flight of steps`);
  }
  // under a metre it keeps its steps
  const low = build(raised(0.9), dress({ door: door('hall') }));
  close(doorFoot(low), 0.9, 'at the floor');
  // and a house keeps them at any height
  close(doorFoot(build(raised(2), dress())), 2, 'a house');
});

test('another wall on a road, level with the floor, takes such a door', () => {
  const rising = (x, z) => (z < 0 ? 1.8 : 0); // the ground behind is nearly at the floor
  const got = build(raised(2), dress({ door: door('hall') }), { roads: [south[0], north], heightAt: rising });
  assert.equal(got.door.nz, -1);
  close(doorFoot(got), 2, 'at the floor');
  // a wall that faces no road does not do
  assert.equal(build(raised(2), dress({ door: door('hall') }), { heightAt: rising }).door.nz, 1);
});

test('a shop door stands toward one end, beside a window', () => {
  const shop = dress({ door: door('shop'), windowType: 4, style: [3.6, 1, 2.4, 0] });
  for (const width of [5.5, 6, 7, 10, 24]) {
    const got = build(box(6, { r: [rect(0, 0, width, 8)] }), shop);
    const s = got.door.x - width / 2, count = Math.floor((width - 1) / 2.4);
    assert.ok(Math.abs(s) > 0.5, `${width} m: at ${s}`);
    assert.ok(got.door.x - got.door.half >= 0 && got.door.x + got.door.half <= width, `${width} m: inside the wall`);
    const beside = Array.from({ length: count }, (_, k) => (k + 0.5 - count / 2) * 2.4)
      .filter((mid) => Math.abs(mid - s) >= got.door.half + 0.95 + 0.05 + 0.15);
    assert.ok(beside.length >= 1, `${width} m: a window is left`);
  }
  // too narrow for both: the middle
  close(build(box(6, { r: [rect(0, 0, 4, 8)] }), shop).door.x, 2, 'the middle');
});

test('the door says how low and how high it reaches', () => {
  const got = build(box(6), dress({ door: door('hall') }));
  close(got.door.low, 0, 'low');
  close(got.door.high, 2.6 + 0.25, 'high');
  // with a hood it reaches up to the hood
  const hooded = build(box(2.9), dress({ porch: true }));
  close(hooded.door.high, span(of(hooded, DRESS.roof), 1)[1], 'the hood');
});

test('no porch whose roof or floor would cross a row of windows', () => {
  const porch = dress({ porch: true });
  // the ground rises to the door, so a porch roof would reach the row above
  const up = build(box(8), porch, { heightAt: () => 1.2 });
  assert.equal(of(up, DRESS.post.col).filter((p) => p[2] > 9).length, 0, 'the roof');
  // a high porch floor would cut the windows beside the door
  const high = build(raised(0, { h: 8 }), porch, { heightAt: () => 0.8 });
  assert.equal(of(high, DRESS.post.col).filter((p) => p[2] > 9).length, 0, 'the floor');
  assert.ok(of(build(box(8), porch), DRESS.post.col).some((p) => p[2] > 9), 'on level ground it stands');
});

test('a porch or hood stays under the eave', () => {
  const porch = dress({ porch: true, eave: 0.35 });
  for (const eaves of [2.9, 3, 3.1, 3.2, 3.3, 4]) {
    const got = build(gabled(eaves), porch, { heightAt: () => 0 });
    const roof = of(got, DRESS.roof).filter((p) => p[2] > 8 && p[2] < 10.5 && p[1] < eaves - 0.001);
    if (got.door.nz !== 1 || !roof.length) continue;
    const under = eaves - 0.14 - 0.5 * 0.35; // the bottom of the fascia in front of the wall
    for (const p of roof.filter((q) => q[2] < 8.3)) assert.ok(p[1] <= under + 1e-6, `eaves ${eaves}: ${p[1]} over ${under}`);
  }
});

test('no steps or hood reach into a neighbour', () => {
  const next = { id: 'w9', rings: [[0, 8.5, 10, 8.5, 10, 14, 0, 14]] };
  for (const [rec, d] of [[box(6, { y: 0.6, y0: -1 }), dress()], [box(2.9), dress({ porch: true })]]) {
    // only the neighbour across the south wall: frontOf would leave that wall out, so the front is given as it was
    const front = frontOf(rec, { roads: south, records: [] }, flat);
    const B = new RealBatch(), own = structuredClone(d);
    addBuilding(B, rec, 0, () => { B.begin(own); return own; });
    const from = B.n;
    addParts(B, rec, own, { ...front, others: [] }, { heightAt: flat, records: [next], plain: [], detail: 1 });
    for (let i = from; i < B.n; i++) assert.ok(point(B, i)[2] <= 8.5 + 1e-6, `something at ${point(B, i)[2]}`);
  }
});

test('a chimney stands wholly over the roof', () => {
  // a high gabled wing and, just west of where the chimney would stand, a much lower flat one
  const rec = decode({
    id: 'w8', k: 'house', y: 0, y0: 0, h: 8, r: [rect(0, 0, 10, 8)],
    f: { v: V([0, 0, 200], [60, 0, 200], [60, 80, 200], [0, 80, 200], [60, 0, 600], [100, 0, 600], [100, 40, 800], [60, 40, 800], [100, 80, 600], [60, 80, 600]), f: [[0, 1, 2, 3], [4, 5, 6, 7], [7, 6, 8, 9]] },
  });
  const got = build(rec, dress({ door: null, chimney }));
  const c = of(got, chimney.col);
  if (!c.length) return;
  const foot = Math.min(...c.map((p) => p[1]));
  for (const p of c) {
    const under = roofHeightAt(rec.roof, p[0] + Math.sign(5 - p[0]) * 1e-4, p[2] + Math.sign(4 - p[2]) * 1e-4);
    assert.ok(under !== null && foot <= under + 0.05, `over ${under} at ${p[0]}, ${p[2]}`);
  }
});

test('a porch comes down a little to stay under an eave or a window', () => {
  // two low floors: the sill of the upper windows is just under where the porch roof would be
  const two = box(5.2);
  const got = build(two, dress({ porch: true, style: [2.45, 1, 2.7, 0] }), { heightAt: () => 0 });
  const top = span(of(got, DRESS.roof), 1)[1];
  assert.ok(of(got, DRESS.post.col).some((p) => p[2] > 9), 'a porch');
  assert.ok(top <= 2.45 + 0.28 * 2.45 - 0.07 + 0.1 + 1e-6 && top < 0.45 + 2.75, `roof at ${top}`);
  // on ground that rises a little the floor stays under the windows beside the door
  const up = build(box(8), dress({ porch: true }), { heightAt: () => 0.45 });
  assert.ok(span(of(up, DRESS.door.col), 1)[0] <= 0.28 * 2.9 - 0.07 + 1e-6, 'the floor');
  assert.ok(of(up, DRESS.post.col).some((p) => p[2] > 9), 'a porch there too');
});

// Downtown the ground lies under the paving, so the door goes by the road where that is higher.
test('no door starts below the paving in front of it', () => {
  const paved = { heightAt: (x, z) => (z > 8 ? 0.35 : -Infinity) };
  const heightAt = overRoads(flat, paved, 0);
  assert.equal(heightAt(5, 9), 0.35);
  assert.equal(heightAt(5, 7), 0);
  const got = build(box(), dress({ door: door('shop') }), { heightAt });
  close(got.door.low, 0.35, 'the sill is on the paving');
  assert.equal(overRoads(flat, undefined, 0), flat, 'a tile without roads keeps its ground');
});

test('a bridge over a door is not the ground in front of it', () => {
  const deck = { heightAt: (x, z, maxY) => (maxY >= 5 ? 5 : -Infinity) };
  assert.equal(overRoads(flat, deck, 0)(5, 9), 0);
});
