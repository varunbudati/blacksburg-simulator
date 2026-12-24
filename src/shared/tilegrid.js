export const TILE_SIZE = 256;
// Paths and land-cover areas are clipped to each tile plus this margin (metres). The bake and the collision walls share it.
export const CLIP_MARGIN = 8;

export const tileOf = (x, z) => [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
export const tileKey = (tx, tz) => `${tx}_${tz}`;
export function parseKey(key) {
  const [a, b] = key.split('_');
  return [Number(a), Number(b)];
}
export const tileOrigin = (tx, tz) => [tx * TILE_SIZE, tz * TILE_SIZE];
export const inRange = (tx, tz, r) => tx >= r.tx0 && tx <= r.tx1 && tz >= r.tz0 && tz <= r.tz1;

// Keys within `radius` tiles (Chebyshev) of (tx, tz) and inside the range, nearest first. `has(key)`, when given, leaves
// out the tiles without files.
export function nearSet(tx, tz, radius, tileRange, has) {
  const list = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!inRange(tx + dx, tz + dz, tileRange) || (has && !has(tileKey(tx + dx, tz + dz)))) continue;
      list.push({ key: tileKey(tx + dx, tz + dz), cheb: Math.max(Math.abs(dx), Math.abs(dz)), sq: dx * dx + dz * dz });
    }
  }
  list.sort((p, q) => p.cheb - q.cheb || p.sq - q.sq || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  return list.map((p) => p.key);
}

export function updateLoaded(loaded, tx, tz, radius, tileRange, has) {
  const load = nearSet(tx, tz, radius, tileRange, has).filter((k) => !loaded.has(k));
  const unload = [];
  for (const k of loaded) {
    const [kx, kz] = parseKey(k);
    if (Math.max(Math.abs(kx - tx), Math.abs(kz - tz)) > radius + 1) unload.push(k);
  }
  return { load, unload };
}
