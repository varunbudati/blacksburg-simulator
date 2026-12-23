// Fails if the built site contains absolute URLs, which break under /blacksburg-simulator/, or lacks the licence notices.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { absoluteUrls } from './lib/absolute-urls.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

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

const files = [join(dist, 'index.html')];
const assets = join(dist, 'assets');
if (existsSync(assets)) files.push(...listFiles(assets));

let bad = 0;
// MIT asks that the notices travel with the copies, and the minified bundle carries none
const notices = join(dist, 'licenses.txt');
if (!existsSync(notices)) {
  console.error(`Missing file: ${notices}`);
  bad++;
}
for (const file of files) {
  if (!existsSync(file)) {
    console.error(`Missing file: ${file}`);
    bad++;
    continue;
  }
  const text = readFileSync(file, 'utf8');
  for (const found of absoluteUrls(text)) {
    console.error(`${file}: contains ${found}`);
    bad++;
  }
}

if (bad > 0) {
  console.error(`check-dist: ${bad} problem(s) found.`);
  process.exit(1);
}
console.log(`check-dist: ${files.length} file(s) checked, no absolute URLs; licenses.txt is there.`);
