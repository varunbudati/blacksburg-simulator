// node tools/compare-data.mjs <git ref or data folder> [new data folder]: what a new bake changed in the tiles of an earlier one. The roads
// reshape the ground beside them, so it fails only where a height moved that no road, walk or junction reaches, where
// protected ground moved, or where the origin elevation differs; every other difference is printed, to be traced to a
// map edit or a rule.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pointInRing } from '../src/shared/poly.js';
import { decodeRoads } from '../src/shared/road.js';
import { tileKey } from '../src/shared/tilegrid.js';
import { protectOf } from './lib/roads/protect.mjs';
import { differences } from './lib/compare.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const data = process.argv[3] ?? `${root}public/data`;
const ref = process.argv[2];
if (!ref) {
  console.error('usage: node tools/compare-data.mjs <git ref or data folder> [new data folder]');
  process.exit(2);
}
const folder = existsSync(ref) && statSync(ref).isDirectory();
const old = (file) => (folder ? readFileSync(`${ref}/${file}`) : execFileSync('git', ['show', `${ref}:public/data/${file}`], { cwd: root, maxBuffer: 1 << 28 }));
const now = (file) => (existsSync(`${data}/${file}`) ? readFileSync(`${data}/${file}`) : null);

const config = JSON.parse(readFileSync(`${root}world.config.json`, 'utf8'));
const { tileSize: SIZE, nearStep: STEP } = config;
const SIDE = SIZE / STEP + 1;
const roofsFile = `${root}tools/roofs.json`;
const roofs = existsSync(roofsFile) ? JSON.parse(readFileSync(roofsFile, 'utf8')).buildings : {};

const before = JSON.parse(old('manifest.json')), after = JSON.parse(now('manifest.json'));
const problems = [];
if (before.originElevM !== after.originElevM) problems.push(`origin elevation ${before.originElevM} is now ${after.originElevM}`);

// -- where the ground may move ---------------------------------------------------------------

// The reach of the bake's shaping: so far beyond a road's paved width, a walk's edge or a junction, and then the bank to
// the raw ground.
const BANK = 20, ROAD = 4, WALK = 4, POLY = 4;
const SLACK = 0.5;    // a record's lines are a little simpler than those the ground was shaped with
const PLAIN = 1;      // kept plain ground moves only this close to a road
const CELL = 32;
const EDGE_OF_TOWN = 32; // metres: a road outside the baked tiles has no record but can reach this far into them, and
                         // so far in goes a bank behind an edge brought down to the plain land beside it

