// store.js: the one place ground height comes from. Pure data: no three.js and no DOM, so Node tests can load it.
//
// makeStore(manifest, farPack) builds the store from the parsed manifest and the coarse pack. loadWorld(baseUrl) is the
// thin wrapper that fetches both and adds fetchTile(key, signal), which the streamer uses to download tile heights.
import { readPack } from '../shared/binpack.js';
import { latticeHeight } from '../shared/heightfield.js';
import { tileOf, tileKey, tileOrigin, TILE_SIZE } from '../shared/tilegrid.js';

const NEAR_N = 65; // heights per side of a tile: 64 cells of 4 m, plus the shared edge

export function makeStore(manifest, farPack) {
  const { tileRange: r } = manifest;
  const tileSize = manifest.tileSize || TILE_SIZE;
  const nearStep = manifest.nearStep || 4, farStep = manifest.farStep || 16;
  const far = farPack.arrays.h, { n: farN, x0, z0 } = farPack.meta;
  const tiles = new Map();
  const worldBounds = { minX: r.tx0 * tileSize, maxX: (r.tx1 + 1) * tileSize, minZ: r.tz0 * tileSize, maxZ: (r.tz1 + 1) * tileSize };

  let lowest = Infinity;
  for (let i = 0; i < far.length; i++) if (far[i] < lowest) lowest = far[i];

  // The 16 m grid; positions outside it use the nearest edge value.
  const farHeightAt = (x, z) => latticeHeight(far, farN, farStep, x - x0, z - z0);

  // The 4 m value where the tile is loaded, the 16 m value everywhere else. Outside the area it is the nearest edge value.
  const heightAt = (x, z) => {
    let [tx, tz] = tileOf(x, z);
    tx = Math.min(Math.max(tx, r.tx0), r.tx1);
    tz = Math.min(Math.max(tz, r.tz0), r.tz1);
    const t = tiles.get(tileKey(tx, tz));
    if (!t) return farHeightAt(x, z);
    const [ox, oz] = tileOrigin(tx, tz);
    return latticeHeight(t.heights, NEAR_N, nearStep, x - ox, z - oz);
  };

  return {
    manifest, worldBounds,
    lowestY: lowest / 100,            // the lowest coarse height, in metres
    heightAt, farHeightAt,
    far: { h: far, n: farN, x0, z0, step: farStep },
    tile: key => tiles.get(key),
    addTile: (key, data) => { tiles.set(key, data); },
    removeTile: key => { tiles.delete(key); },
    fetchTile: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
  };
}

async function getBytes(url, options, what) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  return res.arrayBuffer();
}

// Whole container size from its own header: 8 bytes, the JSON header, then the last array rounded up to 8 bytes.
function packSize(bytes) {
  const u8 = new Uint8Array(bytes);
  if (u8.length < 8) return -1;
  const len = new DataView(bytes).getUint32(4, true);
  if (u8.length < 8 + len) return -1;
  const { arrays } = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + len)));
  let end = (8 + len + 7) & ~7;
  for (const a of arrays) end = Math.max(end, a.offset + a.length * { Int16Array: 2, Uint8Array: 1, Float32Array: 4, Uint32Array: 4 }[a.type]);
  return end;
}

export async function loadWorld(baseUrl) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const data = `${base}data/`;
  const manifest = JSON.parse(new TextDecoder().decode(await getBytes(`${data}manifest.json`, { cache: 'no-cache' }, 'manifest')));
  const v = `?v=${encodeURIComponent(manifest.bakedAt)}`;
  const farBytes = await getBytes(`${data}far.bin${v}`, undefined, 'far.bin');
  // readPack does no bounds checks, so a truncated download is refused here.
  if (packSize(farBytes) < 0 || farBytes.byteLength < packSize(farBytes)) throw new Error('far.bin is incomplete');
  const store = makeStore(manifest, readPack(farBytes));
  store.fetchTile = async (key, signal) => {
    const bytes = await getBytes(`${data}t/${key}.h.bin${v}`, { signal }, `tile ${key}`);
    if (bytes.byteLength !== NEAR_N * NEAR_N * 2) throw new Error(`tile ${key}: wrong size`);
    return new Int16Array(bytes);
  };
  return store;
}
