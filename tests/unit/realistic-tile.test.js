// The Realistic tile as a whole, over the tiles that are shipped: the rules, the front walls and the shapes joined up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildRealisticTile } from '../../src/realistic/index.js';
import { surroundings } from '../../src/realistic/site.js';
import { LAYER, dressFor } from '../../src/realistic/rules.js';
import { SHAPE } from '../../src/realistic/batch.js';
import { frontsById } from '../../src/realistic/fronts.js';
import { FRONTS } from '../../src/realistic/fronts-data.js';
import { entry, json as house, GABLE, FLAT } from './front-kit.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { roofHeightAt } from '../../src/shared/roofs.js';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';
import { parseKey, tileOrigin } from '../../src/shared/tilegrid.js';
import { landmarkSkipIds } from '../../src/landmarks/index.js';
import { shippedTiles } from './shipped.js';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const config = read('world.config.json');
const tiles = shippedTiles().map((name) => {
  const [tx, tz] = parseKey(name.slice(0, -5));
  return { tx, tz, json: read(`public/data/t/${name}`) };
});
const material = new THREE.MeshBasicMaterial();
const context = (over = {}) => ({
  heightAt: () => 0, around: surroundings(tiles), campus: config.campus, plain: config.plainGround, detail: 1, material, ...over,
});
const build = (tile, records, skip, ctx) => buildRealisticTile({ ...tile, records }, skip, ctx).geometry;
const attr = (g, name, i) => { const a = g.attributes[name]; return [...a.array.slice(a.itemSize * i, a.itemSize * (i + 1))]; };

test('nothing new on plain ground, no landmark drawn twice, halls in stone and doors told to their walls', () => {
  const ctx = context(), skip = landmarkSkipIds();
  let skipped = 0, halls = 0, doors = 0, shapes = 0;
  for (const tile of tiles) {
    const records = decodeBuildings(tile.json, tile.tx, tile.tz, () => 0);
    if (!records.length) continue;
    const g = build(tile, records, skip, ctx);
    const kept = records.filter((r) => !skip.has(r.id.split('_')[0]) && !skip.has(r.id));
    if (kept.length !== records.length) {
      skipped += records.length - kept.length;
      const without = build(tile, kept, new Set(), ctx);
      assert.equal(g.attributes.position.count, without.attributes.position.count, `${tile.tx}_${tile.tz}: a skipped building is drawn`);
    }
    if (!g) continue;
    for (let i = 0; i < g.attributes.position.count; i++) {
      const [x, , z] = attr(g, 'position', i), kind = g.attributes.aFac.array[4 * i + 3];
      if (kind === SHAPE) {
        shapes++;
        for (const ring of config.plainGround) assert.ok(!pointInRing(ring, x, z), `a shape at ${x}, ${z}`);
      }
      if (g.attributes.aDoor.array[4 * i] > -9000) doors++;
    }
    for (const rec of kept) {
      if (rec.kind !== 'university' || !rec.roof?.faces.some((f) => !f.flat)) continue;
      const one = build(tile, [rec], new Set(), ctx);
      if (!one) continue;
      halls++;
      assert.ok([...one.attributes.aMat.array].some((v, i) => i % 3 === 0 && v === LAYER.stone), `${rec.id}: not stone`);
    }
  }
  assert.ok(skipped > 0 && halls > 10 && shapes > 10000 && doors > 500, `${skipped} skipped, ${halls} halls, ${shapes} shapes, ${doors} door vertices`);
});

