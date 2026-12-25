// food.mjs: the places to eat and drink, and the shops and theaters, of the town for the map screen: a map query of their
// own, one row per place, and a spot before each door to arrive at. The town is not re-baked for them; run `npm run food`
// again after a re-bake.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './http.mjs';
import { OVERPASS_URL, overpassBox, checkCachedBox } from './overpass.mjs';
import { CACHE, DATA, config } from './terrain.mjs';
import { readPack } from '../../src/shared/binpack.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { decodeRoads, roadSurface } from '../../src/shared/road.js';
import { pointInRings, ringArea } from '../../src/shared/poly.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { makeProjector } from '../../src/shared/geo.js';
import { MOVE } from '../../src/shared/move.js';
import { personal } from './names.mjs';
import { makeStore } from '../../src/world/store.js';
import { surroundings, frontOf } from '../../src/realistic/site.js';
import { RealBatch } from '../../src/realistic/batch.js';
import { addParts } from '../../src/realistic/parts.js';
import { dressFor } from '../../src/realistic/rules.js';
import { addBuilding } from '../../src/world/buildings.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { PLACES, arrivalPoint, arrivalBlocked, poorFooting } from '../../src/ui/places.js';
import { SIGNS } from '../../src/realistic/signs-data.js';

export const KINDS = ['restaurant', 'cafe', 'bar', 'pub', 'fast food', 'ice cream', 'bakery', 'food court', 'brewery'];
export const AREAS = ['campus', 'downtown', 'north', 'south', 'west', 'other'];
const KIND_OF = { restaurant: 'restaurant', cafe: 'cafe', bar: 'bar', biergarten: 'bar', pub: 'pub', fast_food: 'fast food', ice_cream: 'ice cream', food_court: 'food court' };

// The words for shops and shows, by the map's tags. What is not named here is not listed.
const SHOP_WORDS = [
  ['shop', { books: 'books', clothes: 'clothes', boutique: 'clothes', shoes: 'clothes', gift: 'gifts', jewelry: 'jewelry', music: 'music', musical_instrument: 'music',
    bicycle: 'bicycles', sports: 'sports', outdoor: 'outdoor', art: 'art', craft: 'crafts', frame: 'frames', video_games: 'games', games: 'games', wine: 'wine',
    health_food: 'food shop', confectionery: 'food shop', chocolate: 'food shop', deli: 'food shop', cheese: 'food shop', greengrocer: 'food shop',
    supermarket: 'market', convenience: 'market', florist: 'flowers', garden_centre: 'garden', country_store: 'garden', pet: 'pets',
    interior_decoration: 'home', furniture: 'home', houseware: 'home', carpet: 'home', camera: 'cameras' }],
  ['amenity', { cinema: 'cinema', theatre: 'theater', arts_centre: 'theater' }],
  ['tourism', { museum: 'museum', gallery: 'gallery' }],
  ['leisure', { amusement_arcade: 'arcade' }],
];
export const SHOP_KINDS = [...new Set(SHOP_WORDS.flatMap(([, words]) => Object.values(words)))];

const FILE = `${CACHE}food.json`, BOX_FILE = `${CACHE}food.box.json`;
const OVERRIDES = fileURLToPath(new URL('../food-overrides.json', import.meta.url));
const FRONTS_DATA = new URL('../../src/realistic/fronts-data.js', import.meta.url);
const OUT_FILE = `${DATA}food.json`;
const POLICY = { attempts: 8, firstPauseMs: 5000, maxPauseMs: 60000, timeoutMs: 200000 };

// -- the map's answer -----------------------------------------------------------------------

export function foodQuery(cfg = config) {
  const [s, w, n, e] = overpassBox(cfg);
  return `[out:json][timeout:180][bbox:${s},${w},${n},${e}];
(
  nwr["amenity"~"^(restaurant|cafe|bar|pub|fast_food|ice_cream|food_court|biergarten)$"];
  nwr["craft"="brewery"];
  nwr["shop"];
  nwr["amenity"~"^(cinema|theatre|arts_centre)$"];
  nwr["tourism"~"^(museum|gallery)$"];
  nwr["leisure"="amusement_arcade"];
);
out center tags;`;
}

