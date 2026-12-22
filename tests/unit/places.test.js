import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACES, arrivalPoint } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';

const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));
const at = (x, z) => { const [lat, lon] = projector.toLatLon(x, z); return { id: 'p', name: 'P', lat, lon }; };

test('nine places with unique ids, all inside the baked area', () => {
  assert.deepEqual(PLACES.map(p => p.id), ['drillfield', 'burruss', 'war-memorial', 'newman', 'torgersen', 'squires', 'lane', 'cassell', 'duck-pond']);
  assert.equal(new Set(PLACES.map(p => p.id)).size, 9);
  for (const p of PLACES) {
    const [x, z] = projector.toWorld(p.lat, p.lon);
    assert.ok(x > -1024 && x < 1024 && z > -768 && z < 1280, `${p.id} at ${x},${z}`);
    assert.ok(p.name.length > 0);
  }
});

const square = (x, z) => Math.abs(x - 100) <= 10 && Math.abs(z) <= 10;
const along = (a) => Math.hypot(a.x - 100, a.z);

test('a blocked place: the arrival is on the way to the origin, 30 m past the first open point, facing back', () => {
  const a = arrivalPoint(at(100, 0), projector, square);
  assert.ok(along(a) >= 40 && along(a) <= 40.75, `${along(a)} m from the place`);
  assert.ok(a.x < 100 && Math.abs(a.z) < 0.01, `on the line toward the origin: ${a.x},${a.z}`);
  assert.ok(Math.abs(a.yaw - Math.PI / 2) < 0.001, `faces east, at the place: ${a.yaw}`);
});

test('`back` on a place shortens the walk', () => {
  const a = arrivalPoint({ ...at(100, 0), back: 6 }, projector, square);
  assert.ok(along(a) >= 16 && along(a) <= 16.75, `${along(a)} m from the place`);
  assert.equal(PLACES.find(p => p.id === 'duck-pond').back, 6);
});

test('a second obstacle 15 m past the first: the arrival stops 5.5 m short of it', () => {
  const a = arrivalPoint(at(100, 0), projector, (x, z) => square(x, z) || (x <= 75 && x >= 60));
  assert.ok(a.x - 75 >= 5.5 && a.x - 75 <= 5.75, `${a.x - 75} m short`);
});

test('a slit of 3 m between two walls is passed over', () => {
  const a = arrivalPoint(at(100, 0), projector, (x, z) => square(x, z) || (x <= 87 && x >= 80));
  assert.ok(a.x < 80, `${a.x}`);
  assert.ok(along(a) >= 50 && along(a) <= 51, `30 m past the second wall: ${along(a)}`);
});

test('an open place is its own arrival point, facing north', () => {
  const a = arrivalPoint(at(100, -40), projector, () => false);
  assert.ok(Math.abs(a.x - 100) < 0.001 && Math.abs(a.z + 40) < 0.001);
  assert.equal(a.yaw, 0);
});

test('the search ends even when everything is blocked', () => {
  const a = arrivalPoint(at(100, 0), projector, () => true);
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z));
});
