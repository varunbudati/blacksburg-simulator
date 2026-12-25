import { mkdirSync, writeFileSync } from 'node:fs';
import { writePack } from '../../src/shared/binpack.js';
import { obb, pointInRings } from '../../src/shared/poly.js';
import { decodeRoof, meanRoofHeight } from '../../src/shared/roofs.js';
import { makeProjector } from '../../src/shared/geo.js';
import { DATA, FAR_GRID_FILE, config, farGridFromConfig, gridFromConfig, loadGrid, originElevation, toCm } from './terrain.mjs';
import { farRange } from './area.mjs';
import { areaKind } from './classify.mjs';
import { loadLand } from './overpass.mjs';
import { assignHoles, stitchRings } from './rings.mjs';
import { buildModel } from './world.mjs';
import { emitTiles } from './tiles.mjs';

// Land-cover classes: 0 grass, 1 wood, 2 water, 3 pitch, 4 paving, 5 parking, 6 building.
const CLASS = { grass: 0, wood: 1, water: 2, pitch: 3, paving: 4, parking: 5 };
const PAINT_ORDER = ['wood', 'pitch', 'parking', 'paving', 'water'];

// The wood and water of the margin download as areas, [{ k, rings }] in world metres.
function landAreas(json) {
  const { toWorld } = makeProjector(config);
  const nodes = new Map(), ways = new Map(), relations = [];
  for (const e of json.elements) {
    if (e.type === 'node') nodes.set(e.id, toWorld(e.lat, e.lon));
    // the answer can list a way twice, the second time without its tags
    else if (e.type === 'way') { if (e.tags || !ways.has(e.id)) ways.set(e.id, e); }
    else if (e.type === 'relation') relations.push(e);
  }
  const flat = (w) => w.nodes.flatMap((id) => nodes.get(id) ?? []);
  const areas = [];
  const add = (tags, rings) => {
    const k = tags && areaKind(tags);
    if ((k === 'wood' || k === 'water') && rings[0].length >= 6) areas.push({ k, rings });
  };
  for (const w of ways.values()) if (w.nodes.length >= 4 && w.nodes[0] === w.nodes[w.nodes.length - 1]) add(w.tags, [flat(w)]);
  for (const r of relations) {
    const members = r.members.filter((m) => m.type === 'way' && ways.has(m.ref))
      .map((m) => ({ role: m.role === 'inner' ? 'inner' : 'outer', pts: flat(ways.get(m.ref)) }));
    const { outers, inners } = stitchRings(members);
    for (const rings of assignHoles(outers, inners)) add(r.tags, rings);
  }
  return areas;
}

// The far heights: the 16 m grid `wide` over the far range, and inside the baked rectangle the tiles' own nodes: those
// of `lattice` where the roads have shaped it, else the 2 m grid's samples.
// Land outside the rectangle that is too high or low for the files is clamped and counted: nobody stands there.
export function farHeights(grid, wide, originElevM, cfg = config, lattice = null) {
  const g = gridFromConfig(cfg), far = farGridFromConfig(cfg);
  const nx = g.farNx, nz = g.farNz;
  const h = new Int16Array(nx * nz);
  let clamped = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = far.minX + i * cfg.farStep, z = far.minZ + j * cfg.farStep;
      if (x >= g.minX && x <= g.maxX && z >= g.minZ && z <= g.maxZ) {
        h[j * nx + i] = lattice
          ? lattice[((z - g.minZ) / cfg.nearStep) * ((g.maxX - g.minX) / cfg.nearStep + 1) + (x - g.minX) / cfg.nearStep]
          : toCm(grid[((z - g.minZ) / cfg.bakeStep) * g.width + (x - g.minX) / cfg.bakeStep], originElevM);
        continue;
      }
      const v = Math.round((wide[j * nx + i] - originElevM) * 100);
      if (v > 32767 || v < -32768) clamped++;
      h[j * nx + i] = Math.max(-32768, Math.min(32767, v));
    }
  }
  return { h, nx, nz, x0: far.minX, z0: far.minZ, clamped };
}

function paintCover(model, land, nx, nz, x0, z0, step) {
  const cover = new Uint8Array(nx * nz);
  const paint = (rings, cls) => {
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    const f = rings[0];
    for (let i = 0; i < f.length; i += 2) {
      bx0 = Math.min(bx0, f[i]); bx1 = Math.max(bx1, f[i]);
      bz0 = Math.min(bz0, f[i + 1]); bz1 = Math.max(bz1, f[i + 1]);
    }
    const i0 = Math.max(0, Math.ceil((bx0 - x0) / step)), i1 = Math.min(nx - 1, Math.floor((bx1 - x0) / step));
    const j0 = Math.max(0, Math.ceil((bz0 - z0) / step)), j1 = Math.min(nz - 1, Math.floor((bz1 - z0) / step));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) if (pointInRings(rings, x0 + i * step, z0 + j * step)) cover[j * nx + i] = cls;
    }
  };
  // the margin's land first, so that the model's areas lie over it
  for (const areas of [land, model.areas]) {
    for (const kind of PAINT_ORDER) for (const a of areas) if (a.k === kind) paint(a.rings, CLASS[kind]);
  }
  for (const b of model.buildings) paint(b.rings, 6);
  return cover;
}

