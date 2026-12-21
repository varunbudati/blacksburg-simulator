// main.js: boot sequence and frame loop: the coarse world, streamed terrain tiles, the sky, a player and a camera.
import * as THREE from 'three';
import { STYLES, getStyle } from './styles/index.js';
import { readChoice } from './settings.js';
import { applyStyle, palette } from './world/look.js';
import { buildSky } from './world/sky.js';
import { createPlayer, mergeIntent } from './player/player.js';
import { createCamera, createRig, resizeCamera, updateCamera } from './player/camera.js';
import { createInput } from './player/input.js';
import { buildAvatar } from './player/avatar.js';
import { pixelRatio, profileFor, quality } from './quality.js';
import { loadWorld } from './world/store.js';
import { resolveCircle, segmentHit } from './shared/collide.js';
import { TileStreamer } from './world/streamer.js';
import { terrainLayer, groundPaintLayer, buildFloorDisc } from './world/terrain.js';
import { buildingsLayer } from './world/buildings.js';
import { treesLayer } from './world/trees.js';
import { installDebug } from './debug.js';
import { setProgress, hideLoading, showError, toast, onStart, wireReload, wireCredits, setAreaLoading, wireCameraButton, setCameraButton } from './ui/hud.js';

const BURRUSS = { x: -138.9, z: -157.3 };   // the player starts at the origin facing this
const FIXED_DT = 1 / 60;
const EDGE_MARGIN = 8;                      // the player stops this far inside the baked area
const TOAST_QUIET_MS = 30_000;              // a failed-tile message at most this often

function storedChoice() {
  try { return JSON.parse(localStorage.getItem('blacksburg-simulator') || '{}') || {}; } catch { return {}; }
}

