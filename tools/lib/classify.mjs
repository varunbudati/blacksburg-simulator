// The building-height rule is adapted from the Campus toolkit's fetch_campus.py (MIT licence, see CREDITS.md).
import { pointInRings } from '../../src/shared/poly.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (s) => {
  if (s === undefined || s === null) return NaN;
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
};

// A length in metres from a tag, or NaN. The map data means metres unless the value says feet or inches (16'4", 10 ft),
// so reading the bare number would draw a 16 foot road 16 m wide. Counts (levels, lanes) stay with num.
export function metres(value) {
  const v = num(value);
  if (Number.isNaN(v)) return NaN;
  const s = String(value);
  const feet = /^\s*[\d.,]+\s*(?:['′’]|(?:feet|foot|ft)(?![a-z]))\s*([\d.,]+)?/i.exec(s);
  if (feet) return v * 0.3048 + (num(feet[1]) || 0) * 0.0254;
  return /^\s*[\d.,]+\s*(?:"|in\b)/.test(s) ? v * 0.0254 : v;
}

// True when every point of a line lies inside one of the rings of ground that is kept plain. A path that only crosses
// or touches such ground is not one of them, so it stays whole.
export function keepsPlain(pts, plainGround) {
  if (!plainGround?.length || !pts.length) return false;
  for (let i = 0; i < pts.length; i += 2) {
    if (!plainGround.some((ring) => pointInRings([ring], pts[i], pts[i + 1]))) return false;
  }
  return true;
}

const HOUSE = new Set(['house', 'detached', 'residential']);
const SMALL = new Set(['shed', 'garage', 'garages', 'kiosk', 'carport', 'hut']);

// Height rules, in order: override, height tag above 1, levels, building kind, footprint area.
export function buildingHeight(tags, area, override) {
  let h, source;
  const height = metres(tags.height);
  const levels = num(tags['building:levels']);
  const kind = tags.building;
  // An override is a height in metres, or { h, source } where source says where the number comes from.
  const forced = typeof override === 'object' && override ? override.h : override;
  if (typeof forced === 'number' && Number.isFinite(forced)) { h = forced; source = 'override'; }
  else if (height > 1) { h = height; source = 'tag'; }
  else if (Number.isFinite(levels)) { h = levels * 3.6 + 1.5; source = 'levels'; }
  else if (HOUSE.has(kind)) { h = 7; source = 'kind'; }
  else if (SMALL.has(kind)) { h = 3.5; source = 'kind'; }
  else { h = Math.min(9 + Math.sqrt(Math.max(area, 0)) / 6, 19); source = 'area'; }
  return { h: clamp(h, 2.6, 65), source };
}

const ROAD = { primary: 12, trunk: 12, secondary: 10, tertiary: 8, residential: 7, living_street: 7, unclassified: 6, service: 4 };
const WALK = { cycleway: 2.5, footway: 2, path: 1.8, track: 1.8 };

// { k, w } for a way that is drawn as a line, or null.
export function pathKind(tags) {
  if (tags.waterway === 'stream' || tags.waterway === 'river') return { k: 'stream', w: 2 };
  const hw = tags.highway;
  if (!hw || tags.area === 'yes') return null;
  const type = hw.replace(/_link$/, '');
  let k, w;
  if (ROAD[type] !== undefined) { k = 'road'; w = ROAD[type]; }
  else if (type === 'pedestrian') { k = 'mall'; w = 5; }
  else if (type === 'steps') { k = 'steps'; w = 2; }
  else if (WALK[type] !== undefined) {
    if (type === 'footway' && tags.footway === 'crossing') return null;
    k = 'walk'; w = WALK[type];
  } else return null;
  const width = metres(tags.width);
  const lanes = num(tags.lanes);
  if (width > 0) w = width;
  else if (lanes > 0) w = Math.round(lanes * 3.3 * 10) / 10;
  return { k, w };
}

// Land-cover kind of a closed way or multipolygon, or null.
export function areaKind(tags) {
  const { landuse, leisure, natural, amenity } = tags;
  if (natural === 'water' || landuse === 'basin' || landuse === 'reservoir') return 'water';
  if (natural === 'wood' || natural === 'scrub' || landuse === 'forest') return 'wood';
  if (leisure === 'pitch' || leisure === 'track') return 'pitch';
  if (amenity === 'parking') return 'parking';
  if (tags.highway === 'pedestrian' && tags.area === 'yes') return 'paving';
  if (['grass', 'meadow', 'village_green', 'recreation_ground'].includes(landuse) || ['park', 'garden', 'common'].includes(leisure)) return 'grass';
  return null;
}

// True for buildings that must not become solid blocks standing on the ground:
// roofs, construction sites, bridges, and anything raised off the ground (min_height or min_level above 0).
export function skipBuilding(tags, isPart = !tags.building) {
  const value = isPart ? tags['building:part'] : tags.building;
  if (value === 'bridge') return true;
  if (!isPart && (value === 'roof' || value === 'construction')) return true;
  return metres(tags.min_height) > 0 || num(tags['building:min_level']) > 0;
}
