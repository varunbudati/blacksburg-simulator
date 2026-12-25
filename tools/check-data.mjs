import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../src/shared/binpack.js';
import { obb, pointInRing, ringArea } from '../src/shared/poly.js';
import { decodeRoof, meanRoofHeight, roofProblems } from '../src/shared/roofs.js';
import { buildingHeight, onPlainGround } from './lib/classify.mjs';
import { HOMES, personal } from './lib/names.mjs';
import { bakedKeys, farRange } from './lib/area.mjs';
import { tileKey } from '../src/shared/tilegrid.js';
import { SURFACE, decodeRoads, roadPaths } from '../src/shared/road.js';
import { coverRoads, measureRoads } from './lib/roads/check.mjs';
import { PHOTOS, webpSize } from '../src/shared/photofiles.js';
import { protectOf } from './lib/roads/protect.mjs';
import { segmentIndex } from './lib/scatter.mjs';
import { G, config } from './lib/terrain.mjs';
import { SIGNS } from '../src/realistic/signs-data.js';
import { decodeWalk } from '../src/shared/walk-graph.js';
import { LAMPS } from '../src/shared/lamp-posts.js';

const DATA = fileURLToPath(new URL('../public/data/', import.meta.url));
const problems = [];
const fail = (m) => problems.push(m);

const manifest = JSON.parse(readFileSync(`${DATA}manifest.json`, 'utf8'));
const { tx0, tz0, tx1, tz1 } = config.tileRange;
const expect = config.expect; // how much map data this area should hold
const count = (n) => n.toLocaleString('en-US');
if (JSON.stringify(manifest.tileRange) !== JSON.stringify(config.tileRange)) fail('manifest.json tileRange differs from world.config.json');
const grid = { v: 1, tileSize: config.tileSize, nearStep: config.nearStep, farStep: config.farStep };
for (const [name, want] of Object.entries(grid)) if (manifest[name] !== want) fail(`manifest.json ${name} is ${manifest[name]}, expected ${want}`);
const o = manifest.origin ?? {};
if (o.e !== config.origin.e || o.n !== config.origin.n || o.zone !== config.utmZone) fail('manifest.json origin differs from world.config.json');
// every data address carries ?v=bakedAt, so without it browsers keep old files
if (Number.isNaN(Date.parse(manifest.bakedAt))) fail('manifest.json has no bakedAt date');
const keys = bakedKeys(config);
if (expect.tiles !== undefined && keys.length !== expect.tiles) fail(`${keys.length} tiles, expected ${count(expect.tiles)}`);
const far = farRange(config);
const farWide = far.tx1 - far.tx0 + 1, farTiles = farWide * (far.tz1 - far.tz0 + 1);
// without a margin the manifest may leave farRange out: it is the tile range
if (JSON.stringify(manifest.farRange ?? manifest.tileRange) !== JSON.stringify(far)) fail('manifest.json farRange differs from world.config.json');
const M = G.samplesPerTile;

const expected = new Set(keys.flatMap((k) => [`${k}.h.bin`, `${k}.json`]));
for (const f of readdirSync(`${DATA}t`)) if (!expected.has(f)) fail(`stray file t/${f}`);

// paths are { pts: [x, z, x, z, ...] }, two points or more
function checkPaths(name, paths) {
  const bad = paths.findIndex((p) => !(Array.isArray(p.pts) && p.pts.length >= 4 && p.pts.length % 2 === 0 && p.pts.every(Number.isFinite)));
  if (bad >= 0) fail(`${name} path ${bad} is not a list of at least two points`);
}

// ground that is kept plain: no path may reach more than PLAIN_EDGE metres onto it (the roads and walks round it
// run along or just over its edge)
const PLAIN_EDGE = 4;
function edgeDistance(ring, x, z, closed = true) {
  let best = Infinity;
  for (let i = closed ? 0 : 2, j = closed ? ring.length - 2 : 0; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], len2 = dx * dx + dz * dz;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t));
  }
  return best;
}
const onPlain = (x, z) => (config.plainGround ?? []).some((ring) => pointInRing(ring, x, z) && edgeDistance(ring, x, z) > PLAIN_EDGE);
// pts are decimetres in the tile; sampled every metre
function checkPlain(name, paths, ox, oz) {
  paths.forEach((p, n) => {
    for (let i = 0; i + 3 < (p.pts?.length ?? 0); i += 2) {
      const ax = ox + p.pts[i] / 10, az = oz + p.pts[i + 1] / 10;
      const dx = ox + p.pts[i + 2] / 10 - ax, dz = oz + p.pts[i + 3] / 10 - az;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
      for (let s = 0; s <= steps; s++) {
        const x = ax + (dx * s) / steps, z = az + (dz * s) / steps;
        if (onPlain(x, z)) { fail(`${name} path ${n} is on the plain ground at ${x.toFixed(1)}, ${z.toFixed(1)}`); return; }
      }
    }
  });
}