test('a front wall over a tile edge takes the ground where it stands', () => {
  // the building starts in tile (0, 0) and its east wall, on the road, is 14 m into the next one
  const rec = { id: 'w1', k: 'house', y: 0, y0: -1, h: 6, r: [[2500, 1000, 2700, 1000, 2700, 1080, 2500, 1080]] };
  const json = { b: [rec], p: [{ k: 'road', w: 6, pts: [2850, 0, 2850, 2000] }], a: [], t: [] };
  const tile = { tx: 0, tz: 0, json };
  const heightAt = (x) => (x > 260 ? 2 : 0);
  const ctx = { ...context({ heightAt, around: surroundings([tile]), campus: config.campus, plain: [] }) };
  const g = build(tile, decodeBuildings(json, 0, 0, heightAt), new Set(), ctx);
  let low = Infinity;
  for (let i = 0; i < g.attributes.position.count; i++) {
    const [x, y] = attr(g, 'position', i);
    if (g.attributes.aFac.array[4 * i + 3] === SHAPE && Math.abs(x - 270.06) < 0.001) low = Math.min(low, y);
  }
  assert.ok(Math.abs(low - 2) < 0.01, `the door starts at ${low}`);
});

test('every chimney stands wholly over its roof', () => {
  const around = surroundings(tiles);
  let checked = 0;
  for (const tile of tiles) {
    const near = around(tile.tx, tile.tz);
    assert.ok(near);
    for (const rec of decodeBuildings(tile.json, tile.tx, tile.tz, () => 0)) {
      if (!rec.roof) continue;
      const g = build(tile, [rec], new Set(), context({ around }));
      if (!g) continue;
      const corners = [];
      for (let i = 0; i < g.attributes.position.count; i++) {
        if (g.attributes.aMat.array[3 * i] !== LAYER.brick || g.attributes.aFac.array[4 * i + 3] !== SHAPE) continue;
        corners.push(attr(g, 'position', i));
      }
      if (!corners.length) continue;
      const foot = Math.min(...corners.map((p) => p[1]));
      const mx = corners.reduce((s, p) => s + p[0], 0) / corners.length, mz = corners.reduce((s, p) => s + p[2], 0) / corners.length;
      checked++;
      for (const [x, , z] of corners) {
        const under = roofHeightAt(rec.roof, x + (mx - x) * 0.01, z + (mz - z) * 0.01);
        assert.ok(under !== null && foot <= under + 0.1, `${rec.id}: a corner over ${under}, foot ${foot}`);
      }
    }
  }
  assert.ok(checked > 100, `${checked} chimneys`);
});

const shapesOf = (g) => Array.from({ length: g.attributes.position.count }, (_, i) => i)
  .filter((i) => g.attributes.aFac.array[4 * i + 3] === SHAPE).map((i) => attr(g, 'position', i));

test('the plain ground and the campus the tile is given are used', () => {
  // no door happens to stand on the ground kept plain, so a ring is laid over one that does stand somewhere
  const house = { id: 'w1', k: 'house', y: 0, y0: 0, h: 6, r: [[1000, 1000, 1100, 1000, 1100, 1080, 1000, 1080]] };
  const big = { id: 'w4', k: 'yes', y: 0, y0: 0, h: 9, r: [[1500, 1000, 1900, 1000, 1900, 1300, 1500, 1300]] };
  const tile = { tx: 0, tz: 0, json: { b: [house, big], p: [{ k: 'road', w: 6, pts: [0, 1400, 2500, 1400] }], a: [], t: [] } };
  const around = surroundings([tile]), records = decodeBuildings(tile.json, 0, 0, () => 0);
  const lawn = [99, 108.01, 111, 108.01, 111, 112, 99, 112];
  const front = (ctx) => shapesOf(build(tile, [records[0]], new Set(), ctx)).filter(([x, , z]) => pointInRing(lawn, x, z));
  assert.ok(front(context({ around, plain: [] })).length > 0);
  assert.equal(front(context({ around, plain: [lawn] })).length, 0);

  const campus = [140, 90, 200, 90, 200, 140, 140, 140];
  const wall = (on) => dressFor(records[1], { height: 9, campus: on }).wallLayer;
  assert.ok(pointInRings([campus], 170, 115) && wall(true) !== wall(false), 'the campus changes this one');
  const layers = (ctx) => new Set(build(tile, [records[1]], new Set(), ctx).attributes.aMat.array.filter((_, i) => i % 3 === 0));
  assert.ok(layers(context({ around, campus: [0, 0, 1, 0, 1, 1] })).has(wall(false)));
  assert.ok(layers(context({ around, campus })).has(wall(true)));
});

