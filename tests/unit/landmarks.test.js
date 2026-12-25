import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readdirSync, readFileSync } from 'node:fs';
import { createPlayer } from '../../src/player/player.js';
import { LANDMARKS, landmarkSkipIds, landmarksLayer } from '../../src/landmarks/index.js';
import { isSkipped, decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls } from '../../src/shared/collide.js';
import { makeStore } from '../../src/world/store.js';
import { groundAt, MOVE } from '../../src/shared/move.js';

// A made-up 20 x 20 m building from (10, 10) to (30, 30), in tile 0_0, over flat ground at height 0.
const json = () => ({ v: 1, b: [{ id: 'w1', h: 8, y: 0, y0: 0, r: [[100, 100, 300, 100, 300, 300, 100, 300]] }], p: [], a: [], t: [] });
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: 0, tz1: 0 }, bakedAt: 't' };
function world() {
  const store = makeStore(manifest, { meta: { nx: 17, nz: 17, x0: 0, z0: 0 }, arrays: { h: new Int16Array(17 * 17) } });
  const data = { key: '0_0', tx: 0, tz: 0, heights: new Int16Array(65 * 65), json: json(), walls: [], records: [] };
  store.addTile('0_0', data);
  data.records = decodeBuildings(data.json, 0, 0, store.heightAt);
  data.walls = buildTileWalls(data.records, data.json, 0, 0);
  return { store, data };
}
const RAMP = { ring: [0, 40, 40, 40, 40, 60, 0, 60], plane: [0.1, 0, 2] };
const boxModule = (over = {}) => ({
  id: 'test-hall', name: 'Test Hall', osmIds: ['w1'],
  build: ({ THREE: T, paint, material }) => new T.Mesh(paint(new T.BoxGeometry(1, 1, 1).toNonIndexed(), 'white'), material),
  collision: () => [[10, 10, 30, 10, 30, 20, 10, 20]],
  surfaces: () => [RAMP],
  spawn: () => ({ x: 1, z: 2, yaw: 3 }),
  ...over,
});

test('every landmark module has an id, a name, osm ids and a build function, and ids are unique', () => {
  assert.ok(LANDMARKS.length >= 1);
  for (const m of LANDMARKS) {
    assert.ok(typeof m.id === 'string' && m.id.length, 'id');
    assert.ok(typeof m.name === 'string' && m.name.length, 'name');
    assert.ok(Array.isArray(m.osmIds) && m.osmIds.length > 0, 'osmIds');
    assert.equal(typeof m.build, 'function');
  }
  assert.equal(new Set(LANDMARKS.map(m => m.id)).size, LANDMARKS.length);
});

test('the skip set holds the landmark records, their later rings included, and nothing longer', () => {
  const skip = landmarkSkipIds();
  assert.equal(isSkipped('r1074686', skip), true);
  assert.equal(isSkipped('r1074686_1', skip), true);
  assert.equal(isSkipped('r10746860', skip), false);
});

test('groundAt: terrain off a surface, the deck only from a step below it or above, the highest for a teleport', () => {
  const ground = () => 0.5;
  const deck = [{ ring: [0, 0, 10, 0, 10, 10, 0, 10], plane: [0, 0, 3] }];
  assert.equal(groundAt(20, 5, 3, ground, deck), 0.5, 'off the deck');
  assert.equal(groundAt(5, 5, 3, ground, deck), 3, 'standing on the deck');
  assert.equal(groundAt(5, 5, 3 - MOVE.STEP_UP + 0.01, ground, deck), 3, 'a step below');
  assert.equal(groundAt(5, 5, 3 - MOVE.STEP_UP - 0.01, ground, deck), 0.5, 'more than a step below');
  assert.equal(groundAt(5, 5, 0.5, ground, deck), 0.5, 'under the deck');
  assert.equal(groundAt(5, 5, Infinity, ground, deck), 3, 'a teleport lands on top');
  assert.equal(groundAt(5, 5, 9, () => 4, deck), 4, 'the terrain wins where it is higher');
  assert.equal(groundAt(5, 5, 0.5, ground), 0.5, 'no surfaces');
  const ramp = [{ ring: [0, 0, 10, 0, 10, 10, 0, 10], plane: [0.1, 0.2, 1] }];
  assert.ok(Math.abs(groundAt(4, 2, 2, ground, ramp) - (0.1 * 4 + 0.2 * 2 + 1)) < 1e-12);
});

