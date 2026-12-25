// The outline simplifying and sliver rules are adapted from the Campus toolkit's fetch_campus.py (MIT licence, see CREDITS.md).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { makeProjector } from '../../src/shared/geo.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { ringArea, ringCentroid, pointInRings, simplifyDP } from '../../src/shared/poly.js';
import { FLAG } from '../../src/shared/road.js';
import { decodeRoof, lowestRoofOver } from '../../src/shared/roofs.js';
import { tileOf } from '../../src/shared/tilegrid.js';
import { DATA, G, ROOT, config, loadGrid, originElevation } from './terrain.mjs';
import { loadOsm, loadRoadNodes } from './overpass.mjs';
import { areaKind, buildingHeight, keepsPlain, onPlainGround, pathKind, skipBuilding, buildingKind } from './classify.mjs';
import { bakedKeys } from './area.mjs';
import { passageThrough } from './passages.mjs';
import { publicTags } from './names.mjs';
import { assignHoles, stitchRings } from './rings.mjs';
import { emitTiles, writeTiles } from './tiles.mjs';
import { dmRing, hasRoof, outlineKey, outlineRings } from './outlines.mjs';
import { assembleTrees, scanHeights } from './treelist.mjs';
import { cutLine, gridGround, roadInput, roadReport, shapeRoads } from './roads/input.mjs';
import { protectOf } from './roads/protect.mjs';
import { buildTraffic } from './roads/index.mjs';
import { crosswalks, lanesOf, signalWalks, trafficReport } from './roads/traffic.mjs';
import { decodeWalk } from '../../src/shared/walk-graph.js';

const OVERRIDES = `${ROOT}tools/overrides.json`;
const ROOFS = `${ROOT}tools/roofs.json`; // made by tools/roofs/; the bake works without it
const ROADS = `${ROOT}tools/roads.json`; // what the map does not say about its roads
const TREES = `${ROOT}tools/trees.json`; // made by tools/trees/; the bake works without it
export const TOWN_HEIGHTS = `${ROOT}tools/town-heights.json`; // made by town.mjs; the bake works without it
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const SIZE = config.tileSize;


// -- helpers -------------------------------------------------------------------------------

function dedupe(f) {
  const out = [];
  for (let i = 0; i < f.length; i += 2) {
    if (out.length >= 2 && out[out.length - 2] === f[i] && out[out.length - 1] === f[i + 1]) continue;
    out.push(f[i], f[i + 1]);
  }
  return out;
}
function openRing(f) {
  const r = dedupe(f);
  if (r.length > 2 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;
  return r;
}
function perimeter(f) {
  let p = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) p += Math.hypot(f[i] - f[j], f[i + 1] - f[j + 1]);
  return p;
}
function reversed(f) {
  const out = [];
  for (let i = f.length - 2; i >= 0; i -= 2) out.push(f[i], f[i + 1]);
  return out;
}
const orient = (f, positive) => ((ringArea(f) > 0) === positive ? f : reversed(f));
function bboxOf(f) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    if (f[i] < x0) x0 = f[i]; if (f[i] > x1) x1 = f[i];
    if (f[i + 1] < z0) z0 = f[i + 1]; if (f[i + 1] > z1) z1 = f[i + 1];
  }
  return { x0, x1, z0, z1 };
}
const overlap = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
const idCompare = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Points every `step` metres along a ring or a line, starting at the first point.
function walk(f, step, closed) {
  const pts = closed ? f.concat(f[0], f[1]) : f;
  const out = [];
  let acc = 0, next = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const len = Math.hypot(bx - ax, bz - az);
    while (len > 0 && (closed ? next < acc + len - 1e-9 : next <= acc + len + 1e-9)) {
      const t = (next - acc) / len;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      next += step;
    }
    acc += len;
  }
  return out;
}

// -- ground ---------------------------------------------------------------------------------

