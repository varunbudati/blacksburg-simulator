// parked.js: the parked cars of the streamed tiles (where they stand: shared/parking.js). A layer of the streamer, but
// the cars of all tiles are drawn from one InstancedMesh a shape and one for the shade under them, so they cost five
// draw calls together and no more than `cap` cars. A tile's group holds its cars and draws nothing; update() picks what
// is drawn, the nearest first. Each car is also solid, as its outline in tileData.parked, which the store answers with.
// None stands where the player arrives (keepClear) or on a car of his own (`own`).
import * as THREE from 'three';
import { solidMaterial } from './look.js';
import { parkingBays, outline, distanceTo, collide, PARKED, KINDS, ALLOWED } from '../shared/parking.js';
import { CARS } from '../shared/drive.js';
import { pointInRings } from '../shared/poly.js';
import { tileKey } from '../shared/tilegrid.js';

const CAP = 300, TILE_CAP = 120;
const AGAIN = 8;                 // m the player moves before the choice of cars is made again
const STEEP = { pitch: 0.18, roll: 0.12, hollow: 0.15 }; // more than this and no car stands there
const LIFT = 0.03;               // m the shade lies over the ground
const WHEEL = 0.048;             // m a tyre may be over or in the ground
const HUMP = 0.24;               // m the ground may rise into a car's body, over the plane its wheels stand on
const ROOM = 0.25;               // m between a parked car and one of the player's

// ---- the shapes -------------------------------------------------------------------------------------------------------

// Side views, in metres: `f` forward, `y` up. `belt` is the foot of the windows, `cab` the forward and rear ends of the
// cabin at the belt and at the roof: [front foot, front top, rear top, rear foot]. `windows` splits its sides.
const LOOK = {
  sedan: { hood: 0.84, belt: 0.94, floor: 0.3, wheel: 0.32, cab: [0.85, 0.2, -0.75, -1.4], roof: 0.66, windows: 2 },
  wagon: { hood: 0.9, belt: 1.0, floor: 0.32, wheel: 0.33, cab: [0.95, 0.35, -1.8, -2.15], roof: 0.69, windows: 2 },
  pickup: { hood: 1.08, belt: 1.14, floor: 0.45, wheel: 0.4, cab: [1.25, 0.75, -0.45, -0.55], roof: 0.79, windows: 1, bed: true },
  van: { hood: 1.0, belt: 1.18, floor: 0.34, wheel: 0.35, cab: [1.95, 1.3, -2.38, -2.45], roof: 0.86, windows: 1, panel: true },
};

// Triangles in the car's frame: built facing -z, y = 0 where the tyres stand. Points are [right, up, forward].
function shell(palette) {
  const position = [], normal = [], colour = [], tint = [], colours = new Map();
  const colourOf = (role) => {
    if (role === null) return { r: 1, g: 1, b: 1 }; // paint: the instance's colour supplies it
    let c = colours.get(role);
    if (!c) colours.set(role, (c = new THREE.Color(palette[role])));
    return c;
  };
  // a flat polygon that faces `out`, roughly; `role` null for paint
  const face = (points, out, role) => {
    const p = points.map(([r, y, f]) => [r, y, -f]);
    for (let i = 1; i + 1 < p.length; i++) {
      let a = p[0], b = p[i], c = p[i + 1];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(...n);
      if (len < 1e-7) continue;
      if (n[0] * out[0] + n[1] * out[1] - n[2] * out[2] < 0) { [b, c] = [c, b]; n = n.map((x) => -x); }
      const k = colourOf(role);
      for (const q of [a, b, c]) {
        position.push(...q); normal.push(n[0] / len, n[1] / len, n[2] / len); colour.push(k.r, k.g, k.b); tint.push(role === null ? 1 : 0);
      }
    }
  };
  // a box without its underside
  const box = (r0, r1, y0, y1, f0, f1, role) => {
    face([[r0, y1, f0], [r1, y1, f0], [r1, y1, f1], [r0, y1, f1]], [0, 1, 0], role);
    face([[r0, y0, f1], [r1, y0, f1], [r1, y1, f1], [r0, y1, f1]], [0, 0, 1], role);
    face([[r0, y0, f0], [r1, y0, f0], [r1, y1, f0], [r0, y1, f0]], [0, 0, -1], role);
    for (const [r, out] of [[r0, -1], [r1, 1]]) face([[r, y0, f0], [r, y0, f1], [r, y1, f1], [r, y1, f0]], [out, 0, 0], role);
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
    return g;
  };
  return { face, box, geometry };
}

