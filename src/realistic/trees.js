// trees.js (Realistic): the trees of the near tiles. Every tree stands where Classic puts it, as one instance of one of
// five shapes (tree-shapes.js) at one of three levels of detail, chosen by its distance from the camera. There is one
// instanced mesh per shape and level for the whole map, refilled as the player moves, so that the draw calls do not
// grow with the number of tiles. Around each switch of level both are drawn, one filling in or thinning out by pixels.
// A second set of meshes, seen by the sun only, casts the shadows: always the same level, or a shadow would change
// shape as the player came near.
import * as THREE from 'three';
import { treeShape } from './tree-shapes.js';
import { rlMaterial } from './light.js';
import { LOD, FADE, TREE_TRIANGLES, THIN } from './layout.js';
import { treePlace, CONIFER } from '../world/trees.js';
import { tileKey, tileOrigin } from '../shared/tilegrid.js';
import style from '../styles/realistic.js';

const SHAPES = 5, LEVELS = 3;
const REFILL = 2;                       // m the camera moves before the trees are sorted into their levels again
const CUT = 0.42, THICKEN = 0.24;       // where a leaf's edge is cut, and how much the alpha is raised per mipmap level
const FAR_AWAY = 1e9;
const SEE = 3, SHORT = 1.5;             // m: how wide a way through the crowns is kept to a car, and where short of it it ends

// The picture's alpha where this pixel sees it. Small mipmaps average holes and leaves together, so a far crown would
// thin out: the alpha is raised with the level, up to the fourth, where a card is a few pixels and more would close it.
const LEAF_ALPHA = /* glsl */`
uniform sampler2D uMap;
varying vec2 vUv;
float leafAlpha(float a) {
  vec2 d = fwidth(vUv) * float(textureSize(uMap, 0).x);
  float level = clamp(log2(max(max(d.x, d.y), 1.0)) - 0.5, 0.0, 4.0);
  return a * (1.0 + level * ${THICKEN});
}`;

const vertexShader = /* glsl */`
attribute float aTint;
attribute float aAo;
uniform vec3 uBark;
uniform vec2 uBand;                     // the distances at which this level comes in and goes out
varying vec2 vUv;
varying vec3 vCol, vN, vWorld;
varying float vAo, vLeaf;
varying vec2 vBand;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  float d = distance(instanceMatrix[3].xyz, cameraPosition);
  // how far the tree has come into this level, and how far it has gone out of it, each 0 to 1
  vBand = clamp((d - uBand + vec2(${FADE.toFixed(1)}, 0.0)) / ${FADE.toFixed(1)}, 0.0, 1.0);
  vUv = uv;
  vAo = aAo;
  vLeaf = aTint;
  // outer leaves lean to yellow green and the deep ones to blue green
  vec3 leaf = instanceColor * mix(vec3(0.88, 0.97, 1.1), vec3(1.1, 1.03, 0.86), smoothstep(0.35, 1.05, aAo));
  leaf = mix(leaf, vec3(dot(leaf, vec3(0.2126, 0.7152, 0.0722))), 0.1); // the autumn reds would glow
  vCol = mix(uBark, leaf, aTint);
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(m) * normal);
  // a tree that this level does not show at all is folded to a point, and costs no pixels
  gl_Position = vBand.x > 0.0 && vBand.y < 1.0 ? projectionMatrix * viewMatrix * wp : vec4(0.0, 0.0, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */`
