// main.js: boot sequence and frame loop. Task 1: a flat 2 km field, the sky, a player and a camera.
import * as THREE from 'three';
import { STYLES, getStyle } from './styles/index.js';
import { readChoice } from './settings.js';
import { applyStyle, palette, solidMaterial, paint } from './world/look.js';
import { buildSky } from './world/sky.js';
import { createPlayer, mergeIntent } from './player/player.js';
import { createCamera, resizeCamera, updateCamera } from './player/camera.js';
import { createInput } from './player/input.js';
import { createAvatar } from './player/avatar.js';
import { pixelRatio, profileFor } from './quality.js';
import { installDebug } from './debug.js';
import { setProgress, hideLoading, showError, toast, onStart, wireReload } from './ui/hud.js';

const FIELD = 2000;                         // metres across
const CELL = 50;                            // metres per lawn square
const BURRUSS = { x: -138.9, z: -157.3 };   // the player starts at the origin facing this
const FIXED_DT = 1 / 60;

function storedChoice() {
  try { return JSON.parse(localStorage.getItem('blacksburg-simulator') || '{}') || {}; } catch { return {}; }
}

// A flat field of alternating lawn squares, so walking across it can be seen.
function buildField() {
  const n = FIELD / CELL;
  const geo = new THREE.PlaneGeometry(FIELD, FIELD, n, n).toNonIndexed();
  geo.rotateX(-Math.PI / 2);
  const colour = new Float32Array(geo.attributes.position.count * 3);
  const a = new THREE.Color(palette.grass), b = new THREE.Color(palette.ground);
  for (let cell = 0; cell < n * n; cell++) {
    const c = ((cell % n) + Math.floor(cell / n)) % 2 ? a : b;
    for (let v = 0; v < 6; v++) colour.set([c.r, c.g, c.b], (cell * 6 + v) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return new THREE.Mesh(geo, solidMaterial());
}

async function main() {
  wireReload();
  const choice = readChoice(location.search, storedChoice(), STYLES.map(s => s.id));
  applyStyle(getStyle(choice.style));

  const canvas = document.getElementById('game');
  if (!document.createElement('canvas').getContext('webgl2')) {
    showError('This needs WebGL 2, and this browser or device does not provide it. Try a recent Chrome, Firefox, Edge or Safari, and check that hardware acceleration is on.');
    return;
  }
  setProgress(0.2, 'Starting');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio());
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    showError('The graphics context was lost, so the picture stopped. Reload the page to continue.');
  });

  const scene = new THREE.Scene();
  const camera = createCamera();
  const sky = buildSky();
  const avatar = createAvatar();
  scene.add(sky.mesh, buildField(), avatar.group);

  const half = FIELD / 2 - 1;
  const env = {
    heightAt: () => 0,
    resolve: (x, z) => [x, z],
    worldBounds: { minX: -half, maxX: half, minZ: -half, maxZ: half },
  };
  const faceYaw = Math.atan2(BURRUSS.x, -BURRUSS.z); // viewYaw 0 looks north; this turns toward Burruss Hall
  const player = createPlayer({ env, x: 0, z: 0, faceYaw });
  const input = createInput(canvas, { onNotice: toast });
  let override = null; // held by __sim.setIntent
  let started = false;

  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 720; // a hidden pane can report 0 x 0
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(w, h, false);
    resizeCamera(camera, w, h);
  };
  addEventListener('resize', resize);
  addEventListener('orientationchange', resize);
  resize();

  const render = () => {
    avatar.update(player.state);
    updateCamera(camera, player.state, player.view, env.heightAt);
    sky.update(camera.position);
    renderer.render(scene, camera);
  };
  const update = dt => player.update(mergeIntent(input.read(), override), dt);

  let paused = false, last = performance.now();
  renderer.setAnimationLoop(t => {
    const dt = Math.max(0, (t - last) / 1000);
    last = t;
    if (paused) return;
    if (started) update(dt);
    render();
  });

  let finish;
  const ready = new Promise(r => { finish = r; });
  installDebug({
    renderer, ready, render,
    state: () => ({ ...player.state, viewYaw: player.view.yaw, viewPitch: player.view.pitch, fov: camera.fov }),
    setIntent: partial => { override = partial ? { ...override, ...partial } : null; },
    look: (yaw, pitch) => player.setView(yaw, pitch),
    choice: () => ({ style: choice.style, quality: choice.quality, profile: profileFor(choice.quality) }),
    step: n => {
      paused = true;
      try { for (let i = 0; i < n; i++) { update(FIXED_DT); render(); } } finally { paused = false; last = performance.now(); }
    },
  });

  onStart(() => { started = true; input.enable(); });
  render();
  hideLoading();
  finish();
}

main().catch(e => {
  console.error(e);
  showError(`Something went wrong while starting: ${e.message}`);
});
