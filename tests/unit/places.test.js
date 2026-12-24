import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACES, CAMPUS_BOUNDS, arrivalPoint, listedPlaces, standingSpot, viewPins, startView } from '../../src/ui/places.js';
import { roadSurface } from '../../src/shared/road.js';
import { handRoads } from './hand-roads.js';
import { makeProjector } from '../../src/shared/geo.js';
import { tileOf, tileKey } from '../../src/shared/tilegrid.js';
import { bakedKeys } from '../../tools/lib/area.mjs';

const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));
const at = (x, z) => { const [lat, lon] = projector.toLatLon(x, z); return { id: 'p', name: 'P', lat, lon }; };

const TOWN = ['downtown', 'market-square', 'library', 'smithfield', 'municipal-park', 'hethwood', 'research-center'];
const NINE = ['drillfield', 'burruss', 'war-memorial', 'newman', 'torgersen', 'squires', 'lane', 'cassell', 'duck-pond'];
const townWorld = { minX: -5632, maxX: 4352, minZ: -5888, maxZ: 5376 };
const ids = list => list.map(p => p.id);

test('nine campus places and seven in town, with unique ids', () => {
  assert.deepEqual(ids(PLACES), [...NINE, ...TOWN]);
  assert.deepEqual(ids(PLACES.filter(p => p.area === 'campus')), NINE);
  assert.deepEqual(ids(PLACES.filter(p => p.area === 'town')), TOWN);
  for (const p of PLACES) {
    const [x, z] = projector.toWorld(p.lat, p.lon);
    assert.ok(x > townWorld.minX && x < townWorld.maxX && z > townWorld.minZ && z < townWorld.maxZ, `${p.id} at ${x},${z}`);
    assert.ok(p.name.length > 0);
  }
});

test('each place stands in a baked tile', () => {
  const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
  const baked = new Set(bakedKeys(config));
  for (const p of PLACES) assert.ok(baked.has(tileKey(...tileOf(...projector.toWorld(p.lat, p.lon)))), p.id);
});

test('places outside the map are not listed', () => {
  assert.deepEqual(ids(listedPlaces(PLACES, projector, townWorld)), ids(PLACES));
  // Today's area holds the campus and the near end of town.
  assert.deepEqual(ids(listedPlaces(PLACES, projector, CAMPUS_BOUNDS)), [...NINE, 'downtown', 'market-square', 'library', 'smithfield']);
});

test('pins shown depend on the view', () => {
  const listed = listedPlaces(PLACES, projector, townWorld);
  const campus = viewPins(listed, 'campus', projector);
  assert.deepEqual(campus.map(p => p.place.id), [...NINE, 'downtown', 'market-square', 'library', 'smithfield']);
  assert.ok(campus.every(p => !p.label));
  const town = viewPins(listed, 'town', projector);
  assert.deepEqual(town.map(p => [p.place.id, p.label]), [['drillfield', 'Campus'], ['municipal-park', undefined], ['hethwood', undefined], ['research-center', undefined]]);
  assert.equal(startView(0, 0), 'campus');
  assert.equal(startView(-2283, 676), 'town');
  assert.equal(startView(0, -800), 'town');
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

test('an open place with a wall just behind it is walked away from, for the camera', () => {
  const a = arrivalPoint(at(100, 0), projector, (x, z) => z >= 0.4 && z <= 10);
  assert.ok(Math.hypot(a.x - 100, a.z) > 20, `${a.x},${a.z}`);
});

test('the search ends even when everything is blocked', () => {
  const a = arrivalPoint(at(100, 0), projector, () => true);
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z));
});

// ---- Where an arrival stands among roads: the made-up street along z = 0 with a raised walk south of it.
const roadStore = (name, blocked = () => false) => {
  const surface = roadSurface(handRoads(name));
  return { heightAt: () => -0.2, surfacesNear: () => [surface], inside: (x, z) => blocked(x, z), inOutline: () => false };
};
const hitAt = (store, p) => store.surfacesNear(p.x, p.z)[0].at(p.x, p.z);

test('an arrival spot in a car lane is moved off the road and clear of the kerb', () => {
  const store = roadStore('walk');
  const spot = standingSpot(store, { x: 10, z: 0, yaw: 0 });
  assert.notEqual(hitAt(store, spot)?.kind, 'road');
  assert.ok(Math.hypot(spot.x - 10, spot.z) < 12, `${spot.x} ${spot.z}`);
  const h = (x, z) => Math.max(store.heightAt(), store.surfacesNear()[0].heightAt(x, z));
  for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) assert.ok(Math.abs(h(spot.x + dx, spot.z + dz) - h(spot.x, spot.z)) <= 0.12);
  assert.equal(spot.yaw, 0);
});

test('an arrival spot under or on a deck is moved off it', () => {
  const store = roadStore('bridge');
  const spot = standingSpot(store, { x: 0, z: 0, yaw: 0 });
  assert.notEqual(hitAt(store, spot)?.kind, 'deck');
});

test('an arrival spot is not moved into a building', () => {
  const store = roadStore('straight', (x, z) => z > 0);
  const spot = standingSpot(store, { x: 0, z: 0, yaw: 0 });
  assert.ok(spot.z <= 0, `${spot.z}`);
});

test('an arrival spot away from roads is left where it is', () => {
  const at0 = { x: 5, z: 90, yaw: 1 };
  assert.equal(standingSpot(roadStore('walk'), at0), at0);
  const bare = { heightAt: () => 0, surfacesNear: () => [], inside: () => false, inOutline: () => false };
  assert.equal(standingSpot(bare, at0), at0);
});
