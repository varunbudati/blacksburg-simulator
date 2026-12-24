// Classic is frozen: made-up records must give the same vertices, attributes and triangles as they did before the
// Realistic look was added. Each hash covers one building, so a failure names the shape that moved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildTileBuildings } from '../../src/world/buildings.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { HAND } from './hand-roofs.js';

const sq = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s].map(v => v * 10); // decimetres
const hole = [50, 50, 50, 150, 150, 150, 150, 50];
const base = { h: 10, y: 3, y0: 2.5, k: 'yes' };
const roofed = (name, k = 'yes') => ({ id: `h_${name}`, k, y: 3, y0: 2.5, h: Math.max(...HAND[name].f.v.filter((_, i) => i % 3 === 2)) / 100, r: HAND[name].rings, f: HAND[name].f });

const MADE = {
  small: { ...base, id: 'w10', k: 'house', r: [sq(0, 0, 8)] },
  plain: { ...base, id: 'w11', r: [sq(0, 0, 20)] },
  courtyard: { ...base, id: 'w12', r: [sq(0, 0, 20), hole] },
  passage: { ...base, id: 'r13', lv: 3, r: [sq(0, 0, 20)], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] },
  stadium: { ...base, id: 'w14', k: 'stadium', r: [sq(0, 0, 30)] },
  gable: roofed('gable', 'house'),
  block: roofed('block'),
  court: roofed('court'),
  shed: roofed('shed'),
};

const EXPECTED = {
  small: '1e6a9a8df17e64f1081dec454d104de52a7298cd',
  plain: '981151675ce0fad9fb3ee5e5fa7003768a2476e1',
  courtyard: 'fb199b172424603619b27e01ade253aea25a146f',
  passage: '9dd247b4a19f6b373dc86c45f5a9c4c67fff09ac',
  stadium: '44dfc74b15d0c81b2609f1980528d77e23a280fa',
  gable: '246842416f5658466a9758d8e7a2ce62cb9da94e',
  block: '9cf2176ccae33c7dc4655f18a9ca1d84b6fdd514',
  court: 'bc25c60b934bc68d2a45fdb6f332601d3c9ce5cc',
  shed: '783d732ed9dc6d0009fa2df74b50d982630ce9f3',
};

function digest(record) {
  const json = { v: 1, b: [record], p: [], a: [], t: [] };
  const records = decodeBuildings(json, 0, 0, (x, z) => 2.5 + 0.02 * x);
  const g = buildTileBuildings({ json, records }).geometry, h = createHash('sha1');
  const add = (name, array) => h.update(`${name}:${Array.from(array, v => Math.round(v * 1000) || 0).join(',')};`);
  for (const name of ['position', 'normal', 'color', 'aFac', 'aStyle']) add(name, g.attributes[name].array);
  add('index', g.index.array);
  assert.deepEqual(Object.keys(g.attributes).sort(), ['aFac', 'aStyle', 'color', 'normal', 'position']);
  return h.digest('hex');
}

test('Classic draws the same triangles as before the Realistic look', () => {
  const got = Object.fromEntries(Object.entries(MADE).map(([name, record]) => [name, digest(record)]));
  assert.deepEqual(got, EXPECTED);
});