test('a landmark replaces the walls and inside of its record, and its surfaces reach the store', () => {
  const { store, data } = world();
  assert.equal(store.inside(20, 25), true, 'the footprint, before');
  landmarksLayer({ heightAt: store.heightAt, modules: [boxModule()] }).prepare(data);
  assert.equal(store.inside(20, 25), false, 'outside the landmark’s own rings');
  assert.equal(store.inside(20, 15), true);
  assert.equal(store.inOutline(20, 25), false);
  assert.equal(data.walls.length, 16, 'four walls of the new ring');
  assert.ok(store.wallsNear(20, 20).includes(data.walls), 'the store sees the new walls');
  assert.equal(store.surfacesNear(5, 45).length, 1);
  assert.equal(groundAt(20, 45, 4, store.heightAt, store.surfacesNear(20, 45)), 4);
  store.removeTile('0_0');
  assert.equal(store.surfacesNear(5, 45).length, 0, 'gone with the tile');
});

test('without collision the footprint stays', () => {
  const { store, data } = world();
  const before = Array.from(data.walls);
  landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ collision: undefined, surfaces: undefined })] }).prepare(data);
  assert.deepEqual(Array.from(data.walls), before);
  assert.equal(store.inside(20, 25), true);
});

test('the layer builds what its tile holds, counts it, and releases the geometry but not the shared material', () => {
  const { store, data } = world();
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule()] });
  assert.deepEqual(layer.list(), [{ id: 'test-hall', present: false, triangles: 0, drawCalls: 0 }]);
  layer.prepare(data);
  const object = layer.build(data);
  assert.deepEqual(layer.list(), [{ id: 'test-hall', present: true, triangles: 12, drawCalls: 1 }]);
  let geometries = 0, materials = 0;
  object.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.addEventListener('dispose', () => geometries++);
    o.material.addEventListener('dispose', () => materials++);
  });
  layer.dispose(object);
  assert.deepEqual([geometries, materials], [1, 0]);
  assert.equal(layer.list()[0].present, false);
  assert.equal(layer.build({ ...data, records: [] }).children.length, 0, 'another tile has nothing');
});

test('a build that throws is reported and the generated building stands in its place, footprint and all', () => {
  const { store, data } = world();
  const before = Array.from(data.walls), seen = [];
  const layer = landmarksLayer({
    heightAt: store.heightAt, modules: [boxModule({ build: () => { throw new Error('boom'); } })],
    onError: (m, e) => seen.push([m.id, e.message]),
  });
  layer.prepare(data);
  const object = layer.build(data);
  assert.deepEqual(seen, [['test-hall', 'boom']]);
  const meshes = [];
  object.traverse(o => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 1, 'the generated building');
  assert.ok(meshes[0].geometry.index.count > 0);
  assert.deepEqual(Array.from(data.walls), before, 'its walls are the footprint again');
  assert.equal(store.inside(20, 25), true);
  assert.equal(store.surfacesNear(5, 45).length, 0);
  assert.equal(layer.list()[0].present, false);
  assert.equal(layer.spawn('test-hall'), null, 'no spawn for a landmark that did not build');
  // The next time the tile loads, the broken module is left alone.
  const again = world();
  layer.prepare(again.data);
  assert.equal(again.store.inside(20, 25), true);
  assert.equal(seen.length, 1);
});

test('spawn comes from the module', () => {
  const { store } = world();
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule()] });
  assert.deepEqual(layer.spawn('test-hall'), { x: 1, z: 2, yaw: 3 });
  assert.equal(layer.spawn('nothing'), null);
});

