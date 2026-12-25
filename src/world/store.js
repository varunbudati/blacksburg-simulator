// store.js: the one place ground height comes from. Pure data: no three.js and no DOM, so Node tests can load it.
//
// makeStore(manifest, farPack) builds the store from the parsed manifest and the coarse pack. loadWorld(baseUrl) is the
// thin wrapper that fetches both and adds fetchTile(key, signal), which the streamer uses to download tile heights, and
// fetchOverview(), fetchFood() and fetchPhoto() for the map and fetchRoads() for the road graph. A request that stops sending bytes is given up: every failed one carries `download: true`,
// and one given up for that reason `stalled: true` too.
import { readPack } from '../shared/binpack.js';
import { latticeHeight } from '../shared/heightfield.js';
import { pointInRings, pointInside } from '../shared/poly.js';
import { ceilingAt, BAND_REACH } from '../shared/tiledata.js';
import { MOVE } from '../shared/move.js';
import { makeSolids } from './solids.js';
import { tileOf, tileKey, parseKey, inRange, tileOrigin, TILE_SIZE } from '../shared/tilegrid.js';
import { RAIL, knownRoads } from '../shared/road.js';

const NEAR_N = 65; // heights per side of a tile: 64 cells of 4 m, plus the shared edge
export const IDLE_LIMIT_MS = 20_000; // how long a request may go without a byte: a slow connection may take longer in all
const PARAPET = 0.9; // how high road-mesh.js draws a deck's parapet

// A deck parapet among a tile's rails is a low wall to the camera; piers and shores, which hold everything below them,
// are not. The rails of one set run end to end, so its ring goes along them and back, and has no inside.
const parapets = new WeakMap(); // set -> the ring, with the `top` the camera looks over
function parapetOf(set) {
  if (!Number.isFinite(set.y0)) return null;
  let ring = parapets.get(set);
  if (!ring) {
    const w = set.walls;
    ring = [w[0], w[1]];
    for (let i = 0; i < w.length; i += 4) ring.push(w[i + 2], w[i + 3]);
    for (let i = w.length - 4; i > 0; i -= 4) ring.push(w[i], w[i + 1]);
    ring.top = set.y1 - RAIL.above + PARAPET;
    parapets.set(set, ring);
  }
  return ring;
}

// Land-cover kinds by the class number in far.bin's `cover` array.
export const COVER_KINDS = ['grass', 'wood', 'water', 'pitch', 'paving', 'parking', 'building'];
// Where areas overlap the later one wins, in this order (the ground paint uses the same). Building beats all of them.
export const AREA_ORDER = ['grass', 'wood', 'pitch', 'parking', 'paving', 'water'];

