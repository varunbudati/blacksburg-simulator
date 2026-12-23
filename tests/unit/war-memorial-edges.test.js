// The War Memorial's decks have no edge to fall over: walked from many places in many directions. Apart from the model's
// other tests (war-memorial.test.js) because it is the slowest of them, and test files run side by side.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, groundAt, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { toWorld, toLocal } from '../../src/landmarks/war-memorial.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

let store, env;
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  const layer = landmarksLayer({ heightAt: store.heightAt, onError: (m, e) => { throw e; } });
  for (const f of readdirSync(`${data}t/`).filter(n => n.endsWith('.json'))) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    t.records = decodeBuildings(json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    layer.prepare(t);
  }
  env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    surfaces: store.surfacesNear,
    worldBounds: store.worldBounds,
  };
});

const local = s => toLocal(s.x, s.z);
const walked = (a, b) => {
  const [x, z] = toWorld(a, b);
  return groundAt(x, z, Infinity, store.heightAt, store.surfacesNear(x, z));
};

test('from anywhere on the decks, walking any way, the player never drops over an edge', () => {
  const starts = [];
  for (const a of [7, 10, 13, 18, 21.5, 24.5]) for (const b of [-5, -2.5, 0, 2.5, 5]) if (!(a < 9.5 && Math.abs(b) < 2.6)) starts.push([a, b]);
  for (const s of [1, -1]) {
    starts.push([21.8, s * 12.5], [20.4, s * 12.2], [15.3, s * 12.9], [5, s * 11.7], [-1, s * 11], [8, s * 6.4], [13.4, s * 7.5]);
    starts.push([1.5, s * 5.2], [4.5, s * 3], [-10.8, s * 7.5], [-8, s * 7], [-8, s * 2], [-6, s * 10.5], [-8.5, s * 10.5], [27, s * 3], [22, s * 15]);
  }
  const bad = [];
  let walks = 0;
  for (const [a, b] of starts) {
    for (let k = 0; k < 24; k++) {
      const yaw = (k * Math.PI) / 12;
      const [x, z] = toWorld(a, b);
      let s = { x, y: walked(a, b), z, yaw, vx: 0, vz: 0, phase: 0 };
      assert.equal(store.inside(x, z), false, `starts inside at ${a}, ${b}`);
      const [nx, nz] = resolveCircle(x, z, MOVE.RADIUS, store.wallsNear(x, z));
      assert.ok(Math.hypot(nx - x, nz - z) < 1e-6, `starts in a wall at ${a}, ${b}`);
      // and it stands where it is put
      assert.ok(Math.abs(stepPlayer(s, { moveX: 0, moveZ: 0 }, yaw, 1 / 60, env).y - s.y) < 1e-6, `starts off the walked surface at ${a}, ${b}`);
      walks++;
      for (let i = 0, still = 0; i < 600; i++) {
        const n = stepPlayer(s, { moveX: 0, moveZ: 1, run: true }, yaw, 1 / 60, env);
        if (s.y - n.y > 0.2) { bad.push(`from ${a}, ${b} heading ${k * 15}: fell ${(s.y - n.y).toFixed(2)} at ${local(n).map(v => v.toFixed(2))}`); break; }
        // held by a wall, it stays held; well clear of the memorial there is only lawn: nothing more to see either way
        still = Math.abs(n.x - s.x) + Math.abs(n.z - s.z) < 1e-4 ? still + 1 : 0;
        s = n;
        if (still > 30 || Math.hypot(s.x - 156.4, s.z + 142.7) > 40) break;
      }
    }
  }
  assert.ok(walks > 1000, `${walks}`);
  assert.deepEqual(bad.slice(0, 6), [], `${bad.length} of ${walks} walks`);
});
