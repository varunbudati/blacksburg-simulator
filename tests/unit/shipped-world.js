// shipped-world.js: some shipped tiles as the game holds them, with their roads and landmarks, for the tests of cars by
// the hand-built places. Not a test file.
//
//   shippedWorld(x, z, reach) -> { store, landmarks, config }, the tiles that come within `reach` tiles of (x, z)
import { readFileSync, existsSync } from 'node:fs';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { decodeRoads, roadRails, roadSurface } from '../../src/shared/road.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { tileKey, tileOf, tileOrigin } from '../../src/shared/tilegrid.js';

const root = new URL('../../', import.meta.url);
const bytes = (path) => { const b = readFileSync(new URL(path, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

export const config = read('world.config.json');

export function shippedWorld(x, z, reach = 1) {
  const store = makeStore(read('public/data/manifest.json'), readPack(bytes('public/data/far.bin')));
  const landmarks = landmarksLayer({ heightAt: store.heightAt });
  const [cx, cz] = tileOf(x, z);
  for (let tx = cx - reach; tx <= cx + reach; tx++) {
    for (let tz = cz - reach; tz <= cz + reach; tz++) {
      const key = tileKey(tx, tz);
      if (!existsSync(new URL(`public/data/t/${key}.json`, root))) continue;
      const data = { key, tx, tz, heights: new Int16Array(bytes(`public/data/t/${key}.h.bin`)), json: read(`public/data/t/${key}.json`), walls: [], records: [], ready: true };
      store.addTile(key, data);
      data.records = decodeBuildings(data.json, tx, tz, store.heightAt);
      data.walls = buildTileWalls(data.records, data.json, tx, tz);
      if (data.json.r) {
        const [ox, oz] = tileOrigin(tx, tz);
        const water = (data.json.a ?? []).filter((a) => a.k === 'water' && a.r?.[0]).map((a) => a.r[0].map((v, i) => (i % 2 ? oz : ox) + v / 10));
        data.roads = decodeRoads(data.json.r, tx, tz);
        data.roadSurface = roadSurface(data.roads);
        data.ranged = roadRails(data.roads, water);
      }
      landmarks.prepare(data);
    }
  }
  return { store, landmarks, config };
}
