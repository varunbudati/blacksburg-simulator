// The town bus among the cars (shared/traffic.js and bus-car.js), on the shipped loop and roads, with tiles coming and
// going round the player. Most runs are without light plans, where a signal is an all-way stop; the last have lights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoads } from '../../src/shared/lanes.js';
import { createJunctions } from '../../src/shared/junction.js';
import { createTraffic } from '../../src/shared/traffic.js';
import { plansOf } from '../../src/traffic.js';
import { lightAt } from '../../src/shared/signals.js';
import { createBus } from '../../src/shared/bus.js';
import { decodeRoads, roadSurface } from '../../src/shared/road.js';
import { pointInRing } from '../../src/shared/poly.js';
import { parseKey, tileOf, updateLoaded } from '../../src/shared/tilegrid.js';
import { PEOPLE } from '../../src/shared/crowd.js';

const DT = 1 / 30;
const read = (name) => JSON.parse(readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8'));
const graph = read('public/data/roads.graph.json'), shipped = read('public/data/traffic.json'), config = read('world.config.json');
const manifest = read('public/data/manifest.json');
const KEPT = [...config.noDrive, ...config.plainGround];
const tiles = new Map();
for (const key of Object.keys(manifest.tiles)) {
  const { r } = read(`public/data/t/${key}.json`);
  if (!r) continue;
  const decoded = decodeRoads(r, ...parseKey(key));
  tiles.set(key, { ...decoded, surface: roadSurface(decoded) });
}

function onRoad(x, z, y) {
  const around = [[0, 0], [0.03, 0], [-0.03, 0], [0, 0.03], [0, -0.03]];
  return around.some(([a, b]) => {
    let best = null;
    for (const t of tiles.values()) {
      const box = t.surface.box;
      if (x < box.minX - 1 || x > box.maxX + 1 || z < box.minZ - 1 || z > box.maxZ + 1) continue;
      const hit = t.surface.at(x + a, z + b, y + 1.5);
      if (hit && !(best?.h >= hit.h)) best = hit;
    }
    return best?.kind === 'road' || best?.kind === 'junction' || best?.kind === 'deck';
  });
}

const axes = (c) => [Math.sin(c.yaw), -Math.cos(c.yaw)];
function toCar(c, x, z) {
  const [fx, fz] = axes(c), dx = x - c.x, dz = z - c.z;
  return Math.hypot(Math.max(Math.abs(dx * fx + dz * fz) - c.length / 2, 0), Math.max(Math.abs(dz * fx - dx * fz) - c.width / 2, 0));
}
function overlap(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, [ax, az] = axes(a), [bx, bz] = axes(b);
  for (const [ux, uz] of [[ax, az], [-az, ax], [bx, bz], [-bz, bx]]) {
    const half = (c, [fx, fz]) => (Math.abs(fx * ux + fz * uz) * c.length + Math.abs(fx * uz - fz * ux) * c.width) / 2;
    if (Math.abs(dx * ux + dz * uz) >= half(a, [ax, az]) + half(b, [bx, bz])) return false;
  }
  return true;
}
// as crowd.nearCar has it
function near(c, x, z) {
  const [fx, fz] = axes(c), dx = x - c.x, dz = z - c.z;
  return Math.abs(dx * fx + dz * fz) < c.length / 2 + PEOPLE.carGap && Math.abs(dz * fx - dx * fz) < c.width / 2 + PEOPLE.carGap;
}

function make({ seed = 1, cap = 25, radius = 250, buses = 2, px = 0, pz = 0, plans } = {}) {
  const roads = createRoads(graph, shipped);
  const traffic = createTraffic({ roads, junctions: createJunctions(shipped), graph, traffic: shipped, seed, cap, radius, buses, plans });
  const world = { px, pz, viewYaw: 0, halfFov: 0.6, obstacles: [] };
  const have = new Set();
  const load = () => {
    const { load: add, unload } = updateLoaded(have, ...tileOf(world.px, world.pz), 2, manifest.tileRange, (key) => tiles.has(key));
    for (const key of add) { have.add(key); roads.addPieces(key, tiles.get(key).edges, tiles.get(key).polys); }
    for (const key of unload) { have.delete(key); roads.dropPieces(key); traffic.dropTile(key); }
  };
  load();
  return { traffic, world, roads, load, busCars: traffic.cars.slice(cap) };
}

const on = (traffic) => traffic.cars.filter((c) => c.on);
const api = createBus(shipped.bus.route, shipped.bus.stops, createRoads(graph, shipped));
// where a bus is on the loop, as a road of it
function legOf(car) {
  if (!car.on) return car.bus.i;
  const leg = car.paths[0];
  let k = leg.partJ.length - 1;
  while (k > 0 && leg.partBase[k] > car.s) k--;
  return leg.partJ[k];
}
// where the one following waits for a bus it cannot see: far enough for it to come into view
const ahead = (bus) => { const [x, z] = placeOf(bus.bus.i); return [x + 180, z]; };
// about where that road is
function placeOf(i) {
  const a = 4 * graph.e[9 * (shipped.bus.route[i] >> 1)];
  return [graph.n[a] / 10, graph.n[a + 1] / 10];
}

test('two buses are the last of the cars, 12.2 m long, half a lap apart, and none without the option', () => {
  const sim = make({ cap: 4 });
  assert.equal(sim.traffic.cars.length, 6);
  const [a, b] = sim.busCars;
  assert.deepEqual([a.shape, a.length, a.width, a.bus.i], [5, 12.2, 2.55, 0]);
  let way = b.bus.s, lap = 0;
  for (let i = 0; i < api.legs; i++) { lap += api.lengthOf(i); if (i < b.bus.i) way += api.lengthOf(i); }
  assert.ok(Math.abs(way - lap / 2) < 1, `${way} of ${lap}`);
  assert.equal(make({ cap: 4, buses: 0 }).traffic.cars.length, 4);
  assert.equal(make({ cap: 4, buses: 1 }).busCars.length, 1);
});

// One run in the town. follow: the player keeps behind the first bus; else they stand still at `at`.
function town({ seed, follow, at = [700, -180], seconds, buses = 2, plans }) {
  const sim = make({ seed, buses, px: at[0], pz: at[1], plans });
  const { traffic, world, busCars } = sim;
  if (follow) [world.px, world.pz] = placeOf(busCars[0].bus.i);
  sim.load();
  traffic.reset(world.px, world.pz);
  const gone = busCars.map(() => 0), last = busCars.map((c) => legOf(c)), lapAt = busCars.map(() => null);
  const stood = new Map(), seen = busCars.map(() => 0), before = new Map(), lit = { car: 0, bus: 0 };
  let worst = 0, where = '';
  for (let tick = 1; tick <= seconds * 30; tick++) {
    if (follow) {
      const bus = busCars[0];
      const [x, z] = bus.on ? [bus.x - Math.sin(bus.yaw) * 30, bus.z + Math.cos(bus.yaw) * 30] : ahead(bus);
      world.px = x; world.pz = z;
      if (bus.on) world.viewYaw = bus.yaw;
    }
    if (tick % 30 === 0) sim.load();
    traffic.step(DT, world);
    const now = tick * DT;
    busCars.forEach((c, k) => {
      const i = legOf(c);
      let d = i - last[k];
      if (d > api.legs / 2) d -= api.legs; else if (d < -api.legs / 2) d += api.legs;
      gone[k] += d; last[k] = i;
      if (c.on) seen[k]++;
      if (lapAt[k] === null && gone[k] >= api.legs) lapAt[k] = now;
    });
    const list = on(traffic);
    for (const c of list) {
      // over the line of a lit arm: never on red
      const p = c.path, line = p.stopAt >= 0 ? p.stopAt : p.hold, was = before.get(c.id);
      if (p.light && was && was.d === p.d && was.s <= line + 0.1 && c.s > line + 0.1) {
        const { plan, offset, group, arrow } = p.light;
        assert.notEqual(lightAt(plan, traffic.time + offset, group, p.turn === 'left' && arrow ? 'left' : 'through'), 'red',
          `${c.bus ? 'a bus' : 'a car'} over a red line at ${c.x.toFixed(0)}, ${c.z.toFixed(0)}, at ${now.toFixed(0)} s`);
        lit[c.bus ? 'bus' : 'car']++;
      }
      before.set(c.id, { d: p.d, s: c.s });
      // (the wait at a red, and behind one who is at it, is no jam)
      const t = c.v < 0.1 && !c.atLight && !(c.bus?.wait > 0) ? (stood.get(c.id) ?? 0) + DT : 0;
      stood.set(c.id, t);
      if (t > worst) { worst = t; where = `${c.bus ? 'bus' : 'car'} at ${c.x.toFixed(0)}, ${c.z.toFixed(0)}, ${c.why}, at ${now.toFixed(0)} s`; }
    }
    for (const bus of busCars) {
      if (!bus.on) continue;
      for (const c of list) {
        if (c !== bus && Math.abs(c.y - bus.y) <= 2.5 && overlap(bus, c)) assert.fail(`overlap at ${now.toFixed(1)} s (${bus.x.toFixed(1)}, ${bus.z.toFixed(1)})`);
      }
    }
    if (tick % 5) continue;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      for (let j = i + 1; j < list.length; j++) {
        assert.ok(Math.abs(c.y - list[j].y) > 2.5 || !overlap(c, list[j]), `overlap at ${now.toFixed(1)} s (${c.x.toFixed(1)}, ${c.z.toFixed(1)})`);
      }
      const [fx, fz] = axes(c);
      for (let u = -c.length / 2; u <= c.length / 2; u += c.length / 16) {
        for (const v of [-c.width / 2, c.width / 2]) {
          const x = c.x + fx * u - fz * v, z = c.z + fz * u + fx * v;
          if (KEPT.some((ring) => pointInRing(ring, x, z))) assert.ok(onRoad(x, z, c.y), `kept ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
  }
  console.log(`seed ${seed} ${follow ? 'following' : 'standing'}: laps at ${lapAt.map((t) => t?.toFixed(0) ?? '-')} s, `
    + `${gone.map((g) => (g / api.legs).toFixed(2))} laps in ${seconds} s, on for ${seen.map((n) => (n * DT).toFixed(0))} s, longest stand ${worst.toFixed(0)} s (${where})`);
  assert.ok(worst < 60, `stood ${worst.toFixed(0)} s: ${where}`);
  return { lapAt, seen, lit };
}

for (const seed of [1, 2, 3]) {
  test(`both buses get round the loop in traffic with a player who follows one, seed ${seed}`, () => {
    const { lapAt, seen } = town({ seed, follow: true, seconds: 1200 });
    assert.ok(lapAt.every((t) => t !== null), `laps at ${lapAt}`);
    assert.ok(seen[0] * DT > 300, `the one followed was there ${seen[0] * DT} s`);
  });
}

test('both buses get round the loop with a player who stands downtown', () => {
  const { lapAt, seen } = town({ seed: 1, follow: false, seconds: 1200 });
  assert.ok(lapAt.every((t) => t !== null), `laps at ${lapAt}`);
  assert.ok(seen[0] + seen[1] > 0, 'seen by nobody');
});

const plans = plansOf(graph, shipped);
for (const follow of [true, false]) {
  test(`with the lights, both buses get round the loop and nothing goes over a red line, player ${follow ? 'following one' : 'standing downtown'}`, () => {
    const { lapAt, lit } = town({ seed: 1, follow, seconds: 1500, plans });
    assert.ok(lapAt.every((t) => t !== null), `laps at ${lapAt}`);
    assert.ok(lit.car > 20 && (!follow || lit.bus > 5), `through the lights: ${lit.car} cars, ${lit.bus} times a bus`);
  });
}

test('no bus or car comes near a player who steps out in front of a bus or beside it', () => {
  const sim = make({ seed: 2 });
  const { traffic, world, busCars } = sim;
  world.person = (pose) => world.obstacles.length > 0 && near(pose, world.obstacles[0], world.obstacles[2]);
  [world.px, world.pz] = placeOf(busCars[0].bus.i);
  sim.load();
  traffic.reset(world.px, world.pz);
  let since = 0, steps = 0, x = 0, z = 0;
  for (let tick = 1; tick <= 900 * 30; tick++) {
    const bus = busCars[0];
    const [bx, bz] = bus.on ? [bus.x - Math.sin(bus.yaw) * 30, bus.z + Math.cos(bus.yaw) * 30] : ahead(bus);
    world.px = bx; world.pz = bz;
    if (tick % 30 === 0) sim.load();
    since -= DT;
    if (since <= 0 && bus.on && bus.v > 2) {
      const [fx, fz] = axes(bus), side = steps % 3, far = 1 + ((steps * 7) % 11);
      const u = side ? ((steps * 5) % 13) - 6 : bus.length / 2 + far, v = side ? (side === 1 ? 1 : -1) * (bus.width / 2 + 0.5 + (far % 3) * 0.4) : 0;
      // (x, z are where the one now out stands: a place that is taken is not written there)
      const px = bus.x + fx * u - fz * v, pz = bus.z + fz * u + fx * v;
      if (!on(traffic).some((c) => near(c, px, pz))) { x = px; z = pz; world.obstacles = [x, bus.y, z, 0.35, 0, 0]; since = 8; steps++; }
    } else if (since <= -1) world.obstacles = [];
    traffic.step(DT, world);
    if (world.obstacles.length) for (const c of on(traffic)) assert.ok(!near(c, x, z), `${c.bus ? 'a bus' : 'a car'} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}, step ${steps}`);
  }
  assert.ok(steps > 20, `steps out: ${steps}`);
});

test('a jump places both buses afresh and never shows one off the road', () => {
  const sim = make({ seed: 3 });
  const { traffic, world, busCars } = sim;
  let shown = 0;
  for (let i = 0; i < api.legs; i += 3) {
    [world.px, world.pz] = placeOf(i);
    sim.load();
    // a player is put 60 m from where the first bus has got to
    Object.assign(busCars[0].on ? {} : busCars[0].bus, { i, s: Math.min(20, api.lengthOf(i) - 1), rx: NaN, rz: NaN });
    traffic.reset(world.px + 60, world.pz);
    for (const c of busCars) {
      if (!c.on) continue;
      shown++;
      assert.ok(Math.hypot(c.x - world.px - 60, c.z - world.pz) >= 30);
      const [fx, fz] = axes(c);
      for (const u of [-6, -3, 0, 3, 6]) assert.ok(onRoad(c.x + fx * u, c.z + fz * u, c.y), `off the road at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}, road ${i}`);
    }
  }
  assert.ok(shown > 10, `shown ${shown}`);
});

test('a car at any line beside the bus is set back clear of it', () => {
  const sim = make({ seed: 1, cap: 1 });
  const { traffic, roads } = sim;
  for (const [key, t] of tiles) roads.addPieces(key, t.edges, t.polys);
  const { route } = shipped.bus, crossings = new Map(), bus = createBus(route, shipped.bus.stops, roads);
  for (const j of shipped.j) for (const [e, end] of j.a) crossings.set(e * 2 + (end ? 0 : 1), j);
  let lanes = 0;
  const car = traffic.cars[0];
  for (let i = 0; i < route.length; i++) {
    const home = crossings.get(route[i]);
    if (!home) continue;
    for (const [edge, end] of home.a) {
      const c = edge * 2 + (end ? 0 : 1);
      for (const c2 of roads.next(c)) {
        for (let k = 0; k < Math.max(graph.e[9 * edge + 5 + (c & 1)], 1); k++) {
          if (c === route[i] && k === api.lane(i)) continue;
          const p = roads.path(c, c2, undefined, k, {});
          if (!p) continue;
          const line = p.stopAt >= 0 ? p.stopAt : p.hold, clear = bus.holdLine(i, p, line, 5.9, 2.05);
          if (clear >= line || clear < 0) continue;
          car.on = false;
          assert.ok(traffic.place(c, c2, 0, 0, k), `placed on ${c}`);
          const held = car.path.stopAt >= 0 ? car.path.stopAt : car.path.hold;
          assert.ok(held <= clear + 0.01, `road ${i} of the loop, arm ${c} lane ${k}: held at ${held}, clear at ${clear}`);
          lanes++;
        }
      }
    }
  }
  assert.ok(lanes > 15, `${lanes} lanes set back`);
});

// On these roads of the loop the bus swings over the divider. A car is sent the other way at several moments.
test('a car coming the other way where the bus swings into its lane stops clear, and both get by', () => {
  const met = new Set(), bad = [];
  let meetings = 0, yielded = 0;
  for (const leg of [11, 17, 20, 78, 103]) {
    const d = shipped.bus.route[leg] ^ 1;
    for (const lead of [1, 2, 3]) {
      for (let from = 0; from < 1; from += 0.125) {
        const sim = make({ seed: 1, cap: 1, buses: 1 });
        const { traffic, world, busCars: [bus] } = sim;
        for (const [key, t] of tiles) sim.roads.addPieces(key, t.edges, t.polys);
        const [x, z] = placeOf(leg);
        world.px = x; world.pz = z; world.halfFov = 3.2;
        const i = (leg - lead + api.legs) % api.legs;
        Object.assign(bus.bus, { i, s: Math.min(Math.max(api.lengthOf(i) - 14, 12), api.lengthOf(i) - 1) });
        traffic.reset(x + 100, z);
        if (!bus.on) continue;
        const car = traffic.cars[0];
        car.on = false;
        if (!sim.roads.next(d).length || !traffic.place(d, sim.roads.next(d)[0], 0, 0)) continue;
        car.s = Math.max(car.length, from * car.path.boxTo);
        traffic.step(0, world);
        if (Math.hypot(car.x - bus.x, car.z - bus.z) < 14) continue; // placed on top of it
        const id = car.id;
        let done = false, still = 0, near = false;
        for (let tick = 0; tick < 90 * 30 && !done; tick++) {
          traffic.step(DT, world);
          if (car.on && car.id === id) {
            assert.ok(!overlap(bus, car), `overlap on road ${leg}`);
            if (car.why === 'bus') yielded++;
            near ||= Math.hypot(car.x - bus.x, car.z - bus.z) < 14;
          }
          still = bus.v < 0.1 && !(bus.bus.wait > 0) ? still + DT : 0;
          if (still > 45) break;
          const past = (legOf(bus) - leg + api.legs) % api.legs;
          done = past > 0 && past < 8;
        }
        if (near) { meetings++; met.add(leg); }
        if (!done) bad.push(`road ${leg}, ${lead} before, car at ${from}: bus ${bus.why} at ${bus.x.toFixed(0)}, ${bus.z.toFixed(0)}; car ${car.why} at ${car.x.toFixed(0)}, ${car.z.toFixed(0)}`);
      }
    }
  }
  console.log(`oncoming: ${meetings} meetings on roads ${[...met]}, a car held by the bus for ${(yielded * DT).toFixed(0)} s in all`);
  assert.ok(meetings > 10 && met.size >= 3, `${meetings} meetings on ${[...met]}`);
  assert.ok(yielded > 0, 'no car was held clear of the outline');
  assert.deepEqual(bad, []);
});
