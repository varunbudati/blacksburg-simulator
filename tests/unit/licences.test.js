// The published site must carry the notices of the code it is built from, and name what was adapted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// a checkout on Windows has CRLF where npm's files and CI have LF
const read = (f) => readFileSync(root + f, 'utf8').replace(/\r\n/g, '\n');
const fenced = (heading) => read('CREDITS.md').split(`### ${heading}\n`)[1].split('\n## ')[0].split('\n### ')[0].split('```\n')[1];

test('licenses.txt and CREDITS.md carry the three.js notice as three.js ships it', () => {
  const notice = read('node_modules/three/LICENSE').trim();
  assert.ok(read('public/licenses.txt').includes(notice), 'public/licenses.txt');
  assert.equal(fenced('three.js')?.trim(), notice, 'CREDITS.md');
});

test('licenses.txt carries the project licence, the toolkit notice and the map and elevation data lines', () => {
  const text = read('public/licenses.txt');
  assert.ok(text.includes(read('LICENSE').trim()), 'project licence');
  assert.ok(text.includes(fenced('Campus toolkit').trim()), 'toolkit notice');
  for (const s of ['© OpenStreetMap contributors', 'ODbL', 'https://www.openstreetmap.org/copyright',
    'Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP).']) assert.ok(text.includes(s), s);
});

test('every file that says it adapts the toolkit is named in CREDITS.md and licenses.txt', () => {
  const files = ['src', 'tools'].flatMap((dir) => readdirSync(root + dir, { recursive: true })
    .map((f) => `${dir}/${f.replaceAll('\\', '/')}`).filter((f) => /\.m?js$/.test(f)));
  const adapted = files.filter((f) => /adapted from the Campus toolkit/i.test(read(f).split('\n').slice(0, 3).join('\n')));
  for (const f of ['tools/lib/classify.mjs', 'tools/lib/world.mjs']) assert.ok(adapted.includes(f), `${f} has no header line`);
  for (const doc of ['CREDITS.md', 'public/licenses.txt']) {
    const text = read(doc);
    for (const f of adapted) assert.ok(text.includes(f), `${doc} does not name ${f}`);
    assert.match(text, /loading bar/i, `${doc} does not name the loading bar styles`);
  }
});

test('the credits panel links to the notices with a relative address', () => {
  assert.match(read('index.html'), /<a href="\.\/licenses\.txt"[^>]*>Licence notices<\/a>/);
});
