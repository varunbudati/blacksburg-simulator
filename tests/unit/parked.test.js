// The layer that draws the parked cars, and their solids in the store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { parkedLayer, parkedShape, parkedSolids } from '../../src/world/parked.js';
import { createVehicles } from '../../src/vehicles.js';
import { CARS } from '../../src/shared/drive.js';
import { MOVE } from '../../src/shared/move.js';
import { cameraPose } from '../../src/player/camera.js';
import { cameraDeps } from '../../src/player/camera-deps.js';
import { createDriveCamera, driveDeps } from '../../src/player/drive-camera.js';
import { KINDS, PARKED } from '../../src/shared/parking.js';
import { makeStore } from '../../src/world/store.js';
import { push } from '../../src/shared/car-walls.js';
import { resolveCircle } from '../../src/shared/collide.js';
import { palette } from '../../src/world/look.js';

const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: -1, tx1: 1, tz1: 1 }, bakedAt: 'test' };
// flat, or rising `rise` metres for each metre south
function world(rise = 0) {
  const n = 49, h = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = Math.round((-256 + j * 16) * rise * 100);
  return makeStore(manifest, { meta: { nx: n, nz: n, x0: -256, z0: -256, farStep: 16 }, arrays: { h } });
}
function add(store, tx, tz, { lot, records = [], rise = 0 } = {}) {
  const heights = new Int16Array(65 * 65);
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) heights[j * 65 + i] = Math.round((tz * 256 + j * 4) * rise * 100);
  const a = lot ? [{ k: 'parking', r: [[lot[0], lot[1], lot[2], lot[1], lot[2], lot[3], lot[0], lot[3]].map((v) => v * 10)] }] : [];
  const data = { key: `${tx}_${tz}`, tx, tz, heights, json: { a, p: [], t: [] }, walls: new Float32Array(0), records, ready: true };
  store.addTile(data.key, data);
  return data;
}
// what the streamer does with a layer
function build(layer, scene, data) {
  const work = layer.pieces(data);
  let step = work.next();
  while (!step.done) step = work.next();
  const tileGroup = new THREE.Group();
  tileGroup.add(step.value);
  scene.add(tileGroup);
  return step.value;
}
const areas = { noDrive: [], plain: [], keep: [] };
const shown = (layer) => layer.object.children.filter((m) => m.name !== 'shade').reduce((n, m) => n + m.count, 0);
const matrixOf = (mesh, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m; };

test('each shape is about 300 triangles, stands on its wheels within its size, and has paint to colour', () => {
  for (const kind of KINDS) {
    const g = parkedShape(kind, palette), { length, width, height } = PARKED[kind];
    const tris = g.attributes.position.count / 3;
    assert.ok(tris > 150 && tris <= 360, `${kind}: ${tris}`);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    assert.ok(Math.abs(min.y) < 0.02, `${kind} stands at ${min.y}`);
    assert.ok(max.y <= height + 0.01 && max.y > height - 0.1, `${kind} is ${max.y} high`);
    assert.ok(max.z - min.z <= length + 0.01 && max.z - min.z > length - 0.2);
    assert.ok(max.x - min.x <= width + 0.3, `${kind} is ${max.x - min.x} wide with its mirrors`);
    const tint = g.attributes.aTint.array;
    assert.ok(tint.includes(1) && tint.includes(0));
  }
});

test('the cars of the tiles that are shown are drawn, in as many calls as there are shapes, and no more than the cap', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette, cap: 60, tileCap: 40 });
  scene.add(layer.object);
  const a = add(store, 0, 0, { lot: [10, 10, 240, 240] }), b = add(store, -1, 0, { lot: [10, 10, 240, 240] });
  build(layer, scene, a);
  build(layer, scene, b);
  layer.update(5, 100);
  assert.equal(layer.object.children.length, KINDS.length + 1, 'one mesh a shape, and one for the shade');
  assert.equal(shown(layer), 60);
  assert.equal(layer.object.children.find((m) => m.name === 'shade').count, 60);
  assert.equal(layer.count(), 60);
});

test('dispose frees them', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  const data = add(store, 0, 0, { lot: [10, 10, 240, 240] });
  const group = build(layer, scene, data);
  layer.update(100, 100);
  assert.ok(shown(layer) > 50);
  group.parent.removeFromParent();
  layer.dispose(group);
  store.removeTile(data.key);
  layer.update(100, 100);
  assert.equal(shown(layer), 0);
});

