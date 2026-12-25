// Every entry there is, against the shipped tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { FRONTS } from '../../src/realistic/fronts-data.js';
import { frontsById, frontLine, frontDress, frontRecord, addFront } from '../../src/realistic/fronts.js';
import { LAYER } from '../../src/realistic/rules.js';
import { surroundings } from '../../src/realistic/site.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, segmentHit } from '../../src/shared/collide.js';
import { pointInRings } from '../../src/shared/poly.js';
import { TILE_SIZE } from '../../src/shared/tilegrid.js';
import style from '../../src/styles/realistic.js';
import { drawn, all, geometry } from './front-kit.js';
import { rgb } from '../../src/world/batch.js';
import { ruleFront } from '../../src/realistic/fronts-data/rule.js';
import { rayTree } from './rays.js';
import { MeshBasicMaterial } from 'three';
import { buildRealisticTile } from '../../src/realistic/index.js';
import { config } from '../../tools/lib/terrain.mjs';

const url = (tx, tz) => new URL(`../../public/data/t/${tx}_${tz}.json`, import.meta.url);
const tiles = new Map();
const tile = (tx, tz) => {
  if (!tiles.has(`${tx}_${tz}`)) tiles.set(`${tx}_${tz}`, existsSync(url(tx, tz)) ? JSON.parse(readFileSync(url(tx, tz), 'utf8')) : null);
  return tiles.get(`${tx}_${tz}`);
};
const around = surroundings({ json: (key) => tile(...key.split('_').map(Number)) ?? undefined });

// The entry's building and the tile it is in: the one its wall is in, or a neighbour.
function found(e) {
  const [x, z] = e.walls[0], tx = Math.floor(x / TILE_SIZE), tz = Math.floor(z / TILE_SIZE);
  for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const json = tile(tx + dx, tz + dz);
    if (!json) continue;
    const rec = decodeBuildings(json, tx + dx, tz + dz, () => 0).find((r) => r.id === e.id);
    if (rec) return { rec, tx: tx + dx, tz: tz + dz };
  }
  return null;
}
const entries = FRONTS.map((e) => ({ e, ...found(e) }));
const name = (e) => `${e.at} (${e.id})`;
const paving = ({ rec, tx, tz }) => (x, z) => around(tx, tz).paving(x, z, rec.base);

test('every front finds its wall in the shipped tiles, listed left to right seen from outside', () => {
  assert.ok(FRONTS.length >= 5);
  for (const { e, rec } of entries) {
    assert.ok(rec, `${name(e)}: no such building`);
    const line = frontLine(e, rec);
    assert.ok(line, `${name(e)}: no such wall`);
    for (const [lx, lz, rx, rz] of e.walls) {
      const L = Math.hypot(rx - lx, rz - lz), nx = -(rz - lz) / L, nz = (rx - lx) / L, mx = (lx + rx) / 2, mz = (lz + rz) / 2;
      assert.ok(!pointInRings(rec.rings, mx + nx * 0.8, mz + nz * 0.8) && pointInRings(rec.rings, mx - nx * 0.8, mz - nz * 0.8), `${name(e)}: right to left`);
      assert.ok(line.pieces.some((p) => Math.hypot(p.lx - lx, p.lz - lz) < 1) && line.pieces.some((p) => Math.hypot(p.rx - rx, p.rz - rz) < 1),
        `${name(e)}: the outline runs on past an end of its wall`);
    }
    for (let i = 1; i < e.walls.length; i++) {
      const [lx, lz, rx, rz] = e.walls[i - 1], [x, z] = e.walls[i];
      assert.ok((x - rx) * (rx - lx) + (z - rz) * (rz - lz) > -1, `${name(e)}: walls out of order`);
    }
  }
});

test('no two entries share a piece of wall', () => {
  const pieces = entries.flatMap(({ e, rec }) => frontLine(e, rec).pieces.map((p) => ({ ...p, e })));
  for (const [i, p] of pieces.entries()) {
    for (const q of pieces.slice(i + 1)) {
      if (p.nx * q.nx + p.nz * q.nz < 0.99 || Math.abs((q.lx - p.lx) * p.nx + (q.lz - p.lz) * p.nz) > 0.3) continue;
      const s = (x, z) => (x - p.lx) * p.nz - (z - p.lz) * p.nx;
      const shared = Math.min(p.len, s(q.rx, q.rz)) - Math.max(0, s(q.lx, q.lz));
      assert.ok(shared < 0.3, `${name(p.e)} and ${name(q.e)} share ${shared.toFixed(1)} m`);
    }
  }
});