test('the layer object is a Group that can join a scene', () => {
  const { store, data } = world();
  assert.ok(landmarksLayer({ heightAt: store.heightAt, modules: [] }).build(data) instanceof THREE.Group);
});

// The same building with a passage 4 m wide through it from west to east, 3 m clear.
function passageWorld() {
  const w = world();
  w.data.json.b[0].g = [{ a: [100, 200], b: [300, 200], w: 4, c: 3 }];
  w.data.records = decodeBuildings(w.data.json, 0, 0, w.store.heightAt);
  w.data.walls = buildTileWalls(w.data.records, w.data.json, 0, 0);
  return w;
}
const plain = { collision: undefined, surfaces: undefined };

test('a module can raise the clear height of its passages, and the camera ceiling follows', () => {
  const { store, data } = passageWorld();
  assert.equal(store.ceilingAt(20, 20), 3);
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ ...plain, passageClear: 4.5 })] });
  layer.prepare(data);
  assert.equal(store.ceilingAt(20, 20), 4.5);
  layer.prepare(data);
  assert.equal(store.ceilingAt(20, 20), 4.5, 'preparing again changes nothing');
});

test('a module that fails gives the passage its map height back', () => {
  const { store, data } = passageWorld();
  const layer = landmarksLayer({
    heightAt: store.heightAt, onError: () => {},
    modules: [boxModule({ ...plain, passageClear: 4.5, build: () => { throw new Error('boom'); } })],
  });
  layer.prepare(data);
  layer.build(data);
  assert.equal(store.ceilingAt(20, 20), 3);
});

const LID = { ring: [12, 16, 28, 16, 28, 24, 12, 24], y: 2.4 };

test('a ceiling holds the camera down and only over its ring', () => {
  const { store, data } = world();
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ ...plain, ceilings: () => [LID, { ring: LID.ring, y: 5 }] })] });
  assert.equal(store.ceilingAt(20, 20), null);
  layer.prepare(data);
  assert.equal(store.ceilingAt(20, 20), 2.4, 'the lowest of those over the point');
  assert.equal(store.ceilingAt(11, 20), null);
  assert.equal(store.ceilingAt(20, 26), null);
  layer.prepare(data);
  assert.equal(data.ceilings.length, 2, 'preparing again adds nothing');
  store.removeTile('0_0');
  assert.equal(store.ceilingAt(20, 20), null, 'gone with the tile');
});

test('a module with ceilings silences its records\' passage ceilings, and no others', () => {
  const { store, data } = passageWorld();
  // a second building east of the first, with its own passage, that no module takes
  data.json.b.push({ id: 'w2', h: 8, y: 0, y0: 0, r: [[400, 100, 600, 100, 600, 300, 400, 300]], g: [{ a: [400, 200], b: [600, 200], w: 4, c: 3.5 }] });
  data.records = decodeBuildings(data.json, 0, 0, store.heightAt);
  const lid = { ring: [12, 19, 16, 19, 16, 21, 12, 21], y: 5 };
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ ...plain, ceilings: () => [lid] })] });
  layer.prepare(data);
  assert.equal(store.ceilingAt(25, 20), null, 'the passage of its own record is silent');
  assert.equal(store.ceilingAt(14, 20), 5, 'and what the module says is heard, higher than the passage was');
  assert.equal(store.ceilingAt(50, 20), 3.5, 'another record keeps its passage');
  const failing = landmarksLayer({
    heightAt: store.heightAt, onError: () => {},
    modules: [boxModule({ ...plain, ceilings: () => [lid], build: () => { throw new Error('boom'); } })],
  });
  failing.prepare(data);
  failing.build(data);
  assert.equal(store.ceilingAt(25, 20), 3, 'a module that fails gives the passage back');
  assert.equal(store.ceilingAt(14, 20), 3);
});

test('a ceiling over a passage lowers it', () => {
  const { store, data } = passageWorld();
  data.ceilings = [{ ring: LID.ring, y: 2.4 }];
  assert.equal(store.ceilingAt(20, 20), 2.4);
});

