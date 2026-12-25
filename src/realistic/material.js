// material.js: the material sheet of the Realistic look and the one shader every Realistic building is drawn with. The
// sheet holds ten materials (public/materials/walls.webp, made by tools/materials/make.py); the shader picks one per
// vertex and tints it with the vertex colour, and draws the windows, which are not geometry.
// The same source compiled with SURFACE draws the hand-built landmarks, whose vertices name a surface (surfaces.js)
// in place of a wall of a building: no windows in rows and no rooms, and a finish of its own for each kind of surface.
//
// It has one texture fetch, made after everything that decides what to fetch and never inside a branch: the Direct3D
// compiler behind Chrome on Windows can take minutes over a shader that branches around its fetches.
import * as THREE from 'three';
import { palette } from '../world/look.js';
import { rlMaterial } from './light.js';
import { FINISH } from './surfaces.js';
import style from '../styles/realistic.js';
import { getBytes, IDLE_LIMIT_MS } from '../world/store.js';
import { freeImageOnUpload } from '../world/upload.js';

const COUNT = 10;
// Metres covered by one image, across and up, in the order of the layers. The shingles and the metal are stretched a
// little from their sources' 2 m and 4 m, so that the courses in the picture are 0.145 m apart and the ribs 0.45 m.
export const TILES = [
  [2.438, 2.438], [1.8, 0.9], [0.9, 0.9], [2.03, 1.02], [2.0, 1.0],
  [2.2, 1.1], [4.5, 4.5], [2.32, 2.32], [3.0, 3.0], [1.5, 1.5],
];
// The stone picture is cut into this many pieces across and down, which no stone crosses (PIECES in hokie.py). The wall
// is laid course by course of pieces, each one any of them, turned round or not: nothing comes back at a regular distance.
export const STONE_PIECES = [3, 4];
// So that a long wall does not show the same picture over and over, each row of this height (m) is slid sideways by its
// own amount; 0 for none. The second number moves the cut between two rows into a joint or a shadow line of the picture.
const ROWS = [
  [0, 0], [0.9, 0], [0.9, 0], [1.02 / 8, 0], [0, 0],
  [0, 0], [0, 0], [2.32 / 16, 0.07], [0, 0], [0, 0],
];
// How much the brightness wanders over a surface, per layer: stones and bricks differ most, paint hardly at all.
const WANDER = [0.18, 0.22, 0.2, 0.05, 0.05, 0.12, 0.05, 0.16, 0.18, 0.2];

// A sheet is a column of `count` square pictures; their size is the sheet's width.
export async function loadMaterials(url, anisotropy, count = COUNT, idleMs = IDLE_LIMIT_MS) {
  const file = new Blob([await getBytes(url, url.slice(url.lastIndexOf('/') + 1), idleMs)], { type: 'image/webp' });
  const image = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const size = image.width;
  if (image.height !== size * count) throw new Error(`${url} is ${image.width} x ${image.height}`);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  image.close();
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const texture = new THREE.DataArrayTexture(new Uint8Array(pixels.buffer), size, size, count);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  canvas.width = canvas.height = 0;
  return freeImageOnUpload(texture);
}

// aMat is (layer, type, seed) on a building and (layer, finish, scale) with SURFACE.
const vertexShader = /* glsl */`
attribute vec4 aFac;
attribute vec3 aMat;
varying vec3 vWorld, vN, vCol;
varying vec4 vFac;
flat varying vec3 vMat;
#ifndef SURFACE
attribute vec4 aStyle;
attribute vec4 aDoor;
attribute float aGround;       // the height of the ground under a wall's vertex
varying float vAbove;          // how far over that ground the point is
varying vec4 vStyle;
flat varying vec4 vDoor;
#endif
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vCol = color;
  vFac = aFac; vMat = aMat;
#ifndef SURFACE
  vStyle = aStyle; vDoor = aDoor; vAbove = wp.y - aGround;
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// Every colour here is one of the style's, scaled: uTrim (paint and stone dressings), uBase (foundations, rooms) and
// uGlass (the tint of the panes), besides the sky's.
const fragmentShader = /* glsl */`
precision highp sampler2DArray;
${Object.entries(FINISH).map(([name, n]) => `#define F_${name.toUpperCase()} ${n}`).join('\n')}
uniform sampler2DArray uMap;
uniform vec2 uTile[${COUNT}], uRow[${COUNT}];
uniform float uWander[${COUNT}];
uniform vec3 uTrim, uBase, uGlass;
varying vec3 vWorld, vN, vCol;
varying vec4 vFac;
flat varying vec3 vMat;
#ifdef SURFACE
uniform vec3 uMuntin;
#else
varying vec4 vStyle;
varying float vAbove;
flat varying vec4 vDoor;
#endif

