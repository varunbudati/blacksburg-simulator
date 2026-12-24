import { mkdirSync, writeFileSync } from 'node:fs';
import { writePack } from '../../src/shared/binpack.js';
import { obb, pointInRings } from '../../src/shared/poly.js';
import { decodeRoof, meanRoofHeight } from '../../src/shared/roofs.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { DATA, G, config, loadGrid, originElevation, toCm } from './terrain.mjs';
import { buildModel } from './world.mjs';
import { emitTiles } from './tiles.mjs';

// Land-cover classes: 0 grass, 1 wood, 2 water, 3 pitch, 4 paving, 5 parking, 6 building.
const CLASS = { grass: 0, wood: 1, water: 2, pitch: 3, paving: 4, parking: 5 };
const PAINT_ORDER = ['wood', 'pitch', 'parking', 'paving', 'water'];

function paintCover(model, nx, nz, x0, z0, step) {
  const cover = new Uint8Array(nx * nz);
  const paint = (rings, cls) => {
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    const f = rings[0];
    for (let i = 0; i < f.length; i += 2) {
      bx0 = Math.min(bx0, f[i]); bx1 = Math.max(bx1, f[i]);
      bz0 = Math.min(bz0, f[i + 1]); bz1 = Math.max(bz1, f[i + 1]);
    }
    const i0 = Math.max(0, Math.ceil((bx0 - x0) / step)), i1 = Math.min(nx - 1, Math.floor((bx1 - x0) / step));
    const j0 = Math.max(0, Math.ceil((bz0 - z0) / step)), j1 = Math.min(nz - 1, Math.floor((bz1 - z0) / step));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) if (pointInRings(rings, x0 + i * step, z0 + j * step)) cover[j * nx + i] = cls;
    }
  };
  for (const kind of PAINT_ORDER) for (const a of model.areas) if (a.k === kind) paint(a.rings, CLASS[kind]);
  for (const b of model.buildings) paint(b.rings, 6);
  return cover;
}

export function farStage() {
  const model = buildModel();
  const { tiles } = emitTiles(model);
  const grid = loadGrid();
  const originElevM = originElevation(grid);
  const nx = G.farNx, nz = G.farNz;
  const h = new Int16Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) h[j * nx + i] = toCm(grid[j * G.farStride * G.width + i * G.farStride], originElevM);
  }
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  const meta = {
    v: 2,
    tileRange: { tx0, tz0, tx1, tz1 },
    farStep: config.farStep,
    nx,
    nz,
    // pages cached from before the area could be a rectangle read the side of a square as `n`, without looking at v
    ...(nx === nz ? { n: nx } : {}),
    x0: tx0 * config.tileSize,
    z0: tz0 * config.tileSize,
  };
  // one box per building, tiles in row-major order and buildings by id inside a tile, as in the tile JSON
  const boxes = [];
  const tileStart = new Uint32Array(G.tileCount + 1);
  const size = config.tileSize;
  let count = 0;
  for (const t of tiles.values()) {
    const idx = (t.tz - tz0) * (tx1 - tx0 + 1) + (t.tx - tx0);
    tileStart[idx] = count;
    const byId = new Map(model.buildings.filter((b) => b.tx === t.tx && b.tz === t.tz).map((b) => [b.id, b]));
    for (const rec of t.b) {
      const b = byId.get(rec.id);
      const world = b.outerDm.map((v, i) => v / 10 + (i % 2 ? t.tz : t.tx) * size);
      const box = obb(world);
      // a box is flat: under a shaped roof it ends at the roof's mean height, so that the building does not grow far off
      const top = rec.f ? meanRoofHeight(decodeRoof(rec.f, t.tx * size, t.tz * size, b.y, rec.r)) : b.y + b.h;
      boxes.push(box.cx, box.cz, box.halfW, box.halfD, box.angle, b.y0, top);
      count++;
    }
  }
  tileStart[G.tileCount] = count;
  const pack = writePack(meta, {
    h,
    cover: paintCover(model, nx, nz, meta.x0, meta.z0, config.farStep),
    boxes: new Float32Array(boxes),
    tileStart,
  });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(`${DATA}far.bin`, new Uint8Array(pack));

  const tilesOut = {};
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) tilesOut[tileKey(tx, tz)] = tiles.get(tileKey(tx, tz)).counts;
  const manifest = {
    v: 1,
    origin: { e: config.origin.e, n: config.origin.n, zone: config.utmZone },
    originElevM,
    tileSize: config.tileSize,
    nearStep: config.nearStep,
    farStep: config.farStep,
    tileRange: { tx0, tz0, tx1, tz1 },
    tiles: tilesOut,
    osmBase: model.osmBase,
    bakedAt: new Date().toISOString(),
    credits: ['\u00A9 OpenStreetMap contributors', 'Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP).'],
  };
  writeFileSync(`${DATA}manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`far: far.bin ${pack.byteLength} bytes, manifest.json with ${Object.keys(tilesOut).length} tiles, ${count} boxes`);
}
