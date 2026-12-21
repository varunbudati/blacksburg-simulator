import { writeFileSync } from 'node:fs';
import { clipLineToRect, clipRingToRect, ringArea, simplifyDP } from '../../src/shared/poly.js';
import { tileKey, CLIP_MARGIN } from '../../src/shared/tilegrid.js';
import { DATA, config } from './terrain.mjs';

const SIZE = config.tileSize;
const MARGIN = CLIP_MARGIN;
const { tx0, tz0, tx1, tz1 } = config.tileRange;
const dm = (v) => Math.round(v * 10);

function toDm(f, ox, oz) {
  const out = [];
  for (let i = 0; i < f.length; i += 2) {
    const x = dm(f[i] - ox), z = dm(f[i + 1] - oz);
    if (out.length >= 2 && out[out.length - 2] === x && out[out.length - 1] === z) continue;
    out.push(x, z);
  }
  return out;
}
const dmRing = (f, ox, oz) => {
  const r = toDm(f, ox, oz);
  if (r.length > 2 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;
  return r;
};
function tileSpan(box) {
  const lo = (v) => Math.floor((v - MARGIN) / SIZE), hi = (v) => Math.floor((v + MARGIN) / SIZE);
  return [Math.max(lo(box.x0), tx0), Math.min(hi(box.x1), tx1), Math.max(lo(box.z0), tz0), Math.min(hi(box.z1), tz1)];
}
function boxOf(f) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]);
    z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]);
  }
  return { x0, x1, z0, z1 };
}
const rectOf = (tx, tz) => ({ minX: tx * SIZE - MARGIN, maxX: (tx + 1) * SIZE + MARGIN, minZ: tz * SIZE - MARGIN, maxZ: (tz + 1) * SIZE + MARGIN });

let memo = null;
let memoFor = null;

// Cuts the model into tile records and the overview. Pure: nothing is written here.
export function emitTiles(model) {
  if (memo && memoFor === model) return memo;
  const tiles = new Map();
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) tiles.set(tileKey(tx, tz), { tx, tz, b: [], p: [], a: [], t: [] });

  // buildings are never cut: one tile each, by footprint centroid
  for (const b of model.buildings) {
    const tile = tiles.get(tileKey(b.tx, b.tz));
    const ox = b.tx * SIZE, oz = b.tz * SIZE;
    const rec = { id: b.id };
    if (b.name) rec.n = b.name;
    rec.h = b.h; rec.y = b.y; rec.y0 = b.y0;
    if (b.lv !== null) rec.lv = b.lv;
    rec.k = b.k;
    rec.r = b.rings.map((r) => dmRing(r, ox, oz));
    if (b.g.length) rec.g = b.g.map((q) => ({ a: [dm(q.a[0] - ox), dm(q.a[1] - oz)], b: [dm(q.b[0] - ox), dm(q.b[1] - oz)], w: q.w, c: q.c }));
    tile.b.push(rec);
    b.outerDm = rec.r[0];
  }
  for (const t of tiles.values()) t.b.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // paths, clipped to each tile plus the margin
  for (const p of model.paths) {
    const [a0, a1, b0, b1] = tileSpan(boxOf(p.pts));
    for (let tz = b0; tz <= b1; tz++) {
      for (let tx = a0; tx <= a1; tx++) {
        for (const piece of clipLineToRect(p.pts, rectOf(tx, tz))) {
          const pts = toDm(piece, tx * SIZE, tz * SIZE);
          if (pts.length >= 4) tiles.get(tileKey(tx, tz)).p.push({ k: p.k, w: p.w, pts });
        }
      }
    }
  }

  // areas: outer ring clipped, then each hole; holes stay holes
  for (const a of model.areas) {
    const [a0, a1, b0, b1] = tileSpan(boxOf(a.rings[0]));
    for (let tz = b0; tz <= b1; tz++) {
      for (let tx = a0; tx <= a1; tx++) {
        const rect = rectOf(tx, tz);
        const outer = clipRingToRect(a.rings[0], rect);
        if (outer.length < 6 || Math.abs(ringArea(outer)) < 0.5) continue;
        const rings = [dmRing(outer, tx * SIZE, tz * SIZE)];
        for (let j = 1; j < a.rings.length; j++) {
          const hole = clipRingToRect(a.rings[j], rect);
          if (hole.length >= 6 && Math.abs(ringArea(hole)) >= 0.5) rings.push(dmRing(hole, tx * SIZE, tz * SIZE));
        }
        if (rings.every((r) => r.length >= 6)) tiles.get(tileKey(tx, tz)).a.push({ k: a.k, r: rings });
      }
    }
  }

  for (const t of model.trees) {
    const kind = t.kind;
    tiles.get(tileKey(t.tx, t.tz)).t.push(t.xdm, t.zdm, t.h, kind);
  }

  const totals = { b: 0, p: 0, a: 0, t: 0 };
  for (const t of tiles.values()) {
    t.counts = { b: t.b.length, p: t.p.length, a: t.a.length, t: t.t.length / 4 };
    for (const k of Object.keys(totals)) totals[k] += t.counts[k];
  }

  // overview.json: whole metres, whole area
  const w = (f) => {
    const out = [];
    for (let i = 0; i < f.length; i += 2) {
      const x = Math.round(f[i]), z = Math.round(f[i + 1]);
      if (out.length >= 2 && out[out.length - 2] === x && out[out.length - 1] === z) continue;
      out.push(x, z);
    }
    return out;
  };
  const overview = { v: 1, b: [], p: [], a: [] };
  for (const b of model.buildings) {
    const r = w(simplifyDP(b.rings[0], 2, true));
    overview.b.push(r.length >= 6 ? r : w(b.rings[0]));
  }
  for (const p of model.paths) {
    if (p.k !== 'road' && p.k !== 'mall' && !(p.k === 'walk' && pathLength(p.pts) > 40)) continue;
    const pts = w(p.pts);
    if (pts.length >= 4) overview.p.push({ k: p.k, pts });
  }
  for (const a of model.areas) {
    const rings = [];
    for (let j = 0; j < a.rings.length; j++) {
      const r = w(simplifyDP(a.rings[j], 3, true));
      if (r.length >= 6) rings.push(r); else if (j === 0) break;
    }
    if (rings.length) overview.a.push({ k: a.k, r: rings });
  }
  const overviewText = JSON.stringify(overview);
  memoFor = model;
  memo = { tiles, totals, overview: overviewText, overviewBytes: Buffer.byteLength(overviewText) };
  return memo;
}

function pathLength(f) {
  let L = 0;
  for (let i = 0; i + 3 < f.length; i += 2) L += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
  return L;
}

export function writeTiles(out) {
  for (const [key, t] of out.tiles) {
    writeFileSync(`${DATA}t/${key}.json`, JSON.stringify({ v: 1, b: t.b, p: t.p, a: t.a, t: t.t }));
  }
  writeFileSync(`${DATA}overview.json`, out.overview);
}