// how much of a pixel px wide lies on the positive side of an edge d away
float cov(float d, float px) { return clamp(d / px + 0.5, 0.0, 1.0); }
// a line of half width w, x from its middle: thinner than a pixel, it fades instead of flickering
float line(float x, float w, float px) { return cov(w - abs(x), px) * min(1.0, 2.0 * w / px); }
float box(vec2 p, vec2 h, float px) { return cov(h.x - abs(p.x), px) * cov(h.y - abs(p.y), px); }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

// The slope of noise(), a cell to the unit.
vec2 noiseSlope(vec2 p) {
  vec2 i = floor(p), f = fract(p), t = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + 1.0);
  return 6.0 * f * (1.0 - f) * vec2(mix(b - a, d - c, t.y), mix(c - a, d - b, t.x));
}

// What a pane mirrors: the sky, and under a ragged horizon the dull tones of the trees and houses across the way.
vec3 mirrored(vec3 r, vec3 at) {
  vec3 sky = rlSky(r);
  float along = atan(r.x, r.z) * 7.0 + (at.x + at.z) * 0.12;
  float edge = 0.02 + 0.2 * noise(vec2(along * 1.3, 3.0));
  vec3 across = uBase * (0.22 + 1.1 * noise(vec2(along * 2.3, r.y * 16.0)));
  return mix(across, sky, smoothstep(edge - 0.02, edge + 0.02, r.y));
}

// roughly the value on the screen of a linear light, haze and tone curve included
vec3 shown(vec3 c) { return pow(rlFinish(c, vWorld), vec3(1.0 / 2.2)); }

void main() {
  vec3 n = normalize(vN);
  vec3 lies = n;                                               // the way the surface faces, which what is laid on it follows
#ifdef SURFACE
  int finish = int(vMat.y + 0.5);
  // a landmark's wall may be lit as though it faced another way; its aFac then holds 10 plus the true heading
  if (finish != F_FLAG && finish != F_PANE && vFac.y > 5.0) lies = vec3(cos(vFac.y - 10.0), 0.0, sin(vFac.y - 10.0));
#endif
  bool level = abs(lies.y) > 0.999;                            // a flat roof, a ceiling, the top of a step
  vec3 T = level ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-lies.z, 0.0, lies.x));
  vec3 Bi = cross(T, lies);                                    // up the wall or up the slope
  vec2 s = vec2(dot(vWorld, T), dot(vWorld, Bi));              // metres on the surface
  vec3 wx = dFdx(vWorld), wy = dFdy(vWorld);
  vec2 gx = vec2(dot(wx, T), dot(wx, Bi)), gy = vec2(dot(wy, T), dot(wy, Bi));
  float px = max(abs(gx.x) + abs(gy.x), abs(gx.y) + abs(gy.y)) + 1e-5;   // metres per pixel
  vec3 ray = normalize(vWorld - cameraPosition);
  float sh = rlShadow(vWorld, n);                              // once, and before any branch
#ifdef SURFACE
  // which way along T a pane's x runs; taken here, as a derivative inside a branch is not to be had
  float sx = dFdx(vFac.x) * gx.x + dFdy(vFac.x) * gy.x < 0.0 ? -1.0 : 1.0;
#endif

  int layer = int(vMat.x + 0.5);
#ifdef SURFACE
  float size = vMat.z > 0.0 ? vMat.z : 1.0;                    // the picture's scale
  float seed = 0.0;
#else
  int type = int(vMat.y + 0.5);
  float seed = vMat.z, kind = vFac.w;
  float u = vFac.x, v = vFac.y, top = abs(vFac.z);
  bool upright = kind > 0.5 && kind < 3.5;                     // a wall of the building itself, not a new shape
  bool glazed = upright && (kind < 1.5 || kind > 2.5) && type > 0;
  float size = 1.0;
#endif

  // ---- the surface: which material, where on it, what colour, which way it faces
  vec3 tint = vCol, nn = n;
  vec2 st = s;
  float ao = 1.0;
  float foot = 1.0;             // a wall sees less of the sky and ground where it meets the ground
  bool plain = true;            // the wall or roof itself, with its own grain, courses and seams
