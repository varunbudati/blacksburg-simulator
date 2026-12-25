import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedAt, bodyOver } from '../../src/shared/nodrive.js';

const square = [0, 0, 10, 0, 10, 10, 0, 10];
const nowhere = () => false;

test('inside an area is blocked, outside is open', () => {
  assert.equal(blockedAt(5, 5, 1, [square], nowhere), true);
  assert.equal(blockedAt(20, 5, 1, [square], nowhere), false);
  assert.equal(blockedAt(5, 5, 1, [], nowhere), false);
});

test('a circle that only reaches the edge is blocked', () => {
  for (const [x, z] of [[-0.8, 5], [10.8, 5], [5, -0.8], [5, 10.8]]) assert.equal(blockedAt(x, z, 1, [square], nowhere), true, `${x}, ${z}`);
  assert.equal(blockedAt(-0.8, 5, 0, [square], nowhere), false, 'its centre is outside');
  assert.equal(blockedAt(-1.2, 5, 1, [square], nowhere), false);
});

test('a carriageway that runs into an area stays open', () => {
  const onRoad = (x, z) => z > 2 && z < 8; // a road across the square
  assert.equal(blockedAt(5, 5, 1, [square], onRoad), false);
  assert.equal(blockedAt(5, 7.5, 1, [square], onRoad), true, 'the rim leaves the road');
  assert.equal(blockedAt(5, 1, 0.5, [square], onRoad), true);
});

test('any of the areas blocks', () => {
  const far = [100, 100, 110, 100, 110, 110];
  assert.equal(blockedAt(108, 103, 1, [square, far], nowhere), true);
});

test('a tip of kept ground between two carriageways is found anywhere along the body, not only at sparse points', () => {
  const area = [[-10, -10, 10, -10, 10, 10, -10, 10]];
  // all carriageway but a 6 cm strip that reaches 3 cm under the right side of the car
  for (const at of [-1.975, -0.725, 0.075, 1.325]) {
    const onRoad = (x, z) => !(x > 0.87 && Math.abs(z - at) < 0.03);
    assert.equal(bodyOver(0, 0, 0, 2.1, 0.9, area, onRoad), true, `at ${at}`);
  }
});
