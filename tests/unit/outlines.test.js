// The list of outlines that roofs are made for: it holds the tiles' own numbers, and its keys notice a changed outline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasRoof, outlineKey, outlineList, outlineRings } from '../../tools/lib/outlines.mjs';
import { config } from '../../tools/lib/terrain.mjs';
import { emitTiles } from '../../tools/lib/tiles.mjs';
import { recordTile, splitByOverride } from '../../tools/lib/world.mjs';
import { ringArea } from '../../src/shared/poly.js';
import burruss from '../../src/landmarks/burruss-hall.js';
import warMemorial from '../../src/landmarks/war-memorial.js';

const sq = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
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

// A hall (40 x 30) and the bridge that runs out of it through a link 4 m wide, as one outline; the hall has a courtyard.
const hallAndBridge = () => ({
  c: { id: 'r1', part: false, tags: { building: 'university', name: 'Hall', 'building:levels': '3' } },
  rings: [
    [0, 0, 40, 0, 40, 10, 44, 8, 70, 8, 70, 20, 44, 20, 40, 14, 40, 30, 0, 30],
    [10, 10, 10, 20, 20, 20, 20, 10],
  ],
});
const cut = { cut: [[40.2, 9.8], [39.9, 14.3]], part: 'r2', name: 'Bridge', source: 'made up' };

test('an override cuts an outline into two records at its two vertices', () => {
  const whole = hallAndBridge(), [hall, bridge] = splitByOverride(whole.c, whole.rings, cut);
  assert.deepEqual([hall.c.id, hall.c.tags.name, bridge.c.id, bridge.c.tags.name], ['r1', 'Hall', 'r2', 'Bridge']);
  assert.equal(bridge.c.tags['building:levels'], '3');
  assert.deepEqual(hall.rings, [[40, 14, 40, 30, 0, 30, 0, 0, 40, 0, 40, 10], whole.rings[1]]);
  assert.deepEqual(bridge.rings, [[40, 10, 44, 8, 70, 8, 70, 20, 44, 20, 40, 14]]);
  // the same way round as the whole, and nothing lost or counted twice
  assert.equal(ringArea(hall.rings[0]) + ringArea(bridge.rings[0]), ringArea(whole.rings[0]));
  assert.ok(ringArea(hall.rings[0]) > ringArea(bridge.rings[0]) && ringArea(bridge.rings[0]) > 0);
  // the points may come in either order, and the smaller piece is the part whichever side of the list it starts on
  const turned = splitByOverride(whole.c, whole.rings, { ...cut, cut: [cut.cut[1], cut.cut[0]] });
  assert.deepEqual(turned.map((p) => p.rings), [hall.rings, bridge.rings]);
  // without a cut the outline is left as it is
  assert.deepEqual(splitByOverride(whole.c, whole.rings, { h: 4 }), [whole]);
  assert.deepEqual(splitByOverride(whole.c, whole.rings), [whole]);
});

test('a cut point with no vertex fails the bake', () => {
  const { c, rings } = hallAndBridge();
  assert.throws(() => splitByOverride(c, rings, { ...cut, cut: [[40, 10.6], cut.cut[1]] }), /r1.*no vertex within 0\.5 m of 40, 10\.6/);
  // two points on one vertex, or on two vertices in a row, leave no piece
  assert.throws(() => splitByOverride(c, rings, { ...cut, cut: [[40, 10], [40, 10.2]] }), /r1.*no two pieces/);
  assert.throws(() => splitByOverride(c, rings, { ...cut, cut: [[40, 0], [40, 10]] }), /r1.*no two pieces/);
});

test('a record filed by override lands in that tile', () => {
  const ring = sq(300, 740, 400, 780); // the centre is in tile 1_2
  assert.deepEqual(recordTile(ring), [1, 2]);
  assert.deepEqual(recordTile(ring, { source: 'no tile said' }), [1, 2]);
  assert.deepEqual(recordTile(ring, { tile: '1_3' }), [1, 3]);
  const b = building('r9_3', { tx: 1, tz: 3, rings: [ring] });
  const [rec] = emitTiles(model([b])).tiles.get('1_3').b;
  // its numbers count from that tile's corner, north of which they are negative
  assert.deepEqual(rec.r[0], [440, -280, 1440, -280, 1440, 120, 440, 120]);
});

test('the four stadium records are in one tile', () => {
  const overrides = JSON.parse(readFileSync(new URL('../../tools/overrides.json', import.meta.url), 'utf8'));
  // the shipped data, before or after it is made again with the override
  const found = ['1_2', '1_3'].flatMap((key) => JSON.parse(readFileSync(new URL(`../../public/data/t/${key}.json`, import.meta.url), 'utf8')).b
    .filter((b) => /^r2417911(_\d+)?$/.test(b.id)).map((b) => [b.id, overrides[b.id]?.tile ?? key]));
  assert.deepEqual(found.sort(), ['r2417911', 'r2417911_1', 'r2417911_2', 'r2417911_3'].map((id) => [id, '1_3']));
});
