import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintPlan } from '../../src/world/ground-paint.js';
import { encodeRoads, roadPaths } from '../../src/shared/road.js';
import { handRoads } from './hand-roads.js';

// Coordinates in the tile JSON are decimetres: 1280 is 128 m.
const square = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s];
const area = (k, r = [square(100, 100, 400)]) => ({ k, r });
const path = (k, w = 2) => ({ k, w, pts: [0, 0, 1000, 1000] });

test('order: fills grass, wood, pitch, parking, paving, water, then strokes stream, road, mall, walk, steps', () => {
  const tile = {
    a: ['water', 'paving', 'grass', 'parking', 'pitch', 'wood'].map(k => area(k)),
    p: ['steps', 'walk', 'road', 'stream', 'mall'].map(k => path(k)),
  };
  const plan = paintPlan(tile, 512);
  assert.deepEqual(plan.map(c => c.type), [...Array(6).fill('fill'), ...Array(5).fill('stroke')]);
  assert.deepEqual(plan.map(c => c.kind), ['grass', 'wood', 'pitch', 'parking', 'paving', 'water', 'stream', 'road', 'mall', 'walk', 'steps']);
});

test('scale: 128 m into the tile is pixel 256 plus the bleed of 4', () => {
  const plan = paintPlan({ a: [], p: [{ k: 'walk', w: 2, pts: [1280, 2560, 0, 0] }] }, 512);
  assert.equal(plan[0].points[0], 260);
  assert.equal(plan[0].points[1], 516); // 256 m is pixel 4 + px
  assert.equal(plan[0].points[2], 4);    // the tile corner
});

test('widths: a walk of 2 m is 4 pixels at 512, and never under 1 pixel', () => {
  assert.equal(paintPlan({ a: [], p: [path('walk', 2)] }, 512)[0].width, 4);
  assert.equal(paintPlan({ a: [], p: [path('walk', 0.1)] }, 512)[0].width, 1);
});

test('islands: a water area with an inner ring is one fill with two rings', () => {
  const plan = paintPlan({ a: [area('water', [square(0, 0, 1000), square(300, 300, 200).reverse()])], p: [] }, 512);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].type, 'fill');
  assert.equal(plan[0].rings.length, 2);
});

test('paint takes roads from r', () => {
  const r = encodeRoads(handRoads('walk'), 0, 0);
  const plan = paintPlan({ a: [], p: [path('steps')], r }, 512);
  assert.deepEqual(plan.map(c => c.kind), ['road', 'walk', 'steps']);
  assert.equal(plan[0].width, roadPaths(r).find(p => p.k === 'road').w * 2);
});
