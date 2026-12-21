// Minimal reader for uncompressed, single-band 32-bit float GeoTIFFs (stripped or tiled).
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

export function readFloatTiff(buffer) {
  const ab = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const dv = new DataView(ab);
  const bom = dv.getUint16(0, false);
  if (bom !== 0x4949 && bom !== 0x4d4d) throw new Error('tiff: bad byte order mark');
  const le = bom === 0x4949;
  if (dv.getUint16(2, le) !== 42) throw new Error('tiff: not a classic TIFF');
  let p = dv.getUint32(4, le);
  const count = dv.getUint16(p, le);
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const e = p + 2 + i * 12;
    const tag = dv.getUint16(e, le);
    const type = dv.getUint16(e + 2, le);
    const n = dv.getUint32(e + 4, le);
    const size = TYPE_SIZE[type];
    if (!size) continue;
    let at = e + 8;
    if (size * n > 4) at = dv.getUint32(e + 8, le);
    const vals = [];
    for (let k = 0; k < n; k++) {
      const q = at + k * size;
      if (type === 3) vals.push(dv.getUint16(q, le));
      else if (type === 4) vals.push(dv.getUint32(q, le));
      else if (type === 12) vals.push(dv.getFloat64(q, le));
      else if (type === 1 || type === 2) vals.push(dv.getUint8(q));
      else vals.push(null);
    }
    tags.set(tag, vals);
  }
  const one = (tag, dflt) => (tags.has(tag) ? tags.get(tag)[0] : dflt);
  const width = one(256);
  const height = one(257);
  if (one(259, 1) !== 1) throw new Error(`tiff: compression ${one(259)} is not supported, only uncompressed`);
  if (one(258) !== 32 || one(339, 1) !== 3) throw new Error('tiff: only 32-bit float samples are supported');
  if (one(277, 1) !== 1) throw new Error('tiff: only one sample per pixel is supported');
  if (one(317, 1) !== 1) throw new Error('tiff: predictors are not supported');
  if (one(284, 1) !== 1) throw new Error('tiff: only chunky planar configuration is supported');
  const data = new Float32Array(width * height);
  const copyBlock = (offset, bw, bh, x0, y0) => {
    for (let y = 0; y < bh; y++) {
      const sy = y0 + y;
      if (sy >= height) break;
      const w = Math.min(bw, width - x0);
      for (let x = 0; x < w; x++) data[sy * width + x0 + x] = dv.getFloat32(offset + (y * bw + x) * 4, le);
    }
  };
  if (tags.has(324)) {
    const tw = one(322), th = one(323);
    const offs = tags.get(324);
    const across = Math.ceil(width / tw);
    offs.forEach((off, idx) => copyBlock(off, tw, th, (idx % across) * tw, Math.floor(idx / across) * th));
  } else if (tags.has(273)) {
    const rps = Math.min(one(278, height), height);
    tags.get(273).forEach((off, idx) => copyBlock(off, width, rps, 0, idx * rps));
  } else {
    throw new Error('tiff: no strip or tile offsets');
  }
  const scale = tags.get(33550);
  const tie = tags.get(33922);
  if (!scale || !tie) throw new Error('tiff: missing georeferencing tags');
  if (Math.abs(scale[0] - scale[1]) > 1e-9) throw new Error(`tiff: pixel is not square (${scale[0]} x ${scale[1]})`);
  const pixelSize = scale[0];
  let originX = tie[3];
  let originY = tie[4];
  const keys = tags.get(34735);
  if (keys) {
    const nKeys = keys[3];
    for (let k = 0; k < nKeys; k++) {
      const id = keys[4 + k * 4];
      if (id === 1025 && keys[4 + k * 4 + 3] === 2) {
        originX -= pixelSize / 2;
        originY += pixelSize / 2;
      }
    }
  }
  return { width, height, data, originX, originY, pixelSize };
}