// The ground as the tiles draw it: the lattice over the baked rectangle, in centimetres above the origin.
export function latticeGround(cm, rect = G, step = config.nearStep) {
  const nx = (rect.maxX - rect.minX) / step + 1, nz = (rect.maxZ - rect.minZ) / step + 1;
  return (x, z) => latticeHeight(cm, nx, step, x - rect.minX, z - rect.minZ, nz);
}

// The lowest ground along the rings, on a lattice of `step` metres. Between the lines of its triangles (x, z and x + z at
// whole steps) the ground is flat, so the lowest is at a corner or where a ring crosses one of those lines.
function lowestAlong(at, rings, step) {
  let low = Infinity;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], az = f[j + 1], bx = f[i], bz = f[i + 1];
      low = Math.min(low, at(bx, bz));
      for (const [p, q] of [[ax, bx], [az, bz], [ax + az, bx + bz]]) {
        if (p === q) continue;
        for (let v = Math.ceil(Math.min(p, q) / step) * step; v <= Math.max(p, q); v += step) {
          const t = (v - p) / (q - p);
          low = Math.min(low, at(ax + (bx - ax) * t, az + (bz - az) * t));
        }
      }
    }
  }
  return low;
}

// Where a building stands on the ground `at`: y the median along its outline and top the highest, both of samples, and
// y0 the lowest ground under any of its walls, the courtyards' among them.
export function footing(at, outer, holes = [], step = config.nearStep) {
  const samples = walk(outer, Math.min(4, perimeter(outer) / 8), true).map(([x, z]) => at(x, z));
  const sorted = samples.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  // down to the centimetre below, so that a wall never starts over the ground
  const y0 = Math.floor(lowestAlong(at, [outer, ...holes], step) * 100 + 1e-6) / 100;
  return { y: round(median, 2), y0, top: sorted[sorted.length - 1] };
}

// The drawn lines of the map that are no road: roads are in the roads' own records. `paths` go in the tiles, without the
// stretches of footway that became walks (`used`); `whole` are the same lines uncut, for the overview.
export function mapPaths(ways, flat, used = new Map(), plain = config.plainGround) {
  const paths = [], whole = [];
  for (const w of ways) {
    const tags = w.tags;
    if (!tags || (tags.tunnel && tags.tunnel !== 'building_passage')) continue;
    const kind = pathKind(tags);
    if (!kind || kind.k === 'road') continue;
    const line = flat(w);
    const cut = tags.highway ? used.get(w.id) : undefined;
    const add = (list, f) => {
      const pts = dedupe(simplifyDP(dedupe(f), 0.6, false));
      // lawns named in the config stay plain: a path that lies wholly on one is not drawn
      if (pts.length >= 4 && !keepsPlain(pts, plain)) list.push({ id: `w${w.id}`, k: kind.k, w: round(kind.w, 1), pts });
    };
    add(whole, line);
    for (const piece of cutLine(line, cut)) add(paths, piece);
  }
  return { paths, whole };
}

// -- roofs ----------------------------------------------------------------------------------

const PASSAGE_LOW = 2.5; // metres: a roof that leaves a passage lower than this is probably wrong there

// No shed or garage this small stands this high: a roof that says so is the tree over it, however cleanly it was fitted.
const tiny = (b) => ['shed', 'garage', 'garages', 'carport'].includes(b.k) && b.area < 60;
const TINY_HIGHEST = 8; // metres

// A building's roof in world metres.
const placedRoof = (b, rings = outlineRings(b)) => decodeRoof(b.roof, b.tx * SIZE, b.tz * SIZE, b.y,
  rings.map((r) => r.map((n, i) => n - (i % 2 ? b.tz : b.tx) * SIZE * 10)));

