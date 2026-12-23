// Adapted from the Campus toolkit's buildings.js (MIT licence, Copyright (c) 2026 Stanford Simulator contributors; see
// CREDITS.md). The facade shader (windows, floor lines, base course, cornice band, faded with distance), the per-vertex
// facade data (aFac, aStyle), the wall, cap and parapet builders and the inset helper come from there. What differs: the
// footprints are Records in world metres with holes and passages (src/shared/tiledata.js), walls are split where a
// passage runs through them, one mesh is built per streamed tile instead of per 250 m chunk, geometry is indexed, colours
// come from the active style's palette by role, and far tiles get plain boxes from the coarse pack.
//
// buildings.js: every generated building of a tile in one merged mesh with one shared facade material, and the plain
// boxes that stand in for a tile's buildings while it is only drawn coarse.
import * as THREE from 'three';
import { U, LIGHT, FOG, palette, facade, solidMaterial } from './look.js';
import { ringArea } from '../shared/poly.js';
import { tileOrigin } from '../shared/tilegrid.js';
import { decodeBuildings, wallSpans, passageParts, ceilingAt, isSkipped } from '../shared/tiledata.js';

const PARAPET_AREA = 80;   // m2: bigger footprints get a parapet
const PARAPET_H = 0.7, PARAPET_INSET = 0.3;
const FLOOR_H = 3.6;       // metres per floor when the building has no level count
const SMALL = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'shed', 'garage', 'hut', 'cabin']);

// 0..1 from a string (FNV-1a), the same for the same id on every run.
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100003) / 100003;
}

// Vertex kinds in aFac.w: 0 roof or ceiling (no facade detail), 1 facade wall, 2 plain wall (base course only).
const ROOF = 0, FACADE = 1, PLAIN = 2;
const NO_STYLE = [FLOOR_H, 0, 1, 0];
// The outside of a stadium stand reads as rows of seats: floor lines 0.9 m apart (the floor height), no window width,
// and a bay wider than any wall, so that no whole bay fits and no window is drawn.
const STAND_STYLE = [0.9, 0, 1e6, 0];

// Indexed triangles with per-vertex position, normal, colour, aFac (u along the wall, v above the pad, wall top above
// the pad, kind) and aStyle (floor height, window width, bay width, span of whole bays).
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.F = []; this.S = []; this.I = []; this.n = 0; }
  vert(x, y, z, nrm, col, u = 0, v = 0, top = 0, kind = ROOF, style = NO_STYLE) {
    this.P.push(x, y, z); this.N.push(nrm[0], nrm[1], nrm[2]); this.C.push(col[0], col[1], col[2]);
    this.F.push(u, v, top, kind); this.S.push(style[0], style[1], style[2], style[3]);
    return this.n++;
  }
  // The triangle is wound so that its front face looks the way vertex a's normal points, whatever order it is given in.
  tri(a, b, c) {
    const P = this.P, N = this.N, i = 3 * a, j = 3 * b, k = 3 * c;
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2];
    const vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2];
    const d = (uy * vz - uz * vy) * N[i] + (uz * vx - ux * vz) * N[i + 1] + (ux * vy - uy * vx) * N[i + 2];
    if (d < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  get empty() { return this.I.length === 0; }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.F, 4));
    g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.S, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false; // never moves: it is built in world coordinates
    return m;
  }
}

const rgb = (c, k = 1) => { const o = new THREE.Color(c); return [o.r * k, o.g * k, o.b * k]; };

// A vertical wall piece from (x0, z0) to (x1, z1), between heights ya and yb. The face points to the right of the
// direction of travel on a north-up map, which is away from the solid for an outer ring and into the hole for a hole.
function wall(B, x0, z0, x1, z1, ya, yb, base, top, col, kind, style) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  if (L < 0.05 || yb - ya < 0.01) return;
  const nrm = [(z1 - z0) / L, 0, -(x1 - x0) / L], bay = style[2];
  // Window bays are centred on each wall piece, so a corner never cuts a window in half.
  const count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2;
  const st = [style[0], style[1], bay, count * bay];
  const va = ya - base, vb = yb - base, t = top - base;
  B.quad(
    B.vert(x0, ya, z0, nrm, col, -o, va, t, kind, st), B.vert(x1, ya, z1, nrm, col, L - o, va, t, kind, st),
    B.vert(x1, yb, z1, nrm, col, L - o, vb, t, kind, st), B.vert(x0, yb, z0, nrm, col, -o, vb, t, kind, st),
  );
}

// Flat cap over rings (outer first) at height y, facing up.
function cap(B, rings, y, col, nrm = [0, 1, 0]) {
  const V = THREE.Vector2, pts = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new V(r[i], r[i + 1])); return o; };
  const contour = pts(rings[0]), holes = rings.slice(1).map(pts), all = [contour, ...holes].flat();
  const at = all.map(p => B.vert(p.x, y, p.y, nrm, col));
  for (const f of THREE.ShapeUtils.triangulateShape(contour, holes)) B.tri(at[f[0]], at[f[1]], at[f[2]]);
}

