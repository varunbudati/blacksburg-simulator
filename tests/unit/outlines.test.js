// The list of outlines that roofs are made for: it holds the tiles' own numbers, and its keys notice a changed outline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasRoof, outlineKey, outlineList, outlineRings } from '../../tools/lib/outlines.mjs';
import { config } from '../../tools/lib/terrain.mjs';
import { emitTiles } from '../../tools/lib/tiles.mjs';
import burruss from '../../src/landmarks/burruss-hall.js';
import warMemorial from '../../src/landmarks/war-memorial.js';

const building = (id, over = {}) => ({
  id, name: null, h: 7, source: 'area', y: 1.5, y0: 1, lv: null, k: 'house', area: 100, tx: -1, tz: 2, g: [],
  rings: [[-200.04, 520.06, -190.01, 520.06, -190.01, 530.12, -200.04, 530.12], [-198, 522, -198, 525, -195, 525, -195, 522]], ...over,
});
const model = (buildings) => ({ buildings, paths: [], areas: [], trees: [], originElevM: 620.99 });

test('an outline is the ring of the tile, moved to world decimetres', () => {
  const b = building('w1'), m = model([b]), rings = outlineRings(b);
  assert.deepEqual(rings[1], [-1980, 5220, -1980, 5250, -1950, 5250, -1950, 5220]);
  const [rec] = emitTiles(m).tiles.get('-1_2').b;
  assert.deepEqual(rec.r.map((r) => r.map((v, i) => v + (i % 2 ? 5120 : -2560))), rings);
});

test('the key changes with the outline and with nothing else', () => {
  const key = outlineKey(outlineRings(building('w1')));
  assert.match(key, /^[0-9a-f]{10}$/);
  assert.equal(outlineKey(outlineRings(building('w2', { h: 12, y: 9 }))), key);
  const moved = building('w1');
  moved.rings[0][0] += 0.1;
  assert.notEqual(outlineKey(outlineRings(moved)), key);
});

test('the list is sorted, names the ground grid, and leaves out what is drawn by hand', () => {
  const list = outlineList(model([building('w9'), building('r1074686'), building('r2417911_1'), building('w10', { h: 19, mapH: 8 })]));
  assert.deepEqual(list.buildings.map((b) => b.id), ['w10', 'w9']);
  assert.equal(list.buildings[0].h, 8, 'the height on the map, not the one a roof gave');
  assert.equal(list.ground.zero, 620.99);
  const { tx0, tx1 } = config.tileRange;
  assert.deepEqual([list.ground.minX, list.ground.width], [tx0 * 256, ((tx1 - tx0 + 1) * 256) / list.ground.step + 1]);
});

test('every building that a landmark replaces is left out', () => {
  for (const id of [...burruss.osmIds, ...warMemorial.osmIds]) assert.equal(hasRoof(id), false, id);
  assert.equal(hasRoof('w1'), true);
});
