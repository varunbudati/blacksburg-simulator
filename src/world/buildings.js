// Adapted from the Campus toolkit's buildings.js (MIT licence, Copyright (c) 2026 Stanford Simulator contributors; see
// CREDITS.md). The facade shader (windows, floor lines, base course, cornice band, faded with distance), the parapet
// builder and the inset helper come from there, as do the wall and cap builders now in batch.js. What differs: the
// footprints are Records in world metres with holes and passages (src/shared/tiledata.js), walls are split where a
// passage runs through them, one mesh is built per streamed tile instead of per 250 m chunk, geometry is indexed, colours
// come from the active style's palette by role, and far tiles get plain boxes from the coarse pack.
//
// buildings.js: every generated building of a tile in one merged mesh with one shared facade material, and the plain
// boxes that stand in for a tile's buildings while it is only drawn coarse. A building whose roof shape is known is drawn
// by roofs.js; one without gets a flat roof here.
import * as THREE from 'three';
import { U, LIGHT, FOG, palette, facade } from './look.js';
import { ringArea } from '../shared/poly.js';
import { tileOrigin } from '../shared/tilegrid.js';
import { decodeBuildings, wallSpans, passageParts, ceilingAt, isSkipped } from '../shared/tiledata.js';
import { lowestRoofOver } from '../shared/roofs.js';
import { Batch, FACADE, PLAIN, NO_STYLE, rgb, wall, cap } from './batch.js';
import { addRoofed, facadesOf, PARAPET_AREA, PARAPET_H, PARAPET_W } from './roofs.js';

const FLOOR_H = 3.6;       // metres per floor when the building has no level count
const SMALL = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'shed', 'garage', 'hut', 'cabin']);

// 0..1 from a string (FNV-1a), the same for the same id on every run.
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100003) / 100003;
}

// The outside of a stadium stand reads as rows of seats: floor lines 0.9 m apart (the floor height), no window width,
// and a bay wider than any wall, so that no whole bay fits and no window is drawn.
const STAND_STYLE = [0.9, 0, 1e6, 0];

// Offset a ring by d metres toward its solid side, with mitred corners. Holes grow, outer rings shrink.
export function inset(r, d) {
  const n = r.length / 2, out = new Array(r.length);
  const normal = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az) || 1; return [(bz - az) / L, -(bx - ax) / L]; };
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const n1 = normal(r[2 * p], r[2 * p + 1], r[2 * i], r[2 * i + 1]), n2 = normal(r[2 * i], r[2 * i + 1], r[2 * q], r[2 * q + 1]);
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = d / Math.max(0.5, mx * n1[0] + mz * n1[1]);
    out[2 * i] = r[2 * i] - mx * k; out[2 * i + 1] = r[2 * i + 1] - mz * k;
  }
  return out;
}

// True when two edges that do not share a corner cross.
function selfIntersects(r) {
  const n = r.length / 2;
  const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  for (let i = 0; i < n; i++) {
    const i2 = (i + 1) % n;
    for (let j = i + 2; j < n; j++) {
      const j2 = (j + 1) % n;
      if (j2 === i) continue;
      const a = [r[2 * i], r[2 * i + 1], r[2 * i2], r[2 * i2 + 1]], b = [r[2 * j], r[2 * j + 1], r[2 * j2], r[2 * j2 + 1]];
      if (side(...a, b[0], b[1]) * side(...a, b[2], b[3]) < 0 && side(...b, a[0], a[1]) * side(...b, a[2], a[3]) < 0) return true;
    }
  }
  return false;
}

const reversed = r => { const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };

// The colours and facade rhythm of one building, from a hash of its id.
function look(id, kind, h, lv) {
  const r = hash(`${id}c`), pick = r < 0.62 ? palette.wall : r < 0.84 ? palette.wallAlt : palette.wallRose;
  const hsl = {};
  new THREE.Color(pick).getHSL(hsl);
  const wallCol = new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l + (hash(`${id}j`) - 0.5) * 2 * palette.wallJitter).toArray();
  const small = SMALL.has(kind);
  // A whole number of floors fills the facade: the map's count where it fits the height, else one worked out from it.
  const floors = lv > 0 && h / lv >= 2.4 && h / lv <= 5 ? lv : Math.max(1, Math.round(h / (small ? 2.9 : FLOOR_H)), Math.ceil(h / 4.4));
  const fh = Math.min(5, Math.max(2.4, h / floors));
  const ww = small ? 1 : 1.2 + hash(`${id}w`) * 0.8;
  return { wallCol, style: [fh, ww, ww + (small ? 1.8 : 1.1 + hash(`${id}b`) * 1.4), 0] };
}