export function parkedShape(kind, palette) {
  const { length, width, height, wheelbase } = PARKED[kind], L = LOOK[kind];
  const S = shell(palette), h = length / 2, w = width / 2, { floor, belt, hood } = L;
  const [a, b, c, d] = L.cab;

  // the body: its side view drawn out across the car, a little narrower along its top edge
  const back = L.bed ? d : -h + 0.06;
  const side = [[h - 0.12, floor, 0], [h, floor + 0.22, 0], [h - 0.06, hood - 0.12, 0.02], [h - 0.22, hood, 0.07], [a, belt, 0.07], [back, belt, 0.07]];
  if (!L.bed) side.push([-h, belt - 0.18, 0.02], [-h, floor + 0.22, 0]);
  side.push([L.bed ? back : -h + 0.12, floor, 0]);
  for (let i = 0; i < side.length; i++) {
    const [f0, y0, in0] = side[i], [f1, y1, in1] = side[(i + 1) % side.length];
    S.face([[-w + in0, y0, f0], [w - in0, y0, f0], [w - in1, y1, f1], [-w + in1, y1, f1]], [0, f0 - f1, y1 - y0], null);
  }
  for (const s of [-1, 1]) S.face(side.map(([f, y, inset]) => [s * (w - inset), y, f]), [s, 0, 0], null);
  if (L.bed) { // an open bed: a floor, two sides and a tailgate
    const low = floor + 0.3;
    S.box(-w, w, floor, low, -h + 0.08, d, null);
    for (const s of [-1, 1]) S.box(Math.min(s * w, s * (w - 0.14)), Math.max(s * w, s * (w - 0.14)), low, belt, -h + 0.08, d, null);
    S.box(-w + 0.14, w - 0.14, low, belt - 0.02, -h + 0.08, -h + 0.18, null);
    S.face([[-w + 0.14, low + 0.005, -h + 0.18], [w - 0.14, low + 0.005, -h + 0.18], [w - 0.14, low + 0.005, d], [-w + 0.14, low + 0.005, d]], [0, 1, 0], 'carTrim');
  }

  // the cabin
  const wb = w - 0.07, wt = w * L.roof + 0.05, top = height - 0.01;
  const foot = (s, f) => [s * wb, belt, f], head = (s, f) => [s * wt, top, f];
  const walls = [
    { q: [foot(-1, a), foot(1, a), head(1, b), head(-1, b)], out: [0, 1, 1], windows: 1 },            // windscreen
    { q: [foot(1, d), foot(-1, d), head(-1, c), head(1, c)], out: [0, 0.3, -1], windows: 1 },         // rear window
    ...[-1, 1].map((s) => ({ q: [foot(s, a), foot(s, d), head(s, c), head(s, b)], out: [s, 0.3, 0], windows: L.windows, side: true })),
  ];
  for (const wall of walls) {
    const { q, out } = wall;
    S.face(q, out, null);
    const at = (u, v) => [0, 1, 2].map((i) => {
      const low = q[0][i] + (q[1][i] - q[0][i]) * u, high = q[3][i] + (q[2][i] - q[3][i]) * u;
      return low + (high - low) * v + out[i] * (i === 2 ? 0.012 : 0.009);
    });
    // a van is closed behind its front doors
    const reach = L.panel && wall.side ? 0.36 : 1, n = wall.windows;
    for (let k = 0; k < n; k++) {
      const u0 = (reach * k) / n + 0.06 * reach, u1 = (reach * (k + 1)) / n - 0.035 * reach;
      S.face([at(u0, 0.1), at(u1, 0.1), at(u1, 0.86), at(u0, 0.86)], out, 'carGlass');
    }
  }
  S.face([head(-1, b), head(1, b), head(1, c), head(-1, c)], [0, 1, 0], null);

  // wheels: a tyre, a rim, and a dark arch over each
  const R = L.wheel, N = 10;
  for (const s of [-1, 1]) {
    for (const axle of [-wheelbase / 2, wheelbase / 2]) {
      const ring = (rad, r, i) => [s * r, R + rad * Math.sin((i / N) * Math.PI * 2 - Math.PI / 2), axle + rad * Math.cos((i / N) * Math.PI * 2 - Math.PI / 2)];
      const outer = w + 0.02, inner = w - 0.22;
      for (let i = 0; i < N; i++) {
        const mid = ((i + 0.5) / N) * Math.PI * 2 - Math.PI / 2;
        S.face([ring(R, inner, i), ring(R, outer, i), ring(R, outer, i + 1), ring(R, inner, i + 1)], [0, Math.sin(mid), Math.cos(mid)], 'tyre');
      }
      S.face(Array.from({ length: N }, (_, i) => ring(R, outer, i)), [s, 0, 0], 'tyre');
      S.face(Array.from({ length: 8 }, (_, i) => ring(R * 0.6, outer + 0.008, (i * N) / 8)), [s, 0, 0], 'rim');
      const arch = [0, 1, 2, 3, 4].map((i) => {
        const t = (i / 4) * Math.PI;
        return [s * (w + 0.006), Math.max(R + (R + 0.09) * Math.sin(t), floor), axle + (R + 0.09) * Math.cos(t)];
      });
      S.face(arch, [s, 0, 0], 'carTrim');
    }
  }

  // bumpers, grille, lamps and mirrors
  S.box(-w + 0.05, w - 0.05, floor, floor + 0.17, h - 0.14, h, 'carTrim');
  S.box(-w + 0.05, w - 0.05, floor, floor + 0.17, -h, -h + 0.14, 'carTrim');
  const front = h + 0.004, rear = -h - 0.004, nose = h - 0.035; // the face leans back a little
  S.face([[-w * 0.45, floor + 0.22, front], [w * 0.45, floor + 0.22, front], [w * 0.45, hood - 0.17, nose], [-w * 0.45, hood - 0.17, nose]], [0, 0, 1], 'carTrim');
  for (const s of [-1, 1]) {
    S.face([[s * w * 0.52, hood - 0.29, front], [s * w * 0.9, hood - 0.29, front], [s * w * 0.9, hood - 0.15, nose], [s * w * 0.52, hood - 0.15, nose]], [0, 0, 1], 'lampHead');
    const y0 = L.bed || L.panel ? belt - 0.4 : belt - 0.34;
    S.face([[s * w * 0.68, y0, rear], [s * w * 0.93, y0, rear], [s * w * 0.93, y0 + 0.16, rear], [s * w * 0.68, y0 + 0.16, rear]], [0, 0, -1], 'lampTail');
    S.box(Math.min(s * (w - 0.08), s * (w + 0.13)), Math.max(s * (w - 0.08), s * (w + 0.13)), belt + 0.02, belt + 0.17, a - 0.32, a - 0.17, null);
  }
  return S.geometry();
}