varying vec3 vCol, vN, vWorld;
varying float vAo, vLeaf;
varying vec2 vBand;
uniform vec4 uSee;                      // a point to be seen through the trees, and how wide a way to it is kept clear
${LEAF_ALPHA}
void main() {
  if (uSee.w > 0.0) { // nothing of a tree is drawn between the camera and that point
    vec3 to = uSee.xyz - cameraPosition, at = vWorld - cameraPosition;
    float far = length(to), along = dot(at, to) / far;
    if (along < far - ${SHORT.toFixed(1)} && length(at - to * (max(along, 0.0) / far)) < uSee.w) discard;
  }
  vec4 texel = texture(uMap, vUv, -0.5);
  // bark is solid, whatever the picture's alpha says
  float a = mix(1.0, leafAlpha(texel.a), step(0.5, vLeaf));
  // a card seen edge on is a streak: fade it away
  vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  a = mix(a, min(a, 1.0) * smoothstep(0.1, 0.44, abs(dot(face, normalize(cameraPosition - vWorld)))), step(0.5, vLeaf));
#ifdef COVERAGE
  float cover = clamp((a - ${CUT}) / max(fwidth(a), 0.001) + 0.5, 0.0, 1.0);
#else
  float cover = step(${CUT}, a);
#endif
#ifdef COVERAGE
  // Near a switch the coming level fills in, by how many samples it covers, and only once it is whole does the other
  // thin out: were they to share the pixels, a crown half way would be full of holes.
  cover *= vBand.x * (1.0 - vBand.y);
  if (cover <= 0.0) discard;
#else
  // Near a switch the coming level fills in pixel by pixel, and only once it is whole does the other thin out: were
  // they to share the pixels, a crown half way would be full of holes.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.00583715, 0.06711056))));
  if (cover <= 0.0 || noise >= vBand.x || noise < vBand.y) discard;
#endif

  vec3 n = normalize(vN);
  vec3 albedo = texel.rgb * 2.0 * vCol;
  // Leaves take shadow from a little way toward the sun and only in part, or the cards that cast them would speckle
  // them. Wood looks a shorter way: what casts it is a coarser trunk, which would stripe it.
  float sh = rlShadow(vWorld + uSunDir * mix(0.3, 0.5, vLeaf), n);
  vec3 c;
  if (vLeaf > 0.5) {
    sh = mix(0.5, 1.0, sh);
    float ao = clamp(vAo, 0.0, 1.2);
    // leaves are lit round the sides too: they are thin and they scatter
    float w = clamp(dot(n, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
    c = albedo * (uSunCol * (w * w * 1.25 + 0.04) * sh * mix(0.3, 1.0, ao) + rlAmbient(n) * mix(0.3, 1.15, ao));
    // the sun through the leaves, when looking toward it
    float through = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 2.0);
    c += albedo * uSunCol * vec3(1.35, 1.4, 0.45) * (0.4 * through * ao * sh);
  } else {
    c = rlLit(albedo, n, vAo, sh);
  }
  gl_FragColor = vec4(rlFinish(c, vWorld), cover);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;

// Smooth has no multisampling: leaves are cut hard there. Detailed turns the alpha into how many samples are covered;
// the canvas has an alpha channel, so the samples' own alpha is left as it is, or the page would show through.
function leafMaterial(atlas, detail, band, see) {
  return rlMaterial({
    side: THREE.DoubleSide,
    ...(detail ? {
      alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, defines: { COVERAGE: 1 },
    } : {}),
    uniforms: { uMap: { value: atlas }, uBark: { value: new THREE.Color(style.foliage.bark) }, uBand: { value: new THREE.Vector2(...band) }, uSee: see },
    vertexShader,
    fragmentShader, // cut hard, cover is 1 wherever anything is left to draw
  });
}

const depthMaterial = atlas => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, colorWrite: false,
  uniforms: { uMap: { value: atlas } },
  vertexShader: /* glsl */`
    attribute float aTint;
    varying vec2 vUv;
    varying float vLeaf;
    void main() {
      vUv = uv;
      vLeaf = aTint;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    ${LEAF_ALPHA}
    varying float vLeaf;
    void main() {
      if (mix(1.0, leafAlpha(texture(uMap, vUv).a), step(0.5, vLeaf)) < ${CUT}) discard;
      gl_FragColor = vec4(1.0);
    }`,
});

function geometry(shape, level, detail) {
  const s = treeShape(shape, level, detail), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
  g.setAttribute('aTint', new THREE.BufferAttribute(s.tint, 1));
  g.setAttribute('aAo', new THREE.BufferAttribute(s.ao, 1));
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  return g;
}

