// ground.js (Realistic): the ground of each near tile, on the terrain's own mesh. A tile's map (ground-map.js, worked
// out in a Worker) says how far each point is inside or outside each surface; the shader turns that into edges one
// pixel wide at any distance, and fills them from a small sheet of tiling pictures. Each point fetches only the two
// surfaces that show there.
import * as THREE from 'three';
import { rlMaterial } from './light.js';
import { groundMap } from './ground-map.js';
import { GROUND, MAP_PX, MAP_BLEED, FIELD_RANGE } from './layout.js';
import { takeTerrainMesh } from '../world/terrain.js';
import { freeImageOnUpload } from '../world/upload.js';
import { tileOrigin, tileKey } from '../shared/tilegrid.js';
import style from '../styles/realistic.js';

// The surfaces in the order they are laid, each over the ones before: the base and then FIELDS. `tile` is the metres a
// picture of the sheet covers; `twice` says that it is read again, enlarged and turned, so that no repeat shows. Paving
// and concrete are not: a second reading would lay giant bricks over the real ones.
const SURFACES = [
  { name: 'grass', colour: 'grass', layer: GROUND.grass, tile: [1.4, 1.4], twice: 1 },
  { name: 'wood', colour: 'litter', layer: GROUND.litter, tile: [2, 2], twice: 1 },
  { name: 'pitch', colour: 'pitch', layer: GROUND.grass, tile: [1.4, 1.4], twice: 1 },
  { name: 'lot', colour: 'asphalt', layer: GROUND.asphalt, tile: [2.5, 2.5], twice: 1 },
  { name: 'paving', colour: 'paver', layer: GROUND.paver, tile: [1.92, 1.92], twice: 0 },
  { name: 'water', colour: 'water', layer: GROUND.grass, tile: [1.4, 1.4], twice: 0 },
  { name: 'road', colour: 'asphalt', layer: GROUND.asphalt, tile: [2.5, 2.5], twice: 1, shade: 0.92 },
  { name: 'walk', colour: 'concrete', layer: GROUND.concrete, tile: [2.2, 1.1], twice: 0 },
];
const ID = Object.fromEntries(SURFACES.map((s, i) => [s.name, i]));
const list = (type, of) => `${type}[${SURFACES.length}](${SURFACES.map(of).join(', ')})`;
const num = v => v.toFixed(4);

// A surface's picture from the sheet and the patches of a lawn. The far land draws the ground near the player with the
// same code, or an edge would show where a near tile ends (hills.js).
export const LAWN_GLSL = /* glsl */`
uniform sampler2DArray uSheet;
uniform vec3 uDry, uLush;
const mat2 TURNED = mat2(0.1837, 0.1384, -0.1384, 0.1837); // 0.23 as large, turned 37 degrees

// The picture in a layer as a factor round 1 on a colour. Past a few hundred metres only the colour is left, which a
// picture that small would otherwise turn into a moire.
vec3 sheetAt(float layer, vec2 tile, float twice, vec2 w, vec2 gx, vec2 gy, float dist) {
  vec3 near = textureGrad(uSheet, vec3(w / tile, layer), gx / tile, gy / tile).rgb;
  vec3 wide = textureGrad(uSheet, vec3(TURNED * w / tile + 0.37, layer), TURNED * gx / tile, TURNED * gy / tile).rgb;
  vec3 t = mix(near, wide, twice * mix(0.35, 0.65, smoothstep(20.0, 80.0, dist))) * 2.0;
  return mix(t, vec3(1.0), smoothstep(150.0, 400.0, dist));
}

// Dry and lush patches: c is the lawn's colour with its pattern, green the colour's own green, tidy 1 on grass.
vec3 lawn(vec3 c, float green, float tidy, vec3 nA, vec3 nB, vec3 nC, float foot) {
  float light = c.g / max(green, 1e-3); // the pattern's own light and dark, kept under the other colours
  c = mix(c, uDry * light, smoothstep(0.08, 0.5, nB.r + 0.6 * nA.g + 0.35 * nC.g) * 0.7 * tidy);
  c = mix(c, uLush * light, smoothstep(0.05, 0.4, nB.b - 0.5 * nA.g + 0.3 * nC.b) * 0.75 * tidy);
  return c * (1.0 + 0.2 * (nA.r + nB.g) * tidy + 0.12 * nC.r * (1.0 - smoothstep(0.3, 1.2, foot)));
}
`;

