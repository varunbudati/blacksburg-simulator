import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../../src/world/store.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer } from '../../src/shared/move.js';
import { createPlayer } from '../../src/player/player.js';
import { pointInRings } from '../../src/shared/poly.js';

// A small synthetic world: tiles 256 m, tileRange tx -1..0, tz -1..0 (so x and z from -256 to 256).
// Far grid: 33 x 33 at 16 m, origin (-256, -256). Heights in centimetres follow a plane: 100 + 3 * i + 5 * j.
const FAR_N = 33, NEAR_N = 65;
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: -1, tx1: 0, tz1: 0 }, bakedAt: 'test' };
const farPlane = (i, j) => 100 + 3 * i + 5 * j;

function farPack() {
  const h = new Int16Array(FAR_N * FAR_N);
  for (let j = 0; j < FAR_N; j++) for (let i = 0; i < FAR_N; i++) h[j * FAR_N + i] = farPlane(i, j);
  return { meta: { n: FAR_N, x0: -256, z0: -256, farStep: 16 }, arrays: { h } };
}

// A near tile: the same plane sampled every 4 m, plus a bump of +200 cm at the centre so it differs from the far grid.
function nearHeights(tx, tz, bump = 0) {
  const h = new Int16Array(NEAR_N * NEAR_N);
  const i0 = (tx * 256 + 256) / 16, j0 = (tz * 256 + 256) / 16; // far-grid index of the tile corner
  for (let j = 0; j < NEAR_N; j++) {
    for (let i = 0; i < NEAR_N; i++) {
      h[j * NEAR_N + i] = farPlane(i0 + i / 4, j0 + j / 4) + (i === 32 && j === 32 ? bump : 0);
    }
  }
  return h;
}

const tileData = (tx, tz, bump) => ({ key: `${tx}_${tz}`, tx, tz, heights: nearHeights(tx, tz, bump), json: null, walls: [], records: [], ready: true });

test('uses the tile when loaded', () => {
  const store = makeStore(manifest, farPack());
  // The tile centre of 0_0 is (128, 128). Without the tile only the 16 m grid is known: the plane there.
  const farValue = store.heightAt(128, 128);
  assert.equal(farValue, farPlane(24, 24) / 100);
  store.addTile('0_0', tileData(0, 0, 200));
  assert.equal(store.heightAt(128, 128), (farPlane(24, 24) + 200) / 100); // 4 m value now
  assert.equal(store.heightAt(-128, -128), farPlane(8, 8) / 100);          // tile -1_-1 is not loaded: 16 m value
  assert.ok(store.tile('0_0'));
  assert.equal(store.tile('-1_-1'), undefined);
});

test('far and near agree at shared nodes', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('-1_0', tileData(-1, 0, 0));
  // Every 16 m node inside the loaded tile: near and far give the same height.
  for (let j = 0; j <= 16; j++) {
    for (let i = 0; i <= 16; i++) {
      const x = -256 + i * 16, z = j * 16;
      if (i === 16) continue; // x = 0 belongs to tile 0_0, which is not loaded
      assert.ok(Math.abs(store.heightAt(x, z) - store.farHeightAt(x, z)) < 1e-9, `node ${x},${z}`);
    }
  }
});

test('outside the area', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tileData(0, 0, 0));
  for (const [x, z] of [[-1e6, -1e6], [1e6, 1e6], [1e6, -5], [-5, 1e6], [256, 256], [-256, -256]]) {
    const v = store.heightAt(x, z);
    assert.ok(Number.isFinite(v), `finite at ${x},${z}`);
    assert.equal(v, store.farHeightAt(x, z));
  }
  assert.equal(store.heightAt(-1e6, -1e6), farPlane(0, 0) / 100);
  assert.equal(store.heightAt(1e6, 1e6), farPlane(32, 32) / 100);
  assert.deepEqual(store.worldBounds, { minX: -256, maxX: 256, minZ: -256, maxZ: 256 });
});

test('removeTile makes heightAt fall back to the far grid', () => {
  const store = makeStore(manifest, farPack());
  store.addTile('0_0', tileData(0, 0, 200));
  assert.notEqual(store.heightAt(128, 128), store.farHeightAt(128, 128));
  store.removeTile('0_0');
  assert.equal(store.heightAt(128, 128), store.farHeightAt(128, 128));
  assert.equal(store.tile('0_0'), undefined);
});

// Tile JSON areas are in decimetres from the tile corner. Tile 0_0 holds a grass area over 10 to 200 m, and a water area
// over 50 to 150 m with an island (a hole) over 90 to 110 m.
const ring = (a, b) => [a * 10, a * 10, b * 10, a * 10, b * 10, b * 10, a * 10, b * 10];
function coverStore(withCover) {
  const pack = farPack();
  if (withCover) {
    pack.arrays.cover = new Uint8Array(FAR_N * FAR_N).fill(2);
  }
  const store = makeStore(manifest, pack);
  const json = { v: 1, b: [], p: [], t: [], a: [{ k: 'water', r: [ring(50, 150), ring(90, 110)] }, { k: 'grass', r: [ring(10, 200)] }] };
  return { store, json };
}

test('coverAt: water wins over grass, and an island stays grass', () => {
  const { store, json } = coverStore(true);
  store.addTile('0_0', { ...tileData(0, 0, 0), json });
  assert.equal(store.coverAt(60, 60), 'water');   // inside grass and water
  assert.equal(store.coverAt(100, 100), 'grass'); // on the island of the water area
  assert.equal(store.coverAt(20, 20), 'grass');   // grass only
  assert.equal(store.coverAt(230, 230), 'grass'); // no area: the default
});

