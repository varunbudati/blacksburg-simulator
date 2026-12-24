import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { U, FOG, fogBaseFor, updateFogBase, setFogBase } from '../../src/world/look.js';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';

const data = new URL('../../public/data/', import.meta.url);
const bytes = readFileSync(new URL('far.bin', data));
const store = makeStore(JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8')),
  readPack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));

test('the fog base is 0 on campus heights', () => {
  const { toWorld } = makeProjector(config);
  // town places stand higher or lower, and take a base of their own
  for (const place of PLACES.filter(p => p.area === 'campus')) assert.equal(fogBaseFor(store.farHeightAt(...toWorld(place.lat, place.lon))), 0, place.id);
  assert.equal(fogBaseFor(store.farHeightAt(0, 0)), 0);
});

test('the fog base follows ground more than 30 m above or below the origin', () => {
  assert.deepEqual([-30, 0, 30].map(fogBaseFor), [0, 0, 0]);
  assert.equal(fogBaseFor(80), 50);
  assert.equal(fogBaseFor(-45), -15);
});

test('the fog base eases over about 2 s, and is set at once after a jump', () => {
  setFogBase(0);
  updateFogBase(80, 1 / 60);
  assert.ok(U.uFogBase.value > 0 && U.uFogBase.value < 5, `${U.uFogBase.value}`);
  for (let i = 0; i < 119; i++) updateFogBase(80, 1 / 60);
  assert.ok(U.uFogBase.value > 45 && U.uFogBase.value <= 50, `${U.uFogBase.value}`);
  setFogBase(-90);
  assert.equal(U.uFogBase.value, -60);
  setFogBase(0);
});

// The shader's own arithmetic, run here: how much of the haze covers a point `d` metres off, seen from the height
// `cameraY` at the height `y`, with the fog base at `base`.
const amount = new Function('cameraY', 'y', 'base', 'd', 'uFog', `
  const { exp, min, max, abs } = Math, cameraPosition = { y: cameraY }, wp = { y }, uFogBase = base, k = uFog.z;
  ${FOG.slice(FOG.indexOf('float fd ='), FOG.indexOf('col = mix(col')).replace(/\bfloat /g, 'let ')}
  return f;`);
const haze = { x: 0.0007, y: 0.00012, z: 0.025, w: 0.85 };

test('haze looks the same on high and low ground once the base has followed', () => {
  for (const [from, to, d] of [[2, 0, 300], [2, 40, 500], [30, -8, 900]]) {
    const flat = amount(from, to, 0, d, haze);
    assert.ok(flat > 0 && flat < haze.w, `${flat}`);
    for (const ground of [-60, 80]) assert.ok(Math.abs(amount(from + ground, to + ground, ground, d, haze) - flat) < 1e-9, `${from} ${to} at ${ground} m`);
  }
});

test('the haze grows no thicker further than 10 m under the base', () => {
  assert.ok(amount(-10, -10, 0, 500, haze) > amount(20, 20, 0, 500, haze), 'thicker low down');
  for (const y of [-11, -60, -500]) assert.equal(amount(y, y, 0, 500, haze), amount(-10, -10, 0, 500, haze), `${y}`);
});
