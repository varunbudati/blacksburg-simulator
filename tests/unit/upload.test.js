import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { freeOnUpload, freeImageOnUpload } from '../../src/world/upload.js';
import { makeStore } from '../../src/world/store.js';
import { terrainLayer, groundPaintLayer } from '../../src/world/terrain.js';
import { FarLand } from '../../src/world/far.js';

test('an attribute lets its array go once it is on the graphics card, and keeps its count', () => {
  const attribute = new THREE.BufferAttribute(new Float32Array(12), 3);
  freeOnUpload(attribute);
  attribute.onUploadCallback(); // what the renderer calls after it has sent the array
  assert.equal(attribute.array, null);
  assert.equal(attribute.count, 4);
});

test('a data texture lets its bytes go once they are on the graphics card', () => {
  const texture = freeImageOnUpload(new THREE.DataTexture(new Uint8Array(16), 2, 2));
  texture.onUpdate();
  assert.equal(texture.image.data, null);
  assert.equal(texture.image.width, 2);
});

function flat() {
  const r = { tx0: 0, tz0: 0, tx1: 1, tz1: 0 };
  return makeStore({ tileSize: 256, nearStep: 4, farStep: 16, tileRange: r }, { meta: { nx: 33, nz: 17, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(33 * 17) } });
}

test('the far land keeps only its indices once it is on the graphics card, and tiles still show and hide', () => {
  const far = new FarLand(flat());
  far.update(10, 10, Infinity, 1);
  const { geometry } = far.meshes[0];
  for (const name of ['position', 'normal', 'color']) {
    geometry.attributes[name].onUploadCallback();
    assert.equal(geometry.attributes[name].array, null, name);
  }
  const all = geometry.drawRange.count;
  far.show('0_0', false);
  assert.ok(geometry.drawRange.count < all);
  far.show('0_0', true);
  assert.equal(geometry.drawRange.count, all);
});

test('the painted ground goes to the graphics card as the tile is built, seen or not', () => {
  const context = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
  try {
    const store = flat(), tile = { key: '0_0', tx: 0, tz: 0, heights: new Int16Array(65 * 65), json: {} };
    store.addTile('0_0', tile);
    terrainLayer(store).build(tile);
    const sent = [];
    const holder = groundPaintLayer(texture => sent.push(texture)).build(tile);
    assert.deepEqual(sent, [holder.userData.texture]);
  } finally { delete globalThis.document; }
});