// Gives each building the roof made for it, as its tile will hold it (b.roof), and its highest point (b.h). A roof is
// made for one outline: where the map has changed it since, the building keeps its flat roof at the map's height.
// b.mapH and b.mapSource keep what the map said. A height override wins over the roof: that building keeps its flat roof
// at the height given. `low` lists buildings whose roof squeezes a passage.
export function attachRoofs(buildings, roofs) {
  const unused = new Set(Object.keys(roofs.buildings));
  const stale = [], low = [];
  let used = 0;
  for (const b of buildings) {
    if (!unused.has(b.id) || !hasRoof(b.id)) continue;
    unused.delete(b.id);
    if (b.source === 'override') continue;
    const made = roofs.buildings[b.id], rings = outlineRings(b);
    if (made.key !== outlineKey(rings)) { stale.push(b.id); continue; }
    // from world decimetres and centimetres above zero to the tile's corner and the record's y
    const corner = [b.tx * SIZE * 10, b.tz * SIZE * 10], from = [...corner, Math.round(b.y * 100)];
    const v = made.v.map((n, i) => n - from[i % 3]);
    const f = made.p.flatMap(([, ...faces]) => faces);
    const highest = Math.max(...f.flat().map((i) => v[3 * i + 2])) / 100;
    if (tiny(b) && highest > TINY_HIGHEST) continue;
    b.roof = { v, f };
    b.mapH ??= b.h;
    b.mapSource ??= b.source;
    b.h = highest;
    b.source = made.from;
    used++;
    if (!b.g.length) continue;
    const roof = placedRoof(b, rings);
    for (const g of b.g) {
      const lowest = lowestRoofOver(roof, { ax: g.a[0], az: g.a[1], bx: g.b[0], bz: g.b[1], w: g.w }) ?? b.y + b.h;
      g.c = round(Math.max(0, Math.min(g.clear ?? g.c, lowest - b.y - 0.5)), 1);
      if (g.c < PASSAGE_LOW && !low.includes(b.id)) low.push(b.id);
    }
  }
  return { used, stale, gone: [...unused], low };
}

// A relation can have several outer rings, each a building of its own (r12, r12_1, r12_2). The smaller ones get `main`:
// the size of the largest and whether its roof is pitched, so that all of them are taken for the same kind of building.
export function markParts(buildings) {
  const groups = new Map();
  for (const b of buildings) {
    const id = b.id.split('_')[0];
    if (groups.has(id)) groups.get(id).push(b); else groups.set(id, [b]);
  }
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const largest = parts.reduce((a, b) => (b.area > a.area ? b : a));
    const pitched = !!largest.roof && placedRoof(largest).faces.some((f) => !f.flat);
    for (const b of parts) if (b !== largest) b.main = [Math.round(largest.area), pitched ? 1 : 0];
  }
}

// -- overrides ------------------------------------------------------------------------------

const CUT_REACH = 0.5; // metres from a cut point to its vertex

// An override with `cut` splits one outline into two buildings: the outer ring is split at its vertices nearest the two
// points, and the smaller piece becomes a record of its own, `part`, with that `name`. Each courtyard goes with the piece
// it lies in. (Torgersen Hall's outline on the map takes in the whole bridge.) -> [[c, rings], ...]
export function splitByOverride(c, rings, override) {
  if (!override?.cut) return [{ c, rings }];
  const [outer, ...holes] = rings;
  const [i, j] = override.cut.map(([x, z]) => {
    let best = 0, far = Infinity;
    for (let k = 0; k < outer.length; k += 2) {
      const d = Math.hypot(outer[k] - x, outer[k + 1] - z);
      if (d < far) { far = d; best = k; }
    }
    if (!(far <= CUT_REACH)) throw new Error(`override of ${c.id}: no vertex within ${CUT_REACH} m of ${x}, ${z}`);
    return best;
  }).sort((a, b) => a - b);
  const pieces = [outer.slice(i, j + 2), [...outer.slice(j), ...outer.slice(0, i + 2)]];
  if (pieces.some((p) => p.length < 6)) throw new Error(`override of ${c.id}: the cut leaves no two pieces`);
  pieces.sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
  const part = { ...c, id: override.part, tags: { ...c.tags, name: override.name } };
  return [c, part].map((of, n) => ({ c: of, rings: [pieces[n], ...holes.filter((h) => pointInRings([pieces[n]], h[0], h[1]))] }));
}

