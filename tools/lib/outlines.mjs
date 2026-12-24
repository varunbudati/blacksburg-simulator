// outlines.mjs: the building outlines in whole decimetres, exactly as the tiles hold them, and the list of them that the
// roof tool (tools/roofs/) reads. A roof is made for one outline. Its key says which, so that a roof is dropped, not
// stretched, when the outline changes on the map.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isSkipped } from '../../src/shared/tiledata.js';
import { CACHE, G, GRID_FILE, config } from './terrain.mjs';

export const OUTLINES_FILE = `${CACHE}outlines.json`;
const SIZE = config.tileSize;
const dm = (v) => Math.round(v * 10);

// A line of world metres as decimetres from (ox, oz), without repeated points.
export function toDm(f, ox, oz) {
  const out = [];
  for (let i = 0; i < f.length; i += 2) {
    const x = dm(f[i] - ox), z = dm(f[i + 1] - oz);
    if (out.length >= 2 && out[out.length - 2] === x && out[out.length - 1] === z) continue;
    out.push(x, z);
  }
  return out;
}
export const dmRing = (f, ox, oz) => {
  const r = toDm(f, ox, oz);
  if (r.length > 2 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;
  return r;
};

// The rings of a building of the model in world decimetres: the tile's own numbers plus the tile's corner, so that the
// rounding is the tile's.
export function outlineRings(b) {
  const ox = b.tx * SIZE, oz = b.tz * SIZE;
  return b.rings.map((r) => dmRing(r, ox, oz).map((v, i) => v + 10 * (i % 2 ? oz : ox)));
}
export const outlineKey = (rings) => createHash('sha1').update(JSON.stringify(rings)).digest('hex').slice(0, 10);

// False for the buildings that get no roof from the tool (world.config.json, noRoof): the ones drawn by hand, and the
// stands of Lane Stadium, which are rows of seats and not a roof.
const noRoof = new Set(config.noRoof ?? []);
export const hasRoof = (id) => !isSkipped(id, noRoof);

export function outlineList(model) {
  const buildings = model.buildings.filter((b) => hasRoof(b.id)).map((b) => {
    const rings = outlineRings(b);
    return {
      id: b.id, key: outlineKey(rings), name: b.name, k: b.k, h: b.mapH ?? b.h, source: b.mapSource ?? b.source, lv: b.lv, y: b.y, y0: b.y0,
      area: Math.round(b.area), rings, ...(b.new ? { new: true } : {}),
    };
  });
  buildings.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    v: 1,
    // the scan's own datum: NAD83(2011), which agrees with the map's within a few centimetres here
    origin: { e: config.origin.e, n: config.origin.n, epsg: 6346 },
    ground: { file: basename(GRID_FILE), width: G.width, height: G.height, minX: G.minX, minZ: G.minZ, step: config.bakeStep, zero: model.originElevM },
    buildings,
  };
}

export function outlinesStage(model) {
  const list = outlineList(model);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(OUTLINES_FILE, JSON.stringify(list));
  console.log(`outlines: ${list.buildings.length} of ${model.buildings.length} buildings written to tools/cache/${basename(OUTLINES_FILE)}`);
}
