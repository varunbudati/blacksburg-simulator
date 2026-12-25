// walkers.js: the people in the game: fetches the graph of the walks, gives the crowd what it asks of the world, steps and
// draws it, and makes its walkers solid to the one on foot. The crowd is shared/crowd.js; this is its owner. No DOM.
import * as THREE from 'three';
import { createCrowd } from './shared/crowd.js';
import { decodeWalk } from './shared/walk-graph.js';
import { resolveCircle, segmentHit } from './shared/collide.js';
import { groundAt } from './shared/move.js';
import { tileKey, TILE_SIZE } from './shared/tilegrid.js';
import { createPeople } from './world/people.js';

const DRIVEN = new Set(['road', 'junction', 'deck']); // as in drive-env.js
// m round a point that the crowd is told of trunks: it asks at the middle and both ends of an edge of at most 100 m
const TRUNKS_REACH = 32;
const SEED = 27;

// Circles along a parked car, close enough that nobody slips in between two at its side.
function carCircles({ x, z, yaw, halfLength, halfWidth }, out) {
  const span = Math.max(0, halfLength - halfWidth), n = Math.max(1, Math.ceil((2 * span) / (0.8 * halfWidth)));
  for (let i = 0; i <= n; i++) {
    const a = -span + (2 * span * i) / n;
    out.push(x + Math.sin(yaw) * a, z - Math.cos(yaw) * a, halfWidth);
  }
}

function crowdEnv(store, tileSize) {
  const circles = [], parked = [], keys = new Map();
  return {
    ready(x, z) {
      // asked for every walker every step: a tile's key is made once
      const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize), at = tx * 100000 + tz;
      let key = keys.get(at);
      if (key === undefined) keys.set(at, (key = tileKey(tx, tz)));
      return !store.has(key) || !!store.tile(key)?.ready;
    },
    ground: (x, z, y) => groundAt(x, z, y, store.heightAt, store.surfacesNear(x, z)),
    walls: (x, z, y) => store.wallsNear(x, z, y),
    trunks(x, z) {
      circles.length = parked.length = 0;
      store.trunksWithin(x, z, TRUNKS_REACH, circles);
      for (const car of store.parkedWithin(x, z, TRUNKS_REACH, parked)) carCircles(car, circles);
      return circles;
    },
    surfaces: (x, z) => store.surfacesNear(x, z),
    road: (x, z, y) => DRIVEN.has(store.roadAt(x, z, y + 1)?.kind),
  };
}

// cap, near, mid: quality.js. makeMaterial and makeSpot(capacity): the Realistic look's; without them, Classic's.
// on false (?people=0): nothing is asked for until setOn(true). shape: see createPeople. signal(): world.signal for the
// crowd (the walk lights, traffic.js), or null where there are none and walkers look for cars.
export function createWalkers({ store, cap, near, mid, palette, scene, makeMaterial, makeSpot, on = true, warn = console.warn, shape, signal = () => null, tileSize = TILE_SIZE }) {
  const env = crowdEnv(store, tileSize);
  const world = { player: { x: 0, y: 0, z: 0, vx: 0, vz: 0, onFoot: true }, cars: [], view: { x: 0, z: 0, dx: 0, dz: -1, cosHalf: 0.5 }, env };
  const dir = new THREE.Vector3();
  let crowd = null, people = null, loading = null, held = false, ms = 0;

  const about = (player, onFoot, cars, camera) => {
    const p = world.player, view = world.view;
    p.x = player.x; p.y = player.y; p.z = player.z; p.vx = player.vx; p.vz = player.vz; p.onFoot = onFoot;
    world.cars = cars;
    world.signal = signal();
    view.x = camera.position.x; view.z = camera.position.z;
    camera.getWorldDirection(dir);
    const flat = Math.hypot(dir.x, dir.z);
    if (flat > 1e-3) { view.dx = dir.x / flat; view.dz = dir.z / flat; }
    view.cosHalf = Math.cos(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect));
    return world;
  };

  // The graph, once; a failed one is said once and not asked for again.
  const load = () => {
    if (!on) return Promise.resolve();
    loading ??= store.fetchWalk().then((json) => {
      crowd = createCrowd(decodeWalk(json), { cap, seed: SEED, classes: true });
      people = createPeople({ crowd, palette, makeMaterial, spot: makeSpot?.(cap), near, mid, shape });
      if (on) scene.add(people.object);
    }).catch((e) => warn(`people are not available: ${e.message}`));
    return loading;
  };

  return {
    env,
    load,
    // the crowd that is there to be seen and driven round, or null
    crowd: () => (on && !held ? crowd : null),
    // starts a class change now, as one does every few minutes by itself
    classChange() { if (on && !held) crowd?.classChange(); },
    // a jump is under way: those of the place left are not stepped, and hold nothing back, until the next reset
    hold() { held = true; },
    reset(player, onFoot, cars, camera) {
      held = false;
      if (on && crowd) crowd.reset(about(player, onFoot, cars, camera));
    },
    step(dt, player, onFoot, cars, camera) {
      if (!on || held || !crowd) return;
      const t0 = performance.now();
      crowd.step(dt, about(player, onFoot, cars, camera));
      ms += (performance.now() - t0 - ms) * 0.05;
    },
    // Where a walker on foot of radius r at (x, z), on the way from (fromX, fromZ), is put by the people there. Walls win:
    // a push that would take it through one is not made, and what resolves walls runs after this.
    push(x, z, r, y, fromX, fromZ) {
      if (!on || held || !crowd) return [x, z];
      const circles = crowd.circles(x, z, y);
      if (!circles.length) return [x, z];
      const [px, pz] = resolveCircle(x, z, r, [], [circles]);
      if ((px !== x || pz !== z) && segmentHit(fromX, fromZ, px, pz, store.wallsNear(x, z, y)) !== null) return [x, z];
      return [px, pz];
    },
    draw(camera) {
      if (on && people) people.update(camera);
    },
    // Resolves when the graph is there, or cannot be had; the caller then resets.
    setOn(value) {
      on = value;
      if (people) { if (on) scene.add(people.object); else scene.remove(people.object); }
      return load();
    },
    // for window.__sim: ms is the crowd's time a frame, a running mean
    info() {
      const n = on && crowd ? crowd.count : 0;
      return {
        on, count: n, target: n ? crowd.target : 0, ms: n ? +ms.toFixed(3) : 0,
        list: Array.from({ length: n }, (_, i) => ({ x: crowd.x[i], y: crowd.y[i], z: crowd.z[i], yaw: crowd.yaw[i], v: crowd.v[i], state: crowd.state[i], edge: crowd.edge[i] })),
      };
    },
  };
}
