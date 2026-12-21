import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFloatTiff } from '../../tools/lib/tiff.mjs';

// Builds a little-endian classic TIFF. layout: 'strips' or { tw, th }.
function buildTiff({ width, height, values, layout, compression = 1, pointRaster = false, origin = [1000, 2000], px = 2 }) {
  const tiled = typeof layout === 'object';
  const tw = tiled ? layout.tw : width, th = tiled ? layout.th : height;
  const across = Math.ceil(width / tw), down = Math.ceil(height / th);
  const blocks = [];
  if (tiled) {
    for (let by = 0; by < down; by++) for (let bx = 0; bx < across; bx++) {
      const b = new Float32Array(tw * th);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        const sx = bx * tw + x, sy = by * th + y;
        b[y * tw + x] = sx < width && sy < height ? values[sy * width + sx] : -1;
      }
      blocks.push(new Uint8Array(b.buffer));
    }
  } else {
    const rowsPer = 2;
    for (let y0 = 0; y0 < height; y0 += rowsPer) {
      const rows = Math.min(rowsPer, height - y0);
      blocks.push(new Uint8Array(Float32Array.from(values.slice(y0 * width, (y0 + rows) * width)).buffer));
    }
  }
  const rowsPerStrip = 2;
  const parts = []; // {bytes}
  let cursor = 8;
  const place = (bytes) => { const at = cursor; parts.push([at, bytes]); cursor += (bytes.length + 1) & ~1; return at; };
  const dataOffsets = blocks.map((b) => place(b));
  const dataCounts = blocks.map((b) => b.length);
  const u32 = (arr) => new Uint8Array(Uint32Array.from(arr).buffer);
  const f64 = (arr) => new Uint8Array(Float64Array.from(arr).buffer);
  const u16 = (arr) => new Uint8Array(Uint16Array.from(arr).buffer);
  const entries = [];
  const add = (tag, type, count, valueBytes) => entries.push({ tag, type, count, valueBytes });
  const SHORT = 3, LONG = 4, DOUBLE = 12;
  add(256, LONG, 1, u32([width]));
  add(257, LONG, 1, u32([height]));
  add(258, SHORT, 1, u16([32, 0]));
  add(259, SHORT, 1, u16([compression, 0]));
  add(262, SHORT, 1, u16([1, 0]));
  if (tiled) {
    add(322, LONG, 1, u32([tw])); add(323, LONG, 1, u32([th]));
    add(324, LONG, blocks.length, u32(dataOffsets)); add(325, LONG, blocks.length, u32(dataCounts));
  } else {
    add(273, LONG, blocks.length, u32(dataOffsets)); add(278, LONG, 1, u32([rowsPerStrip]));
    add(279, LONG, blocks.length, u32(dataCounts));
  }
  add(277, SHORT, 1, u16([1, 0]));
  add(284, SHORT, 1, u16([1, 0]));
  add(339, SHORT, 1, u16([3, 0]));
  add(33550, DOUBLE, 3, f64([px, px, 0]));
  add(33922, DOUBLE, 6, f64([0, 0, 0, origin[0], origin[1], 0]));
  const keys = pointRaster ? [1, 1, 0, 2, 1025, 0, 1, 2, 1024, 0, 1, 1] : [1, 1, 0, 2, 1025, 0, 1, 1, 1024, 0, 1, 1];
  add(34735, SHORT, keys.length, u16(keys));
  entries.sort((a, b) => a.tag - b.tag);
  // external values
  for (const e of entries) {
    if (e.valueBytes.length > 4) { e.ext = place(e.valueBytes); }
  }
  const ifdAt = cursor;
  const ifdSize = 2 + entries.length * 12 + 4;
  const out = new Uint8Array(ifdAt + ifdSize);
  const dv = new DataView(out.buffer);
  out[0] = 0x49; out[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, ifdAt, true);
  for (const [at, bytes] of parts) out.set(bytes, at);
  dv.setUint16(ifdAt, entries.length, true);
  entries.forEach((e, i) => {
    const p = ifdAt + 2 + i * 12;
    dv.setUint16(p, e.tag, true); dv.setUint16(p + 2, e.type, true); dv.setUint32(p + 4, e.count, true);
    if (e.ext !== undefined) dv.setUint32(p + 8, e.ext, true); else out.set(e.valueBytes, p + 8);
  });
  dv.setUint32(ifdAt + 2 + entries.length * 12, 0, true);
  return out.buffer;
}

const vals = (n) => Float32Array.from({ length: n }, (_, i) => 600 + i * 0.25 - (i % 7));

test('stripped 5x3 decodes', () => {
  const values = vals(15);
  const r = readFloatTiff(buildTiff({ width: 5, height: 3, values, layout: 'strips' }));
  assert.equal(r.width, 5); assert.equal(r.height, 3);
  assert.deepEqual(Array.from(r.data), Array.from(values));
  assert.equal(r.originX, 1000); assert.equal(r.originY, 2000); assert.equal(r.pixelSize, 2);
});

test('tiled 6x5 in 4x4 tiles with padding decodes', () => {
  const values = vals(30);
  const r = readFloatTiff(buildTiff({ width: 6, height: 5, values, layout: { tw: 4, th: 4 } }));
  assert.equal(r.width, 6); assert.equal(r.height, 5);
  assert.deepEqual(Array.from(r.data), Array.from(values));
  assert.equal(r.originX, 1000); assert.equal(r.originY, 2000); assert.equal(r.pixelSize, 2);
});

test('PixelIsPoint tiepoint moves half a pixel to the outer corner', () => {
  const r = readFloatTiff(buildTiff({ width: 5, height: 3, values: vals(15), layout: 'strips', pointRaster: true }));
  assert.equal(r.originX, 999); assert.equal(r.originY, 2001);
});

test('compression other than none throws', () => {
  assert.throws(() => readFloatTiff(buildTiff({ width: 5, height: 3, values: vals(15), layout: 'strips', compression: 5 })), /compress/i);
});
