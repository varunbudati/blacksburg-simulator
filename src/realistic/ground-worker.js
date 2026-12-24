// ground-worker.js (Realistic): works the ground maps out off the page's own thread, where a tile would cost several
// frames of a phone's time. It is sent every tile's data once, and then asked for one tile at a time.
import { groundMap } from './ground-map.js';

let tiles = [], plain = [];

self.onmessage = ({ data }) => {
  if (data.tiles) { ({ tiles, plain } = data); return; }
  const { id, tx, tz } = data;
  try {
    const { size, a, b } = groundMap(tiles, tx, tz, { plain });
    self.postMessage({ id, size, a, b }, [a.buffer, b.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e) }); // that tile stays plain grass
  }
};