const vertexShader = /* glsl */`
varying vec3 vN, vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const fragmentShader = /* glsl */`
precision highp sampler2DArray;
uniform sampler2D uMapA, uMapB;
uniform vec2 uOrigin;                  // the tile's north-west corner
uniform vec3 uTint[${SURFACES.length}], uMud;
varying vec3 vN, vWorld;
${LAWN_GLSL}
const float LAYER_OF[${SURFACES.length}] = ${list('float', s => num(s.layer))};
const vec2 TILE_OF[${SURFACES.length}] = ${list('vec2', s => `vec2(${s.tile.map(num)})`)};
const float TWICE[${SURFACES.length}] = ${list('float', s => num(s.twice))};

vec3 pattern(int s, vec2 w, vec2 gx, vec2 gy, float dist) {
  return sheetAt(LAYER_OF[s], TILE_OF[s], TWICE[s], w, gx, gy, dist);
}

// How much of a pixel a surface covers: coverage() in layout.js. d is the distance inside it, w the width of the edge.
float cover(float byte01, float d, float w) {
  return step(1.5 / 255.0, byte01) * clamp(d / clamp(w, 0.02, 7.5) + 0.5, 0.0, 1.0);
}

// Keeps the two surfaces that show at this point, and how much of it the upper one covers.
void lay(int s, float c, inout int top, inout int under, inout float t) {
  if (c <= 0.0) return;
  if (t > 0.5) under = top;
  top = s;
  t = c;
}

// What is the surface's own: patches in the lawn, mown stripes, stains. nA, nB and nC are noise round 0 at three
// sizes, foot the metres a pixel spans.
vec3 worn(int s, vec3 c, vec2 w, vec3 nA, vec3 nB, vec3 nC, float foot) {
  float patches = nA.r + nB.g;
  if (s == ${ID.grass} || s == ${ID.pitch}) {
    c = lawn(c, uTint[s].g, s == ${ID.grass} ? 1.0 : 0.3, nA, nB, nC, foot);
    // stripes 5 m wide, every other one mown the other way
    float stripe = clamp(sin(w.x * 0.6283) / max(foot * 0.6283, 0.08), -1.0, 1.0);
    c *= 1.0 + (s == ${ID.pitch} ? 0.07 * stripe * (1.0 - smoothstep(1.5, 3.0, foot)) : 0.0);
  } else if (s == ${ID.lot} || s == ${ID.road}) {
    // older and newer asphalt, and the dark drips where cars stand
    c *= 1.0 + 0.16 * patches + 0.08 * nC.g;
    c *= 1.0 - (s == ${ID.lot} ? 0.2 : 0.1) * smoothstep(0.22, 0.5, nC.r + 0.5 * nA.b);
  } else {
    c *= 1.0 + 0.11 * patches + 0.09 * nC.g;
  }
  return c;
}

