// streamer.js: keeps full-detail tiles around the player and the coarse ground everywhere else. A tile without files
// (store.has) is never asked for: it is plain land, and counts as ready.
//
// A tile moves queued -> downloading -> building -> ready, or to failed. Within `nearRadius` tiles of the player it is
// wanted; once it is more than nearRadius + 1 away it is released: its meshes are disposed, its heights leave the store
// and it is drawn coarse again. At most two tiles download at once. Building is one job per layer (terrain, ground
// paint, buildings, trees, landmarks, roads, parked cars), run within a 4 ms budget a frame; a layer that offers its
// build in pieces goes on over as many frames as it needs. The first load of a tile is tried 4 times (pauses of 1, 2
// and 4 s, during which it holds no download slot), then the tile is failed. An attempt that stalled (its error says
// `stalled`) is not repeated like that: the tile is failed at once, so that nobody waits out four of them. A failed
// tile gets one single attempt every 10 s while it is wanted, and stays failed until one succeeds. The player stands on
// the coarse ground while a tile is failed. A layer that throws fails its tile the same way, unless it can forsake the
// part of the tile's JSON it was made from (the roads): then the tile is made again without that part.
import * as THREE from 'three';
import { tileOf, tileKey, parseKey, inRange, updateLoaded, TILE_SIZE } from '../shared/tilegrid.js';
import { FarLand } from './far.js';
import { ribbonIndex } from './far-roads.js';
import { decodeBuildings } from '../shared/tiledata.js';
import { buildTileWalls } from '../shared/collide.js';

const MAX_DOWNLOADS = 2;
const BUDGET_MS = 4;
const PAUSES = [1000, 2000, 4000];
const RETRY_MS = 10_000;
export const LEAD_S = 3; // how far ahead of a car its tiles are chosen: the place it will be in this many seconds

export class TileStreamer {
  // `layers` is [{ name, build(tileData) -> Object3D, dispose(object), refresh?(object), prepare?(tileData),
  // pieces?(tileData), preparing?(tileData), forsake?(json) }]. forsake takes the layer's part out of the JSON and says
  // whether there was one. preparing is a generator run over as many frames as it needs before the
  // first layer is built, for what prepare would take too long over. pieces is a generator that yields between parts of the work and returns the object; it is used
  // instead of build, and gets return() when the tile is released half way. prepare is
  // called as soon as a tile's records and walls exist, so collision can be changed before anyone walks there. refresh is called when a
  // neighbouring tile's heights were added or removed. `onTileFailed(key, error)` is optional. So are two for a look that builds a
  // tile from its neighbours too: needs(tx, tz, signal) resolves when what else the tile is built from has arrived, and
  // may give the tile's own { heights, json } with it; its download lasts until then; onCentre(tx, tz) is told the tile that the wanted ones are now round.
  constructor({ store, scene, quality, layers, onTileReady = () => {}, onTileFailed = () => {}, needs = null, onCentre = () => {} }) {
    this.store = store; this.scene = scene; this.quality = quality; this.layers = layers;
    this.onTileReady = onTileReady; this.onTileFailed = onTileFailed;
    this.needs = needs; this.onCentre = onCentre;
    this.entries = new Map();   // key -> { key, tx, tz, state, data, group, objects, job, pieces, retryAt, abort, attempt, failedOnce, dead }
    this.loaded = new Set();    // keys that are wanted (the streamer's whole book, in any state)
    this.queue = [];            // keys waiting to download, nearest first
    this.building = [];         // entries with downloaded heights, waiting for their layer jobs
    this.failed = [];           // entries waiting to be retried
    this.downloading = 0;
    this.waiting = 0;           // first-load tiles sleeping between attempts
    this.waiters = [];          // { tx, tz, resolve } from ensureNear
    this.settledWaiters = [];
    this.centre = { tx: NaN, tz: NaN };
    this.focus = null;          // while ensureNear is pending, the area it asked for wins over the player's position
    this.far = new FarLand(store); // the coarse ground and boxes of every tile that is not shown in full detail
    for (const mesh of this.far.meshes) scene.add(mesh);
  }