// An instanced mesh that is filled by hand and grows as needed. Never culled: its trees are all round the player.
function field(name, geo, material, scene) {
  const mesh = new THREE.InstancedMesh(geo, material, 1);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.visible = false;
  let room = 0;
  const grow = need => {
    room = Math.max(32, 2 * need);
    mesh.dispose(); // frees the two instance buffers on the graphics card; the next picture makes new ones
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16 * room), 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * room), 3);
  };
  grow(0);
  mesh.count = 0;
  scene.add(mesh);
  return {
    mesh,
    // the trees to draw, as a list of [tile, index]
    fill(list) {
      if (list.length / 2 > room) grow(list.length / 2);
      const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
      for (let i = 0; i < list.length; i += 2) {
        const tile = list[i], k = list[i + 1], at = i / 2;
        for (let j = 0; j < 16; j++) m[16 * at + j] = tile.matrix[16 * k + j];
        for (let j = 0; j < 3; j++) c[3 * at + j] = tile.colour[3 * k + j];
      }
      mesh.count = list.length / 2;
      mesh.visible = mesh.count > 0;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    },
  };
}

// What the trees of a tile are drawn from, worked out once: each one's matrix, leaf colour, shape and place.
function plant(tileData, heightAt) {
  const list = tileData.json?.t ?? [], count = (list.length / 4) | 0;
  const [ox, oz] = tileOrigin(tileData.tx, tileData.tz);
  const tile = {
    count, shown: false, shape: new Uint8Array(count), matrix: new Float32Array(16 * count),
    colour: new Float32Array(3 * count), base: new Float32Array(3 * count), size: new Float32Array(2 * count),
  };
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), scale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), colour = new THREE.Color(), { leaf, warm, needle } = style.foliage;
  for (let k = 0; k < count; k++) {
    const t = treePlace(list, 4 * k, ox, oz), conifer = t.kind === CONIFER;
    at.set(t.x, heightAt(t.x, t.z), t.z);
    turn.setFromAxisAngle(up, t.turn);
    scale.set(t.wide, t.tall, t.wide);
    matrix.compose(at, turn, scale).toArray(tile.matrix, 16 * k);
    const colours = conifer ? [needle] : t.warm ? warm : leaf;
    colour.set(colours[Math.floor(t.pick * colours.length) % colours.length]).multiplyScalar(t.bright).toArray(tile.colour, 3 * k);
    tile.shape[k] = conifer ? 3 + Math.floor(t.shape * 2) : Math.floor(t.shape * 3);
    at.toArray(tile.base, 3 * k);
    tile.size[2 * k] = t.wide;
    tile.size[2 * k + 1] = t.tall;
  }
  return tile;
}