test('the layer yields between two modules', () => {
  const { store, data } = world();
  data.json.b.push({ id: 'w2', h: 8, y: 0, y0: 0, r: [[400, 100, 600, 100, 600, 300, 400, 300]] });
  data.records = decodeBuildings(data.json, 0, 0, store.heightAt);
  const calls = [];
  const module = (id, record) => boxModule({ ...plain, id, osmIds: [record], build: ctx => { calls.push(id); return boxModule().build(ctx); } });
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [module('one', 'w1'), module('none', 'w9'), module('two', 'w2')] });
  layer.prepare(data);
  const pieces = layer.pieces(data);
  assert.equal(pieces.next().done, false);
  assert.deepEqual(calls, ['one']);
  assert.equal(pieces.next().done, false);
  assert.deepEqual(calls, ['one', 'two']);
  const last = pieces.next();
  assert.equal(last.done, true);
  assert.equal(last.value.children.length, 2);
  assert.equal(layer.build(data).children.length, 2, 'build runs it to the end');

  // a tile released half way: what was built goes with it
  const half = layer.pieces(data);
  half.next();
  assert.equal(layer.list()[0].present, true);
  half.return();
  assert.equal(layer.list()[0].present, false);
});

test('a low ring stops the player but not the camera', () => {
  const { store, data } = world();
  const low = Object.assign([10, 40, 30, 40, 30, 41, 10, 41], { low: true, top: 1.1 });
  landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ collision: () => [[10, 10, 30, 10, 30, 30, 10, 30], low] })] }).prepare(data);
  const count = sets => sets.reduce((n, w) => n + w.length / 4, 0);
  assert.equal(count(store.wallsNear(20, 40)), 8, 'both rings stop the player');
  assert.equal(count(store.boomWallsNear(20, 40)), 4, 'the camera sees only the tall one');
  assert.equal(store.inside(20, 40.5), true);
  assert.deepEqual(store.lowNear(20, 40), [low], 'the camera is told of it, with its top');
});

test('a low ring with `from` is looked over only from that height: below it, it is a wall to the camera too', () => {
  const { store, data } = world();
  const low = Object.assign([10, 40, 30, 40, 30, 41, 10, 41], { low: true, top: 3.5, from: 2 });
  landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ collision: () => [[10, 10, 30, 10, 30, 30, 10, 30], low] })] }).prepare(data);
  const count = sets => sets.reduce((n, w) => n + w.length / 4, 0);
  assert.equal(count(store.wallsNear(20, 40)), 8, 'it stops the player at any height');
  assert.equal(count(store.boomWallsNear(20, 40, 2.5)), 4, 'from the upper level the camera looks over it');
  assert.equal(count(store.boomWallsNear(20, 40, 0)), 8, 'from below it pulls the camera in');
  assert.deepEqual(store.lowNear(20, 40, 2.5), [low]);
  assert.deepEqual(store.lowNear(20, 40, 0), [], 'and the camera is not lifted over it');
  assert.equal(count(store.boomWallsNear(20, 40)), 4, 'with no height given it is low');
});

test('without a low ring the camera meets the same walls as the player', () => {
  const { store, data } = world();
  assert.deepEqual(store.boomWallsNear(20, 20), store.wallsNear(20, 20));
});

test('footprintAt gives the one ring of a landmark that holds the point', () => {
  const { store, data } = world();
  const a = [10, 10, 14, 10, 14, 14, 10, 14], b = [20, 20, 30, 20, 30, 30, 20, 30];
  landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ collision: () => [a, b] })] }).prepare(data);
  assert.deepEqual(store.footprintAt(12, 12), a);
  assert.deepEqual(store.footprintAt(25, 25), b);
});

test('place lands on the highest surface and refit keeps the player at the height they are at', () => {
  const deck = [{ ring: [0, 0, 10, 0, 10, 10, 0, 10], plane: [0, 0, 3] }];
  const player = createPlayer({ env: { heightAt: () => 0, surfaces: () => deck }, x: 20, z: 5 });
  player.place(5, 5);
  assert.equal(player.state.y, 3, 'on top of the deck');
  player.refit();
  assert.equal(player.state.y, 3, 'still on it');
  player.place(20, 5);
  player.state.x = 5; // walked in underneath
  player.refit();
  assert.equal(player.state.y, 0, 'under it');
});

