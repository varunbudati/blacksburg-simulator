// The shipped tiles that the data tests load, as file names. A town is too much to load in every test file, so past the
// campus's tiles they take every 8th, and all the tiles round every place, so that a place is tested in its surroundings.
import { readFileSync } from 'node:fs';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';
import { nearSet, tileOf, parseKey } from '../../src/shared/tilegrid.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

export function shippedTiles() {
  const config = read('world.config.json'), { tiles } = read('public/data/manifest.json');
  const keys = Object.keys(tiles);
  const full = config.treeCap?.full; // the campus's tiles; without one the area is small enough to load whole
  if (!full) return keys.map((k) => `${k}.json`).sort();
  const campus = (k) => { const [tx, tz] = parseKey(k); return tx >= full.tx0 && tx <= full.tx1 && tz >= full.tz0 && tz <= full.tz1; };
  const { toWorld } = makeProjector(config);
  const picked = new Set([...keys.filter(campus), ...keys.filter((k) => !campus(k)).filter((_, i) => i % 8 === 0)]);
  for (const place of PLACES) {
    for (const k of nearSet(...tileOf(...toWorld(place.lat, place.lon)), 2, config.tileRange)) if (tiles[k]) picked.add(k);
  }
  return [...picked].map((k) => `${k}.json`).sort();
}
