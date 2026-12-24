// road.js (Realistic): the one material of every road mesh in this look. Classic's paint (world/road-material.js) says
// what covers a point; here it is laid on surfaces from the ground's picture sheet, under the look's sun, shadows and
// haze. Grass, asphalt and concrete walks are sampled as ground.js samples them, so a verge runs into the lawn with no
// seam. Like the ground's shader it keeps at most two surfaces a point and reads both, since no branch may go round a
// fetch. Lines, joints and patches are averaged over the pixel, so that nothing crawls far off.
import * as THREE from 'three';
import { rlMaterial } from './light.js';
import { LAWN_GLSL } from './ground.js';
import { GROUND } from './layout.js';
import { ROAD_PAINT } from '../world/road-material.js';
import { ROLE, NO_EDGE } from '../shared/road-mesh.js';
import { FLAG, KERB } from '../shared/road.js';
import style from '../styles/realistic.js';

const { ground, roadParts } = style;

// `tile` is the metres a picture of the sheet covers; `twice` and `shade` are the ground's.
export const SURFACES = [
  { name: 'grass', colour: ground.grass, layer: GROUND.grass, tile: [1.4, 1.4], twice: 1 },
  { name: 'asphalt', colour: ground.asphalt, layer: GROUND.asphalt, tile: [2.5, 2.5], twice: 1, shade: 0.92 },
  { name: 'walk', colour: ground.concrete, layer: GROUND.concrete, tile: [2.2, 1.1], twice: 0 },
  { name: 'brick', colour: ground.paver, layer: GROUND.paver, tile: [1.92, 1.92], twice: 0 },
  { name: 'roadway', colour: roadParts.concrete, layer: GROUND.concrete, tile: [2.2, 1.1], twice: 0 },
  { name: 'kerb', colour: roadParts.kerb, layer: GROUND.concrete, tile: [2.2, 1.1], twice: 0 },
  { name: 'deck', colour: roadParts.deck, layer: GROUND.concrete, tile: [4.4, 2.2], twice: 0 },
  // the asphalt's grain, smaller and in the colour of stone
  { name: 'gravel', colour: roadParts.gravel, layer: GROUND.asphalt, tile: [1.3, 1.3], twice: 1 },
];
const ID = Object.fromEntries(SURFACES.map((s, i) => [s.name, i]));
// The shader's choice of surface by role is made from this. A concrete walk and a concrete carriageway have one role; the
// shader tells them apart.
export const ROLE_SURFACE = {
  [ROLE.ASPHALT]: ID.asphalt, [ROLE.CONCRETE]: ID.walk, [ROLE.BRICK]: ID.brick, [ROLE.KERB]: ID.kerb,
  [ROLE.VERGE]: ID.grass, [ROLE.STRIP]: ID.grass, [ROLE.DECK]: ID.deck, [ROLE.PIER]: ID.deck, [ROLE.GRAVEL]: ID.gravel,
};

const num = (v) => v.toFixed(4);
const list = (type, of) => `${type}[${SURFACES.length}](${SURFACES.map(of).join(', ')})`;
const BY_ROLE = Object.values(ROLE).sort((a, b) => a - b).map((role) => ROLE_SURFACE[role]);

const vertexShader = /* glsl */`
attribute vec4 paint, info;
varying vec4 vPaint, vInfo;
varying vec3 vWorld, vView;
void main() {
  vPaint = paint; vInfo = info;
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vec4 view = viewMatrix * wp; vView = view.xyz;
  gl_Position = projectionMatrix * view;
}`;

