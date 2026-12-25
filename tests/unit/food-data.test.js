// The shipped food list, against the shipped tiles.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadGround, clearAt, openAt, KINDS, AREAS } from '../../tools/lib/food.mjs';
import { pointInRings } from '../../src/shared/poly.js';
import { poorFooting } from '../../src/ui/places.js';
import { config } from '../../tools/lib/terrain.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const food = read('public/data/food.json');
let ground;
before(() => { ground = loadGround(food.spots.map((s) => [s[4], s[5]])); });

test('the date is a date and every row has its ten fields', () => {
  assert.equal(food.v, 1);
  assert.match(food.date, /^\d{4}-\d\d-\d\d$/);
  assert.ok(!Number.isNaN(Date.parse(food.date)));
  assert.ok(food.spots.length >= 120, `${food.spots.length} places`);
  for (const s of food.spots) {
    assert.equal(s.length, 10, s[0]);
    assert.ok(s[0] && KINDS.includes(s[1]) && AREAS.includes(s[2]) && typeof s[3] === 'string' && typeof s[9] === 'string', s[0]);
    assert.ok(s.slice(4, 9).every(Number.isFinite), s[0]);
  }
});

test('every arrival is clear of walls, water, outlines and trunks', () => {
  const bad = food.spots.filter((s) => !clearAt(ground, s[6], s[7])).map((s) => `${s[0]} at ${s[6]}, ${s[7]}`);
  assert.deepEqual(bad, []);
});

test('no arrival stands in a carriageway or at a kerb', () => {
  const bad = food.spots.filter((s) => poorFooting(ground.store, s[6], s[7])).map((s) => `${s[0]} at ${s[6]}, ${s[7]}`);
  assert.deepEqual(bad, []);
});

test('no arrival on plain ground', () => {
  for (const s of food.spots) assert.equal(config.plainGround.some((ring) => pointInRings([ring], s[6], s[7])), false, s[0]);
});

test('no closed id is present', () => {
  // the file has no ids, so a closed place is looked for by its name
  const names = new Set(food.spots.map((s) => s[0]));
  for (const c of read('tools/food-overrides.json').closed) assert.equal(names.has(c.name), false, c.name);
});

test('4 m behind every arrival is outside outlines, water and trunks', () => {
  // the view looks along (sin yaw, -cos yaw), and the camera sits the other way
  const bad = food.spots.filter((s) => !openAt(ground, s[6] - Math.sin(s[8]) * 4, s[7] + Math.cos(s[8]) * 4)).map((s) => s[0]);
  assert.deepEqual(bad, []);
});