test('coverAt: with no tile loaded the far class is returned', () => {
  const { store } = coverStore(true);
  assert.equal(store.coverAt(60, 60), 'water');
  const pack = farPack();
  pack.arrays.cover = new Uint8Array(FAR_N * FAR_N);
  pack.arrays.cover[16 * FAR_N + 16] = 6; // the sample at (0, 0)
  const s = makeStore(manifest, pack);
  assert.equal(s.coverAt(1, 1), 'building');
  assert.equal(s.coverAt(100, 100), 'grass');
  assert.equal(s.coverAt(-1e6, 1e6), 'grass'); // outside the area: the nearest edge sample
});

// ---- Collision (Task 8)
const square = (x0, z0, s) => [x0, z0, x0 + s, z0, x0 + s, z0 + s, x0, z0 + s];
const building = (id, x0, z0, s, gaps = []) => ({ id, name: null, kind: 'yes', rings: [square(x0, z0, s)], gaps, base: 0, foot: -1, top: 10 });
const westEast = { ax: 100, az: 110, bx: 120, bz: 110, w: 6, c: 3, ceil: 3.5 }; // through the middle of a 20 m building at 100..120
function collisionWorld(records, json = null) {
  const store = makeStore(manifest, farPack());
  const data = { ...tileData(0, 0, 0), json, records, walls: buildTileWalls(records, json, 0, 0) };
  store.addTile('0_0', data);
  return { store, data };
}
const envOf = store => ({ heightAt: store.heightAt, resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)), inside: store.inside, worldBounds: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const walkIt = (o = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, openMap: false, ...o });
function walk(env, s, it, viewYaw, seconds) {
  for (let i = 0; i < seconds * 60; i++) s = stepPlayer(s, it, viewYaw, 1 / 60, env);
  return s;
}

test('passage is open', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20, [westEast])]);
  assert.equal(store.inside(110, 110), false, 'on the centreline');
  assert.equal(store.inside(110, 115), true, '5 m to the side');
  assert.equal(store.inside(110, 95), false, 'outside the building');
  assert.equal(store.ceilingAt(110, 110), 3.5);
  assert.equal(store.ceilingAt(110, 115), null);
  const env = envOf(store), start = { x: 95, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 };
  // viewYaw pi / 2 looks east.
  const through = walk(env, start, walkIt({ moveZ: 1 }), Math.PI / 2, 9);
  assert.ok(through.x > 121, `ended at x ${through.x}`);
  assert.ok(Math.abs(through.z - 110) < 0.5);
  const side = walk(env, { ...start, x: 110 }, walkIt({ moveX: 1 }), Math.PI / 2, 3); // right of east is south
  assert.ok(Math.abs(side.z - 110) < 3, `ended ${side.z - 110} m from the centreline`);
  assert.ok(side.z > 111, 'it did walk sideways');
});

test('a building blocks', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20)]);
  const s = walk(envOf(store), { x: 90, y: 0, z: 110, yaw: 0, vx: 0, vz: 0, phase: 0 }, walkIt({ moveZ: 1 }), Math.PI / 2, 8);
  assert.ok(s.x < 100, `x ${s.x}`);
  assert.equal(store.inside(s.x, s.z), false);
});

test('walls arrive around the player', () => {
  const rec = building('w1', 100, 100, 20);
  const { store, data } = collisionWorld([rec]);
  data.walls = []; // the tile's walls have not been filled yet
  const env = envOf(store);
  const player = createPlayer({ env, x: 102, z: 102 });
  assert.equal(store.inside(102, 102), true);
  data.walls = buildTileWalls([rec], null, 0, 0); // and now they arrive around the standing player
  player.recover();
  const p = player.state;
  assert.equal(store.inside(p.x, p.z), false);
  assert.ok(Math.hypot(p.x - 102, p.z - 102) < 12);
});

test('recover leaves an open player where they stand', () => {
  const { store } = collisionWorld([building('w1', 100, 100, 20)]);
  const player = createPlayer({ env: envOf(store), x: 50, z: 50 });
  player.recover();
  assert.equal(player.state.x, 50);
  assert.equal(player.state.z, 50);
});

test('clip edges are not walls', () => {
  // A water ring (decimetres) whose west and north sides lie on the tile's clip rectangle: they are cuts, not shores.
  const json = { a: [{ k: 'water', r: [[0, 0, 1000, 0, 1000, 1000, 0, 1000]] }] };
  const { store, data } = collisionWorld([], json);
  assert.equal(data.walls.length, 8, 'two shores');
  for (let i = 0; i < data.walls.length; i += 4) {
    const [x0, z0, x1, z1] = data.walls.slice(i, i + 4);
    assert.ok(!(x0 === 0 && x1 === 0) && !(z0 === 0 && z1 === 0), `a wall along the cut: ${[x0, z0, x1, z1]}`);
  }
  assert.equal(store.inside(50, 50), true, 'inside the water');
  assert.equal(store.inside(120, 50), false);
});

test('a water island counts as blocked', () => {
  const json = { a: [{ k: 'water', r: [[0, 0, 1000, 0, 1000, 1000, 0, 1000], [400, 400, 600, 400, 600, 600, 400, 600]] }] };
  const { store } = collisionWorld([], json);
  assert.equal(store.inside(50, 50), true, 'on the island');
});

test('pointInside is strictly inside and outside the passage bands', () => {
  const rec = building('w9', 100, 100, 20, [westEast]);
  const { store } = collisionWorld([rec]);
  const p = store.pointInside('w9');
  assert.ok(p);
  assert.ok(pointInRings(rec.rings, p[0], p[1]));
  assert.equal(store.ceilingAt(p[0], p[1]), null);
  assert.equal(store.inside(p[0], p[1]), true);
  assert.equal(store.pointInside('nope'), null);
});
