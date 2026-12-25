// Every mapped path near the memorial can still be walked: no wall of the model stands on it or beside a player on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, groundAt, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import warMemorial, { toWorld, toLocal } from '../../src/landmarks/war-memorial.js';
import { shippedTiles } from './shipped.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const NEAR = 45; // metres from the middle of the memorial

// The mapped paths that cannot be walked from end to end, each by its two ends in the model's frame, with the reason.
// The mapped lines of the two side stairs. The model's stairs are a mirrored pair, so these run partly on their kerbs:
// on these lines a kerb or the wall behind the end steps may be met and slid along, and may stop the walker above the
// foot of the stair. Nothing else may be met, and nothing may stop anyone at the foot.
const STAIR_LINES = ['-5,-10 to 15,-12', '15,-12 to 23,-15', '-5,12 to 16,14', '16,14 to 20,14', '20,14 to 32,20'];
const FOOT = -2.5; // a, above the foot of a side stair
// The one other path that cannot be walked to its end, and where: it ends at the chapel door, which is closed.
const AT_DOOR = { path: '-4,0 to 0,0', where: (a, b) => a > -0.6 && Math.abs(b) < 1.2 };

const stairB = a => (a < 15.3 ? 10.4 + (2.5 * (Math.max(a, -5) + 5)) / 20.3 : Math.max(12.25, 12.9 - (0.65 * (a - 15.3)) / 4.7));
// Is this ring of the walls a side stair's kerb, or a piece of the wall behind its end steps?
const ofStair = ring => {
  const corners = [];
  for (let i = 0; i < ring.length; i += 2) corners.push(toLocal(ring[i], ring[i + 1]));
  const kerb = corners.every(([a, b]) => Math.abs(Math.abs(b) - stairB(a)) > 1.19 && Math.abs(Math.abs(b) - stairB(a)) < 1.46 && a < 20.1);
  const endWall = corners.every(([a, b]) => a > 19.6 && a < 20.01 && Math.abs(b) > stairB(a) + 1.19);
  return kerb || endWall;
};

