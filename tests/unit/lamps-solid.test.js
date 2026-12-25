// The street lamps as things that are in the way: you, your car, the crowd, and the moving cars and buses that must miss them.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { LAMP, LAMPS } from '../../src/shared/lamp-posts.js';
import { makeSolids } from '../../src/world/solids.js';
import { resolveCircle } from '../../src/shared/collide.js';
import { push } from '../../src/shared/car-walls.js';
import { ROOM } from '../../src/shared/trunks.js';
import { MOVE } from '../../src/shared/move.js';
import { createCrowd, PEOPLE } from '../../src/shared/crowd.js';
import { decodeWalk } from '../../src/shared/walk-graph.js';
import { createWalkers } from '../../src/walkers.js';
import { createMoving } from '../../src/traffic.js';
import { trafficLayer } from '../../src/world/traffic-layer.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { createRoads } from '../../src/shared/lanes.js';
import { decodeRoads } from '../../src/shared/road.js';
import { SWING } from '../../src/shared/bus-swing.js';
import { BUS } from '../../src/shared/bus.js';
import { getStyle } from '../../src/styles/index.js';
import { config, shippedWorld } from './shipped-world.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const lamps = Array.from({ length: LAMPS.length / 2 }, (_, i) => [LAMPS[2 * i], LAMPS[2 * i + 1]]);
const CAR = 5.9, WIDE = 2.05; // the longest and widest car of the traffic

let store;
before(() => { store = shippedWorld(660, -260, 2).store; });

const away = (x, z, [a, b]) => Math.hypot(x - a, z - b);
// metres from a lamp's middle to the body with its middle at (x, z), heading (hx, hz)
const toBody = ([a, b], x, z, hx, hz, length, width) =>
  Math.hypot(Math.max(Math.abs((a - x) * hx + (b - z) * hz) - length / 2, 0), Math.max(Math.abs((b - z) * hx - (a - x) * hz) - width / 2, 0));

test('every lamp is among the circles that trunks are, with its own radius', () => {
  for (const [x, z] of lamps) {
    const near = store.trunksNear(x, z).flatMap((set) => Array.from({ length: set.length / 3 }, (_, i) => set.subarray(3 * i, 3 * i + 3)));
    assert.ok(near.some((c) => c[0] === x && c[1] === z && Math.abs(c[2] - LAMP.foot) < 1e-6), `${x}, ${z}`);
    assert.ok(store.trunksWithin(x, z, 1, []).length >= 3, `${x}, ${z}`);
  }
});

test('a lamp stops you on foot', () => {
  for (const [x, z] of lamps) {
    const [px, pz] = resolveCircle(x + 0.1, z, MOVE.RADIUS, store.wallsNear(x, z), store.trunksNear(x, z));
    assert.ok(away(px, pz, [x, z]) >= MOVE.RADIUS + LAMP.foot - 1e-3, `${x}, ${z}: ${away(px, pz, [x, z])}`);
  }
});