function checkFood(buffer) {
  let json;
  try { json = JSON.parse(buffer.toString('utf8')); } catch { throw new Error('the Overpass answer is not JSON'); }
  if (json.remark) throw new Error(`the Overpass answer has a remark: ${String(json.remark).slice(0, 200)}`);
  if (!json.osm3s?.timestamp_osm_base || !(json.elements?.length >= 50)) throw new Error('the Overpass answer is incomplete');
  return json;
}

async function download({ offline, refresh }) {
  const cached = existsSync(FILE), box = overpassBox();
  if (offline && !cached) throw new Error('--offline: tools/cache/food.json is missing. Run once without --offline.');
  if (cached && (offline || !refresh)) {
    console.log('food: using tools/cache/food.json');
    checkCachedBox(BOX_FILE, config, box, 'food.json');
    return checkFood(readFileSync(FILE));
  }
  console.log(`food: POST ${OVERPASS_URL} (box ${box.join(', ')})`);
  const buf = await fetchWithRetry(
    OVERPASS_URL,
    { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(foodQuery())}` },
    { ...POLICY, validate: checkFood },
  );
  mkdirSync(CACHE, { recursive: true });
  rmSync(BOX_FILE, { force: true }); // never an old box beside a new download
  writeFileSync(FILE, buf);
  writeFileSync(BOX_FILE, `${JSON.stringify(box)}\n`);
  return checkFood(buf);
}

// The named places that are still in business, of the kinds kindOf gives. `lat, lon` of a way or relation is its centre.
function named(json, kindOf) {
  const out = [];
  for (const e of json.elements) {
    const tags = e.tags ?? {};
    const kind = kindOf(tags);
    const gone = tags.disused === 'yes' || tags.abandoned === 'yes' || Object.keys(tags).some((k) => /^(disused|was):(amenity|shop|craft|tourism|leisure)$/.test(k));
    const name = tags.name?.trim(), at = e.center ?? e;
    if (!kind || !name || gone || !Number.isFinite(at.lat)) continue;
    const street = tags['addr:street'] ?? '';
    out.push({ id: `${e.type[0]}${e.id}`, name, kind, lat: at.lat, lon: at.lon, street, address: street && tags['addr:housenumber'] ? `${tags['addr:housenumber']} ${street}` : street });
  }
  return out;
}

const eating = (tags) => KIND_OF[tags.amenity] ?? (tags.shop === 'bakery' || tags.shop === 'pastry' ? 'bakery' : tags.craft === 'brewery' ? 'brewery' : null);

export const parsePlaces = (json) => named(json, eating);

// Shops and shows that are not places to eat. A brand tag marks a chain; a title marks a person's own name.
export const parseShops = (json) => named(json, (tags) => (eating(tags) || tags.brand || tags['brand:wikidata'] || personal(tags.name ?? '') ? null
  : SHOP_WORDS.map(([key, words]) => words[tags[key]]).find(Boolean)));

const SAME = 25; // m: the same name this close is one place mapped twice

// Doubles become one (a way or relation before a node), and then closed places go, whichever of the two was listed.
export function onePerPlace(list, closed) {
  const rank = (p) => (p.id[0] === 'n' ? 1 : 0);
  const kept = [];
  for (const p of [...list].sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const twin = kept.find((q) => q.name.trim().toLowerCase() === p.name.trim().toLowerCase()
      && (Math.hypot(p.x - q.x, p.z - q.z) <= SAME || (p.building !== null && p.building === q.building)));
    if (twin) twin.ids.push(p.id);
    else kept.push({ ...p, ids: [p.id] });
  }
  const isThere = (c) => kept.some((p) => p.ids.includes(c.id));
  const gone = closed.filter(isThere);
  return { places: kept.filter((p) => !gone.some((c) => p.ids.includes(c.id))), gone, missing: closed.filter((c) => !isThere(c)) };
}

// `list` without what is also in `listed` (the same name close by, or in one building) or has a name in `known`.
export function apart(list, listed, known) {
  const low = (name) => name.trim().toLowerCase();
  return list.filter((p) => !known.includes(low(p.name)) && !listed.some((q) => low(q.name) === low(p.name)
    && (Math.hypot(p.x - q.x, p.z - q.z) <= SAME || (p.building !== null && p.building === q.building))));
}

export function areaOf(x, z, campus) {
  if (pointInRings([campus], x, z)) return 'campus';
  if (x >= 340 && x <= 1150 && z >= -700 && z <= 90) return 'downtown';
  if (x >= 750 && z > 90) return 'south';
  if (z <= -650 && x > 100 && x < 1600) return 'north';
  return x <= -700 ? 'west' : 'other';
}

// `group`: the building three or more places share, by its name or else an address of one of them. `where` tells two of
// one name in an area apart.
export function labelled(list) {
  const inBuilding = new Map(), named = new Map();
  const nameKey = (p) => `${p.area} ${p.name.toLowerCase()}`;
  for (const p of list) {
    if (p.building !== null) inBuilding.set(p.building, [...(inBuilding.get(p.building) ?? []), p]);
    named.set(nameKey(p), (named.get(nameKey(p)) ?? 0) + 1);
  }
  return list.map((p) => {
    const mates = inBuilding.get(p.building) ?? [];
    const group = mates.length >= 3 ? p.buildingName || mates.map((q) => q.address).filter(Boolean).sort()[0] || '' : '';
    // a building called what the place is called tells nothing
    const building = p.buildingName?.trim().toLowerCase() === p.name.trim().toLowerCase() ? '' : p.buildingName;
    return { ...p, group, where: named.get(nameKey(p)) > 1 ? building || p.street || '' : '' };
  });
}

// -- where to stand -------------------------------------------------------------------------

const END = 0.8;          // m from a wall's ends
const OUT = [4, 3, 2];    // m out from the wall, the best first
const CLOSE = [1.5, 1.2];  // on a narrow walk, still before this wall rather than another
const ALONG = [0, 2, -2]; // and then m along it
const FAR = 25;           // m from the place: further off than this, one of `sides` will do
const BEHIND = 4;         // m of open ground behind the player, for the camera
const EVERY = 0.5;        // m between the points looked at

const tenth = (v) => Math.round(v * 10) / 10 + 0;
const milli = (v) => Math.round(v * 1000) / 1000 + 0;
// yaw 0 looks north (-z), clockwise
const facing = (dx, dz) => milli(Math.atan2(dx + 0, -dz + 0));

// The doors a front entry draws, as walls of no length: { x, z, nx, nz, len: 0 }. The units share the front's pieces,
// left to right as seen from the street; a door at a unit's side stands 1 m in from it.
export function doorsOf(entry) {
  const pieces = entry.walls.map(([lx, lz, rx, rz]) => ({ lx, lz, ux: rx - lx, uz: rz - lz, len: Math.hypot(rx - lx, rz - lz) }));
  const total = pieces.reduce((s, p) => s + p.len, 0);
  const out = [];
  let from = 0;
  for (const unit of entry.units) {
    const wide = unit.w * total;
    if (unit.door !== null && unit.door !== undefined) {
      let s = from + wide / 2 + unit.door * Math.max(0, wide / 2 - 1);
      let p = pieces[0];
      for (let i = 0; i < pieces.length; i++) { p = pieces[i]; if (s <= p.len || i === pieces.length - 1) break; s -= p.len; }
      const ux = p.ux / p.len, uz = p.uz / p.len;
      out.push({ x: p.lx + ux * s, z: p.lz + uz * s, nx: -uz + 0, nz: ux + 0, len: 0 });
    }
    from += wide;
  }
  return out;
}

// The words of a street's name that tell it from another: no number, direction or kind of road.
const PLAIN_WORDS = new Set(['n', 's', 'e', 'w', 'north', 'south', 'east', 'west', 'st', 'street', 'ave', 'avenue', 'rd', 'road', 'dr', 'drive']);
const streetWord = (s) => s.toLowerCase().split(/[^a-z]+/).find((w) => w && !PLAIN_WORDS.has(w)) ?? '';

// True when a front (its `at` is its address) is on the street the map gives a place, or the map gives none. A door
// round the corner would leave the player on the wrong street.
export const onStreet = (entry, street) => !streetWord(street) || streetWord(entry.at) === streetWord(street);

// The walls that do not face the way one of `doors` does; all of them when none is left.
export function awayFrom(walls, doors) {
  const rest = walls.filter((w) => !doors.some((d) => d.nx * w.nx + d.nz * w.nz > 0.99));
  return rest.length ? rest : walls;
}

// The door the Realistic look draws by rule on a building that has no front of its own, as doorsOf gives a front's,
// when it is in a wall on a road. `near` is surroundings' answer for the building's tile.
export function ruleDoors(rec, lv, near, heightAt) {
  const front = frontOf(rec, near, heightAt);
  if (!front) return [];
  const B = new RealBatch();
  try {
    let dress;
    addBuilding(B, rec, lv, (r, height, levels) => {
      const d = dressFor(r, { height, lv: levels, campus: false });
      dress = { ...d, wall: [...d.wall], roof: [...d.roof], trim: [...d.trim] };
      B.begin(dress);
      return dress;
    });
    const door = addParts(B, rec, dress, front, { heightAt, records: near.records, plain: config.plainGround, detail: 1 });
    const onRoad = door && [front, ...front.others].some((w) => w.road && w.nx * door.nx + w.nz * door.nz > 0.999
      && Math.abs((door.x - w.x) * w.nx + (door.z - w.z) * w.nz) < 0.2 && Math.abs((door.x - w.x) * w.nz - (door.z - w.z) * w.nx) <= w.len / 2);
    return onRoad ? [{ x: door.x, z: door.z, nx: door.nx, nz: door.nz, len: 0 }] : [];
  } finally {
    B.release();
  }
}

// The point of a wall (a, b) nearest (x, z), END in from its ends, and how far along it that is.
function onWall(wall, x, z) {
  const ux = (wall.b[0] - wall.a[0]) / wall.len, uz = (wall.b[1] - wall.a[1]) / wall.len;
  const lo = Math.min(END, wall.len / 2);
  const clamp = (s) => Math.max(lo, Math.min(wall.len - lo, s));
  const s = clamp((x - wall.a[0]) * ux + (z - wall.a[1]) * uz);
  const point = (t) => [wall.a[0] + ux * t, wall.a[1] + uz * t];
  return { s, clamp, point, away: Math.hypot(x - point(s)[0], z - point(s)[1]) };
}

// Every metre of a wall, the nearest to the point first.
const alongAll = (wall, on) => Array.from({ length: Math.floor(wall.len) + 1 }, (_, i) => on.clamp(i)).sort((a, b) => Math.abs(a - on.s) - Math.abs(b - on.s));

// True when the way from the wall to the spot and BEHIND it is open.
function clearLine(wx, wz, nx, nz, out, open) {
  for (let d = EVERY; d <= out + BEHIND; d += EVERY) if (!open(wx + nx * d, wz + nz * d)) return false;
  return true;
}

// The first good spot before one wall or door: [wall points, metres out] in turn, facing back.
function before({ nx, nz }, passes, open, stand) {
  for (const [points, outs] of passes) {
    for (const [wx, wz] of points) {
      for (const out of outs) {
        const px = tenth(wx + nx * out), pz = tenth(wz + nz * out);
        if (stand(px, pz) && clearLine(wx, wz, nx, nz, out, open)) return { x: px, z: pz, yaw: facing(-nx, -nz) };
      }
    }
  }
  return null;
}

// The first of the walls, the nearest to the point first, that has a good spot before it. A wall is given up only when
// standing closer has failed too, and then every metre of it: a narrow walk can leave room at one end only.
function beforeWalls(walls, x, z, open, stand) {
  for (const { w, on } of walls.map((w) => ({ w, on: onWall(w, x, z) })).sort((p, q) => p.on.away - q.on.away)) {
    const near = ALONG.map((t) => on.point(on.clamp(on.s + t))), all = alongAll(w, on).map((t) => on.point(t));
    const spot = before(w, [[near, OUT], [near, CLOSE], [all, OUT], [all, CLOSE]], open, stand);
    if (spot) return spot;
  }
  return null;
}

// Where to stand for a place at (x, z): before the nearest door, or else before the road-facing wall nearest the point
// (walls as frontOf gives them), facing it. When that is nowhere or over FAR off, before whichever of `sides` (every
// wall of the building) is nearest. null when nothing there is open. open(x, z) is asked of the whole way from the wall
// to behind the player, stand(x, z) of the spot alone.
export function arrivalSpot({ x, z, walls, sides = walls, doors = [], open, stand = open }) {
  for (const d of [...doors].sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))) {
    const points = ALONG.map((t) => [d.x + d.nz * t, d.z - d.nx * t]);
    const spot = before(d, [[points, OUT], [points, CLOSE]], open, stand);
    if (spot) return spot;
  }
  const byRoad = walls.filter((w) => w.road);
  const off = (s) => (s ? Math.hypot(s.x - x, s.z - z) : Infinity);
  const road = beforeWalls(byRoad.length ? byRoad : walls, x, z, open, stand);
  if (off(road) <= FAR) return road;
  const any = beforeWalls(sides, x, z, open, stand);
  return off(any) < off(road) ? any : road;
}

// Every wall of an outline, as walls: the front rule leaves out a long one that something else touches half way, though
// the rest of it may be open.
export function sidesOf(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i += 2) {
    const a = [ring[i], ring[i + 1]], b = [ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= 2 * END) out.push({ a, b, len, nx: (b[1] - a[1]) / len + 0, nz: (a[0] - b[0]) / len + 0 });
  }
  return out;
}

// -- the shipped town -----------------------------------------------------------------------

const TRUNK = 1; // m kept round a tree's position (the map's trees, as the tiles hold them)

const toBuffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// The tiles round the points [[x, z]], as the game holds them: walls, outlines, roads, trees and the landmarks' own.
export function loadGround(points, dir = DATA) {
  const manifest = JSON.parse(readFileSync(`${dir}manifest.json`, 'utf8'));
  const store = makeStore(manifest, readPack(toBuffer(readFileSync(`${dir}far.bin`))));
  const landmarks = landmarksLayer({ heightAt: store.heightAt });
  const keys = new Set();
  for (const [x, z] of points) {
    const [tx, tz] = tileOf(x, z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (manifest.tiles[tileKey(tx + dx, tz + dz)]) keys.add(tileKey(tx + dx, tz + dz));
  }
  const tiles = [], records = [], trees = new Map(); // trees by 4 m cell
  const levels = new Map(); // a building's storeys, where the map gives them
  const cell = (x, z) => `${Math.floor(x / 4)} ${Math.floor(z / 4)}`;
  for (const key of [...keys].sort()) {
    const [tx, tz] = key.split('_').map(Number);
    const json = JSON.parse(readFileSync(`${dir}t/${key}.json`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${dir}t/${key}.h.bin`)));
    const tile = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, tile);
    tile.records = decodeBuildings(json, tx, tz, store.heightAt);
    tile.walls = buildTileWalls(tile.records, json, tx, tz);
    for (const b of json.b ?? []) if (b.lv) levels.set(b.id, b.lv);
    if (json.r) tile.roadSurface = roadSurface(decodeRoads(json.r, tx, tz));
    landmarks.prepare(tile);
    tiles.push(tile);
    for (const rec of tile.records) records.push({ rec, tx, tz });
    for (let i = 0; i < json.t.length; i += 4) {
      const x = tx * manifest.tileSize + json.t[i] / 10, z = tz * manifest.tileSize + json.t[i + 1] / 10;
      if (!trees.has(cell(x, z))) trees.set(cell(x, z), []);
      trees.get(cell(x, z)).push([x, z]);
    }
  }
  const trunkAt = (x, z) => {
    for (let dx = -TRUNK; dx <= TRUNK; dx += TRUNK) {
      for (let dz = -TRUNK; dz <= TRUNK; dz += TRUNK) {
        if (trees.get(cell(x + dx, z + dz))?.some(([a, b]) => Math.hypot(a - x, b - z) < TRUNK)) return true;
      }
    }
    return false;
  };
  return { manifest, store, records, trunkAt, levels, around: surroundings(tiles) };
}

