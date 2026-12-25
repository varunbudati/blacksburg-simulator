// Class changes on the shipped walks, by the ground kept plain: no group of walkers halts there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PEOPLE, createCrowd } from '../../src/shared/crowd.js';
import { decodeWalk } from '../../src/shared/walk-graph.js';
import { createWalkers } from '../../src/walkers.js';
import { config, shippedWorld } from './shipped-world.js';

const walk = decodeWalk(JSON.parse(readFileSync(new URL('../../public/data/walk.graph.json', import.meta.url), 'utf8')));
const DT = PEOPLE.step;

// how far (x, z) is from the outline
const off = (ring, x, z) => Math.min(...ring.map(([ax, az], i) => {
  const [bx, bz] = ring[(i + 1) % ring.length], dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}));
const inside = (ring, x, z) => ring.reduce((c, [ax, az], i) => {
  const [bx, bz] = ring[(i + 1) % ring.length];
  return az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !c : c;
}, false);

test('through class changes no three stand together by ground kept plain', () => {
  const rings = [...config.noDrive, ...config.plainGround].map((flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]));
  for (const [at, ring] of rings.entries()) {
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const env = createWalkers({ store: shippedWorld(cx, cz, 2).store, cap: 60, palette: null, scene: null }).env;
    const world = { player: { x: cx, y: env.ground(cx, cz, 1000), z: cz, vx: 0, vz: 0, onFoot: false }, cars: [], view: { x: cx, z: cz + 3000, dx: 0, dz: 1, cosHalf: 0.64 }, env };
    const crowd = createCrowd(walk, { cap: 60, seed: 500 + at, classes: true });
    crowd.reset(world);
    let held = 0;
    for (let k = 0; k < (20 * 60) / DT; k++) {
      if (k % ((6 * 60) / DT) === 900) crowd.classChange();
      crowd.step(DT, world);
      const still = [];
      for (let i = 0; i < crowd.count; i++) {
        if (crowd.v[i] < 0.2 && (inside(ring, crowd.x[i], crowd.z[i]) || off(ring, crowd.x[i], crowd.z[i]) < 8)) still.push(i);
      }
      const group = still.some((i) => still.filter((j) => Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]) < 2.5).length >= 3);
      held = group ? held + DT : 0;
      assert.ok(held < 1, `ring ${at}, ${(k * DT).toFixed(0)} s`);
    }
  }
});
