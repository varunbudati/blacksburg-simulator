// ground-worker.js (Realistic): works the ground maps out off the page's own thread, where a tile would cost several
// frames of a phone's time. It is asked for one tile at a time, with the data of the tiles round it that it does not
// hold yet, and told which tiles to drop.
import { groundMap } from './ground-map.js';
import { tileKey } from '../shared/tilegrid.js';

const held = new Map(); // key -> { tx, tz, json }
let plain = [];

self.onmessage = ({ data }) => {
  if (data.plain) { ({ plain } = data); return; }
  if (data.drop) { for (const key of data.drop) held.delete(key); return; }
  const { id, tx, tz, add } = data;
  for (const t of add) held.set(tileKey(t.tx, t.tz), t);
  try {
    const { size, a, b } = groundMap([...held.values()], tx, tz, { plain });
    self.postMessage({ id, size, a, b }, [a.buffer, b.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e) }); // that tile stays plain grass
  }
};