  // Call every frame with the player's position: it decides what is wanted, starts downloads and runs build jobs.
  // In a car, (aheadX, aheadZ) is where it will be in LEAD_S seconds: the wanted tiles are round that place, but round a
  // tile no more than one from the player's, so that the player's own stays wanted.
  update(x, z, aheadX = x, aheadZ = z) {
    if (this.focus) { x = aheadX = this.focus.x; z = aheadZ = this.focus.z; }
    const [px, pz] = tileOf(x, z), [ax, az] = tileOf(aheadX, aheadZ);
    const tx = Math.min(Math.max(ax, px - 1), px + 1), tz = Math.min(Math.max(az, pz - 1), pz + 1);
    if (tx !== this.centre.tx || tz !== this.centre.tz) { this.centre.tx = tx; this.centre.tz = tz; this._retarget(tx, tz); this.onCentre(tx, tz); }
    this._pump();
    const unfinished = !this.far.complete;
    this.far.update((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE, BUDGET_MS, this.quality.nearRadius); // fine round the wanted tiles
    if (unfinished && this.far.complete) this._notify();
  }

  // The main roads for the distant land: the overview, and the road graph for the width of each where there is one.
  setRoads(overview, graph = null) {
    this.far.setRoads(ribbonIndex(overview, graph, this.store.farRange));
  }

  _retarget(tx, tz) {
    const { load, unload } = updateLoaded(this.loaded, tx, tz, this.quality.nearRadius, this.store.manifest.tileRange, this.store.has);
    for (const key of unload) this._release(key);
    for (const key of load) {
      const [kx, kz] = parseKey(key);
      this.loaded.add(key);
      this.entries.set(key, {
        key, tx: kx, tz: kz, state: 'queued', data: null, group: null, objects: null, job: 0, pieces: null, retryAt: 0, abort: null,
        attempt: 0, failedOnce: false, dead: false,
      });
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
    e.pieces?.return();
    if (e.group) this._disposeObjects(e);
    if (e.state === 'downloading') this.downloading--;
    if (e.state === 'waiting') this.waiting--;
    this._drop(this.queue, key);
    this._drop(this.building, e);
    this._drop(this.failed, e);
    if (e.data) { this.store.removeTile(key); this._refreshAround(e.tx, e.tz); }
    this._showFar(key, true);
    this.entries.delete(key);
    this.loaded.delete(key);
    this._notify();
  }

  // A tile's coarse terrain and its boxes show and hide together.
  _showFar(key, on) {
    this.far.show(key, on);
  }

  _disposeObjects(e) {
    this.scene.remove(e.group);
    for (let i = 0; i < e.objects.length; i++) this.layers[i].dispose(e.objects[i]);
    e.group = null; e.objects = null;
  }

  _drop(list, item) {
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
  }

  // A tile's heights came or went: neighbours with a built terrain object, ready or not, that share an edge or corner redo their edge shading.
  _refreshAround(tx, tz) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const n = this.entries.get(tileKey(tx + dx, tz + dz));
        if (!n || !n.objects) continue; // a tile still building has its terrain object already: it needs this too
        for (let i = 0; i < this.layers.length; i++) if (this.layers[i].refresh && n.objects[i]) this.layers[i].refresh(n.objects[i]);
      }
    }
  }

  _pump() {
    const now = performance.now();
    for (let i = 0; i < this.failed.length; i++) {
      const e = this.failed[i];
      if (now >= e.retryAt) { this.failed.splice(i--, 1); e.state = 'queued'; this.queue.push(e.key); }
    }
    while (this.downloading < MAX_DOWNLOADS && this.queue.length) this._download(this.entries.get(this.queue.shift()));
    if (this.building.length) {
      do { this._runJob(this.building[0], now + BUDGET_MS); } while (this.building.length && performance.now() - now < BUDGET_MS);
    }
  }

  // One download attempt. After a failure the first load sleeps (holding no slot) and is queued again; a retry of a
  // failed tile is a single attempt.
  async _download(e) {
    e.state = 'downloading';
    this.downloading++;
    e.abort = new AbortController();
    let heights = null, json = null, stalled = false;
    try {
      // first: the tile's own files are among them, and are not asked for twice
      const held = this.needs ? await this.needs(e.tx, e.tz, e.abort.signal) : undefined;
      const got = held ?? await this.store.fetchTile(e.key, e.abort.signal); // { heights, json }
      ({ heights, json = null } = got);
    } catch (err) { stalled = err?.stalled === true; } // handled below
    if (e.dead) return; // released meanwhile; _release already corrected the counts
    this.downloading--;
    e.abort = null;
    if (heights && this._prepare(e, heights, json)) {
      this._refreshAround(e.tx, e.tz);
      this._begin(e);
      this.building.push(e);
    } else if (heights || stalled) {
      this._fail(e); // no quick retries: the same files would give the same error, and a stall has taken long enough
    } else if (!e.failedOnce && e.attempt < PAUSES.length) {
      e.state = 'waiting';
      this.waiting++;
      setTimeout(() => {
        if (e.dead) return;
        this.waiting--;
        e.state = 'queued';
        this.queue.unshift(e.key);
      }, PAUSES[e.attempt++]);
    } else {
      this._fail(e);
    }
    this._notify();
  }

  _begin(e) {
    e.state = 'building';
    e.objects = [];
    e.group = new THREE.Group();
    e.job = 0;
    e.prepared = false;
  }

  // Records and walls for a downloaded tile. An error here must not leave the tile loading for good.
  _prepare(e, heights, json) {
    let forsaken = null; // the layer whose part of the JSON was taken out, and the error that made it so
    for (;;) {
      try {
        e.data = { key: e.key, tx: e.tx, tz: e.tz, heights, json, walls: [], records: [], ready: false };
        this.store.addTile(e.key, e.data);
        e.data.records = decodeBuildings(json, e.tx, e.tz, this.store.heightAt); // after addTile: passage ceilings read the ground
        e.data.walls = buildTileWalls(e.data.records, json, e.tx, e.tz);
        for (const layer of this.layers) layer.prepare?.(e.data);
        if (forsaken) this._warnForsaken(e, ...forsaken); // only now is it known that it was that part
        return true;
      } catch (err) {
        this.store.removeTile(e.key);
        e.data = null;
        const layer = !forsaken && this.layers.find(l => l.forsake?.(json));
        if (!layer) {
          console.error(`tile ${e.key}: could not be prepared`, err, ...(forsaken ? [`also without its ${forsaken[0].name}, which had failed with`, forsaken[1]] : []));
          e.error = err;
          return false;
        }
        forsaken = [layer, err];
      }
    }
  }

  _warnForsaken(e, layer, err) {
    console.warn(`tile ${e.key}: bad ${layer.name} record, the tile is shown without its ${layer.name}`, err);
  }

  // `error`: what was thrown while it was built; none for a download.
  _fail(e, error = e.error) {
    e.error = undefined;
    e.failedOnce = true;
    e.state = 'failed';
    e.retryAt = performance.now() + RETRY_MS;
    this.failed.push(e);
    this.onTileFailed(e.key, error);
  }

  // One layer's build for the first tile in line, or as much of it as there is time for until `until` when the layer
  // works in pieces (at least one piece, so it always gets on). The last layer makes the tile ready. A layer that throws fails the
  // tile: its partial objects are disposed and its heights leave the store, so the coarse ground shows.
  _runJob(e, until) {
    try {
      // first what every layer makes ready in pieces, which the layers' builds may read
      if (!e.prepared) {
        e.pieces ??= this._preparing(e);
        let step = e.pieces.next();
        while (!step.done && performance.now() < until) step = e.pieces.next();
        if (!step.done) return;
        e.pieces = null;
        e.prepared = true;
        e.job = 0;
        if (performance.now() >= until) return;
      }
      const layer = this.layers[e.job];
      let object;
      if (layer.pieces) {
        e.pieces ??= layer.pieces(e.data);
        let step = e.pieces.next();
        while (!step.done && performance.now() < until) step = e.pieces.next();
        if (!step.done) return; // the next frame goes on
        e.pieces = null;
        object = step.value;
      } else object = layer.build(e.data);
      e.objects.push(object);
      e.group.add(object);
    } catch (err) {
      const layer = this.layers[e.job], { heights, json } = e.data;
      e.pieces = null; // the one that threw is spent
      this._disposeObjects(e);
      this.store.removeTile(e.key);
      e.data = null;
      if (layer.forsake?.(json) && this._prepare(e, heights, json)) { // the same tile again, first in line
        this._warnForsaken(e, layer, err);
        this._begin(e);
        return;
      }
      console.error(`tile ${e.key}: layer ${layer.name} failed`, err);
      this.building.shift();
      this._refreshAround(e.tx, e.tz);
      this._fail(e, err);
      this._notify();
      return;
    }
    if (++e.job < this.layers.length) return;
    this.building.shift();
    e.state = 'ready';
    e.data.ready = true;
    this.scene.add(e.group);
    this._showFar(e.key, false);
    this.onTileReady(e.data);
    this._notify();
  }

  // e.job is the layer that is preparing, so that an error is laid to the right one.
  *_preparing(e) {
    for (e.job = 0; e.job < this.layers.length; e.job++) if (this.layers[e.job].preparing) yield* this.layers[e.job].preparing(e.data);
  }

  _failed(e) { return e.failedOnce && !e.data; }

  // True where no tile is to be had: outside the area, or plain land inside it.
  _empty(tx, tz) { return !inRange(tx, tz, this.store.manifest.tileRange) || !this.store.has(tileKey(tx, tz)); }

  _done(tx, tz) {
    if (this._empty(tx, tz)) return true;
    const e = this.entries.get(tileKey(tx, tz));
    return !!e && (e.state === 'ready' || this._failed(e));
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
    if (this.settledWaiters.length && this.queue.length + this.downloading + this.waiting + this.building.length === 0 && !this.far.building()) {
      for (const r of this.settledWaiters.splice(0)) r();
    }
  }

  // Resolves once each tile of the 3 x 3 around the point is ready or failed. The point wins over the player's
  // position until then, so the tiles are not unloaded while the player is still somewhere else.
  ensureNear(x, z) {
    const focus = { x, z };
    this.focus = focus;
    this.update(x, z);
    this.far.buildClose(); // the land round there is whole before anyone arrives
    const [tx, tz] = tileOf(x, z);
    return new Promise(resolve => {
      this.waiters.push({ tx, tz, resolve, focus });
      this._notify();
    });
  }

  // Resolves when no tile is downloading, queued, waiting between attempts or building, and the far land is whole. Failed tiles waiting for their
  // next retry do not count; a retry that is running does.
  settled() {
    return new Promise(resolve => {
      this.settledWaiters.push(resolve);
      this._notify();
    });
  }

  tileState(x, z) {
    const [tx, tz] = tileOf(x, z);
    if (this._empty(tx, tz)) return 'ready';
    const e = this.entries.get(tileKey(tx, tz));
    if (!e) return 'loading';
    return e.state === 'ready' ? 'ready' : this._failed(e) ? 'failed' : 'loading';
  }

  tileLod(key) {
    const e = this.entries.get(key), coarse = this.far.shown(key); // the boxes are part of the coarse tile
    return { detail: !!e && e.state === 'ready', farTerrain: coarse, farBoxes: coarse };
  }

  // True while a tile is queued, downloading or building, or the far land is being built. No allocation.
  busy() { return this.queue.length + this.downloading + this.building.length > 0 || this.far.building(); }

  stats() {
    let nearTiles = 0, failedTiles = 0;
    for (const e of this.entries.values()) {
      if (e.state === 'ready') nearTiles++;
      else if (this._failed(e)) failedTiles++;
    }
    return { nearTiles, loadingTiles: this.queue.length + this.downloading + this.waiting + this.building.length, failedTiles };
  }
}
