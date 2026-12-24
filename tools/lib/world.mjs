// The outline simplifying and sliver rules are adapted from the Campus toolkit's fetch_campus.py (MIT licence, see CREDITS.md).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { makeProjector } from '../../src/shared/geo.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { ringArea, ringCentroid, pointInRings, simplifyDP } from '../../src/shared/poly.js';
import { decodeRoof, lowestRoofOver } from '../../src/shared/roofs.js';
import { tileOf } from '../../src/shared/tilegrid.js';
import { DATA, G, ROOT, config, loadGrid, originElevation, toCm } from './terrain.mjs';
import { loadOsm } from './overpass.mjs';
import { areaKind, buildingHeight, keepsPlain, onPlainGround, pathKind, skipBuilding, buildingKind } from './classify.mjs';
import { bakedKeys } from './area.mjs';
import { passageThrough } from './passages.mjs';
import { publicTags } from './names.mjs';
import { assignHoles, stitchRings } from './rings.mjs';
import { emitTiles, writeTiles } from './tiles.mjs';
import { dmRing, hasRoof, outlineKey, outlineRings } from './outlines.mjs';
import { assembleTrees } from './treelist.mjs';

const OVERRIDES = `${ROOT}tools/overrides.json`;
const ROOFS = `${ROOT}tools/roofs.json`; // made by tools/roofs/; the bake works without it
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

function groundSampler(grid) {
  const originElevM = originElevation(grid);
  const step = config.nearStep;
  const nx = (G.maxX - G.minX) / step + 1, nz = (G.maxZ - G.minZ) / step + 1;
  const cm = new Int16Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) cm[j * nx + i] = toCm(grid[j * G.stride * G.width + i * G.stride], originElevM);
  }
  return { originElevM, at: (x, z) => latticeHeight(cm, nx, step, x - G.minX, z - G.minZ, nz) };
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

export function buildModel() {
  if (memo) return memo;
  const osm = loadOsm();
  const grid = loadGrid();
  const ground = groundSampler(grid);
  const { toWorld } = makeProjector(config);
  const overrides = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {};
  const town = existsSync(TOWN_HEIGHTS) ? JSON.parse(readFileSync(TOWN_HEIGHTS, 'utf8')).b : {};
  const baked = new Set(bakedKeys(config));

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
    const [cx, cz] = ringCentroid(cleaned.rings[0]);
    const [tx, tz] = tileOf(cx, cz);
    if (!baked.has(`${tx}_${tz}`)) return null;
    return { c, ...cleaned, tx, tz };
  };
  for (const c of candidates.filter((x) => !x.part)) {
    const cl = clean(c);
    const p = cl && place(c, cl);
    if (p) { records.push(p); bboxes.set(p, bboxOf(p.rings[0])); }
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

  // passages: building_passage ways
  const passageWays = [];
  for (const w of wayList) {
    if (w.tags?.tunnel !== 'building_passage') continue;
    const kind = pathKind(w.tags);
    const pts = wayFlat(w);
    if (kind && pts.length >= 4) passageWays.push({ pts, kind, box: bboxOf(pts) });
  }

  const buildings = [];
  for (const r of records) {
    const tags = r.c.tags;
    const outer = r.rings[0];
    const samples = walk(outer, Math.min(4, perimeter(outer) / 8), true).map(([x, z]) => ground.at(x, z));
    const sorted = samples.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const y = round(median, 2), y0 = round(sorted[0], 2), top = sorted[sorted.length - 1];
    const [townFt, isNew] = town[r.c.id] ?? [];
    const campus = config.treeCap?.full; // the tiles that keep the heights they had before the town was added
    const inTown = !!campus && !(r.tx >= campus.tx0 && r.tx <= campus.tx1 && r.tz >= campus.tz0 && r.tz <= campus.tz1);
    const { h: base, source } = buildingHeight(tags, r.area, overrides[r.c.id], townFt, inTown);
    const h = round(Math.max(base, top + 3 - y), 2);
    const lv = parseFloat(tags['building:levels']);
    const g = [];
    for (const pw of passageWays) {
      if (!overlap(pw.box, bboxes.get(r))) continue;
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
  const paths = [];
  for (const w of wayList) {
    const tags = w.tags;
    if (!tags || (tags.tunnel && tags.tunnel !== 'building_passage')) continue;
    const kind = pathKind(tags);
    if (!kind) continue;
    const pts = dedupe(simplifyDP(dedupe(wayFlat(w)), 0.6, false));
    // lawns named in the config stay plain: a path that lies wholly on one is not drawn
    if (pts.length >= 4 && !keepsPlain(pts, config.plainGround)) paths.push({ id: `w${w.id}`, k: kind.k, w: round(kind.w, 1), pts });
  }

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

  // trees -----------------------------------------------------------------------------------
  const mapped = [];
  for (const [, n] of [...nodes.entries()].sort((a, b) => a[0] - b[0])) {
    if (n.tags?.natural === 'tree') mapped.push({ x: n.p[0], z: n.p[1], kind: n.tags.leaf_type === 'needleleaved' ? 1 : 0 });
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
  const { trees, stats: treeStats } = assembleTrees({
    mapped, tileRange: config.tileRange, keys: baked, size: SIZE, cap: config.treeCap ? capOf : 1200,
    woods: areas.filter((a) => a.k === 'wood').map((a) => ({ rings: a.rings, leaf: a.leaf })),
    buildings: records.map((r) => r.rings),
    blockAreas: areas.filter((a) => ['water', 'pitch', 'paving', 'parking'].includes(a.k)).map((a) => a.rings),
    paths,
  });

  const lost = [...warnings].map(([id, n]) => `relation ${id} lost ${n} way(s) that did not close into a ring`);
  memo = { warnings: [...lost, ...roofWarnings], osmBase: osm.osm3s?.timestamp_osm_base ?? null, originElevM: ground.originElevM, buildings, paths, areas, trees, treeStats, bySource };
  return memo;
}

export function worldStage() {
  const model = buildModel();
  const out = emitTiles(model);
  mkdirSync(`${DATA}t`, { recursive: true });
  writeTiles(out);
  const c = out.totals;
  console.log(`world: ${c.b} buildings, ${c.p} path pieces, ${c.a} area pieces, ${c.t} trees in ${out.tiles.size} tiles; overview.json ${out.overviewBytes} bytes`);
  for (const w of model.warnings) console.warn(`world: warning: ${w}`);
  if (model.treeStats) console.log(`world: trees: ${model.treeStats.mapped} mapped kept, ${model.treeStats.droppedInBuildings} dropped inside buildings, ${model.treeStats.droppedOnPaths} dropped on paths, ${model.treeStats.scattered} scattered, most in one tile ${model.treeStats.busiest}`);
  console.log(`world: height sources ${JSON.stringify(model.bySource)}`);
}