test('every entry is whole: its shares sum to 1 and every colour and layer key exists', () => {
  const colour = (key, e) => key == null || assert.ok(style.fronts[key], `${name(e)}: no colour ${key}`);
  const wall = (w, e) => { if (w == null) return; assert.ok(w[0] in LAYER, `${name(e)}: no layer ${w[0]}`); colour(w[1], e); };
  for (const e of FRONTS) {
    assert.ok(['photo', 'part', 'record', 'rule'].includes(e.from) && Array.isArray(e.filled), `${name(e)}: from and filled`);
    if (e.from === 'rule') assert.equal(e.extras.length, 0, `${name(e)}: a rule front has no extras`);
    assert.ok(Math.abs(e.units.reduce((s, u) => s + u.w, 0) - 1) < 0.001, `${name(e)}: unit shares`);
    wall(e.wall, e);
    wall(e.face, e);
    colour(e.trim, e);
    for (const key of [e.porch?.colour, e.porch?.rail]) colour(key, e);
    for (const g of e.upper ?? []) {
      assert.ok(['sash', 'dark', 'hall', 'tall', 'blank'].includes(g.type), `${name(e)}: window type ${g.type}`);
      colour(g.awning?.colour, e);
    }
    assert.ok(['none', 'band', 'deep', 'bracket', 'pent', 'mansard'].includes(e.cornice), `${name(e)}: cornice`);
    for (const u of e.units) {
      assert.ok(['recess', 'panes', 'mansard', 'wall', 'boarded', 'arches', 'porch'].includes(u.shop), `${name(e)}: shop ${u.shop}`);
      wall(u.wall, e);
      for (const key of [u.bulkhead, u.band, u.awning?.colour, u.awning?.stripe, u.casing, u.plaque]) colour(key, e);
    }
  }
});

// Each entry's front alone, on its own building over its own paving.
function front(it, detail) {
  const list = frontsById(FRONTS).get(it.e.id), rec = frontRecord(it.rec, list), { B, dress } = drawn(rec), from = B.n;
  const tris = addFront(B, 0, rec, it.e, frontDress(dress, list), { paving: paving(it), detail });
  return { B, from, tris };
}

test('all fronts together stay under the budget', () => {
  for (const [detail, most] of [[1, 30000], [0, 18000]]) {
    let sum = 0;
    for (const it of entries) {
      const { tris } = front(it, detail);
      const own = it.e.extras.includes('theatre') ? (detail ? 1600 : 1100) : 900;
      assert.ok(tris > 0 && tris <= own, `${name(it.e)}: ${tris} triangles`);
      sum += tris;
    }
    assert.ok(sum < most, `${sum} triangles`);
  }
});

test('nothing below 2.5 m is over 0.25 m out, and nothing over 1.5 m (the marquee 1.8)', () => {
  for (const it of entries) {
    const { B, from } = front(it, 1), pave = paving(it), ring = it.rec.rings[0];
    const far = it.e.extras.includes('theatre') ? 1.8 : 1.5;
    for (const p of all(B, from)) {
      if (pointInRings(it.rec.rings, p.x, p.z)) continue;
      let reach = Infinity; // to the nearest point of the outline, across the pieces of the front
      for (let i = 0; i < ring.length; i += 2) {
        const ax = ring[i], az = ring[i + 1], dx = ring[(i + 2) % ring.length] - ax, dz = ring[(i + 3) % ring.length] - az;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
        reach = Math.min(reach, Math.hypot(p.x - ax - dx * t, p.z - az - dz * t));
      }
      assert.ok(reach <= far + 0.001, `${name(it.e)}: ${reach.toFixed(2)} m out`);
      if (reach > 0.251) assert.ok(p.y >= pave(p.x, p.z) + 2.5 - 0.02, `${name(it.e)}: ${reach.toFixed(2)} m out only ${(p.y - pave(p.x, p.z)).toFixed(2)} m up`);
    }
  }
});

// The fronts of the tables to come that run over two or three pieces of wall, by their real walls, left to right.
const STEPPED = [
  ['w54789331', [[785.1, -143.3, 789.9, -137.6], [790.4, -135, 793.9, -130.8], [795.1, -131.8, 799.6, -126.7]]],
  ['w32935302', [[503, -240.6, 500.9, -238.9], [502.1, -237.4, 499.1, -235]]],
  ['w54789333', [[757.2, -182.3, 761.3, -177.6], [759.9, -176.4, 764.8, -170.8]]],
  ['w1444465835', [[545.6, -459.1, 548.8, -455.3], [553.8, -456.1, 560.2, -448.7]]],
];
const unit = (over) => ({ w: 1, shop: 'recess', door: 0, transom: 'bar', bulkhead: null, band: null, awning: null, ...over });
const wood = rgb(style.fronts.darkWood);