// The far boxes of one building, each [cx, cz, halfW, halfD, angle, base, top]: the outline's oriented box, unless
// world.config.json gives boxes by hand (farBoxes), so that a hand-built model keeps its shape from far off. An empty
// list writes none. tools/check-data.mjs expects the same.
export function farBoxesOf(id, ring, base, top, hand = config.farBoxes) {
  if (hand?.[id]) return hand[id];
  const box = obb(ring);
  return [[box.cx, box.cz, box.halfW, box.halfD, box.angle, base, top]];
}

export function farStage() {
  const land = config.farMargin > 0 ? landAreas(loadLand()) : []; // first: it fails fast
  const model = buildModel();
  const { tiles } = emitTiles(model);
  const grid = loadGrid();
  const originElevM = originElevation(grid);
  const wide = config.farMargin > 0 ? loadGrid(FAR_GRID_FILE, farGridFromConfig(config)) : null;
  const { h, nx, nz, x0, z0, clamped } = farHeights(grid, wide, originElevM, config, model.lattice);
  if (clamped) console.warn(`far: ${clamped} heights outside the baked rectangle were clamped to the limit of the file`);
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  const far = farRange(config);
  const meta = { v: 3, tileRange: far, farStep: config.farStep, nx, nz, x0, z0 };
  // one box per building (or the hand-given ones), tiles in row-major order and buildings by id inside a tile, as in the tile JSON
  const boxes = [];
  const farTiles = (far.tx1 - far.tx0 + 1) * (far.tz1 - far.tz0 + 1);
  const tileStart = new Uint32Array(farTiles + 1);
  const size = config.tileSize;
  let count = 0;
  // row by row over the far rectangle; a tile that is not baked holds none
  for (let idx = 0; idx < farTiles; idx++) {
    const tx = far.tx0 + (idx % (far.tx1 - far.tx0 + 1)), tz = far.tz0 + Math.floor(idx / (far.tx1 - far.tx0 + 1));
    tileStart[idx] = count;
    const t = tiles.get(`${tx}_${tz}`);
    if (!t) continue;
    const byId = new Map(model.buildings.filter((b) => b.tx === t.tx && b.tz === t.tz).map((b) => [b.id, b]));
    for (const rec of t.b) {
      const b = byId.get(rec.id);
      const world = b.outerDm.map((v, i) => v / 10 + (i % 2 ? t.tz : t.tx) * size);
      // a box is flat: under a shaped roof it ends at the roof's mean height, so that the building does not grow far off
      const top = rec.f ? meanRoofHeight(decodeRoof(rec.f, t.tx * size, t.tz * size, b.y, rec.r)) : b.y + b.h;
      const own = farBoxesOf(rec.id, world, b.y0, top);
      boxes.push(...own.flat());
      count += own.length;
    }
  }
  tileStart[farTiles] = count;
  const pack = writePack(meta, {
    h,
    cover: paintCover(model, land, nx, nz, x0, z0, config.farStep),
    boxes: new Float32Array(boxes),
    tileStart,
  });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(`${DATA}far.bin`, new Uint8Array(pack));

  const tilesOut = {};
  for (const [key, t] of tiles) tilesOut[key] = t.counts;
  const manifest = {
    v: 1,
    origin: { e: config.origin.e, n: config.origin.n, zone: config.utmZone },
    originElevM,
    tileSize: config.tileSize,
    nearStep: config.nearStep,
    farStep: config.farStep,
    tileRange: { tx0, tz0, tx1, tz1 },
    farRange: far,
    tiles: tilesOut,
    osmBase: model.osmBase,
    // what the data check cannot count from the files
    roads: { fallbacks: model.roadReport.fallbacks.length },
    bakedAt: new Date().toISOString(),
    credits: ['\u00A9 OpenStreetMap contributors', 'Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP).', 'Building heights: Town of Blacksburg (CC0)'],
  };
  writeFileSync(`${DATA}manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`far: far.bin ${pack.byteLength} bytes, manifest.json with ${Object.keys(tilesOut).length} tiles, ${count} boxes`);
}