test('every mapped path near the memorial is clear of its walls, across its painted width, both ways', () => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  const store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  const paths = [];
  for (const f of shippedTiles()) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    store.addTile(key, { key, tx, tz, heights: new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`))), json, walls: [], records: [], ready: true });
    for (const p of json.p || []) {
      const points = [];
      for (let k = 0; k < p.pts.length; k += 2) points.push([tx * 256 + p.pts[k] / 10, tz * 256 + p.pts[k + 1] / 10]);
      // only the stretches that pass near
      const near = ([x0, z0], [x1, z1]) => {
        for (let t = 0; t <= 1; t += 0.02) {
          const [a, b] = toLocal(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
          if (Math.hypot(a - 10, b) < NEAR) return true;
        }
        return false;
      };
      let run = [];
      const end = () => { if (run.length > 1) paths.push({ kind: p.k, width: p.w, points: run }); run = []; };
      for (let i = 1; i < points.length; i++) {
        if (!near(points[i - 1], points[i])) { end(); continue; }
        if (!run.length) run.push(points[i - 1]);
        run.push(points[i]);
      }
      end();
    }
  }
  assert.ok(paths.length > 20, `${paths.length} paths`);
  // the model's walls alone, and its decks to stand on
  const module_ = { heightAt: store.heightAt };
  const rings = warMemorial.collision(module_), decks = warMemorial.surfaces(module_);
  const walls = [buildTileWalls([{ rings, gaps: [] }], { a: [] }, 0, 0)];
  // the trunks round about are solid too, by the same rule as in the game, which looks at the walls of the tiles
  for (const f of shippedTiles()) store.tile(f.slice(0, -5)).walls = walls[0];
  const touched = (x, z) => rings.filter(ring => {
    const [nx, nz] = resolveCircle(x, z, MOVE.RADIUS + 0.01, [buildTileWalls([{ rings: [ring], gaps: [] }], { a: [] }, 0, 0)]);
    return Math.hypot(nx - x, nz - z) > 1e-6;
  });
  assert.ok(rings.filter(ofStair).length > 20, `${rings.filter(ofStair).length} rings of the stairs`);
  const env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, walls, store.trunksNear(x, z)),
    surfaces: () => decks,
    worldBounds: store.worldBounds,
  };

  const blocked = [];
  let atDoor = false;
  for (const { kind, width, points } of paths) {
    const name = [points[0], points.at(-1)].map(p => toLocal(...p).map(Math.round).join(',')).join(' to ');
    for (const way of [points, [...points].reverse()]) {
      // the middle, and as far to each side as keeps the whole of a player on the painted width
      for (const share of [-1, 0, 1].map(side => side * (0.5 - MOVE.RADIUS / width))) {
        // the line a share of the painted width to one side
        const line = way.flatMap((p, i) => [i ? [way[i - 1], p] : null, i < way.length - 1 ? [p, way[i + 1]] : null].filter(Boolean).map(([q, r]) => {
          const dx = r[0] - q[0], dz = r[1] - q[1], l = Math.hypot(dx, dz) || 1;
          return [p[0] - (dz / l) * width * share, p[1] + (dx / l) * width * share];
        }));
        let [x, z] = line[0];
        let s = { x, z, y: groundAt(x, z, store.heightAt(x, z), store.heightAt, decks), yaw: 0, vx: 0, vz: 0, phase: 0 };
        let next = 1, held = null, still = 0;
        const stairLine = STAIR_LINES.includes(name);
        for (let i = 0; i < 6000 && next < line.length && !held; i++) {
          const [fx, fz] = line[next - 1], [gx, gz] = line[next];
          if (Math.hypot(gx - s.x, gz - s.z) < 0.25) { next++; continue; }
          const before = s;
          s = stepPlayer(s, { moveX: 0, moveZ: 1 }, Math.atan2(gx - s.x, -(gz - s.z)), 1 / 60, env);
          // pushed off the line by a wall
          const [nx, nz] = resolveCircle(s.x, s.z, MOVE.RADIUS + 0.01, walls);
          if (Math.hypot(nx - s.x, nz - s.z) <= 1e-3) continue;
          if (!stairLine || !touched(s.x, s.z).every(ofStair)) held = [s.x, s.z];
          else {
            // sliding along a kerb is walking; standing still against it is being stopped
            still = Math.hypot(s.x - before.x, s.z - before.z) < 0.004 ? still + 1 : 0;
            if (still > 30) break;
          }
        }
        if (!held && next < line.length) {
          if (stairLine && touched(s.x, s.z).every(ofStair) && toLocal(s.x, s.z)[0] > FOOT) continue;
          held = [s.x, s.z];
        }
        if (!held) continue;
        if (AT_DOOR.path === name && AT_DOOR.where(...toLocal(...held))) atDoor = true;
        else blocked.push(`${kind} ${name} (${(share * width).toFixed(2)} m to one side): held at ${toLocal(...held).map(v => v.toFixed(1))}`);
      }
    }
  }
  assert.deepEqual([...new Set(blocked)], [], 'blocked paths');
  assert.ok(atDoor, 'the door no longer stops the path that ends at it');

  // at the foot of the south-east stair, whoever holds forward on the mapped walk, or straight along it, goes up
  for (const [from, to] of [[[-5.3, 11.8], [15.8, 14.1]], [[-7, 11.85], [30, 11.85]]]) {
    const [x, z] = toWorld(...from), [tx, tz] = toWorld(...to);
    const yaw = Math.atan2(tx - x, -(tz - z));
    let s = { x, z, y: groundAt(x, z, store.heightAt(x, z), store.heightAt, decks), yaw, vx: 0, vz: 0, phase: 0 };
    for (let i = 0; i < 600; i++) s = stepPlayer(s, { moveX: 0, moveZ: 1 }, yaw, 1 / 60, env);
    assert.ok(toLocal(s.x, s.z)[0] > 8 && s.y > 5.5, `from ${from}: at ${toLocal(s.x, s.z).map(v => v.toFixed(2))}, ${s.y.toFixed(2)} up`);
  }
});