function stepped([id, walls], units) {
  const e = ruleFront(id, id, walls, { units }), it = found(e);
  const { B, dress } = drawn(it.rec), from = B.n;
  addFront(B, 0, it.rec, e, frontDress(dress, [e]), { paving: paving(it), detail: 1 });
  return { B, from, line: frontLine(e, it.rec), pave: paving(it), rec: it.rec };
}

test('a unit over several pieces of wall has one door', () => {
  for (const wall of STEPPED) {
    for (const door of [-1, 0, 1]) {
      const { B, from } = stepped(wall, [unit({ door })]);
      const leaves = all(B, from).filter((p, i) => Math.abs(B.C[3 * (from + i)] - wood[0]) < 1e-6 && Math.abs(B.C[3 * (from + i) + 1] - wood[1]) < 1e-6).length / 4;
      assert.equal(leaves, 2, `${wall[0]}, door ${door}: ${leaves} leaves`);
    }
  }
});

test('nothing of the drawn wall is left standing before a ground floor', () => {
  for (const wall of STEPPED) {
    const { B, line, pave } = stepped(wall, [unit({ shop: 'wall', door: null })]);
    const cast = rayTree(geometry(B));
    for (const p of line.pieces) {
      for (let s = 0.02; s < p.len; s += 0.05) {
        const x = p.lx + (p.rx - p.lx) * (s / p.len), z = p.lz + (p.rz - p.lz) * (s / p.len);
        const hit = cast([x + p.nx, pave(x + p.nx * 0.6, z + p.nz * 0.6) + 1.5, z + p.nz], [-p.nx, 0, -p.nz], 5);
        assert.ok(Math.abs(hit.front - 1) < 0.005, `${wall[0]}: a wall ${(1 - hit.front).toFixed(3)} m out at ${(p.s0 + s).toFixed(2)} along`);
      }
    }
  }
});

test('no slot is left where a unit ends just past a piece', () => {
  for (const wall of STEPPED) {
    const { line } = stepped(wall, [unit()]);
    for (const past of [-0.04, 0.02, 0.04]) {
      const w = (line.pieces[1].s0 + past) / line.len;
      const { B, pave } = stepped(wall, [unit({ w, shop: 'panes', door: null }), unit({ w: 1 - w, shop: 'wall', door: null })]);
      const cast = rayTree(geometry(B));
      for (const p of line.pieces) {
        for (let s = 0.011; s < p.len; s += 0.05) {
          const x = p.lx + (p.rx - p.lx) * (s / p.len), z = p.lz + (p.rz - p.lz) * (s / p.len);
          for (const up of [0.3, 1.5, 2.8]) {
            const hit = cast([x + p.nx, pave(x + p.nx * 0.6, z + p.nz * 0.6) + up, z + p.nz], [-p.nx, 0, -p.nz], 5);
            assert.ok(hit.front < 1.05, `${wall[0]}, ${past} past: a slot at ${(p.s0 + s).toFixed(2)} along, ${up} up`);
          }
        }
      }
    }
  }
});

// the walls the player meets, against what the front draws over them
test('where a building has a passage, its front is open where walking is and shut where walking is not', () => {
  let open = 0;
  for (const it of entries.filter(({ rec }) => rec.gaps.length)) {
    // decoded on flat ground here, so the passage's ceiling is set over the building's own base
    const rec = { ...it.rec, gaps: it.rec.gaps.map((g) => ({ ...g, ceil: it.rec.base + g.c })) };
    const walls = buildTileWalls([rec], null, it.tx, it.tz), pave = paving(it);
    for (const detail of [1, 0]) {
      const cast = rayTree(geometry(front({ ...it, rec }, detail).B));
      for (const p of frontLine(it.e, it.rec).pieces) {
        const tx = p.nz, tz = -p.nx, at = (s, o) => [p.lx + tx * s + p.nx * o, p.lz + tz * s + p.nz * o];
        const walks = (s) => segmentHit(...at(s, 1), ...at(s, -1), [walls]) === null;
        for (let s = 0.2; s < p.len - 0.2; s += 0.1) {
          const through = walks(s);
          if (walks(s - 0.15) !== through || walks(s + 0.15) !== through) continue; // at a jamb
          if (through) open++;
          for (const up of [0.3, 1.5, 2.4]) {
            const [x, z] = at(s, 1), y = pave(...at(s, 0.3)) + up;
            const hit = cast([x, y, z], [-p.nx, 0, -p.nz], 4).front;
            // a recess stands up to 2 m behind its wall
            if (through) assert.ok(!(hit < 1.6), `${name(it.e)}: shut across the passage, ${s.toFixed(1)} m along, ${up} up`);
            else assert.ok(hit < 3.1, `${name(it.e)}: open where the wall stands, ${s.toFixed(1)} m along, ${up} up`);
          }
        }
      }
    }
  }
  assert.ok(open > 20, 'no front with a passage through it was looked at');
});

