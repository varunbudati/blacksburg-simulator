import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { TILES, STONE_PIECES } from '../../src/realistic/material.js';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('the material sheet is 512 by 5120 WebP under 800 KB', () => {
  const file = readFileSync(new URL('public/materials/walls.webp', root));
  assert.equal(file.toString('latin1', 0, 4), 'RIFF');
  assert.equal(file.toString('latin1', 8, 16), 'WEBPVP8 ', 'a lossy WebP');
  // the VP8 frame header: width and height, 14 bits each
  assert.equal(file.readUInt16LE(26) & 0x3fff, 512);
  assert.equal(file.readUInt16LE(28) & 0x3fff, 5120);
  assert.ok(file.length < 800_000, `${file.length} bytes`);
});

test('every layer has a tile size and a credit', () => {
  // the layers as make.py stacks them: a source's name, or None for the stone we draw ourselves
  const layers = [...read('tools/materials/make.py').matchAll(/^ {4}\((None|'(\w+)'),/gm)].map(m => m[2] ?? null);
  assert.equal(layers.length, 10);
  assert.equal(TILES.length, 10);
  for (const [w, h] of TILES) assert.ok(w > 0 && h > 0);
  const credits = read('CREDITS.md');
  for (const name of layers) assert.ok(credits.includes(name ?? 'tools/materials/hokie.py'), `${name} in CREDITS.md`);
  for (const path of ['CREDITS.md', 'public/licenses.txt', 'index.html']) {
    const text = read(path);
    for (const word of ['ambientCG', 'Poly Haven', 'CC0 1.0']) assert.ok(text.includes(word), `${word} in ${path}`);
  }
});

test('the shader and the stone picture agree on the pieces the stone is cut into', () => {
  const [, across, down] = read('tools/materials/hokie.py').match(/^PIECES = \((\d+), (\d+)\)/m);
  assert.deepEqual([+across, +down], STONE_PIECES);
});

test('all the material pictures together are under 3 MB', () => {
  const folder = new URL('public/materials/', root);
  const total = readdirSync(folder).reduce((sum, name) => sum + statSync(new URL(name, folder)).size, 0);
  assert.ok(total < 3_000_000, `${total} bytes`);
});