// Outside every outline, water and trunk, on a tile that is there.
export function openAt({ store, trunkAt }, x, z) {
  const [tx, tz] = tileOf(x, z);
  return !!store.tile(tileKey(tx, tz)) && !store.inside(x, z) && !store.inOutline(x, z) && store.coverAt(x, z) !== 'water' && !trunkAt(x, z);
}

// Open, and clear of every wall.
export function clearAt(ground, x, z) {
  if (!openAt(ground, x, z)) return false;
  for (const w of ground.store.wallsNear(x, z)) {
    for (let i = 0; i < w.length; i += 4) {
      const dx = w[i + 2] - w[i], dz = w[i + 3] - w[i + 1], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - w[i]) * dx + (z - w[i + 1]) * dz) / l2)) : 0;
      if (Math.hypot(x - w[i] - dx * t, z - w[i + 1] - dz * t) < MOVE.RADIUS) return false;
    }
  }
  return true;
}

const NEAR = 5; // m: a point this close outside an outline is in that building

// The building a place is in: its own way or relation, else the smallest outline that holds it, else the nearest.
export function buildingOf(place, records) {
  const own = records.find((r) => r.rec.id === place.id);
  if (own) return own;
  let best = null, size = Infinity, near = null, dist = NEAR;
  for (const r of records) {
    const ring = r.rec.rings[0];
    if (pointInRings([ring], place.x, place.z)) {
      const area = Math.abs(ringArea(ring));
      if (area < size) { best = r; size = area; }
      continue;
    }
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((place.x - ring[j]) * dx + (place.z - ring[j + 1]) * dz) / l2)) : 0;
      const d = Math.hypot(place.x - ring[j] - dx * t, place.z - ring[j + 1] - dz * t);
      if (d < dist) { near = r; dist = d; }
    }
  }
  return best ?? near;
}

