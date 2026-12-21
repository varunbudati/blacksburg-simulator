import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './http.mjs';
import { readFloatTiff } from './tiff.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CACHE = `${ROOT}tools/cache/`;
export const DATA = `${ROOT}public/data/`;
export const config = JSON.parse(readFileSync(`${ROOT}world.config.json`, 'utf8'));

const DEM_FILE = `${CACHE}dem-2m.tif`;
export const GRID_FILE = `${CACHE}heights-2m.f32`;
const REFRESH_HINT = 'run `npm run bake -- --stage=dem --refresh`';

// Everything about the sample grid that follows from world.config.json.
export function gridFromConfig(cfg) {
  const { tx0, tz0, tx1, tz1 } = cfg.tileRange;
  const { tileSize, bakeStep, nearStep, farStep } = cfg;
  for (const s of [tileSize, nearStep, farStep]) {
    if (s % bakeStep !== 0) throw new Error(`world.config.json: ${s} is not a multiple of bakeStep ${bakeStep}`);
  }
  if (tileSize % nearStep !== 0 || tileSize % farStep !== 0) throw new Error('world.config.json: tileSize must be a multiple of nearStep and farStep');
  const minX = tx0 * tileSize, maxX = (tx1 + 1) * tileSize;
  const minZ = tz0 * tileSize, maxZ = (tz1 + 1) * tileSize;
  const width = (maxX - minX) / bakeStep + 1;
  const height = (maxZ - minZ) / bakeStep + 1;
  const half = bakeStep / 2;
  const tilesX = tx1 - tx0 + 1, tilesZ = tz1 - tz0 + 1;
  const farN = (maxX - minX) / farStep + 1;
  if (farN !== (maxZ - minZ) / farStep + 1) throw new Error('world.config.json: the far pack must be square');
  // first sample centre, then the outer corner half a sample up and left
  const cornerX = cfg.origin.e + minX - half;
  const cornerY = cfg.origin.n - minZ + half;
  // download box: widened by half a sample, plus one extra row at the south
  const bbox = [cornerX, cfg.origin.n - maxZ - bakeStep - half, cornerX + width * bakeStep, cornerY];
  return {
    minX, minZ, maxX, maxZ,
    width, height,
    bbox,
    imageSize: [width, height + 1],
    corner: [cornerX, cornerY],
    pixelSize: bakeStep,
    tileCount: tilesX * tilesZ,
    tileStartCol: (tx) => ((tx - tx0) * tileSize) / bakeStep,
    tileStartRow: (tz) => ((tz - tz0) * tileSize) / bakeStep,
    stride: nearStep / bakeStep,
    samplesPerTile: tileSize / nearStep + 1,
    tileBytes: (tileSize / nearStep + 1) ** 2 * 2,
    farStride: farStep / bakeStep,
    farN,
    originCol: -minX / bakeStep,
    originRow: -minZ / bakeStep,
  };
}
export const G = gridFromConfig(config);

export const demUrl = (g = G) =>
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
  `?bbox=${g.bbox.join(',')}&bboxSR=26917&imageSR=26917&size=${g.imageSize.join(',')}&format=tiff&pixelType=F32` +
  '&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image';
const POLICY = { attempts: 5, firstPauseMs: 5000, maxPauseMs: 30000, timeoutMs: 120000 };

// Decodes a downloaded or cached file and checks its shape and georeferencing.
export function checkDem(buffer, g = G) {
  const tiff = readFloatTiff(buffer);
  console.log(`dem: ${tiff.width} x ${tiff.height}, corner ${tiff.originX}, ${tiff.originY}, pixel ${tiff.pixelSize} m`);
  const want = { width: g.imageSize[0], height: g.imageSize[1], pixelSize: g.pixelSize, originX: g.corner[0], originY: g.corner[1] };
  for (const k of Object.keys(want)) {
    if (tiff[k] !== want[k]) throw new Error(`dem: ${k} is ${tiff[k]}, expected ${want[k]}`);
  }
  return tiff;
}

export async function demStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const cached = existsSync(DEM_FILE);
  if (offline && !cached) {
    throw new Error('--offline: tools/cache/dem-2m.tif is missing. Run the dem stage once without --offline.');
  }
  if (!cached || (refresh && !offline)) {
    const url = demUrl();
    console.log(`dem: GET ${url}`);
    const buf = await fetchWithRetry(url, {}, POLICY);
    console.log(`dem: received ${buf.length} bytes`);
    let tiff;
    try {
      tiff = checkDem(buf);
    } catch (err) {
      throw new Error(`the downloaded elevation image is not what was asked for (${err.message}); nothing was cached`);
    }
    writeFileSync(DEM_FILE, buf);
    return tiff;
  }
  console.log('dem: using tools/cache/dem-2m.tif');
  try {
    return checkDem(readFileSync(DEM_FILE));
  } catch (err) {
    throw new Error(`the cached tools/cache/dem-2m.tif failed its checks (${err.message}); ${REFRESH_HINT}`);
  }
}

// Drops the extra south row, checks for missing data, saves the grid.
export function terrainGrid(tiff, g = G) {
  const grid = tiff.data.slice(0, g.width * g.height);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === -9999 || grid[i] === 0 || !Number.isFinite(grid[i])) {
      throw new Error(`terrain: missing value ${grid[i]} at column ${i % g.width}, row ${Math.floor(i / g.width)}`);
    }
  }
  writeFileSync(GRID_FILE, new Uint8Array(grid.buffer, grid.byteOffset, grid.byteLength));
  return grid;
}

export function loadGrid(file = GRID_FILE, g = G) {
  if (!existsSync(file)) throw new Error('terrain grid not found: run the terrain stage first');
  const b = readFileSync(file);
  const want = g.width * g.height * 4;
  if (b.length !== want) throw new Error(`terrain grid ${file} is ${b.length} bytes, expected ${want}: run the terrain stage again`);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export const originElevation = (grid, g = G) => Math.round(grid[g.originRow * g.width + g.originCol] * 100) / 100;

export function toCm(h, originElevM) {
  const v = Math.round((h - originElevM) * 100);
  if (!(v >= -32768 && v <= 32767)) throw new Error(`height ${h} m is ${v} cm from the origin, outside the Int16 range`);
  return v;
}

export function terrainStage(tiff, g = G) {
  const grid = terrainGrid(tiff, g);
  const originElevM = originElevation(grid, g);
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  const m = g.samplesPerTile;
  mkdirSync(`${DATA}t`, { recursive: true });
  let count = 0;
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const c0 = g.tileStartCol(tx);
      const r0 = g.tileStartRow(tz);
      const out = new Int16Array(m * m);
      for (let j = 0; j < m; j++) {
        for (let i = 0; i < m; i++) out[j * m + i] = toCm(grid[(r0 + g.stride * j) * g.width + c0 + g.stride * i], originElevM);
      }
      writeFileSync(`${DATA}t/${tx}_${tz}.h.bin`, new Uint8Array(out.buffer));
      count++;
    }
  }
  console.log(`terrain: origin elevation ${originElevM} m, ${count} tiles written`);
  return originElevM;
}