// the way from the nearest wall to (x, z), one long
function awayFromWall(x, z) {
  let best = [Infinity, 1, 0];
  for (const set of store.wallsNear(x, z)) {
    for (let i = 0; i + 3 < set.length; i += 4) {
      const dx = set[i + 2] - set[i], dz = set[i + 3] - set[i + 1];
      const t = Math.min(Math.max(((x - set[i]) * dx + (z - set[i + 1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
      const ux = x - set[i] - dx * t, uz = z - set[i + 1] - dz * t, d = Math.hypot(ux, uz);
      if (d < best[0]) best = [d, ux / d, uz / d];
    }
  }
  return best.slice(1);
}

test('a lamp stops your car', () => {
  for (const [x, z] of lamps) {
    // from the side with more room: by a house front the wall would push a circle that wide straight back
    const y = store.heightAt(x, z), [ux, uz] = awayFromWall(x, z), [px, pz] = push(store.solidsNear(x, z, y), x + 0.1 * ux, z + 0.1 * uz, 0.9);
    assert.ok(away(px, pz, [x, z]) >= 0.9 + LAMP.foot - 1e-3, `${x}, ${z}: ${away(px, pz, [x, z])}`);
  }
});

test('a tile with no trees has its lamps all the same', () => {
  const tile = { key: '0_0', tx: 0, tz: 0, json: { t: [], p: [] } };
  const solids = makeSolids({
    tiles: new Map([['0_0', tile]]), worldBounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, heightAt: () => 0,
    nearTiles: () => ({ tiles: [tile] }), wallsNear: () => [], version: () => 1, posts: Float32Array.of(10, 10),
  });
  assert.deepEqual(solids.trunksWithin(10, 10, 1, []), [10, 10, Math.fround(LAMP.foot)]);
  assert.equal(solids.trunksNear(10, 10).length, 1);
});

test('nobody is caught between a lamp and a wall, a trunk or another lamp', () => {
  for (const [x, z] of lamps) {
    for (const set of store.wallsNear(x, z)) {
      for (let i = 0; i + 3 < set.length; i += 4) {
        const dx = set[i + 2] - set[i], dz = set[i + 3] - set[i + 1];
        const t = Math.min(Math.max(((x - set[i]) * dx + (z - set[i + 1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
        assert.ok(Math.hypot(x - set[i] - dx * t, z - set[i + 1] - dz * t) - LAMP.foot >= ROOM.wall, `a wall by ${x}, ${z}`);
      }
    }
    const round = store.trunksWithin(x, z, 3, []);
    for (let i = 0; i < round.length; i += 3) {
      if (round[i] === x && round[i + 1] === z) continue;
      assert.ok(away(round[i], round[i + 1], [x, z]) - round[i + 2] - LAMP.foot >= ROOM.wall, `two by ${x}, ${z}`);
    }
  }
});

test('the crowd keeps off the lamps, and loses no walk to one', () => {
  const graph = decodeWalk(read('walk.graph.json'));
  const world = createWalkers({ store, cap: 0, near: 0, mid: 0, palette: getStyle('classic').palette, scene: { add() {}, remove() {} } }).env;
  const isLamp = (x, z) => lamps.some((l) => away(x, z, l) < 0.01);
  const bare = {
    ...world,
    trunks: (x, z) => {
      const all = world.trunks(x, z), out = [];
      for (let i = 0; i < all.length; i += 3) if (!isLamp(all[i], all[i + 1])) out.push(all[i], all[i + 1], all[i + 2]);
      return out;
    },
  };
  const settle = (env) => {
    const crowd = createCrowd(graph, { cap: 0, seed: 1 });
    crowd.reset({ env, cars: [], player: { x: 9999, y: 0, z: 9999, vx: 0, vz: 0, onFoot: true }, view: { x: 9999, z: 9999, dx: 0, dz: -1, cosHalf: 0.5 } });
    return crowd;
  };
  const withThem = settle(world), without = settle(bare);
  let seen = 0;
  graph.edges.forEach((e, id) => {
    const p = e.pts;
    for (let i = 3; i < p.length; i += 3) {
      const L = Math.hypot(p[i] - p[i - 3], p[i + 2] - p[i - 1]);
      if (L < 1e-6) continue;
      const hx = (p[i] - p[i - 3]) / L, hz = (p[i + 2] - p[i - 1]) / L;
      for (const [x, z] of lamps) {
        const u = (x - p[i - 3]) * hx + (z - p[i - 1]) * hz, c = (z - p[i - 1]) * hx - (x - p[i - 3]) * hz;
        if (u < 0 || u > L || Math.abs(c) > 2.5) continue;
        const edge = withThem.edgeAt(id);
        assert.equal(edge.closed, without.edgeAt(id).closed, `the walk by ${x}, ${z} is closed`);
        if (edge.closed) continue;
        seen++;
        // the furthest to either side that anyone goes on this walk
        const [right, left] = edge.aside, to = c > 0 ? right : left;
        assert.ok(Math.abs(c) - to >= LAMP.foot + PEOPLE.body - 1e-3, `${x}, ${z}: ${Math.abs(c) - to} m from it`);
      }
    }
  });
  assert.ok(seen > 20, `${seen}`);
});

// the lanes of the roads round downtown
function lanes() {
  const graph = read('roads.graph.json'), traffic = read('traffic.json'), roads = createRoads(graph, traffic);
  for (const key of Object.keys(read('manifest.json').tiles)) {
    const { r } = read(`t/${key}.json`);
    if (!r) continue;
    const d = decodeRoads(r, ...key.split('_').map(Number));
    roads.addPieces(key, d.edges, d.polys);
  }
  return { graph, traffic, roads };
}
let town;
const shipped = () => (town ??= lanes());

test('no lane downtown takes the body of the longest car into a lamp', () => {
  const { graph, roads } = shipped();
  const node = (n) => [graph.n[4 * n] / 10, graph.n[4 * n + 1] / 10];
  const by = (e) => [graph.e[9 * e], graph.e[9 * e + 1]].some((n) => lamps.some((l) => away(...node(n), l) < 150));
  let paths = 0;
  for (let d = 0; d < (graph.e.length / 9) * 2; d++) {
    if (!by(d >> 1)) continue;
    for (const d2 of roads.next(d)) {
      for (let k = 0; k < 3; k++) {
        const p = roads.path(d, d2, roads.next(d2)[0], k, {});
        if (!p) continue;
        paths++;
        for (let i = 1; i < p.n; i++) {
          const dx = p.x[i] - p.x[i - 1], dz = p.z[i] - p.z[i - 1], L = Math.hypot(dx, dz);
          if (!(L > 0)) continue;
          for (const lamp of lamps) {
            if (away(p.x[i], p.z[i], lamp) > 5) continue;
            const room = toBody(lamp, p.x[i], p.z[i], dx / L, dz / L, CAR, WIDE);
            assert.ok(room > LAMP.foot, `${lamp} from ${d} to ${d2}, lane ${k}: ${room}`);
          }
        }
      }
    }
  }
  assert.ok(paths > 100, `${paths}`);
});

test('the bus sweeps by every lamp', () => {
  const { traffic, roads } = shipped(), route = traffic.bus.route, n = route.length, points = [];
  let total = 0;
  SWING.forEach((leg, i) => {
    const path = roads.path(route[i], route[(i + 1) % n], route[(i + 2) % n], leg.k, {});
    for (let j = 0; j < path.n && path.s[j] < path.boxTo - 0.05; j++) points.push([path.x[j], path.z[j], total + path.s[j], leg, path.s[j]]);
    total += path.boxTo;
  });
  // the front every half metre, right of its lane by the swing, the rear axle dragged behind it
  let at = 0, rx = NaN, rz = NaN, closest = Infinity;
  const front = (s) => {
    while (at + 1 < points.length && points[at + 1][2] <= s) at++;
    const a = points[at], b = points[(at + 1) % points.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = Math.min((s - a[2]) / L, 1), leg = a[3], q = Math.min(Math.max((a[4] + s - a[2]) / leg.len, 0), 1) * (leg.w.length - 1);
    const j = Math.min(Math.floor(q), leg.w.length - 2), w = leg.w[j] + (leg.w[j + 1] - leg.w[j]) * (q - j);
    const hx = (b[0] - a[0]) / L, hz = (b[1] - a[1]) / L;
    return [a[0] + (b[0] - a[0]) * t - hz * w, a[1] + (b[1] - a[1]) * t + hx * w, hx, hz];
  };
  for (let s = 0; s < total; s += 0.5) {
    const [fx, fz, hx, hz] = front(s);
    if (Number.isNaN(rx)) [rx, rz] = [fx - hx * BUS.axle, fz - hz * BUS.axle];
    const l = Math.hypot(fx - rx, fz - rz) || 1, ux = (fx - rx) / l, uz = (fz - rz) / l;
    [rx, rz] = [fx - ux * BUS.axle, fz - uz * BUS.axle];
    for (const lamp of lamps) {
      if (away(fx, fz, lamp) > 16) continue;
      closest = Math.min(closest, toBody(lamp, fx - (ux * BUS.length) / 2, fz - (uz * BUS.length) / 2, ux, uz, BUS.length, BUS.width));
    }
  }
  assert.ok(closest < 8, `the loop goes nowhere near: ${closest}`);
  assert.ok(closest > LAMP.foot, `${closest} m`);
});

test('five minutes of the traffic and the people downtown take no car, bus or walker into a lamp, or a car into a mast', async () => {
  const [x, z] = [660, -262], { store: here } = shippedWorld(x, z, 2), layer = trafficLayer(), graph = read('roads.graph.json');
  const traffic = read('traffic.json'), walk = read('walk.graph.json');
  here.fetchTraffic = async () => traffic;
  here.fetchWalk = async () => walk;
  const scene = new THREE.Scene(), palette = getStyle('classic').palette;
  const moving = createMoving({ store: here, layer, graph: async () => graph, cap: 25, radius: 250, buses: 2, palette, scene, keep: [...config.noDrive, ...config.plainGround], people: () => walkers.crowd(), warn: (m) => assert.fail(m) });
  const walkers = createWalkers({ store: here, cap: 60, near: 0, mid: 0, palette, scene, shape: () => new THREE.BoxGeometry(), signal: () => moving.signal(), warn: (m) => assert.fail(m) });
  const [tx, tz] = tileOf(x, z);
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
    const data = here.tile(tileKey(tx + i, tz + k));
    if (data) for (const _ of layer.pieces(data)) ;
  }
  await walkers.load();
  await moving.load();
  const player = { x: x + 12, y: here.heightAt(x + 12, z + 12), z: z + 12, vx: 0, vz: 0 };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(player.x, player.y + 3, player.z);
  camera.lookAt(x, player.y, z);
  camera.updateMatrixWorld();
  moving.reset(player, false, [], camera);
  walkers.reset(player, false, moving.among([]), camera);

  const masts = moving.signs().poles(), poles = Array.from({ length: masts.length / 2 }, (_, i) => [masts[2 * i], masts[2 * i + 1]]);
  assert.ok(poles.length > 4, `${poles.length}`);
  const dt = 1 / 30, hits = [];
  let car = Infinity, walker = Infinity, buses = 0;
  for (let step = 0; step < 300 / dt; step++) {
    moving.step(dt, player, false, [], camera);
    walkers.step(dt, player, false, moving.among([]), camera);
    if (step % 3) continue;
    for (const c of moving.cars().cars) {
      if (!c.on) continue;
      for (const pole of poles) {
        if (away(c.x, c.z, pole) < 10 && toBody(pole, c.x, c.z, Math.sin(c.yaw), -Math.cos(c.yaw), c.length, c.width) <= 0.27) hits.push([pole, c.id, step * dt]);
      }
      for (const lamp of lamps) {
        if (away(c.x, c.z, lamp) > 10) continue;
        const room = toBody(lamp, c.x, c.z, Math.sin(c.yaw), -Math.cos(c.yaw), c.length, c.width);
        car = Math.min(car, room);
        if (c.length > 10) buses++;
        if (room <= LAMP.foot) hits.push([lamp, c.id, step * dt]);
      }
    }
    for (const p of walkers.info().list) for (const lamp of lamps) walker = Math.min(walker, away(p.x, p.z, lamp));
  }
  assert.deepEqual(hits.slice(0, 5), []);
  assert.ok(car < 6 && buses > 0, `cars came no nearer than ${car} m, buses ${buses} times`);
  assert.ok(walker >= LAMP.foot + 0.1, `a walker's middle ${walker} m from a lamp's`);
  console.log(`nearest: a car's body ${car.toFixed(2)} m, a walker's middle ${walker.toFixed(2)} m`);
});