const fragmentShader = /* glsl */`
precision highp sampler2DArray;
uniform vec3 uTint[${SURFACES.length}], uMud, uWhite, uYellow;
varying vec4 vPaint, vInfo;
varying vec3 vWorld, vView;
${LAWN_GLSL}
${ROAD_PAINT}
const float LAYER_OF[${SURFACES.length}] = ${list('float', (s) => num(s.layer))};
const vec2 TILE_OF[${SURFACES.length}] = ${list('vec2', (s) => `vec2(${s.tile.map(num)})`)};
const float TWICE[${SURFACES.length}] = ${list('float', (s) => num(s.twice))};
const int SURFACE_OF[${BY_ROLE.length}] = int[${BY_ROLE.length}](${BY_ROLE.join(', ')});

// a number from 0 to 1 of its own for each cell
float cellHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  int role = int(vPaint.w + 0.5);
  float u = vPaint.x, s = vPaint.y, nom = vPaint.z;
  float fu = max(fwidth(u), 1e-4), fs = max(fwidth(s), 1e-4);
  // the face's own normal, from the camera's side of the numbers so that it is exact far from the origin
  vec3 dx = dFdx(vView), dy = dFdy(vView);
  vec3 face = normalize(cross(dx, dy));
  vec3 n = normalize((vec4(face, 0.0) * viewMatrix).xyz);
  // how far across a road's skirt this is, in metres: its width is not in the mesh, so it is read from how fast u runs
  vec3 run = dFdx(u) * cross(dy, face) + dFdy(u) * cross(face, dx);
  float across = nom < -9.0 ? -10.0 - nom : clamp(abs(dot(dx, cross(dy, face))) / max(length(run), 1e-12), 0.4, 4.0);

  // a level face takes its picture from above; a kerb face or a bridge's side from along it and up
  vec2 w = abs(n.y) > 0.5 ? vWorld.xz : vec2(u + s, vWorld.y);
  vec2 gx = dFdx(w), gy = dFdy(w), g = abs(gx) + abs(gy);
  float foot = max(g.x, g.y);
  float dist = length(vView);
  vec3 nA = texture(uNoise, w / 57.0).rgb - 0.5, nB = texture(uNoise, w.yx / 470.0 + 0.3).rgb - 0.5;
  vec3 nC = texture(uNoise, w / 11.0 + 0.61).rgb - 0.5;

  // ---- what lies here: \`low\`, and over it \`high\` on the share t of the pixel
  int low = SURFACE_OF[clamp(role, 0, ${BY_ROLE.length - 1})], high = ${ID.grass};
  float t = 0.0;
  if (role == ${ROLE.CONCRETE} && nom >= -0.5) low = ${ID.roadway};
  bool carriageway = role < ${ROLE.KERB} && nom > 0.0;
  bool skirt = role == ${ROLE.VERGE};
  bool loose = skirt && (int(vInfo.x + 0.5) & ${FLAG.GRAVEL}) != 0;
  float m = u * across, fm = fu * across;
  float kerb = kerbCover(vPaint);
  if (kerb > 0.0) { high = ${ID.kerb}; t = kerb; }
  else if (skirt && nom < -9.0) { high = ${ID.walk}; t = lipCover(vPaint); }
  else if (skirt) {
    // the asphalt breaks off raggedly into the soil; beside gravel, whose edge is soft already, there is only soil
    high = ${ID.asphalt};
    t = loose ? 0.0 : clamp((0.06 + 0.16 * max(0.0, nC.r + 0.25) - m) / max(fm, 0.02) + 0.5, 0.0, 1.0);
  } else if (role == ${ROLE.GRAVEL} && nom > 0.0) {
    // and thin out into the grass at the sides
    high = ${ID.grass};
    t = smoothstep(nom - 0.55, nom, abs(u) + 0.5 * nC.g);
  } else if (carriageway) { high = ${ID.brick}; t = brickCover(vPaint, vInfo); }

  vec3 pLow = sheetAt(LAYER_OF[low], TILE_OF[low], TWICE[low], w, gx, gy, dist);
  vec3 pHigh = sheetAt(LAYER_OF[high], TILE_OF[high], TWICE[high], w, gx, gy, dist);
  vec3 a = uTint[low] * pLow, b = uTint[high] * pHigh;

  // ---- each surface's own wear
  float patches = nA.r + nB.g;
  float track = 0.0;
  if (low == ${ID.grass}) {
    a = lawn(a, uTint[low].g, 1.0, nA, nB, nC, foot);
    // bare soil at the edge of anything built
    if (skirt && !loose) a = mix(a, uMud * pLow, (1.0 - smoothstep(0.1, 0.4 + 0.25 * nC.g, m)) * (nom < -9.0 ? 0.45 : 0.75));
  } else if (low == ${ID.asphalt}) {
    a *= 1.0 + 0.16 * patches + 0.08 * nC.g;
    a *= 1.0 - 0.1 * smoothstep(0.22, 0.5, nC.r + 0.5 * nA.b);
  } else if (low != ${ID.gravel}) {
    a *= 1.0 + 0.11 * patches + 0.09 * nC.g;
  }
  // darker and paler runs of stone
  float stones = 1.0 + 0.2 * patches + 0.22 * nC.g + 0.18 * (texture(uNoise, w / 2.3).r - 0.5) * (1.0 - smoothstep(0.1, 0.8, foot));
  if (low == ${ID.gravel}) a *= stones;
  if (high == ${ID.gravel}) b *= stones;
  if (high == ${ID.grass}) b = lawn(b, uTint[high].g, 1.0, nA, nB, nC, foot);

#ifdef DETAIL
  if (carriageway) {
    int lanes = int(vInfo.y + 0.5), count = max(lanes / 8 + lanes - 8 * (lanes / 8), 1);
    float lane = 2.0 * nom / float(count);
    // where the wheels run the surface is polished paler, and between them oil darkens it
    float q = mod(u + nom, lane) - 0.5 * lane;
    float inLanes = (1.0 - smoothstep(nom - 0.1, nom + 0.1, abs(u))) * (1.0 - smoothstep(0.15, 0.6, fu));
    track = (1.0 - smoothstep(0.1, 0.5, abs(abs(q) - 0.85))) * inLanes;
    float drip = (1.0 - smoothstep(0.1, 0.55, abs(q))) * inLanes;
    // concrete shows both far less than asphalt
    // the wear fades out towards a junction, whose own surface has none
    float rolled = 1.0 - clamp((vPaint.w - float(role)) / 0.4, 0.0, 1.0);
    a *= 1.0 + (0.13 * track - 0.09 * drip) * rolled * (0.8 + 1.2 * nA.g) * (low == ${ID.roadway} ? 0.4 : 1.0);
    track *= rolled;
    // the outer edge gathers grit and is not rolled by anyone; where a road joins it is rolled
    int bits = int(vInfo.x + 0.5);
    float gritty = (bits & (u < 0.0 ? ${NO_EDGE[0]} : ${NO_EDGE[1]})) != 0 ? 0.0 : rolled;
    float edge = smoothstep(nom - 0.6, nom - 0.1, abs(u)) * (1.0 - smoothstep(nom + 0.1, nom + 0.7, abs(u)));
    a *= 1.0 - 0.14 * edge * gritty * clamp(1.0 + 2.0 * nC.r, 0.3, 1.6);
    if (low == ${ID.asphalt}) {
      // here and there older or newer asphalt, a little paler or darker, its edge soft and ragged
      vec2 q = w / 9.0 + 0.27;
      float tone = texture(uNoise, q).b + 0.5 * texture(uNoise, q * 3.7).r - 0.75;
      a *= 1.0 + rolled * (0.07 * smoothstep(0.08, 0.28, tone) - 0.07 * smoothstep(0.08, 0.28, -tone));
    }
  }
#endif

  // joints: across a concrete walk, along the back of its kerb, and in a concrete carriageway
  float joint = 0.0;
  if (low == ${ID.walk}) {
    joint = runs(s, 1.5, 0.016, fs);
    if (nom < -1.5) joint = max(joint, stripe(u, ${num(KERB.top)}, 0.014, fu));
    if (nom < -1.5 && u > 2.4) joint = max(joint, runs(u, 1.5, 0.016, fu));
#ifdef DETAIL
    a *= 1.0 + 0.11 * (cellHash(vec2(floor(s / 1.5), floor(nom + 0.5))) - 0.5) * (1.0 - smoothstep(0.3, 1.0, fs));
#endif
  } else if (low == ${ID.roadway}) {
    joint = max(runs(s, 4.5, 0.025, fs), nom > 0.0 ? stripe(u, 0.0, 0.02, fu) : 0.0);
#ifdef DETAIL
    a *= 1.0 + 0.1 * (cellHash(vec2(floor(s / 4.5), step(0.0, u))) - 0.5) * (1.0 - smoothstep(1.0, 3.0, fs));
#endif
  } else if (low == ${ID.deck}) {
    joint = runs(u + s, 3.0, 0.02, fwidth(u + s) + 1e-4);
  }
  a *= 1.0 - 0.34 * joint;
  if (role == ${ROLE.KERB}) a *= 0.82;   // road dirt on the face
  if (high == ${ID.kerb}) {
    // cast stones, their front arris worn pale
    b *= 1.0 + 0.11 * patches - 0.3 * runs(s, 1.8, 0.016, fs) + 0.12 * band(u, -1.0, 0.035, fu);
#ifdef DETAIL
    b *= 1.0 + 0.1 * (cellHash(vec2(floor(s / 1.8), 3.0)) - 0.5) * (1.0 - smoothstep(0.4, 1.2, fs));
#endif
  }
  vec3 albedo = mix(a, b, t);

  // ---- paint, rubbed thin on the stones of the surface and where the wheels cross it
  if (carriageway) {
    vec2 cover = paintCover(vPaint, vInfo);
    float worn = 0.92 - 0.2 * smoothstep(1.0, 1.5, pLow.g) - 0.25 * smoothstep(-0.05, 0.35, nC.b + 0.6 * nA.r) - 0.2 * track;
    albedo = mix(albedo, uWhite * (1.0 + 0.3 * (pLow.g - 1.0)), cover.x * worn);
    albedo = mix(albedo, uYellow * (1.0 + 0.3 * (pLow.g - 1.0)), min(cover.y, 1.0) * worn);
  }

  // a skirt's foot takes the lawn's light, so that no line shows where it ends
  vec3 lit = skirt ? normalize(mix(n, vec3(0.0, 1.0, 0.0), u)) : n;
  gl_FragColor = vec4(rlShade(albedo, lit, vWorld, 1.0), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

// sheet is the ground's picture sheet; detail 0 (Smooth) leaves out the wheel tracks, the patches and the tones of
// single slabs and stones. setupLight comes first.
export function realRoadMaterial(sheet, look, detail) {
  const colour = (hex) => new THREE.Color(hex);
  return rlMaterial({
    defines: detail ? { DETAIL: '' } : {},
    uniforms: {
      uSheet: { value: sheet },
      uTint: { value: SURFACES.map((s) => colour(s.colour).multiplyScalar(s.shade ?? 1)) },
      uDry: { value: colour(look.ground.dryGrass) }, uLush: { value: colour(look.ground.lushGrass) },
      uMud: { value: colour(look.ground.mud) },
      uWhite: { value: colour(look.roadParts.paint) }, uYellow: { value: colour(look.roadParts.paintYellow) },
    },
    vertexShader, fragmentShader,
  });
}
