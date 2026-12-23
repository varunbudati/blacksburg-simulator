import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fetchWithRetry } from './http.mjs';
import { CACHE, config } from './terrain.mjs';
import { makeProjector } from '../../src/shared/geo.js';

export const OSM_FILE = `${CACHE}osm.json`;
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const BOX_FILE = `${CACHE}osm.box.json`; // the box the cached download was fetched with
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

export const boxCovers = (outer, inner) => outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

// Throws unless the file records a download box that covers the area of the config. A smaller download would pass every
// other check and leave a strip of the area empty.
export function checkCachedBox(file = BOX_FILE, cfg = config) {
  let saved;
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch { saved = null; }
  if (!Array.isArray(saved) || !boxCovers(saved, overpassBox(cfg))) {
    throw new Error('the cached tools/cache/osm.json is not known to cover the area in world.config.json; run `npm run bake -- --stage=osm --refresh`');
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

// Throws unless the response is a complete Overpass answer.
export function checkOverpass(buffer, cfg = config) {
  let json;
  try {
    json = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new Error('the Overpass answer is not JSON');
  }
  if (json.remark) throw new Error(`the Overpass answer has a remark: ${String(json.remark).slice(0, 200)}`);
  const buildings = (json.elements || []).filter((e) => e.type === 'way' && e.tags?.building).length;
  const least = cfg.expect.osmBuildings;
  if (buildings < least) throw new Error(`the Overpass answer has only ${buildings} building ways (expected at least ${least})`);
  return json;
}

export async function osmStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const cached = existsSync(OSM_FILE);
  if (offline && !cached) throw new Error('--offline: tools/cache/osm.json is missing. Run the osm stage once without --offline.');
  if (!cached || (refresh && !offline)) {
    const query = overpassQuery();
    console.log(`osm: POST ${OVERPASS_URL} (box ${overpassBox().join(', ')})`);
    const buf = await fetchWithRetry(
      OVERPASS_URL,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` },
      { ...POLICY, validate: checkOverpass },
    );
    const json = checkOverpass(buf);
    console.log(`osm: received ${buf.length} bytes, ${json.elements.length} elements, base ${json.osm3s?.timestamp_osm_base}`);
    rmSync(BOX_FILE, { force: true }); // never an old box beside a new download
    writeFileSync(OSM_FILE, buf);
    writeFileSync(BOX_FILE, `${JSON.stringify(overpassBox())}\n`);
    return json;
  }
  console.log('osm: using tools/cache/osm.json');
  checkCachedBox();
  try {
    return checkOverpass(readFileSync(OSM_FILE));
  } catch (err) {
    throw new Error(`the cached tools/cache/osm.json failed its checks (${err.message}); run \`npm run bake -- --stage=osm --refresh\``);
  }
}

export function loadOsm() {
  if (!existsSync(OSM_FILE)) throw new Error('tools/cache/osm.json is missing: run the osm stage first');
  checkCachedBox(); // the world and far stages can run without the osm stage
  return JSON.parse(readFileSync(OSM_FILE, 'utf8'));
}