test('on a slope a car leans with the ground', () => {
  const store = world(0.08), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  build(layer, scene, add(store, 0, 0, { lot: [20, 20, 80, 60], rise: 0.08 }));
  layer.update(50, 40);
  let checked = 0;
  for (const mesh of layer.object.children) {
    if (mesh.name === 'shade') continue;
    for (let i = 0; i < mesh.count; i++) {
      const m = matrixOf(mesh, i), l = PARKED[mesh.name].wheelbase / 2;
      for (const z of [-l, l]) { // under both axles
        const p = new THREE.Vector3(0, 0, z).applyMatrix4(m);
        assert.ok(Math.abs(p.y - store.heightAt(p.x, p.z)) < 0.05, `${p.y} over ${store.heightAt(p.x, p.z)}`);
      }
      checked++;
    }
  }
  assert.ok(checked > 10);
});

test('cars go when a building of the next tile turns out to stand on them', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  const data = add(store, 0, 0, { lot: [200, 20, 250, 80] });
  build(layer, scene, data);
  layer.update(220, 50);
  const before = shown(layer);
  add(store, 1, 0, { records: [{ rings: [[190, 0, 280, 0, 280, 100, 190, 100]], gaps: [] }] });
  layer.update(220, 50);
  assert.ok(before > 0);
  assert.equal(shown(layer), 0);
  assert.equal(data.parked.length, 0);
});

test('the cars of a tile are solid from when they are built, and over the edge into the next tile', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  const data = add(store, 0, 0, { lot: [20, 20, 80, 60] });
  const empty = store.solidsNear(50, 40, 0);
  build(layer, scene, data);
  assert.ok(data.parked.length > 0);
  assert.notEqual(store.solidsNear(50, 40, 0), empty, 'the grid is made again when the cars arrive');
  data.parked = parkedSolids([{ x: 255, z: 100, yaw: Math.PI / 2, kind: 0, y: 0 }]);
  assert.equal(store.parkedNear(257.3, 100).length, 1);
});

test('a shape has no open side: seen from the front, the back, either side or above, a face is met where the car begins', () => {
  for (const kind of KINDS) {
    const { length, width, height } = PARKED[kind];
    const mesh = new THREE.Mesh(parkedShape(kind, palette), new THREE.MeshBasicMaterial()); // front faces only, as drawn
    const hit = (from, to) => new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to)).intersectObject(mesh)[0]?.point;
    for (const x of [-0.2, 0.2]) {
      assert.ok(hit([x, 0.6, -10], [0, 0, 1])?.z < -length / 2 + 0.15, `${kind}: front`);
      assert.ok(hit([x, 0.75, 10], [0, 0, -1])?.z > length / 2 - 0.2, `${kind}: back`);
      // the bonnet, from above, a little behind the nose
      assert.ok(hit([x, 10, -length / 2 + 0.45], [0, -1, 0])?.y > 0.7, `${kind}: bonnet`);
      assert.ok(hit([x, 10, 0.3], [0, -1, 0])?.y > height - 0.08, `${kind}: roof`);
    }
    for (const s of [-1, 1]) assert.ok(Math.abs(hit([s * 10, 0.75, 0.1], [-s, 0, 0])?.x - (s * width) / 2) < 0.12, `${kind}: side`);
  }
});

// ---- solid along the whole of its outline ------------------------------------------------------------------------------

// The layer's solids for the given cars alone, set down on flat ground.
function carsAt(store, cars) {
  const data = add(store, 0, 0);
  data.parked = parkedSolids(cars.map((c) => ({ y: 0, yaw: 0, ...c })));
  return data;
}
// how far (x, z) is from the outline of a car
function clearance({ x: cx, z: cz, yaw = 0, kind }, x, z) {
  const { length, width } = PARKED[KINDS[kind]], fx = Math.sin(yaw), fz = -Math.cos(yaw), dx = x - cx, dz = z - cz;
  return Math.hypot(Math.max(Math.abs(dx * fx + dz * fz) - length / 2, 0), Math.max(Math.abs(dz * fx - dx * fz) - width / 2, 0));
}
function walker(store) {
  const config = { cars: [], noDrive: [[900, 900, 901, 900, 901, 901]], plainGround: [] };
  const vehicles = createVehicles({ store, config, player: {} });
  return (x, z, fromX, fromZ) => vehicles.resolve(x, z, MOVE.RADIUS, 0, fromX, fromZ);
}
// walks from a towards b in 5 cm steps, as far as the world lets him
function walk(resolve, [x, z], [bx, bz], seen = () => {}) {
  const n = Math.ceil(Math.hypot(bx - x, bz - z) / 0.05), dx = (bx - x) / n, dz = (bz - z) / n;
  for (let i = 0; i < n; i++) { [x, z] = resolve(x + dx, z + dz, x, z); seen(x, z); }
  return [x, z];
}
// ways into a car: across the middle, near each end, and at angles, as [along, across] of the car
const WAYS = (length) => [
  [[0, 4], [0, -4]], [[0, -4], [0, 4]],
  [[length / 2 - 0.2, 4], [length / 2 - 0.2, -4]], [[-length / 2 + 0.2, -4], [-length / 2 + 0.2, 4]],
  [[length, 0], [-length, 0]], [[-length, 0.4], [length, 0.4]],
  [[3, 4], [-3, -4]], [[-3, 4], [1, -4]], [[0.5, -4], [-0.5, 4]],
];
const inCarFrame = (car, [u, v]) => {
  const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  return [car.x + fx * u - fz * v, car.z + fz * u + fx * v];
};