// About how wide the lettering of a name comes out on a board h high (signs.js, fit).
export const lettering = (name, h) => 0.58 * name.length * Math.min(h / 1.15, 0.4 / 0.72);

// Where to stand to read a place's own board: before its middle, facing it, far enough that a phone held upright takes
// the whole name in (its view is about 0.65 m wide for each metre off, the camera is 4.5 m behind, and the letters come
// out a little narrower than lettering() reckons), with nothing built between that camera and either end of the name.
// Downtown a pavement is narrow and the player stands close to the wall, or else the board is read from across the street.
export function signSpot({ at: [x, , z], n: [nx, nz], w, h, name }, open, stand) {
  const wide = 0.82 * Math.min(w, lettering(name, h)), need = wide / 0.65 - 4.5;
  const far = Math.min(8, Math.max(4, lettering(name, h) / 0.65 - 4.5));
  const tried = [far, far + 1, far - 1, 3, 2.5, 2, 1.5, 8, 10, 12, 14, 16];
  const outs = [...tried.filter((out) => out >= need), ...tried.filter((out) => out < need)]; // too close only for want of room
  const points = [0, 0.6, -0.6, 1.2, -1.2].map((t) => [x + nz * t, z - nx * t]);
  const sees = (px, pz) => [-wide / 2, wide / 2].every((end) => {
    const cx = px + nx * 4.5, cz = pz + nz * 4.5;
    for (let k = 0; k <= 0.85; k += 0.02) if (!open(cx + (x + nz * end - cx) * k, cz + (z - nx * end - cz) * k)) return false;
    return true;
  });
  return before({ nx, nz }, outs.map((out) => [points, [out]]), open, (px, pz) => stand(px, pz) && sees(px, pz));
}

