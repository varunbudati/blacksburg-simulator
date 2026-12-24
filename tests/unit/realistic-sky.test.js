// The Realistic look's distant land and the blob under the figure, on the shipped coarse heights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { setupLight } from '../../src/realistic/light.js';
import { buildHills, farMaterial, HANG } from '../../src/realistic/hills.js';
import { PIXEL } from '../../src/world/far.js';
import { TILE_SIZE } from '../../src/shared/tilegrid.js';
import { buildRealSky } from '../../src/realistic/sky.js';
import { LAWN_GLSL } from '../../src/realistic/ground.js';
import { CAMERA } from '../../src/player/camera.js';
import { buildBlob } from '../../src/realistic/blob.js';
import style from '../../src/styles/realistic.js';

const data = new URL('../../public/data/', import.meta.url);
const bytes = readFileSync(new URL('far.bin', data));
const store = makeStore(JSON.parse(readFileSync(new URL('manifest.json', data), 'utf8')),
  readPack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
setupLight(style, 'detailed');
// where the coarse land ends, which is where the hills begin
const R = store.farRange, land = { minX: R.tx0 * 256, maxX: (R.tx1 + 1) * 256, minZ: R.tz0 * 256, maxZ: (R.tz1 + 1) * 256 };
const rimOf = p => p.count / 8; // points round: eight rows of them, the one that hangs, the edge and six further out

test('the hills\' inner edge meets the land\'s edge and hangs below it', () => {
  const p = buildHills(store, style).geometry.attributes.position, b = land;
  const around = rimOf(p), length = 2 * (b.maxX - b.minX + b.maxZ - b.minZ), apart = length / around;
  assert.ok(apart === 16 || apart === 64, `${apart} m between points of the edge`); // wider round a long edge
  const seen = new Set();
  for (let i = 0; i < around; i++) {
    const [hang, edge] = [i, around + i].map(k => [p.getX(k), p.getY(k), p.getZ(k)]);
    const [x, y, z] = edge;
    assert.ok(Math.abs(x - b.minX) < 1e-3 || Math.abs(x - b.maxX) < 1e-3 || Math.abs(z - b.minZ) < 1e-3 || Math.abs(z - b.maxZ) < 1e-3, `on the edge: ${x} ${z}`);
    assert.ok(Math.abs(y - store.farHeightAt(x, z)) < 1e-3, `at the land's height: ${x} ${z}`);
    assert.deepEqual([hang[0], hang[2]], [x, z]);
    assert.ok(Math.abs(y - hang[1] - 32) < 1e-3);
    seen.add(`${x} ${z}`);
  }
  assert.equal(seen.size, around, 'every point of the edge, once');
});

test('hills have no more than 14,000 triangles and the same bytes twice', () => {
  const [a, b] = [buildHills(store, style).geometry, buildHills(store, style).geometry];
  assert.ok(a.index.count / 3 <= 14_000, `${a.index.count / 3}`);
  for (const name of Object.keys(a.attributes)) assert.deepEqual(a.attributes[name].array, b.attributes[name].array, name);
  assert.deepEqual(a.index.array, b.index.array);
});

test('the hills\' triangles face up, so none is culled from the land inside them', () => {
  const g = buildHills(store, style).geometry, p = g.attributes.position.array, index = g.index.array;
  const around = rimOf(g.attributes.position); // the first strip hangs below the edge and faces inward instead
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
  const around = rimOf(col);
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

test('the edge of the hills hangs below the coarse land, which may run well under it', () => {
  const p = buildHills(store, style).geometry.attributes.position, b = land;
  const around = rimOf(p);
  for (let i = 0; i < around; i++) {
    const x = p.getX(i), z = p.getZ(i);
    // coarse land has a node every 32 m, or 64 m, and is straight between
    for (const every of [32, 64]) {
      const along = Math.abs(z - b.minZ) < 1e-3 || Math.abs(z - b.maxZ) < 1e-3 ? 'x' : 'z';
      const at = along === 'x' ? x : z, from = Math.floor(at / every) * every, t = (at - from) / every;
      const height = v => store.farHeightAt(along === 'x' ? v : x, along === 'z' ? v : z);
      assert.ok(height(from) * (1 - t) + height(from + every) * t >= p.getY(i), `${every} m at ${x} ${z}`);
    }
  }
});

// flat tiles 0..nx-1 by 0..nz-1 with files, and `margin` tiles of plain land round them, the whole 30 m up and down
function wide(nx, nz, margin) {
  const farRange = { tx0: -margin, tz0: -margin, tx1: nx - 1 + margin, tz1: nz - 1 + margin };
  const cols = (nx + 2 * margin) * 16 + 1, rows = (nz + 2 * margin) * 16 + 1;
  const h = Int16Array.from({ length: cols * rows }, (_, i) => Math.round(3000 * Math.sin((i % cols) / 5) * Math.cos(Math.floor(i / cols) / 7)));
  return makeStore({ tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: nx - 1, tz1: nz - 1 }, farRange, bakedAt: 't' },
    { meta: { nx: cols, nz: rows, x0: -margin * 256, z0: -margin * 256, farStep: 16 }, arrays: { h } });
}

test('the ridge begins where the far land ends', () => {
  for (const [made, most] of [[wide(4, 4, 2), 8000], [wide(39, 44, 8), 14000]]) {
    const r = made.farRange, x0 = r.tx0 * 256, x1 = (r.tx1 + 1) * 256, z0 = r.tz0 * 256, z1 = (r.tz1 + 1) * 256;
    const g = buildHills(made, style).geometry, p = g.attributes.position;
    const around = p.count / 8; // rows of points: the one that hangs, the edge and six further out
    assert.ok(g.index.count / 3 <= most, `${g.index.count / 3} triangles`);
    for (let i = around; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      assert.ok(!(x > x0 + 1e-3 && x < x1 - 1e-3 && z > z0 + 1e-3 && z < z1 - 1e-3), `inside the land: ${x} ${z}`);
    }
    for (let i = 0; i < around; i++) {
      const x = p.getX(i), z = p.getZ(i), next = (i + 1) % around;
      assert.ok(x === x0 || x === x1 || z === z0 || z === z1, `on the far edge: ${x} ${z}`);
      assert.ok(Math.abs(p.getY(around + i) - made.farHeightAt(x, z)) < 1e-3);
      // the land's edge, drawn with a node every 16, 32 or 64 m, never passes under the row that hangs
      for (let k = 0; k <= 8; k++) {
        const t = k / 8, at = (a, b) => a + (b - a) * t;
        const px = at(x, p.getX(next)), pz = at(z, p.getZ(next)), hang = at(p.getY(i), p.getY(next));
        for (const every of [16, 32, 64]) {
          const along = pz === z0 || pz === z1 ? 'x' : 'z', v = along === 'x' ? px : pz;
          const from = Math.floor(v / every) * every, s = (v - from) / every;
          const land = q => made.farHeightAt(along === 'x' ? q : px, along === 'z' ? q : pz);
          assert.ok(land(from) * (1 - s) + land(from + every) * s >= hang, `${every} m at ${px} ${pz}`);
        }
      }
    }
  }
});

// the whole town: 39 x 44 tiles to walk in, with 8 of coarse land round them
test('no piece of the horizon is beyond what the camera can see', () => {
  const made = wide(39, 44, 8), { minX, maxX, minZ, maxZ } = made.worldBounds;
  const p = buildHills(made, style).geometry.attributes.position;
  let far = 0;
  for (const [x, z] of [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]]) {
    // 300 m: the height between the deepest hollow and the far ridge
    for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i) - x, 300, p.getZ(i) - z));
  }
  assert.ok(far < CAMERA.FAR, `${far} m, seen to ${CAMERA.FAR}`);
});