export function makeStore(manifest, farPack) {
  const { tileRange: r } = manifest;
  const tileSize = manifest.tileSize || TILE_SIZE;
  // The coarse land may reach past the area, and the area may have holes: tiles the manifest does not list have no
  // files and are plain land.
  const farRange = manifest.farRange || r;
  const listed = manifest.tiles ? new Set(Object.keys(manifest.tiles)) : null;
  const has = listed ? key => listed.has(key) : key => inRange(...parseKey(key), r);
  const nearStep = manifest.nearStep || 4, farStep = manifest.farStep || 16;
  const far = farPack.arrays.h, { nx, nz, x0, z0 } = farPack.meta;
  const tiles = new Map();
  const worldBounds = { minX: r.tx0 * tileSize, maxX: (r.tx1 + 1) * tileSize, minZ: r.tz0 * tileSize, maxZ: (r.tz1 + 1) * tileSize };

  let lowest = Infinity;
  for (let i = 0; i < far.length; i++) if (far[i] < lowest) lowest = far[i];

  // The 16 m grid; positions outside it use the nearest edge value.
  const farHeightAt = (x, z) => latticeHeight(far, nx, farStep, x - x0, z - z0, nz);

  // The 4 m value of the tile that holds the point where `heightsOf(key)` has its heights, the 16 m value everywhere else.
  // Outside the area it is the nearest edge value.
  const groundOf = heightsOf => (x, z) => {
    let [tx, tz] = tileOf(x, z);
    tx = Math.min(Math.max(tx, r.tx0), r.tx1);
    tz = Math.min(Math.max(tz, r.tz0), r.tz1);
    const heights = heightsOf(tileKey(tx, tz));
    if (!heights) return farHeightAt(x, z);
    const [ox, oz] = tileOrigin(tx, tz);
    return latticeHeight(heights, NEAR_N, nearStep, x - ox, z - oz);
  };
  const heightAt = groundOf(key => tiles.get(key)?.heights); // of the tiles the streamer holds
  // The same from heights held by the caller, a Map of tile key to Int16Array.
  const groundFrom = held => groundOf(key => held.get(key));

  const cover = farPack.arrays.cover;

  // The land-cover kind at a point: from the tile's own areas where its JSON is loaded, from the 16 m class grid
  // otherwise. Buildings are not part of the tile areas, so under a loaded tile this answers for the ground only.
  // No allocation: it is called for collision.
  const coverAt = (x, z) => {
    const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize);
    const t = tx < r.tx0 || tx > r.tx1 || tz < r.tz0 || tz > r.tz1 ? undefined : tiles.get(tileKey(tx, tz));
    if (t && t.json) {
      const lx = (x - tx * tileSize) * 10, lz = (z - tz * tileSize) * 10; // the tile JSON is in decimetres
      const areas = t.json.a;
      let best = 0;
      for (let i = 0; i < areas.length; i++) {
        const rank = AREA_ORDER.indexOf(areas[i].k);
        if (rank >= best && rank > 0 && pointInRings(areas[i].r, lx, lz)) best = rank;
      }
      return AREA_ORDER[best];
    }
    if (!cover) return 'grass';
    const i = Math.min(Math.max(Math.round((x - x0) / farStep), 0), nx - 1);
    const j = Math.min(Math.max(Math.round((z - z0) / farStep), 0), nz - 1);
    return COVER_KINDS[cover[j * nx + i]] || 'grass';
  };

  // ---- Collision queries. The 3 x 3 tiles around a point are looked up once per tile and kept until a tile is added
  // or removed, so a movement substep allocates nothing.
  let version = 0;
  const EMPTY = new Float32Array(0);
  const around = { tx: NaN, tz: NaN, version: -1, tiles: [], walls: [] };
  const surfaces = []; // filled afresh by surfacesNear
  const boomWalls = []; // and this by boomWallsNear
  const railed = []; // and this by wallsNear, where a tile has rails
  const low = []; // and this by lowNear
  const nearTiles = (x, z) => {
    const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize);
    if (around.tx !== tx || around.tz !== tz || around.version !== version) {
      around.tx = tx; around.tz = tz; around.version = version;
      around.tiles.length = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const t = tiles.get(tileKey(tx + dx, tz + dz)); if (t) around.tiles.push(t); }
      around.walls.length = 0;
      for (const t of around.tiles) around.walls.push(t.walls || EMPTY);
    }
    return around;
  };

  // The wall arrays of the 3 x 3 tiles around a point. A tile whose walls were replaced since the lookup is picked up.
  // With the height `y` of the feet, also the rails that hold it (`ranged` of a tile: deck parapets, piers and shores
  // under a deck, see roadRails). The list is reused.
  const wallsNear = (x, z, y) => {
    const a = nearTiles(x, z);
    for (let i = 0; i < a.tiles.length; i++) { const w = a.tiles[i].walls || EMPTY; if (w !== a.walls[i]) a.walls[i] = w; }
    return withRails(a.tiles, a.walls, railed, y);
  };

  // `walls`, or, where rails hold `y`, a copy of it in `into` with them added. Parapets no higher than `over` are left out.
  const withRails = (near, walls, into, y, over = -Infinity) => {
    let out = walls;
    for (let i = 0; i < near.length; i++) {
      const list = near[i].ranged;
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        if (!(y >= list[k].y0 && y <= list[k].y1)) continue;
        if (parapetOf(list[k])?.top <= over) continue;
        if (out === walls && walls !== into) {
          into.length = walls.length;
          for (let n = 0; n < walls.length; n++) into[n] = walls[n];
        }
        out = into;
        into.push(list[k].walls);
      }
    }
    return out;
  };

  // The same without the low walls, which the camera looks over. A low wall with `from` is only low to a player at that
  // height `y` or above: from further below it is in this list too. A deck's parapet is left out too, unless its top is
  // over `over`, the highest the camera can clear there. The list is reused: read it before the next call.
  const boomWallsNear = (x, z, y, over = Infinity) => {
    const a = nearTiles(x, z);
    boomWalls.length = a.tiles.length;
    for (let i = 0; i < a.tiles.length; i++) boomWalls[i] = a.tiles[i].boomWalls || a.tiles[i].walls || EMPTY;
    for (let i = 0; i < a.tiles.length; i++) {
      const list = a.tiles[i].fromWalls;
      if (list) for (let k = 0; k < list.length; k++) if (y < list[k].from) boomWalls.push(list[k].walls);
    }
    return withRails(a.tiles, boomWalls, boomWalls, y, over);
  };

  // The low wall rings of the 3 x 3 tiles around a point, each with its `top`, without those that are not low from the
  // height `y`, and the parapets of the deck that `y` is on. The list is reused.
  const lowNear = (x, z, y) => {
    const a = nearTiles(x, z);
    low.length = 0;
    for (let i = 0; i < a.tiles.length; i++) {
      const list = a.tiles[i].low;
      if (list) for (let k = 0; k < list.length; k++) if (!(y < list[k].from)) low.push(list[k]);
      const rails = a.tiles[i].ranged;
      if (rails) for (let k = 0; k < rails.length; k++) if (y >= rails[k].y0 && y <= rails[k].y1 && parapetOf(rails[k])) low.push(parapetOf(rails[k]));
    }
    return low;
  };

  // The walkable decks, ramps and roads under or over a point, from the 3 x 3 tiles around it (landmarks and the road
  // layer put them there; a tile's roads are one surface, `roadSurface`). One
  // that carries its `box` ([minX, minZ, maxX, maxZ]) is left out when the point is outside it. The list is reused: read
  // it before the next call.
  const surfacesNear = (x, z) => {
    const a = nearTiles(x, z);
    surfaces.length = 0;
    for (let i = 0; i < a.tiles.length; i++) {
      const list = a.tiles[i].surfaces;
      if (list) {
        for (let k = 0; k < list.length; k++) {
          const b = list[k].box;
          if (!b || (x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3])) surfaces.push(list[k]);
        }
      }
      const road = a.tiles[i].roadSurface;
      if (road && x >= road.box.minX && z >= road.box.minZ && x <= road.box.maxX && z <= road.box.maxZ) surfaces.push(road);
    }
    return surfaces;
  };

  // Records with passages, with a padded box around their bands, per tile: ceilingAt skips most of them without work.
  const passCache = new WeakMap();
  const passRecords = t => {
    let c = passCache.get(t);
    if (!c || c.records !== t.records) {
      const list = [];
      for (const rec of t.records || []) {
        if (!rec.gaps.length) continue;
        const e = { rec, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
        for (const g of rec.gaps) {
          const pad = g.w / 2 + BAND_REACH + 0.2;
          e.minX = Math.min(e.minX, g.ax, g.bx) - pad; e.maxX = Math.max(e.maxX, g.ax, g.bx) + pad;
          e.minZ = Math.min(e.minZ, g.az, g.bz) - pad; e.maxZ = Math.max(e.maxZ, g.az, g.bz) + pad;
        }
        list.push(e);
      }
      c = { records: t.records, list };
      passCache.set(t, c);
    }
    return c.list;
  };

  // The ceiling over the point, or null: the highest passage ceiling among the records of the 3 x 3 tiles (a record with
  // `ownCeil` gives none: its landmark says what is over it), for feet at `y` the underside of a road deck more than
  // DECK.head over them, and the landmarks' own ceilings over the point ({ ring, y, box }), whichever is lowest.
  const DECK = { thick: 1, head: 1 };
  const underside = (a, x, z, y) => {
    let low = null;
    for (let i = 0; i < a.tiles.length; i++) {
      const road = a.tiles[i].roadSurface;
      if (!road) continue;
      // from the top down, past what is over the deck
      for (let n = 0, maxY = Infinity; n < 4 && road.heightAt(x, z, maxY) > y + DECK.head; n++) {
        const hit = road.at(x, z, maxY);
        if (hit.kind === 'deck' && (low === null || hit.h - DECK.thick < low)) low = hit.h - DECK.thick;
        maxY = hit.h - 0.5;
      }
    }
    return low;
  };
  const ceilingAtPoint = (x, z, y) => {
    const a = nearTiles(x, z);
    let best = null;
    for (let i = 0; i < a.tiles.length; i++) {
      const list = passRecords(a.tiles[i]);
      for (let k = 0; k < list.length; k++) {
        const e = list[k];
        if (e.rec.ownCeil || x < e.minX || x > e.maxX || z < e.minZ || z > e.maxZ) continue;
        const c = ceilingAt(e.rec.gaps, x, z);
        if (c !== null && (best === null || c > best)) best = c;
      }
    }
    const deck = y === undefined ? null : underside(a, x, z, y);
    if (deck !== null && (best === null || deck < best)) best = deck;
    for (let i = 0; i < a.tiles.length; i++) {
      const list = a.tiles[i].ceilings;
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const c = list[k], b = c.box;
        if (b && (x < b[0] || z < b[1] || x > b[2] || z > b[3])) continue;
        if ((best === null || c.y < best) && pointInRings([c.ring], x, z)) best = c.y;
      }
    }
    return best;
  };

  // What a record is solid as: its footprint with its passages, or the outline a landmark gave in their place
  // (rec.solid = { rings, gaps }). `gaps` of the record itself still give the passage ceilings.
  const solid = rec => rec.solid || rec;

  // True where the feet at `y` are on a road deck of this tile; without `y`, where there is one at all, which is where a
  // jump there lands.
  const onDeck = (tile, x, z, y) => {
    const hit = tile.roadSurface?.at(x, z, y === undefined ? Infinity : y + MOVE.STEP_UP);
    return hit?.kind === 'deck' && !(hit.h < y - MOVE.STEP_UP);
  };

  // Whether the point is within the box of these rings: outside it nothing is inside them, and most rings of nine tiles
  // are nowhere near. Cars ask `inside` many times a frame.
  const ringBoxes = new WeakMap();
  const inBox = (rings, x, z) => {
    let b = ringBoxes.get(rings);
    if (!b) {
      b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const f of rings) {
        for (let i = 0; i < f.length; i += 2) {
          b[0] = Math.min(b[0], f[i]); b[1] = Math.min(b[1], f[i + 1]);
          b[2] = Math.max(b[2], f[i]); b[3] = Math.max(b[3], f[i + 1]);
        }
      }
      ringBoxes.set(rings, b);
    }
    return x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3];
  };

  // True inside a building footprint (not in a passage band) of the 3 x 3 tiles, or inside the outer ring of a water area
  // of the tile that holds the point, unless on a deck over it. A water island counts: nothing connects it to the shore.
  const inside = (x, z, y) => {
    const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize);
    const own = tiles.get(tileKey(tx, tz));
    if (own && own.json && own.json.a) {
      const lx = (x - tx * tileSize) * 10, lz = (z - tz * tileSize) * 10;
      for (const area of own.json.a) if (area.k === 'water' && inBox(area.r, lx, lz) && pointInRings([area.r[0]], lx, lz) && !onDeck(own, x, z, y)) return true;
    }
    const a = nearTiles(x, z);
    for (let i = 0; i < a.tiles.length; i++) {
      const recs = a.tiles[i].records;
      if (!recs) continue;
      for (let k = 0; k < recs.length; k++) {
        const rec = solid(recs[k]);
        if (inBox(rec.rings, x, z) && pointInRings(rec.rings, x, z) && !(rec.gaps.length && ceilingAt(rec.gaps, x, z) !== null)) return true;
      }
    }
    return false;
  };

  // The outer ring of the building footprint (not a passage band) that holds the point, or null.
  const footprintAt = (x, z) => {
    const a = nearTiles(x, z);
    for (let i = 0; i < a.tiles.length; i++) {
      for (const record of a.tiles[i].records || []) {
        const rec = solid(record);
        if (!pointInRings(rec.rings, x, z) || (rec.gaps.length && ceilingAt(rec.gaps, x, z) !== null)) continue;
        // A landmark's outline can be several separate rings: the one that holds the point.
        return record.solid ? rec.rings.find(r => pointInRings([r], x, z)) || rec.rings[0] : rec.rings[0];
      }
    }
    return null;
  };

  // True anywhere within a building's outer ring, courtyards and passages included: nobody is sent there by the map.
  const inOutline = (x, z) => {
    const a = nearTiles(x, z);
    for (let i = 0; i < a.tiles.length; i++) {
      for (const rec of a.tiles[i].records || []) {
        if (rec.solid ? pointInRings(rec.solid.rings, x, z) : pointInRings([rec.rings[0]], x, z)) return true;
      }
    }
    return false;
  };

  const record = id => {
    for (const t of tiles.values()) for (const rec of t.records || []) if (rec.id === id) return rec;
    return null;
  };

  const edgeDistance = (rings, x, z) => {
    let best = Infinity;
    for (const f of rings) {
      for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
        const dx = f[i] - f[j], dz = f[i + 1] - f[j + 1], l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - f[j]) * dx + (z - f[j + 1]) * dz) / l2)) : 0;
        best = Math.min(best, Math.hypot(x - f[j] - dx * t, z - f[j + 1] - dz * t));
      }
    }
    return best;
  };

  // A point strictly inside the record's footprint and outside its passage bands, as far from the edges as the search finds;
  // null when its tile is not loaded or no such point exists.
  const pointInsideRecord = id => {
    const found = record(id);
    if (!found) return null;
    const rec = solid(found);
    const ok = (x, z) => pointInRings(rec.rings, x, z) && !(rec.gaps.length && ceilingAt(rec.gaps, x, z) !== null);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < rec.rings[0].length; i += 2) {
      minX = Math.min(minX, rec.rings[0][i]); maxX = Math.max(maxX, rec.rings[0][i]);
      minZ = Math.min(minZ, rec.rings[0][i + 1]); maxZ = Math.max(maxZ, rec.rings[0][i + 1]);
    }
    const candidates = [pointInside(rec.rings)];
    for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) candidates.push([minX + ((maxX - minX) * (i + 0.5)) / 17, minZ + ((maxZ - minZ) * (j + 0.5)) / 17]);
    let best = null, bestD = 0;
    for (const c of candidates) {
      if (!ok(c[0], c[1])) continue;
      const d = edgeDistance(rec.rings, c[0], c[1]);
      if (d > bestD) { bestD = d; best = c; }
    }
    return best;
  };

  // What moves bumps into: see solids.js.
  const solids = makeSolids({ tiles, tileSize, worldBounds, heightAt, nearTiles, wallsNear, version: () => version });

  return {
    ...solids,
    manifest, worldBounds, farRange, has, coverAt, wallsNear, boomWallsNear, lowNear, surfacesNear, inside, inOutline, footprintAt, ceilingAt: ceilingAtPoint, pointInside: pointInsideRecord, record,
    lowestY: lowest / 100,            // the lowest coarse height, in metres
    heightAt, farHeightAt, groundFrom,
    far: { h: far, nx, nz, x0, z0, step: farStep, cover, boxes: farPack.arrays.boxes, tileStart: farPack.arrays.tileStart },
    tile: key => tiles.get(key),
    tilesNear: (x, z) => nearTiles(x, z).tiles, // the loaded ones of the 3 x 3 round a point; the list is reused
    addTile: (key, data) => { tiles.set(key, data); version++; },
    removeTile: key => { tiles.delete(key); version++; },
    fetchTile: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchOverview: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchRoads: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchFood: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchPhoto: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchWalk: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
    fetchTraffic: () => Promise.reject(new Error('this store has no network')), // replaced by loadWorld
  };
}