test('every shape is solid to a walker along its whole outline: across the middle, at the ends and at an angle', () => {
  for (let kind = 0; kind < KINDS.length; kind++) {
    for (const yaw of [0, 0.7]) {
      const store = world(), car = { x: 100, z: 100, yaw, kind };
      carsAt(store, [car]);
      const resolve = walker(store);
      for (const [from, to] of WAYS(PARKED[KINDS[kind]].length)) {
        let least = Infinity;
        walk(resolve, inCarFrame(car, from), inCarFrame(car, to), (x, z) => { least = Math.min(least, clearance(car, x, z)); });
        assert.ok(least > MOVE.RADIUS - 0.03, `${KINDS[kind]} ${from} to ${to}: came within ${least.toFixed(2)} m`);
      }
    }
  }
});

test('every shape is solid to a driven car along its whole outline', () => {
  for (let kind = 0; kind < KINDS.length; kind++) {
    const store = world(), car = { x: 100, z: 100, yaw: 0.4, kind };
    carsAt(store, [car]);
    const grid = store.solidsNear(100, 100, 0), r = CARS.small.radius;
    for (const [from, to] of WAYS(PARKED[KINDS[kind]].length)) {
      let [x, z] = inCarFrame(car, from);
      const [bx, bz] = inCarFrame(car, to), n = Math.ceil(Math.hypot(bx - x, bz - z) / 0.2), dx = (bx - x) / n, dz = (bz - z) / n;
      for (let i = 0; i < n; i++) {
        [x, z] = push(grid, x + dx, z + dz, r);
        assert.ok(clearance(car, x, z) > r - 0.02, `${KINDS[kind]} ${from} to ${to}: came within ${clearance(car, x, z).toFixed(2)} m`);
      }
    }
  }
});

test('no walker is caught between two parked cars, or between a car and a wall: he can always go back', () => {
  let n = 0;
  const roll = () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; };
  // two cars side by side, nose to tail and askew, and one beside a wall, with gaps narrower and wider than a walker
  for (const gap of [0.2, 0.45, 0.65, 0.72, 0.9]) {
    const cases = [
      { cars: [{ x: 100, z: 100, kind: 2 }, { x: 102 + gap, z: 100, kind: 2 }] },
      { cars: [{ x: 100, z: 100, kind: 3 }, { x: 100, z: 100 + PARKED.van.length + gap, kind: 3 }] },
      { cars: [{ x: 100, z: 100, kind: 0 }, { x: 101.8 + gap + 0.5, z: 101, yaw: 0.25, kind: 0 }] },
      { cars: [{ x: 100, z: 100, kind: 1 }], wall: 100 + 0.92 + gap },
    ];
    for (const { cars, wall } of cases) {
      const store = world(), data = carsAt(store, cars);
      if (wall) data.walls = Float32Array.of(wall, 90, wall, 110);
      const resolve = walker(store);
      for (let go = 0; go < 60; go++) {
        let at = [100 + gap + 1, 96];
        at = resolve(...at, ...at);
        const trail = [at];
        // a restless walk into the gap and about in it
        const aim = [97 + 8 * roll(), 97 + 8 * roll()];
        for (const to of [[101 + gap / 2, 98], [101 + gap / 2, 100 + 4 * roll()], aim]) at = walk(resolve, at, to, (x, z) => trail.push([x, z]));
        for (const [x, z] of trail) for (const car of cars) assert.ok(clearance(car, x, z) > MOVE.RADIUS - 0.04, `gap ${gap}: in a car`);
        // back along his own steps
        for (let i = trail.length - 2; i >= 0; i--) {
          at = resolve(...trail[i], ...at);
          assert.ok(Math.hypot(at[0] - trail[i][0], at[1] - trail[i][1]) < 0.05, `gap ${gap}: held at ${at} on the way back`);
        }
      }
    }
  }
});

