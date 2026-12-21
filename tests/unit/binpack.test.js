import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writePack, readPack } from '../../src/shared/binpack.js';

const meta = { v: 1, note: 'héllo', tileRange: { tx0: -4 } };
const arrays = {
  h: Int16Array.from([-300, 0, 12345, -32768, 32767]),
  cover: Uint8Array.from([0, 1, 2, 3, 4, 5, 6]),
  boxes: Float32Array.from([1.5, -2.25, 3, 0.125]),
  tileStart: Uint32Array.from([0, 7, 4294967295]),
};

test('round trip', () => {
  const r = readPack(writePack(meta, arrays));
  assert.deepEqual(r.meta, meta);
  assert.deepEqual(Object.keys(r.arrays), Object.keys(arrays));
  for (const k of Object.keys(arrays)) {
    assert.equal(r.arrays[k].constructor, arrays[k].constructor);
    assert.deepEqual(Array.from(r.arrays[k]), Array.from(arrays[k]));
  }
});

test('array offsets are multiples of 8', () => {
  const buf = writePack(meta, arrays);
  const dv = new DataView(buf);
  const len = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  assert.equal(header.arrays.length, 4);
  for (const a of header.arrays) assert.equal(a.offset % 8, 0, a.name);
});

test('wrong magic throws', () => {
  const buf = writePack(meta, arrays);
  new Uint8Array(buf)[0] = 0x58;
  assert.throws(() => readPack(buf));
});

test('reads from a Uint8Array at an odd offset', () => {
  const buf = writePack(meta, arrays);
  const holder = new Uint8Array(buf.byteLength + 3);
  holder.set(new Uint8Array(buf), 3);
  const r = readPack(holder.subarray(3));
  assert.deepEqual(r.meta, meta);
  assert.deepEqual(Array.from(r.arrays.boxes), Array.from(arrays.boxes));
  assert.deepEqual(Array.from(r.arrays.tileStart), Array.from(arrays.tileStart));
});

test('reads from a Node Buffer (whose slice is a view)', () => {
  const r = readPack(Buffer.from(writePack(meta, arrays)));
  for (const k of Object.keys(arrays)) assert.deepEqual(Array.from(r.arrays[k]), Array.from(arrays[k]));
});