#ifndef SURFACE
  float found = 0.0;
  if (upright) {
    if (vFac.z > 0.0) ao *= mix(0.7, 1.0, smoothstep(0.0, 0.5, top - v));            // under the eave or coping
    // a wall sees less where it meets the ground, which on a slope is far below the floor
    if (kind < 2.5) foot = mix(0.65, 1.0, smoothstep(-0.1, 0.8, vAbove));
    if (kind < 2.5 && layer <= 2) {
      // stone and brick run down to the ground; only a thin course projects under the floor, lit on top, shading below
      found = cov(0.075 - abs(v + 0.075), px);
      tint = mix(tint, layer == 0 ? uTrim * 0.62 : tint * 0.68, found);
      if (found > 0.5) { layer = 5; plain = false; }
      ao *= 1.0 + 0.12 * line(v + 0.02, 0.02, px) - 0.3 * line(v + 0.18, 0.03, px);
    } else if (kind < 2.5) {
      found = cov(0.5 - v, px);
      tint = mix(tint, mix(uBase, uTrim, 0.15), found);
      if (found > 0.5) { layer = 5; plain = false; }
      // laid in blocks: it can stand metres tall on a slope, where one plain face reads as a grey slab
      float drop = (0.5 - v) / 0.2, course = floor(drop);
      float along = s.x / 0.4 + 0.5 * course;
      float joint = max(line((fract(drop + 0.5) - 0.5) * 0.2, 0.008, px), line((fract(along + 0.5) - 0.5) * 0.4, 0.008, px));
      float tone = hash(vec2(floor(along), course)) - 0.5;
      ao *= 1.0 + found * (0.14 * tone - 0.26 * joint) * (1.0 - smoothstep(0.05, 0.12, px));
      ao *= 1.0 - 0.25 * line(v - 0.47, 0.025, px);
    }
  }
  vec3 wallTint = tint;

  // ---- windows: rows as far apart as the floors, bays along the wall
  float on = 0.0, open = 0.0, glass = 0.0, frame = 0.0, casing = 0.0, fraction = 0.0, around = 0.0;
  vec3 frameTint = uTrim, rimTint = uTrim, pane = vec3(0.0);
  float share = 0.0;            // how much of a window its frame and bars take
  vec3 farRoom = vec3(0.0);     // what is behind the glass, on average
  if (glazed) {
    float fh = vStyle.x, bay = vStyle.z, span = vStyle.w;
    float fl = floor(v / fh), base = fl * fh;
    float sill = 0.28 * fh, tall = 0.52 * fh, wide = vStyle.y, rim = 0.07, depth = 0.1, sash = 0.06;
    vec2 panes = vec2(1.0, 2.0), bar = vec2(0.02, 0.03);
    if (type == 2) {
      sill = 0.22 * fh; tall = 0.62 * fh; rim = 0.16; depth = 0.24; sash = 0.05;
      panes = vec2(3.0, 5.0); bar = vec2(0.045, 0.014); frameTint = uTrim * 0.55;
    } else if (type == 3) {
      sill = 0.24 * fh; tall = 0.56 * fh; rim = 0.04; depth = 0.12; sash = 0.045;
      panes = vec2(2.0, 1.0); bar = vec2(0.025, 0.0); frameTint = uTrim * 0.06;
    } else if (type == 4 && fl < 0.5) {
      sill = 0.45; tall = min(2.7, fh - 0.4) - 0.45; wide = bay - 0.5; rim = 0.05; depth = 0.16; sash = 0.05;
      panes = vec2(max(1.0, floor(wide / 1.1 + 0.5)), 1.0); bar = vec2(0.03, 0.0); frameTint = uTrim * 0.05;
    } else if (type == 5) {
      fl = 0.0; base = 0.0; sill = 1.1; tall = min(3.6, top - 1.9); rim = 0.18; depth = 0.22; sash = 0.06;
      panes = vec2(2.0, 8.0); bar = vec2(0.03, 0.014); frameTint = uTrim * 0.3;
    }
    // under the cornice a window gets shorter, and one with too little left is not drawn at all
    float high = min(sill + tall, top - 0.6 - base) - sill;
    float middle = (floor(u / bay) + 0.5) * bay;
    bool row = fl >= 0.0 && high >= (type == 5 ? 1.0 : 0.6 * tall) && u > 0.0 && u < span && v < top - 0.5;
    // a window of any floor makes way for the door: its frame, sill or hood may not reach into it
    if (kind < 1.5 && vDoor.x > -9000.0 && abs(middle - vDoor.x) < vDoor.y + 0.5 * wide + rim + 0.15
      && base + sill - rim - 0.09 < vDoor.w && base + sill + high + rim + 0.12 > vDoor.z) row = false;
    if (row) {
      on = 1.0;
      vec2 half_ = 0.5 * vec2(wide, high);
      vec2 p = vec2(u - middle, v - base - sill - half_.y);
      open = cov(min(half_.x - abs(p.x), half_.y - abs(p.y)), px);

      // on the face of the wall: the surround, toothed for a stone hall, the sill under it and a hood over it
      float teeth = type == 2 ? 0.13 * step(0.5, fract((v - base) / 0.62)) : 0.0;
      float outer = cov(min(half_.x + rim + teeth - abs(p.x), half_.y + rim - abs(p.y)), px);
      float ledge = box(p + vec2(0.0, half_.y + rim + 0.035), vec2(half_.x + rim + 0.06, 0.055), px);   // overlaps the surround: no seam
      float hood = type == 2 || type == 5 ? box(p - vec2(0.0, half_.y + rim + 0.05), vec2(half_.x + rim + 0.1, 0.065), px) : 0.0;
      casing = max(max(outer - open, ledge), hood);
      ao *= 1.0 - 0.35 * box(p + vec2(0.0, half_.y + rim + 0.15), vec2(half_.x + rim + 0.04, 0.06), 2.0 * px);
      ao *= 1.0 - 0.3 * box(p - vec2(0.0, half_.y + rim - 0.03), vec2(half_.x + rim, 0.05), 2.0 * px) * (1.0 - open);

      int trimLayer = type == 2 || type == 5 ? 5 : 4;
      // limestone round a hall's windows, darker than the white paint round a house's
      rimTint = type == 3 || type == 4 && base < 0.5 ? frameTint : uTrim * (type == 2 ? 0.62 : type == 5 ? 0.82 : 1.0);
      if (casing > 0.5) {
        layer = trimLayer; tint = rimTint; plain = false;
        if (ledge > 0.5 || hood > 0.5) ao = 1.04;
      }

      // ---- into the opening: the glass stands back from the face, and the ray may meet the side of the reveal first
      vec3 rt = vec3(dot(ray, T), ray.y, max(-dot(ray, n), 0.04));
#ifdef DETAIL
      // far off, a reveal is thinner than a pixel and would only flicker
      depth *= 1.0 - smoothstep(0.05, 0.12, px);
      vec2 q = p + rt.xy / rt.z * depth;
#else
      vec2 q = p;
#endif
      float inside = min(half_.x - abs(q.x), half_.y - abs(q.y));
      float side = 1.0 - cov(inside, px);
      glass = open * (1.0 - side);
#ifdef DETAIL
      if (open > 0.5 && side > 0.01) {      // also where the pane only shares the pixel: no pale specks
        float tx = abs(rt.x) > 1e-4 ? (sign(rt.x) * half_.x - p.x) / rt.x : 1e9;
        float ty = abs(rt.y) > 1e-4 ? (sign(rt.y) * half_.y - p.y) / rt.y : 1e9;
        float t = max(min(tx, ty), 0.0), back = min(t * rt.z, depth);
        bool jamb = tx < ty;
        st = jamb ? vec2(s.x + back, s.y + rt.y * t) : vec2(s.x + rt.x * t, s.y + back);
        nn = jamb ? -T * sign(rt.x) : vec3(0.0, -sign(rt.y), 0.0);
        ao *= 0.92 - 0.4 * back / max(depth, 1e-4);
        // brick and stone turn into the opening; other walls are lined with trim
        if (vMat.x > 2.5) { layer = trimLayer; tint = rimTint; plain = false; }
        else { layer = int(vMat.x + 0.5); tint = vCol; }
      }
#endif

      // ---- the frame and the bars, as deep as the glass
      float edge = 1.0 - cov(inside - sash, px);
      vec2 cell = 2.0 * half_ / panes;
      vec2 near = (abs(fract((q + half_) / cell + 0.5) - 0.5)) * cell;   // to the nearest bar, up or across
      float bars = max(panes.x > 1.5 ? line(near.x, bar.x, px) : 0.0, panes.y > 1.5 ? line(near.y, bar.y, px) : 0.0);
      if (type == 4 && base < 0.5 && high > 1.6) bars = max(bars, line(q.y - half_.y + 0.5, 0.03, px));
      frame = max(edge, bars);

      // ---- behind the glass: a dim room, a blind or a curtain, and the sky mirrored on the pane
      // by where the window's middle is along the wall, so that every pixel of one window gets the same number
      vec2 id = vec2(floor(u / bay) + seed * 977.0, fl + floor((s.x - u + middle) / 97.0 + 0.5));
      float r1 = hash(id), r2 = hash(id + 17.3);
      bool shop = type == 4 && base < 0.5;
      vec3 room = uBase * (shop ? 0.25 : 0.03 + 0.06 * r2);
#ifdef DETAIL
      float floorAt = -(sill + half_.y), ceilingAt_ = floorAt + fh - 0.25;
      float tx2 = abs(rt.x) > 1e-4 ? (sign(rt.x) * 0.5 * bay - q.x) / rt.x : 1e9;
      float ty2 = abs(rt.y) > 1e-4 ? ((rt.y > 0.0 ? ceilingAt_ : floorAt) - q.y) / rt.y : 1e9;
      float tz = (shop ? 5.0 : 3.5) / rt.z;
      float t2 = max(min(min(tx2, ty2), tz), 0.0);
      room = ty2 <= t2 ? (rt.y < 0.0 ? uBase * 0.22 : uTrim * 0.07) : (tx2 <= t2 ? uBase * 0.05 : uBase * (0.035 + 0.11 * r2));
      if (shop) room = ty2 <= t2 ? room * 2.5 : uTrim * (tx2 <= t2 ? 0.14 : 0.06 + 0.42 * hash(id + floor((q.x + rt.x * t2) / 1.3)));
      room *= 1.0 - 0.6 * clamp(t2 * rt.z / (shop ? 8.0 : 3.5), 0.0, 1.0);
#endif
      if (!shop) room *= 1.8;    // the exposure that suits the sunlit walls would leave rooms black; shops are lit already
      // a blind, down or part of the way; with DETAIL, curtains drawn to the sides of some of the rest
      if (type != 5 && !shop) {
        float cloth = 0.0;
        vec3 clothTint = uTrim * (0.15 + 0.4 * hash(id + 41.0));
        if (r1 < 0.2 || r1 < 0.65 && r2 < 0.6) {
          float drop = r1 < 0.2 ? 0.8 + 0.2 * r2 : 0.15 + 0.7 * r2;
          cloth = cov(q.y - half_.y * (1.0 - 2.0 * drop), px);
          clothTint *= 1.0 - 0.14 * line(fract(q.y / 0.07) - 0.5, 0.15, px / 0.07);
        }
#ifdef DETAIL
        else if (r1 < 0.65) {
          float gather = half_.x * (0.35 + 0.4 * hash(id + 5.0)) + 0.12 * half_.x * q.y / half_.y;
          cloth = cov(abs(q.x) - gather, px);
          clothTint *= 0.85 + 0.15 * sin(q.x * 55.0) * clamp(1.0 - px * 25.0, 0.0, 1.0);
        }
#endif
        room = mix(room, clothTint * (type == 2 ? 0.55 : 1.0), cloth);
      }
      vec3 bent = normalize(n + T * (r2 - 0.5) * 0.035 + vec3(0.0, (r1 - 0.5) * 0.03, 0.0));   // no two panes quite level
      float fresnel = 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, bent), 0.0, 1.0), 4.0);
      pane = mix(room + uGlass * 0.012, mirrored(reflect(ray, bent), vWorld), fresnel);

      // the same window as one colour, for walls too far off to show it: the averages of the choices above
      vec2 clear = max(2.0 * half_ - 2.0 * sash, 0.0) / (2.0 * half_);
      vec2 barred = min((panes - 1.0) * 2.0 * bar / (2.0 * half_), 1.0);
      share = 1.0 - clear.x * clear.y * (1.0 - barred.x) * (1.0 - barred.y);