void main() {
  vec3 n = normalize(vN);
  vec2 w = vWorld.xz, gx = dFdx(w), gy = dFdy(w), g = abs(gx) + abs(gy);
  vec3 eye = vWorld - cameraPosition;
  float dist = length(eye);
  vec2 uv = (w - uOrigin + ${num(MAP_BLEED)}) / ${num(MAP_PX + 2 * MAP_BLEED)};
  vec2 ux = gx / ${num(MAP_PX + 2 * MAP_BLEED)}, uy = gy / ${num(MAP_PX + 2 * MAP_BLEED)};
  vec4 a = textureGrad(uMapA, uv, ux, uy), b = textureGrad(uMapB, uv, ux, uy);
  vec3 nA = texture(uNoise, w / 57.0).rgb - 0.5, nB = texture(uNoise, w.yx / 470.0 + 0.3).rgb - 0.5;
  vec3 nC = texture(uNoise, w / 11.0 + 0.61).rgb - 0.5;

  vec4 da = (a * 2.0 - 1.0) * ${num(FIELD_RANGE)}, db = (b * 2.0 - 1.0) * ${num(FIELD_RANGE)};
  // an edge is as wide as a pixel is across it: the change of the distance itself, so that the side of a walk seen along
  // its length stays sharp. The floor keeps the ridge along a thin walk, where the distance does not change, from
  // sparkling.
  float least = 0.2 * max(g.x, g.y);
  vec4 wa = max(fwidth(da), least), wb = max(fwidth(db), least);
  // the edge of a wood and a shore are ragged; everything built is not
  float wood = da.x + 3.0 * nC.b + 2.0 * nA.g, water = db.x + 0.9 * nC.r;

  int top = 0, under = 0;
  float t = 1.0;
  lay(${ID.wood}, cover(a.r, wood, max(wa.x, 0.9)), top, under, t);
  lay(${ID.pitch}, cover(a.g, da.y, wa.y), top, under, t);
  lay(${ID.lot}, cover(a.b, da.z, wa.z), top, under, t);
  lay(${ID.paving}, cover(a.a, da.w, wa.w), top, under, t);
  lay(${ID.water}, cover(b.r, water, wb.x), top, under, t);
  lay(${ID.road}, cover(b.g, db.y, wb.y), top, under, t);
  lay(${ID.walk}, cover(b.b, db.z, wb.z), top, under, t);

  // both are always read, since no branch may go round a fetch
  vec3 high = worn(top, uTint[top] * pattern(top, w, gx, gy, dist), w, nA, nB, nC, max(g.x, g.y));
  vec3 low = worn(under, uTint[under] * pattern(under, w, gx, gy, dist), w, nA, nB, nC, max(g.x, g.y));

  // the rim of a walk is a shade darker, and so is the soil along anything built
  float close_ = 1.0 - smoothstep(0.04, 0.3, max(g.x, g.y));
  if (top == ${ID.walk}) high *= 1.0 - 0.16 * (1.0 - smoothstep(0.04, 0.07, db.z)) * close_;
  float built = max(max(da.z, da.w), max(db.y, db.z));
  float soil = 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.2 + 0.1 * nC.g, -built));
  if (under == ${ID.grass}) low *= soil;
  if (top == ${ID.grass}) high *= soil;
  float bank = 1.0 - smoothstep(0.1, 1.5, -water);
  if (under == ${ID.grass} || under == ${ID.wood}) low = mix(low, uMud, bank * 0.8);
  if (top == ${ID.grass} || top == ${ID.wood}) high = mix(high, uMud, bank * 0.8);

  float ao = 1.0 - b.a;
  float sh = rlShadow(vWorld, n);
  // still water: its own colour from above, the sky's toward the horizon
  vec3 view = eye / dist, ripple = normalize(vec3(0.09 * nC.r, 1.0, 0.09 * nC.g));
  float fresnel = min(0.04 + 0.96 * pow(1.0 - clamp(-dot(view, ripple), 0.0, 1.0), 5.0), 0.6);
  vec3 mirror = mix(rlLit(uTint[${ID.water}], n, ao, sh), rlSky(reflect(view, ripple)) * (0.55 + 0.25 * sh), fresnel);

  vec3 litHigh = top == ${ID.water} ? mirror : rlLit(high, n, ao, sh);
  vec3 litLow = under == ${ID.water} ? mirror : rlLit(low, n, ao, sh);
  gl_FragColor = vec4(rlFinish(mix(litLow, litHigh, t), vWorld), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

function mapTexture(data, size) {
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return freeImageOnUpload(texture);
}

const WORKER_LIMIT_MS = 10_000;

// The tiles' maps, from the Worker. near(tx, tz) gives the tiles round one as [{ tx, tz, json }]. The Worker is sent each
// tile once, with the first request that needs it, since posting all nine every time takes over a millisecond in a busy
// part of town; forget(tx, tz, reach) has it drop the tiles further off. Its script is a download of its own, which may fail or never be answered, and the
// loading screen waits for the maps (onError is told of a map that cannot be drawn): when it fails, or leaves a request this long with no answer, the page works them
// out itself, one tile a frame. startWorker, limitMs and frame are for tests.
export function mapSource({
  near, plain, limitMs = WORKER_LIMIT_MS, frame = draw => requestAnimationFrame(draw), onError = () => {},
  startWorker = () => new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' }),
}) {
  const waiting = new Map(); // request -> { tx, tz, tiles, done }
  const sent = new Map(); // key -> { tx, tz } of the tiles the Worker holds
  const idlers = [];
  let asked = 0, broken = false, drawing = false, timer = null;
  const settle = () => { if (!waiting.size) for (const resolve of idlers.splice(0)) resolve(); };
  const failed = e => { console.warn(`a tile's ground could not be drawn: ${e?.message ?? e}`); onError(e); };
  const worker = startWorker();

  // runs while the Worker owes an answer, and starts again with each one
  const watch = () => {
    clearTimeout(timer);
    timer = waiting.size && !broken ? setTimeout(() => giveUp(`no answer in ${limitMs / 1000} s`), limitMs) : null;
  };
  const drawNext = () => {
    if (drawing || !waiting.size) return;
    drawing = true;
    frame(() => {
      drawing = false;
      const next = waiting.entries().next().value; // none when its tile has been released since
      if (next) {
        const [id, { tx, tz, tiles, done }] = next;
        waiting.delete(id);
        try { done(groundMap(tiles, tx, tz, { plain })); } catch (e) { failed(e); }
      }
      settle();
      drawNext();
    });
  };
  const giveUp = why => {
    console.warn(`the ground is drawn without its Worker: ${why}`);
    broken = true;
    worker.terminate();
    watch();
    drawNext();
  };

  worker.onmessage = ({ data }) => {
    if (broken) return;
    const done = waiting.get(data.id)?.done;
    waiting.delete(data.id);
    if (data.error) failed(new Error(data.error));
    else try { done?.(data); } catch (e) { failed(e); }
    watch();
    settle();
  };
  worker.onerror = e => { if (!broken) giveUp(e.message || 'its script did not load'); };
  worker.postMessage({ plain });

  return {
    // done({ size, a, b }) is called once with the tile's map, unless the request is dropped first
    ask(tx, tz, done) {
      const id = ++asked, tiles = near(tx, tz); // as they are now: the page may draw this after they are forgotten
      waiting.set(id, { tx, tz, tiles, done });
      if (broken) drawNext();
      else {
        const add = tiles.filter(t => !sent.has(tileKey(t.tx, t.tz)));
        for (const t of add) sent.set(tileKey(t.tx, t.tz), { tx: t.tx, tz: t.tz });
        worker.postMessage({ id, tx, tz, add });
        if (timer === null) watch();
      }
      return id;
    },
    drop(id) {
      waiting.delete(id); // a released tile's answer is not used
      if (!waiting.size) watch();
      settle();
    },
    forget(tx, tz, reach) {
      const drop = [];
      for (const [key, t] of sent) if (Math.max(Math.abs(t.tx - tx), Math.abs(t.tz - tz)) > reach) drop.push(key);
      for (const key of drop) sent.delete(key);
      if (drop.length && !broken) worker.postMessage({ drop });
    },
    idle: () => new Promise(resolve => { idlers.push(resolve); settle(); }),
  };
}

// The streamer layer 'ground', after the terrain: it gives the terrain mesh its material (terrainLayer's dispose frees
// it) and owns the tile's two map textures. Until a tile's map arrives it is flat grass. idle() resolves when every
// tile built so far has its surfaces.
export function groundLayer({ sheet, near, plain, upload = () => {}, onError }) {
  const tints = SURFACES.map(s => new THREE.Color(style.ground[s.colour]).multiplyScalar(s.shade ?? 1));
  const shared = {
    uSheet: { value: sheet }, uTint: { value: tints },
    uDry: { value: new THREE.Color(style.ground.dryGrass) }, uLush: { value: new THREE.Color(style.ground.lushGrass) },
    uMud: { value: new THREE.Color(style.ground.mud) },
  };
  const nothing = mapTexture(new Uint8Array(4), 1); // no surface and no shade anywhere

  const maps = mapSource({ near, plain, onError });

  return {
    name: 'ground',
    build: tileData => {
      const holder = new THREE.Object3D();
      const mesh = takeTerrainMesh(tileData);
      if (!mesh) return holder;
      const { tx, tz } = tileData;
      const material = rlMaterial({
        uniforms: { ...shared, uMapA: { value: nothing }, uMapB: { value: nothing }, uOrigin: { value: new THREE.Vector2(...tileOrigin(tx, tz)) } },
        vertexShader, fragmentShader,
      });
      mesh.material.dispose();
      mesh.material = material;
      holder.userData.id = maps.ask(tx, tz, ({ size, a, b }) => {
        holder.userData.maps = [mapTexture(a, size), mapTexture(b, size)];
        holder.userData.maps.forEach(upload); // now, or a tile behind the camera would keep its bytes until it is looked at
        [material.uniforms.uMapA.value, material.uniforms.uMapB.value] = holder.userData.maps;
      });
      return holder;
    },
    dispose: holder => {
      maps.drop(holder.userData.id);
      for (const texture of holder.userData.maps ?? []) texture.dispose();
    },
    idle: maps.idle,
    forget: maps.forget,
  };
}