// The whole body of one file. A plain controller and timer: some phones with WebGL 2 lack AbortSignal.any and .timeout.
// The timer starts again whenever bytes arrive. A browser without response streams cannot tell, so there it limits the
// whole request.
export async function getBytes(url, what, idleMs, { signal, ...options } = {}) {
  const request = new AbortController();
  const stop = () => request.abort();
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', stop);
  let stalled = false, timer;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stalled = true; stop(); }, idleMs);
  };
  wait();
  try {
    const res = await fetch(url, { ...options, signal: request.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body?.getReader) return await res.arrayBuffer();
    const reader = res.body.getReader(), chunks = [];
    let length = 0;
    for (;;) {
      wait();
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
    }
    const all = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
    return all.buffer;
  } catch (cause) {
    const e = new Error(`${what}: ${stalled ? `no data for ${idleMs / 1000} s` : cause.message}`, { cause });
    e.download = true;
    if (stalled) e.stalled = true;
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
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

// `idleLimitMs` is how long a request may go without a byte; the store keeps it, and it can be changed later.
export async function loadWorld(baseUrl, { idleLimitMs = IDLE_LIMIT_MS } = {}) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const data = `${base}data/`;
  const manifest = JSON.parse(new TextDecoder().decode(await getBytes(`${data}manifest.json`, 'manifest', idleLimitMs, { cache: 'no-cache' })));
  const v = `?v=${encodeURIComponent(manifest.bakedAt)}`;
  const farBytes = await getBytes(`${data}far.bin${v}`, 'far.bin', idleLimitMs);
  // readPack does no bounds checks, so a truncated download is refused here.
  if (packSize(farBytes) < 0 || farBytes.byteLength < packSize(farBytes)) throw new Error('far.bin is incomplete');
  const farPack = readPack(farBytes);
  // A page or a far.bin kept from another release would give heights that are not numbers. A reload fetches both again.
  const { v: format, nx, nz } = farPack.meta;
  if ((format !== 2 && format !== 3) || farPack.arrays.h.length !== nx * nz) {
    throw Object.assign(new Error('The map has been updated. Reload the page.'), { stale: true });
  }
  const store = makeStore(manifest, farPack);
  store.idleLimitMs = idleLimitMs;
  const get = (path, what, options) => getBytes(`${data}${path}${v}`, what, store.idleLimitMs, options);
  // The simplified map of the whole area, for the minimap and the map screen.
  store.fetchOverview = async () => {
    const json = JSON.parse(new TextDecoder().decode(await get('overview.json', 'overview.json')));
    if (!json || !Array.isArray(json.b) || !Array.isArray(json.p) || !Array.isArray(json.a)) throw new Error('overview.json: bad json');
    return json;
  };
  // The places to eat, for the map screen.
  store.fetchFood = async () => {
    const json = JSON.parse(new TextDecoder().decode(await get('food.json', 'food.json')));
    if (!json || json.v !== 1 || typeof json.date !== 'string' || !Array.isArray(json.spots) || (json.shops !== undefined && !Array.isArray(json.shops))) throw new Error('food.json: bad json');
    return json;
  };
  // A file of the aerial photo of the map screen (ui/photo.js). Asked for only when the photo is.
  store.fetchPhoto = file => get(`photo/${file}`, `photo ${file}`);
  // The town's road graph (nodes, edges, lane turns and turn restrictions). main.js asks for it once, for the far roads.
  store.fetchRoads = async () => {
    const json = JSON.parse(new TextDecoder().decode(await get('roads.graph.json', 'roads.graph.json')));
    if (!json || json.v !== 1 || !Array.isArray(json.n) || !Array.isArray(json.e)) throw new Error('roads.graph.json: bad json');
    return json;
  };
  // The graph of the mapped walks (walk.graph.json, see shared/walk-graph.js), for the people: its parsed JSON.
  store.fetchWalk = async () => {
    const json = JSON.parse(new TextDecoder().decode(await get('walk.graph.json', 'walk.graph.json')));
    if (!json || json.v !== 1 || !Array.isArray(json.n) || !Array.isArray(json.e) || !Array.isArray(json.p)) throw new Error('walk.graph.json: bad json');
    return json;
  };
  // What the traffic adds to the road graph (traffic.json, see shared/lanes.js): its parsed JSON.
  store.fetchTraffic = async () => {
    const json = JSON.parse(new TextDecoder().decode(await get('traffic.json', 'traffic.json')));
    if (!json || json.v !== 1 || !Array.isArray(json.off) || !Array.isArray(json.j)) throw new Error('traffic.json: bad json');
    return json;
  };
  // Both files of a tile, with the same ?v= rule; the tile fails if either does. A road record of another version (a page
  // kept from before an update) is taken out, so that nothing reads it by the wrong rules.
  let toldOfRoads = false;
  store.fetchTile = async (key, signal) => {
    const [bytes, jsonBytes] = await Promise.all([
      get(`t/${key}.h.bin`, `tile ${key}`, { signal }),
      get(`t/${key}.json`, `tile ${key} json`, { signal }),
    ]);
    const broken = why => Object.assign(new Error(`tile ${key}: ${why}`), { download: true });
    if (bytes.byteLength !== NEAR_N * NEAR_N * 2) throw broken('wrong size');
    let json = null;
    try { json = JSON.parse(new TextDecoder().decode(jsonBytes)); } catch { /* cut short */ }
    if (!json || !Array.isArray(json.a) || !Array.isArray(json.p)) throw broken('bad json');
    if (!knownRoads(json.r)) {
      delete json.r;
      if (!toldOfRoads) console.warn(`tile ${key}: its road record is of a version this page does not know, so roads are not drawn. Reload the page.`);
      toldOfRoads = true;
    }
    return { heights: new Int16Array(bytes), json };
  };
  return store;
}
