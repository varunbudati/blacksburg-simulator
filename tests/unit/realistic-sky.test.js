// The Realistic look's distant land and the blob under the figure, on the shipped coarse heights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { setupLight } from '../../src/realistic/light.js';
import { buildHills } from '../../src/realistic/hills.js';
import { buildBlob } from '../../src/realistic/blob.js';
import style from '../../src/styles/realistic.js';

const data = new URL('../../public/data/', import.meta.url);
const bytes = readFileSync(new URL('far.bin', data));
const store = makeStore(JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8')),
  readPack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
setupLight(style, 'detailed');

test('the hills\' inner edge meets the land\'s edge and hangs below it', () => {
  const p = buildHills(store, style).geometry.attributes.position, b = store.worldBounds;
  const around = 2 * (b.maxX - b.minX + b.maxZ - b.minZ) / 16;
  const seen = new Set();
  for (let i = 0; i < around; i++) {
    const [hang, edge] = [i, around + i].map(k => [p.getX(k), p.getY(k), p.getZ(k)]);
    const [x, y, z] = edge;
    assert.ok(Math.abs(x - b.minX) < 1e-3 || Math.abs(x - b.maxX) < 1e-3 || Math.abs(z - b.minZ) < 1e-3 || Math.abs(z - b.maxZ) < 1e-3, `on the edge: ${x} ${z}`);
    assert.ok(Math.abs(y - store.farHeightAt(x, z)) < 1e-3, `at the land's height: ${x} ${z}`);
    assert.deepEqual([hang[0], hang[2]], [x, z]);
    assert.ok(Math.abs(y - hang[1] - 6) < 1e-3);
    seen.add(`${x} ${z}`);
  }
  assert.equal(seen.size, around, 'every 16 m of the edge, once');
});

test('hills have no more than 8,000 triangles and the same bytes twice', () => {
  const [a, b] = [buildHills(store, style).geometry, buildHills(store, style).geometry];
  assert.ok(a.index.count / 3 <= 8000, `${a.index.count / 3}`);
  for (const name of Object.keys(a.attributes)) assert.deepEqual(a.attributes[name].array, b.attributes[name].array, name);
  assert.deepEqual(a.index.array, b.index.array);
});

test('the hills\' triangles face up, so none is culled from the land inside them', () => {
  const g = buildHills(store, style).geometry, p = g.attributes.position.array, index = g.index.array;
  const around = 512; // the first strip hangs below the edge and faces inward instead
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => index[t + k] * 3);
    if (index[t] < around || index[t + 1] < around || index[t + 2] < around) continue;
    const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3}`);
  }
});

test('the blob lies on a slope, and flat on a floor above the ground', () => {
  const heightAt = x => x * 0.2;
  const blob = buildBlob(heightAt), p = () => blob.object.geometry.attributes.position;
  blob.update({ x: 10, y: 2, z: 5 });
  for (let i = 0; i < p().count; i++) assert.ok(Math.abs(blob.object.position.y + p().getY(i) - heightAt(blob.object.position.x + p().getX(i))) < 0.05);
  blob.update({ x: 10, y: 4.5, z: 5 });
  for (let i = 0; i < p().count; i++) assert.ok(Math.abs(blob.object.position.y + p().getY(i) - 4.5) < 0.05);
});

// the next row out is far away: a car park or a building at the edge would be stretched all the way to it
test('the edge of the hills is grass or wood, whatever stands beside it', () => {
  const colours = { ...style.palette, ...style.farCover };
  const allowed = [colours.grass, colours.pitch, colours.wood].map(hex => new Color(hex));
  const col = buildHills(store, style).geometry.attributes.color;
  const around = 512;
  for (let i = 0; i < 2 * around; i++) {
    const near = allowed.some(c => Math.hypot(col.getX(i) - c.r, col.getY(i) - c.g, col.getZ(i) - c.b) < 1e-5);
    assert.ok(near, `edge point ${i % around}`);
  }
});

test('the blob stays on top of paving a few centimetres above the ground', () => {
  const blob = buildBlob(() => 2), p = blob.object.geometry.attributes.position;
  blob.update({ x: 10, y: 2.03, z: 5 });
  for (let i = 0; i < p.count; i++) assert.ok(blob.object.position.y + p.getY(i) >= 2.03);
});
