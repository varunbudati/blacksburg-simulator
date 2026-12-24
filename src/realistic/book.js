// book.js (Realistic): the files of the tiles round the player. A door, a porch and the ground's shade depend on what is
// across a tile edge, so a tile is built only when its eight neighbours are held or known to have no files. Only what is
// near is held: a whole town is too much to fetch before the first picture, or to keep. No DOM, no three.js.
import { tileKey, tileOf, parseKey, nearSet } from '../shared/tilegrid.js';

const AT_ONCE = 6; // tiles asked for at a time: one waiting behind many others would seem to have stalled
// How long a file that stalled is not asked for again: every tile beside it would wait that long too, one after
// another. As long as the streamer leaves a failed tile alone.
const LEFT_ALONE = 10_000; // ms

// fetchTile(key, signal) gives { heights, json }, as the store's does; has(key) says whether a tile has files.
export function createBook({ fetchTile, has, atOnce = AT_ONCE, now = () => performance.now() }) {
  const jsons = new Map(), heights = new Map(); // of the tiles held
  const pending = new Map(); // key -> { key, promise, abort, waiting, start() }
  const queue = [];
  const stalls = new Map(); // key -> { error, until }
  let busy = 0;

  const pump = () => {
    while (busy < atOnce && queue.length) {
      const file = queue.shift();
      if (!file.abort.signal.aborted) file.start();
    }
  };

  // The one request for a tile's files, however many wait for it. A failed one is forgotten, so that it can be made again.
  function ask(key) {
    let file = pending.get(key);
    if (file) return file;
    file = { key, abort: new AbortController(), waiting: 0 };
    file.promise = new Promise((resolve, reject) => {
      file.start = () => {
        busy++;
        fetchTile(key, file.abort.signal).finally(() => { busy--; pump(); }).then(got => {
          if (pending.get(key) === file) {
            pending.delete(key);
            jsons.set(key, got.json);
            heights.set(key, got.heights);
          }
          resolve();
        }, e => {
          if (pending.get(key) === file) pending.delete(key);
          if (e?.stalled) stalls.set(key, { error: e, until: now() + LEFT_ALONE });
          reject(e);
        });
      };
    });
    pending.set(key, file);
    queue.push(file);
    pump();
    return file;
  }

  function drop(file) {
    pending.delete(file.key);
    file.abort.abort();
  }

  // Resolves once the files of the 3 x 3 tiles round (tx, tz) are held, with those of (tx, tz) itself as { heights,
  // json }, so that they are not downloaded again. Giving up (the signal) cancels only the files that nobody else waits
  // for.
  function need(tx, tz, signal) {
    const given = () => new Error('given up');
    if (signal?.aborted) return Promise.reject(given());
    const missing = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = tileKey(tx + dx, tz + dz);
        if (!has(key) || jsons.has(key)) continue;
        const stall = stalls.get(key);
        if (stall && now() < stall.until) return Promise.reject(stall.error);
        missing.push(key);
      }
    }
    const own = () => {
      const key = tileKey(tx, tz);
      return jsons.has(key) ? { heights: heights.get(key), json: jsons.get(key) } : undefined;
    };
    const wanted = missing.map(key => {
      const file = ask(key);
      file.waiting++;
      return file;
    });
    if (!wanted.length) return Promise.resolve(own());
    return new Promise((resolve, reject) => {
      let over = false;
      const leave = () => {
        over = true;
        signal?.removeEventListener('abort', stop);
        for (const file of wanted) file.waiting--;
      };
      const stop = () => {
        leave();
        for (const file of wanted) if (!file.waiting && pending.get(file.key) === file) drop(file);
        reject(given());
      };
      signal?.addEventListener('abort', stop);
      Promise.all(wanted.map(f => f.promise)).then(
        () => { if (!over) { leave(); resolve(own()); } },
        e => { if (!over) { leave(); reject(e); } });
    });
  }

  // Drops what is more than `reach` tiles from (tx, tz).
  function forget(tx, tz, reach) {
    const far = key => { const [x, z] = parseKey(key); return Math.max(Math.abs(x - tx), Math.abs(z - tz)) > reach; };
    for (const key of jsons.keys()) if (far(key)) { jsons.delete(key); heights.delete(key); }
    for (const file of pending.values()) if (!file.waiting && far(file.key)) drop(file);
  }

  // The held tiles of the 3 x 3 round (tx, tz), as [{ tx, tz, json }].
  function near(tx, tz) {
    const list = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const json = jsons.get(tileKey(tx + dx, tz + dz));
        if (json !== undefined) list.push({ tx: tx + dx, tz: tz + dz, json });
      }
    }
    return list;
  }

  return { need, forget, near, heights, json: key => jsons.get(key) };
}

// The loading screen waits for the tiles this far round the player's to be built. The tiles further out, and their
// files, follow behind the first picture.
export const FIRST_REACH = 1;

// What the first tiles are built from: need() for every tile with files within `radius` tiles of the point, nearest
// first. `get` wraps each call, for a caller that asks again after a failure.
export function needNear(book, store, x, z, radius, get = call => call()) {
  const [tx, tz] = tileOf(x, z);
  return Promise.all(nearSet(tx, tz, radius, store.manifest.tileRange, store.has).map(key => get(() => book.need(...parseKey(key)))));
}