#ifdef DETAIL
      farRoom = shop ? uTrim * 0.13 : mix(uBase * 0.1, uTrim * (type == 2 ? 0.18 : 0.33), type == 5 ? 0.0 : 0.35);
#else
      farRoom = shop ? uBase * 0.25 : mix(uBase * 0.11, uTrim * (type == 2 ? 0.19 : 0.34), type == 5 ? 0.0 : 0.28);
#endif
    }
    // what the windows of this floor come to, for walls too far off to show each one
    float area = bay * (type == 5 ? top : fh);
    if (row) {
      fraction = min(wide * high / area, 0.85);
      around = max((wide + 2.0 * rim) * (high + 2.0 * rim) / area - fraction, 0.0);
    }
  }
#endif

  // ---- grain: slide the rows, then the one fetch
  vec2 tile = uTile[layer] * size;
  vec2 rows = uRow[layer] * vec2(size, 1.0);
  vec2 at = st + vec2(seed * 13.7, 0.0);
  if (rows.x > 0.0) at.x += hash(vec2(floor(-at.y / rows.x + rows.y), seed * 89.0)) * tile.x;
  vec2 flip = vec2(1.0, -1.0) / tile;                             // the sheet's rows run downwards
  vec2 uv = at * flip, turn = flip;
  if (layer == 0) {   // which piece of the stone picture lies here
    vec2 count = vec2(${STONE_PIECES[0]}.0, ${STONE_PIECES[1]}.0), size = tile / count;
    float down = -at.y / size.y, course = floor(down);
    float along = (at.x + hash(vec2(course, seed * 89.0)) * tile.x) / size.x;   // each course starts somewhere else
    vec2 id = vec2(floor(along) + seed * 311.0, course);
    vec2 piece = floor(vec2(hash(id), hash(id + 19.7)) * count);
    float x = fract(along);
    if (hash(id + 43.1) < 0.5) { x = 1.0 - x; turn.x = -turn.x; }
    uv = (piece + vec2(x, fract(down))) / count;
  }
  vec3 texel = textureGrad(uMap, vec3(uv, float(layer)), gx * turn, gy * turn).rgb;
  // the stone picture's dark and tan pieces are stronger than the walls': brought a little toward the others
  if (layer == 0) {
    texel += 0.5 * max(0.42 - texel, 0.0);
    texel = mix(vec3(dot(texel, vec3(0.2126, 0.7152, 0.0722))), texel, 0.65);
  }
  float mul = 1.0;
  if (plain) {
    float wander = uWander[layer];
    mul += wander * (noise(st * vec2(0.23, 0.31) + seed * 31.0) - 0.5);
    mul += wander * (noise(st * vec2(1.3, 1.9) + seed * 7.0) - 0.5) * clamp(1.0 - px * 3.0, 0.0, 1.0);
    if (layer == 3 && !level) {                                   // lap siding: each board shades the one below
      float f = fract(-at.y / rows.x);
      float lap = 1.0 - 0.42 * line((f - 0.07) * rows.x, 0.07 * rows.x, px) + 0.1 * (f - 0.5);
      // gone well before two boards share a pixel, or the shadow lines beat against the pixels in long waves
      mul *= mix(lap, 0.94, smoothstep(0.12, 0.35, px / rows.x));
    } else if (layer == 7 && !level) {                            // shingle courses, each tab its own tone
      float course = floor(-at.y / rows.x + rows.y), f = fract(-at.y / rows.x + rows.y);
      float fade = 1.0 - smoothstep(0.3, 0.8, px / rows.x);
      mul *= 1.0 - 0.4 * line((f - 0.5) * rows.x - 0.5 * rows.x + 0.012, 0.012, px) * fade;
      mul *= 1.0 + 0.22 * (hash(vec2(floor(at.x / 0.31 + 0.37 * course), course)) - 0.5) * fade;
    } else if (layer == 6 && !level) {                            // standing seams, over the ribs in the picture
      float x = (fract(at.x / 0.45) - 0.55) * 0.45;
      mul *= 1.0 + 0.45 * line(x + 0.018, 0.016, px) - 0.5 * line(x - 0.018, 0.02, px);
    }
  }
