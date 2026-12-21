import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { makeProjector } from '../../src/shared/geo.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { ringArea, ringCentroid, pointInRings, simplifyDP } from '../../src/shared/poly.js';
import { tileOf } from '../../src/shared/tilegrid.js';
import { DATA, G, ROOT, config, loadGrid, originElevation, toCm } from './terrain.mjs';
import { loadOsm } from './overpass.mjs';
import { areaKind, buildingHeight, pathKind } from './classify.mjs';
import { assignHoles, stitchRings } from './rings.mjs';
import { emitTiles, writeTiles } from './tiles.mjs';

const OVERRIDES = `${ROOT}tools/overrides.json`;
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

function treeHash(xdm, zdm) {
  let h = Math.imul(xdm | 0, 374761393) + Math.imul(zdm | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// -- ground ---------------------------------------------------------------------------------

function groundSampler(grid) {
  const originElevM = originElevation(grid);
  const step = config.nearStep;
  const n = (G.maxX - G.minX) / step + 1;
  const cm = new Int16Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) cm[j * n + i] = toCm(grid[j * G.stride * G.width + i * G.stride], originElevM);
  }
  return { originElevM, at: (x, z) => latticeHeight(cm, n, step, x - G.minX, z - G.minZ) };
}

// -- passages -------------------------------------------------------------------------------

function polyLength(f) {
  let L = 0;
  for (let i = 0; i + 3 < f.length; i += 2) L += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
  return L;
}
function pointAt(f, s) {
  const n = f.length;
  const L = polyLength(f);
  const seg = (i) => { const dx = f[i + 2] - f[i], dz = f[i + 3] - f[i + 1]; const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l, Math.hypot(dx, dz)]; };
  if (s <= 0) { const [ux, uz] = seg(0); return [f[0] + ux * s, f[1] + uz * s]; }
  if (s >= L) { const [ux, uz] = seg(n - 4); return [f[n - 2] + ux * (s - L), f[n - 1] + uz * (s - L)]; }
  let acc = 0;
  for (let i = 0; i + 3 < n; i += 2) {
    const [ux, uz, l] = seg(i);
    if (acc + l >= s) return [f[i] + ux * (s - acc), f[i + 1] + uz * (s - acc)];
    acc += l;
  }
  return [f[n - 2], f[n - 1]];
}

// Distances along the line `way` where it crosses the closed ring `ring`.
function crossings(way, ring) {
  const out = [];
  let acc = 0;
  for (let i = 0; i + 3 < way.length; i += 2) {
    const px = way[i], pz = way[i + 1], rx = way[i + 2] - px, rz = way[i + 3] - pz;
    const l = Math.hypot(rx, rz);
    for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
      const qx = ring[b], qz = ring[b + 1], sx = ring[a] - qx, sz = ring[a + 1] - qz;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((qx - px) * sz - (qz - pz) * sx) / den;
      const u = ((qx - px) * rz - (qz - pz) * rx) / den;
      if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) out.push(acc + Math.min(1, Math.max(0, t)) * l);
    }
    acc += l;
  }
  return out.sort((x, y) => x - y);
}

// The straight opening of a passage through a building, or null.
function passageThrough(way, outer) {
  const L = polyLength(way);
  const ev = crossings(way, outer);
  const startIn = pointInRings([outer], way[0], way[1]);
  const endIn = pointInRings([outer], way[way.length - 2], way[way.length - 1]);
  if (!ev.length && !(startIn && endIn)) return null;
  const sMin = startIn ? 0 : ev[0];
  const sMax = endIn ? L : ev[ev.length - 1];
  if (sMax - sMin < 1) return null;
  return { a: pointAt(way, sMin - 0.5), b: pointAt(way, sMax + 0.5) };
}

// -- the model ------------------------------------------------------------------------------

let memo = null;

