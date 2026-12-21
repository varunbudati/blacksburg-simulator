import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './http.mjs';
import { readFloatTiff } from './tiff.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CACHE = `${ROOT}tools/cache/`;
export const DATA = `${ROOT}public/data/`;
export const config = JSON.parse(readFileSync(`${ROOT}world.config.json`, 'utf8'));

const DEM_FILE = `${CACHE}dem-2m.tif`;
const GRID_FILE = `${CACHE}heights-2m.f32`;
export const GRID_N = 1025;

const DEM_URL =
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
  '?bbox=550233,4118997,552283,4121049&bboxSR=26917&imageSR=26917&size=1025,1026&format=tiff&pixelType=F32' +
  '&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image';
const POLICY = { attempts: 5, firstPauseMs: 5000, maxPauseMs: 30000, timeoutMs: 120000 };

export async function demStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(DEM_FILE)) {
    if (offline) {
      console.error('--offline: tools/cache/dem-2m.tif is missing. Run the dem stage once without --offline.');
      process.exit(1);
    }
  }
  if (!existsSync(DEM_FILE) || (refresh && !offline)) {
    console.log(`dem: GET ${DEM_URL}`);
    const buf = await fetchWithRetry(DEM_URL, {}, POLICY);
    writeFileSync(DEM_FILE, buf);
    console.log(`dem: received ${buf.length} bytes`);
  } else {
    console.log('dem: using tools/cache/dem-2m.tif');
  }
  const tiff = readFloatTiff(readFileSync(DEM_FILE));
  console.log(`dem: ${tiff.width} x ${tiff.height}, corner ${tiff.originX}, ${tiff.originY}, pixel ${tiff.pixelSize} m`);
  const want = { width: GRID_N, height: GRID_N + 1, pixelSize: 2, originX: 550233, originY: 4121049 };
  for (const k of Object.keys(want)) {
    if (tiff[k] !== want[k]) throw new Error(`dem: ${k} is ${tiff[k]}, expected ${want[k]}`);
  }
  return tiff;
}

// Drops the extra south row, checks for missing data, saves the 1025 x 1025 grid.
export function terrainGrid(tiff) {
  const grid = tiff.data.slice(0, GRID_N * GRID_N);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === -9999 || grid[i] === 0 || !Number.isFinite(grid[i])) {
      throw new Error(`terrain: missing value ${grid[i]} at column ${i % GRID_N}, row ${Math.floor(i / GRID_N)}`);
    }
  }
  writeFileSync(GRID_FILE, new Uint8Array(grid.buffer, grid.byteOffset, grid.byteLength));
  return grid;
}

export function loadGrid() {
  if (!existsSync(GRID_FILE)) throw new Error('terrain grid not found: run the terrain stage first');
  const b = readFileSync(GRID_FILE);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export const originElevation = (grid) => Math.round(grid[384 * GRID_N + 512] * 100) / 100;

export const toCm = (h, originElevM) => Math.round((h - originElevM) * 100);

export function terrainStage(tiff) {
  const grid = terrainGrid(tiff);
  const originElevM = originElevation(grid);
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  mkdirSync(`${DATA}t`, { recursive: true });
  let count = 0;
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const c0 = (tx + 4) * 128;
      const r0 = (tz + 3) * 128;
      const out = new Int16Array(65 * 65);
      for (let j = 0; j < 65; j++) {
        for (let i = 0; i < 65; i++) out[j * 65 + i] = toCm(grid[(r0 + 2 * j) * GRID_N + c0 + 2 * i], originElevM);
      }
      writeFileSync(`${DATA}t/${tx}_${tz}.h.bin`, new Uint8Array(out.buffer));
      count++;
    }
  }
  console.log(`terrain: origin elevation ${originElevM} m, ${count} tiles written`);
  return originElevM;
}
