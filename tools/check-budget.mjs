// Measures the first load of the built site: everything in dist/ except dist/data/t/ and dist/data/photo/ (the aerial
// photo, asked for only when its button is pressed), plus the .h.bin and .json files of the 25 tiles around the spawn tile.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nearSet, tileOf } from '../src/shared/tilegrid.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const config = JSON.parse(readFileSync(join(root, 'world.config.json'), 'utf8'));
const LIMIT = 15, WARN = 5;
const MB = 1024 * 1024;

if (!existsSync(dist)) {
  console.error('dist/ does not exist. Run "npm run build" first.');
  process.exit(1);
}

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

const tilesDir = join(dist, 'data', 't');
const [stx, stz] = tileOf(0, 0);
const near = new Set(nearSet(stx, stz, 2, config.tileRange).flatMap((k) => [join(tilesDir, `${k}.h.bin`), join(tilesDir, `${k}.json`)]));
// a sum over whatever is there would get smaller, and pass, when the game's data is missing
const needed = ['index.html', 'data/manifest.json', 'data/far.bin', 'data/overview.json'].map((f) => join(dist, f));
const missing = [...needed, ...near].filter((f) => !existsSync(f));
if (missing.length) {
  for (const f of missing) console.error(`FAIL: missing ${f}`);
  process.exit(1);
}
const photoDir = join(dist, 'data', 'photo');
let total = 0, count = 0, tileBytes = 0;
for (const f of listFiles(dist)) {
  if (f.startsWith(photoDir)) continue;
  const inTiles = f.startsWith(tilesDir);
  if (inTiles && !near.has(f)) continue;
  const size = statSync(f).size;
  total += size;
  count++;
  if (inTiles) tileBytes += size;
}
const mb = total / MB;
console.log(`first load: ${count} files, ${mb.toFixed(2)} MB (${(tileBytes / MB).toFixed(2)} MB of it in the ${near.size / 2} spawn tiles); limit ${LIMIT} MB`);
if (mb > LIMIT) {
  console.error(`FAIL: first load is ${mb.toFixed(2)} MB, over the ${LIMIT} MB budget`);
  process.exit(1);
}
if (mb > WARN) console.warn(`warning: first load is ${mb.toFixed(2)} MB, over ${WARN} MB`);
