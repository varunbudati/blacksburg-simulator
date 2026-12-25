// The player's car and getting out among the traffic, on the shipped tiles round Main Street with the real traffic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVehicles } from '../../src/vehicles.js';
import { createPlayer } from '../../src/player/player.js';
import { CARS } from '../../src/shared/drive.js';
import { MOVE } from '../../src/shared/move.js';
import { createRoads } from '../../src/shared/lanes.js';
import { createJunctions } from '../../src/shared/junction.js';
import { TRAFFIC, createTraffic } from '../../src/shared/traffic.js';
import { bays } from '../../src/shared/parking.js';
import { CLASSES } from '../../src/shared/road.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { shippedWorld, config } from './shipped-world.js';
import { driveEnv } from '../../src/world/drive-env.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), data = read('traffic.json');
const MAIN = [650, -250], REACH = 2;
const { store } = shippedWorld(...MAIN, REACH);
const roads = createRoads(graph, data);
const tiles = [];
{
  const [cx, cz] = tileOf(...MAIN);
  for (let tx = cx - REACH; tx <= cx + REACH; tx++) for (let tz = cz - REACH; tz <= cz + REACH; tz++) {
    const tile = store.tile(tileKey(tx, tz));
    if (!tile?.roads) continue;
    tiles.push(tile);
    roads.addPieces(tileKey(tx, tz), tile.roads.edges, tile.roads.polys);
  }
}

// every lane cars drive there, as places a quarter metre apart, filed by 8 m cells
const lanes = new Map();
const cell = (x, z) => Math.floor(x / 8) * 100003 + Math.floor(z / 8);
const driven = new Set();
for (let d = 0; d < (graph.e.length / 9) * 2; d++) for (const d2 of roads.next(d)) driven.add(d2);
for (const d of driven) {
  for (const d2 of roads.next(d)) {
    for (let k = 0; k < Math.max(graph.e[9 * (d >> 1) + 5 + (d & 1)], 1); k++) {
      const p = roads.path(d, d2, roads.next(d2)[0], k, {});
      if (!p) continue;
      for (let i = 0; i + 1 < p.n; i++) {
        const n = Math.ceil(Math.hypot(p.x[i + 1] - p.x[i], p.z[i + 1] - p.z[i]) / 0.25);
        for (let j = 0; j < n; j++) {
          const x = p.x[i] + ((p.x[i + 1] - p.x[i]) * j) / n, z = p.z[i] + ((p.z[i + 1] - p.z[i]) * j) / n;
          let list = lanes.get(cell(x, z));
          if (!list) lanes.set(cell(x, z), (list = []));
          list.push(x, z, p.y[i]);
        }
      }
    }
  }
}
// metres from (x, z) to the nearest of them near height y, 8 where none is nearer
function toLane(x, z, y) {
  let best = 8;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = lanes.get(cell(x + 8 * i, z + 8 * j));
    for (let n = 0; n < (list?.length ?? 0); n += 3) if (Math.abs(list[n + 2] - y) < 2.5) best = Math.min(best, Math.hypot(list[n] - x, list[n + 1] - z));
  }
  return best;
}

// half the width of the widest car of the traffic: the lanes' middles must stay this and a little more from a left car
const WIDEST = Math.max(...TRAFFIC.shapes.map((s) => s.width)) / 2;
const circlesOf = (car) => CARS[car.kind].offsets.map((a) => [car.x + Math.sin(car.yaw) * a, car.z - Math.cos(car.yaw) * a, CARS[car.kind].radius]);
// metres from a point to a traffic car's body, 0 inside
function toCar(c, x, z) {
  const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), dx = x - c.x, dz = z - c.z;
  return Math.hypot(Math.max(Math.abs(dx * fx + dz * fz) - c.length / 2, 0), Math.max(Math.abs(dz * fx - dx * fz) - c.width / 2, 0));
}

function game() {
  const traffic = createTraffic({ roads, junctions: createJunctions(data), graph, traffic: data, seed: 3 });
  const env = {
    heightAt: store.heightAt, inside: store.inside, wallsNear: store.wallsNear, surfaces: store.surfacesNear, footprintAt: store.footprintAt,
    worldBounds: store.worldBounds, resolve: (x, z) => [x, z],
  };
  const player = createPlayer({ env, x: MAIN[0], z: MAIN[1] });
  const said = [];
  const vehicles = createVehicles({ store, config, player, say: (m) => said.push(m), traffic: () => traffic });
  const intent = (over) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, handbrake: false, useCount: 0, resetCount: 0, ...over });
  const frame = (over) => vehicles.frame(intent(over), 1 / 60, null);
  frame();
  return { traffic, player, vehicles, said, frame };
}

