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
import { groundAt } from './shared/move.js';
import { landmarkSkipIds, landmarksLayer } from './landmarks/index.js';
import { LEAD_S, TileStreamer } from './world/streamer.js';
import { terrainLayer, groundPaintLayer, buildFloorDisc } from './world/terrain.js';
import { buildingsLayer, buildingMaterial } from './world/buildings.js';
import { treesLayer } from './world/trees.js';
import { roadsLayer } from './world/roads.js';
import { parkedLayer } from './world/parked.js';
import { keepPoints } from './shared/parking.js';
import { noCars, noParked } from './no-cars.js';
import { createWalkers } from './walkers.js';
import { createMoving } from './traffic.js';
import { trafficLayer } from './world/traffic-layer.js';
import { createStreetLamps } from './world/street-lamps.js';
import { roadMaterial } from './world/road-material.js';
import { buildVehicle } from './world/vehicle-mesh.js';
import { createVehicles, allowed, HINT, HINT_TOUCH } from './vehicles.js';
import { makeProjector } from './shared/geo.js';
import { installDebug } from './debug.js';
import { indexOverview, paintOverview, townScale } from './ui/mapdata.js';
import { createMinimap } from './ui/minimap.js';
import { createMapScreen } from './ui/mapscreen.js';
import { PLACES, arrivalBlocked, arrivalPoint, listedPlaces, standingSpot } from './ui/places.js';
import worldConfig from '../world.config.json';
import { showHud, showLoading, wireMapButton, setProgress, hideLoading, showError, toast, onStart, wireReload, wireCredits, wireChoice, setAreaLoading, wireCameraButton, setCameraButton, showCar, dropToast, markChoice } from './ui/hud.js';

window.__mainRan = true; // from here on failures are handled below; index.html reports a script that never got this far

