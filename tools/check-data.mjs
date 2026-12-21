import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPack } from '../src/shared/binpack.js';
import { tileKey } from '../src/shared/tilegrid.js';
import { G, config } from './lib/terrain.mjs';

const DATA = fileURLToPath(new URL('../public/data/', import.meta.url));
const problems = [];
const fail = (m) => problems.push(m);

const manifest = JSON.parse(readFileSync(`${DATA}manifest.json`, 'utf8'));
const { tx0, tz0, tx1, tz1 } = config.tileRange;
if (JSON.stringify(manifest.tileRange) !== JSON.stringify(config.tileRange)) fail('manifest.json tileRange differs from world.config.json');
const keys = [];
for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) keys.push(tileKey(tx, tz));
const M = G.samplesPerTile;

// terrain
const tiles = new Map();
const on = readdirSync(`${DATA}t`).filter((f) => f.endsWith('.h.bin')).sort();
if (on.length !== G.tileCount) fail(`expected ${G.tileCount} height files, found ${on.length}`);
for (const k of keys) {
  const f = `${DATA}t/${k}.h.bin`;
  if (!existsSync(f)) { fail(`missing ${k}.h.bin`); continue; }
  const b = readFileSync(f);
  if (b.length !== G.tileBytes) { fail(`${k}.h.bin is ${b.length} bytes, expected ${G.tileBytes}`); continue; }
  tiles.set(k, new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
}
const mk = Object.keys(manifest.tiles).sort().join();
if (mk !== [...keys].sort().join()) fail(`manifest.json does not list the same ${G.tileCount} tile keys as the height files`);

let min = Infinity, max = -Infinity;
for (const [k, h] of tiles) {
  for (const v of h) { if (v < min) min = v; if (v > max) max = v; }
  const [tx, tz] = k.split('_').map(Number);
  const east = tiles.get(tileKey(tx + 1, tz));
  if (east) for (let j = 0; j < M; j++) if (h[j * M + M - 1] !== east[j * M]) { fail(`edge mismatch between ${k} and east neighbour at row ${j}`); break; }
  const south = tiles.get(tileKey(tx, tz + 1));
  if (south) for (let i = 0; i < M; i++) if (h[(M - 1) * M + i] !== south[i]) { fail(`edge mismatch between ${k} and south neighbour at column ${i}`); break; }
}
if (tiles.size && (min < -6000 || max > 9000)) fail(`heights outside -60 m to 90 m: ${min / 100} to ${max / 100}`);

// far.bin against tiles
if (existsSync(`${DATA}far.bin`)) {
  const { meta, arrays } = readPack(readFileSync(`${DATA}far.bin`));
  const n = meta.n;
  if (n !== G.farN || arrays.h.length !== n * n) fail('far.bin h has the wrong size');
  else if (tiles.size === G.tileCount) {
    let bad = 0;
    const size = config.tileSize;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = meta.x0 + i * meta.farStep, z = meta.z0 + j * meta.farStep;
        const tx = Math.min(Math.floor(x / size), tx1), tz = Math.min(Math.floor(z / size), tz1);
        const t = tiles.get(tileKey(tx, tz));
        const v = t[((z - tz * size) / config.nearStep) * M + (x - tx * size) / config.nearStep];
        if (arrays.h[j * n + i] !== v) bad++;
      }
    }
    if (bad) fail(`${bad} far.bin heights differ from the tile samples`);
  }
} else fail('far.bin is missing');

const origin = tiles.get('0_0')?.[0];
if (origin !== 0) fail(`height at the origin is ${origin} cm, expected 0`);

const abs = (cm) => (manifest.originElevM + cm / 100).toFixed(2);
console.log(`origin height: ${manifest.originElevM} m above sea level (tile 0_0 sample 0 = ${origin} cm)`);
console.log(`minimum: ${min / 100} m relative (${abs(min)} m above sea level)`);
console.log(`maximum: ${max / 100} m relative (${abs(max)} m above sea level)`);
console.log(`relief: ${((max - min) / 100).toFixed(2)} m over ${tiles.size} tiles`);
if (problems.length) {
  for (const p of problems) console.error(`FAIL: ${p}`);
  process.exit(1);
}
console.log('check:data OK');