// Classic's colours and rhythm for one building, in the shape addBuilding asks a paint for.
function classicPaint(rec, height, lv) {
  const { wallCol, style } = look(rec.id, rec.kind, height, lv);
  return { wall: wallCol, roof: rgb(palette.roof, 0.94 + hash(rec.id) * 0.12), trim: rgb(palette.trim), style };
}

// Everything of one building into B. `paint(rec, height, lv)` gives { wall, roof, trim, style }: linear colours and the
// facade's [floor height, window width, bay width, 0]; height is how high the main facade stands above the pad. It is
// called before anything is drawn. A batch with a `parapetEdges` list is told where the parapet tops are.
export function addBuilding(B, rec, lv, paint = classicPaint) {
  const { rings, base, foot } = rec;
  const outer = rings[0], j = hash(rec.id);
  const lift = j * 0.05; // roofs differ by up to 5 cm, so overlapping footprints do not flicker
  const T = rec.top + lift;
  const facades = rec.roof ? facadesOf(rec.roof, rec.base) : null;
  const { wall: wallCol, roof, trim, style } = paint(rec, (facades ? facades.height : rec.top) - base, lv);
  // A passage the streamer gave no ceiling (no ground heights were known): its clear height above the pad.
  const over = g => (rec.roof && lowestRoofOver(rec.roof, g)) ?? rec.top;
  const gaps = rec.gaps.map(g => (g.ceil != null ? g : { ...g, ceil: Math.min(base + g.c, over(g) - 0.5) }));
  let ins = null;
  if (!rec.roof && Math.abs(ringArea(outer)) > PARAPET_AREA) {
    // A mitred inset can fold over itself on thin shapes: then there is no parapet.
    ins = rings.map(r => inset(r, PARAPET_W));
    // An inset past the middle of a thin shape also turns inside out, which flips the sign of its area.
    const ok = ins.every((s, k) => !selfIntersects(s) && ringArea(s) * ringArea(rings[k]) > 0 && (k > 0 || Math.abs(ringArea(s)) < Math.abs(ringArea(rings[0]))));
    if (!ok) ins = null;
  }
  const parapet = ins !== null;
  const wallTop = parapet ? T + PARAPET_H : T;

  const face = rec.kind === 'stadium' ? STAND_STYLE : style;
  if (rec.roof) addRoofed(B, rec, facades, gaps, lift, { wall: wallCol, roof, trim }, face);
  else for (const ring of rings) {
    for (const s of wallSpans(ring, gaps)) {
      const ya = s.raised ? (ceilingAt(gaps, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2) ?? foot) : foot;
      wall(B, s.x0, s.z0, s.x1, s.z1, ya, wallTop, base, wallTop, wallCol, FACADE, face);
    }
  }
  for (const g of gaps) {
    const clear = g.ceil, cdx = g.bx - g.ax, cdz = g.bz - g.az, cl = Math.hypot(cdx, cdz) || 1;
    const { sides, ends, ceilings } = passageParts(rings, g, gaps.filter(o => o !== g));
    for (const s of sides) {
      // Sides run from a toward b, so a wall's face points to the left of the passage. The left-hand side's wall must
      // face right, into the passage: it is drawn the other way round.
      const off = (((s.x0 + s.x1) / 2 - g.ax) * cdz - ((s.z0 + s.z1) / 2 - g.az) * cdx) / cl;
      if (off > 0) wall(B, s.x1, s.z1, s.x0, s.z0, foot, clear, base, wallTop, wallCol, PLAIN, style);
      else wall(B, s.x0, s.z0, s.x1, s.z1, foot, clear, base, wallTop, wallCol, PLAIN, style);
    }
    for (const s of ends) {
      // An end wall faces into the passage: toward b for the a end, toward a for the b end. A wall drawn from p to q faces
      // (qz - pz, -(qx - px)); the a end's face is (dx, dz) when it runs along (-dz, dx).
      const along = ((s.x1 - s.x0) * -cdz + (s.z1 - s.z0) * cdx) * (s.end === 'a' ? 1 : -1);
      if (along > 0) wall(B, s.x0, s.z0, s.x1, s.z1, foot, clear, base, wallTop, wallCol, PLAIN, style);
      else wall(B, s.x1, s.z1, s.x0, s.z0, foot, clear, base, wallTop, wallCol, PLAIN, style);
    }
    for (const poly of ceilings) cap(B, poly, clear, rgb(palette.roof, 0.8), [0, -1, 0]); // seen from below
  }

  if (parapet) {
    ins.forEach((s, k) => {
      const r = rings[k], n = r.length / 2, up = [0, 1, 0];
      const flip = reversed(s); // the inner face looks onto the roof
      for (let i = 0; i < flip.length; i += 2) {
        wall(B, flip[i], flip[i + 1], flip[(i + 2) % flip.length], flip[(i + 3) % flip.length], T, wallTop, base, wallTop, trim, PLAIN, NO_STYLE);
      }
      for (let i = 0; i < n; i++) { // the top of the parapet wall
        const m = (i + 1) % n;
        B.quad(B.vert(r[2 * i], wallTop, r[2 * i + 1], up, trim), B.vert(r[2 * m], wallTop, r[2 * m + 1], up, trim),
          B.vert(s[2 * m], wallTop, s[2 * m + 1], up, trim), B.vert(s[2 * i], wallTop, s[2 * i + 1], up, trim));
        B.parapetEdges?.push({ x0: r[2 * i], z0: r[2 * i + 1], x1: r[2 * m], z1: r[2 * m + 1], y: wallTop });
      }
    });
    cap(B, ins, T, roof);
  } else if (!rec.roof) {
    cap(B, rings, T, roof);
  }
}

