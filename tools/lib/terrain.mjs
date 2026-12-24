import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './http.mjs';
import { readFloatTiff } from './tiff.mjs';
import { bakedKeys, farRange } from './area.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CACHE = `${ROOT}tools/cache/`;
export const DATA = `${ROOT}public/data/`;
export const config = JSON.parse(readFileSync(`${ROOT}world.config.json`, 'utf8'));

export const GRID_FILE = `${CACHE}heights-2m.f32`;
export const FAR_GRID_FILE = `${CACHE}heights-16m.f32`;
const DEM_PIECE = 1800; // px a side at most: the server answers 504 to one large image

// Cuts the image of a grid into pieces of at most `max` px a side, each a request and a cached file of its own. The
// server has returned the last row of some sizes as zeros, so a piece asks for one row more than the `rows` it keeps;
// the image's own last row is that spare row already.
function demPiecesOf(g, max) {
  const [width, height] = g.imageSize;
  const [cornerX, cornerY] = g.corner;
  const tall = height > max ? max - 1 : max; // room for the spare row
  const cols = Math.ceil(width / max), rows = Math.ceil(height / tall);
  const pieces = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const col = c * max, row = r * tall;
      const w = Math.min(max, width - col), kept = Math.min(tall, height - row);
      const h = kept + (row + kept < height ? 1 : 0);
      const x = cornerX + col * g.pixelSize, y = cornerY - row * g.pixelSize;
      pieces.push({
        col, row, rows: kept,
        bbox: [x, y - h * g.pixelSize, x + w * g.pixelSize, y],
        imageSize: [w, h],
        corner: [x, y],
        pixelSize: g.pixelSize,
        file: cols * rows === 1 ? 'dem-2m.tif' : `dem-2m_${c}_${r}.tif`,
      });
    }
  }
  return pieces;
}

// The 16 m grid over the far range, for the land beyond the baked rectangle.
export function farGridFromConfig(cfg) {
  const { tx0, tz0, tx1, tz1 } = farRange(cfg);
  const { tileSize, farStep: step } = cfg;
  const minX = tx0 * tileSize, minZ = tz0 * tileSize;
  const width = ((tx1 + 1) * tileSize - minX) / step + 1;
  const height = ((tz1 + 1) * tileSize - minZ) / step + 1;
  const x = cfg.origin.e + minX - step / 2, y = cfg.origin.n - minZ + step / 2;
  return {
    minX, minZ, width, height,
    bbox: [x, y - (height + 1) * step, x + width * step, y], // one spare south row, as for the 2 m image
    imageSize: [width, height + 1],
    corner: [x, y],
    pixelSize: step,
    file: 'dem-16m.tif',
  };
}

// Everything about the sample grid that follows from world.config.json.
export function gridFromConfig(cfg, maxPiece = DEM_PIECE) {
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
  const far = farRange(cfg);
  const farNx = ((far.tx1 - far.tx0 + 1) * tileSize) / farStep + 1, farNz = ((far.tz1 - far.tz0 + 1) * tileSize) / farStep + 1;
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
    demPieces: demPiecesOf({ imageSize: [width, height + 1], corner: [cornerX, cornerY], pixelSize: bakeStep }, maxPiece),
    tileCount: tilesX * tilesZ,
    tileStartCol: (tx) => ((tx - tx0) * tileSize) / bakeStep,
    tileStartRow: (tz) => ((tz - tz0) * tileSize) / bakeStep,
    stride: nearStep / bakeStep,
    samplesPerTile: tileSize / nearStep + 1,
    tileBytes: (tileSize / nearStep + 1) ** 2 * 2,
    farStride: farStep / bakeStep,
    farNx,
    farNz,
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

// One image, from the cache or the server, checked against what was asked for.
export async function demImage(piece, { offline, refresh }) {
  const file = `${CACHE}${piece.file}`, name = `tools/cache/${piece.file}`;
  const cached = existsSync(file);
  if (offline && !cached) throw new Error(`--offline: ${name} is missing. Run the dem stage once without --offline.`);
  if (!cached || (refresh && !offline)) {
    const url = demUrl(piece);
    console.log(`dem: GET ${url}`);
    const buf = await fetchWithRetry(url, {}, POLICY);
    console.log(`dem: received ${buf.length} bytes`);
    let tiff;
    try {
      tiff = checkDem(buf, piece);
    } catch (err) {
      throw new Error(`the downloaded elevation image is not what was asked for (${err.message}); nothing was cached`);
    }
    // under its own name only when it is whole
    writeFileSync(`${file}.part`, buf);
    renameSync(`${file}.part`, file);
    return tiff;
  }
  console.log(`dem: using ${name}`);
  try {
    return checkDem(readFileSync(file), piece);
  } catch (err) {
    throw new Error(`the cached ${name} failed its checks (${err.message}); delete ${name} and run the stage again`);
  }
}

// The pieces' images put back together, in the order of g.demPieces.
export function stitchDem(tiffs, g = G) {
  const [width, height] = g.imageSize;
  const data = new Float32Array(width * height);
  g.demPieces.forEach((p, n) => {
    const [w] = p.imageSize;
    for (let j = 0; j < p.rows; j++) data.set(tiffs[n].data.subarray(j * w, (j + 1) * w), (p.row + j) * width + p.col);
  });
  return { data, width, height, originX: g.corner[0], originY: g.corner[1], pixelSize: g.pixelSize };
}

export async function demStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const tiffs = [];
  for (const piece of G.demPieces) tiffs.push(await demImage(piece, { offline, refresh }));
  return tiffs.length === 1 ? tiffs[0] : stitchDem(tiffs);
}