// The tile a record is filed in: the one the centre of its outline is in, unless an override says `tile` (the stands of
// Lane Stadium are drawn by one model, so their four records lie in one tile).
export const recordTile = (outer, override) => (override?.tile ? override.tile.split('_').map(Number) : tileOf(...ringCentroid(outer)));


// The trees of tools/trees.json in world metres. A line holds x and z in decimetres from its tile's corner, the height
// in decimetres and flags: 1 the scan is sure of it, 2 needle-leaved.
export function scanTrees(file, size = SIZE) {
  return Object.entries(file.tiles).flatMap(([key, v]) => {
    const [tx, tz] = key.split('_').map(Number);
    const out = [];
    for (let i = 0; i < v.length; i += 4) out.push({ x: tx * size + v[i] / 10, z: tz * size + v[i + 1] / 10, h: v[i + 2] / 10, sure: !!(v[i + 3] & 1), needle: !!(v[i + 3] & 2) });
    return out;
  });
}

// -- the model ------------------------------------------------------------------------------

let memo = null;

// The answer's elements by id. It can list a node or a way twice, the second time without its tags.
export function indexElements(elements, toWorld) {
  const nodes = new Map();
  const ways = new Map();
  const rels = [];
  for (const e of elements) {
    if (e.type === 'node') { if (e.tags || !nodes.has(e.id)) nodes.set(e.id, { p: toWorld(e.lat, e.lon), tags: e.tags }); }
    else if (e.type === 'way') { if (e.tags || !ways.has(e.id)) ways.set(e.id, e); }
    else if (e.type === 'relation') rels.push(e);
  }
  return { nodes, ways, rels };
}

const loadOverrides = () => (existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {});

