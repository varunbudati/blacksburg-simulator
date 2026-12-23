import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latticeHeight } from '../../src/shared/heightfield.js';

const N = 5, STEP = 4;
function makeGrid(seed) {
  const g = new Int16Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = ((i * 7919 + seed * 104729) % 2001) - 1000;
  return g;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('nodes return stored value / 100', () => {
  const g = makeGrid(1);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) near(latticeHeight(g, N, STEP, i * STEP, j * STEP), g[j * N + i] / 100);
});

test('cell centre is the mean of b and c', () => {
  const g = makeGrid(2);
  for (const [i, j] of [[0, 0], [1, 2], [3, 3]]) {
    const b = g[j * N + i + 1], c = g[(j + 1) * N + i];
    near(latticeHeight(g, N, STEP, (i + 0.5) * STEP, (j + 0.5) * STEP), (b + c) / 200);
  }
});

test('uses the d,c,b triangle past the diagonal', () => {
  const g = makeGrid(3);
  const i = 1, j = 1;
  const b = g[j * N + i + 1], c = g[(j + 1) * N + i], d = g[(j + 1) * N + i + 1];
  const u = 0.75, v = 0.5;
  const want = (d + (1 - u) * (c - d) + (1 - v) * (b - d)) / 100;
  near(latticeHeight(g, N, STEP, (i + u) * STEP, (j + v) * STEP), want);
});

test('shared edge gives the same value from neighbouring grids', () => {
  const full = new Int16Array(N * 9);
  for (let i = 0; i < full.length; i++) full[i] = ((i * 31) % 400) - 200;
  // two 5x5 grids sharing column 4 of the left one and column 0 of the right one
  const W = 9;
  const left = new Int16Array(25), right = new Int16Array(25);
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { left[j * 5 + i] = full[j * W + i]; right[j * 5 + i] = full[j * W + i + 4]; }
  for (const lz of [0, 3.3, 7.9, 16]) near(latticeHeight(left, 5, STEP, 16, lz), latticeHeight(right, 5, STEP, 0, lz));
});

test('inputs outside the grid are clamped', () => {
  const g = makeGrid(4);
  near(latticeHeight(g, N, STEP, -50, -50), g[0] / 100);
  near(latticeHeight(g, N, STEP, 999, 999), g[N * N - 1] / 100);
  near(latticeHeight(g, N, STEP, 999, 0), g[N - 1] / 100);
});

test('a lattice wider than it is tall: its own nodes, and clamped past each of the four edges', () => {
  const NX = 5, NZ = 3;
  for (const [nx, nz] of [[NX, NZ], [NZ, NX]]) {
    const g = new Int16Array(nx * nz);
    for (let k = 0; k < g.length; k++) g[k] = ((k * 7919) % 2001) - 1000;
    const at = (lx, lz) => latticeHeight(g, nx, STEP, lx, lz, nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) near(at(i * STEP, j * STEP), g[j * nx + i] / 100);
    const maxX = (nx - 1) * STEP, maxZ = (nz - 1) * STEP;
    for (const l of [0, 3, 5, 8]) {
      near(at(-50, l), at(0, l));       // west
      near(at(999, l), at(maxX, l));    // east
      near(at(l, -50), at(l, 0));       // north
      near(at(l, 999), at(l, maxZ));    // south
    }
    near(at(999, 999), g[nx * nz - 1] / 100);
  }
});

test('without nz the lattice is square', () => {
  const g = makeGrid(5);
  for (const [x, z] of [[0, 0], [3.3, 9.1], [15, 2], [-5, 99]]) assert.equal(latticeHeight(g, N, STEP, x, z), latticeHeight(g, N, STEP, x, z, N));
});