// The soft shade under a car, one metre by one, to be stretched to the car: dark under the middle, gone a little
// outside it.
export function shadeGeometry(colour) {
  const k = new THREE.Color(colour);
  const rings = [[0.34, 0.4, 0.55], [0.5, 0.48, 0.4], [0.66, 0.56, 0]]; // half width, half length, opacity
  const corners = ([x, z, a]) => [[-x, -z], [x, -z], [x, z], [-x, z]].map(([px, pz]) => [px, pz, a]);
  const position = [], color = [];
  const quad = (p) => { for (const i of [0, 2, 1, 0, 3, 2]) { position.push(p[i][0], 0, p[i][1]); color.push(k.r, k.g, k.b, p[i][2]); } };
  quad(corners(rings[0]));
  for (let n = 0; n + 1 < rings.length; n++) {
    const a = corners(rings[n]), b = corners(rings[n + 1]);
    for (let i = 0; i < 4; i++) quad([a[i], b[i], b[(i + 1) % 4], a[(i + 1) % 4]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  return g;
}

// ---- the layer ----------------------------------------------------------------------------------------------------------

const UP_ORDER = 'YXZ';
const euler = new THREE.Euler(0, 0, 0, UP_ORDER), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), size = new THREE.Vector3(1, 1, 1);

// The car as it stands on the ground under its four wheels, or null where the ground is too uneven for one.
function stand(car, ground) {
  const kind = KINDS[car.kind], { width, wheelbase } = PARKED[kind];
  const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw), l = wheelbase / 2, t = width / 2 - 0.15;
  const at = (u, v) => ground(car.x + fx * u - fz * v, car.z + fz * u + fx * v);
  const fl = at(l, -t), fr = at(l, t), rl = at(-l, -t), rr = at(-l, t);
  const y = (fl + fr + rl + rr) / 4;
  const pitch = Math.atan2((fl + fr - rl - rr) / 2, wheelbase), roll = Math.atan2((fr + rr - fl - rl) / 2, 2 * t);
  if (Math.abs(pitch) > STEEP.pitch || Math.abs(roll) > STEEP.roll || Math.abs(ground(car.x, car.z) - y) > STEEP.hollow) return null;
  return { ...car, y, pitch, roll };
}

// Whether all four tyres of a car with its matrix meet the ground. The car is rigid: ground that twists under it shows here.
const wheel = new THREE.Vector3();
function onItsWheels(car, ground) {
  const { width, wheelbase } = PARKED[KINDS[car.kind]];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      wheel.set(x * (width / 2 - 0.1), 0, (z * wheelbase) / 2).applyMatrix4(car.matrix);
      if (Math.abs(wheel.y - ground(wheel.x, wheel.z)) > WHEEL) return false;
    }
  }
  return true;
}