const near = new Map(); // cell -> segments [ax, az, bx, bz, half, reach, isRoad]
const rings = new Map(); // cell -> junction rings
const cellsOf = (map, x0, z0, x1, z1, item) => {
  for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      const k = `${i},${j}`;
      (map.get(k) ?? map.set(k, []).get(k)).push(item);
    }
  }
};
const segment = (ax, az, bx, bz, half, beyond, isRoad) => {
  const reach = half + beyond + BANK + SLACK;
  cellsOf(near, Math.min(ax, bx) - reach, Math.min(az, bz) - reach, Math.max(ax, bx) + reach, Math.max(az, bz) + reach, [ax, az, bx, bz, half, reach, isRoad]);
};
function lay(r, tx, tz) {
  const { edges, polys, walks } = decodeRoads(r, tx, tz);
  for (const { line } of edges) {
    for (let i = 0; i + 1 < line.n; i++) {
      segment(line.x[i], line.z[i], line.x[i + 1], line.z[i + 1], Math.max(line.hl[i], line.hr[i], line.hl[i + 1], line.hr[i + 1]), ROAD, true);
    }
  }
  for (const w of walks) {
    const l = w.line;
    // the widest strip or paving anywhere on the piece: a paving can widen between two points of its line
    const wide = [...w.strip, ...w.pave].reduce((m, b) => Math.max(m, Math.abs(b[1])), 0);
    for (let i = 0; i + 1 < l.n; i++) segment(l.x[i], l.z[i], l.x[i + 1], l.z[i + 1], w.width / 2 + wide, WALK, false);
  }
  for (const p of polys) {
    const xs = p.p.filter((_, i) => !(i & 1)), zs = p.p.filter((_, i) => i & 1);
    cellsOf(rings, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), p.p);
    for (let i = 0; i < p.p.length; i += 2) {
      const j = (i + 2) % p.p.length;
      segment(p.p[i], p.p[i + 1], p.p[j], p.p[j + 1], 0, POLY, false);
    }
  }
}
const distance = (x, z, [ax, az, bx, bz]) => {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const segmentsAt = (x, z) => near.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
const reached = (x, z) => segmentsAt(x, z).some((s) => distance(x, z, s) <= s[5])
  || (rings.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some((r) => pointInRing(r, x, z));
const byRoad = (x, z) => segmentsAt(x, z).some((s) => s[6] && distance(x, z, s) <= s[4] + PLAIN + SLACK);

function isProtected(protect, x, z) {
  return protect.some(({ ring, pad }) => {
    if (pointInRing(ring, x, z)) return true;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (distance(x, z, [ring[j], ring[j + 1], ring[i], ring[i + 1]]) <= pad) return true;
    }
    return false;
  });
}

// -- the tiles -------------------------------------------------------------------------------

const keys = Object.keys(before.tiles);
const newTiles = new Map();
let burruss = null;
for (const key of keys) {
  const json = now(`t/${key}.json`);
  if (!json) continue;
  const tile = JSON.parse(json), [tx, tz] = key.split('_').map(Number);
  newTiles.set(key, tile);
  if (tile.r) lay(tile.r, tx, tz);
  const hall = tile.b.find((b) => b.id === 'r1074686');
  if (hall) burruss = hall.r[0].map((v, i) => v / 10 + (i % 2 ? tz : tx) * SIZE);
}
const protect = protectOf(burruss ? [burruss] : []);
const plain = config.plainGround ?? [];
const atEdge = (x, z) => [-EDGE_OF_TOWN, 0, EDGE_OF_TOWN].some((dx) => [-EDGE_OF_TOWN, 0, EDGE_OF_TOWN].some((dz) => !newTiles.has(tileKey(Math.floor((x + dx) / SIZE), Math.floor((z + dz) / SIZE)))));

const stray = new Map(), held = new Map(), edgeOfTown = new Map(); // "x, z" -> cm moved
let changed = 0, movedNodes = 0, most = 0;
const moved = { y: 0, rule: 0, scan: 0, scanFar: 0, none: 0, h: 0, g: 0 };
for (const key of keys) {
  const heights = now(`t/${key}.h.bin`), b = newTiles.get(key);
  if (!heights || !b) { problems.push(`${key} is gone`); continue; }
  const was = old(`t/${key}.h.bin`);
  const same = was.equals(heights);
  const [tx, tz] = key.split('_').map(Number);
  if (!same) {
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const by = heights.readInt16LE(2 * (j * SIDE + i)) - was.readInt16LE(2 * (j * SIDE + i));
        if (!by) continue;
        const x = tx * SIZE + i * STEP, z = tz * SIZE + j * STEP, at = `${x}, ${z}`;
        movedNodes++;
        most = Math.max(most, Math.abs(by));
        if (isProtected(protect, x, z) || (plain.some((ring) => pointInRing(ring, x, z)) && !byRoad(x, z))) held.set(at, by);
        else if (!reached(x, z)) (atEdge(x, z) ? edgeOfTown : stray).set(at, by);
      }
    }
  }
  const a = JSON.parse(old(`t/${key}.json`));
  const wasB = new Map(a.b.map((x) => [x.id, x])), is = new Map(b.b.map((x) => [x.id, x]));
  const lines = differences(a, b);
  const both = [...is.keys()].filter((id) => wasB.has(id));
  for (const id of both) {
    const p = wasB.get(id), q = is.get(id);
    if (p.h !== q.h) moved.h++;
    if (JSON.stringify(p.g) !== JSON.stringify(q.g)) moved.g++;
    if (p.y === q.y && p.y0 === q.y0) continue;
    moved.y++;
    if (!q.f) moved.none++;
    else if (roofs[id]?.from === 'scan') { moved.scan++; if (Math.abs(q.y - p.y) > 0.5) moved.scanFar++; } else moved.rule++;
  }
  if (lines.length) changed++;
  console.log(`${key}: heights ${same ? 'equal' : 'differ'}, ${b.b.length} buildings, ${b.t.length / 4} trees${lines.length ? '' : ', nothing changed'}`);
  for (const line of lines) console.log(`  ${line}`);
}
console.log(`${changed} of ${keys.length} tiles changed; origin elevation ${after.originElevM} m`);
console.log(`heights: ${movedNodes} nodes moved, the most by ${(most / 100).toFixed(2)} m`);
console.log(`buildings: ${moved.y} changed y or y0 (${moved.scan} with a scan roof, ${moved.scanFar} of those moved over 0.5 m; ${moved.rule} with another roof, to be made again; ${moved.none} without a roof); ${moved.h} changed h, ${moved.g} a passage`);
const show = (map) => [...map].sort((p, q) => Math.abs(q[1]) - Math.abs(p[1])).slice(0, 8).map(([at, by]) => `${at} by ${(by / 100).toFixed(2)} m`).join('; ');
if (edgeOfTown.size) console.log(`at the edge of the baked tiles, where a road outside has no record: ${edgeOfTown.size} nodes (${show(edgeOfTown)})`);
if (held.size) problems.push(`${held.size} nodes of protected ground moved (${show(held)})`);
if (stray.size) problems.push(`${stray.size} nodes moved farther than their reach from every road, walk and junction (${show(stray)})`);
if (problems.length) {
  for (const p of problems) console.error(`FAIL: ${p}`);
  process.exit(1);
}