async function main() {
  wireReload();
  wireCredits();
  const choice = readChoice(location.search, storedChoice(), STYLES.map(s => s.id));
  applyStyle(getStyle(choice.style));

  const canvas = document.getElementById('game');
  if (!document.createElement('canvas').getContext('webgl2')) {
    showError('This needs WebGL 2, and this browser or device does not provide it. Try a recent Chrome, Firefox, Edge or Safari, and check that hardware acceleration is on.');
    return;
  }
  setProgress(0.1, 'Starting');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio());
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    showError('The graphics context was lost, so the picture stopped. Reload the page to continue.');
  });

  const scene = new THREE.Scene();
  const camera = createCamera();
  const sky = buildSky();
  const avatar = buildAvatar(palette);
  const rig = createRig();
  setProgress(0.3, 'Loading the map');
  const store = await loadWorld(import.meta.env.BASE_URL);
  scene.add(sky.mesh, buildFloorDisc(store), avatar.object);

  const wb = store.worldBounds;
  const env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    wallsNear: store.wallsNear,
    footprintAt: store.footprintAt,
    worldBounds: { minX: wb.minX + EDGE_MARGIN, maxX: wb.maxX - EDGE_MARGIN, minZ: wb.minZ + EDGE_MARGIN, maxZ: wb.maxZ - EDGE_MARGIN },
  };
  const faceYaw = Math.atan2(BURRUSS.x, -BURRUSS.z); // viewYaw 0 looks north; this turns toward Burruss Hall
  const player = createPlayer({ env, x: 0, z: 0, faceYaw });
  let lastFailToast = -Infinity, atEdge = false, holding = false;
  const trees = treesLayer(store.heightAt);
  const streamer = new TileStreamer({
    store, scene, quality, layers: [terrainLayer(store), groundPaintLayer(), buildingsLayer(new Set(), store.heightAt), trees],
    onTileReady: () => { player.refit(); player.recover(); }, // the ground, and the walls, under the player may have changed
    onTileFailed: () => {
      if (performance.now() - lastFailToast < TOAST_QUIET_MS) return;
      lastFailToast = performance.now();
      toast("Part of the map couldn't load, so the ground there is simplified. Trying again soon.", 6000);
    },
  });
  const input = createInput(canvas, { onNotice: toast });
  wireCameraButton(() => input.requestToggleCamera());
  setCameraButton(rig.mode);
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

  const camDeps = {
    heightAt: store.heightAt,
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, store.wallsNear(ax, az)),
    ceilingAt: store.ceilingAt,
    clear: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
  };
  const switchView = () => { setCameraButton(rig.mode); avatar.object.visible = rig.mode === 'third'; };
  // Every press of V or the button flips the view (even two on consecutive frames); a held debug flag flips it once.
  const switchViews = (presses, held) => {
    let flipped = false;
    for (let i = 0; i < presses; i++) { rig.press(); flipped = true; }
    if (rig.step(held)) flipped = true;
    if (flipped) switchView();
  };
  const render = () => {
    avatar.object.visible = rig.mode === 'third'; // in first person the camera is inside the head
    avatar.update(player.state);
    updateCamera(camera, player.state, player.view, camDeps, rig.mode);
    sky.update(camera.position);
    renderer.render(scene, camera);
  };
  const update = dt => {
    const s = player.state;
    streamer.update(s.x, s.z);
    const base = input.read();
    const intent = mergeIntent(base, override);
    switchViews(base.toggleCount, override && override.toggleCamera);
    const wants = intent.moveX !== 0 || intent.moveZ !== 0;
    // The ground under the player is still arriving: say so, and hold movement.
    const loading = streamer.tileState(s.x, s.z) === 'loading';
    if (loading) { intent.moveX = 0; intent.moveZ = 0; }
    if (loading !== holding) { holding = loading; setAreaLoading(loading); }
    player.update(intent, dt);
    const p = player.state, b = env.worldBounds;
    const edge = wants && (p.x <= b.minX || p.x >= b.maxX || p.z <= b.minZ || p.z >= b.maxZ);
    if (edge && !atEdge) toast('This is the edge of the map for now.');
    atEdge = edge;
  };

  let paused = false, last = performance.now();
  renderer.setAnimationLoop(t => {
    const dt = Math.max(0, (t - last) / 1000);
    last = t;
    if (paused) return;
    if (started) update(dt);
    else {
      streamer.update(player.state.x, player.state.z);
      switchViews(input.read().toggleCount); // V and the button work behind the start panel too
    }
    render();
  });

  let finish;
  const ready = new Promise(r => { finish = r; });
  installDebug({
    renderer, ready, render,
    tileStats: () => ({ ...streamer.stats(), trees: trees.count() }),
    settled: () => streamer.settled(),
    heightAt: store.heightAt,
    coverAt: store.coverAt,
    inside: store.inside,
    pointInside: id => store.pointInside(id),
    passages: id => {
      const rec = store.record(id);
      return rec ? rec.gaps.map(g => ({ ax: g.ax, az: g.az, bx: g.bx, bz: g.bz, w: g.w })) : null;
    },
    tileLod: key => streamer.tileLod(key),
    teleport: async (x, z) => {
      const b = env.worldBounds;
      x = Math.min(Math.max(x, b.minX), b.maxX); z = Math.min(Math.max(z, b.minZ), b.maxZ);
      await streamer.ensureNear(x, z);
      player.place(x, z);
      player.recover();
    },
    state: () => ({ ...player.state, viewYaw: player.view.yaw, viewPitch: player.view.pitch, fov: camera.fov, mode: rig.mode, avatarVisible: avatar.object.visible }),
    setIntent: partial => { override = partial ? { ...override, ...partial } : null; },
    look: (yaw, pitch) => player.setView(yaw, pitch),
    choice: () => ({ style: choice.style, quality: choice.quality, profile: profileFor(choice.quality) }),
    step: n => {
      paused = true;
      try {
        for (let i = 0; i < n; i++) update(FIXED_DT);
        render(); // once, after the last update
      } finally { paused = false; last = performance.now(); }
    },
  });

  onStart(() => { started = true; input.enable(); });
  setProgress(0.6, 'Building the ground');
  await streamer.ensureNear(player.state.x, player.state.z); // the animation loop builds the tiles
  render();
  hideLoading();
  finish();
}

main().catch(e => {
  console.error(e);
  showError(`Something went wrong while starting: ${e.message}`);
});
