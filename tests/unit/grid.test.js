import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gridFromConfig, demUrl, loadGrid, stitchDem, terrainGrid } from '../../tools/lib/terrain.mjs';

// the campus's 64 tiles, as a config with no area and no margin
const { area, farMargin, treeCap, ...rest } = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const config = { ...rest, tileRange: { tx0: -4, tz0: -3, tx1: 3, tz1: 4 } };
const TOWN = {
  ...config,
  tileRange: { tx0: -22, tz0: -23, tx1: 16, tz1: 20 },
  farMargin: 8,
};

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bs-grid-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('gridFromConfig gives the expected numbers for the campus\'s tiles', () => {
  const g = gridFromConfig(config);
  assert.deepEqual(g.bbox, [550233, 4118997, 552283, 4121049]);
  assert.deepEqual(g.imageSize, [1025, 1026]);
  assert.deepEqual(g.corner, [550233, 4121049]);
  assert.equal(g.pixelSize, 2);
  assert.equal(g.width, 1025);
  assert.equal(g.height, 1025);
  assert.equal(g.tileStartCol(0), 512);
  assert.equal(g.tileStartRow(0), 384);
  assert.equal(g.tileStartCol(-4), 0);
  assert.equal(g.tileStartRow(-3), 0);
  assert.equal(g.stride, 2);
  assert.equal(g.samplesPerTile, 65);
  assert.equal(g.tileBytes, 8450);
  assert.equal(g.tileCount, 64);
  assert.equal(g.farStride, 8);
  assert.equal(g.farNx, 129);
  assert.equal(g.farNz, 129);
});

test('a tile range need not be square', () => {
  const g = gridFromConfig({ ...config, tileRange: { tx0: -2, tz0: -1, tx1: 3, tz1: 1 } });
  assert.equal(g.farNx, 97);
  assert.equal(g.farNz, 49);
  assert.equal(g.width, 769);
  assert.equal(g.height, 385);
  assert.equal(g.tileCount, 18);
});

test('the request address is as expected', () => {
  const url = demUrl(gridFromConfig(config));
  assert.equal(url,
    'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
    '?bbox=550233,4118997,552283,4121049&bboxSR=26917&imageSR=26917&size=1025,1026&format=tiff&pixelType=F32' +
    '&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image');
});

test('the campus\'s area is one elevation piece under the old name and address', () => {
  const g = gridFromConfig(config);
  assert.equal(g.demPieces.length, 1);
  assert.equal(g.demPieces[0].file, 'dem-2m.tif');
  assert.equal(demUrl(g.demPieces[0]), demUrl(g));
});

test('the elevation pieces of a town cover the image once each, none over 1800 px', () => {
  const g = gridFromConfig(TOWN);
  const [width, height] = g.imageSize;
  assert.equal(g.demPieces.length, 12);
  assert.equal(new Set(g.demPieces.map((p) => p.file)).size, 12);
  let area = 0;
  for (const p of g.demPieces) {
    const [w, h] = p.imageSize;
    assert.ok(w <= 1800 && h <= 1800, `${p.file} is ${w} x ${h}`);
    // one row more than is kept, so that a last row of zeros does no harm; the image's own last row is spare already
    assert.equal(h, p.rows + (p.row + p.rows < height ? 1 : 0), p.file);
    assert.match(p.file, /^dem-2m_\d_\d\.tif$/);
    assert.equal(p.corner[0], g.corner[0] + p.col * g.pixelSize);
    assert.equal(p.corner[1], g.corner[1] - p.row * g.pixelSize);
    assert.deepEqual(p.bbox, [p.corner[0], p.corner[1] - h * 2, p.corner[0] + w * 2, p.corner[1]]);
    for (const q of g.demPieces) {
      if (q === p) continue;
      const apart = q.col >= p.col + w || p.col >= q.col + q.imageSize[0] || q.row >= p.row + p.rows || p.row >= q.row + q.rows;
      assert.ok(apart, `${p.file} overlaps ${q.file}`);
    }
    area += w * p.rows;
  }
  assert.equal(area, width * height);
});

test('stitched pieces equal one image', () => {
  const g = gridFromConfig(config, 300);
  const [width, height] = g.imageSize;
  assert.ok(g.demPieces.length > 1);
  const whole = Float32Array.from({ length: width * height }, (_, i) => (i % 7919) + 1);
  const tiffs = g.demPieces.map((p) => {
    const [w, h] = p.imageSize;
    const data = new Float32Array(w * h);
    for (let j = 0; j < p.rows; j++) data.set(whole.subarray((p.row + j) * width + p.col, (p.row + j) * width + p.col + w), j * w);
    return { data, width: w, height: h };
  });
  const out = stitchDem(tiffs, g);
  assert.deepEqual([out.width, out.height, out.originX, out.originY, out.pixelSize], [width, height, ...g.corner, 2]);
  assert.deepEqual(out.data, whole);
});

test('a tall piece is cut short enough to leave room for the spare row', () => {
  const g = gridFromConfig(config, 1025);
  assert.ok(g.demPieces.every((p) => p.imageSize[1] <= 1025));
  assert.equal(g.demPieces.reduce((n, p) => n + p.rows * p.imageSize[0], 0), 1025 * 1026);
});

test('a saved grid is refused for another box of the same size', (t) => {
  const file = join(temp(t), 'heights-2m.f32');
  const g = { minX: 0, minZ: 0, width: 3, height: 2 };
  terrainGrid({ data: Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]) }, g, file);
  assert.deepEqual([...loadGrid(file, g)], [1, 2, 3, 4, 5, 6]);
  for (const other of [{ ...g, minX: 256 }, { ...g, minZ: -256 }, { ...g, width: 2, height: 3 }]) {
    assert.throws(() => loadGrid(file, other), /run the terrain stage again/);
  }
  rmSync(file.replace('.f32', '.box.json'));
  assert.throws(() => loadGrid(file, g), /run the terrain stage again/);
});
