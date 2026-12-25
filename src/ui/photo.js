// photo.js: the aerial photo of the map screen: which file a view takes and what part of it is drawn. No DOM. The files
// are made by tools/photo.py and lie in public/data/photo/.
import { CAMPUS_BOUNDS } from './places.js';

export const PHOTO_CREDIT = 'Aerial photo: USDA NAIP 2023, via USGS';

// The share of a picture's ground on the campus square: from ALL the sharper campus photo does alone, and from MOST it
// is laid over the town's.
const ALL = 0.95, MOST = 0.5;

// [{ file, bounds }, ...], the lower first, for a picture of `shown`: the campus photo where that covers it, else the
// whole town's, which is `world`; a phone (`smooth`) gets the small one.
export function photoFor(shown, world, smooth) {
  const c = CAMPUS_BOUNDS;
  const width = Math.min(shown.maxX, c.maxX) - Math.max(shown.minX, c.minX);
  const depth = Math.min(shown.maxZ, c.maxZ) - Math.max(shown.minZ, c.minZ);
  const share = (Math.max(0, width) * Math.max(0, depth)) / ((shown.maxX - shown.minX) * (shown.maxZ - shown.minZ));
  const campus = { file: 'campus.webp', bounds: c };
  if (share >= ALL) return [campus];
  const town = { file: smooth ? 'town-small.webp' : 'town.webp', bounds: world };
  return share >= MOST ? [town, campus] : [town];
}

// The part of a width x height picture of `bounds` that shows `shown`: [x, y, width, height] in its pixels.
export function cutOut(bounds, shown, width, height) {
  const x = width / (bounds.maxX - bounds.minX), z = height / (bounds.maxZ - bounds.minZ);
  return [(shown.minX - bounds.minX) * x, (shown.minZ - bounds.minZ) * z, (shown.maxX - shown.minX) * x, (shown.maxZ - shown.minZ) * z];
}