// The whole building as the game draws it, its fronts and everything by rule.
function whole(id) {
  const it = entries.find(({ e }) => e.id === id);
  const data = { tx: it.tx, tz: it.tz, records: [it.rec], json: tile(it.tx, it.tz) };
  const mesh = buildRealisticTile(data, new Set(), {
    heightAt: () => it.rec.base, around, campus: config.campus, plain: [], detail: 1, material: new MeshBasicMaterial(), fronts: frontsById(FRONTS),
  });
  const line = frontLine(it.e, it.rec), P = mesh.geometry.attributes.position.array;
  const mid = paving(it)((line.pieces[0].lx + line.pieces.at(-1).rx) / 2, (line.pieces[0].lz + line.pieces.at(-1).rz) / 2);
  return { it, mesh, line, P, mid };
}

test('nothing of the building at 418 North Main stands above its parapet', () => {
  const { it, P, mid } = whole('w1444465835');
  let high = -Infinity;
  for (let i = 1; i < P.length; i += 3) high = Math.max(high, P[i]);
  // the coping rides 18 cm on the parapet
  assert.ok(high <= mid + it.e.top + 0.25, `${(high - mid).toFixed(2)} m over the paving, the parapet at ${it.e.top}`);
});

test('the roof of 418 North Main is closed and level behind its parapet', () => {
  const { it, mesh, mid } = whole('w1444465835'), cast = rayTree(mesh.geometry), ring = it.rec.rings[0];
  const xs = ring.filter((_, i) => i % 2 === 0), zs = ring.filter((_, i) => i % 2 === 1);
  let looked = 0;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.4) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.4) {
      if (![[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].every(([a, b]) => pointInRings(it.rec.rings, x + a, z + b))) continue;
      const h = cast([x, mid + 12, z], [0, -1, 0], 30), y = mid + 12 - h.front;
      assert.ok(y > mid + it.e.top - 0.85 && y < mid + it.e.top + 0.25, `${(y - mid).toFixed(2)} m at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      looked++;
    }
  }
  assert.ok(looked > 500, `${looked} points`);
});

test('the storey set back at 100 and 102 North Main has one straight top and windows of its own', () => {
  for (const id of ['w1454076407', 'w1454076410']) {
    const { it, mesh, line, P, mid } = whole(id), [p] = line.pieces;
    const tx = (p.rx - p.lx) / p.len, tz = (p.rz - p.lz) / p.len;
    const at = (s, o, y) => [p.lx + tx * s + p.nx * o, y, p.lz + tz * s + p.nz * o];
    const out = (i) => (P[i] - p.lx) * p.nx + (P[i + 2] - p.lz) * p.nz;
    let high = -Infinity;
    for (let i = 0; i < P.length; i += 3) if (out(i) < -2.8 && out(i) > -3.6) high = Math.max(high, P[i + 1]);
    assert.ok(high > mid + it.e.top + 1, `${it.e.at}: no storey behind the front`);
    // rays from over the front toward the storey, from just over the front to just under its highest point, all along:
    // no tab, and no notch with the sky through it where the roof behind is lower
    const cast = rayTree(mesh.geometry), low = mid + it.e.top + 0.2;
    for (let s = 0.1; s < p.len; s += 0.3) {
      for (let y = low; y < high; y += 0.2) {
        const h = cast(at(s, -1.5, Math.min(y, high - 0.05)), [-p.nx, 0, -p.nz], 2.5);
        assert.ok(Math.min(h.front, h.back) < 2.5, `${it.e.at}: open at ${s.toFixed(1)} m along, ${(y - mid).toFixed(1)} m up`);
      }
    }
    const G = mesh.geometry.attributes.color.array, glass = drawn(it.rec).dress.glass.col;
    let panes = 0;
    for (let i = 0; i < P.length; i += 3) {
      if (out(i) < -2.8 && out(i) > -3.1 && P[i + 1] > mid + it.e.top && glass.every((v, k) => Math.abs(G[i + k] - v) < 1e-4)) panes++;
    }
    assert.ok(panes >= it.e.back.count * 4, `${it.e.at}: ${panes} corners of glass`);
  }
});