test('a spawn that throws is reported and there is no spawn', () => {
  const { store } = world();
  const seen = [];
  const layer = landmarksLayer({
    heightAt: store.heightAt, onError: (m, e) => seen.push(e.message),
    modules: [boxModule({ spawn: () => { throw new Error('nowhere'); } })],
  });
  assert.equal(layer.spawn('test-hall'), null);
  assert.deepEqual(seen, ['nowhere']);
});

test('the records of each landmark lie in one tile of the baked data', () => {
  const dir = new URL('../../public/data/t/', import.meta.url);
  const tiles = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).b || []);
  for (const module of LANDMARKS) {
    const ids = new Set(module.osmIds);
    const holding = tiles.filter(b => b.some(r => isSkipped(r.id, ids)));
    assert.equal(holding.length, 1, `${module.id} is in ${holding.length} tiles`);
  }
});

// Each way a module can hand over something unusable, or throw: the generated building keeps its own walls and passage.
const wrong = {
  'a deck without a ring': { surfaces: () => [{ plane: [0, 0, 2] }] },
  'a deck without a plane': { surfaces: () => [{ ring: RAMP.ring }] },
  'surfaces that are not a list': { surfaces: () => ({ decks: [RAMP] }) },
  'surfaces that throw': { surfaces: () => { throw new Error('boom'); } },
  'rings that are not a list': { collision: () => ({ rings: [[10, 10, 30, 10, 30, 30]] }) },
  'a missing ring in the list': { collision: () => [undefined] },
  'a ring that is not numbers': { collision: () => [[{ x: 1 }, 2, 3, 4, 5, 6]] },
  'collision that throws': { collision: () => { throw new Error('boom'); } },
  'ceilings that are not a list': { ceilings: () => ({ ring: RAMP.ring, y: 2 }) },
  'a ceiling without a height': { ceilings: () => [{ ring: RAMP.ring }] },
};
for (const [what, over] of Object.entries(wrong)) {
  test(`a module with ${what} leaves the ordinary building`, () => {
    const { store, data } = passageWorld();
    const before = Array.from(data.walls), seen = [];
    const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ passageClear: 4.5, ...over })], onError: m => seen.push(m.id) });
    layer.prepare(data);
    assert.deepEqual(seen, ['test-hall']);
    assert.deepEqual(Array.from(data.walls), before, 'the walls of the footprint and its passage');
    assert.equal(data.records[0].solid, undefined);
    assert.equal(store.ceilingAt(20, 20), 3, 'the passage height of the map');
    assert.equal(store.inside(20, 25), true);
    assert.equal(store.surfacesNear(5, 45).length, 0);
    let meshes = 0;
    layer.build(data).traverse(o => { if (o.isMesh) meshes += o.geometry.index ? 1 : 0; });
    assert.equal(meshes, 1, 'the generated building');
  });
}

test('a build that returns nothing to draw leaves the ordinary building', () => {
  const { store, data } = world();
  const seen = [];
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule({ build: () => ({}) })], onError: m => seen.push(m.id) });
  layer.prepare(data);
  const object = layer.build(data);
  assert.deepEqual(seen, ['test-hall']);
  assert.ok(object.children[0]?.isMesh);
  assert.equal(store.inside(20, 25), true);
});

// The Realistic look's material reads what each vertex is made of, which only a model that was dressed says.
test('under a dress, `material` is still the plain one, so a module that knows nothing of it is drawn in its own colours', () => {
  const { store, data } = world();
  const dress = { material: new THREE.MeshBasicMaterial() };
  const layer = landmarksLayer({ heightAt: store.heightAt, modules: [boxModule()], dress });
  layer.prepare(data);
  const { material } = layer.build(data).children[0];
  assert.notEqual(material, dress.material);
  assert.equal(material.vertexColors, true);
});
