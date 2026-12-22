// Every mapped path near the memorial can still be walked: no wall of the model stands on it or beside a player on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, groundAt, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import warMemorial, { toWorld, toLocal } from '../../src/landmarks/war-memorial.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const NEAR = 45; // metres from the middle of the memorial

// The mapped paths that cannot be walked from end to end, each by its two ends in the model's frame, with the reason.
// `where` says which stretch the reason covers: anywhere else on the same path still has to be clear.
const onStair = (a, b) => a > -4.6 && a < 21 && Math.abs(b) > 8.5 && Math.abs(b) < 16.5;
const STAIR = 'the mapped line of a side stair: the model\'s own stair stands for it (walked by its own test), and the line runs partly under its kerbs and the wall behind the end steps';
const REASONS = [
  { path: '-5,-10 to 15,-12', where: onStair, why: STAIR },
  { path: '15,-12 to 23,-15', where: onStair, why: STAIR },
  { path: '-5,12 to 16,14', where: onStair, why: STAIR },
  { path: '16,14 to 20,14', where: onStair, why: STAIR },
  { path: '20,14 to 32,20', where: (a, b) => a < 21 && onStair(a, b), why: STAIR },
  { path: '-4,0 to 0,0', where: (a, b) => a > -0.6 && Math.abs(b) < 1.2, why: 'it ends at the chapel door, which is closed' },
];

test('every mapped path near the memorial is clear of its walls, across its painted width, both ways', () => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  const store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  const paths = [];
  for (const f of readdirSync(`${data}t/`).filter(n => n.endsWith('.json'))) {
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
  const env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, walls),
    surfaces: () => decks,
    worldBounds: store.worldBounds,
  };

  const blocked = [], excused = new Set();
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
        let next = 1, held = null;
        for (let i = 0; i < 6000 && next < line.length && !held; i++) {
          const [fx, fz] = line[next - 1], [gx, gz] = line[next];
          if (Math.hypot(gx - s.x, gz - s.z) < 0.25) { next++; continue; }
          s = stepPlayer(s, { moveX: 0, moveZ: 1 }, Math.atan2(gx - s.x, -(gz - s.z)), 1 / 60, env);
          // pushed off the line by a wall
          const [nx, nz] = resolveCircle(s.x, s.z, 0.36, walls);
          if (Math.hypot(nx - s.x, nz - s.z) > 1e-3) held = [s.x, s.z];
        }
        if (!held && next < line.length) held = [s.x, s.z];
        if (!held) continue;
        const reason = REASONS.findIndex(r => r.path === name && r.where(...toLocal(...held)));
        if (reason >= 0) excused.add(reason);
        else blocked.push(`${kind} ${name} (${(share * width).toFixed(2)} m to one side): held at ${toLocal(...held).map(v => v.toFixed(1))}`);
      }
    }
  }
  assert.deepEqual([...new Set(blocked)], [], 'blocked paths');
  assert.equal(excused.size, REASONS.length, 'a reason that excuses nothing should go');
});
