import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fetchWithRetry } from './http.mjs';
import { CACHE, config } from './terrain.mjs';
import { makeProjector } from '../../src/shared/geo.js';
import { farRange } from './area.mjs';
import { areaKind } from './classify.mjs';

export const OSM_FILE = `${CACHE}osm.json`;
export const LAND_FILE = `${CACHE}osm-land.json`;
export const ROADS_FILE = `${CACHE}osm-roads.json`;
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const BOX_FILE = `${CACHE}osm.box.json`; // the box the cached download was fetched with
const LAND_BOX_FILE = `${CACHE}osm-land.box.json`;
const ROADS_BOX_FILE = `${CACHE}osm-roads.box.json`;
const POLICY = { attempts: 25, firstPauseMs: 5000, maxPauseMs: 60000, timeoutMs: 200000 };

// South, west, north, east, in degrees: the baked area plus osmMargin, rounded outward to 4 decimals. All four
// corners count: the area's sides are straight in UTM, which is turned a little against latitude and longitude.
export function overpassBox(cfg = config) {
  const { toLatLon } = makeProjector(cfg);
  const { tx0, tz0, tx1, tz1 } = cfg.tileRange;
  const m = cfg.osmMargin;
  const xs = [tx0 * cfg.tileSize - m, (tx1 + 1) * cfg.tileSize + m];
  const zs = [tz0 * cfg.tileSize - m, (tz1 + 1) * cfg.tileSize + m];
  const corners = xs.flatMap((x) => zs.map((z) => toLatLon(x, z)));
  const lats = corners.map((c) => c[0]), lons = corners.map((c) => c[1]);
  const down = (v) => Math.floor(v * 1e4) / 1e4, up = (v) => Math.ceil(v * 1e4) / 1e4;
  return [down(Math.min(...lats)), down(Math.min(...lons)), up(Math.max(...lats)), up(Math.max(...lons))];
}

// The box of the wood and water drawn beyond the baked rectangle.
export const landBox = (cfg = config) => overpassBox({ ...cfg, tileRange: farRange(cfg) });

export const boxCovers = (outer, inner) => outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

// Throws unless the file records a download box that covers the area of the config. A smaller download would pass every
// other check and leave a strip of the area empty.
export function checkCachedBox(file = BOX_FILE, cfg = config, box = overpassBox(cfg), name = 'osm.json') {
  let saved;
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch { saved = null; }
  if (!Array.isArray(saved) || !boxCovers(saved, box)) {
    throw new Error(`the cached tools/cache/${name} is not known to cover the area in world.config.json; run \`npm run bake -- --stage=osm --refresh\``);
  }
}

export function overpassQuery(cfg = config) {
  const [s, w, n, e] = overpassBox(cfg);
  return `[out:json][timeout:180][bbox:${s},${w},${n},${e}];
(
  way["building"]; relation["building"]["type"="multipolygon"];
  way["building:part"]; relation["building:part"];
  way["highway"];
  way["landuse"~"^(grass|meadow|village_green|recreation_ground|forest|basin|reservoir)$"];
  way["leisure"~"^(park|garden|common|pitch|track)$"]; relation["leisure"~"^(park|garden)$"];
  way["natural"~"^(wood|scrub|water)$"]; relation["natural"~"^(wood|water)$"];
  way["waterway"~"^(stream|river)$"];
  way["amenity"="parking"];
  node["natural"="tree"]; way["natural"="tree_row"];
);
out body; >; out skel qt;`;
}

// What the map query leaves out: its `>; out skel` drops the tags of a way's nodes, and it asks for no restriction.
export function roadsQuery(cfg = config) {
  const [s, w, n, e] = overpassBox(cfg);
  return `[out:json][timeout:180][bbox:${s},${w},${n},${e}];
(
  node["highway"~"^(traffic_signals|stop|give_way|crossing|turning_circle|mini_roundabout)$"];
  relation["type"="restriction"];
);
out body;`;
}

export function landQuery(cfg = config) {
  const [s, w, n, e] = landBox(cfg);
  return `[out:json][timeout:180][bbox:${s},${w},${n},${e}];
(
  way["natural"~"^(wood|water)$"]; relation["natural"~"^(wood|water)$"];
  way["landuse"="forest"];
);
out body; >; out skel qt;`;
}

function parseAnswer(buffer) {
  let json;
  try {
    json = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new Error('the Overpass answer is not JSON');
  }
  if (json.remark) throw new Error(`the Overpass answer has a remark: ${String(json.remark).slice(0, 200)}`);
  return json;
}

