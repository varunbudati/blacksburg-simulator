import { mkdirSync, writeFileSync } from 'node:fs';
import { writePack } from '../../src/shared/binpack.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { DATA, G, config, loadGrid, originElevation, toCm } from './terrain.mjs';

export function farStage() {
  const grid = loadGrid();
  const originElevM = originElevation(grid);
  const n = G.farN;
  const h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) h[j * n + i] = toCm(grid[j * G.farStride * G.width + i * G.farStride], originElevM);
  }
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  const meta = {
    v: 1,
    tileRange: { tx0, tz0, tx1, tz1 },
    farStep: config.farStep,
    n,
    x0: tx0 * config.tileSize,
    z0: tz0 * config.tileSize,
  };
  const pack = writePack(meta, {
    h,
    cover: new Uint8Array(n * n),
    boxes: new Float32Array(0),
    tileStart: new Uint32Array(G.tileCount + 1),
  });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(`${DATA}far.bin`, new Uint8Array(pack));

  const tiles = {};
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) tiles[tileKey(tx, tz)] = { b: 0, p: 0, a: 0, t: 0 };
  const manifest = {
    v: 1,
    origin: { e: config.origin.e, n: config.origin.n, zone: config.utmZone },
    originElevM,
    tileSize: config.tileSize,
    nearStep: config.nearStep,
    farStep: config.farStep,
    tileRange: { tx0, tz0, tx1, tz1 },
    tiles,
    osmBase: null,
    bakedAt: new Date().toISOString(),
    credits: ['Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP).'],
  };
  writeFileSync(`${DATA}manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`far: far.bin ${pack.byteLength} bytes, manifest.json with ${Object.keys(tiles).length} tiles`);
}
