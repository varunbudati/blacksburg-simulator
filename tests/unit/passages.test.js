import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passageThrough } from '../../tools/lib/passages.mjs';

const square = [0, 0, 20, 0, 20, 20, 0, 20];
const near = (p, x, z) => assert.ok(Math.hypot(p[0] - x, p[1] - z) < 1e-6, `${p} is not ${x}, ${z}`);

test('a way crossing a 20 m square: a and b are 0.5 m outside the crossed edges', () => {
  const g = passageThrough([-10, 10, 30, 10], square);
  near(g.a, -0.5, 10);
  near(g.b, 20.5, 10);
});

test('a way starting inside and leaving: a is 0.5 m in from its start', () => {
  const g = passageThrough([10, 10, 30, 10], square);
  near(g.a, 10.5, 10);
  near(g.b, 20.5, 10);
});

test('a way wholly inside makes no passage', () => {
  assert.equal(passageThrough([5, 10, 15, 10], square), null);
});

test('a way that touches a corner or crosses for under 1 m makes no passage', () => {
  assert.equal(passageThrough([-5, -5, 0, 0, -5, 5], square), null);
  assert.equal(passageThrough([19, -0.6, 21, 1.4], square), null);
});
