// road-material.js: the Classic look's one material for every road mesh. Colours are flat, lit and fogged like everything
// else in this look. Lines, bars, crosswalks and arrows are painted here from where on the road a fragment is
// (shared/road-mesh.js says what the attributes hold), so nothing lies on top of the road and nothing fights it for depth.
// Every edge of paint is averaged over the pixel, so it neither crawls nor breaks up far away.
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';
import { FLAG, MARK, KERB } from '../shared/road.js';
import { LIP, NO_EDGE, ROLE } from '../shared/road-mesh.js';

// by role, as in road-mesh.js
const ROLES = ['road', 'concrete', 'brick', 'kerb', 'grass', 'grass', 'deck', 'deck', 'gravel'];

// The paint, for any look: paintCover(paint, info) is (how much white, how much yellow) covers a fragment of a road.
export const ROAD_PAINT = /* glsl */`
// the share of a pixel f wide about x that lies between a and b
float band(float x, float a, float b, float f) { return clamp((min(x + 0.5 * f, b) - max(x - 0.5 * f, a)) / f, 0.0, 1.0); }
float stripe(float x, float c, float w, float f) { return band(x, c - 0.5 * w, c + 0.5 * w, f); }
// the same for runs of length on that start every period; far off it is their share of the period
float runs(float x, float period, float on, float f) {
  float a = x - 0.5 * f, b = x + 0.5 * f;
  float cover = (floor(b / period) * on + min(mod(b, period), on) - floor(a / period) * on - min(mod(a, period), on)) / f;
  return clamp(mix(cover, on / period, clamp(f / period * 2.0 - 0.5, 0.0, 1.0)), 0.0, 1.0);
}
// inside a shape whose signed distance is d
float shape(float d, float f) { return clamp(0.5 - d / f, 0.0, 1.0); }
float box(vec2 p, vec2 half_) { vec2 q = abs(p) - half_; return max(q.x, q.y); }
// a head pointing along +y from its base at y = 0
float head(vec2 p, float width, float len) {
  return max(-p.y, dot(vec2(abs(p.x) - width, p.y), normalize(vec2(len, width))));
}
// A lane's arrow as American streets have them, up to 2.9 m long: x to the right of travel, y ahead. bits: 1 left,
// 2 through, 4 right. A shaft with a long head ahead, and for a turn a branch that curves off it into a head to the side.
float arrow(vec2 p, int bits) {
  bool through = (bits & 2) != 0;
  float bend = through ? -0.65 : 0.25; // where the branches leave the shaft
  float top = through ? 0.45 : bend;
  float d = box(p - vec2(0.0, 0.5 * (top - 1.45)), vec2(0.08, 0.5 * (top + 1.45)));
  if (through) d = min(d, head(p - vec2(0.0, 0.45), 0.29, 1.0));
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    if ((bits & (i == 0 ? 1 : 4)) == 0) continue;
    vec2 q = vec2(p.x * side, p.y - bend);
    // a quarter of a ring of 0.45 m from straight ahead to straight across
    vec2 r = q - vec2(0.45, 0.0);
    d = min(d, max(abs(length(r) - 0.45) - 0.08, max(r.x, -r.y)));
    d = min(d, head(vec2(q.y - 0.45, q.x - 0.45), 0.31, 0.52));
  }
  return d;
}

vec2 paintCover(vec4 paint, vec4 info) {
  float u = paint.x, s = paint.y, nom = paint.z;
  float fu = max(fwidth(u), 1e-4), fs = max(fwidth(s), 1e-4);
  if (nom <= 0.0) return vec2(0.0);
  int flags = int(info.x + 0.5), lanes = int(info.y + 0.5), mark = int(info.w + 0.5);
  int forward = lanes / 8, back = lanes - 8 * forward, count = max(forward + back, 1);
  float lane = 2.0 * nom / float(count), divider = -nom + float(back) * lane;
  float white = 0.0, yellow = 0.0;

  if ((flags & ${FLAG.CENTRE}) != 0) yellow = stripe(u, divider - 0.12, 0.12, fu) + stripe(u, divider + 0.12, 0.12, fu);
  if ((flags & ${FLAG.DASHES}) != 0) {
    float line = 0.0;
    for (int k = 1; k < 8; k++) if (k < count && k != back) line += stripe(u, -nom + float(k) * lane, 0.12, fu);
    white = max(white, line * runs(s, 12.0, 3.0, fs));
  }
  if ((flags & ${FLAG.EDGES}) != 0) {
    // none across the mouth of a road that joins
    float left = (flags & ${NO_EDGE[0]}) != 0 ? 0.0 : stripe(u, 0.25 - nom, 0.12, fu);
    if ((flags & ${FLAG.ONEWAY}) != 0) yellow = max(yellow, left); else white = max(white, left);
    if ((flags & ${NO_EDGE[1]}) == 0) white = max(white, stripe(u, nom - 0.25, 0.12, fu));
  }

  int kind = mark & 7;
  if (kind == 0) return vec2(white, yellow);
  int arg = (mark / 8) & 4095;
  float side = float(mark / 32768 - 1), d = s - info.z;
  float half_ = side == 0.0 ? 1.0 : clamp(side * (u - divider) / fu + 0.5, 0.0, 1.0);
  float m = 0.0;
  if (kind == ${MARK.LADDER}) {
    // bars along the traffic between two lines across it
    m = runs(u - 0.25, 1.0, 0.5, fu) * band(d, -1.3, 1.3, fs) + stripe(d, -1.4, 0.2, fs) + stripe(d, 1.4, 0.2, fs);
  } else if (kind == ${MARK.LINES}) {
    m = stripe(d, -1.35, 0.3, fs) + stripe(d, 1.35, 0.3, fs);
  } else if (kind == ${MARK.BRICK}) {
    m = stripe(d, -1.4, 0.2, fs) + stripe(d, 1.4, 0.2, fs); // the pale border; the bricks are the surface's colour
  } else if (kind == ${MARK.STOP}) {
    m = stripe(d, 0.0, 0.4, fs) * half_;
  } else if (kind == ${MARK.GIVE}) {
    // teeth that point at the driver who has to give way
    float t = clamp(side * d / 0.6 + 0.5, 0.0, 1.0);
    m = runs(u - 0.45 + 0.3 * t, 0.9, 0.6 * t, fu) * band(d, -0.3, 0.3, fs) * half_;
  } else if (kind == ${MARK.ARROW} && side != 0.0) {
    int n = side > 0.0 ? forward : back;
    for (int k = 0; k < 4; k++) {
      if (k >= n) break;
      int bits = (arg >> (3 * k)) & 7;
      if (bits == 0) continue;
      float middle = divider + side * (float(k) + 0.5) * lane;
      m = max(m, shape(arrow(vec2(side * (u - middle), side * d), bits), max(fu, fs)));
    }
  }
  return vec2(max(white, min(m, 1.0)), yellow);
}

// how much of a fragment of a walk or its strip is the kerb stone along the road
float kerbCover(vec4 paint) {
  return paint.z < -1.5 && paint.z > -2.5 ? band(paint.x, -1.0, ${KERB.top}, max(fwidth(paint.x), 1e-4)) : 0.0;
}
// and of a skirt behind a walk the concrete lip it starts with
float lipCover(vec4 paint) {
  if (paint.z > -10.0) return 0.0;
  float m = paint.x * (-10.0 - paint.z);
  return band(m, -1.0, ${LIP}, max(fwidth(m), 1e-4));
}

// how much of a fragment a brick crosswalk covers
float brickCover(vec4 paint, vec4 info) {
  float fs = max(fwidth(paint.y), 1e-4);
  int mark = int(info.w + 0.5);
  return paint.z > 0.0 && (mark & 7) == ${MARK.BRICK} ? band(paint.y - info.z, -1.5, 1.5, fs) : 0.0;
}`;

