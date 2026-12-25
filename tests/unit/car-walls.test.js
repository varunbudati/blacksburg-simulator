import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid, push } from '../../src/shared/car-walls.js';
import { resolveCircle } from '../../src/shared/collide.js';

// the same numbers on every run
function random(seed) {
  let n = seed;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

test('the grid answers as a scan of every wall does', () => {
  const rnd = random(7), at = () => rnd() * 120 - 60;
  const sets = [0, 1, 2].map(() => {
    const w = [];
    for (let i = 0; i < 150; i++) {
      const x = at(), z = at(), long = i % 10 === 0 ? 60 : 6;
      w.push(x, z, x + (rnd() - 0.5) * long, z + (rnd() - 0.5) * long);
    }
    return Float32Array.from(w);
  });
  const grid = makeGrid(sets);
  let moved = 0;
  for (let i = 0; i < 6000; i++) {
    const x = at(), z = at(), r = 0.3 + rnd() * 0.7;
    const want = resolveCircle(x, z, r, sets);
    assert.deepEqual(push(grid, x, z, r), want, `at ${x}, ${z} with r ${r}`);
    if (want[0] !== x || want[1] !== z) moved++;
  }
  assert.ok(moved > 500, `only ${moved} points touched a wall`);
});

test('a wall across a cell line is met from both sides', () => {
  const grid = makeGrid([Float32Array.of(16, -40, 16, 40)]);
  assert.deepEqual(push(grid, 15.5, 0, 1), [15, 0]);
  assert.deepEqual(push(grid, 16.5, 0, 1), [17, 0]);
  assert.deepEqual(push(grid, 18, 0, 1), [18, 0]);
});

test('a trunk pushes a circle out to its rim', () => {
  const grid = makeGrid([], [Float32Array.of(10, 10, 0.5)]);
  const [x, z] = push(grid, 10.6, 10.8, 1);
  assert.ok(Math.abs(Math.hypot(x - 10, z - 10) - 1.5) < 1e-9);
  assert.ok(Math.abs((x - 10) * 0.8 - (z - 10) * 0.6) < 1e-9, 'straight out');
  assert.deepEqual(push(grid, 12, 10, 1), [12, 10]);
  const [cx, cz] = push(grid, 10, 10, 1); // on its centre: any way out
  assert.ok(Math.abs(Math.hypot(cx - 10, cz - 10) - 1.5) < 1e-9);
});

test('circles given with the call count like those of the grid', () => {
  const grid = makeGrid([]);
  assert.deepEqual(push(grid, 1, 0, 1, Float32Array.of(0, 0, 1)), [2, 0]);
});

test('between a wall and a trunk the wall wins', () => {
  const grid = makeGrid([Float32Array.of(0, -10, 0, 10)], [Float32Array.of(2.2, 0, 0.5)]);
  const [x, z] = push(grid, 0.9, 0.3, 1);
  assert.ok(x >= 1 - 1e-6, `through the wall: ${x}`);
  assert.ok(x < 1.01 && Math.hypot(x - 2.2, z) > 1.1, `at ${x}, ${z}`);
});
