// The shipped food list, against the shipped tiles.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadGround, clearAt, openAt, KINDS, SHOP_KINDS, AREAS } from '../../tools/lib/food.mjs';
import { PLACES } from '../../src/ui/places.js';
import { pointInRings } from '../../src/shared/poly.js';
import { poorFooting } from '../../src/ui/places.js';
import { config } from '../../tools/lib/terrain.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const food = read('public/data/food.json');
const all = [...food.spots, ...food.shops];
const overrides = read('tools/food-overrides.json');
let ground;
before(() => { ground = loadGround(all.map((s) => [s[4], s[5]])); });

test('every shop has its ten fields, one of the shop kinds and an area', () => {
  assert.ok(food.shops.length >= 20, `${food.shops.length} shops`);
  for (const s of food.shops) {
    assert.equal(s.length, 10, s[0]);
    assert.ok(s[0] && SHOP_KINDS.includes(s[1]) && AREAS.includes(s[2]) && typeof s[3] === 'string' && typeof s[9] === 'string', s[0]);
    assert.ok(s.slice(4, 9).every(Number.isFinite), s[0]);
  }
});

test('the breweries are places to eat and drink', () => {
  assert.ok(food.spots.some((s) => s[1] === 'brewery'));
});

test('no shop is listed twice, with the food or on the map screen already', () => {
  const named = (s) => s[0].trim().toLowerCase();
  const twice = food.shops.filter((s, i) => [...food.spots, ...food.shops.slice(0, i)].some((o) => named(o) === named(s) && Math.hypot(o[4] - s[4], o[5] - s[5]) <= 25));
  assert.deepEqual(twice.map((s) => s[0]), []);
  const known = new Set(PLACES.map((p) => p.name.toLowerCase()));
  assert.deepEqual(food.shops.filter((s) => known.has(named(s))).map((s) => s[0]), []);
});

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
  const bad = all.filter((s) => !clearAt(ground, s[6], s[7])).map((s) => `${s[0]} at ${s[6]}, ${s[7]}`);
  assert.deepEqual(bad, []);
});

test('no arrival stands in a carriageway or at a kerb', () => {
  const bad = all.filter((s) => poorFooting(ground.store, s[6], s[7])).map((s) => `${s[0]} at ${s[6]}, ${s[7]}`);
  assert.deepEqual(bad, []);
});

test('no place and no arrival on plain ground', () => {
  const plain = (x, z) => config.plainGround.some((ring) => pointInRings([ring], x, z));
  for (const s of all) assert.equal(plain(s[4], s[5]) || plain(s[6], s[7]), false, s[0]);
});

test('nothing the overrides leave out is listed', () => {
  // the file has no ids, so a place is looked for by its name
  const names = new Set(all.map((s) => s[0]));
  for (const c of [overrides.closed, overrides.chain, overrides.unseen].flat()) {
    assert.ok(c.id && c.name && c.source, c.id);
    // one that moved is still listed, once, at its new address
    if (c.moved) assert.equal(all.filter((s) => s[0] === c.name).length, 1, c.name);
    else assert.equal(names.has(c.name), false, c.name);
  }
});

test('4 m behind every arrival is outside outlines, water and trunks', () => {
  // the view looks along (sin yaw, -cos yaw), and the camera sits the other way
  const bad = all.filter((s) => !openAt(ground, s[6] - Math.sin(s[8]) * 4, s[7] + Math.cos(s[8]) * 4)).map((s) => s[0]);
  assert.deepEqual(bad, []);
});