// palette is the style's: the colours are those of its ground and, for the parts of a road, its own.
export function roadMaterial(palette) {
  const colour = (name) => new THREE.Color(palette[name]);
  return new THREE.ShaderMaterial({
    uniforms: {
      ...U, uRole: { value: ROLES.map(colour) }, uWalk: { value: colour('walk') },
      uWhite: { value: colour('paint') }, uYellow: { value: colour('paintYellow') },
    },
    vertexShader: /* glsl */`
      attribute vec4 paint, info;
      varying vec4 vPaint, vInfo;
      varying vec3 vWorld, vView;
      void main() {
        vPaint = paint; vInfo = info;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vView = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}${ROAD_PAINT}
      uniform vec3 uRole[${ROLES.length}];
      uniform vec3 uWalk, uWhite, uYellow;
      varying vec4 vPaint, vInfo;
      varying vec3 vWorld, vView;
      void main() {
        int role = int(vPaint.w + 0.5);
        vec3 albedo = uRole[role];
        if (role == 1 && vPaint.z < 0.0) albedo = uWalk; // a concrete walk, not a concrete road
        if (role < 3) {
          albedo = mix(albedo, uRole[2], brickCover(vPaint, vInfo));
          vec2 cover = paintCover(vPaint, vInfo);
          albedo = mix(mix(albedo, uWhite, cover.x), uYellow, min(cover.y, 1.0));
        }
        // loose stones thin out into the grass
        if (role == ${ROLE.GRAVEL} && vPaint.z > 0.0) albedo = mix(albedo, uRole[4], smoothstep(vPaint.z - 0.55, vPaint.z, abs(vPaint.x)));
        albedo = mix(albedo, uRole[3], kerbCover(vPaint));
        albedo = mix(albedo, uRole[1], lipCover(vPaint));
        // the face's own normal, from the camera's side of the numbers so that it is exact far from the origin
        vec3 n = normalize((vec4(cross(dFdx(vView), dFdy(vView)), 0.0) * viewMatrix).xyz);
        gl_FragColor = vec4(fog(twoTone(albedo, n, 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