// The spot for one place: before its board where it has one, else before its building, else where the map screen would put a player for any place, else the
// nearest good spot round it. `how` says which.
export function arrive(ground, place, building, fronts, projector) {
  const { store } = ground;
  const stand = (x, z) => clearAt(ground, x, z) && !poorFooting(store, x, z) && !(config.plainGround ?? []).some((ring) => pointInRings([ring], x, z));
  const open = (x, z) => openAt(ground, x, z);
  const sign = SIGNS.find((s) => (place.ids ?? [place.id]).includes(s.place));
  const read = sign && signSpot(sign, open, stand);
  if (read) return { ...read, how: 'sign' };
  if (building) {
    const near = ground.around(building.tx, building.tz), front = frontOf(building.rec, near, store.heightAt);
    const own = fronts.filter((e) => e.id === building.rec.id);
    let doors = own.filter((e) => onStreet(e, place.street)).flatMap(doorsOf);
    // downtown, a building with no front of its own may still have a door drawn by rule: only one close by is taken
    if (!own.length && place.area === 'downtown') {
      doors = ruleDoors(building.rec, ground.levels.get(building.rec.id) ?? 0, near, store.heightAt)
        .filter((d) => Math.hypot(d.x - place.x, d.z - place.z) <= FAR);
    }
    // the street side of a front on another street is not where this place is
    const wrong = own.filter((e) => !onStreet(e, place.street)).flatMap(doorsOf);
    const walls = awayFrom(front ? [front, ...front.others] : [], wrong);
    // campus buildings are entered from walks and lawns; in town a wall on no road is a back or a side
    const sides = place.area === 'campus' ? sidesOf(building.rec.rings[0]) : [];
    const spot = arrivalSpot({ x: place.x, z: place.z, walls, sides, doors, open, stand });
    if (spot) return { ...spot, how: doors.length ? 'door' : 'wall' };
  }
  const good = ({ x, z, yaw }) => stand(x, z) && open(x - Math.sin(yaw) * BEHIND, z + Math.cos(yaw) * BEHIND);
  const rounded = (x, z, yaw) => ({ x: tenth(x), z: tenth(z), yaw: yaw ?? facing(place.x - x, place.z - z) });
  const plain = arrivalPoint(place, projector, arrivalBlocked(store));
  const first = rounded(plain.x, plain.z, milli(plain.yaw));
  if (good(first)) return { ...first, how: 'point' };
  for (let r = 2; r <= 60; r++) {
    for (let i = 0; i < 16; i++) {
      const spot = rounded(place.x + Math.cos((i * Math.PI) / 8) * r, place.z + Math.sin((i * Math.PI) / 8) * r);
      if (good(spot)) return { ...spot, how: 'round' };
    }
  }
  throw new Error(`no arrival spot for ${place.id} at ${place.x.toFixed(1)}, ${place.z.toFixed(1)}`);
}