// The map as the bake reads it, as far as the roads need it: its elements, the buildings and the areas.
function readMap(osm, toWorld, baked, overrides) {
  const { nodes, ways, rels } = indexElements(osm.elements, toWorld);
  const wayFlat = (w) => {
    const f = [];
    for (const id of w.nodes) { const n = nodes.get(id); if (n) f.push(n.p[0], n.p[1]); }
    return f;
  };
  const isClosed = (w) => w.nodes.length >= 4 && w.nodes[0] === w.nodes[w.nodes.length - 1];
  const wayList = [...ways.values()].sort((a, b) => a.id - b.id);
  rels.sort((a, b) => a.id - b.id);
  const multipolygons = rels.filter((r) => r.tags?.type === 'multipolygon');
  const warnings = new Map();
  const relGroups = (r) => {
    const members = [];
    for (const m of r.members) {
      if (m.type !== 'way') continue;
      const w = ways.get(m.ref);
      if (w) members.push({ role: m.role === 'inner' ? 'inner' : 'outer', pts: wayFlat(w) });
    }
    const { outers, inners, dropped } = stitchRings(members);
    if (dropped) warnings.set(r.id, dropped);
    const groups = assignHoles(outers.map((o) => orient(o, true)), inners.map((i) => orient(i, false)));
    groups.sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])) || a[0][0] - b[0][0] || a[0][1] - b[0][1]);
    return groups;
  };

  // buildings and parts -----------------------------------------------------------------
  const outerOfBuildingRel = new Set();
  for (const r of multipolygons) {
    if (!(r.tags.building || r.tags['building:part'])) continue;
    for (const m of r.members) if (m.type === 'way' && m.role !== 'inner') outerOfBuildingRel.add(m.ref);
  }
  const candidates = []; // { id, tags, part, groups: [ [outer, ...holes] ] }
  const addCandidate = (idBase, tags, groups) => {
    const part = !tags.building;
    if (skipBuilding(tags, part)) return;
    const shown = publicTags(tags);
    groups.forEach((g, k) => candidates.push({ id: k === 0 ? idBase : `${idBase}_${k}`, tags: shown, part, rings: g }));
  };
  for (const w of wayList) {
    if (!(w.tags?.building || w.tags?.['building:part']) || !isClosed(w) || outerOfBuildingRel.has(w.id)) continue;
    addCandidate(`w${w.id}`, w.tags, [[orient(openRing(wayFlat(w)), true)]]);
  }
  for (const r of multipolygons) {
    if (!(r.tags.building || r.tags['building:part'])) continue;
    addCandidate(`r${r.id}`, r.tags, relGroups(r));
  }

  const records = [];
  const clean = (c) => {
    const rings = [];
    for (let i = 0; i < c.rings.length; i++) {
      const s = openRing(simplifyDP(c.rings[i], 0.5, true));
      if (s.length < 6) { if (i === 0) return null; continue; }
      rings.push(s);
    }
    const outer = rings[0];
    const area = Math.abs(ringArea(outer));
    // the smallest footprint is judged on the ring as the tile will hold it, to 0.1 m
    const [tx, tz] = tileOf(...ringCentroid(outer));
    if (Math.abs(ringArea(dmRing(outer, tx * SIZE, tz * SIZE))) / 100 < 12 || area / perimeter(outer) < 0.4) return null;
    return { rings, area };
  };
  const bboxes = new Map();
  const place = (c, cleaned) => {
    const [tx, tz] = recordTile(cleaned.rings[0], overrides[c.id]);
    if (!baked.has(`${tx}_${tz}`)) return null;
    return { c, ...cleaned, tx, tz };
  };
  for (const c of candidates.filter((x) => !x.part)) {
    const cl = clean(c);
    if (!cl) continue;
    // a cut comes before everything else, so that roads, trees and passages see two buildings
    for (const piece of splitByOverride(c, cl.rings, overrides[c.id])) {
      const p = place(piece.c, { rings: piece.rings, area: Math.abs(ringArea(piece.rings[0])) });
      if (p) { records.push(p); bboxes.set(p, bboxOf(p.rings[0])); }
    }
  }
  const mainCount = records.length;
  for (const c of candidates.filter((x) => x.part)) {
    const cl = clean(c);
    const p = cl && place(c, cl);
    if (!p) continue;
    const [cx, cz] = ringCentroid(p.rings[0]);
    let covered = false;
    for (let i = 0; i < mainCount && !covered; i++) {
      const b = bboxes.get(records[i]);
      if (cx >= b.x0 && cx <= b.x1 && cz >= b.z0 && cz <= b.z1 && pointInRings(records[i].rings, cx, cz)) covered = true;
    }
    if (!covered) { records.push(p); bboxes.set(p, bboxOf(p.rings[0])); }
  }
  records.sort((a, b) => idCompare(a.c, b.c));

  // areas -----------------------------------------------------------------------------------
  const areas = [];
  // leaf_type of a wood: 1 conifer, 0 broadleaf, undefined when untagged or mixed (scatter then picks by position)
  const leafOf = (tags) => (tags.leaf_type === 'needleleaved' ? 1 : tags.leaf_type === 'broadleaved' ? 0 : undefined);
  const addArea = (id, k, groups, leaf) => {
    groups.forEach((g, i) => {
      const rings = [];
      for (let j = 0; j < g.length; j++) {
        const s = openRing(simplifyDP(g[j], 1, true));
        if (s.length < 6) { if (j === 0) return; continue; }
        if (j === 0 && Math.abs(ringArea(s)) < 20) return;
        if (j > 0 && Math.abs(ringArea(s)) < 1) continue;
        rings.push(orient(s, j === 0));
      }
      // nothing hard or wet is laid on the ground that is kept plain
      if (['paving', 'parking', 'pitch', 'water'].includes(k) && onPlainGround(rings, config.plainGround)) return;
      areas.push({ id: i === 0 ? id : `${id}_${i}`, k, rings, ...(leaf === undefined ? {} : { leaf }) });
    });
  };
  for (const w of wayList) {
    const k = w.tags && areaKind(w.tags);
    if (k && isClosed(w)) addArea(`w${w.id}`, k, [[orient(openRing(wayFlat(w)), true)]], leafOf(w.tags));
  }
  for (const r of multipolygons) {
    const k = areaKind(r.tags);
    if (k) addArea(`r${r.id}`, k, relGroups(r), leafOf(r.tags));
  }
  return { nodes, wayList, wayFlat, warnings, records, bboxes, areas, leafOf };
}

