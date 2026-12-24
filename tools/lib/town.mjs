// town.mjs: building heights from the Town of Blacksburg's Building layer (CC0), for the outlines of the map. Only the
// height, the date of the certificate of occupancy and the outline are asked for. What a building matches is kept in
// tools/town-heights.json, and the bake reads that.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { makeProjector } from '../../src/shared/geo.js';
import { pointInRings, ringArea, ringCentroid } from '../../src/shared/poly.js';
import { isSkipped } from '../../src/shared/tiledata.js';
import { fetchWithRetry } from './http.mjs';
import { CACHE, config } from './terrain.mjs';
import { TOWN_HEIGHTS, buildModel } from './world.mjs';

const SERVICE = 'https://tobmaps.blacksburg.gov/server/rest/services/base_layers/OpenGovLayers/MapServer/4/query';
export const TOWN_CACHE = `${CACHE}town-buildings.json`;
const PAGE = 1000;
const POLICY = { attempts: 8, firstPauseMs: 5000, maxPauseMs: 30000, timeoutMs: 120000 };
const SCAN_END = '2018-01-07'; // the scan cannot see a building certified after this
const CELL = 64; // metres, to find the polygons near an outline
const OUTBUILDING = new Set(['shed', 'garage', 'garages', 'carport']);
const SHARE = 0.5; // of the outline and of a polygon: this much of each on the other makes them one building
const STEP = 2; // metres between the points tried

const pageUrl = (offset) => `${SERVICE}?${new URLSearchParams({
  where: '1=1', outFields: 'OBJECTID,height_ft,CO_DATE', returnGeometry: 'true', outSR: '4326',
  orderByFields: 'OBJECTID', resultOffset: offset, resultRecordCount: PAGE, f: 'json',
})}`;

function checkPage(buffer) {
  const json = JSON.parse(buffer.toString('utf8'));
  if (!Array.isArray(json.features)) throw new Error(`the town's answer holds no features: ${JSON.stringify(json.error ?? null).slice(0, 200)}`);
  return json;
}

async function download() {
  const features = [];
  for (let more = true; more;) {
    console.log(`town: GET from ${features.length}`);
    const page = checkPage(await fetchWithRetry(pageUrl(features.length), {}, { ...POLICY, validate: checkPage }));
    features.push(...page.features);
    more = page.features.length > 0 && (page.exceededTransferLimit === true || page.features.length === PAGE);
  }
  if (!features.length) throw new Error('the town sent no buildings');
  return features;
}

const boxOf = (f) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]);
    z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]);
  }
  return { x0, x1, z0, z1 };
};
const cellsOf = (b) => {
  const out = [];
  for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) out.push(`${i},${j}`);
  }
  return out;
};

// Whether an outline and a polygon cover most of each other. An L or a courtyard block has its middle outside itself,
// so two drawings of one such building need not hold each other's middle.
function sameGround(rings, p) {
  const box = boxOf(rings[0]);
  let inside = 0, both = 0;
  for (let z = box.z0 + STEP / 2; z < box.z1; z += STEP) {
    for (let x = box.x0 + STEP / 2; x < box.x1; x += STEP) {
      if (!pointInRings(rings, x, z)) continue;
      inside++;
      if (pointInRings(p.rings, x, z)) both++;
    }
  }
  return both > SHARE * inside && both * STEP * STEP > SHARE * p.area;
}

// records: [{ id, k, rings }] in world metres. features: the town's, as downloaded. A polygon matches an outline when it
// holds the outline's middle or the outline holds its middle; the nearest wins. Failing that, one that covers most of it. One polygon can cover a house and its
// garage: an outbuilding takes nothing from a polygon that also matches an outline more than twice its size.
// Returns { id: [feet, isNew] }.
export function matchTown(records, features, cfg = config) {
  const { toWorld } = makeProjector(cfg);
  const skip = new Set(cfg.noRoof ?? []);
  const cells = new Map();
  for (const f of features) {
    const { height_ft: ft, CO_DATE: date } = f.attributes;
    if (!(ft > 0) || !f.geometry?.rings?.length) continue;
    const rings = f.geometry.rings.map((r) => r.flatMap(([lon, lat]) => toWorld(lat, lon)));
    const main = rings.reduce((a, b) => (Math.abs(ringArea(b)) > Math.abs(ringArea(a)) ? b : a));
    const isNew = date != null && new Date(date).toISOString().slice(0, 10) > SCAN_END;
    const polygon = { rings, middle: ringCentroid(main), area: Math.abs(ringArea(main)), ft, isNew: isNew ? 1 : 0 };
    for (const k of cellsOf(boxOf(main))) (cells.get(k) || cells.set(k, []).get(k)).push(polygon);
  }
  const found = records.map((r) => {
    const [cx, cz] = ringCentroid(r.rings[0]);
    const area = Math.abs(ringArea(r.rings[0]));
    const near = new Set(cellsOf(boxOf(r.rings[0])).flatMap((k) => cells.get(k) ?? []));
    const matches = [...near].filter((p) => pointInRings(p.rings, cx, cz) || pointInRings(r.rings, ...p.middle));
    if (!matches.length) matches.push(...[...near].filter((p) => sameGround(r.rings, p)));
    for (const p of matches) p.largest = Math.max(p.largest ?? 0, area);
    return { r, cx, cz, area, matches };
  });
  const out = {};
  for (const { r, cx, cz, area, matches } of found) {
    if (isSkipped(r.id, skip)) continue;
    let best = null, bestDistance = Infinity;
    for (const p of matches) {
      if (OUTBUILDING.has(r.k) && p.largest > 2 * area) continue;
      const distance = Math.hypot(p.middle[0] - cx, p.middle[1] - cz);
      if (distance < bestDistance) { best = p; bestDistance = distance; }
    }
    if (best) out[r.id] = [best.ft, best.isNew];
  }
  return out;
}

export async function townStage({ offline = false, refresh = false } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const cached = existsSync(TOWN_CACHE);
  if (offline && !cached) throw new Error('--offline: tools/cache/town-buildings.json is missing. Run the town stage once without --offline.');
  let features;
  if (!cached || (refresh && !offline)) {
    features = await download();
    writeFileSync(TOWN_CACHE, JSON.stringify(features));
  } else {
    console.log('town: using tools/cache/town-buildings.json');
    features = JSON.parse(readFileSync(TOWN_CACHE, 'utf8'));
  }
  const { buildings } = buildModel();
  const found = matchTown(buildings, features);
  const b = Object.fromEntries(Object.keys(found).sort().map((id) => [id, found[id]]));
  writeFileSync(TOWN_HEIGHTS, `${JSON.stringify({ v: 1, source: 'Town of Blacksburg Building layer, CC0; ids from OpenStreetMap contributors, ODbL', b })}\n`);
  const isNew = Object.values(b).filter((v) => v[1]).length;
  console.log(`town: ${features.length} polygons, ${Object.keys(b).length} of ${buildings.length} buildings matched, ${isNew} of them new`);
}
