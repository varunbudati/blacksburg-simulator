// main.js: boot sequence and frame loop: the coarse world, streamed terrain tiles, the sky, a player and a camera.
import * as THREE from 'three';
import { STYLES, getStyle } from './styles/index.js';
import { readChoice } from './settings.js';
import { clearNote, createStart, isDownload, probeDevice, tabsAlive } from './device.js';
import { applyStyle, palette, setFogBase, updateFogBase } from './world/look.js';
import { buildSky } from './world/sky.js';
import { createPlayer, mergeIntent } from './player/player.js';
import { createCamera, createRig, resizeCamera, updateCamera } from './player/camera.js';
import { cameraDeps } from './player/camera-deps.js';
import { createInput } from './player/input.js';
import { addTouch, createTouch } from './player/touch.js';
import { buildAvatar } from './player/avatar.js';
import { PROFILES, createScaler, pixelRatio, quality, resolveProfile } from './quality.js';
import { loadWorld } from './world/store.js';
import { resolveCircle } from './shared/collide.js';
import { groundAt } from './shared/move.js';
import { landmarkSkipIds, landmarksLayer } from './landmarks/index.js';
import { TileStreamer } from './world/streamer.js';
import { terrainLayer, groundPaintLayer, buildFloorDisc } from './world/terrain.js';
import { buildingsLayer, buildingMaterial } from './world/buildings.js';
import { treesLayer } from './world/trees.js';
import { roadsLayer } from './world/roads.js';
import { roadMaterial } from './world/road-material.js';
import { makeProjector } from './shared/geo.js';
import { installDebug } from './debug.js';
import { indexOverview, paintOverview, townScale } from './ui/mapdata.js';
import { createMinimap } from './ui/minimap.js';
import { createMapScreen } from './ui/mapscreen.js';
import { PLACES, arrivalBlocked, arrivalPoint, listedPlaces, standingSpot } from './ui/places.js';
import worldConfig from '../world.config.json';
import { showHud, showLoading, wireMapButton, setProgress, hideLoading, showError, toast, onStart, wireReload, wireCredits, wireChoice, setAreaLoading, wireCameraButton, setCameraButton, markChoice } from './ui/hud.js';

window.__mainRan = true; // from here on failures are handled below; index.html reports a script that never got this far

const BURRUSS = { x: -138.9, z: -157.3 };   // the player starts at the origin facing this
const FIXED_DT = 1 / 60;
const EDGE_MARGIN = 8;                      // the player stops this far inside the baked area
const TOAST_QUIET_MS = 30_000;              // a failed-tile message at most this often
const STORAGE_KEY = 'blacksburg-simulator';
const SETTLE_SIZE_MS = 300;                 // after a rotation, some browsers report the new size late
const START = [0, 0];                       // x, z where the player first stands
const CHUNK_LIMIT_MS = 25_000;              // how long the Realistic look's script may take to arrive

function storedChoice() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch { return {}; }
}

// What `promise` gives, or a failure after `ms`: a script request has no limit of its own, and one that is never answered
// would leave the loading screen up for good.
function within(promise, ms, what) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`${what}: no answer in ${ms / 1000} s`), { download: true })), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// Keep a choice of look or quality and start again with it (antialias can only be set when the renderer is made, and the
// buildings' materials before the first tile). The same choice in the address would overrule the stored one, so it is
// dropped; if storage is refused, the choice goes in the address instead.
function chooseSetting(name, value) {
  const url = new URL(location.href);
  if (name === 'style') clearNote(() => localStorage); // whatever was held against Realistic is forgotten
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...storedChoice(), [name]: value }));
    url.searchParams.delete(name);
  } catch {
    url.searchParams.set(name, value);
  }
  if (url.href === location.href) location.reload();
  else location.replace(url);
}

// Set by main: counts an exception thrown while Realistic starts, and says so. False when it is none of the look's.
let failStart = () => false;