// The 16 m image, or null when there is no land beyond the baked rectangle.
export async function farDemStage({ offline = false, refresh = false } = {}) {
  if (!(config.farMargin > 0)) return null;
  mkdirSync(CACHE, { recursive: true });
  return demImage(farGridFromConfig(config), { offline, refresh });
}

// A saved grid says which box it covers: another area can have the same size.
const boxFile = (file) => file.replace(/\.f32$/, '.box.json');
const boxText = ({ minX, minZ, width, height }) => `${JSON.stringify({ minX, minZ, width, height })}\n`;

const EASE = 32; // metres in from an edge over which it is brought onto the 16 m line

// Plain land is drawn from the 16 m nodes alone, so where a tile with files lies beside it, the tile's edge is brought
// onto the straight line between them, the change fading inwards. The nodes themselves stay. On a steep hill the two
// would be metres apart: a slit to see through, and a walker lifted or dropped crossing it. `keys` are the tiles with
// files.
export function easeEdges(grid, g, keys) {
  const has = new Set(keys), side = (g.samplesPerTile - 1) * g.stride, far = g.farStride, depth = EASE / g.pixelSize;
  for (const key of has) {
    const [tx, tz] = key.split('_').map(Number);
    const c0 = g.tileStartCol(tx), r0 = g.tileStartRow(tz);
    const sides = [
      [0, -1, (m, d) => (r0 + d) * g.width + c0 + m],
      [1, 0, (m, d) => (r0 + m) * g.width + c0 + side - d],
      [0, 1, (m, d) => (r0 + side - d) * g.width + c0 + m],
      [-1, 0, (m, d) => (r0 + m) * g.width + c0 + d],
    ];
    for (const [dx, dz, at] of sides) {
      if (has.has(`${tx + dx}_${tz + dz}`)) continue;
      for (let m = 0; m <= side; m++) {
        const a = Math.min(m - (m % far), side - far), u = (m - a) / far;
        const off = grid[at(a, 0)] * (1 - u) + grid[at(a + far, 0)] * u - grid[at(m, 0)];
        if (!off) continue;
        for (let d = 0; d < depth; d++) grid[at(m, d)] += off * (1 - d / depth);
      }
    }
  }
}

// Drops the extra south row, checks for missing data, saves the grid. `shape` changes it on the way.
export function terrainGrid(tiff, g = G, file = GRID_FILE, shape = null) {
  const grid = tiff.data.slice(0, g.width * g.height);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === -9999 || grid[i] === 0 || !Number.isFinite(grid[i])) {
      throw new Error(`terrain: missing value ${grid[i]} at column ${i % g.width}, row ${Math.floor(i / g.width)}`);
    }
  }
  shape?.(grid);
  rmSync(boxFile(file), { force: true }); // never an old box beside a new grid
  writeFileSync(file, new Uint8Array(grid.buffer, grid.byteOffset, grid.byteLength));
  writeFileSync(boxFile(file), boxText(g));
  return grid;
}

export function loadGrid(file = GRID_FILE, g = G) {
  if (!existsSync(file)) throw new Error('terrain grid not found: run the terrain stage first');
  const b = readFileSync(file);
  const want = g.width * g.height * 4;
  if (b.length !== want) throw new Error(`terrain grid ${file} is ${b.length} bytes, expected ${want}: run the terrain stage again`);
  if (!existsSync(boxFile(file)) || readFileSync(boxFile(file), 'utf8') !== boxText(g)) {
    throw new Error(`terrain grid ${file} is not known to cover the area in world.config.json: run the terrain stage again`);
  }
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export const originElevation = (grid, g = G) => Math.round(grid[g.originRow * g.width + g.originCol] * 100) / 100;

export function toCm(h, originElevM) {
  const v = Math.round((h - originElevM) * 100);
  if (!(v >= -32768 && v <= 32767)) throw new Error(`height ${h} m is ${v} cm from the origin, outside the Int16 range`);
  return v;
}

export function terrainStage(tiff, wide = null, g = G) {
  const keys = bakedKeys(config);
  const grid = terrainGrid(tiff, g, GRID_FILE, grid => easeEdges(grid, g, keys));
  if (wide) terrainGrid(wide, farGridFromConfig(config), FAR_GRID_FILE);
  const originElevM = originElevation(grid, g);
  const m = g.samplesPerTile;
  mkdirSync(`${DATA}t`, { recursive: true });
  const baked = new Set(keys);
  for (const f of readdirSync(`${DATA}t`)) {
    const key = f.match(/^(-?\d+_-?\d+)\.(h\.bin|json)$/)?.[1];
    if (key && !baked.has(key)) rmSync(`${DATA}t/${f}`);
  }
  for (const key of keys) {
    const [tx, tz] = key.split('_').map(Number);
    const c0 = g.tileStartCol(tx);
    const r0 = g.tileStartRow(tz);
    const out = new Int16Array(m * m);
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) out[j * m + i] = toCm(grid[(r0 + g.stride * j) * g.width + c0 + g.stride * i], originElevM);
    }
    writeFileSync(`${DATA}t/${key}.h.bin`, new Uint8Array(out.buffer));
  }
  console.log(`terrain: origin elevation ${originElevM} m, ${keys.length} tiles written`);
  return originElevM;
}