test('the sky is drawn behind the land however far off it is', () => {
  // the dome is nearer than the ridge, and it is drawn last: only at the far plane does it leave the land standing
  assert.match(buildRealSky(1).mesh.material.vertexShader, /gl_Position = \(projectionMatrix[^;]*\)\.xyww;/);
});

test('the far land near the player is drawn from the ground sheet, as a near tile\'s lawn and wood are', () => {
  const sheet = {}, material = farMaterial(style, false, sheet), ground = new Color(style.ground.grass);
  assert.equal(material.uniforms.uSheet.value, sheet);
  assert.ok(material.fragmentShader.includes(LAWN_GLSL), 'the lawn\'s own patches, so that no edge shows');
  assert.ok(material.uniforms.uGrass.value.equals(ground));
  assert.ok(material.uniforms.uLitter.value.equals(new Color(style.ground.litter)));
  // the ridge is too far off for any of it
  assert.equal(farMaterial(style, true).uniforms.uSheet, undefined);
});

test('land drawn every 128 or 256 m cannot pass under the edge that hangs', () => {
  // it is drawn that coarsely only where it lies less than a pixel off its heights, and nowhere on this land is a pixel
  // as much as the edge hangs down
  const r = store.farRange, widest = Math.hypot(r.tx1 - r.tx0, r.tz1 - r.tz0) * TILE_SIZE * PIXEL;
  assert.ok(widest < HANG, `a pixel is ${widest} m across the land, the edge hangs ${HANG} m`);
});