// Offset a ring by d metres toward its solid side, with mitred corners. Holes grow, outer rings shrink.
function inset(r, d) {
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
  const fh = lv > 0 ? Math.min(5, Math.max(2.8, h / lv)) : small ? 2.9 : FLOOR_H;
  const ww = small ? 1 : 1.2 + hash(`${id}w`) * 0.8;
  return { wallCol, style: [fh, ww, ww + (small ? 1.8 : 1.1 + hash(`${id}b`) * 1.4), 0] };
}

// Everything of one building into B.
function addBuilding(B, rec, lv) {
  const { rings, base, foot } = rec;
  const outer = rings[0], j = hash(rec.id);
  const T = rec.top + j * 0.05; // roofs differ by up to 5 cm, so overlapping footprints do not flicker
  const { wallCol, style } = look(rec.id, rec.kind, rec.top - base, lv);
  // A passage the streamer gave no ceiling (no ground heights were known): its clear height above the pad.
  const gaps = rec.gaps.map(g => (g.ceil != null ? g : { ...g, ceil: Math.min(base + g.c, rec.top - 0.5) }));
  let ins = null;
  if (Math.abs(ringArea(outer)) > PARAPET_AREA) {
    // A mitred inset can fold over itself on thin shapes: then there is no parapet.
    ins = rings.map(r => inset(r, PARAPET_INSET));
    // An inset past the middle of a thin shape also turns inside out, which flips the sign of its area.
    const ok = ins.every((s, k) => !selfIntersects(s) && ringArea(s) * ringArea(rings[k]) > 0 && (k > 0 || Math.abs(ringArea(s)) < Math.abs(ringArea(rings[0]))));
    if (!ok) ins = null;
  }
  const parapet = ins !== null;
  const wallTop = parapet ? T + PARAPET_H : T, trim = rgb(palette.trim), roof = rgb(palette.roof, 0.94 + j * 0.12);

  const face = rec.kind === 'stadium' ? STAND_STYLE : style;
  for (const ring of rings) {
    for (const s of wallSpans(ring, gaps)) {
      const ya = s.raised ? (ceilingAt(gaps, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2) ?? foot) : foot;
      wall(B, s.x0, s.z0, s.x1, s.z1, ya, wallTop, base, wallTop, wallCol, FACADE, face);
    }
  }
  for (const g of gaps) {
    const clear = g.ceil, cdx = g.bx - g.ax, cdz = g.bz - g.az, cl = Math.hypot(cdx, cdz) || 1;
    const { sides, ends, ceilings } = passageParts(rings, g, gaps.filter(o => o !== g));
    for (const s of sides) {
      // Sides run from a toward b, so a wall's face points to the right of the passage. The right-hand side's wall must
      // face left, into the passage: it is drawn the other way round.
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
      }
    });
    cap(B, ins, T, roof);
  } else {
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
          col = mix(col, uBase, 1.0 - smoothstep(0.55 - fw, 0.55 + fw, v));
          #endif
          if (kind < 1.5) {
            col = mix(col, uTrim, smoothstep(top - 0.5 - fw, top - 0.5 + fw, v)); // cornice band
            float fh = vStyle.x, ww = vStyle.y, bay = vStyle.z, span = vStyle.w;
            float fl = floor(v / fh), fy = v - fl * fh;
            #ifdef FLOOR_LINES
            col *= 1.0 - 0.08 * detail * step(0.5, fl) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(fy - 0.06)));
            #endif
            #ifdef WINDOWS
            float wh = fh * 0.52, cx = (fract(u / bay) - 0.5) * bay;
            vec2 q = abs(vec2(cx, fy - fh * 0.3 - wh * 0.5)) - vec2(ww, wh) * 0.5;
            float d = max(q.x, q.y), on = step(0.0, u) * step(u, span) * step(0.6, v) * step(v, top - 0.9);
            float glass = (1.0 - smoothstep(-fw, fw, d)) * on, frame = (1.0 - smoothstep(-fw, fw, d - 0.1)) * on - glass;
            vec3 g = mix(uGlass, uSkyMid, 0.3 * pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 2.0));
            vec3 near = mix(mix(col, uTrim, frame), g, glass);
            vec3 far = mix(col, uGlass, on * ww * wh / (bay * fh) * 0.8);       // what a distant facade averages to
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

let farMaterial = null;

// A tile's buildings as plain boxes (from the coarse pack) in one mesh, from 0.6 m under the lowest ground to the top.
// Null when the tile has none, or when the pack has no boxes.
export function buildFarBoxes(store, tx, tz) {
  const { boxes, tileStart } = store.far;
  const r = store.manifest.tileRange;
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
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, farMaterial ||= solidMaterial());
  mesh.matrixAutoUpdate = false;
  return mesh;
}