async function main() {
  wireReload();
  wireCredits();
  const stored = storedChoice();
  // which look, when nobody has said: what this machine can do, and how the last visits went (device.js)
  const { tab, alive } = await tabsAlive(navigator.locks); // another tab still at its start is not a crash
  const start = createStart({ storage: () => localStorage, probe: probeDevice(document, navigator), stored, search: location.search, tab, alive, hidden: document.hidden });
  addEventListener('pagehide', () => start.leaving());
  document.addEventListener('visibilitychange', () => (document.hidden ? start.away() : start.back()));
  const choice = readChoice(location.search, { quality: stored.quality }, STYLES.map(s => s.id), start.style); // the stored look is in start.style
  applyStyle(getStyle(choice.style));
  wireChoice('look', choice.style, value => chooseSetting('style', value));
  wireChoice('quality', choice.quality, value => { start.stay(); chooseSetting('quality', value); });
  const autoProfile = resolveProfile(choice.quality, {
    coarsePointer: matchMedia('(pointer: coarse)').matches,
    minScreen: Math.min(screen.width, screen.height),
  });
  const profileName = (choice.quality === 'auto' && start.quality) || autoProfile; // Smooth after a slow visit
  const profile = PROFILES[profileName];
  quality.nearRadius = profile.nearRadius;
  quality.paintPx = profile.paintPx;

  const canvas = document.getElementById('game');
  if (!document.createElement('canvas').getContext('webgl2')) {
    showError('This needs WebGL 2, and this browser or device does not provide it. Try a recent Chrome, Firefox, Edge or Safari, and check that hardware acceleration is on.');
    return;
  }
  setProgress(0.1, 'Starting');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: profile.antialias, powerPreference: 'high-performance' });
  // A crash that counts against Realistic: the address is changed so that loading it again gives Classic.
  const offRealistic = kind => {
    const crash = start.crashed(kind);
    if (crash) history.replaceState(null, '', start.safeUrl(location.href, crash.kept));
    return crash;
  };
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    const next = offRealistic('lost') ? ' in the Classic look' : '';
    showError(`The graphics context was lost, so the picture stopped. Reload the page to continue${next}.`);
  });

  // The ground, a tile's buildings or trees, or the first picture: an exception there is a failed start. The game stops,
  // and the Reload button gives Classic.
  let startFailed = false;
  failStart = e => {
    if (startFailed) return true;
    if (isDownload(e) || !offRealistic('error')) return false;
    startFailed = true;
    console.error(e);
    renderer.setAnimationLoop(null);
    showError(`Something went wrong while starting: ${e?.message ?? e}. Reload the page to continue in the Classic look.`);
    return true;
  };

  const scene = new THREE.Scene();
  const camera = createCamera();
  setProgress(0.3, 'Loading the map');
  const store = await loadWorld(import.meta.env.BASE_URL);

  // The Realistic look is a chunk of its own with its own picture sheets, loaded before the first tile: Classic asks for
  // neither. When they cannot be had the game goes on in Classic, and the stored choice stays for the next visit.
  let realistic = null, materialsFailed = false;
  if (choice.style === 'realistic') {
    setProgress(0.4, 'Loading the materials');
    start.begin();
    try {
      const { loadRealistic } = await within(import('./realistic/index.js'), CHUNK_LIMIT_MS, 'the Realistic script');
      realistic = await loadRealistic({
        base: import.meta.env.BASE_URL, store, config: worldConfig, profileName, renderer, scene,
        nearRadius: quality.nearRadius, start: START, onError: e => failStart(e),
      });
    } catch (e) {
      if (!isDownload(e)) throw e; // a fault of the look: main's catch counts it
      console.warn(`the Realistic look is not available: ${e.message}`);
      materialsFailed = true;
      start.gaveUp();
      choice.style = 'classic';
      applyStyle(getStyle(choice.style));
      markChoice('look', choice.style);
    }
  }
  // A shader that does not link leaves a broken picture: straight back in Classic, which has no such handler.
  if (realistic) renderer.debug.onShaderError = (gl, program) => {
    console.error(`a shader did not link: ${gl.getProgramInfoLog(program)}`);
    if (offRealistic('shader')) location.reload();
  };

  const sky = realistic ? realistic.sky : buildSky();
  const avatar = buildAvatar(palette, realistic?.avatarMaterial);
  const rig = createRig();
  scene.add(sky.mesh, buildFloorDisc(store, realistic?.floorMaterial), avatar.object);
  if (realistic) scene.add(realistic.blob.object);

  const wb = store.worldBounds;
  const env = {
    heightAt: store.heightAt,
    resolve: (x, z, r, y) => resolveCircle(x, z, r, store.wallsNear(x, z, y)), // y: a deck's parapet holds only its own height
    inside: store.inside,
    wallsNear: store.wallsNear,
    surfaces: store.surfacesNear,
    footprintAt: store.footprintAt,
    worldBounds: { minX: wb.minX + EDGE_MARGIN, maxX: wb.maxX - EDGE_MARGIN, minZ: wb.minZ + EDGE_MARGIN, maxZ: wb.maxZ - EDGE_MARGIN },
  };
  const faceYaw = Math.atan2(BURRUSS.x, -BURRUSS.z); // viewYaw 0 looks north; this turns toward Burruss Hall
  const player = createPlayer({ env, x: START[0], z: START[1], faceYaw });
  let lastFailToast = -Infinity, atEdge = false, holding = false;
  const trees = realistic ? realistic.trees : treesLayer(store.heightAt, worldConfig.treeCap?.full);
  const landmarks = landmarksLayer({
    heightAt: store.heightAt,
    onError: (module, e) => {
      console.error(`landmark ${module.id} failed`, e);
      if (import.meta.env.DEV) toast(`Landmark ${module.name} failed to build: ${e.message}`, 8000);
    },
    fallback: realistic?.fallback,
    dress: realistic?.dress,
  });
  const buildings = realistic ? realistic.layer(landmarkSkipIds()) : buildingsLayer(landmarkSkipIds(), store.heightAt);
  // after the landmarks: both add to what can be walked on
  const roads = roadsLayer({ heightAt: store.heightAt, material: realistic?.roadMaterial ?? roadMaterial(palette), dirty: realistic?.shadowDirty });
  const streamer = new TileStreamer({
    store, scene, quality, layers: [terrainLayer(store), realistic ? realistic.ground : groundPaintLayer(texture => renderer.initTexture(texture)), buildings, trees, landmarks, roads],
    needs: realistic?.needs, onCentre: realistic?.onCentre,
    onTileReady: tileData => {
      realistic?.tileReady(tileData);
      player.refit(); player.recover(); // the ground, and the walls, under the player may have changed
    },
    onTileFailed: (key, error) => {
      if (error && !booted && failStart(error)) return;
      if (performance.now() - lastFailToast < TOAST_QUIET_MS) return;
      lastFailToast = performance.now();
      toast("Part of the map couldn't load, so the ground there is simplified. Trying again soon.", 6000);
    },
  });
  const projector = makeProjector(worldConfig);
  const input = createInput(canvas, { onNotice: toast });
  const touch = createTouch(canvas, document.getElementById('touch'));
  wireCameraButton(() => input.requestToggleCamera());
  setCameraButton(rig.mode);
  let override = null; // held by __sim.setIntent
  let started = false;

  // ---- The maps. While the map screen is up, or a jump is under way, the player's keys and fingers do nothing.
  let travelling = null, booted = false; // booted: the first loading is over
  const playing = () => started && booted && document.getElementById('error').hidden;
  const mapAllowed = () => booted && !travelling && document.getElementById('error').hidden;
  // The minimap and the two buttons show once the game has started; the Map button only when it would do something.
  const updateHud = () => showHud({ view: playing(), map: playing() && !travelling, minimap: playing() && minimap.ready() });
  const held = () => travelling !== null || mapscreen.isOpen();
  const holdInput = () => { const on = held(); input.setBlocked(on); touch.block(on); };
  const minimapCanvas = document.getElementById('minimap');
  const minimap = createMinimap(minimapCanvas, palette, store.worldBounds);
  let overviewPart = null, nearPicture; // the overview's index, and the canvas round the player
  const drawMinimap = () => {
    const { x, z } = player.state;
    if (overviewPart && minimap.needs(x, z)) {
      const area = minimap.around(x, z);
      nearPicture = paintOverview(overviewPart(area), palette, profile.mapPx, area, nearPicture);
      minimap.setPicture(nearPicture, area);
    }
    minimap.draw(x, z, player.view.yaw);
  };
  const isBlocked = arrivalBlocked(store);

  // Jump to a place. A second jump asked for while one is under way is ignored.
  const travel = place => {
    if (travelling) return travelling;
    const go = async () => {
      const [px, pz] = projector.toWorld(place.lat, place.lon);
      await streamer.ensureNear(px, pz);
      // A landmark says where it is best seen from; every other place is worked out from the map.
      const spot = (place.landmark && landmarks.spawn(place.landmark, { aspect: camera.aspect })) || arrivalPoint(place, projector, isBlocked);
      const { x, z, yaw } = standingSpot(store, spot); // out of car lanes, from under decks, off kerbs
      // Without the tiles there are no walls to stand clear of, so the player stays put.
      if (streamer.tileState(px, pz) === 'failed' || streamer.tileState(x, z) === 'failed') {
        toast(`Couldn't load ${place.name}. Try again in a moment.`, 6000);
        return;
      }
      player.place(x, z, yaw);
      player.recover();
      setFogBase(store.heightAt(x, z));
      player.setView(yaw, 0);
      await realistic?.settled();
    };
    travelling = go().finally(() => {
      travelling = null;
      hideLoading();
      holdInput();
      updateHud();
      // An error panel keeps the keyboard.
      if (document.getElementById('error').hidden) canvas.focus({ preventScroll: true }); // again: a tap's late mouse events can take focus from the game
    });
    mapscreen.close();
    showLoading(`Going to ${place.name}`);
    holdInput();
    updateHud();
    return travelling;
  };

  const mapscreen = createMapScreen({
    places: listedPlaces(PLACES, projector, store.worldBounds), projector, bounds: store.worldBounds, palette,
    whereAmI: () => ({ x: player.state.x, z: player.state.z, yaw: player.view.yaw }),
    choose: (place, byMouse) => {
      if (travelling) return;
      mapscreen.close(byMouse);
      travel(place).catch(e => { console.error(e); toast("Couldn't get there. Try again."); });
    },
    onChange: (open, byMouse) => {
      holdInput();
      if (open) {
        player.halt(); // stop here, with no glide under the map
        document.exitPointerLock?.();
        return;
      }
      canvas.focus({ preventScroll: true });
      if (byMouse) input.relock();
    },
  });
  wireMapButton(() => input.requestToggleMap());

  // Not awaited: the game starts without the map picture, and goes on without it if it cannot be had.
  store.fetchOverview().then(overview => {
    overviewPart = indexOverview(overview);
    drawMinimap();
    updateHud();
    mapscreen.setPainter((view, area) => {
      const town = view === 'town';
      return paintOverview(overviewPart(area), palette, town ? townScale(area, profile.townPx) : profile.mapPx, area, undefined, { town });
    });
  }).catch(e => console.warn(`the map picture is not available: ${e.message}`));

  const scaler = createScaler();
  let renderScale = 1, wasBusy = true;
  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 720; // a hidden pane can report 0 x 0
    renderer.setDrawingBufferSize(w, h, pixelRatio(devicePixelRatio, w, h, profile.pixelCap, renderScale));
    resizeCamera(camera, w, h);
    minimap.resize(); // the style sheet makes it smaller on a short screen
  };
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => { resize(); setTimeout(resize, SETTLE_SIZE_MS); });
  resize();

  const camDeps = cameraDeps(store, player);
  const switchView = () => { setCameraButton(rig.mode); avatar.object.visible = rig.mode === 'third'; };
  // Every press of V or the button flips the view (even two on consecutive frames); a held debug flag flips it once.
  const switchViews = (presses, held) => {
    let flipped = false;
    for (let i = 0; i < presses; i++) { rig.press(); flipped = true; }
    if (rig.step(held)) flipped = true;
    if (flipped) switchView();
  };
  // `force`: with the shadows as they are at this moment, for pictures that are kept
  const render = (force = false) => {
    avatar.object.visible = rig.mode === 'third'; // in first person the camera is inside the head
    avatar.update(player.state);
    updateCamera(camera, player.state, player.view, camDeps, rig.mode);
    sky.update(camera.position);
    trees.follow?.(player.state.x, player.state.z); // Classic's; the Realistic trees follow in realistic.frame
    if (realistic) {
      realistic.blob.object.visible = avatar.object.visible;
      realistic.frame(player.state, camera, streamer.busy(), force);
    }
    renderer.render(scene, camera);
  };
  const update = dt => {
    const s = player.state;
    streamer.update(s.x, s.z);
    const base = addTouch(input.read(), touch.read());
    if (base.openMap && started && mapAllowed()) mapscreen.toggle();
    const intent = mergeIntent(base, override);
    if (held()) { intent.moveX = 0; intent.moveZ = 0; intent.run = false; intent.lookYaw = 0; intent.lookPitch = 0; }
    switchViews(base.toggleCount, override && override.toggleCamera);
    const wants = intent.moveX !== 0 || intent.moveZ !== 0;
    // The ground under the player is still arriving: say so, and hold movement.
    const loading = !travelling && streamer.tileState(s.x, s.z) === 'loading'; // a jump has its own loading screen
    if (loading) { intent.moveX = 0; intent.moveZ = 0; }
    if (loading !== holding) { holding = loading; setAreaLoading(loading); }
    player.update(intent, dt);
    const p = player.state, b = env.worldBounds;
    updateFogBase(store.heightAt(p.x, p.z), dt);
    const edge = wants && (p.x <= b.minX || p.x >= b.maxX || p.z <= b.minZ || p.z >= b.maxZ);
    if (edge && !atEdge) toast('This is the edge of the map for now.');
    atEdge = edge;
  };

  let paused = false, drawing = true, last = performance.now(), frames = 0;
  const tick = t => {
    const ms = t - last, dt = Math.max(0, ms / 1000);
    last = t;
    if (paused) return;
    if (started) update(dt);
    else {
      streamer.update(player.state.x, player.state.z);
      switchViews(input.read().toggleCount); // V and the button work behind the start panel too
    }
    // This frame's length was spent on what was going on last frame, and maybe on tile work started since.
    const busy = streamer.busy();
    const scale = scaler.frame(ms, wasBusy || busy);
    if (started) start.frame(ms, wasBusy || busy);
    wasBusy = busy;
    if (scale !== renderScale) { renderScale = scale; resize(); }
    if (drawing && booted) render(); // before that the loading screen hides the picture; main draws the first one
    if (++frames % 2 === 0) drawMinimap(); // every second frame
  };
  renderer.setAnimationLoop(t => {
    try { tick(t); } catch (e) { if (booted || !failStart(e)) throw e; }
  });

  let finish;
  const ready = new Promise(r => { finish = r; });
  installDebug({
    renderer, ready, render,
    tileStats: () => {
      const shadows = realistic?.shadowStats();
      return { ...streamer.stats(), trees: trees.count(), shadowCalls: shadows?.calls ?? 0, shadowTriangles: shadows?.triangles ?? 0 };
    },
    settled: async () => { await streamer.settled(); await realistic?.settled(); },
    heightAt: store.heightAt,
    surfaceAt: (x, z) => groundAt(x, z, Infinity, store.heightAt, store.surfacesNear(x, z)),
    coverAt: store.coverAt,
    inside: store.inside,
    pointInside: id => store.pointInside(id),
    passages: id => {
      const rec = store.record(id);
      return rec ? rec.gaps.map(g => ({ ax: g.ax, az: g.az, bx: g.bx, bz: g.bz, w: g.w })) : null;
    },
    tileLod: key => streamer.tileLod(key),
    landmarks: () => landmarks.list(),
    topAt: (x, z) => {
      const meshes = [];
      const material = realistic ? realistic.material : buildingMaterial();
      scene.traverse(o => { if (o.isMesh && o.material === material) meshes.push(o); });
      const hit = new THREE.Raycaster(new THREE.Vector3(x, 500, z), new THREE.Vector3(0, -1, 0)).intersectObjects(meshes, false)[0];
      return hit ? hit.point.y : null;
    },
    teleport: async (x, z) => {
      if (typeof x === 'string') {
        const place = PLACES.find(p => p.id === x);
        if (!place) throw new Error(`no place "${x}"`);
        return travel(place);
      }
      const b = env.worldBounds;
      x = Math.min(Math.max(x, b.minX), b.maxX); z = Math.min(Math.max(z, b.minZ), b.maxZ);
      await streamer.ensureNear(x, z);
      player.place(x, z);
      player.recover();
      setFogBase(store.heightAt(x, z));
    },
    state: () => ({ ...player.state, viewYaw: player.view.yaw, viewPitch: player.view.pitch, fov: camera.fov, mode: rig.mode, avatarVisible: avatar.object.visible, camera: camera.position.toArray(), swing: avatar.swing() }),
    setIdleLimit: ms => { store.idleLimitMs = ms; },
    setDrawing: on => { drawing = on; },
    setIntent: partial => { override = partial ? { ...override, ...partial } : null; },
    look: (yaw, pitch) => player.setView(yaw, pitch),
    choice: () => ({ style: choice.style, quality: choice.quality, profile: profileName }),
    step: (n, draw = true) => {
      paused = true;
      try {
        for (let i = 0; i < n; i++) update(FIXED_DT);
        if (draw) render(true); // once, after the last update
      } finally { paused = false; last = performance.now(); }
    },
  });

  onStart(byTouch => {
    started = true;
    updateHud();
    input.enable({ lock: !byTouch });
  });
  setFogBase(store.heightAt(player.state.x, player.state.z));
  setProgress(0.6, 'Building the ground');
  await streamer.ensureNear(player.state.x, player.state.z); // the animation loop builds the tiles
  // The start, now that its roads are here: on top of them, and not in a car lane or against a kerb.
  const first = standingSpot(store, { x: player.state.x, z: player.state.z, yaw: faceYaw });
  player.place(first.x, first.z);
  await realistic?.settled();
  render(true);
  hideLoading();
  booted = true;
  updateHud();
  start.ready();
  const notice = materialsFailed ? 'The materials could not be loaded, so this is the Classic look.' : start.message(autoProfile, choice.quality);
  if (notice) toast(notice, 8000);
  finish();
}

main().catch(e => {
  if (failStart(e)) return;
  console.error(e);
  showError(e.download
    ? 'The map could not be downloaded. Check your connection and reload.'
    : e.stale ? e.message : `Something went wrong while starting: ${e.message}`);
});