// the long primary road nearest (x, z) with cars both ways: a directed edge of it
function mainRoad([x, z] = MAIN) {
  let best = null, near = Infinity;
  for (const tile of tiles) for (const e of tile.roads.edges) {
    if (e.cls > CLASSES.indexOf('secondary') || !driven.has(2 * e.id) || !roads.loaded(2 * e.id) || graph.e[9 * e.id + 2] < 900) continue;
    for (let i = 0; i < e.line.n; i++) {
      const d = Math.hypot(e.line.x[i] - x, e.line.z[i] - z);
      if (d < near) { near = d; best = 2 * e.id; }
    }
  }
  return best;
}

// Traffic cars standing nose to tail in one lane, and the player's car where the one in the middle would be.
function queue(g) {
  const d = mainRoad(), d2 = roads.next(d)[0], list = [];
  for (let s = 8; s <= 57; s += 7) list.push(g.traffic.place(d, d2, s, 0, 0));
  assert.ok(list.every((c) => c?.on));
  const mine = list[3];
  mine.on = false;
  assert.ok(g.vehicles.put('pickup', mine.x, mine.z, mine.yaw, mine.y));
  assert.ok(g.vehicles.enter('pickup'));
  return { d, d2, others: list.filter((c) => c.on) };
}

test('after a jump from a car no lane is blocked', () => {
  let left = 0, stayed = 0;
  for (let n = 0; n < 24; n++) {
    const x = MAIN[0] + 320 * Math.sin(n * 2.4) * Math.sqrt((n + 1) / 24), z = MAIN[1] + 320 * Math.cos(n * 2.4) * Math.sqrt((n + 1) / 24);
    const g = game();
    g.vehicles.put('pickup', ...config.cars[0].slice(1));
    g.player.place(x, z, 0);
    if (!g.vehicles.bring('pickup', x, z, 0)) { stayed++; continue; }
    left++;
    const car = g.vehicles.car('pickup');
    assert.ok(Math.hypot(car.x - x, car.z - z) <= 150);
    for (const [cx, cz, r] of circlesOf(car)) assert.ok(toLane(cx, cz, car.y) > WIDEST + 0.05 + r - 0.01, `from (${x.toFixed(0)}, ${z.toFixed(0)}) left ${toLane(cx, cz, car.y).toFixed(2)} m from a lane at ${cx.toFixed(1)}, ${cz.toFixed(1)}`);
  }
  assert.ok(left >= 20, `left at ${left} of 24 arrivals, stayed at ${stayed}`);
});

test('R into a queue lands clear', () => {
  const g = game(), d = mainRoad(), d2 = roads.next(d)[0], list = [];
  for (let s = 8; s <= 57; s += 7) list.push(g.traffic.place(d, d2, s, 0, 0));
  assert.ok(list.every((c) => c?.on));
  // the pickup on the verge beside the middle of them: the nearest place in the lane is taken
  const by = list[3];
  assert.ok([4, -4, 5, -5, 6, -6].some((off) => g.vehicles.put('pickup', by.x - Math.cos(by.yaw) * off, by.z - Math.sin(by.yaw) * off, by.yaw, by.y + 1)));
  assert.ok(g.vehicles.enter('pickup'));
  g.frame({ resetCount: 1 });
  const car = g.vehicles.active;
  for (const [x, z, r] of circlesOf(car)) {
    assert.ok(!g.traffic.occupied(x, z, r, car.y), `in a car at ${x}, ${z}`);
    for (const c of list) assert.ok(toCar(c, x, z) >= r, `${toCar(c, x, z)} m from a car`);
  }
});

test('getting out beside a passing bus lands clear', () => {
  const g = game(), { d, d2, others } = queue(g);
  for (const c of others) c.on = false;
  const car = g.vehicles.active;
  // a long body in the lane at the driver's side, coming up at 8 m/s
  const bus = g.traffic.place(d, d2, 29, 8, 0);
  Object.assign(bus, { length: 12.2, width: 2.55, x: car.x + Math.cos(car.yaw) * -2.6, z: car.z + Math.sin(car.yaw) * -2.6, yaw: car.yaw });
  g.frame({ useCount: 1 });
  assert.equal(g.vehicles.mode, 'foot');
  const { x, y, z } = g.player.state;
  assert.ok(toCar(bus, x, z) > MOVE.RADIUS, `${toCar(bus, x, z)} m from it`);
  assert.ok(!g.traffic.occupied(x, z, MOVE.RADIUS, y), 'nor where it will be');
});

