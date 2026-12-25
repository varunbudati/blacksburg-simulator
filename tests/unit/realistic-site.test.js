import { test } from 'node:test';
import assert from 'node:assert/strict';
import { surroundings, frontOf } from '../../src/realistic/site.js';
import { encodeRoads, decodeRoads, roadSurface } from '../../src/shared/road.js';
import { handRoads } from './hand-roads.js';

const flat = () => 0;
// A 10 m by 8 m house with its north-west corner at (x, z). The outline goes clockwise on a north-up map.
const house = (x = 0, z = 0, extra = {}) => ({
  id: 'w1', rings: [[x, z, x + 10, z, x + 10, z + 8, x, z + 8]], gaps: [], base: 0, foot: -0.6, top: 5, roof: null, ...extra,
});
const road = (pts, w = 6) => ({ pts, w });
const near = (roads = [], records = []) => ({ roads, records });
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} is not ${b}`);

test('the door faces the road', () => {
  const south = frontOf(house(), near([road([-20, 20, 30, 20])]), flat);
  assert.deepEqual([south.x, south.z, south.nx, south.nz, south.len], [5, 8, 0, 1, 10]);
  assert.deepEqual([south.a, south.b], [[10, 8], [0, 8]]);
  close(south.room, 12 - 3 - 0.5, 'room');
  const west = frontOf(house(), near([road([-9, -20, -9, 30])]), flat);
  assert.deepEqual([west.x, west.z, west.nx, west.nz], [0, 4, -1, 0]);
  close(west.room, 9 - 3 - 0.5, 'room');
});

test('without a road the longest wall is the front, with room for a porch', () => {
  const f = frontOf(house(), near(), flat);
  assert.equal(f.len, 10);
  assert.equal(f.room, 6);
  assert.equal(frontOf(house(), near([road([-20, 90, 30, 90])]), flat).room, 6, 'a road further than 40 m does not count');
});

test('the ground is taken 0.3 m out from the door', () => {
  const f = frontOf(house(), near([road([-20, 20, 30, 20])]), (x, z) => z);
  close(f.ground, 8.3, 'ground');
});

test('a road that runs at an angle leaves only the room that the whole wall has', () => {
  // 12 m from the middle of the south wall, but much nearer its western end
  const f = frontOf(house(), near([road([-20, 10, 30, 30])]), flat);
  assert.equal(f.nz, 1);
  close(f.room, 8.6 - 3.5, `room`); // the road is 11 m from the middle of the wall, 8.6 m past its end
});

test('no door on a wall against a neighbour or in a passage', () => {
  const roads = [road([-20, 20, 30, 20])];
  const neighbour = { id: 'w2', rings: [[0, 8.2, 10, 8.2, 10, 14, 0, 14]] };
  const own = { id: 'w1', rings: house().rings };
  const f = frontOf(house(), near(roads, [own, neighbour]), flat);
  assert.notEqual(f.nz, 1);
  assert.ok([f, ...f.others].every((o) => o.nz !== 1), 'the wall against the neighbour is not a fallback either');

  const passage = house(0, 0, { gaps: [{ ax: 5, az: -1, bx: 5, bz: 9, w: 3, c: 3 }] });
  const p = frontOf(passage, near(roads), flat);
  assert.ok([p, ...p.others].every((o) => o.nz === 0), 'both walls the passage runs through are left out');
});

test('a building with no wall to spare has no front', () => {
  assert.equal(frontOf({ id: 'w9', rings: [[0, 0, 2, 0, 2, 2, 0, 2]], gaps: [] }, near(), flat), null);
});

test('a neighbour or road across a tile edge counts', () => {
  // the house is at the east edge of tile (0, 0); the road and the neighbour are in tile (1, 0)
  const tiles = [
    { tx: 0, tz: 0, json: { b: [{ id: 'w1', r: [[2400, 0, 2540, 0, 2540, 80, 2400, 80]] }], p: [] } },
    { tx: 1, tz: 0, json: { b: [{ id: 'w2', r: [[20, 0, 80, 0, 80, 80, 20, 80]] }], p: [{ k: 'walk', w: 2, pts: [0, 0, 10, 10] }, { k: 'road', w: 6, pts: [150, -100, 150, 200] }] } },
    { tx: 5, tz: 0, json: { b: [{ id: 'w3', r: [[0, 0, 10, 0, 10, 10]] }], p: [] } },
  ];
  const around = surroundings(tiles);
  const got = around(0, 0);
  assert.deepEqual(got.records.map((r) => r.id).sort(), ['w1', 'w2']);
  assert.deepEqual(got.records.find((r) => r.id === 'w2').rings, [[258, 0, 264, 0, 264, 8, 258, 8]]);
  assert.deepEqual(got.roads, [{ pts: [271, -10, 271, 20], w: 6 }]);
  assert.equal(around(0, 0), got, 'worked out once');

  const rec = { id: 'w1', rings: [[240, 0, 254, 0, 254, 8, 240, 8]], gaps: [] };
  const f = frontOf(rec, got, flat);
  assert.notDeepEqual([f.nx, f.nz], [-1, 0]);
  // the east wall faces the road but the point before it is clear of the neighbour, 4 m on
  assert.deepEqual([f.nx, f.nz], [1, 0]);
  close(f.room, 17 - 3 - 0.5, 'room');
});

test('a door faces a road from the record', () => {
  // the made-up straight road runs west to east along z = 0; the house stands north of it
  const r = encodeRoads(handRoads('straight'), 0, -1);
  const json = { b: [{ id: 'w1', r: [[100, 2400, 200, 2400, 200, 2480, 100, 2480]] }], p: [], r };
  const around = surroundings([{ tx: 0, tz: -1, json }])(0, -1);
  assert.ok(around.roads.length > 0);
  const f = frontOf(house(10, -16, { id: 'w1' }), around, flat);
  assert.deepEqual([f.nx, f.nz, f.road], [0, 1, true]);
});

test('paving is the walk, or the ground where there is none', () => {
  // the made-up road with a walk beside it runs west to east along z = 0
  const decoded = handRoads('walk');
  const r = encodeRoads(decoded, 0, -1);
  const surface = roadSurface(decodeRoads(r, 0, -1));
  const near = surroundings([{ tx: 0, tz: -1, json: { b: [], p: [], r } }])(0, -1);
  let walks = 0;
  for (let z = -20; z <= 20; z += 0.25) {
    for (let x = 10; x <= 40; x += 5) {
      const hit = surface.at(x, z, 1.5);
      const walk = hit?.kind === 'walk' || hit?.kind === 'junction';
      if (walk) walks++;
      close(near.paving(x, z, 0), walk ? hit.h : 0, `at ${x}, ${z}`);
    }
  }
  assert.ok(walks > 10, `${walks} points on a walk`);
  close(near.paving(0, -200, 3.25), 3.25, 'far from any road');
});

test('the road surface already made for a tile is the one its walks are read from', () => {
  const around = surroundings([{ tx: 0, tz: 0, json: { b: [], p: [], a: [], t: [] } }]);
  const tile = around(0, 0);
  tile.use({ at: () => ({ h: 1, kind: 'walk' }) });
  assert.equal(tile.paving(50, 50, 0), 1);
});