// ---- wheels, the player's own places, the camera -------------------------------------------------------------------------

test('a car stands with every wheel within 5 cm of the ground, or not at all', () => {
  // ground that twists: flat along each axis, warped across the two
  const nx = 49, h = new Int16Array(nx * nx), store = makeStore(manifest, { meta: { nx, nz: nx, x0: -256, z0: -256, farStep: 16 }, arrays: { h } });
  const data = add(store, 0, 0, { lot: [20, 20, 120, 80] });
  for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) data.heights[j * 65 + i] = Math.round(((i * 4 - 70) * (j * 4 - 50) * 0.02 + Math.sin(i * 2.1) * 0.06) * 100);
  const scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  build(layer, scene, data);
  layer.update(70, 50);
  let checked = 0;
  for (const mesh of layer.object.children) {
    if (mesh.name === 'shade') continue;
    const { width, wheelbase } = PARKED[mesh.name];
    for (let i = 0; i < mesh.count; i++, checked++) {
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        const p = new THREE.Vector3(x * (width / 2 - 0.1), 0, (z * wheelbase) / 2).applyMatrix4(matrixOf(mesh, i));
        const off = p.y - store.heightAt(p.x, p.z);
        assert.ok(Math.abs(off) <= 0.05, `a wheel ${off.toFixed(3)} m off`);
      }
    }
  }
  assert.ok(checked > 0);
});

const centres = (layer) => {
  const out = [];
  for (const mesh of layer.object.children) {
    if (mesh.name === 'shade') continue;
    for (let i = 0; i < mesh.count; i++) {
      const m = matrixOf(mesh, i), p = new THREE.Vector3().setFromMatrixPosition(m), f = new THREE.Vector3(0, 0, -1).transformDirection(m);
      out.push({ x: p.x, z: p.z, yaw: Math.atan2(f.x, -f.z), kind: KINDS.indexOf(mesh.name) });
    }
  }
  return out;
};

test('no car stays within 4 m of where the player arrives, told before or after its tile is built', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette, cap: 500 });
  const data = add(store, 0, 0, { lot: [20, 20, 120, 80] });
  layer.keepClear(40, 30);
  build(layer, scene, data);
  layer.update(70, 50);
  const before = centres(layer);
  assert.ok(before.every((c) => clearance(c, 40, 30) >= 4));
  assert.ok(before.some((c) => clearance(c, 80, 50) < 4));
  layer.keepClear(80, 50);
  layer.update(70, 50);
  const after = centres(layer);
  assert.ok(after.length < before.length);
  assert.ok(after.every((c) => clearance(c, 80, 50) >= 4));
  assert.equal(store.parkedNear(80, 50).filter((c) => clearance({ ...c, kind: 0 }, 80, 50) < 1).length, 0, 'nor solid');
});

test('a car the player leaves in a bay has no parked car on it when the tile comes back', () => {
  const store = world(), scene = new THREE.Scene(), own = [];
  const layer = parkedLayer({ store, areas, palette, cap: 500, own: () => own });
  const lot = { lot: [20, 20, 120, 80] };
  const first = build(layer, scene, add(store, 0, 0, lot));
  layer.update(70, 50);
  const taken = centres(layer)[5];
  layer.dispose(first);
  first.parent.removeFromParent();
  store.removeTile('0_0');
  own.push({ kind: 'pickup', x: taken.x + 0.3, z: taken.z, yaw: taken.yaw });
  build(layer, scene, add(store, 0, 0, lot));
  layer.update(70, 50);
  const after = centres(layer);
  assert.ok(after.length > 5);
  const { length, width } = CARS.pickup;
  for (const c of after) {
    for (let u = -length / 2; u <= length / 2; u += 0.25) for (let v = -width / 2; v <= width / 2; v += 0.25) {
      const [x, z] = inCarFrame(own[0], [u, v]);
      assert.ok(clearance(c, x, z) > 0.1, `a parked car at ${c.x} ${c.z} in the pickup`);
    }
  }
});