// The one material for every building of every tile. Built from the active style when first needed. The style's facade
// switches are shader defines, so a style without windows compiles a program without them.
let facadeMaterial = null;
export function buildingMaterial() {
  if (facadeMaterial) return facadeMaterial;
  const defines = {};
  if (facade.windows) defines.WINDOWS = '';
  if (facade.floorLines) defines.FLOOR_LINES = '';
  if (facade.baseCourse) defines.BASE_COURSE = '';
  facadeMaterial = new THREE.ShaderMaterial({
    vertexColors: true,
    defines,
    uniforms: { ...U, uTrim: { value: new THREE.Color(palette.trim) }, uBase: { value: new THREE.Color(palette.base) }, uGlass: { value: new THREE.Color(palette.glass) } },
    vertexShader: /* glsl */`
      attribute vec4 aFac, aStyle;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vCol = color; vFac = aFac; vStyle = aStyle;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uTrim, uBase, uGlass, uSkyMid;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
      void main() {
        vec3 n = normalize(vN), col = vCol;
        float u = vFac.x, v = vFac.y, top = vFac.z, kind = vFac.w;
        if (kind > 0.5) {
          float fw = max(fwidth(u), fwidth(v)) + 1e-4;
          float detail = 1.0 - smoothstep(0.12, 0.5, fw);                       // fine lines fade out with distance
          #ifdef BASE_COURSE
          if (kind < 2.5) col = mix(col, uBase, 1.0 - smoothstep(0.55 - fw, 0.55 + fw, v));
          #endif
          if (kind < 1.5 || kind > 2.5) {
            if (top > 0.0) col = mix(col, uTrim, smoothstep(top - 0.5 - fw, top - 0.5 + fw, v)); // cornice band
            top = abs(top);                                                      // under a gable it is negative
            float fh = vStyle.x, ww = vStyle.y, bay = vStyle.z, span = vStyle.w;
            float fl = floor(v / fh), fy = v - fl * fh;
            #ifdef FLOOR_LINES
            col *= 1.0 - 0.08 * detail * step(0.5, fl) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(fy - 0.06)));
            #endif
            #ifdef WINDOWS
            // A window ends under the cornice. A row with less than 60% of its height left there is not drawn at all.
            float wh = fh * 0.52, cx = (fract(u / bay) - 0.5) * bay;
            float sill = fh * 0.3, high = min(sill + wh, top - 0.6 - fl * fh) - sill;
            vec2 q = abs(vec2(cx, fy - sill - high * 0.5)) - vec2(ww, high) * 0.5;
            float d = max(q.x, q.y), on = step(0.0, u) * step(u, span) * step(0.0, fl) * step(0.6 * wh, high) * step(v, top - 0.5);
            float glass = (1.0 - smoothstep(-fw, fw, d)) * on, frame = (1.0 - smoothstep(-fw, fw, d - 0.1)) * on - glass;
            vec3 g = mix(uGlass, uSkyMid, 0.3 * pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 2.0));
            vec3 near = mix(mix(col, uTrim, frame), g, glass);
            vec3 far = mix(col, uGlass, on * ww * max(high, 0.0) / (bay * fh) * 0.8);       // what a distant facade averages to
            col = mix(far, near, detail);
            #endif
          }
        }
        gl_FragColor = vec4(fog(twoTone(col, n, 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return facadeMaterial;
}

// One merged mesh for every building of the tile except those in skipIds (a Set of record ids; an id with a suffix
// _k is skipped with its relation). A tile with nothing to draw gives an empty Group.
export function buildTileBuildings(tileData, skipIds = new Set()) {
  const lvOf = new Map();
  for (const b of tileData.json?.b ?? []) if (b.lv) lvOf.set(b.id, b.lv);
  const B = new Batch();
  for (const rec of tileData.records) {
    if (isSkipped(rec.id, skipIds) || !rec.rings.length || rec.rings[0].length < 6) continue;
    addBuilding(B, rec, lvOf.get(rec.id) || 0);
  }
  return B.empty ? new THREE.Group() : B.mesh(buildingMaterial());
}

// The layer the streamer builds for every tile, third after the terrain and the ground paint.
export const buildingsLayer = (skipIds = new Set(), heightAt) => ({
  name: 'buildings',
  build: tileData => {
    if (!tileData.records?.length && tileData.json) tileData.records = decodeBuildings(tileData.json, tileData.tx, tileData.tz, heightAt);
    return buildTileBuildings(tileData, skipIds);
  },
  dispose: object => { if (object.geometry) object.geometry.dispose(); }, // the facade material is shared: never disposed
});

// A tile's buildings as plain boxes (from the coarse pack) in one geometry, from 0.6 m under the lowest ground to the
// top. Null when the tile has none, or when the pack has no boxes. far.js merges these with the coarse ground.
export function buildFarBoxes(store, tx, tz) {
  const { boxes, tileStart } = store.far;
  const r = store.farRange; // the pack counts its tiles row by row over this
  if (!boxes || !tileStart) return null;
  const idx = (tz - r.tz0) * (r.tx1 - r.tx0 + 1) + (tx - r.tx0);
  const first = tileStart[idx], last = tileStart[idx + 1];
  if (!(last > first)) return null;
  const B = new Batch(), col = rgb(palette.wall), up = [0, 1, 0];
  for (let i = first; i < last; i++) {
    const o = i * 7, cx = boxes[o], cz = boxes[o + 1], hw = boxes[o + 2], hd = boxes[o + 3], a = boxes[o + 4];
    const ya = boxes[o + 5] - 0.6, yb = boxes[o + 6], c = Math.cos(a), s = Math.sin(a);
    // corners going round: (+u,+v), (-u,+v), (-u,-v), (+u,-v), with u along the long side
    const k = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([su, sv]) => [cx + su * hw * c - sv * hd * s, cz + su * hw * s + sv * hd * c]);
    for (let e = 0; e < 4; e++) {
      const p = k[e], q = k[(e + 1) % 4], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const nrm = [(q[1] - p[1]) / L, 0, -(q[0] - p[0]) / L];
      // the winding that faces outward is whichever puts the right-hand normal away from the centre
      const out = (p[0] - cx) * nrm[0] + (p[1] - cz) * nrm[2] > 0, [m, n] = out ? [p, q] : [q, p], f = out ? nrm : [-nrm[0], 0, -nrm[2]];
      B.quad(B.vert(m[0], ya, m[1], f, col), B.vert(m[0], yb, m[1], f, col), B.vert(n[0], yb, n[1], f, col), B.vert(n[0], ya, n[1], f, col));
    }
    const t = k.map(p => B.vert(p[0], yb, p[1], up, col));
    B.quad(t[0], t[3], t[2], t[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(B.N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(B.C, 3));
  g.setIndex(new THREE.Uint32BufferAttribute(B.I, 1));
  return g;
}
