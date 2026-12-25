// The town's busiest signal crossings as the game runs them: the lights, the lamps, the cars and the walkers together,
// with class changes and the town buses. LIGHTS_ALL=1 runs all ten of them for ten minutes each (a few minutes); the suite runs
// two, and the one on the bus loop where a bus standing at its line once stopped a car beside it for good.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createMoving } from '../../src/traffic.js';
import { createWalkers } from '../../src/walkers.js';
import { trafficLayer } from '../../src/world/traffic-layer.js';
import { TRAFFIC } from '../../src/shared/traffic.js';
import { getStyle } from '../../src/styles/index.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { config, shippedWorld } from './shipped-world.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json'), traffic = read('traffic.json'), walk = read('walk.graph.json');
const DT = 1 / 30;
const at = (n) => [graph.n[4 * n] / 10, graph.n[4 * n + 1] / 10];

// the signal crossings by the traffic their arms' road classes stand for
const busiest = traffic.j.map((c, j) => ({ j, c, load: c.g ? c.a.reduce((sum, [e]) => sum + TRAFFIC.density[graph.e[9 * e + 3]], 0) : 0 }))
  .filter((v) => v.load).sort((a, b) => b.load - a.load || a.j - b.j).slice(0, 10);

const overlap = (a, b) => {
  const axes = (c) => [Math.sin(c.yaw), -Math.cos(c.yaw)];
  const dx = b.x - a.x, dz = b.z - a.z, [ax, az] = axes(a), [bx, bz] = axes(b);
  return [[ax, az], [-az, ax], [bx, bz], [-bz, bx]].every(([ux, uz]) => {
    const half = (c, [fx, fz]) => (Math.abs(fx * ux + fz * uz) * c.length + Math.abs(fx * uz - fz * ux) * c.width) / 2;
    return Math.abs(dx * ux + dz * uz) < half(a, [ax, az]) + half(b, [bx, bz]);
  });
};

async function game(j, seconds) {
  const [x, z] = at(traffic.j[j].n[0]), { store } = shippedWorld(x, z, 2), layer = trafficLayer();
  store.fetchTraffic = async () => traffic;
  store.fetchWalk = async () => walk;
  const scene = new THREE.Scene(), palette = getStyle('classic').palette;
  const moving = createMoving({ store, layer, graph: async () => graph, cap: 25, radius: 250, buses: 2, palette, scene, keep: [...config.noDrive, ...config.plainGround], people: () => walkers.crowd(), warn: (m) => assert.fail(m) });
  const walkers = createWalkers({ store, cap: 60, near: 0, mid: 0, palette, scene, shape: () => new THREE.BoxGeometry(), signal: () => moving.signal(), warn: (m) => assert.fail(m) });
  const [tx, tz] = tileOf(x, z);
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
    const data = store.tile(tileKey(tx + i, tz + k));
    if (data) for (const _ of layer.pieces(data)) ;
  }
  await walkers.load();
  await moving.load();
  // standing beside the crossing, looking at it
  const player = { x: x + 20, y: store.heightAt(x + 20, z + 20), z: z + 20, vx: 0, vz: 0 };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(player.x, player.y + 3, player.z);
  camera.lookAt(x, player.y, z);
  camera.updateMatrixWorld();
  moving.reset(player, false, [], camera);
  walkers.reset(player, false, moving.among([]), camera);

  const signs = moving.signs(), lamps = signs.object.children[1], colour = new THREE.Color();
  const is = { red: new THREE.Color(palette.lampRed), arrow: new THREE.Color(palette.lampGreen), yellow: new THREE.Color(palette.lampYellow) };
  const cycle = Math.max(...moving.plans().filter(Boolean).map((p) => p.cycle));
  const seen = { crossed: 0, onRed: [], stood: new Map(), long: [], overlaps: [], changes: 0, walked: 0, touched: [] };
  const before = new Map();
  for (let step = 0; step < seconds / DT; step++) {
    if (step % Math.round(240 / DT) === 900) { walkers.classChange(); seen.changes++; }
    moving.step(DT, player, false, [], camera);
    walkers.step(DT, player, false, moving.among([]), camera);
    moving.draw(camera);
    const cars = moving.cars().cars.filter((c) => c.on);
    for (const c of cars) {
      // over the line of a lit arm: its own lamps are not red at that tick
      const was = before.get(c.id), line = c.path.stopAt >= 0 ? c.path.stopAt : c.path.hold;
      if (c.path.light && was && was.d === c.path.d && was.s <= line + 0.1 && c.s > line + 0.1) {
        const item = signs.items().find((it) => it.kind === 'signal' && it.edge === c.path.d >> 1 && it.dir === (c.path.d & 1));
        if (item) {
          // what its lamps show this car: the arrow, green or yellow, for a car turning left, else the balls
          const lit = signs.lampsOf(item).map((l) => { lamps.getColorAt(l.index, colour); return [l.role, colour.getHex()]; });
          const shows = (role) => lit.some(([r, hex]) => r === role && hex === is[r].getHex());
          if (lit.length) {
            seen.crossed++;
            if (shows('red') && !(c.path.turn === 'left' && (shows('arrow') || shows('yellow')))) seen.onRed.push([c.id, step * DT]);
          }
        }
      }
      before.set(c.id, { d: c.path.d, s: c.s });
      const still = c.v < 0.1 ? (seen.stood.get(c.id) ?? 0) + DT : 0;
      seen.stood.set(c.id, still);
      // nobody and nothing in the way of it, and still not gone after a whole cycle and a minute
      if (still > cycle + 60 && !c.byYou && !seen.long.some((v) => v.id === c.id)) seen.long.push({ id: c.id, why: c.why, x: Math.round(c.x), z: Math.round(c.z), t: Math.round(step * DT) });
    }
    if (step % 3 === 0) {
      for (let i = 0; i < cars.length; i++) for (let k = i + 1; k < cars.length; k++) {
        if (Math.abs(cars[i].y - cars[k].y) < 2.5 && overlap(cars[i], cars[k])) seen.overlaps.push([cars[i].id, cars[k].id, step * DT]);
      }
    }
    // nobody's middle is ever inside a car's body
    const people = walkers.info().list;
    for (const c of step % 3 === 0 ? cars : []) {
      const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      for (const p of people) {
        const dx = p.x - c.x, dz = p.z - c.z;
        if (Math.abs(p.y - c.y) < 2 && Math.abs(dx * fx + dz * fz) < c.length / 2 && Math.abs(dz * fx - dx * fz) < c.width / 2) seen.touched.push([c.id, step * DT]);
      }
    }
    seen.walked = Math.max(seen.walked, walkers.info().count);
  }
  return seen;
}

const all = !!process.env.LIGHTS_ALL;
const runs = all ? busiest : [...busiest.slice(0, 2), { j: 177, seconds: 600 }];
for (const { j, seconds = 180 } of runs) {
  test(`signal crossing ${j} with its lights, walkers and class changes`, async (t) => {
    const seen = await game(j, all ? 600 : seconds);
    t.diagnostic(`${seen.crossed} over lit lines, most walkers ${seen.walked}, ${seen.changes} class changes`);
    assert.deepEqual(seen.overlaps.slice(0, 5), [], 'cars over each other');
    assert.deepEqual(seen.touched.slice(0, 5), [], 'somebody inside a car');
    assert.deepEqual(seen.long, [], 'standing for no reason');
    assert.deepEqual(seen.onRed, [], 'over the line while its lamps are red');
    assert.ok(seen.crossed > 5, `${seen.crossed} went through the lights`);
    assert.ok(seen.changes > 0);
  });
}