test('neither the walking nor the chase camera is left inside a parked car', () => {
  const store = world(), car = { x: 100, z: 100, yaw: Math.PI / 2, kind: 3 };
  carsAt(store, [car]);
  const top = PARKED.van.height;
  // the walker just north of the van looks north: the boom would end inside it, at head height
  const low = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };
  cameraPose(low, { x: 100, y: 0, z: 97 }, { yaw: 0, pitch: 0 }, cameraDeps(store, { state: { x: 100, y: 0, z: 97 } }));
  assert.ok(low.z > 98 && clearance(car, low.x, low.z) > 0.25, `camera at z ${low.z}, y ${low.y}`);
  // the small car just north of it, with the view tipped up, which brings the camera down
  const own = { kind: 'small', x: 100, y: 0, z: 100 - CARS.small.chase.back, yaw: 0, u: 0, w: 0, steer: 0, pitch: 0, roll: 0 };
  const camera = createDriveCamera(), pose = {}, deps = driveDeps(store, own);
  for (let i = 0; i < 60; i++) camera.update(pose, own, { lookYaw: 0, lookPitch: i ? 0 : 0.4 }, deps, { mode: 'third', aspect: 1.6, dt: 1 / 60 });
  assert.ok(clearance(car, pose.x, pose.z) > 0.3 || pose.y >= top + 0.25, `chase camera at ${pose.x} ${pose.y} ${pose.z}`);
});

test('a car goes when a road of the next tile, reaching over the edge, turns out to lie under one wheel', () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  const data = add(store, 0, 0, { lot: [200, 20, 250, 80] });
  build(layer, scene, data);
  layer.update(220, 50);
  const before = shown(layer), east = add(store, 1, 0);
  // a kerb 8 cm high over the eastern part of the lot
  east.roadSurface = { heightAt: (x) => (x > 235 ? 0.08 : null) };
  layer.update(220, 50);
  assert.ok(shown(layer) < before, `${shown(layer)} of ${before}`);
});

test('no car stands where the ground rises more than 25 cm into its body, though all four wheels are on it', () => {
  const store = world(), data = add(store, 0, 0, { lot: [20, 20, 120, 80] });
  const made = (ground) => {
    data.roadSurface = ground && { heightAt: ground, at: () => null };
    const layer = parkedLayer({ store, areas, palette });
    build(layer, new THREE.Scene(), data);
    layer.update(70, 50);
    return centres(layer);
  };
  const flat = made(null);
  assert.ok(flat.length > 20);
  // a lump 30 cm high behind the middle of the rear end of the first car
  const [car] = flat, l = PARKED[KINDS[car.kind]].length / 2 - 0.25;
  const at = [car.x - Math.sin(car.yaw) * l, car.z + Math.cos(car.yaw) * l];
  const lumpy = made((x, z) => (Math.hypot(x - at[0], z - at[1]) < 0.2 ? 0.3 : 0));
  assert.ok(!lumpy.some((c) => Math.hypot(c.x - car.x, c.z - car.z) < 0.1), 'the car is still there');
  assert.ok(lumpy.length >= flat.length - 2, `${lumpy.length} of ${flat.length}`);
  // and one of 20 cm does no harm
  assert.equal(made((x, z) => (Math.hypot(x - at[0], z - at[1]) < 0.2 ? 0.2 : 0)).length, flat.length);
});

for (const kind of ['junction', 'walk']) test(`a car goes when a ${kind} of the next tile, reaching over the edge, turns out to lie under it`, () => {
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  const data = add(store, 0, 0, { lot: [200, 20, 250, 80] });
  build(layer, scene, data);
  layer.update(220, 50);
  const before = shown(layer), east = add(store, 1, 0);
  // level with the ground: no wheel is off it
  east.roadSurface = { heightAt: () => null, at: (x) => (x > 240 ? { h: 0, kind } : null) };
  layer.update(220, 50);
  assert.ok(shown(layer) < before, `${shown(layer)} of ${before}`);
});

test('a tile whose cars cannot be made has none, says so once, and does not fail', (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const store = world(), scene = new THREE.Scene(), layer = parkedLayer({ store, areas, palette });
  for (const tx of [0, -1]) {
    const data = add(store, tx, 0, {});
    data.json = { get a() { throw new Error('bad record'); } };
    assert.deepEqual(build(layer, scene, data).userData.cars, []);
  }
  layer.update(0, 0);
  assert.equal(shown(layer), 0);
  assert.equal(warned.mock.callCount(), 1);
});
