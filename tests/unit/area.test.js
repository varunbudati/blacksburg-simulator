// Which tiles an area takes, and the heights of the land round them.
// Everything here is made up except the committed town boundary. Nothing reads tools/cache/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProjector } from '../../src/shared/geo.js';
import { bakedKeys, farRange } from '../../tools/lib/area.mjs';
import { farGridFromConfig, gridFromConfig } from '../../tools/lib/terrain.mjs';
import { farHeights } from '../../tools/lib/far.mjs';

// the campus's 64 tiles, as a config with no area and no margin
const { area, farMargin, treeCap, ...rest } = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const config = { ...rest, tileRange: { tx0: -4, tz0: -3, tx1: 3, tz1: 4 } };
const TOWN = {
  ...config,
  tileRange: { tx0: -22, tz0: -23, tx1: 16, tz1: 20 },
  area: { boundary: 'tools/boundary.json', buffer: 300 },
  farMargin: 8,
};

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bs-area-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('without an area every tile of the range is baked, row by row', () => {
  const keys = bakedKeys({ ...config, tileRange: { tx0: -1, tz0: 2, tx1: 0, tz1: 3 } });
  assert.deepEqual(keys, ['-1_2', '0_2', '-1_3', '0_3']);
  assert.equal(bakedKeys(config).length, 64);
});

test('an area takes the tiles within the buffer of its boundary', (t) => {
  // a right triangle of 2 km legs with its corner 10 m inside tile 0_0
  const { toLatLon } = makeProjector(config);
  const ring = [[10, 10], [2010, 10], [10, 2010]].map(([x, z]) => toLatLon(x, z));
  const file = join(temp(t), 'boundary.json');
  writeFileSync(file, JSON.stringify({ v: 1, ring }));
  const cfg = (buffer) => ({ ...config, tileRange: { tx0: -4, tz0: -4, tx1: 10, tz1: 10 }, area: { boundary: file, buffer } });
  const bare = new Set(bakedKeys(cfg(0)));
  assert.ok(bare.has('0_0') && bare.has('7_0') && bare.has('0_7') && bare.has('3_3'));
  assert.ok(!bare.has('-1_0') && !bare.has('8_0') && !bare.has('5_5'), 'outside the triangle');
  const wide = new Set(bakedKeys(cfg(300)));
  assert.ok([...bare].every((k) => wide.has(k)));
  assert.ok(wide.has('-1_0') && wide.has('-2_0'), 'the triangle is 266 m from tile -2_0');
  assert.ok(wide.has('8_0') && !wide.has('-3_0') && !wide.has('10_0'));
  assert.ok(wide.has('-1_-1') && !wide.has('-2_-2'), 'the buffer is round at a corner');
});

test('the committed boundary takes 1,078 tiles', () => {
  const keys = bakedKeys({ ...TOWN, tileRange: { tx0: -30, tz0: -31, tx1: 24, tz1: 28 } });
  assert.equal(keys.length, 1078);
  const tx = keys.map((k) => Number(k.split('_')[0])), tz = keys.map((k) => Number(k.split('_')[1]));
  assert.deepEqual([Math.min(...tx), Math.min(...tz), Math.max(...tx), Math.max(...tz)], [-22, -23, 16, 20]);
  assert.deepEqual(bakedKeys(TOWN), keys);
});

test('the far range is the tile range grown by the margin', () => {
  assert.deepEqual(farRange(config), config.tileRange);
  assert.deepEqual(farRange(TOWN), { tx0: -30, tz0: -31, tx1: 24, tz1: 28 });
  const g = gridFromConfig(TOWN);
  assert.deepEqual([g.width, g.height, g.farNx, g.farNz], [4993, 5633, 881, 961]);
  const wide = farGridFromConfig(TOWN);
  // one spare south row, as for the 2 m image
  assert.deepEqual(wide.imageSize, [881, 962]);
  assert.equal(wide.minX, -30 * 256);
  assert.equal(wide.minZ, -31 * 256);
  assert.deepEqual(wide.corner, [TOWN.origin.e - 30 * 256 - 8, TOWN.origin.n + 31 * 256 + 8]);
  assert.deepEqual([wide.bbox[2] - wide.bbox[0], wide.bbox[3] - wide.bbox[1]], [881 * 16, 962 * 16]);
});

// one baked tile with a ring of far tiles round it
const SMALL = { ...config, tileRange: { tx0: 0, tz0: 0, tx1: 0, tz1: 0 }, farMargin: 1 };

test('far heights come from the 16 m grid outside the baked rectangle and from the 2 m grid inside it', () => {
  const grid = new Float32Array(129 * 129).fill(10);
  const wide = new Float32Array(49 * 49).fill(20);
  const out = farHeights(grid, wide, 10, SMALL);
  assert.deepEqual([out.nx, out.nz, out.x0, out.z0, out.clamped], [49, 49, -256, -256, 0]);
  const at = (x, z) => out.h[((z - out.z0) / 16) * out.nx + (x - out.x0) / 16];
  for (const [x, z] of [[0, 0], [256, 256], [128, 16]]) assert.equal(at(x, z), 0, `${x},${z}`);
  for (const [x, z] of [[-16, 0], [272, 256], [0, 512], [-256, -256]]) assert.equal(at(x, z), 1000, `${x},${z}`);
});

test('a height beyond the range is clamped and counted outside the baked rectangle and refused inside', () => {
  const grid = new Float32Array(129 * 129).fill(10);
  const wide = new Float32Array(49 * 49).fill(20);
  wide[0] = 500; wide[1] = -500;
  const out = farHeights(grid, wide, 10, SMALL);
  assert.equal(out.clamped, 2);
  assert.deepEqual([out.h[0], out.h[1]], [32767, -32768]);
  grid[0] = 500;
  assert.throws(() => farHeights(grid, wide, 10, SMALL), /outside the Int16 range/);
});
