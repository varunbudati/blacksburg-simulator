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

test('a blocked place: the arrival is on the way to the origin, 6 m past the first open point, facing back', () => {
  const blocked = (x, z) => Math.abs(x - 100) <= 10 && Math.abs(z) <= 10;
  const a = arrivalPoint(at(100, 0), projector, blocked);
  const d = Math.hypot(a.x - 100, a.z);
  assert.ok(d >= 16 && d <= 16.75, `${d} m from the place`);
  assert.ok(a.x < 100 && Math.abs(a.z) < 0.01, `on the line toward the origin: ${a.x},${a.z}`);
  assert.ok(Math.abs(a.yaw - Math.PI / 2) < 0.001, `faces east, at the place: ${a.yaw}`);
});

test('an open place is its own arrival point, facing north', () => {
  const a = arrivalPoint(at(100, -40), projector, () => false);
  assert.ok(Math.abs(a.x - 100) < 0.001 && Math.abs(a.z + 40) < 0.001);
  assert.equal(a.yaw, 0);
});

test('if the point 6 m further is blocked too, it goes on to open ground', () => {
  const blocked = x => (x >= 90 && x <= 110) || (x >= 82 && x <= 86);
  const a = arrivalPoint(at(100, 0), projector, blocked);
  assert.ok(!blocked(a.x) && a.x < 82, `${a.x}`);
});

test('the search ends even when everything is blocked', () => {
  const a = arrivalPoint(at(100, 0), projector, () => true);
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z));
});
