// streamer.js: keeps full-detail tiles around the player and the coarse ground everywhere else.
//
// A tile moves queued -> downloading -> building -> ready, or to failed. Within `nearRadius` tiles of the player it is
// wanted; once it is more than nearRadius + 1 away it is released: its meshes are disposed, its heights leave the store
// and its coarse mesh comes back. At most two tiles download at once. Building is one job per layer, run within a
// 4 ms budget a frame. A download is tried 4 times (pauses of 1, 2 and 4 s), then the tile is failed and tried again
// every 10 s while it is still wanted. The player stands on the coarse ground while a tile is failed.
import * as THREE from 'three';
import { tileOf, tileKey, parseKey, inRange, updateLoaded } from '../shared/tilegrid.js';
import { buildFarTerrain } from './terrain.js';

const MAX_DOWNLOADS = 2;
const BUDGET_MS = 4;
const PAUSES = [1000, 2000, 4000];
const RETRY_MS = 10_000;

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class TileStreamer {
  // `layers` is [{ name, build(tileData) -> Object3D, dispose(object) }]. `onTileFailed(key)` is optional.
  constructor({ store, scene, quality, layers, onTileReady = () => {}, onTileFailed = () => {} }) {
    this.store = store; this.scene = scene; this.quality = quality; this.layers = layers;
    this.onTileReady = onTileReady; this.onTileFailed = onTileFailed;
    this.entries = new Map();   // key -> { key, tx, tz, state, data, group, objects, job, retryAt, abort }
    this.loaded = new Set();    // keys that are wanted (the streamer's whole book, in any state)
    this.queue = [];            // keys waiting to download, nearest first
    this.building = [];         // entries with downloaded heights, waiting for their layer jobs
    this.failed = [];           // entries waiting to be retried
    this.downloading = 0;
    this.waiters = [];          // { tx, tz, resolve } from ensureNear
    this.settledWaiters = [];
    this.centre = { tx: NaN, tz: NaN };
    this.focus = null;          // while ensureNear is pending, the area it asked for wins over the player's position
    this.far = new Map();
    const r = store.manifest.tileRange;
    for (let tz = r.tz0; tz <= r.tz1; tz++) {
      for (let tx = r.tx0; tx <= r.tx1; tx++) {
        const mesh = buildFarTerrain(store, tx, tz);
        this.far.set(tileKey(tx, tz), mesh);
        scene.add(mesh);
      }
    }
  }

  // Call every frame with the player's position: it decides what is wanted, starts downloads and runs build jobs.
  update(x, z) {
    if (this.focus) { x = this.focus.x; z = this.focus.z; }
    const [tx, tz] = tileOf(x, z);
    if (tx !== this.centre.tx || tz !== this.centre.tz) { this.centre.tx = tx; this.centre.tz = tz; this._retarget(tx, tz); }
    this._pump();
  }

  _retarget(tx, tz) {
    const { load, unload } = updateLoaded(this.loaded, tx, tz, this.quality.nearRadius, this.store.manifest.tileRange);
    for (const key of unload) this._release(key);
    for (const key of load) {
      const [kx, kz] = parseKey(key);
      this.loaded.add(key);
      this.entries.set(key, { key, tx: kx, tz: kz, state: 'queued', data: null, group: null, objects: null, job: 0, retryAt: 0, abort: null });
      this.queue.push(key);
    }
    // Nearest first: the queue is short, and this only runs when the player crosses a tile edge.
    this.queue.sort((a, b) => this._dist(a) - this._dist(b));
  }

  _dist(key) {
    const [kx, kz] = parseKey(key);
    return (kx - this.centre.tx) ** 2 + (kz - this.centre.tz) ** 2;
  }

  _release(key) {
    const e = this.entries.get(key);
    if (!e) return;
    e.dead = true;
    if (e.abort) e.abort.abort();
    if (e.group) {
      this.scene.remove(e.group);
      for (let i = 0; i < e.objects.length; i++) this.layers[i].dispose(e.objects[i]);
    }
    if (e.state === 'downloading') this.downloading--;
    this._drop(this.queue, key);
    this._drop(this.building, e);
    this._drop(this.failed, e);
    this.store.removeTile(key);
    this.far.get(key).visible = true;
    this.entries.delete(key);
    this.loaded.delete(key);
    this._notify();
  }

  _drop(list, item) {
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
  }

  _pump() {
    const now = performance.now();
    for (let i = 0; i < this.failed.length; i++) {
      const e = this.failed[i];
      if (now >= e.retryAt) { this.failed.splice(i--, 1); e.state = 'queued'; this.queue.push(e.key); }
    }
    while (this.downloading < MAX_DOWNLOADS && this.queue.length) this._download(this.entries.get(this.queue.shift()));
    if (this.building.length) {
      do { this._runJob(this.building[0]); } while (this.building.length && performance.now() - now < BUDGET_MS);
    }
  }

  async _download(e) {
    e.state = 'downloading';
    this.downloading++;
    e.abort = new AbortController();
    let heights = null;
    for (let attempt = 0; attempt <= PAUSES.length && !e.dead; attempt++) {
      try {
        heights = await this.store.fetchTile(e.key, e.abort.signal);
        break;
      } catch {
        if (e.dead) break;
        if (attempt < PAUSES.length) await sleep(PAUSES[attempt]);
      }
    }
    if (e.dead) return; // released meanwhile; _release already corrected the counts
    this.downloading--;
    e.abort = null;
    if (!heights) {
      e.state = 'failed';
      e.retryAt = performance.now() + RETRY_MS;
      this.failed.push(e);
      this.onTileFailed(e.key);
    } else {
      e.data = { key: e.key, tx: e.tx, tz: e.tz, heights, json: null, walls: [], records: [], ready: false };
      this.store.addTile(e.key, e.data);
      e.state = 'building';
      e.objects = [];
      e.group = new THREE.Group();
      this.building.push(e);
    }
    this._notify();
  }

  // One layer's build for the first tile in line. The last layer makes the tile ready.
  _runJob(e) {
    const layer = this.layers[e.job];
    const object = layer.build(e.data);
    e.objects.push(object);
    e.group.add(object);
    if (++e.job < this.layers.length) return;
    this.building.shift();
    e.state = 'ready';
    e.data.ready = true;
    this.scene.add(e.group);
    this.far.get(e.key).visible = false;
    this.onTileReady(e.data);
    this._notify();
  }

  _done(tx, tz) {
    if (!inRange(tx, tz, this.store.manifest.tileRange)) return true;
    const e = this.entries.get(tileKey(tx, tz));
    return !!e && (e.state === 'ready' || e.state === 'failed');
  }

  _notify() {
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      let ok = true;
      for (let dz = -1; dz <= 1 && ok; dz++) for (let dx = -1; dx <= 1 && ok; dx++) ok = this._done(w.tx + dx, w.tz + dz);
      if (ok || w.focus !== this.focus) { // done, or a later teleport took over and this area may have been released
        this.waiters.splice(i--, 1);
        if (this.focus === w.focus) this.focus = null; // before the caller continues, so the player's position rules again
        w.resolve();
      }
    }
    if (this.settledWaiters.length && this.queue.length + this.downloading + this.building.length === 0) {
      for (const r of this.settledWaiters.splice(0)) r();
    }
  }

  // Resolves once each tile of the 3 x 3 around the point is ready or failed. The point wins over the player's
  // position until then, so the tiles are not unloaded while the player is still somewhere else.
  ensureNear(x, z) {
    const focus = { x, z };
    this.focus = focus;
    this.update(x, z);
    const [tx, tz] = tileOf(x, z);
    return new Promise(resolve => {
      this.waiters.push({ tx, tz, resolve, focus });
      this._notify();
    });
  }

  // Resolves when no tile is downloading, queued or building. Tiles waiting for a retry do not count.
  settled() {
    return new Promise(resolve => {
      this.settledWaiters.push(resolve);
      this._notify();
    });
  }

  tileState(x, z) {
    const [tx, tz] = tileOf(x, z);
    if (!inRange(tx, tz, this.store.manifest.tileRange)) return 'ready';
    const e = this.entries.get(tileKey(tx, tz));
    if (!e) return 'loading';
    return e.state === 'ready' ? 'ready' : e.state === 'failed' ? 'failed' : 'loading';
  }

  tileLod(key) {
    const e = this.entries.get(key), far = this.far.get(key);
    return { detail: !!e && e.state === 'ready', farTerrain: !!far && far.visible, farBoxes: false };
  }

  stats() {
    let nearTiles = 0;
    for (const e of this.entries.values()) if (e.state === 'ready') nearTiles++;
    return { nearTiles, loadingTiles: this.queue.length + this.downloading + this.building.length, failedTiles: this.failed.length };
  }
}