export function buildModel() {
  if (memo) return memo;
  const osm = loadOsm();
  const grid = loadGrid();
  const ground = groundSampler(grid);
  const { toWorld } = makeProjector(config);
  const overrides = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {};
  const { tx0, tz0, tx1, tz1 } = config.tileRange;

  const nodes = new Map();
  const ways = new Map();
  const rels = [];
  for (const e of osm.elements) {
    if (e.type === 'node') nodes.set(e.id, { p: toWorld(e.lat, e.lon), tags: e.tags });
    else if (e.type === 'way') ways.set(e.id, e);
    else if (e.type === 'relation') rels.push(e);
  }
  const wayFlat = (w) => {
    const f = [];
    for (const id of w.nodes) { const n = nodes.get(id); if (n) f.push(n.p[0], n.p[1]); }
    return f;
  };
  const isClosed = (w) => w.nodes.length >= 4 && w.nodes[0] === w.nodes[w.nodes.length - 1];
  const wayList = [...ways.values()].sort((a, b) => a.id - b.id);
  rels.sort((a, b) => a.id - b.id);
  const multipolygons = rels.filter((r) => r.tags?.type === 'multipolygon');
  const relGroups = (r) => {
    const members = [];
    for (const m of r.members) {
      if (m.type !== 'way') continue;
      const w = ways.get(m.ref);
      if (w) members.push({ role: m.role === 'inner' ? 'inner' : 'outer', pts: wayFlat(w) });
    }
    const { outers, inners } = stitchRings(members);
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
  const SKIP = new Set(['roof', 'construction']);
  const candidates = []; // { id, tags, part, groups: [ [outer, ...holes] ] }
  const addCandidate = (idBase, tags, groups) => {
    const part = !tags.building;
    if (!part && SKIP.has(tags.building)) return;
    if (part) {
      if (tags['building:part'] === 'bridge') return;
      if (num(tags.min_height) > 0 || num(tags['building:min_level']) > 0) return;
    }
    groups.forEach((g, k) => candidates.push({ id: k === 0 ? idBase : `${idBase}_${k}`, tags, part, rings: g }));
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
    if (area < 12 || area / perimeter(outer) < 0.4) return null;
    return { rings, area };
  };
  const bboxes = new Map();
  const place = (c, cleaned) => {
    const [cx, cz] = ringCentroid(cleaned.rings[0]);
    const [tx, tz] = tileOf(cx, cz);
    if (tx < tx0 || tx > tx1 || tz < tz0 || tz > tz1) return null;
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
  const bySource = {};
  for (const r of records) {
    const tags = r.c.tags;
    const outer = r.rings[0];
    const samples = walk(outer, Math.min(4, perimeter(outer) / 8), true).map(([x, z]) => ground.at(x, z));
    const sorted = samples.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const y = round(median, 2), y0 = round(sorted[0], 2), top = sorted[sorted.length - 1];
    const { h: base, source } = buildingHeight(tags, r.area, overrides[r.c.id]);
    const h = round(Math.max(base, top + 3 - y), 2);
    bySource[source] = (bySource[source] || 0) + 1;
    const lv = parseFloat(tags['building:levels']);
    const g = [];
    for (const pw of passageWays) {
      if (!overlap(pw.box, bboxes.get(r))) continue;
      const hit = passageThrough(pw.pts, outer);
      if (!hit) continue;
      g.push({ a: hit.a, b: hit.b, w: round(pw.kind.w + 2, 1), c: round(Math.min(pw.kind.k === 'road' ? 4.5 : 3, h - 0.5), 1) });
    }
    buildings.push({
      id: r.c.id, name: tags.name || null, h, source, y, y0, lv: Number.isFinite(lv) ? lv : null,
      k: r.c.part ? tags['building:part'] : tags.building, rings: r.rings, area: r.area, tx: r.tx, tz: r.tz, g,
    });
  }

  // paths -----------------------------------------------------------------------------------
  const paths = [];
  for (const w of wayList) {
    const tags = w.tags;
    if (!tags || (tags.tunnel && tags.tunnel !== 'building_passage')) continue;
    const kind = pathKind(tags);
    if (!kind) continue;
    const pts = dedupe(simplifyDP(dedupe(wayFlat(w)), 0.6, false));
    if (pts.length >= 4) paths.push({ id: `w${w.id}`, k: kind.k, w: round(kind.w, 1), pts });
  }

  // areas -----------------------------------------------------------------------------------
  const areas = [];
  const addArea = (id, k, groups) => {
    groups.forEach((g, i) => {
      const rings = [];
      for (let j = 0; j < g.length; j++) {
        const s = openRing(simplifyDP(g[j], 1, true));
        if (s.length < 6) { if (j === 0) return; continue; }
        if (j === 0 && Math.abs(ringArea(s)) < 20) return;
        if (j > 0 && Math.abs(ringArea(s)) < 1) continue;
        rings.push(orient(s, j === 0));
      }
      areas.push({ id: i === 0 ? id : `${id}_${i}`, k, rings });
    });
  };
  for (const w of wayList) {
    const k = w.tags && areaKind(w.tags);
    if (k && isClosed(w)) addArea(`w${w.id}`, k, [[orient(openRing(wayFlat(w)), true)]]);
  }
  for (const r of multipolygons) {
    const k = areaKind(r.tags);
    if (k) addArea(`r${r.id}`, k, relGroups(r));
  }

  // trees -----------------------------------------------------------------------------------
  const trees = [];
  const addTree = (x, z, tags) => {
    const [tx, tz] = tileOf(x, z);
    if (tx < tx0 || tx > tx1 || tz < tz0 || tz > tz1) return;
    const xdm = Math.round((x - tx * SIZE) * 10), zdm = Math.round((z - tz * SIZE) * 10);
    trees.push({ x, z, tx, tz, xdm, zdm, h: round(7 + treeHash(xdm, zdm) * 7, 1), kind: tags.leaf_type === 'needleleaved' ? 1 : 0 });
  };
  for (const [, n] of [...nodes.entries()].sort((a, b) => a[0] - b[0])) {
    if (n.tags?.natural === 'tree') addTree(n.p[0], n.p[1], n.tags);
  }
  for (const w of wayList) {
    if (w.tags?.natural !== 'tree_row') continue;
    const f = dedupe(wayFlat(w));
    if (f.length >= 4) for (const [x, z] of walk(f, 8, false)) addTree(x, z, w.tags);
  }
  trees.sort((a, b) => a.tx - b.tx || a.tz - b.tz || a.xdm - b.xdm || a.zdm - b.zdm);

  memo = { osmBase: osm.osm3s?.timestamp_osm_base ?? null, originElevM: ground.originElevM, buildings, paths, areas, trees, bySource };
  return memo;
}
const num = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : NaN; };

export function worldStage() {
  const model = buildModel();
  const out = emitTiles(model);
  mkdirSync(`${DATA}t`, { recursive: true });
  writeTiles(out);
  const c = out.totals;
  console.log(`world: ${c.b} buildings, ${c.p} path pieces, ${c.a} area pieces, ${c.t} trees in ${out.tiles.size} tiles; overview.json ${out.overviewBytes} bytes`);
  console.log(`world: height sources ${JSON.stringify(model.bySource)}`);
}
