import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchWithRetry } from './http.mjs';
import { CACHE, config } from './terrain.mjs';
import { makeProjector } from '../../src/shared/geo.js';

export const OSM_FILE = `${CACHE}osm.json`;
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const POLICY = { attempts: 25, firstPauseMs: 5000, maxPauseMs: 60000, timeoutMs: 200000 };
const MIN_BUILDINGS = 600;

// South, west, north, east, in degrees: the baked square plus osmMargin, rounded outward to the box the plan fixed.
const PLAN_BOX = [37.2155, -80.4345, 37.2351, -80.41];
export function overpassBox(cfg = config) {
  const { toLatLon } = makeProjector(cfg);
  const { tx0, tz0, tx1, tz1 } = cfg.tileRange;
  const m = cfg.osmMargin;
  const sw = toLatLon(tx0 * cfg.tileSize - m, (tz1 + 1) * cfg.tileSize + m);
  const ne = toLatLon((tx1 + 1) * cfg.tileSize + m, tz0 * cfg.tileSize - m);
  const [s, w, n, e] = PLAN_BOX;
  if (!(s <= sw[0] && w <= sw[1] && n >= ne[0] && e >= ne[1])) throw new Error('world.config.json: the area no longer fits the Overpass box in tools/lib/overpass.mjs');
  return PLAN_BOX;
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
export function checkOverpass(buffer) {
  let json;
  try {
    json = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new Error('the Overpass answer is not JSON');
  }
  if (json.remark) throw new Error(`the Overpass answer has a remark: ${String(json.remark).slice(0, 200)}`);
  const buildings = (json.elements || []).filter((e) => e.type === 'way' && e.tags?.building).length;
  if (buildings < MIN_BUILDINGS) throw new Error(`the Overpass answer has only ${buildings} building ways (expected at least ${MIN_BUILDINGS})`);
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
    writeFileSync(OSM_FILE, buf);
    return json;
  }
  console.log('osm: using tools/cache/osm.json');
  try {
    return checkOverpass(readFileSync(OSM_FILE));
  } catch (err) {
    throw new Error(`the cached tools/cache/osm.json failed its checks (${err.message}); run \`npm run bake -- --stage=osm --refresh\``);
  }
}

export function loadOsm() {
  if (!existsSync(OSM_FILE)) throw new Error('tools/cache/osm.json is missing: run the osm stage first');
  return JSON.parse(readFileSync(OSM_FILE, 'utf8'));
}