// Whether the ground comes further than HUMP up into a car with its matrix: a crest its wheels stand clear of.
function humped(car, ground) {
  const { length, width } = PARKED[KINDS[car.kind]], nl = Math.ceil(length / 0.25), nw = Math.ceil(width / 0.25);
  for (let i = 0; i <= nl; i++) {
    for (let j = 0; j <= nw; j++) {
      wheel.set((j / nw - 0.5) * width, 0, (i / nl - 0.5) * length).applyMatrix4(car.matrix);
      if (ground(wheel.x, wheel.z) - wheel.y > HUMP) return true;
    }
  }
  return false;
}
const fits = (car, ground) => onItsWheels(car, ground) && !humped(car, ground);

// The cars as the store takes them: [x, z, yaw, half length, half width, y, height] a car.
export function parkedSolids(cars) {
  const out = new Float32Array(cars.length * 7);
  cars.forEach((car, n) => {
    const { length, width, height } = PARKED[KINDS[car.kind]];
    out.set([car.x, car.z, car.yaw, length / 2, width / 2, car.y, height], n * 7);
  });
  return out;
}

// `store` gives the ground and the neighbours of a tile; `areas` is what shared/parking.js takes; `cap` is the most cars
// drawn and `tileCap` the most a tile has. `own()` gives the player's cars, { kind, x, z, yaw } as in shared/drive.js.
// Add `object` to the scene, call update(x, z) every frame and keepClear(x, z) wherever the player is put down.
export function parkedLayer({ store, areas, palette, cap = CAP, tileCap = TILE_CAP, own = () => [] }) {
  const object = new THREE.Group();
  object.name = 'parked';
  const poolOf = (geometry, material, name) => {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    object.add(mesh);
    return mesh;
  };
  const material = solidMaterial();
  const pools = KINDS.map((kind) => poolOf(parkedShape(kind, palette), material, kind));
  const paints = palette.parkedPaint.map((c) => new THREE.Color(c));
  for (const mesh of pools) mesh.setColorAt(0, paints[0]); // the colours exist before the material is first compiled
  const shade = poolOf(shadeGeometry(palette.carShade), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), 'shade');

  const tiles = new Set();        // the groups of the tiles that have been built and not yet disposed of
  let shown = 0, stale = true, ready = 0, atX = NaN, atZ = NaN, warned = false;
  const arrivals = [];            // [x, z] the player has arrived at
  const clearOf = (car, [x, z]) => distanceTo(outline(car.x, car.z, car.yaw, car.kind), x, z) >= ALLOWED.keep;
  const offOwn = (car) => {
    const o = outline(car.x, car.z, car.yaw, car.kind);
    return own().every(({ kind, x, z, yaw }) => {
      const { length, width } = CARS[kind];
      return !collide(o, { x, z, fx: Math.sin(yaw), fz: -Math.cos(yaw), l: length / 2, w: width / 2 }, ROOM);
    });
  };
  // the cars of a tile, anew: drawn at the next update, solid at once
  const set = (group, cars) => {
    group.userData.cars = cars;
    group.userData.data.parked = parkedSolids(cars);
    stale = true;
  };

  // The ground under a tile's cars: the land, or a road of these tiles that lies on it.
  const groundOf = (...tiles) => (x, z) => {
    const land = store.heightAt(x, z);
    let h = land;
    for (const t of tiles) h = Math.max(h, t.roadSurface?.heightAt(x, z, land + 1) ?? -Infinity);
    return h;
  };

  // Cars that a building of a neighbouring tile stands on go, once that tile is here, and cars that a road of it reaching
  // over the edge leaves off their wheels. True when some went.
  const around = (group) => {
    const { data, checked } = group.userData;
    let went = false;
    for (const key of group.userData.next) {
      const other = store.tile(key);
      if (!(other?.records?.length || other?.roadSurface) || checked.get(key) === other) continue;
      checked.set(key, other);
      const ground = groundOf(data, other);
      const cars = group.userData.cars.filter((car) => !inRecords(car, other.records ?? []) && !onJunction(car, other) && fits(car, ground));
      if (cars.length === group.userData.cars.length) continue;
      set(group, cars);
      went = true;
    }
    return went;
  };
  // Whether a corner or the middle of the car, or of one of its sides, is on a junction or a walk of this tile.
  const onJunction = (car, tile) => {
    const { length, width } = PARKED[KINDS[car.kind]], fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    return [-1, 0, 1].some((u) => [-1, 0, 1].some((v) => {
      const x = car.x + (fx * u * length) / 2 - (fz * v * width) / 2, z = car.z + (fz * u * length) / 2 + (fx * v * width) / 2;
      const kind = tile.roadSurface?.at?.(x, z)?.kind;
      return kind === 'junction' || kind === 'walk';
    }));
  };
  const inRecords = (car, records) => {
    const { length, width } = PARKED[KINDS[car.kind]], fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    return [[1, 1], [1, -1], [-1, -1], [-1, 1], [0, 0]].some(([u, v]) => {
      const x = car.x + (fx * u * length) / 2 - (fz * v * width) / 2, z = car.z + (fz * u * length) / 2 + (fx * v * width) / 2;
      return records.some((r) => pointInRings((r.solid || r).rings, x, z));
    });
  };

  const fill = (x, z) => {
    const found = [];
    for (const group of tiles) {
      if (!group.parent?.parent) continue; // built, but its tile is not in the scene yet
      for (const car of group.userData.cars) found.push([(car.x - x) ** 2 + (car.z - z) ** 2, car]);
    }
    if (found.length > cap) found.sort((p, q) => p[0] - q[0]);
    shown = Math.min(found.length, cap);
    const counts = pools.map(() => 0);
    for (let i = 0; i < shown; i++) {
      const car = found[i][1], mesh = pools[car.kind], n = counts[car.kind]++;
      mesh.setMatrixAt(n, car.matrix);
      mesh.setColorAt(n, paints[car.colour]);
      shade.setMatrixAt(i, car.under);
    }
    pools.forEach((mesh, k) => { mesh.count = counts[k]; });
    shade.count = shown;
    for (const mesh of object.children) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  };

  // The two matrices of a car, made once.
  const matrices = (car) => {
    const { length, width } = PARKED[KINDS[car.kind]];
    euler.set(car.pitch, -car.yaw, car.roll, UP_ORDER);
    quat.setFromEuler(euler);
    car.matrix = new THREE.Matrix4().compose(pos.set(car.x, car.y, car.z), quat, size.set(1, 1, 1));
    car.under = new THREE.Matrix4().compose(pos.set(car.x, car.y + LIFT, car.z), quat, size.set(width, 1, length));
    return car;
  };

  return {
    name: 'parked',
    object,
    // the streamer's last layer: it goes round the walls, floors and roads the others have set
    *pieces(data) {
      const group = new THREE.Group();
      // the keys of the tiles round it, made once: update() asks after them every frame
      const next = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].filter((dz) => dx || dz).map((dz) => tileKey(data.tx + dx, data.tz + dz)));
      group.userData = { data, cars: [], checked: new Map(), next };
      if (!data.json) return group;
      // the cars are decoration: a fault in making them does not take the tile's ground and buildings with it
      try {
        const list = yield* parkingBays(data, areas, { cap: tileCap });
        const cars = [], ground = groundOf(data);
        let n = 0;
        for (const car of list) {
          const stood = stand(car, ground);
          if (stood && fits(matrices(stood), ground)) cars.push(stood);
          if (++n % 8 === 0) yield;
        }
        set(group, cars.filter((car) => offOwn(car) && arrivals.every((at) => clearOf(car, at))));
        tiles.add(group);
      } catch (e) {
        if (!warned) console.warn(`tile ${data.key}: no parked cars: ${e.message}`);
        warned = true;
      }
      return group;
    },
    dispose(group) {
      if (tiles.delete(group)) stale = true;
      group.userData.cars = [];
    },
    // The player is put down at (x, z): no car stays within ALLOWED.keep of it, now or when a tile comes back.
    keepClear(x, z) {
      arrivals.push([x, z]);
      for (const group of tiles) {
        const cars = group.userData.cars.filter((car) => clearOf(car, [x, z]));
        if (cars.length < group.userData.cars.length) set(group, cars);
      }
    },
    // Which cars are drawn: again when a tile has come or gone, or the player has moved on.
    update(x, z) {
      let now = 0;
      for (const group of tiles) {
        if (!group.parent?.parent) continue;
        now++;
        if (around(group)) stale = true;
      }
      if (!stale && now === ready && Math.hypot(x - atX, z - atZ) < AGAIN) return;
      stale = false; ready = now; atX = x; atZ = z;
      fill(x, z);
    },
    count: () => shown,
  };
}
