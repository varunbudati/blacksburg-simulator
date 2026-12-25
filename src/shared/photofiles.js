// photofiles.js: the files of the aerial photo (public/data/photo/, made by tools/photo.py), for the tests and check:data.

// Their sizes in pixels and the most bytes each may have (check:data and the unit tests look).
export const PHOTOS = {
  'campus.webp': { width: 2048, height: 2048, bytes: 1.5 * 1024 * 1024 },
  'town.webp': { width: 3631, height: 4096, bytes: 3.5 * 1024 * 1024 },
  'town-small.webp': { width: 1815, height: 2048, bytes: 1024 * 1024 },
};

// [width, height] from the head of a lossy WebP file, which these are; null for another file.
export function webpSize(b) {
  const text = at => String.fromCharCode(...b.subarray(at, at + 4));
  if (text(0) !== 'RIFF' || text(8) !== 'WEBP' || text(12) !== 'VP8 ') return null;
  return [(b[26] | (b[27] << 8)) & 0x3fff, (b[28] | (b[29] << 8)) & 0x3fff];
}