#ifdef SURFACE
  // ---- what each finish does to the grain, and the joints a surface draws itself
  if (finish == F_POLISHED || finish == F_GLAZING) mul = 1.0;
  if (finish == F_PLAIN && size < 0.4) {                        // granite, the finest: speckled
    mul += 0.3 * (noise(st * 28.0) - 0.5) * (1.0 - smoothstep(0.015, 0.035, px));
  } else if (finish == F_WOOD) {                                // the grain stands upright, in place of the wander
    float fine = (noise(st * vec2(32.0, 2.0)) - 0.5) * (1.0 - smoothstep(0.012, 0.035, px));
    mul = 1.0 + 0.36 * (0.6 * fine + 0.8 * (noise(st * vec2(8.0, 0.5) + 3.0) - 0.5));
  } else if (finish == F_PLANT) {
    mul *= 1.0 + 0.5 * (noise(st * 7.0) - 0.5) * (1.0 - smoothstep(0.04, 0.1, px)) + 0.35 * (noise(st * 2.1) - 0.5);
  } else if (finish == F_ASHLAR) {
    // courses counted up from the datum, of three heights in turn; along each, joints a block apart, each moved a little
    bool faint = size < 0.55;                                   // the pylons: fainter joints, blocks that differ more
    float course = vFac.z, long_ = vFac.w, joint = 0.0, row = 0.0;
    if (course > 0.0 && !level) {
      float up = (vWorld.y - vFac.x) / (3.0 * course), group = floor(up), y = (up - group) * 3.0;
      float k = y < 0.85 ? 0.0 : y < 2.02 ? 1.0 : 2.0;
      float from = k < 0.5 ? 0.0 : k < 1.5 ? 0.85 : 2.02, to = k < 0.5 ? 0.85 : k < 1.5 ? 2.02 : 3.0;
      row = 3.0 * group + k;
      joint = line(min(y - from, to - y) * course, 0.006, px);
    }
    float x = dot(vWorld.xz, T.xz) + hash(vec2(row, 7.0)) * long_;
    float i = floor(x / long_);
    i -= step(x, (i + 0.5 * (hash(vec2(i, row)) - 0.5)) * long_);
    i += step((i + 1.0 + 0.5 * (hash(vec2(i + 1.0, row)) - 0.5)) * long_, x);
    float left = (i + 0.5 * (hash(vec2(i, row)) - 0.5)) * long_;
    float right = (i + 1.0 + 0.5 * (hash(vec2(i + 1.0, row)) - 0.5)) * long_;
    joint = max(joint, line(min(x - left, right - x), 0.006, px));
    mul *= 1.0 - (faint ? 0.1 : 0.18) * joint;
    mul *= 1.0 + (faint ? 0.1 : 0.08) * (hash(vec2(i, row) + 31.0) - 0.5) * (1.0 - smoothstep(0.1, 0.3, px));
  } else if (finish == F_FLAG) {                                // a joint round each flag: aFac says where on it
    float edge = min(min(vFac.x, vFac.z - vFac.x), min(vFac.y, vFac.w - vFac.y));
    mul *= 1.0 - 0.18 * line(edge, 0.006, px);
  }