// { layer (the streamer's, with count()), seeTo(car), show(key), update(camPos) -> true when the meshes were refilled, cast(inBox) }
export function realTrees({ scene, atlas, heightAt, profileName }) {
  const detail = profileName === 'smooth' ? 0 : 1;
  const [near, far] = LOD[profileName];
  const bands = [[-FAR_AWAY, near], [near, far], [far, FAR_AWAY]];
  const see = { value: new THREE.Vector4() }; // uSee, one for all levels
  const materials = bands.map(band => leafMaterial(atlas, detail, band, see));
  const depth = depthMaterial(atlas);
  const casterLevel = detail ? 1 : 2;
  const views = [], casters = [];
  for (let shape = 0; shape < SHAPES; shape++) {
    const levels = [0, 1, 2].map(level => geometry(shape, level, detail));
    views.push(levels.map((geo, level) => field(`tree:${shape}:${level}`, geo, materials[level], scene)));
    const caster = field(`tree:cast:${shape}`, levels[casterLevel], depth, scene);
    caster.mesh.userData.depth = depth;
    caster.mesh.layers.set(1); // the sun's camera only
    casters.push(caster);
  }

  const tiles = new Map(); // tile key -> what plant() gave
  let total = 0, stale = true;
  const last = new THREE.Vector3();
  const sorted = Array.from({ length: SHAPES * LEVELS }, () => []);
  const beyond = []; // the far level's trees as [tile, index, nearness, ...]

  function remove(key) {
    const tile = tiles.get(key);
    if (!tile) return;
    tiles.delete(key);
    total -= tile.count;
    stale = true;
  }

  return {
    layer: {
      name: 'trees',
      // the streamer wants an object for every tile; the trees themselves are in the meshes all tiles share
      build: tileData => {
        const key = tileKey(tileData.tx, tileData.tz), object = new THREE.Group();
        remove(key);
        const tile = plant(tileData, heightAt);
        tiles.set(key, tile);
        total += tile.count;
        object.userData.key = key;
        return object;
      },
      dispose: object => remove(object.userData.key),
      count: () => total,
    },
    // The car that is looked at from behind (crowns between it and the camera are not drawn), or null.
    seeTo(car) {
      if (car) see.value.set(car.x, car.y + 1, car.z, SEE);
      else see.value.w = 0;
    },
    // a built tile has joined the scene
    show(key) {
      const tile = tiles.get(key);
      if (tile) { tile.shown = true; stale = true; }
    },
    update(camPos) {
      if (!stale && last.distanceTo(camPos) < REFILL) return false;
      stale = false;
      last.copy(camPos);
      for (const list of sorted) list.length = 0;
      beyond.length = 0;
      let sure = 0, rest = 0;
      // each level holds the trees it shows from anywhere the camera can get to before the next refill
      const reach = FADE + REFILL;
      for (const tile of tiles.values()) {
        if (!tile.shown) continue;
        for (let k = 0; k < tile.count; k++) {
          const d = Math.hypot(tile.base[3 * k] - camPos.x, tile.base[3 * k + 1] - camPos.y, tile.base[3 * k + 2] - camPos.z);
          const from = 3 * tile.shape[k];
          if (d < near + reach) sorted[from].push(tile, k);
          if (d >= near - reach && d < far + reach) sorted[from + 1].push(tile, k);
          if (d < far - reach) continue;
          // how surely the tree is drawn: 1 near by, falling to 0, so that no line shows where the thinning starts
          const near_ = Math.min(1, Math.max(0, (THIN[1] - d) / (THIN[1] - THIN[0])));
          beyond.push(tile, k, near_);
          sure += near_;
          rest += 1 - near_;
        }
      }
      // what the two nearer levels leave of the triangles, as a number of far trees
      let left = TREE_TRIANGLES;
      views.forEach((levels, shape) => [0, 1].forEach(level => { left -= sorted[LEVELS * shape + level].length / 2 * levels[level].mesh.geometry.index.count / 3; }));
      const room = left / (views[0][2].mesh.geometry.index.count / 3); // every shape has as many at the far level
      const share = sure + rest <= room ? 1 : Math.max(0, room - sure) / rest;
      for (let i = 0; i < beyond.length; i += 3) {
        const tile = beyond[i], k = beyond[i + 1];
        // each tree has its own fixed place in the order, so the same ones stay as the camera moves
        if (((k + 1) * 0.6180339887) % 1 <= beyond[i + 2] + (1 - beyond[i + 2]) * share) sorted[LEVELS * tile.shape[k] + 2].push(tile, k);
      }
      views.forEach((levels, shape) => levels.forEach((view, level) => view.fill(sorted[LEVELS * shape + level])));
      return true;
    },
    // before the shadows are drawn: every tree the sun's picture will hold
    cast(inBox) {
      const lists = Array.from({ length: SHAPES }, () => []);
      for (const tile of tiles.values()) {
        if (!tile.shown) continue;
        for (let k = 0; k < tile.count; k++) {
          const tall = tile.size[2 * k + 1];
          if (inBox(tile.base[3 * k], tile.base[3 * k + 1] + tall / 2, tile.base[3 * k + 2], 0.6 * Math.max(tall, tile.size[2 * k]))) lists[tile.shape[k]].push(tile, k);
        }
      }
      casters.forEach((caster, shape) => caster.fill(lists[shape]));
    },
  };
}