const BURRUSS = { x: -138.9, z: -157.3 };   // the player starts at the origin facing this
const FIXED_DT = 1 / 60;
const EDGE_MARGIN = 8;                      // the player stops this far inside the baked area
const TOAST_QUIET_MS = 30_000;              // a failed-tile message at most this often
const STORAGE_KEY = 'blacksburg-simulator';
const SETTLE_SIZE_MS = 300;                 // after a rotation, some browsers report the new size late
const START = [0, 0];                       // x, z where the player first stands
const CHUNK_LIMIT_MS = 25_000;              // how long the Realistic look's script may take to arrive
const HINT_MS = 7000;                       // how long the line about the pickup stays
const MY_PICKUP = { id: 'my-pickup', name: 'My pickup', mine: 'pickup' }; // a place of the player's own on the map
const NO_LOOK = { lookYaw: 0, lookPitch: 0 };
let hintTimer = 0; // the line about the pickup, while it waits for another to have been read
// The pickup has been found, or the player is elsewhere: the line is neither shown nor still to come.
const dropHint = () => { clearTimeout(hintTimer); dropToast(HINT); dropToast(HINT_TOUCH); };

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

  // The people on the walks. Their graph is asked for after the start; ?people=0 leaves them out and asks for nothing.
  const walkers = createWalkers({
    store, palette, scene, cap: profile.people, near: profile.near, mid: profile.mid,
    makeMaterial: realistic?.people.material, makeSpot: realistic?.people.spot,
    // the walk lights, which the traffic keeps (made just below)
    signal: () => moving.signal(),
    on: new URLSearchParams(location.search).get('people') !== '0',
  });
  // The cars that drive the town. Their files are asked for after the start; ?traffic=0 leaves them out.
  const trafficRoads = trafficLayer();
  let graphThere; // the road graph, asked for further down: null where it cannot be had
  const graphP = new Promise(r => { graphThere = r; });
  const moving = createMoving({
    store, palette, scene, layer: trafficRoads, graph: () => graphP, people: walkers.crowd, cap: profile.traffic, radius: profile.trafficRadius, buses: profile.buses,
    makeMaterial: realistic?.avatarMaterial, keep: [...worldConfig.noDrive, ...worldConfig.plainGround],
    on: new URLSearchParams(location.search).get('traffic') !== '0',
  });

  const wb = store.worldBounds;
  let vehicles; // made below, after the player it carries
  const env = {
    heightAt: store.heightAt,
    // y: a deck's parapet holds only its own height, and a car only one who is level with it
    // The traffic and the people first, so that walls and the own cars have the last word.
    resolve: (x, z, r, y, fromX = x, fromZ = z) => vehicles.resolve(...walkers.push(...moving.push(x, z, r, y, fromX, fromZ), r, y, fromX, fromZ), r, y, fromX, fromZ),
    inside: store.inside,
    wallsNear: store.wallsNear,
    surfaces: store.surfacesNear,
    footprintAt: store.footprintAt,
    worldBounds: { minX: wb.minX + EDGE_MARGIN, maxX: wb.maxX - EDGE_MARGIN, minZ: wb.minZ + EDGE_MARGIN, maxZ: wb.maxZ - EDGE_MARGIN },
  };
  const faceYaw = Math.atan2(BURRUSS.x, -BURRUSS.z); // viewYaw 0 looks north; this turns toward Burruss Hall
  const player = createPlayer({ env, x: START[0], z: START[1], faceYaw });
  // a touch screen on which no key has been pressed has no keys to get into a car with
  const hasKeys = () => input.keyed || !matchMedia('(pointer: coarse)').matches;
  // Where the cars cannot be made, the page starts without them.
  let carMeshes = [];
  try {
    vehicles = createVehicles({ store, config: worldConfig, player, say: toast, hasKeys, release: () => input.release(), people: walkers.crowd, traffic: moving.cars });
    carMeshes = vehicles.cars.map(({ kind }) => buildVehicle(kind, palette, realistic?.avatarMaterial));
  } catch (e) {
    console.warn(`driving is not available: ${e.message}`);
    vehicles = noCars(store);
  }
  for (const mesh of carMeshes) scene.add(mesh.object);
  // what the traffic and the people are told: who walks, the cars, and where the picture is taken from
  const toldTraffic = [null, true, null, camera], told = [null, true, null, camera]; // one list each, filled anew
  const about = (list, cars) => { list[0] = player.state; list[1] = !vehicles.active; list[2] = cars; return list; };
  const aboutTraffic = () => about(toldTraffic, vehicles.cars);
  const aboutPeople = () => about(told, moving.among(vehicles.cars));
  const resetPeople = () => walkers.reset(...aboutPeople());
  // after a jump: the cars first, so that nobody is put down on one
  const resetAll = () => { moving.reset(...aboutTraffic()); resetPeople(); };
  const stepAll = dt => { moving.step(dt, ...aboutTraffic()); walkers.step(dt, ...aboutPeople()); };
  const drawCars = dt => {
    for (let i = 0; i < carMeshes.length; i++) {
      const car = vehicles.drawn(i);
      carMeshes[i].object.visible = vehicles.shown(car.kind);
      carMeshes[i].update(car, dt, vehicles.wheelAngle(car, dt));
    }
  };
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
  const projector = makeProjector(worldConfig);
  let parkedCars;
  try {
    parkedCars = parkedLayer({
      store, palette, cap: profile.parkedCars, tileCap: profile.parkedPerTile, own: () => vehicles.cars,
      areas: { noDrive: worldConfig.noDrive, plain: worldConfig.plainGround, keep: keepPoints(worldConfig, PLACES, projector) },
    });
  } catch (e) {
    console.warn(`parked cars are not available: ${e.message}`);
    parkedCars = noParked();
  }
  scene.add(parkedCars.object);
  const lamps = createStreetLamps({
    palette, makeMaterial: realistic?.avatarMaterial,
    ground: (x, z) => groundAt(x, z, store.heightAt(x, z) + 1, store.heightAt, store.surfacesNear(x, z)),
  });
  scene.add(lamps.object);
  // parked cars last: they read the walls, floors and road surfaces of the layers before them
  const streamer = new TileStreamer({
    store, scene, quality, layers: [terrainLayer(store), realistic ? realistic.ground : groundPaintLayer(texture => renderer.initTexture(texture)), buildings, trees, landmarks, roads, lamps.layer, parkedCars, trafficRoads],
    needs: realistic?.needs, onCentre: realistic?.onCentre,
    onTileReady: tileData => {
      realistic?.tileReady(tileData);
      // the ground, and the walls, under a walker may have changed; a car looks after itself
      if (!vehicles.active) { player.refit(); player.recover(); }
    },
    onTileFailed: (key, error) => {
      if (error && !booted && failStart(error)) return;
      if (performance.now() - lastFailToast < TOAST_QUIET_MS) return;
      lastFailToast = performance.now();
      toast("Part of the map couldn't load, so the ground there is simplified. Trying again soon.", 6000);
    },
  });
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
  const carMarks = []; // the cars the player is not in
  const drawMinimap = () => {
    const { x, z } = player.state;
    carMarks.length = 0;
    for (const car of vehicles.cars) if (car !== vehicles.active) carMarks.push(car);
    if (overviewPart && minimap.needs(x, z)) {
      const area = minimap.around(x, z);
      nearPicture = paintOverview(overviewPart(area), palette, profile.mapPx, area, nearPicture);
      minimap.setPicture(nearPicture, area);
    }
    minimap.draw(x, z, player.view.yaw, carMarks);
  };
  const isBlocked = arrivalBlocked(store);

  // Jump to a place. A second jump asked for while one is under way is ignored.
  const travel = place => {
    if (travelling) return travelling;
    const driven = vehicles.active?.kind; // that car is brought to the arrival
    // the name of a place to eat is read on the map screen only
    const failed = () => toast(`Couldn't load ${place.at ? 'that place' : place.name}. Try again in a moment.`, 6000);
    walkers.hold();
    moving.hold();
    const go = async () => {
      const parked = place.mine && vehicles.car(place.mine);
      // `at`: a place that says where to stand itself, such as one to eat at
      const [px, pz] = parked ? [parked.x, parked.z] : place.at ? [place.at.x, place.at.z] : projector.toWorld(place.lat, place.lon);
      await streamer.ensureNear(px, pz);
      let x, z, yaw;
      if (parked) {
        // beside the car, at its height, and facing it
        if (streamer.tileState(px, pz) === 'failed') return failed();
        vehicles.dismount();
        let y;
        ({ x, y, z, yaw } = vehicles.beside(place.mine));
        player.place(x, z, yaw, y);
      } else {
        // A landmark says where it is best seen from; every other place is worked out from the map.
        const spot = place.at || (place.landmark && landmarks.spawn(place.landmark, { aspect: camera.aspect })) || arrivalPoint(place, projector, isBlocked);
        ({ x, z, yaw } = standingSpot(store, spot)); // out of car lanes, from under decks, off kerbs
        // Without the tiles there are no walls to stand clear of, so the player stays put.
        if (streamer.tileState(px, pz) === 'failed' || streamer.tileState(x, z) === 'failed') return failed();
        vehicles.dismount();
        player.place(x, z, yaw);
        player.recover();
      }
      parkedCars.keepClear(player.state.x, player.state.z);
      dropHint(); // the pickup is no longer behind the player
      setFogBase(store.heightAt(x, z));
      player.setView(yaw, 0);
      if (driven && driven !== place.mine) vehicles.bring(driven, player.state.x, player.state.z, yaw);
      await realistic?.settled();
    };
    travelling = go().finally(() => {
      resetAll(); // behind the loading screen: they are there on arrival
      travelling = null;
      hideLoading();
      holdInput();
      updateHud();
      // An error panel keeps the keyboard.
      if (document.getElementById('error').hidden) canvas.focus({ preventScroll: true }); // again: a tap's late mouse events can take focus from the game
    });
    mapscreen.close();
    showLoading(`Going ${place.at ? 'there' : `to ${place.name}`}`);
    holdInput();
    updateHud();
    return travelling;
  };

  const mapscreen = createMapScreen({
    places: listedPlaces(PLACES, projector, store.worldBounds), projector, bounds: store.worldBounds, palette,
    mine: MY_PICKUP, showMine: () => vehicles.cars.length > 0,
    loadPhoto: file => store.fetchPhoto(file).then(bytes => createImageBitmap(new Blob([bytes], { type: 'image/webp' }))),
    smallPhoto: profileName === 'smooth', say: (message, ms) => toast(message, ms, true),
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

  // Not awaited: the game starts without the map picture or the far roads, and goes on without them if they cannot be had.
  // Each file is asked for once. The road graph says how wide a far road is and how high its bridges are.
  const overviewP = store.fetchOverview();
  const roadsP = store.fetchRoads();
  roadsP.then(graphThere, e => { console.warn(`the road graph is not available: ${e.message}`); graphThere(null); });
  Promise.all([overviewP, roadsP.catch(() => null)])
    .then(([overview, graph]) => streamer.setRoads(overview, graph))
    .catch(e => console.warn(`the far roads are not available: ${e.message}`));
  overviewP.then(overview => {
    overviewPart = indexOverview(overview);
    drawMinimap();
    updateHud();
    mapscreen.setPainter((view, area) => {
      const town = view === 'town';
      // an area of a list may be kilometres across: its picture is kept to the town picture's smaller size
      const scale = town ? townScale(area, profile.townPx) : Math.min(profile.mapPx, townScale(area, PROFILES.smooth.townPx));
      return paintOverview(overviewPart(area), palette, scale, area, undefined, { town });
    });
  }).catch(e => console.warn(`the map picture is not available: ${e.message}`));
  // Filled at once only while nobody is looking; a graph that comes later fills the walks as they go.
  walkers.load().then(() => { if (booted && !started) resetPeople(); });
  // As the people: one that comes while somebody is playing fills the streets by itself, out of view.
  moving.load().then(() => { if (booted && !started) resetAll(); });
  store.fetchFood()
    .then(food => mapscreen.setFood(food))
    .catch(e => console.warn(`the places to eat and the shops are not available: ${e.message}`));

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

  const camDeps = cameraDeps(store, player, () => vehicles.cars);
  const switchView = () => { setCameraButton(rig.mode); avatar.object.visible = rig.mode === 'third'; };
  // Every press of V or the button flips the view (even two on consecutive frames); a held debug flag flips it once.
  const switchViews = (presses, held) => {
    let flipped = false;
    for (let i = 0; i < presses; i++) { rig.press(); flipped = true; }
    if (rig.step(held)) flipped = true;
    if (flipped) switchView();
  };
  // `force`: with the shadows as they are at this moment, for pictures that are kept
  let carView = false; // the camera has a car's field of view
  // a short screen with the car's buttons on it, as a phone held sideways (the rule in index.html)
  const shortScreen = matchMedia('(max-height: 500px)');
  const short = () => shortScreen.matches && document.body.classList.contains('driving-touch');
  const render = (force = false) => {
    const car = vehicles.active;
    avatar.object.visible = !car && rig.mode === 'third'; // in first person the camera is inside the head
    avatar.update(player.state);
    if (car) {
      const p = vehicles.pose ?? vehicles.view(NO_LOOK, rig.mode, camera.aspect, 0, short());
      camera.position.set(p.x, p.y, p.z);
      camera.lookAt(p.px, p.py, p.pz);
      if (camera.fov !== p.fov) { camera.fov = p.fov; camera.updateProjectionMatrix(); }
      carView = true;
    } else {
      if (carView) { carView = false; resizeCamera(camera, innerWidth || 1280, innerHeight || 720); }
      updateCamera(camera, player.state, player.view, camDeps, rig.mode);
    }
    sky.update(camera.position);
    walkers.draw(camera);
    moving.draw(camera);
    parkedCars.update(player.state.x, player.state.z);
    lamps.update(camera.position.x, camera.position.z);
    trees.follow?.(player.state.x, player.state.z); // Classic's; the Realistic trees follow in realistic.frame
    if (realistic) {
      realistic.blob.object.visible = avatar.object.visible;
      realistic.frame(player.state, camera, streamer.busy(), force, car && rig.mode === 'third' ? car : null);
    }
    renderer.render(scene, camera);
  };
  // In a car the tiles are chosen round the place it will be in LEAD_S seconds.
  const streamAhead = () => {
    const { x, z } = player.state, car = vehicles.active;
    if (!car) return streamer.update(x, z);
    const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw); // forward; (-fz, fx) is to the right
    streamer.update(x, z, x + LEAD_S * (fx * car.u - fz * car.w), z + LEAD_S * (fz * car.u + fx * car.w));
  };
  const update = dt => {
    const s = player.state;
    if (!vehicles.active) streamer.update(s.x, s.z);
    const base = addTouch(input.read(dt), touch.read());
    if (base.openMap && started && mapAllowed()) mapscreen.toggle();
    const intent = mergeIntent(base, override);
    if (held()) { intent.moveX = 0; intent.moveZ = 0; intent.run = false; intent.lookYaw = 0; intent.lookPitch = 0; }
    // The ground under the player is still arriving: say so, and hold movement.
    const loading = !travelling && streamer.tileState(s.x, s.z) === 'loading'; // a jump has its own loading screen
    const hold = !document.getElementById('error').hidden ? 'error' : travelling ? 'travel' : mapscreen.isOpen() ? 'map' : loading ? 'loading' : null;
    const mode = vehicles.mode;
    switchViews(allowed(mode, hold).view ? base.toggleCount : 0, override && override.toggleCamera);
    vehicles.frame(intent, dt, hold);
    input.setDriving(!!vehicles.active);
    // no key that walked drives, and none that drove walks
    if (vehicles.mode !== mode) { intent.moveX = 0; intent.moveZ = 0; intent.run = false; }
    if (vehicles.active) dropHint(); // the pickup has been found
    const wants = intent.moveX !== 0 || intent.moveZ !== 0;
    if (loading) { intent.moveX = 0; intent.moveZ = 0; }
    const waiting = loading || vehicles.waiting;
    if (waiting !== holding) { holding = waiting; setAreaLoading(waiting); }
    if (vehicles.active) {
      streamAhead(); // the car has moved: the player with it
      vehicles.view(intent, rig.mode, camera.aspect, dt, short());
      atEdge = false;
    } else {
      player.update(intent, dt);
      const p = player.state, b = env.worldBounds;
      const edge = wants && (p.x <= b.minX || p.x >= b.maxX || p.z <= b.minZ || p.z >= b.maxZ);
      if (edge && !atEdge) toast('This is the edge of the map for now.');
      atEdge = edge;
    }
    updateFogBase(store.heightAt(player.state.x, player.state.z), dt);
    // after the player and the cars have moved; they stand still under the map and during a jump
    if (!held() && hold !== 'error') stepAll(dt);
    drawCars(dt);
    showCar(vehicles.prompt, vehicles.mph);
    touch.show(hold === 'error' ? null : vehicles.mode, vehicles.atCar); // the car's controls for fingers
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
      vehicles.frame(null, dt, 'unstarted'); // the cars come to stand as their ground arrives
      drawCars(dt);
      if (booted) stepAll(dt);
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
    parked: () => parkedCars.count(),
    signs: () => realistic?.signs() ?? [],
    lamps: () => ({ n: lamps.shown(), triangles: lamps.shownTriangles() }),
    landmarks: () => landmarks.list(),
    topAt: (x, z) => {
      const meshes = [];
      const material = realistic ? realistic.material : buildingMaterial();
      scene.traverse(o => { if (o.isMesh && o.material === material) meshes.push(o); });
      const hit = new THREE.Raycaster(new THREE.Vector3(x, 500, z), new THREE.Vector3(0, -1, 0)).intersectObjects(meshes, false)[0];
      return hit ? hit.point.y : null;
    },
    car: () => vehicles.info(),
    putCar: (kind, x, z, yaw, fromY) => vehicles.put(kind, x, z, yaw, fromY),
    enter: kind => vehicles.enter(kind),
    teleport: async (x, z) => {
      if (typeof x === 'string') {
        const place = PLACES.find(p => p.id === x);
        if (!place) throw new Error(`no place "${x}"`);
        return travel(place);
      }
      const b = env.worldBounds;
      x = Math.min(Math.max(x, b.minX), b.maxX); z = Math.min(Math.max(z, b.minZ), b.maxZ);
      moving.hold();
      await streamer.ensureNear(x, z);
      vehicles.dismount();
      dropHint();
      player.place(x, z);
      player.recover();
      parkedCars.keepClear(player.state.x, player.state.z);
      setFogBase(store.heightAt(x, z));
      resetAll();
    },
    people: () => walkers.info(),
    setPeople: async on => {
      await walkers.setOn(!!on);
      if (on) resetPeople();
    },
    traffic: () => moving.info(),
    classChange: () => walkers.classChange(),
    setTraffic: async on => {
      await moving.setOn(!!on);
      if (on) moving.reset(...aboutTraffic());
    },
    state: () => ({ ...player.state, viewYaw: player.view.yaw, viewPitch: player.view.pitch, fov: camera.fov, mode: rig.mode, avatarVisible: avatar.object.visible, camera: camera.position.toArray(), swing: avatar.swing() }),
    setIdleLimit: ms => { store.idleLimitMs = ms; },
    setDrawing: on => { drawing = on; },
    setIntent: partial => { override = partial ? { ...override, ...partial } : null; },
    look: (yaw, pitch) => player.setView(yaw, pitch),
    choice: () => ({ style: choice.style, quality: choice.quality, profile: profileName }),
    // draw false: many short runs of a driven test cost no frames
    step: (n, draw = true) => {
      paused = true;
      try {
        for (let i = 0; i < n; i++) update(FIXED_DT);
        if (draw) render(true); // once, after the last update
      } finally { paused = false; last = performance.now(); }
    },
  });

  const hint = () => {
    const text = vehicles.hint();
    if (text) toast(text, HINT_MS);
  };
  let notice = null; // what there is to say about the look this start has
  onStart(byTouch => {
    started = true;
    updateHud();
    input.enable({ lock: !byTouch });
    // after the word about the look, when there is one to read
    if (notice) hintTimer = setTimeout(hint, 8000); else hint();
  });
  setFogBase(store.heightAt(player.state.x, player.state.z));
  setProgress(0.6, 'Building the ground');
  await streamer.ensureNear(player.state.x, player.state.z); // the animation loop builds the tiles
  // The start, now that its roads are here: on top of them, and not in a car lane or against a kerb.
  const first = standingSpot(store, { x: player.state.x, z: player.state.z, yaw: faceYaw });
  player.place(first.x, first.z);
  parkedCars.keepClear(first.x, first.z);
  await realistic?.settled();
  vehicles.frame(null, 0, 'unstarted');
  drawCars(0);
  resetAll(); // if their files are here by now
  render(true);
  hideLoading();
  booted = true;
  updateHud();
  start.ready();
  notice = materialsFailed ? 'The materials could not be loaded, so this is the Classic look.' : start.message(autoProfile, choice.quality);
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
