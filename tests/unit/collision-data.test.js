import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { createPlayer } from '../../src/player/player.js';
import { pointInRings } from '../../src/shared/poly.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { shippedTiles } from './shipped.js';

// The whole baked map, with every tile loaded the way the streamer builds TileData: the store, then records, then walls.
const data = fileURLToPath(new URL('../../public/data/', import.meta.url));

let store, env, records, tiles;
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  records = [];
  tiles = [];
  for (const f of shippedTiles()) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    t.records = decodeBuildings(json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    tiles.push(t);
    records.push(...t.records);
  }
  const wb = store.worldBounds;
  env = {
    heightAt: store.heightAt, inside: store.inside, wallsNear: store.wallsNear, footprintAt: store.footprintAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z), store.trunksNear(x, z)),
    worldBounds: { minX: wb.minX + 8, maxX: wb.maxX - 8, minZ: wb.minZ + 8, maxZ: wb.maxZ - 8 },
  };
});

const idle = { moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, openMap: false };

test('every building: recover from its inside point, then one idle step, stays outside', () => {
  const bad = [];
  let n = 0;
  for (const rec of records) {
    const p = store.pointInside(rec.id);
    if (!p) { bad.push(`${rec.id}: no inside point`); continue; }
    const player = createPlayer({ env, x: p[0], z: p[1] });
    player.recover();
    const s = stepPlayer(player.state, idle, 0, 1 / 60, env);
    n++;
    if (store.inside(player.state.x, player.state.z) || store.inside(s.x, s.z)) bad.push(rec.id);
  }
  assert.ok(n > 900, `${n} buildings checked`);
  assert.deepEqual(bad, []);
});

test('walkers from every passage never reach an inside point', () => {
  const bad = [];
  let walkers = 0, passages = 0;
  const flat = { heightAt: () => 0, resolve: env.resolve, worldBounds: env.worldBounds }; // no `inside` guard: the walls alone must hold
  for (const rec of records) {
    // Pamplin Hall's first passage (r1074688) ends inside Robeson Hall: a dead end in the data. Walkers stop at its walls, which is fine here.
    rec.gaps.forEach((g, gi) => {
      passages++;
      const x0 = (g.ax + g.bx) / 2, z0 = (g.az + g.bz) / 2;
      for (let h = 0; h < 16; h++) {
        let s = { x: x0, y: 0, z: z0, yaw: 0, vx: 0, vz: 0, phase: 0 };
        walkers++;
        for (let i = 0; i < 300; i++) { // 5 s at RUN
          s = stepPlayer(s, { ...idle, moveZ: 1, run: true }, (h * Math.PI) / 8, 1 / 60, flat);
          if (store.inside(s.x, s.z)) { bad.push(`${rec.id}#${gi} heading ${h} step ${i} at ${s.x.toFixed(2)},${s.z.toFixed(2)}`); break; }
        }
      }
    });
  }
  assert.ok(passages >= 25, `${passages} passages`);
  assert.deepEqual(bad.slice(0, 10), []);
  assert.ok(walkers > 0);
});

test('no water wall stands on dry ground', () => {
  const wet = (x, z) => {
    const tx = Math.floor(x / 256), tz = Math.floor(z / 256);
    const t = tiles.find(q => q.tx === tx && q.tz === tz);
    if (!t) return false;
    return t.json.a.some(a => a.k === 'water' && pointInRings([a.r[0]], (x - tx * 256) * 10, (z - tz * 256) * 10));
  };
  const bad = [];
  let edges = 0;
  for (const t of tiles) {
    const w = buildTileWalls([], t.json, t.tx, t.tz); // water only
    for (let i = 0; i < w.length; i += 4) {
      edges++;
      const dx = w[i + 2] - w[i], dz = w[i + 3] - w[i + 1], L = Math.hypot(dx, dz), nx = dz / L, nz = -dx / L;
      // Away from the ends: at a sharp vertex of a real shore both sides can be dry.
      for (let d = Math.min(0.5, L / 2); d <= L - Math.min(0.5, L / 2) + 1e-9; d += 1) {
        const x = w[i] + (dx * d) / L, z = w[i + 1] + (dz * d) / L;
        const sides = [[x + nx * 0.45, z + nz * 0.45], [x - nx * 0.45, z - nz * 0.45]];
        // a clipped shore reaches a little past its tile, and the neighbour that would say it is wet may not be loaded
        if (sides.some(([px, pz]) => !tiles.some(q => q.tx === Math.floor(px / 256) && q.tz === Math.floor(pz / 256)))) continue;
        if (!sides.some(([px, pz]) => wet(px, pz))) { bad.push(`${t.key} at ${x.toFixed(1)},${z.toFixed(1)}`); break; }
      }
    }
  }
  assert.ok(edges > 100, `${edges} water edges`);
  assert.deepEqual(bad, []);
});