// What the road build is made of, but for the ground.
function roadParts({ nodes, wayList, records, areas }, toWorld, baked) {
  return {
    ways: wayList,
    nodes: new Map([...nodes].map(([id, n]) => [id, { x: n.p[0], z: n.p[1] }])),
    extra: loadRoadNodes(),
    toWorld,
    buildings: records.map((r) => ({ id: r.c.id, name: r.c.tags.name, rings: r.rings, parking: r.c.tags.building === 'parking' || r.c.tags.amenity === 'parking' })),
    areas: areas.filter((a) => a.k === 'parking' || a.k === 'paving'),
    open: areas.filter((a) => a.k === 'water' || a.k === 'pitch').map((a) => a.rings[0]),
    plain: config.plainGround,
    overrides: JSON.parse(readFileSync(ROADS, 'utf8')),
    keys: baked,
  };
}

export function buildModel() {
  if (memo) return memo;
  const osm = loadOsm();
  const grid = loadGrid();
  const originElevM = originElevation(grid);
  const { toWorld } = makeProjector(config);
  const overrides = loadOverrides();
  const town = existsSync(TOWN_HEIGHTS) ? JSON.parse(readFileSync(TOWN_HEIGHTS, 'utf8')).b : {};
  const baked = new Set(bakedKeys(config));

  const map = readMap(osm, toWorld, baked, overrides);
  const { nodes, wayList, wayFlat, warnings, records, bboxes, areas, leafOf } = map;

  // roads ------------------------------------------------------------------------------------
  // They shape the ground, so everything that stands on it comes after them.
  const roads = shapeRoads({ ...roadInput({ ...roadParts(map, toWorld, baked), grid: gridGround(grid, G, originElevM) }), crosswalks: walked() });
  const at = latticeGround(roads.lattice);
  const ground = areas.filter((a) => !roads.joined.has(a.id)); // a parking strip that became part of its street is not drawn twice

  // passages: building_passage ways, and the service ways that go through a building without saying so
  const passageWays = roads.openings.map((o) => ({ pts: o.pts, kind: { k: 'road', w: o.w }, box: bboxOf(o.pts), only: o.only }));
  for (const w of wayList) {
    if (w.tags?.tunnel !== 'building_passage') continue;
    const kind = pathKind(w.tags);
    const pts = wayFlat(w);
    // through a building a road is as wide as the roads' own record of it
    if (kind && pts.length >= 4) passageWays.push({ pts, kind: { k: kind.k, w: roads.passageWidth(w) ?? kind.w }, box: bboxOf(pts) });
  }

  const buildings = [];
  for (const r of records) {
    const tags = r.c.tags;
    const outer = r.rings[0];
    const { y, y0, top } = footing(at, outer, r.rings.slice(1));
    const [townFt, isNew] = town[r.c.id] ?? [];
    const campus = config.treeCap?.full; // the tiles that keep the heights they had before the town was added
    const inTown = !!campus && !(r.tx >= campus.tx0 && r.tx <= campus.tx1 && r.tz >= campus.tz0 && r.tz <= campus.tz1);
    const { h: base, source } = buildingHeight(tags, r.area, overrides[r.c.id], townFt, inTown);
    const h = round(Math.max(base, top + 3 - y), 2);
    const lv = parseFloat(tags['building:levels']);
    const g = [];
    for (const pw of passageWays) {
      if (pw.only?.has(r.c.id) === false || !overlap(pw.box, bboxes.get(r))) continue;
      const hit = passageThrough(pw.pts, outer);
      if (!hit) continue;
      const clear = pw.kind.k === 'road' ? 4.5 : 3; // what the passage wants; `c` is what fits under the roof
      g.push({ a: hit.a, b: hit.b, w: round(pw.kind.w + 2, 1), c: round(Math.min(clear, h - 0.5), 1), clear });
    }
    buildings.push({
      id: r.c.id, name: tags.name || null, h, source, y, y0, lv: Number.isFinite(lv) ? lv : null,
      k: buildingKind(tags, r.c.part ? tags['building:part'] : tags.building), rings: r.rings, area: r.area, tx: r.tx, tz: r.tz, g, ...(isNew ? { new: true } : {}),
    });
  }

  // roofs, before anything reads a height
  const roofWarnings = [];
  if (existsSync(ROOFS)) {
    const { stale, gone, low } = attachRoofs(buildings, JSON.parse(readFileSync(ROOFS, 'utf8')));
    for (const id of stale) roofWarnings.push(`the roof of ${id} was made for another outline: flat at the map's height`);
    for (const id of gone) roofWarnings.push(`there is a roof for ${id}, but no building on the map takes it`);
    for (const id of low) roofWarnings.push(`the roof of ${id} leaves a passage under ${PASSAGE_LOW} m high: check the roof`);
  }
  markParts(buildings);
  const bySource = {};
  for (const b of buildings) bySource[b.source] = (bySource[b.source] || 0) + 1;

  // paths -----------------------------------------------------------------------------------
  const { paths, whole } = mapPaths(wayList, wayFlat, roads.used);

  // trees -----------------------------------------------------------------------------------
  const mapped = [];
  for (const [id, n] of [...nodes.entries()].sort((a, b) => a[0] - b[0])) {
    if (n.tags?.natural === 'tree' && !overrides[`n${id}`]?.gone) mapped.push({ x: n.p[0], z: n.p[1], kind: n.tags.leaf_type === 'needleleaved' ? 1 : 0 });
  }
  for (const w of wayList) {
    if (w.tags?.natural !== 'tree_row') continue;
    const f = dedupe(wayFlat(w));
    if (f.length >= 4) for (const [x, z] of walk(f, 8, false)) mapped.push({ x, z, kind: w.tags.leaf_type === 'needleleaved' ? 1 : 0 });
  }
  // scattered trees come from the unclipped woods, in world metres, so every tile that holds a tree gets it exactly once
  // fewer scattered trees a tile outside the middle: a wooded town would be too many triangles
  const { cap, full } = config.treeCap ?? {};
  const capOf = (key) => {
    const [tx, tz] = key.split('_').map(Number);
    return tx >= full.tx0 && tx <= full.tx1 && tz >= full.tz0 && tz <= full.tz1 ? 1200 : cap;
  };
  const scan = existsSync(TREES) ? scanTrees(JSON.parse(readFileSync(TREES, 'utf8'))) : [];
  const areasOf = (kinds) => ground.filter((a) => kinds.includes(a.k)).map((a) => a.rings);
  // ground kept plain, and the War Memorial's layout, which is built by hand and has no outline
  const plain = [...(config.plainGround ?? []), ...(config.keptLawns ?? []), ...protectOf().map((p) => p.ring)];
  const { trees, stats: treeStats } = assembleTrees({
    mapped: roads.standTrees(scanHeights(mapped, scan, plain), records.map((r) => r.rings)), scan,
    plain,
    tileRange: config.tileRange, keys: baked, size: SIZE, cap: config.treeCap ? capOf : 1200,
    woods: ground.filter((a) => a.k === 'wood').map((a) => ({ rings: a.rings, leaf: a.leaf })),
    buildings: records.map((r) => r.rings),
    blockAreas: areasOf(['water', 'pitch']),
    paved: areasOf(['paving', 'parking']),
    paths: [...paths, ...roads.lines],
    taken: roads.onRoad,
  });

  const lost = [...warnings].map(([id, n]) => `relation ${id} lost ${n} way(s) that did not close into a ring`);
  memo = {
    warnings: [...lost, ...roofWarnings], osmBase: osm.osm3s?.timestamp_osm_base ?? null, originElevM, buildings, paths, areas: ground, trees, treeStats, bySource,
    lattice: roads.lattice, roadTiles: roads.tiles, graph: roads.graph, traffic: roads.traffic, roadReport: roads.report, mapPaths: whole, overviewRoads: roads.roads,
  };
  return memo;
}

