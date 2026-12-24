// node tools/compare-data.mjs <git ref>: what a new bake changed in the tiles of an earlier one. It fails when a height
// file or the origin elevation differs; every other difference of a tile is printed, to be traced
// to a map edit or a rule.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { differences } from './lib/compare.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const ref = process.argv[2];
if (!ref) {
  console.error('usage: node tools/compare-data.mjs <git ref>');
  process.exit(2);
}
const old = (file) => execFileSync('git', ['show', `${ref}:public/data/${file}`], { cwd: root, maxBuffer: 1 << 28 });
const now = (file) => (existsSync(`${root}public/data/${file}`) ? readFileSync(`${root}public/data/${file}`) : null);

const before = JSON.parse(old('manifest.json')), after = JSON.parse(now('manifest.json'));
const problems = [];
if (before.originElevM !== after.originElevM) problems.push(`origin elevation ${before.originElevM} is now ${after.originElevM}`);

let changed = 0;
const keys = Object.keys(before.tiles);
for (const key of keys) {
  const heights = now(`t/${key}.h.bin`), json = now(`t/${key}.json`);
  if (!heights || !json) { problems.push(`${key} is gone`); continue; }
  const same = old(`t/${key}.h.bin`).equals(heights);
  if (!same) problems.push(`the heights of ${key} differ`);
  const b = JSON.parse(json);
  const lines = differences(JSON.parse(old(`t/${key}.json`)), b);
  if (lines.length) changed++;
  console.log(`${key}: heights ${same ? 'equal' : 'DIFFER'}, ${b.b.length} buildings, ${b.t.length / 4} trees${lines.length ? '' : ', nothing changed'}`);
  for (const line of lines) console.log(`  ${line}`);
}
console.log(`${changed} of ${keys.length} tiles changed; origin elevation ${after.originElevM} m`);
if (problems.length) {
  for (const p of problems) console.error(`FAIL: ${p}`);
  process.exit(1);
}
