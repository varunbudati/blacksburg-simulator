import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gridFromConfig, demUrl } from '../../tools/lib/terrain.mjs';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));

test('gridFromConfig gives the plan\'s numbers for today\'s config', () => {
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

test('the request URL is the one in the plan', () => {
  const url = demUrl(gridFromConfig(config));
  assert.equal(url,
    'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
    '?bbox=550233,4118997,552283,4121049&bboxSR=26917&imageSR=26917&size=1025,1026&format=tiff&pixelType=F32' +
    '&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image');
});