#endif
  vec3 albedo = tint * texel * 2.0 * mul;

  // ---- the rock face of the stone: the surface tipped by bumps a block high, gone before they could shimmer. Gently:
  // the bumps do not follow the blocks, and strong ones smear a wall the sun only grazes
  if (layer == 0) {
    vec2 cell = st / vec2(0.45, 0.27);
    vec2 slope = noiseSlope(cell) + 0.5 * noiseSlope(cell * 2.1 + 17.0);
    nn = normalize(nn - (T * slope.x + Bi * slope.y) * (0.07 * (1.0 - smoothstep(0.05, 0.12, px))));
  }

  // ---- light, then the window over it
  vec3 lit = rlLit(albedo, nn, foot, sh) * ao;
  vec3 col = lit;
  float farness = 0.0;          // how far the wall has gone over to its far colour, and that colour
  vec3 farShown = vec3(0.0);
#ifdef SURFACE
  float facing = clamp(dot(-ray, n), 0.0, 1.0);
  float grazing = pow(1.0 - facing, 4.0);
  if (finish == F_METAL) {
    col = 0.5 * lit + rlSky(reflect(ray, n)) * (0.04 + 0.2 * grazing);
  } else if (finish == F_POLISHED || finish == F_GLAZING) {
    // glazing is one sheet of dark glass, no bars, blind or room: it mirrors more than polished stone. One call to
    // mirrored() for both, as every other one adds a tenth of a second to the shader's compile
    float shine = finish == F_GLAZING ? 0.14 + 0.7 * grazing : 0.04 + 0.46 * grazing;
    col = mix(lit, mirrored(reflect(ray, n), vWorld), shine);
  } else if (finish == F_LAMP) {
    col = tint * 1.6;
  } else if (finish == F_PANE) {
    // ---- a pane, or a window of small panes: aFac is where on it, from its own corner, and its size
    vec2 sizes = vFac.zw, p = vFac.xy;
    vec3 rt = vec3(dot(ray, T) * sx, ray.y, max(-dot(ray, n), 0.04));
#ifdef DETAIL
    vec2 q = p + rt.xy / rt.z * (0.15 * (1.0 - smoothstep(0.05, 0.12, px)));   // the glass stands back
#else
    vec2 q = p;
#endif
    // not + 0.5: a width of 11.5 panes, which a model has, would round either way from one pixel to the next
    vec2 count = max(floor(sizes / vec2(0.2, 0.22) + 0.53), 1.0), cell = sizes / count;
    vec2 id = floor(clamp(q, vec2(0.0), sizes - 0.001) / cell);
    // the same for every pixel of one window: from where its middle and its foot are in the world
    float middle = floor(2.0 * (dot(vWorld.xz, T.xz) - sx * (p.x - 0.5 * sizes.x)) + 0.53);
    vec2 window_ = vec2(middle, floor(2.0 * (vWorld.y - p.y) + 0.53));
    float r1 = hash(window_), r2 = hash(window_ + 17.3);
    vec3 room = uBase * (0.05 + 0.08 * r2) + tint * 0.25;
    if (vMat.z > 0.0 && r1 < 0.2) {                             // a blind, part of the way down
      room = mix(room, uTrim * 0.25, cov(q.y - sizes.y * (0.25 + 0.5 * r2), px));
    }
    vec3 bent = normalize(n + T * (hash(id + window_) - 0.5) * 0.04 + vec3(0.0, (hash(id + window_ + 5.0) - 0.5) * 0.04, 0.0));
    float fresnel = 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, bent), 0.0, 1.0), 4.0);
    vec3 pane = mix(room, mirrored(reflect(ray, bent), vWorld), fresnel);
    pane *= 1.0 - 0.45 * cov(q.y - (sizes.y - 0.12), px);       // under the head of the opening
    // muntins between the small panes and a sash round all; too fine to see, they average into the pane
    vec2 near = abs(fract(q / cell + 0.5) - 0.5) * cell;
    float bars = max(line(near.x, 0.012, px), line(near.y, 0.012, px));
    vec2 clear = 1.0 - min(0.024 / cell, 1.0);
    bars = mix(bars, 1.0 - clear.x * clear.y, smoothstep(0.03, 0.05, px));
    float sash = 1.0 - cov(min(min(q.x, sizes.x - q.x), min(q.y, sizes.y - q.y)) - 0.04, px);
    // scale 0: dark bars and a dark reveal
    vec3 bar = vMat.z > 0.0 ? uMuntin : uMuntin * 0.2;
    col = mix(pane, rlLit(bar, n, 1.0, sh) * 0.9, max(bars, sash));
    // the side of the reveal, where the line of sight meets it before the glass
    float side = 1.0 - cov(min(min(q.x, sizes.x - q.x), min(q.y, sizes.y - q.y)), px);
