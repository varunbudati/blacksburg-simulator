// Container: "BSP1", uint32 header length, UTF-8 JSON { meta, arrays: [{name,type,length,offset}] },
// then the arrays, each starting at a multiple of 8 bytes from the start of the file. Little-endian.
const TYPES = { Int16Array, Uint8Array, Float32Array, Uint32Array };
const MAGIC = [0x42, 0x53, 0x50, 0x31];
const align8 = (n) => (n + 7) & ~7;

export function writePack(meta, arrays) {
  const names = Object.keys(arrays);
  const enc = new TextEncoder();
  let start = 0;
  let headerBytes;
  let entries;
  for (let pass = 0; pass < 10; pass++) {
    let at = start;
    entries = names.map((name) => {
      const arr = arrays[name];
      const type = arr.constructor.name;
      if (!TYPES[type]) throw new Error(`binpack: unsupported array type ${type} for ${name}`);
      at = align8(at);
      const e = { name, type, length: arr.length, offset: at };
      at += arr.byteLength;
      return e;
    });
    headerBytes = enc.encode(JSON.stringify({ meta, arrays: entries }));
    const padded = align8(8 + headerBytes.length);
    if (padded === start) break;
    start = padded;
  }
  const dataStart = align8(8 + headerBytes.length);
  if (dataStart !== start) throw new Error('binpack: header layout did not settle');
  const last = entries.length ? entries[entries.length - 1] : null;
  const total = last ? align8(last.offset + arrays[last.name].byteLength) : dataStart;
  const out = new Uint8Array(total);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  for (const e of entries) {
    const arr = arrays[e.name];
    out.set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), e.offset);
  }
  return out.buffer;
}

export function readPack(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < 4; i++) if (u8[i] !== MAGIC[i]) throw new Error('binpack: bad magic');
  const len = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + len)));
  const arrays = {};
  for (const e of header.arrays) {
    const Ctor = TYPES[e.type];
    if (!Ctor) throw new Error(`binpack: unsupported array type ${e.type}`);
    arrays[e.name] = new Ctor(Uint8Array.prototype.slice.call(u8, e.offset, e.offset + e.length * Ctor.BYTES_PER_ELEMENT).buffer);
  }
  return { meta: header.meta, arrays };
}