test('no street bay within 2.25 m of a lane centre', () => {
  let count = 0;
  const areas = { noDrive: config.noDrive, plain: config.plainGround };
  for (const tile of tiles) {
    const lot = new Set(bays({ ...tile, roads: { ...tile.roads, edges: tile.roads.edges.map((e) => ({ ...e, parking: [] })) } }, areas).map((c) => `${c.x},${c.z}`));
    for (const c of bays(tile, areas)) {
      if (lot.has(`${c.x},${c.z}`)) continue;
      count++;
      const d = toLane(c.x, c.z, store.heightAt(c.x, c.z));
      assert.ok(d >= 2.25, `${d.toFixed(2)} m at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
    }
  }
  assert.ok(count > 100, `${count} street bays`);
});

// kept ground: the noDrive and plainGround rings of world.config.json, off the carriageway
test('no way open to the traffic takes a car over kept ground', () => {
  const rings = [...config.noDrive, ...config.plainGround];
  const boxes = rings.map((r) => {
    const x = r.filter((_, i) => !(i % 2)), z = r.filter((_, i) => i % 2);
    return [Math.min(...x) - 8, Math.max(...x) + 8, Math.min(...z) - 8, Math.max(...z) + 8];
  });
  const near = (x, z) => boxes.some((b) => x > b[0] && x < b[1] && z > b[2] && z < b[3]);
  const mid = [0, 2].map((i) => (Math.min(...boxes.map((b) => b[i])) + Math.max(...boxes.map((b) => b[i + 1]))) / 2);
  const reach = Math.ceil(Math.max(...[0, 2].map((i) => Math.max(...boxes.map((b) => b[i + 1])) - Math.min(...boxes.map((b) => b[i])))) / 512) + 1;
  const there = shippedWorld(...mid, reach).store, lanesThere = createRoads(graph, data);
  const [cx, cz] = tileOf(...mid);
  for (let tx = cx - reach; tx <= cx + reach; tx++) for (let tz = cz - reach; tz <= cz + reach; tz++) {
    const t = there.tile(tileKey(tx, tz));
    if (t?.roads) lanesThere.addPieces(tileKey(tx, tz), t.roads.edges, t.roads.polys);
  }
  const env = driveEnv(there, { noDrive: config.noDrive, plain: config.plainGround });
  const at = (p, u) => {
    let lo = 0, hi = p.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.s[m] <= u) lo = m; else hi = m; }
    const t = Math.min((u - p.s[lo]) / (p.s[hi] - p.s[lo] || 1), 1);
    return [p.x[lo] + (p.x[hi] - p.x[lo]) * t, p.y[lo] + (p.y[hi] - p.y[lo]) * Math.max(t, 0), p.z[lo] + (p.z[hi] - p.z[lo]) * t];
  };
  let poses = 0;
  const used = new Set();
  for (let d = 0; d < (graph.e.length / 9) * 2; d++) for (const d2 of lanesThere.next(d)) used.add(d2);
  for (const d of used) for (const d2 of lanesThere.next(d)) {
    for (let k = 0; k < Math.max(graph.e[9 * (d >> 1) + 5 + (d & 1)], 1); k++) {
      const p = lanesThere.path(d, d2, lanesThere.next(d2)[0], k, {});
      if (!p || !p.x.subarray(0, p.n).some((x, i) => near(x, p.z[i]))) continue;
      for (const size of TRAFFIC.shapes) {
        for (let u = size.length; u <= p.s[p.n - 1]; u += 0.5) {
          const f = at(p, u - 0.18 * size.length), r = at(p, u - size.length + 0.18 * size.length);
          const x = (f[0] + r[0]) / 2, z = (f[2] + r[2]) / 2, y = (f[1] + r[1]) / 2;
          if (!near(x, z)) continue;
          poses++;
          assert.ok(!env.over(x, z, Math.atan2(f[0] - r[0], -(f[2] - r[2])), y, size), `${d}>${d2}, ${size.length} m, at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
  }
  assert.ok(poses > 10000, `${poses} poses`);
});