// The made-up house with a front, in a tile of its own, with a road before its front.
function withFront(f, e, kind = 'commercial') {
  const json = { b: [{ ...house(f), k: kind }], p: [{ k: 'road', w: 6, pts: [-200, 200, 300, 200] }], a: [], t: [] };
  const tile = { tx: 0, tz: 0, json };
  const ctx = context({ around: surroundings([tile]), plain: [], fronts: e ? frontsById([e]) : new Map() });
  return build(tile, decodeBuildings(json, 0, 0, () => 0), new Set(), ctx);
}
const points = (g) => Array.from({ length: g.attributes.position.count }, (_, i) => ({ p: attr(g, 'position', i), n: attr(g, 'normal', i), kind: g.attributes.aFac.array[4 * i + 3], door: g.attributes.aDoor.array[4 * i] }));

test('without an entry the tile is byte for byte as before', () => {
  const plain = withFront(FLAT, null), other = withFront(FLAT, { ...entry(), id: 'w2' });
  for (const name of Object.keys(plain.attributes)) assert.deepEqual(other.attributes[name].array, plain.attributes[name].array, name);
  assert.deepEqual(other.index.array, plain.index.array);
});

test('a front draws no rule door or porch, and no coping or eave on its own wall, and its side walls keep theirs', () => {
  // the house is a shop, which by rule has a door with a doorstep on the road and a coping or cornice all round
  const ruled = points(withFront(FLAT, null));
  assert.ok(ruled.some((v) => v.door > -9000), 'the rule gives it a door');
  const g = withFront(FLAT, entry({ cornice: 'none', top: 7, upper: null }));
  assert.ok(points(g).every((v) => v.door === points(g)[0].door && v.door < -9000), 'no wall is told of a door');
  // the coping stands 0.12 m out: along the sides it does, along the front only the front's own, 0.07 m out
  const high = points(g).filter((v) => v.kind === SHAPE && v.p[1] > 6.5);
  assert.ok(high.some((v) => Math.abs(v.p[0] - 12.12) < 0.001) && high.some((v) => Math.abs(v.p[0] + 0.12) < 0.001), 'the sides keep theirs');
  assert.ok(high.every((v) => v.p[2] < 8.08), 'and the front has none by rule');
  // an eave: a gable roof has one along each side, none over the front it has
  const eaves = (e) => points(withFront(GABLE, e)).filter((v) => v.kind === SHAPE && v.p[0] < -0.2);
  assert.ok(eaves(null).length > 0 && eaves(entry()).length > 0, 'the sides keep their eaves');
});

test('no step of a tile with street fronts makes a road surface that was not made ready in steps', () => {
  const tile = tiles.find((t) => t.tx === 2 && t.tz === -2);
  // a tile's road record is read again only to make its surface
  let now = null;
  const whole = [];
  const watched = tiles.map(({ tx, tz, json }) => {
    const copy = { ...json };
    Object.defineProperty(copy, 'r', { get: () => (now && whole.push(`${tx}_${tz} by ${now}`), json.r) });
    return { tx, tz, json: copy };
  });
  const around = surroundings(watched);
  let paved = 0;
  const ctx = context({
    fronts: frontsById(FRONTS),
    around: (tx, tz) => {
      const near = around(tx, tz);
      return { ...near, prepare: near.prepare, paving: (x, z, ground) => {
        paved++;
        now = `paving at ${x.toFixed(1)}, ${z.toFixed(1)}`;
        const h = near.paving(x, z, ground);
        now = null;
        return h;
      } };
    },
  });
  build(tile, decodeBuildings(tile.json, 2, -2, () => 0), new Set(), ctx);
  assert.ok(paved > 0, 'the fronts ask for the walks before them');
  assert.deepEqual([...new Set(whole.map((w) => w.split(' ')[0]))], [], whole[0]);
});
