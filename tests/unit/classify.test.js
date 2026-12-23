import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildingHeight, pathKind, areaKind, metres, keepsPlain } from '../../tools/lib/classify.mjs';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('building height rules', () => {
  assert.deepEqual(buildingHeight({ height: '20.7' }, 100), { h: 20.7, source: 'tag' });
  const lv = buildingHeight({ 'building:levels': '3' }, 100);
  near(lv.h, 12.3);
  assert.equal(lv.source, 'levels');
  assert.deepEqual(buildingHeight({ 'building:levels': '0' }, 100), { h: 2.6, source: 'levels' });
  assert.deepEqual(buildingHeight({ building: 'shed' }, 100), { h: 3.5, source: 'kind' });
  assert.deepEqual(buildingHeight({ building: 'house' }, 100), { h: 7, source: 'kind' });
  const ar = buildingHeight({}, 2500);
  near(ar.h, 17.33);
  assert.equal(ar.source, 'area');
  assert.deepEqual(buildingHeight({ height: '20.7' }, 100, 42), { h: 42, source: 'override' });
  assert.equal(buildingHeight({ height: '500' }, 100).h, 65);
  assert.equal(buildingHeight({ height: '1' }, 100).source, 'area'); // a height of 1 or less is not trusted
  assert.equal(buildingHeight({}, 1e9).h, 19);
  assert.equal(buildingHeight({ height: '0.5', 'building:levels': '2' }, 100).source, 'levels');
});

test('path kinds and widths', () => {
  assert.deepEqual(pathKind({ highway: 'tertiary' }), { k: 'road', w: 8 });
  assert.deepEqual(pathKind({ highway: 'footway' }), { k: 'walk', w: 2 });
  assert.deepEqual(pathKind({ highway: 'steps' }), { k: 'steps', w: 2 });
  assert.deepEqual(pathKind({ highway: 'pedestrian' }), { k: 'mall', w: 5 });
  assert.equal(pathKind({ highway: 'footway', footway: 'crossing' }), null);
  assert.equal(pathKind({ highway: 'service', width: '3' }).w, 3);
  near(pathKind({ highway: 'tertiary', lanes: '1' }).w, 3.3);
  assert.equal(pathKind({ highway: 'proposed' }), null);
  assert.deepEqual(pathKind({ waterway: 'stream' }), { k: 'stream', w: 2 });
  assert.deepEqual(pathKind({ highway: 'primary_link' }), { k: 'road', w: 12 });
  assert.deepEqual(pathKind({ highway: 'cycleway' }), { k: 'walk', w: 2.5 });
  assert.deepEqual(pathKind({ highway: 'track' }), { k: 'walk', w: 1.8 });
});

test('area kinds', () => {
  assert.equal(areaKind({ landuse: 'grass' }), 'grass');
  assert.equal(areaKind({ leisure: 'park' }), 'grass');
  assert.equal(areaKind({ natural: 'wood' }), 'wood');
  assert.equal(areaKind({ landuse: 'forest' }), 'wood');
  assert.equal(areaKind({ natural: 'water' }), 'water');
  assert.equal(areaKind({ landuse: 'basin' }), 'water');
  assert.equal(areaKind({ leisure: 'pitch' }), 'pitch');
  assert.equal(areaKind({ amenity: 'parking' }), 'parking');
  assert.equal(areaKind({ highway: 'pedestrian', area: 'yes' }), 'paving');
  assert.equal(areaKind({ highway: 'pedestrian' }), null);
  assert.equal(areaKind({ building: 'yes' }), null);
});

test('skipBuilding', async () => {
  const { skipBuilding } = await import('../../tools/lib/classify.mjs');
  assert.equal(skipBuilding({ building: 'roof' }), true);
  assert.equal(skipBuilding({ building: 'construction' }), true);
  assert.equal(skipBuilding({ building: 'bridge' }), true);
  assert.equal(skipBuilding({ building: 'yes', 'building:min_level': '1' }), true);
  assert.equal(skipBuilding({ building: 'yes', min_height: '3' }), true);
  assert.equal(skipBuilding({ 'building:part': 'bridge' }, true), true);
  assert.equal(skipBuilding({ building: 'yes', 'building:min_level': '0' }), false);
  assert.equal(skipBuilding({ building: 'university' }), false);
  assert.equal(skipBuilding({ 'building:part': 'yes' }, true), false);
});

test('an override may be { h, source }', async () => {
  const { buildingHeight } = await import('../../tools/lib/classify.mjs');
  assert.deepEqual(buildingHeight({ building: 'yes' }, 5000, { h: 23.1, source: 'https://example.org/' }), { h: 23.1, source: 'override' });
  assert.deepEqual(buildingHeight({ building: 'yes' }, 5000, 12), { h: 12, source: 'override' });
});

test('lengths: metres by default, feet and inches when they say so', () => {
  for (const [text, want] of [['8', 8], ['2,5', 2.5], ['3 m', 3], ['30 m', 30], ["16'4\"", 4.9784], ["16'0\"", 4.8768], ["24'4\"", 7.4168], ["47'", 14.3256], ['10 ft', 3.048], ['10 feet', 3.048], ['2.5;3', 2.5], ['16\u20324\u2033', 4.9784], ['16\u2019', 4.8768], ['10 FT', 3.048], ['16ft4in', 4.9784]]) {
    assert.ok(Math.abs(metres(text) - want) < 1e-9, `${text} gives ${metres(text)}`);
  }
  for (const text of [undefined, null, '', 'narrow']) assert.ok(Number.isNaN(metres(text)));
});

test('a road width in feet becomes metres', () => {
  assert.ok(Math.abs(pathKind({ highway: 'tertiary', width: "16'4\"" }).w - 4.9784) < 1e-9);
  assert.equal(pathKind({ highway: 'tertiary', width: 'narrow' }).w, 8);
});

test('only a path that lies wholly on plain ground is left out', () => {
  const lawn = [[0, 0, 10, 0, 10, 10, 0, 10]];
  assert.equal(keepsPlain([1, 1, 5, 5], lawn), true);
  assert.equal(keepsPlain([1, 1, 50, 50], lawn), false);
  assert.equal(keepsPlain([1, 1, 5, 5], undefined), false);
});