// no hard or wet area may reach the plain ground either
const HARD = new Set(['paving', 'parking', 'pitch', 'water']);
function checkPlainAreas(name, areas, ox, oz) {
  areas.forEach((a, n) => {
    if (!HARD.has(a.k)) return;
    const rings = a.r.map((r) => r.map((v, i) => v / 10 + (i % 2 ? oz : ox)));
    if (onPlainGround(rings, config.plainGround)) fail(`${name} ${a.k} area ${n} is on the plain ground`);
  });
}

// terrain
const tiles = new Map();
const on = readdirSync(`${DATA}t`).filter((f) => f.endsWith('.h.bin')).sort();
if (on.length !== keys.length) fail(`expected ${keys.length} height files, found ${on.length}`);
for (const k of keys) {
  const f = `${DATA}t/${k}.h.bin`;
  if (!existsSync(f)) { fail(`missing ${k}.h.bin`); continue; }
  const b = readFileSync(f);
  if (b.length !== G.tileBytes) { fail(`${k}.h.bin is ${b.length} bytes, expected ${G.tileBytes}`); continue; }
  tiles.set(k, new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
}
const mk = Object.keys(manifest.tiles).sort().join();
if (mk !== [...keys].sort().join()) fail(`manifest.json does not list the same ${keys.length} tile keys as the height files`);

let min = Infinity, max = -Infinity;
for (const [k, h] of tiles) {
  for (const v of h) { if (v < min) min = v; if (v > max) max = v; }
  const [tx, tz] = k.split('_').map(Number);
  const east = tiles.get(tileKey(tx + 1, tz));
  if (east) for (let j = 0; j < M; j++) if (h[j * M + M - 1] !== east[j * M]) { fail(`edge mismatch between ${k} and east neighbour at row ${j}`); break; }
  const south = tiles.get(tileKey(tx, tz + 1));
  if (south) for (let i = 0; i < M; i++) if (h[(M - 1) * M + i] !== south[i]) { fail(`edge mismatch between ${k} and south neighbour at column ${i}`); break; }
}
// beside plain land, which is drawn every 16 m, an edge lies on the line between those nodes
const every = config.farStep / config.nearStep;
for (const [k, h] of tiles) {
  const [tx, tz] = k.split('_').map(Number);
  const sides = [[0, -1, (m) => m], [1, 0, (m) => m * M + M - 1], [0, 1, (m) => (M - 1) * M + m], [-1, 0, (m) => m * M]];
  for (const [dx, dz, at] of sides) {
    if (tiles.has(tileKey(tx + dx, tz + dz))) continue;
    let worst = 0;
    for (let m = 0; m < M; m++) {
      const a = Math.min(m - (m % every), M - 1 - every), u = (m - a) / every;
      worst = Math.max(worst, Math.abs(h[at(a)] * (1 - u) + h[at(a + every)] * u - h[at(m)]));
    }
    if (worst > 1) fail(`edge of ${k} is ${(worst / 100).toFixed(2)} m off the plain land beside it`);
  }
}
const [low, high] = expect.heights;
if (tiles.size && (min < low * 100 || max > high * 100)) fail(`heights outside ${low} m to ${high} m: ${min / 100} to ${max / 100}`);

// far.bin against tiles
if (existsSync(`${DATA}far.bin`)) {
  const { meta, arrays } = readPack(readFileSync(`${DATA}far.bin`));
  const { nx, nz } = meta;
  if (nx !== G.farNx || nz !== G.farNz || arrays.h.length !== nx * nz) fail('far.bin h has the wrong size');
  else if (JSON.stringify(meta.tileRange) !== JSON.stringify(far)) fail('far.bin covers another range than world.config.json says');
  else if (tiles.size === keys.length) {
    // the far nodes on each baked tile, its edges included, are samples of that tile
    let bad = 0;
    const size = config.tileSize, step = meta.farStep, side = size / step;
    for (const [k, t] of tiles) {
      const [tx, tz] = k.split('_').map(Number);
      const i0 = (tx * size - meta.x0) / step, j0 = (tz * size - meta.z0) / step;
      for (let j = 0; j <= side; j++) {
        for (let i = 0; i <= side; i++) {
          if (arrays.h[(j0 + j) * nx + i0 + i] !== t[((j * step) / config.nearStep) * M + (i * step) / config.nearStep]) bad++;
        }
      }
    }
    if (bad) fail(`${bad} far.bin heights differ from the tile samples`);
  }
} else fail('far.bin is missing');

// map data: tile JSON, overview.json, far.bin boxes
// the homes whose name the map gives for a public place; a new one is looked at before it is added
const namedHomes = new Set(config.namedHomes);
const jsonTiles = new Map();
const CODES = new Set(Object.values(SURFACE)); // what a junction or a walk may be made of
const decoded = []; // [key, the tile's roads]
let allBuildings = 0, namedCount = 0, treeCount = 0, pathCount = 0, areaCount = 0;
const buildingsById = new Map();
const sourceCounts = { tag: 0, levels: 0, kind: 0, area: 0 };
// the tiles do not say where a roof came from: the file the bake read does
const roofsFile = fileURLToPath(new URL('./roofs.json', import.meta.url));
const roofsMade = existsSync(roofsFile) ? JSON.parse(readFileSync(roofsFile, 'utf8')).buildings : {};
const roofCounts = { scan: 0, rule: 0, unlisted: 0 };
const areaBuilt = [];
const boxesFromJson = [];
const near = (a, b, e) => Math.abs(a - b) <= e;
// Ground that is kept plain: the bake adds no scanned tree on it or within 6 m, so only the map's own trees are there.
const plainRings = [...(config.plainGround ?? []), ...(config.keptLawns ?? []), ...protectOf().map((p) => p.ring)];
const byPlain = segmentIndex(plainRings.flatMap((r) => Array.from({ length: r.length / 2 }, (_, i) => (
  { ax: r[i * 2], az: r[i * 2 + 1], bx: r[(i * 2 + 2) % r.length], bz: r[(i * 2 + 3) % r.length], r: 6 }))));
let plainTrees = 0;
for (const k of keys) {
  const f = `${DATA}t/${k}.json`;
  if (!existsSync(f)) { fail(`missing ${k}.json`); continue; }
  const size = statSync(f).size;
  if (size >= 250 * 1024) fail(`${k}.json is ${size} bytes, over the 250 KB limit`);
  let t;
  try { t = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail(`${k}.json is not valid JSON`); continue; }
  jsonTiles.set(k, t);
  const [tx, tz] = k.split('_').map(Number);
  const mt = manifest.tiles[k];
  if (!mt || mt.b !== t.b.length || mt.p !== t.p.length || mt.a !== t.a.length || mt.t !== t.t.length / 4) fail(`manifest counts for ${k} do not match ${k}.json`);
  if (!['v,b,p,a,t', 'v,b,p,a,t,r'].includes(Object.keys(t).join())) fail(`${k}.json keys are not v,b,p,a,t and then r where it has roads`);
  if (t.t.length % 4) fail(`${k}.json tree list is not a multiple of 4`);
  treeCount += t.t.length / 4;
  const { cap, full } = config.treeCap; // mapped, scanned and scattered trees together
  const most = tx >= full.tx0 && tx <= full.tx1 && tz >= full.tz0 && tz <= full.tz1 ? 1200 : cap;
  if (t.t.length / 4 > most) fail(`${k}.json has ${t.t.length / 4} trees, over the ${count(most)} limit`);
  for (let i = 0; i < t.t.length; i += 4) {
    if (!(t.t[i] >= 0 && t.t[i] <= 2559 && t.t[i + 1] >= 0 && t.t[i + 1] <= 2559)) { fail(`${k}.json tree at ${t.t[i]}, ${t.t[i + 1]} is outside 0..2559`); break; }
  }
  for (let i = 0; i < t.t.length; i += 4) {
    const x = tx * config.tileSize + t.t[i] / 10, z = tz * config.tileSize + t.t[i + 1] / 10;
    if (byPlain(x, z) || plainRings.some((r) => pointInRing(r, x, z))) plainTrees++;
  }
  // no trunk stands in the carriageway of a town street: 0.75 m in from the edge of a road of up to 8 m
  const streets = [...t.p, ...(t.r ? roadPaths(t.r) : [])].filter((p) => p.k === 'road' && p.w <= 8);
  for (let i = 0; i < t.t.length; i += 4) {
    const x = t.t[i], z = t.t[i + 1];
    // decimetres; a centimetre to spare for the rounding of both
    if (streets.some((p) => edgeDistance(p.pts, x, z, false) < (p.w / 2 - 0.75) * 10 - 1)) fail(`${k}.json tree at ${x}, ${z} stands in a road`);
  }
  pathCount += t.p.length;
  areaCount += t.a.length;
  checkPaths(`${k}.json`, t.p);
  checkPlain(`${k}.json`, t.p, tx * config.tileSize, tz * config.tileSize);
  if (t.r) {
    // the version of the record the game reads
    if (t.r.v !== 1) fail(`${k}.json roads are version ${t.r.v}, expected 1`);
    try {
      decoded.push([k, decodeRoads(t.r, tx, tz)]);
      const odd = [...decoded.at(-1)[1].polys, ...decoded.at(-1)[1].walks].find((s) => !CODES.has(s.c));
      if (odd) fail(`${k}.json has a junction or walk with surface code ${odd.c}`);
      checkPlain(`${k}.json road or walk`, roadPaths(t.r), tx * config.tileSize, tz * config.tileSize);
    } catch (e) { fail(`${k}.json roads cannot be read: ${e.message}`); }
  }
  checkPlainAreas(`${k}.json`, t.a, tx * config.tileSize, tz * config.tileSize);
  const boxesHere = [];
  for (const b of t.b) {
    allBuildings++;
    if (b.n) namedCount++;
    // the name itself is not printed: it may be a resident's
    if (b.n && (HOMES.has(b.k) || personal(b.n)) && !namedHomes.has(b.id)) fail(`building ${b.id} has a name that may be a resident's: not in namedHomes of world.config.json`);
    buildingsById.set(b.id, b);
    for (let r = 0; r < b.r.length; r++) {
      const ring = b.r[r];
      // rings are stored open: at least 3 points, an even number of numbers, and no repeated closing point
      if (ring.length < 6 || ring.length % 2) fail(`building ${b.id} ring ${r} has ${ring.length} numbers: rings are stored open and need an even count of at least 6`);
      else if (ring[0] === ring[ring.length - 2] && ring[1] === ring[ring.length - 1]) fail(`building ${b.id} ring ${r} repeats its first point: rings are stored open, so the last point must not repeat the first`);
      else if (r === 0 && Math.abs(ringArea(ring)) / 100 < 12) fail(`building ${b.id} has a footprint of ${(Math.abs(ringArea(ring)) / 100).toFixed(1)} m2`);
    }
    if (['shed', 'garage', 'garages', 'carport'].includes(b.k) && b.h > 8 && Math.abs(ringArea(b.r[0])) / 100 < 60) fail(`building ${b.id} is a small ${b.k} ${b.h} m high`);
    if (!(b.y0 <= b.y)) fail(`building ${b.id} has y0 ${b.y0} above y ${b.y}`);
    const world = b.r[0].map((v, i) => v / 10 + (i % 2 ? tz : tx) * config.tileSize);
    const box = obb(world);
    // a far box ends at the top, under a shaped roof at the roof's mean height
    let boxTop = b.y + b.h;
    if (b.f) {
      roofCounts[roofsMade[b.id]?.from ?? 'unlisted']++;
      const wrong = roofProblems(b.r, b.f, b.y, b.y0);
      for (const p of wrong) fail(`building ${b.id} roof: ${p}`);
      if (!wrong.length) {
        const highest = Math.max(...b.f.f.flat().map((i) => b.f.v[3 * i + 2])) / 100;
        if (!near(b.h, highest, 0.006)) fail(`building ${b.id} has h ${b.h} but its roof reaches ${highest}`);
        boxTop = meanRoofHeight(decodeRoof(b.f, tx * config.tileSize, tz * config.tileSize, b.y, b.r));
      }
    }
    // some buildings have their far boxes given by hand, as [cx, cz, halfW, halfD, angle, base, top]
    const hand = config.farBoxes?.[b.id];
    if (hand) boxesHere.push(...hand.map(([cx, cz, halfW, halfD, angle, base, top]) => [cx, cz, halfW, halfD, base, top, angle]));
    else boxesHere.push([box.cx, box.cz, box.halfW, box.halfD, b.y0, boxTop, box.angle]);
    if (b.f) continue; // its h is the roof's highest point, which says nothing about the map's height
    const outer = b.r[0].map((v) => v / 10);
    const area = Math.abs(ringArea(outer));
    const lvH = b.lv !== undefined ? Math.min(65, Math.max(2.6, b.lv * 3.6 + 1.5)) : null;
    let source = 'tag';
    if (lvH !== null && near(b.h, lvH, 0.011)) source = 'levels';
    else if (b.lv === undefined && near(b.h, buildingHeight({ building: b.k }, area).h, 0.011) && buildingHeight({ building: b.k }, area).source === 'kind') source = 'kind';
    else if (near(b.h, buildingHeight({}, area).h, 0.011)) source = 'area';
    sourceCounts[source]++;
    if (source === 'area') areaBuilt.push({ id: b.id, n: b.n, area, h: b.h });
  }
  boxesFromJson.push(boxesHere);
}
const [fewest, most] = expect.buildings;
if (allBuildings < fewest || allBuildings > most) fail(`${allBuildings} buildings, expected ${count(fewest)} to ${count(most)}`);
const [fewestRoofs, mostRoofs] = expect.roofs;
const roofCount = roofCounts.scan + roofCounts.rule + roofCounts.unlisted;
if (roofCount < fewestRoofs || roofCount > mostRoofs) fail(`${roofCount} roofs, expected ${count(fewestRoofs)} to ${count(mostRoofs)}`);
if (namedCount < expect.named) fail(`${namedCount} named buildings, expected at least ${count(expect.named)}`);
const burruss = buildingsById.get('r1074686');
if (!burruss) fail('r1074686 (Burruss Hall) is missing');
else {
  if (burruss.h !== 20.7) fail(`r1074686 has h ${burruss.h}, expected 20.7`);
  if (burruss.r.length !== 1) fail(`r1074686 has ${burruss.r.length} rings, expected exactly one outer ring`);
}
if (!buildingsById.has('w49151374')) fail('w49151374 (The Pylons) is missing');
if (!buildingsById.has('r1074689')) fail('r1074689 (Torgersen Hall) is missing');
// the Mall passes under the bridge, which the bake cuts from the Hall's outline
const bridge = buildingsById.get('r19275724');
if (!bridge || (bridge.g?.length ?? 0) < 2) fail(`r19275724 (Torgersen Bridge) has ${bridge?.g?.length ?? 0} passages, expected at least 2`);
if (pathCount < expect.paths) fail(`${pathCount} path pieces, expected at least ${count(expect.paths)}`);
if (areaCount < expect.areas) fail(`${areaCount} area pieces, expected at least ${count(expect.areas)}`);
const [fewestTrees, mostTrees] = expect.trees;
if (treeCount < fewestTrees || treeCount > mostTrees) fail(`${treeCount} trees, expected ${count(fewestTrees)} to ${count(mostTrees)} (mapped trees, trees from the laser scan and scattered woods)`);
if (plainTrees > expect.plainTrees) fail(`${plainTrees} trees on or near ground that is kept plain, expected at most ${expect.plainTrees} (the map's own)`);

if (existsSync(`${DATA}overview.json`)) {
  const ov = JSON.parse(readFileSync(`${DATA}overview.json`, 'utf8'));
  if (ov.v !== 1 || ov.b.length !== allBuildings) fail(`overview.json has ${ov.b?.length} buildings, tiles have ${allBuildings}`);
  const paths = ov.p ?? [], areas = ov.a ?? [];
  if (paths.length < expect.overviewPaths) fail(`overview.json has ${paths.length} paths, expected at least ${count(expect.overviewPaths)}`);
  if (areas.length < expect.overviewAreas) fail(`overview.json has ${areas.length} areas, expected at least ${count(expect.overviewAreas)}`);
  checkPaths('overview.json', paths);
} else fail('overview.json is missing');

// the graph of the walks, where there is one (the unit tests want it): it reads, it is not too big, and none of it is on the plain ground
if (existsSync(`${DATA}walk.graph.json`)) {
  const size = statSync(`${DATA}walk.graph.json`).size;
  if (size >= 1.5 * 1024 * 1024) fail(`walk.graph.json is ${size} bytes, over the 1.5 MB limit`);
  try {
    for (const { pts } of decodeWalk(JSON.parse(readFileSync(`${DATA}walk.graph.json`, 'utf8'))).edges) {
      let on = false;
      for (let i = 0; i < pts.length; i += 3) on ||= (config.plainGround ?? []).some((ring) => pointInRing(ring, pts[i], pts[i + 2]));
      if (on) { fail('walk.graph.json has a point on the plain ground'); break; }
    }
  } catch (e) { fail(`walk.graph.json cannot be read: ${e.message}`); }
}

if (existsSync(`${DATA}far.bin`)) {
  const { arrays } = readPack(readFileSync(`${DATA}far.bin`));
  // one box per building, but for those given by hand
  const allBoxes = boxesFromJson.reduce((n, list) => n + list.length, 0);
  if (arrays.boxes.length !== allBoxes * 7) fail(`far.bin has ${arrays.boxes.length / 7} boxes, the tiles' ${allBuildings} buildings want ${allBoxes}`);
  else if (arrays.tileStart.length !== farTiles + 1 || arrays.tileStart[farTiles] !== allBoxes) fail('far.bin tileStart does not end at the box count');
  else {
    let bad = 0;
    // row by row over the far range, and nothing outside the baked tiles
    const here = new Map(keys.map((k, idx) => [k, boxesFromJson[idx] || []]));
    for (let slot = 0; slot < farTiles; slot++) {
      const list = here.get(tileKey(far.tx0 + (slot % farWide), far.tz0 + Math.floor(slot / farWide))) ?? [];
      if (arrays.tileStart[slot + 1] - arrays.tileStart[slot] !== list.length) { bad++; continue; }
      list.forEach((e, n) => {
        const o = (arrays.tileStart[slot] + n) * 7;
        const b = arrays.boxes;
        if (!near(b[o], e[0], 0.01) || !near(b[o + 1], e[1], 0.01) || !near(b[o + 2], e[2], 0.01) || !near(b[o + 3], e[3], 0.01) || !near(b[o + 5], e[4], 0.01) || !near(b[o + 6], e[5], 0.01) || !near(b[o + 4], e[6], 0.01)) bad++;
      });
    }
    if (bad) fail(`${bad} far.bin boxes or tile ranges disagree with the tile JSON`);
    const bsum = Object.values(manifest.tiles).reduce((s, t) => s + t.b, 0);
    if (bsum !== allBuildings) fail('manifest building counts do not add up to the tile JSON');
  }
  if (arrays.cover.length !== G.farNx * G.farNz) fail('far.bin cover has the wrong size');
  else if (new Set(arrays.cover).size < 2) fail('far.bin cover is all one class');
}
// roads: the graph, what the records say about the ground, and the counts that must not grow
const GRAPH = `${DATA}roads.graph.json`;
if (manifest.roads || decoded.length || existsSync(GRAPH)) {
  const graph = existsSync(GRAPH) ? JSON.parse(readFileSync(GRAPH, 'utf8')) : null;
  if (!graph) fail('roads.graph.json is missing');
  if (!decoded.length) fail('no tile has roads');
  const edges = graph ? graph.e.length / 9 : 0;
  let km = 0;
  for (let i = 0; i < edges; i++) km += graph.e[9 * i + 2] / 10000;
  const [shortest, longest] = expect.roadKm;
  if (graph && (km < shortest || km > longest)) fail(`${km.toFixed(0)} km of road, expected ${shortest} to ${longest}`);
  const all = { edges: [], polys: [], walks: [] };
  for (const [k, roads] of decoded) {
    const unknown = graph && roads.edges.find((e) => !(e.id >= 0 && e.id < edges));
    if (unknown) fail(`${k}.json names edge ${unknown.id}, which the graph does not have`);
    for (const part of Object.keys(all)) for (const item of roads[part]) all[part].push(item);
  }
  const lost = graph ? coverRoads(all, graph, new Set(keys), config.tileSize) : [];
  if (lost.length) fail(`${lost.length} edges of the graph are not all in the tile records, first edge ${lost[0].edge} at ${lost[0].x.toFixed(0)}, ${lost[0].z.toFixed(0)} (${lost[0].by.toFixed(0)} m)`);
  const fallbacks = manifest.roads?.fallbacks;
  if (!(fallbacks >= 0)) fail('manifest.json does not say how many junctions fell back to plain asphalt');
  const found = measureRoads(all, tiles, config);
  const ceilings = [
    ['fallbacks', 'junctions of plain asphalt', fallbacks, expect.fallbacks],
    ['polys', 'places where the ground is over a junction', found.polys, expect.groundOverJunction],
    ['feet', 'skirt feet over the ground', found.feet, expect.feetOverGround],
    ['road', 'steps too high beside a road', found.road, expect.steps?.road],
    ['walk', 'steps too high behind a walk', found.walk, expect.steps?.walk],
    ['junction', 'steps too high beside a junction', found.junction, expect.steps?.junction],
    ['wide', 'skirts at their widest', found.wide, expect.skirtsAtLimit],
    ['bare', 'stretches of road with nothing under them', found.bare, expect.bareRoad],
    ['roadSteps', 'steps along a road', found.roadSteps, expect.roadSteps],
    ['lotSteps', 'steps where a road meets a car park', found.lotSteps, expect.lotSteps],
  ];
  console.log(`roads: ${km.toFixed(0)} km in ${decoded.length} tiles, ${count(all.walks.length)} walk pieces, ${count(all.polys.length)} junction surfaces`);
  for (const [, name, value, most] of ceilings) {
    const list = Array.isArray(value) ? value : null, n = list ? list.length : value;
    const worst = list?.slice().sort((a, b) => b.by - a.by).slice(0, 5).map((v) => `${v.x.toFixed(0)}, ${v.z.toFixed(0)} by ${v.by.toFixed(2)}`);
    console.log(`  ${name}: ${n} (at most ${most})${worst?.length ? `, worst at ${worst.join('; ')}` : ''}`);
    // without its ceiling a count would pass whatever it is
    if (!(most >= 0)) fail(`world.config.json has no ceiling for ${name}`);
    else if (n > most) fail(`${n} ${name}, expected at most ${most}`);
  }
}
// the lists of the map screen, made by tools/food.mjs, a row [name, kind, area, where, x, z, ax, az, yaw, group]
const FOOD_KINDS = ['restaurant', 'cafe', 'bar', 'pub', 'fast food', 'ice cream', 'bakery', 'food court', 'brewery'];
const SHOP_KINDS = ['books', 'clothes', 'gifts', 'jewelry', 'music', 'bicycles', 'sports', 'outdoor', 'art', 'crafts', 'frames', 'games', 'wine',
  'food shop', 'market', 'flowers', 'garden', 'pets', 'home', 'cameras', 'cinema', 'theater', 'museum', 'gallery', 'arcade'];
const FOOD_AREAS = ['campus', 'downtown', 'north', 'south', 'west', 'other'];
const FOOD_LEAST = 120, SHOPS_LEAST = 20;
if (existsSync(`${DATA}food.json`)) {
  const food = JSON.parse(readFileSync(`${DATA}food.json`, 'utf8'));
  if (food.v !== 1 || !/^\d{4}-\d\d-\d\d$/.test(food.date ?? '')) fail('food.json has no version 1 or no date');
  for (const [list, kinds, least] of [['spots', FOOD_KINDS, FOOD_LEAST], ['shops', SHOP_KINDS, SHOPS_LEAST]]) {
    const rows = Array.isArray(food[list]) ? food[list] : [];
    if (rows.length < least) fail(`food.json has ${rows.length} ${list}, expected at least ${least}`);
    const bad = rows.findIndex((s) => !(Array.isArray(s) && s.length === 10 && s[0] && kinds.includes(s[1]) && FOOD_AREAS.includes(s[2])
      && typeof s[3] === 'string' && typeof s[9] === 'string' && s.slice(4, 9).every(Number.isFinite)));
    if (bad >= 0) fail(`food.json ${list} row ${bad} is not [name, kind, area, where, x, z, ax, az, yaw, group]`);
  }
} else fail('food.json is missing: run `npm run food`');
// the names on the shop fronts, made by tools/signs.mjs
const sign = SIGNS.findIndex((r) => !(r.place && r.name && /^-?\d+_-?\d+$/.test(r.tile) && r.at?.length === 3 && r.n?.length === 2
  && [...r.at, ...r.n].every(Number.isFinite) && r.w > 0 && r.h > 0 && ['dark', 'light'].includes(r.ink) && ['serif', 'sans'].includes(r.face)));
if (!SIGNS.length) fail('signs-data.js is empty: run `npm run signs`');
if (sign >= 0) fail(`signs-data.js board ${sign} is not complete`);
if (SIGNS.length * 2 > 5000) fail(`${SIGNS.length} name boards are more than 5,000 triangles`);
if (!manifest.osmBase) fail('manifest.json has no osmBase');
// the aerial photo of the map screen (tools/photo.py): each file there, of its size in pixels, and not too heavy
const PHOTO_LIMIT = 6 * 1024 * 1024;
let photoBytes = 0;
for (const [name, want] of Object.entries(PHOTOS)) {
  if (!existsSync(`${DATA}photo/${name}`)) { fail(`photo/${name} is missing: run tools/photo.py`); continue; }
  const bytes = readFileSync(`${DATA}photo/${name}`);
  photoBytes += bytes.length;
  const size = webpSize(bytes);
  if (size?.[0] !== want.width || size[1] !== want.height) fail(`photo/${name} is ${size?.join(' x ') ?? 'not a WebP picture'}, expected ${want.width} x ${want.height}`);
  if (bytes.length > want.bytes) fail(`photo/${name} has ${count(bytes.length)} bytes, the most is ${count(want.bytes)}`);
}
if (photoBytes > PHOTO_LIMIT) fail(`the photo files have ${count(photoBytes)} bytes, the most is ${count(PHOTO_LIMIT)}`);
const CREDITS = ['\u00A9 OpenStreetMap contributors', 'Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP).', 'Building heights: Town of Blacksburg (CC0)'];
if (JSON.stringify(manifest.credits) !== JSON.stringify(CREDITS)) fail(`manifest.json credits are ${JSON.stringify(manifest.credits)}`);

// no street lamp (npm run lamps) stands on ground that is kept
for (let i = 0; i < LAMPS.length; i += 2) {
  const x = LAMPS[i], z = LAMPS[i + 1];
  if ([...config.noDrive, ...config.plainGround].some((ring) => pointInRing(ring, x, z))) fail(`a street lamp at ${x.toFixed(2)}, ${z.toFixed(2)} is on kept ground`);
}

const origin = tiles.get('0_0')?.[0];
if (origin !== 0) fail(`height at the origin is ${origin} cm, expected 0`);

const abs = (cm) => (manifest.originElevM + cm / 100).toFixed(2);
console.log(`origin height: ${manifest.originElevM} m above sea level (tile 0_0 sample 0 = ${origin} cm)`);
console.log(`minimum: ${min / 100} m relative (${abs(min)} m above sea level)`);
console.log(`maximum: ${max / 100} m relative (${abs(max)} m above sea level)`);
console.log(`relief: ${((max - min) / 100).toFixed(2)} m over ${tiles.size} tiles`);
console.log(`aerial photo: ${Object.keys(PHOTOS).length} files, ${(photoBytes / 1048576).toFixed(2)} MB`);
console.log(`map data (OpenStreetMap base ${manifest.osmBase}):`);
console.log(`  buildings ${allBuildings}, named ${namedCount}, path pieces ${pathCount}, area pieces ${areaCount}, trees ${treeCount}`);
console.log(`  roofs: ${roofCount} (${roofCounts.scan} from the scan, ${roofCounts.rule} by rule${roofCounts.unlisted ? `, ${roofCounts.unlisted} not in tools/roofs.json` : ''})`);
console.log(`  buildings without a roof by height source (inferred from h, lv, k and footprint; "tag" also holds overrides, the town's heights and raised heights): ${JSON.stringify(sourceCounts)}`);
console.log('  ten largest buildings whose height came from area:');
for (const b of areaBuilt.sort((a, c) => c.area - a.area || (a.id < c.id ? -1 : 1)).slice(0, 10)) {
  console.log(`    ${b.id.padEnd(12)} ${b.area.toFixed(0).padStart(6)} m2  h ${String(b.h).padStart(5)}  ${b.n || '(no name)'}`);
}
if (problems.length) {
  for (const p of problems) console.error(`FAIL: ${p}`);
  process.exit(1);
}
console.log('check:data OK');