// The fronts, where the Realistic look has them: without the file there are no doors to stand before.
export async function loadFronts(url = FRONTS_DATA) {
  return existsSync(fileURLToPath(url)) ? (await import(url.href)).FRONTS ?? [] : [];
}

// Downloads (or reads the cache), works out every place and writes public/data/food.json. Returns what was written, the
// places behind the rows of both lists, and what the overrides found.
export async function makeFood({ offline = false, refresh = false, write = true } = {}) {
  const json = await download({ offline, refresh });
  const projector = makeProjector(config);
  const manifest = JSON.parse(readFileSync(`${DATA}manifest.json`, 'utf8'));
  const plain = (p) => (config.plainGround ?? []).some((ring) => pointInRings([ring], p.x, p.z));
  const inTown = (list) => list.map((p) => { const [x, z] = projector.toWorld(p.lat, p.lon); return { ...p, x, z }; })
    .filter((p) => manifest.tiles[tileKey(...tileOf(p.x, p.z))] && !plain(p));
  const food = inTown(parsePlaces(json)), shops = inTown(parseShops(json));
  const ground = loadGround([...food, ...shops].map((p) => [p.x, p.z]));
  for (const p of [...food, ...shops]) {
    p.at = buildingOf(p, ground.records);
    p.building = p.at?.rec.id ?? null;
    p.buildingName = p.at?.rec.name ?? null;
  }
  // closed places leave both lists; chains and shops with no sign of life leave the shops
  const { closed, chain, unseen } = JSON.parse(readFileSync(OVERRIDES, 'utf8'));
  const eat = onePerPlace(food, closed);
  const sell = onePerPlace(shops, [...closed, ...chain, ...unseen]);
  const gone = [...eat.gone, ...sell.gone];
  const missing = [...closed, ...chain, ...unseen].filter((c) => !gone.some((g) => g.id === c.id));
  const fronts = await loadFronts();
  const rowsOf = (places) => labelled(places.map((p) => ({ ...p, area: areaOf(p.x, p.z, config.campus) })))
    .map((p) => ({ ...p, arrival: arrive(ground, p, p.at, fronts, projector) }))
    .sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || a.name.localeCompare(b.name, 'en') || a.x - b.x || a.z - b.z);
  const rows = rowsOf(eat.places);
  const shopRows = rowsOf(apart(sell.places, eat.places, PLACES.map((p) => p.name.toLowerCase())));
  const spot = (p) => [p.name, p.kind, p.area, p.where, tenth(p.x), tenth(p.z), p.arrival.x, p.arrival.z, p.arrival.yaw, p.group];
  const data = { v: 1, date: json.osm3s.timestamp_osm_base.slice(0, 10), spots: rows.map(spot), shops: shopRows.map(spot) };
  // a row to a line, so that a change can be read
  const lines = (list) => `[\n${list.map((r) => JSON.stringify(r)).join(',\n')}\n]`;
  if (write) writeFileSync(OUT_FILE, `{"v":1,"date":${JSON.stringify(data.date)},"spots":${lines(data.spots)},"shops":${lines(data.shops)}}\n`);
  return { data, rows, shopRows, gone, missing, fronts: fronts.length };
}
