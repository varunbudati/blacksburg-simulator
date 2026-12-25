// traffic.js: the cars that drive the town, in the game: fetches their files, keeps their lanes in step with the tiles,
// tells the simulation (shared/traffic.js) who is about, steps and draws it, and makes its cars solid to the one on foot.
// Its owner, as walkers.js is of the people. No DOM.
import * as THREE from 'three';
import { createRoads } from './shared/lanes.js';
import { createJunctions } from './shared/junction.js';
import { createTraffic } from './shared/traffic.js';
import { PEOPLE } from './shared/crowd.js';
import { STATE } from './shared/people-look.js';
import { CARS } from './shared/drive.js';
import { segmentHit } from './shared/collide.js';
import { outOfBox } from './shared/car-walls.js';
import { buildTrafficMesh } from './world/traffic-mesh.js';

const SEED = 28;
const YOU = 0.35; // m, your radius on foot: under 0.5 the simulation takes a thing for a person
const HEIGHT = 2.5; // m: a car further above or below is another road's
const CORNER = { r: 0.5, in: 0.35 }; // m: a circle in each corner of an own car, its middle this far in

// layer: world/traffic-layer.js, one of the streamer's. graph() resolves to roads.graph.json, or null where it cannot be
// had (and that has been said). people() gives the crowd, or null. cap, radius: quality.js. makeMaterial: the Realistic
// look's; without it, Classic's. on false (?traffic=0): nothing is asked for until setOn(true).
export function createMoving({ store, layer, graph, cap, radius, palette, scene, makeMaterial, people = () => null, on = true, warn = console.warn }) {
  const obstacles = [], waiting = [], near = [];
  const world = {
    px: 0, pz: 0, viewYaw: 0, halfFov: 0.6, obstacles, waiting, nWaiting: 0,
    person: (pose) => people()?.nearCar(pose) ?? false,
  };
  const dir = new THREE.Vector3();
  let traffic = null, mesh = null, loading = null, held = false, ms = 0;

  const clearOfCars = (x, z, r, y) => traffic.cars.every((car) => !car.on || Math.abs(car.y - y) > HEIGHT
    || !outOfBox(x, z, r, car.x, car.z, car.yaw, car.length / 2, car.width / 2));

  // what there is to see and to reckon with, or null
  const there = () => (on && !held ? traffic : null);

  const about = (player, onFoot, cars, camera) => {
    world.px = player.x; world.pz = player.z;
    camera.getWorldDirection(dir);
    if (Math.hypot(dir.x, dir.z) > 1e-3) world.viewYaw = Math.atan2(dir.x, -dir.z);
    world.halfFov = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    obstacles.length = 0;
    if (onFoot) obstacles.push(player.x, player.y, player.z, YOU, player.vx, player.vz);
    for (const car of cars) {
      const { radius: r, offsets } = CARS[car.kind], fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
      const vx = fx * car.u - fz * car.w, vz = fz * car.u + fx * car.w;
      for (const at of offsets) obstacles.push(car.x + fx * at, car.gy ?? car.y, car.z + fz * at, r, vx, vz);
      // its corners stick out past those, and one that stands askew beside a lane is driven into
      const { length, width } = CARS[car.kind];
      for (let i = 0; i < 4; i++) {
        const a = (i & 1 ? -1 : 1) * (length / 2 - CORNER.in), b = (i & 2 ? -1 : 1) * (width / 2 - CORNER.in);
        obstacles.push(car.x + fx * a - fz * b, car.gy ?? car.y, car.z + fz * a + fx * b, CORNER.r, vx, vz);
      }
    }
    const crowd = people();
    for (let i = 0; i < (crowd?.count ?? 0); i++) {
      // only one on a crossing is going where they are heading: nobody brakes for one about to stop at a kerb
      const over = crowd.state[i] === STATE.cross || crowd.state[i] === STATE.back;
      obstacles.push(crowd.x[i], crowd.y[i], crowd.z[i], PEOPLE.body,
        over ? (crowd.x[i] - crowd.px[i]) / PEOPLE.step : 0, over ? (crowd.z[i] - crowd.pz[i]) / PEOPLE.step : 0);
    }
    world.nWaiting = crowd ? crowd.waiting(waiting) : 0;
    return world;
  };

  // The two files, once; a failed one is said once and not asked for again.
  const load = () => {
    if (!on) return Promise.resolve();
    loading ??= Promise.all([graph(), store.fetchTraffic()]).then(([g, json]) => {
      if (!g) return;
      const roads = createRoads(g, json);
      traffic = createTraffic({ roads, junctions: createJunctions(json), graph: g, traffic: json, seed: SEED, cap, radius });
      mesh = buildTrafficMesh(palette, makeMaterial, cap);
      layer.watch(
        (key, { edges, polys }) => roads.addPieces(key, edges, polys),
        (key) => { roads.dropPieces(key); traffic.dropTile(key); },
      );
      if (on) scene.add(mesh.object);
    }).catch((e) => warn(`traffic is not available: ${e.message}`));
    return loading;
  };

  return {
    world,
    load,
    // for the player's car: its circles() and occupied(), or null (off, not here yet, or a jump is under way)
    cars: there,
    // a jump is under way: those of the place left are not stepped, and hold nothing back, until the next reset
    hold() { held = true; },
    // All gone, and the streets filled round the player, clear of there and of both own cars. It can take half a second:
    // for behind the loading screen.
    reset(player, onFoot, cars, camera) {
      held = false;
      if (!there()) return;
      traffic.step(0, about(player, onFoot, cars, camera)); // no time passes: it is told who is about now
      traffic.reset(player.x, player.z, cars.flatMap((car) => [car.x, car.z]));
    },
    step(dt, player, onFoot, cars, camera) {
      if (!there()) return;
      traffic.step(dt, about(player, onFoot, cars, camera));
      ms += (traffic.lastMs - ms) * 0.05;
    },
    // what the people are told: the own cars, and with them those of the traffic near the player
    among(own) {
      if (!there()) return own;
      near.length = 0;
      near.push(...own);
      return traffic.forCrowd(near);
    },
    // Where a walker on foot of radius r at (x, z), on the way from (fromX, fromZ), is put by the cars there, each as
    // solid as its outline, as a parked one is. Walls win: a push that would take it through one is not made, and what
    // resolves walls runs after this.
    push(x, z, r, y, fromX, fromZ) {
      if (!there()) return [x, z];
      let px = x, pz = z;
      for (const car of traffic.cars) {
        if (!car.on || Math.abs(car.y - y) > HEIGHT) continue;
        const out = outOfBox(px, pz, r, car.x, car.z, car.yaw, car.length / 2, car.width / 2);
        if (out) [px, pz] = out;
      }
      // not made: back where they came from, if that is clear of every car
      if ((px !== x || pz !== z) && segmentHit(fromX, fromZ, px, pz, store.wallsNear(x, z, y)) !== null) {
        return clearOfCars(fromX, fromZ, r, y) ? [fromX, fromZ] : [x, z];
      }
      return [px, pz];
    },
    draw() {
      if (on && traffic) for (let i = 0; i < traffic.cars.length; i++) mesh.set(i, traffic.cars[i]);
    },
    // Resolves when the files are there, or cannot be had; the caller then resets.
    setOn(value) {
      on = value;
      if (mesh) { if (on) scene.add(mesh.object); else scene.remove(mesh.object); }
      return load();
    },
    // for window.__sim: ms is the simulation's time a frame, a running mean; waiting: how many cars stand
    info() {
      const cars = on && traffic ? traffic.cars.filter((c) => c.on) : [];
      return {
        on, n: cars.length, ms: cars.length ? +ms.toFixed(3) : 0,
        cars: cars.map((c) => [c.x, c.z, c.v, c.shape, c.yaw]), waiting: cars.filter((c) => c.v < 0.1).length,
      };
    },
  };
}