// Throws unless the response is a complete Overpass answer.
export function checkOverpass(buffer, cfg = config) {
  const json = parseAnswer(buffer);
  const buildings = (json.elements || []).filter((e) => e.type === 'way' && e.tags?.building).length;
  const least = cfg.expect.osmBuildings;
  if (buildings < least) throw new Error(`the Overpass answer has only ${buildings} building ways (expected at least ${least})`);
  return json;
}

export function checkLand(buffer) {
  const json = parseAnswer(buffer);
  if (!(json.elements || []).some((e) => e.type === 'way' && e.tags && areaKind(e.tags) === 'wood')) throw new Error('the Overpass answer has no wood');
  return json;
}

export function checkRoads(buffer, cfg = config) {
  const json = parseAnswer(buffer);
  const crossings = (json.elements || []).filter((e) => e.type === 'node' && e.tags?.highway === 'crossing').length;
  const least = cfg.expect.crossingNodes;
  if (crossings < least) throw new Error(`the Overpass answer has only ${crossings} crossing nodes (expected at least ${least})`);
  return json;
}

// One query kept in the cache, with a record of the box it was fetched with.
async function download({ name, file, boxRecord, box, query, check, offline, refresh }) {
  const cached = existsSync(file);
  if (offline && !cached) throw new Error(`--offline: tools/cache/${name} is missing. Run the osm stage once without --offline.`);
  if (!cached || (refresh && !offline)) {
    console.log(`osm: POST ${OVERPASS_URL} (box ${box.join(', ')})`);
    const buf = await fetchWithRetry(
      OVERPASS_URL,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` },
      { ...POLICY, validate: check },
    );
    const json = check(buf);
    console.log(`osm: received ${buf.length} bytes, ${json.elements.length} elements, base ${json.osm3s?.timestamp_osm_base}`);
    rmSync(boxRecord, { force: true }); // never an old box beside a new download
    writeFileSync(file, buf);
    writeFileSync(boxRecord, `${JSON.stringify(box)}\n`);
    return json;
  }
  console.log(`osm: using tools/cache/${name}`);
  checkCachedBox(boxRecord, config, box, name);
  try {
    return check(readFileSync(file));
  } catch (err) {
    throw new Error(`the cached tools/cache/${name} failed its checks (${err.message}); run \`npm run bake -- --stage=osm --refresh\``);
  }
}

// The two downloads that make the roads should be of one map: a node moved between them bends a road. -> a warning, or null
export function checkDates(map, roads) {
  const [a, b] = [map, roads].map((j) => j.osm3s?.timestamp_osm_base);
  if (!(Math.abs(Date.parse(a) - Date.parse(b)) > 86400000)) return null;
  return `WARNING: tools/cache/osm.json is of the map of ${a} and osm-roads.json of ${b}, more than a day apart; roads may be bent where the map changed between. Run \`npm run bake -- --stage=osm --refresh\` to download both again.`;
}

export async function osmStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const json = await download({ name: 'osm.json', file: OSM_FILE, boxRecord: BOX_FILE, box: overpassBox(), query: overpassQuery(), check: checkOverpass, offline, refresh });
  const roads = await download({ name: 'osm-roads.json', file: ROADS_FILE, boxRecord: ROADS_BOX_FILE, box: overpassBox(), query: roadsQuery(), check: checkRoads, offline, refresh });
  const apart = checkDates(json, roads);
  if (apart) console.warn(apart);
  if (config.farMargin > 0) {
    await download({ name: 'osm-land.json', file: LAND_FILE, boxRecord: LAND_BOX_FILE, box: landBox(), query: landQuery(), check: checkLand, offline, refresh });
  }
  return json;
}

// The wood and water of the margin, refused when the file is missing or does not reach the far range.
export function loadLand(cfg = config, file = LAND_FILE, boxRecord = LAND_BOX_FILE) {
  if (!existsSync(file)) throw new Error('tools/cache/osm-land.json is missing: run `npm run bake -- --stage=osm --refresh`');
  checkCachedBox(boxRecord, cfg, landBox(cfg), 'osm-land.json');
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function loadOsm() {
  if (!existsSync(OSM_FILE)) throw new Error('tools/cache/osm.json is missing: run the osm stage first');
  checkCachedBox(); // the world and far stages can run without the osm stage
  return JSON.parse(readFileSync(OSM_FILE, 'utf8'));
}

// The tagged nodes and turn restrictions the road network reads.
export function loadRoadNodes() {
  if (!existsSync(ROADS_FILE)) throw new Error('tools/cache/osm-roads.json is missing: run the osm stage first');
  checkCachedBox(ROADS_BOX_FILE, config, overpassBox(), 'osm-roads.json');
  return JSON.parse(readFileSync(ROADS_FILE, 'utf8'));
}
