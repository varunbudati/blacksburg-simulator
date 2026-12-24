// shadow.js (Realistic): the sun's depth picture of what stands round the player, which rlShadow (light.js) looks into.
// It covers a small box, and is drawn again only when the player has moved on or a tile came or went: the casters
// stand still, and the figure has its own blob.
import * as THREE from 'three';
import { RL } from './light.js';
import { SHADOW } from './layout.js';

const BACK = 400, FAR = 800;   // m: the sun's camera stands this far off, so tall things outside the box still reach in
const QUIET_MS = 1000;         // a changed tile waits this long at most for the streamer to have nothing to do
const CASTERS = 1;             // the layer the sun's camera sees

// The two axes across the sun's view and the one along it, as a camera looking against `s` with the world's up has them.
function axes(s) {
  const len = Math.hypot(s.x, s.z) || 1;
  const right = [s.z / len, 0, -s.x / len], along = [-s.x, -s.y, -s.z];
  const up = [right[1] * along[2] - right[2] * along[1], right[2] * along[0] - right[0] * along[2], right[0] * along[1] - right[1] * along[0]];
  return [right, up, along];
}

// The centre of the box for a player at (x, y, z), moved to whole texels across the sun's view: the picture's grid then
// stays where it is in the world, and the edges of shadows do not crawl as the player walks. Gives [x, y, z].
export function snapCentre(x, y, z, sunDir, texel) {
  const out = [0, 0, 0];
  axes(sunDir).forEach((axis, i) => {
    const at = axis[0] * x + axis[1] * y + axis[2] * z;
    const snapped = i < 2 ? Math.round(at / texel) * texel : at;
    for (let k = 0; k < 3; k++) out[k] += axis[k] * snapped;
  });
  return out;
}

// state = { centre: [x, y, z] of the last picture or null, dirtyAt: when a tile changed or null, step }. `busy` is true
// while tiles are on their way.
export function shouldRedraw(state, x, y, z, busy, now) {
  const c = state.centre;
  if (!c || Math.hypot(x - c[0], y - c[1], z - c[2]) >= state.step) return true;
  return state.dirtyAt !== null && (!busy || now - state.dirtyAt >= QUIET_MS);
}

// Depth only. An instanced mesh gets its own program out of the same source.
const staticDepth = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, colorWrite: false,
  vertexShader: /* glsl */`
    void main() {
      vec4 p = vec4(position, 1.0);
      #ifdef USE_INSTANCING
      p = instanceMatrix * p;
      #endif
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
    }`,
  fragmentShader: /* glsl */`void main() { gl_FragColor = vec4(1.0); }`,
});

export function createShadow(renderer, scene, profileName) {
  const { size, half, step } = SHADOW[profileName];
  const depthTexture = new THREE.DepthTexture(size, size);
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter; // the hardware then softens each tap
  const target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture });
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0, FAR);
  camera.layers.set(CASTERS);
  const depth = staticDepth();
  const texel = 2 * half / size;
  const state = { centre: null, dirtyAt: null, step };
  let pending = false;
  let stats = { calls: 0, triangles: 0 };

  RL.uShadowMap.value = depthTexture;
  RL.uShadowInfo.value.set(texel, 1 / size, 0);

  const point = new THREE.Vector3();
  const inBox = (x, y, z, radius) => {
    point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    return Math.abs(point.x) <= half + radius && Math.abs(point.y) <= half + radius && point.z <= radius && point.z >= -FAR - radius;
  };

  // Casters are meshes with userData.cast, everything in a landmark, and meshes that bring their own depth material
  // (userData.depth: leaves with holes). Each is given its depth material for the redraw.
  function swap(object, landmark, swapped) {
    if (!object.visible) return;
    const inLandmark = landmark || object.name.startsWith('landmark:');
    if (object.isMesh && (inLandmark || object.userData.cast || object.userData.depth)) {
      object.layers.enable(CASTERS);
      swapped.push([object, object.material]);
      object.material = object.userData.depth || depth;
    }
    for (const child of object.children) swap(child, inLandmark, swapped);
  }

  function draw(x, y, z, before) {
    const sun = RL.uSunDir.value;
    const centre = snapCentre(x, y, z, sun, texel);
    camera.position.set(centre[0] + sun.x * BACK, centre[1] + sun.y * BACK, centre[2] + sun.z * BACK);
    camera.lookAt(...centre);
    camera.updateMatrixWorld();
    before?.(inBox);
    const swapped = [], previous = renderer.getRenderTarget();
    swap(scene, false, swapped);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    renderer.setRenderTarget(previous);
    for (const [object, material] of swapped) object.material = material;
    // from -1..1 to 0..1, then the camera's projection and view
    RL.uShadowMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    RL.uShadowInfo.value.z = 1;
    state.centre = [x, y, z];
    state.dirtyAt = null;
    pending = false;
  }

  // Where the player is in the picture: the shadows fade out round them, a step short of the box's edge.
  function follow(x, y, z) {
    point.set(x, y, z).applyMatrix4(RL.uShadowMat.value);
    RL.uShadowAt.value.set(point.x, point.y, 1 - step / half);
  }

  return {
    follow,
    // (x, y, z) is the player. Gives true when the picture was drawn. `force` draws whatever the rules say; `before`
    // is called with inBox just before a redraw.
    update(x, y, z, busy, now, { force = false, before } = {}) {
      if (pending && state.dirtyAt === null) state.dirtyAt = now;
      const drew = force || shouldRedraw(state, x, y, z, busy, now);
      if (drew) draw(x, y, z, before);
      follow(x, y, z);
      return drew;
    },
    dirty() { pending = true; },
    stats: () => stats,
  };
}