// Builds the roads with everything they need and says what came out; writes nothing.
export function roadsStage() {
  for (const line of roadReport(buildModel().roadReport)) console.log(`roads: ${line}`);
}

// The crosswalks of the walk graph on disk, where there is one: the bus stands clear of them.
function walked() {
  if (!existsSync(`${DATA}walk.graph.json`)) return [];
  return crosswalks(decodeWalk(JSON.parse(readFileSync(`${DATA}walk.graph.json`, 'utf8'))));
}

// traffic.json by itself, from the raw map: the road network is made as far as its markings, which takes no ground. It
// writes nothing else, and only when that network is the one of the shipped graph.
export function trafficStage() {
  const { toWorld } = makeProjector(config);
  const baked = new Set(bakedKeys(config));
  const { traffic, graph } = buildTraffic({ ...roadInput(roadParts(readMap(loadOsm(), toWorld, baked, loadOverrides()), toWorld, baked)), crosswalks: walked() });
  const shipped = JSON.parse(readFileSync(`${DATA}roads.graph.json`, 'utf8'));
  // all but what the profiles add: the heights, and which pieces are bridges
  const flat = (g) => JSON.stringify([g.n.filter((v, i) => i % 4 !== 2), g.e.map((v, i) => (i % 9 === 4 ? v & ~FLAG.BRIDGE : v)), g.u, g.t]);
  if (flat(graph) !== flat(shipped)) throw new Error('the roads of this map are not those of roads.graph.json: run the world stage');
  // the walk graph on disk, where there is one; the walks stage does the same after making it
  if (existsSync(`${DATA}walk.graph.json`)) {
    const walk = decodeWalk(JSON.parse(readFileSync(`${DATA}walk.graph.json`, 'utf8')));
    signalWalks(traffic, shipped, walk, lanesOf(shipped, traffic, pathToFileURL(DATA)));
  }
  const text = JSON.stringify(traffic);
  writeFileSync(`${DATA}traffic.json`, text);
  for (const line of trafficReport(traffic, graph)) console.log(`traffic: ${line}`);
  console.log(`traffic: traffic.json ${text.length} bytes`);
}

export function worldStage() {
  const model = buildModel();
  const out = emitTiles(model);
  mkdirSync(`${DATA}t`, { recursive: true });
  writeTiles(out);
  const c = out.totals;
  console.log(`world: ${c.b} buildings, ${c.p} path pieces, ${c.a} area pieces, ${c.t} trees in ${out.tiles.size} tiles; overview.json ${out.overviewBytes} bytes`);
  for (const w of model.warnings) console.warn(`world: warning: ${w}`);
  for (const line of roadReport(model.roadReport)) console.log(`world: roads: ${line}`);
  if (model.treeStats) console.log(`world: trees: ${model.treeStats.mapped} mapped kept, ${model.treeStats.droppedInBuildings} dropped inside buildings, ${model.treeStats.droppedOnPaths} dropped on paths, ${model.treeStats.scan} from the laser scan (left out: ${Object.entries(model.treeStats.scanDropped).map(([why, n]) => `${why} ${n}`).join(', ')}), ${model.treeStats.scattered} scattered, most in one tile ${model.treeStats.busiest}`);
  console.log(`world: height sources ${JSON.stringify(model.bySource)}`);
}
