// Where a tile with files lies beside plain land, which is drawn from the 16 m grid alone, their edges have to meet:
// otherwise there is a slit to see through and the walker is lifted or dropped crossing it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easeEdges, gridFromConfig, config } from '../../tools/lib/terrain.mjs';

const G = gridFromConfig({ ...config, tileRange: { tx0: 0, tz0: 0, tx1: 1, tz1: 1 } });
// rough ground, far from straight between the 16 m nodes
const rough = () => Float32Array.from({ length: G.width * G.height }, (_, i) => 100 + ((i * 7919) % 23) + ((i % G.width) % 3));
const at = (grid, col, row) => grid[row * G.width + col];

test('an edge beside plain land lies on the 16 m line, and the 16 m nodes and the other edges stay', () => {
  const before = rough(), after = rough();
  easeEdges(after, G, ['0_0', '1_0', '0_1']); // 1_1 is plain: the south side of 1_0 and the east side of 0_1 are open
  const north = 0, south = 256, west = 0, east = 256; // columns and rows of the 2 m grid
  // every side of the three tiles that has no tile with files beyond it, as [col, row] of its m-th sample
  const open = [
    m => [m, north], m => [west, m], m => [128 + m, north], m => [east, m], m => [128 + m, 128],
    m => [west, 128 + m], m => [m, south], m => [128, 128 + m],
  ];
  for (const side of open) {
    for (let m = 0; m <= 128; m++) {
      const a = Math.min(m - (m % 8), 120), u = (m - a) / 8;
      const line = at(before, ...side(a)) * (1 - u) + at(before, ...side(a + 8)) * u;
      assert.ok(Math.abs(at(after, ...side(m)) - line) < 1e-3, `${side(m)}: ${at(after, ...side(m))}, the line is at ${line}`);
    }
  }
  for (let row = 0; row < G.height; row += 8) for (let col = 0; col < G.width; col += 8) assert.equal(at(after, col, row), at(before, col, row), `node ${col}, ${row}`);
  // the edge between two tiles with files, and ground more than 32 m from an open side
  for (let row = 0; row <= 128; row++) assert.ok(row < 16 || at(after, 128, row) === at(before, 128, row), `shared ${row}`);
  for (let row = 20; row < 108; row++) for (let col = 20; col < 108; col++) assert.equal(at(after, col, row), at(before, col, row));
});

test('the change fades away from the edge, so that it makes no step', () => {
  const grid = new Float32Array(G.width * G.height);
  for (let col = 0; col < G.width; col++) grid[col] = col % 8 === 4 ? 12 : 0; // a sharp fold on the north edge only
  const before = grid.slice();
  easeEdges(grid, G, ['0_0']);
  const moved = row => at(grid, 4, row) - at(before, 4, row);
  assert.equal(at(grid, 4, 0), 0);
  for (let row = 1; row < 20; row++) assert.ok(Math.abs(moved(row) - moved(row - 1)) <= 0.76, `row ${row}`);
});