#ifdef DETAIL
    col = mix(col, rlLit(uTrim * (vMat.z > 0.0 ? 0.35 : 0.08), n, 0.6, sh * 0.35), side);
#endif
  }
#else
  if (on > 0.5) {
    // where the surround ends inside a pixel the other material is not fetched: its plain colour smooths the edge
    // (on the side of the opening that neighbour is the reveal: brick, stone or trim)
    vec3 beside = open > 0.01 && vMat.x > 2.5 ? rimTint : wallTint;
    if (casing > 0.5) lit = mix(lit, rlLit(beside, n, foot, sh) * ao, 1.0 - casing);
    else lit = mix(lit, rlLit(rimTint, n, foot, sh) * ao, casing);
    vec3 sashLit = rlLit(frameTint, n, foot, sh) * 0.9;
    vec3 near = mix(lit, mix(pane, sashLit, frame), glass);
    float detail = 1.0 - smoothstep(0.12, 0.5, px);
    col = near;
    if (detail < 1.0) {
      vec3 wall = casing > 0.5 || glass > 0.5 || !plain && found < 0.5 ? rlLit(wallTint, n, foot, sh) : lit;
      // a wall mirrors what is as high as the look at it
      vec3 across = mix(uBase * 0.77, rlSky(vec3(ray.x, max(ray.y, 0.15), ray.z)), smoothstep(0.0, 0.25, ray.y));
      vec3 farPane = mix(farRoom + uGlass * 0.012, across, 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, n), 0.0, 1.0), 4.0));
      // Near, the eye averages the pixels as they are shown, and linear light averaged and then shown comes out paler
      // than that: the far wall is blended from finished colours.
      vec3 surround = mix(shown(wall), shown(rlLit(rimTint, n, foot, sh)), around);
      farShown = mix(surround, mix(shown(farPane), shown(sashLit), share), fraction);
      farness = 1.0 - detail;
    }
  }

  // ---- a parking deck: open floors between the slabs and the columns, dark inside (the rules mark it by a negative width)
  if (upright && type == 0 && vStyle.y < 0.0) {
    float fh = vStyle.x, base = floor(v / fh) * fh, y = v - base;
    float band = cov(y - 1.1, px) * cov(fh - 0.35 - y, px) * step(0.0, base) * step(base + fh - 0.35, top - 0.2);
    float column = line(mod(u, 7.5) - 3.75, 0.25, px);
    col = mix(col, uBase * mix(0.36, 0.09, clamp((y - 1.1) / (fh - 1.45), 0.0, 1.0)), band * (1.0 - column));
  }
#endif

  gl_FragColor = vec4(mix(rlFinish(col, vWorld), pow(farShown, vec3(2.2)), farness), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

// detail 0 (Smooth) leaves out the depth of the windows, the room behind them and the curtains. With `surface`, the
// material of the hand-built landmarks.
export function realisticMaterial(texture, detail, { surface = false } = {}) {
  return rlMaterial({
    vertexColors: true,
    defines: { ...(detail && { DETAIL: '' }), ...(surface && { SURFACE: '' }) },
    uniforms: {
      uMap: { value: texture },
      uTile: { value: TILES.map(t => new THREE.Vector2(...t)) },
      uRow: { value: ROWS.map(r => new THREE.Vector2(...r)) },
      uWander: { value: WANDER },
      uTrim: { value: new THREE.Color(palette.trim) },
      uBase: { value: new THREE.Color(palette.base) },
      uGlass: { value: new THREE.Color(palette.glass) },
      uMuntin: { value: new THREE.Color(style.muntins) },
    },
    vertexShader,
    fragmentShader,
  });
}
