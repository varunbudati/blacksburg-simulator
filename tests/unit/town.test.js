// The town's building heights are matched to the map's outlines by where they stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeProjector } from '../../src/shared/geo.js';
import { matchTown } from '../../tools/lib/town.mjs';
import { outlineList } from '../../tools/lib/outlines.mjs';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const { toLatLon } = makeProjector(config);
const sq = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const record = (id, ...rings) => ({ id, rings });
// a town polygon as the service sends it, [lon, lat], from world metres
const town = (ring, height_ft, date = '2001-05-01') => ({
  attributes: { OBJECTID: 1, height_ft, CO_DATE: date === null ? null : Date.parse(`${date}T05:00:00Z`) },
  geometry: { rings: [Array.from({ length: ring.length / 2 + 1 }, (_, i) => toLatLon(ring[(2 * i) % ring.length], ring[(2 * i + 1) % ring.length]).reverse())] },
});

test('a house and the shed beside it each take their own height', () => {
  const records = [record('w1', sq(0, 0, 12, 10)), record('w2', sq(13, 0, 17, 4))];
  const features = [town(sq(0.5, 0.5, 11.5, 9.5), 24), town(sq(13.2, 0.2, 16.8, 3.8), 9)];
  assert.deepEqual(matchTown(records, features), { w1: [24, 0], w2: [9, 0] });
  // without a polygon of its own the shed takes nothing: the house's does not reach it
  assert.deepEqual(matchTown(records, features.slice(0, 1)), { w1: [24, 0] });
});

test('a shed or garage does not take the height of a house more than twice its size under one polygon', () => {
  const of = (id, k, ring) => ({ ...record(id, ring), k });
  const house = of('w1', 'house', sq(0, 0, 16, 10));
  const both = town(sq(-1, -1, 25, 11), 28);
  for (const k of ['shed', 'garage', 'garages', 'carport']) {
    assert.deepEqual(matchTown([house, of('w2', k, sq(17, 0, 24, 7))], [both]), { w1: [28, 0] }, k);
  }
  // a garage nearly as large as the house, another kind of building and a garage alone all take it
  assert.deepEqual(matchTown([of('w1', 'house', sq(0, 0, 10, 10)), of('w2', 'garage', sq(17, 0, 24, 9))], [both]).w2, [28, 0]);
  assert.deepEqual(matchTown([house, of('w2', 'house', sq(17, 0, 24, 7))], [both]).w2, [28, 0]);
  assert.deepEqual(matchTown([of('w2', 'garage', sq(17, 0, 24, 7))], [both]), { w2: [28, 0] });
});

test('a polygon matches when either holds the other\'s middle, and the nearest wins', () => {
  const records = [record('w1', sq(0, 0, 40, 40))];
  const small = town(sq(2, 2, 8, 8), 10), middle = town(sq(15, 15, 27, 27), 30);
  assert.deepEqual(matchTown(records, [small, middle]), { w1: [30, 0] });
  assert.deepEqual(matchTown(records, [town(sq(-40, -40, 60, 60), 50)]), { w1: [50, 0] });
  assert.deepEqual(matchTown(records, [town(sq(100, 100, 110, 110), 50)]), {});
});

test('a building certified after the scan is marked new', () => {
  const records = [record('w1', sq(0, 0, 10, 10))];
  const of = (date) => matchTown(records, [town(sq(0, 0, 10, 10), 21, date)]).w1;
  assert.deepEqual(of('2018-01-07'), [21, 0]);
  assert.deepEqual(of('2018-01-08'), [21, 1]);
  assert.deepEqual(of('1900-01-01'), [21, 0]);
  assert.deepEqual(of(null), [21, 0]);
});

test('a polygon without a height is ignored, and a building without a roof takes none', () => {
  const records = [record('w1', sq(0, 0, 10, 10))];
  for (const h of [0, -3, null]) assert.deepEqual(matchTown(records, [town(sq(0, 0, 10, 10), h)]), {}, `${h}`);
  assert.deepEqual(matchTown(records, [town(sq(0, 0, 10, 10), 0), town(sq(1, 1, 11, 11), 18)]), { w1: [18, 0] });
  const id = config.noRoof[0];
  assert.deepEqual(matchTown([record(id, sq(0, 0, 10, 10))], [town(sq(0, 0, 10, 10), 40)]), {});
});

test('the outline list says which buildings are new', () => {
  const b = (id, extra) => ({ id, rings: [sq(0, 0, 10, 10)], tx: 0, tz: 0, h: 6, source: 'town', y: 0, y0: 0, area: 100, k: 'house', name: null, lv: null, ...extra });
  const list = outlineList({ buildings: [b('w1', { new: true }), b('w2')], originElevM: 0 });
  assert.equal(list.buildings[0].new, true);
  assert.ok(!('new' in list.buildings[1]));
});

test('a polygon over most of a building matches it though neither holds the other\'s middle', () => {
  // two L shapes: each one's middle falls in the open corner
  const ell = (x, z) => [x, z, x + 40, z, x + 40, z + 8, x + 8, z + 8, x + 8, z + 40, x, z + 40];
  assert.deepEqual(matchTown([record('w1', ell(0, 0))], [town(ell(0.5, 0.5), 45)]), { w1: [45, 0] });
  // a polygon that only clips one arm is another building's
  assert.deepEqual(matchTown([record('w1', ell(0, 0))], [town(sq(30, 4, 60, 20), 45)]), {});
});
