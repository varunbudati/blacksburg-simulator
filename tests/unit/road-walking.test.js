import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../../src/world/store.js';
import { createPlayer } from '../../src/player/player.js';
import { cameraDeps } from '../../src/player/camera-deps.js';
import { cameraPose } from '../../src/player/camera.js';
import { buildTileWalls, resolveCircle } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { WALK_FLAG, makeLine, cutByTile, encodeRoads, decodeRoads, roadSurface, roadRails } from '../../src/shared/road.js';
import { tileOrigin } from '../../src/shared/tilegrid.js';
import { handRoads } from './hand-roads.js';

// Walking on roads, through the real store: a street passes under a 40 m bridge. The ground is 6 m up except in the cut
// the street runs in, the deck is at 6 m from x = -20 to 20, and its piers stand at x = -10 and 10.
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: -1, tx1: 0, tz1: 0 }, bakedAt: 'test' };
const farPack = { meta: { nx: 33, nz: 33, x0: -256, z0: -256 }, arrays: { h: new Int16Array(33 * 33) } };
const cutGround = (x) => 6 * Math.min(Math.max((Math.abs(x) - 12) / 8, 0), 1);
// a water ring in decimetres of tile 0_0, as the tile JSON holds it; `shift` moves it to another tile
const waterIn = (tx, tz, [x0, z0, x1, z1]) => {
  const [ox, oz] = tileOrigin(tx, tz);
  const r = [x0, z0, x1, z0, x1, z1, x0, z1].map((v, i) => (v - (i % 2 ? oz : ox)) * 10);
  return { k: 'water', r: [r] };
};

function world(roads, { ground = cutGround, water = null } = {}) {
  const store = makeStore(manifest, farPack);
  const tiles = cutByTile(roads);
  for (const [tx, tz] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
    const key = `${tx}_${tz}`, [ox, oz] = tileOrigin(tx, tz);
    const heights = new Int16Array(65 * 65);
    for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) heights[j * 65 + i] = Math.round(ground(ox + i * 4, oz + j * 4) * 100);
    const json = { a: water ? [waterIn(tx, tz, water)] : [], p: [] };
    if (tiles.has(key)) json.r = encodeRoads(tiles.get(key), tx, tz);
    const data = { key, tx, tz, heights, json, records: [], walls: buildTileWalls([], json, tx, tz) };
    if (json.r) {
      const decoded = decodeRoads(json.r, tx, tz);
      data.roadSurface = roadSurface(decoded);
      data.ranged = roadRails(decoded, json.a.map((a) => a.r[0].map((v, i) => v / 10 + (i % 2 ? oz : ox))));
    }
    store.addTile(key, data);
  }
  const env = {
    heightAt: store.heightAt, resolve: (x, z, r, y) => resolveCircle(x, z, r, store.wallsNear(x, z, y)), inside: store.inside,
    wallsNear: store.wallsNear, surfaces: store.surfacesNear, footprintAt: store.footprintAt, worldBounds: store.worldBounds,
  };
  return { store, env };
}

const EAST = Math.PI / 2, SOUTH = Math.PI, WEST = -Math.PI / 2, NORTH = 0;
// Walk for `seconds` from (x, z) with the feet at `y`; every state on the way.
function walk(env, x, z, yaw, seconds, y) {
  let s = { x, z, y, yaw: 0, vx: 0, vz: 0 };
  const path = [s];
  for (let i = 0; i < seconds * 60; i++) path.push((s = stepPlayer(s, { moveX: 0, moveZ: 1 }, yaw, 1 / 60, env)));
  return path;
}
const last = (path) => path[path.length - 1];

// the deck's walk: 1.8 m wide, 1.5 m from the road's south edge and 0.15 over it
const deckWalk = () => {
  const xs = Array.from({ length: 21 }, (_, i) => -20 + i * 2), all = (v) => xs.map(() => v);
  return { edge: 2, o: [0, 40], c: 1, width: 1.8, flags: WALK_FLAG.DECK, road: -1, line: makeLine(xs, all(6.2), all(6.15), all(0.9), all(0.9)), strip: [[0, 1.5, 1]], pave: [], drops: [], skirt: [] };
};

test('a kerb is walked up without stopping', () => {
  const { env } = world(handRoads('walk'), { ground: () => -0.2 });
  const path = walk(env, -30, 0, SOUTH, 1.8, 0); // from the middle of the road, over the kerb, onto the walk
  assert.ok(last(path).z > 5.8 && last(path).z < 7.1, `reached z ${last(path).z}`);
  assert.ok(Math.abs(last(path).y - 0.15) < 0.01, `y ${last(path).y}`);
  for (let i = 30; i < path.length; i++) assert.ok(path[i].z - path[i - 1].z > 0.05, `held up at z ${path[i].z}`);
});

test('a deck over a road: on top stays on top, below stays below', () => {
  const { env } = world(handRoads('bridge'));
  const top = walk(env, -19, 0, EAST, 10, 6);
  assert.ok(last(top).x > 15);
  for (const s of top) assert.ok(Math.abs(s.y - 6) < 0.02, `y ${s.y} at x ${s.x}`);
  const under = walk(env, 0, -15, SOUTH, 8, 0);
  assert.ok(last(under).z > 10);
  for (const s of under) assert.ok(Math.abs(s.y) < 0.02, `y ${s.y} at z ${s.z}`);
});

test('a parapet stops the walker on the deck and not underneath', () => {
  const { env } = world(handRoads('bridge'));
  for (const [yaw, side] of [[SOUTH, 1], [NORTH, -1]]) {
    const top = last(walk(env, 1, 0, yaw, 4, 6));
    assert.ok(Math.abs(top.z - side * (3.8 - MOVE.RADIUS)) < 0.01, `z ${top.z}`);
    assert.ok(Math.abs(top.y - 6) < 0.02);
    const under = last(walk(env, 1, 0, yaw, 4, 0));
    assert.ok(side * under.z > 10, `z ${under.z}`);
  }
  // running at it at a slant, from one end to the other, never falls off
  for (const s of walk(env, -18, 0, EAST + 0.3, 9, 6)) assert.ok(s.z < 3.5 && Math.abs(s.y - 6) < 0.02, `z ${s.z} y ${s.y}`);
});

test('the parapet of a deck with a walk is behind the walk', () => {
  const roads = handRoads('bridge');
  roads.walks.push(deckWalk());
  const { env } = world(roads);
  const end = last(walk(env, 1, 0, SOUTH, 4, 6));
  assert.ok(Math.abs(end.z - (7.1 - MOVE.RADIUS)) < 0.02, `z ${end.z}`);
  assert.ok(Math.abs(end.y - 6.15) < 0.02, `y ${end.y}`);
  assert.ok(last(walk(env, 1, 0, NORTH, 4, 6)).z > -3.8, 'the other side still has its own');
});

test('two carriageways side by side on decks have no parapet between them', () => {
  const roads = handRoads('bridge'), deck = roads.edges[2];
  const xs = Array.from({ length: 21 }, (_, i) => -20 + i * 2), all = (v) => xs.map(() => v);
  roads.edges.push({ ...deck, id: 4, line: makeLine(xs, all(7.6), all(6), all(3.8), all(3.8)), piers: [] });
  const { env } = world(roads);
  const end = last(walk(env, 1, 0, SOUTH, 5, 6));
  assert.ok(Math.abs(end.z - (11.4 - MOVE.RADIUS)) < 0.02, `z ${end.z}`);
});

test('a pier stops the walker under the deck and not on it', () => {
  const { env } = world(handRoads('bridge'));
  const under = last(walk(env, 2, 0, EAST, 6, 0));
  assert.ok(Math.abs(under.x - (10 - 0.45 - MOVE.RADIUS)) < 0.02, `x ${under.x}`);
  const west = last(walk(env, -2, 0, WEST, 6, 0));
  assert.ok(Math.abs(west.x + (10 - 0.45 - MOVE.RADIUS)) < 0.02, `x ${west.x}`);
  assert.ok(last(walk(env, 2, 0, EAST, 4, 6)).x > 14);
});

test('the rails are sets with the heights they stop at', () => {
  const decoded = decodeRoads(encodeRoads(cutByTile(handRoads('bridge')).get('0_0'), 0, 0), 0, 0);
  const rails = roadRails(decoded);
  const parapets = rails.filter((r) => Number.isFinite(r.y0));
  assert.ok(parapets.length >= 4);
  for (const r of parapets) assert.deepEqual([r.y0, r.y1], [5.5, 8]);
  // at most 8 m of deck in a set
  for (const r of parapets) assert.ok(Math.max(...r.walls.filter((_, i) => i % 2 === 0)) - Math.min(...r.walls.filter((_, i) => i % 2 === 0)) <= 8.001);
  for (const r of rails.filter((x) => !Number.isFinite(x.y0))) assert.deepEqual([r.walls.length, r.y1], [16, 5]);
  assert.deepEqual(roadRails(decodeRoads(encodeRoads(cutByTile(handRoads('straight')).get('0_0'), 0, 0), 0, 0)), []);
});

// A creek runs north to south under the deck; its banks are level with the deck.
const creek = () => world({ ...handRoads('bridge'), edges: [handRoads('bridge').edges[2]] }, { ground: () => 5, water: [-6, -40, 6, 40] });

test('a deck over water is crossed by stepPlayer and kept by recover', () => {
  const { store, env } = creek();
  const path = walk(env, -18, 0, EAST, 9, 6);
  assert.ok(last(path).x > 12, `stopped at x ${last(path).x}`);
  for (const s of path) assert.ok(Math.abs(s.y - 6) < 0.02);
  assert.ok(!store.inside(0, 0, 6) && !store.inside(0, 0), 'on the deck');
  assert.ok(store.inside(0, 0, 5), 'under it, in the water');
  assert.ok(store.inside(0, 20, 6), 'beside it');
  const player = createPlayer({ env, x: 0, z: 0 });
  assert.equal(player.state.y, 6);
  player.recover();
  assert.deepEqual([player.state.x, player.state.z, player.state.y], [0, 0, 6]);
});

test('the shore still stops a walker beside the deck and under it', () => {
  const { env } = creek();
  for (const [z, y] of [[10, 5], [-10, 5], [2, 4.8], [-2, 4.8]]) {
    const end = last(walk(env, -12, z, EAST, 5, y));
    assert.ok(end.x < -6 - MOVE.RADIUS + 0.01, `from z ${z}: x ${end.x}`);
  }
});

test('a jump onto a bridge lands on the deck', () => {
  const { env } = world(handRoads('bridge'));
  const player = createPlayer({ env, x: 30, z: 30 });
  player.place(0, 0);
  assert.equal(player.state.y, 6);
  player.recover();
  assert.deepEqual([player.state.x, player.state.z, player.state.y], [0, 0, 6]);
});

test('the deck over a walker is a ceiling, and no ceiling to one on it', () => {
  const { store } = world(handRoads('bridge'));
  assert.equal(store.ceilingAt(0, 0, 0), 5);
  assert.equal(store.ceilingAt(0, 0, 6), null);
  assert.equal(store.ceilingAt(0, 10, 0), null);
  assert.equal(store.ceilingAt(0, 0), null, 'nobody there');
});

test('the camera under a deck stays under it', () => {
  const { store } = world(handRoads('bridge'));
  const player = { state: { x: 0, y: 0, z: 0 } };
  const pose = cameraPose({}, player.state, { yaw: EAST, pitch: -1.2 }, cameraDeps(store, player));
  assert.ok(pose.y <= 4.7 + 1e-9 && pose.y > 4, `y ${pose.y}`);
});

// A player on the deck who turns to look across it: the parapet is 0.9 m, so the camera sees over it from where it is.
const onDeck = (z, pitch, changes = {}) => {
  const { store } = world(handRoads('bridge'));
  const player = { state: { x: 0, y: 6, z } };
  const pose = cameraPose({}, player.state, { yaw: SOUTH, pitch }, cameraDeps({ ...store, ...changes }, player));
  return { pose, back: player.state.z - pose.z };
};

test('the boom looks over a parapet and keeps its length', () => {
  for (const z of [0, -2.5, -3.4]) {
    const { pose, back } = onDeck(z, -0.25);
    assert.ok(Math.abs(back - 4.5 * Math.cos(0.25)) < 0.01, `from z ${z}: ${back} m behind`);
    assert.ok(pose.y > 6.9 + 0.3, `y ${pose.y}`);
  }
});

test('looking up, the camera behind a parapet stays over its top', () => {
  const { pose, back } = onDeck(-3.4, 0.9);
  assert.ok(Math.abs(back - 4.5 * Math.cos(0.9)) < 0.01, `${back} m behind`);
  assert.ok(Math.abs(pose.y - 7.2) < 1e-6, `y ${pose.y}`);
});

test('a parapet the camera cannot clear stops it', () => {
  for (const pitch of [-0.25, 0.9]) {
    const { pose } = onDeck(-2.5, pitch, { ceilingAt: () => 7.2 });
    assert.ok(pose.z >= -3.8 + 0.3 - 1e-6, `z ${pose.z}`);
  }
});

test('the camera under a deck has no parapet to look over, only the piers to meet', () => {
  const { store } = world(handRoads('bridge'));
  const count = (sets) => sets.reduce((n, w) => n + w.length / 4, 0);
  assert.equal(store.lowNear(0, 0, 0).length, 0);
  assert.equal(count(store.boomWallsNear(0, 0, 0)), 8, 'only the two piers');
  assert.equal(count(store.boomWallsNear(0, 0, 6)), 0, 'on the deck the parapets are looked over');
  assert.ok(store.lowNear(0, 0, 6).every((w) => w.top >= 6.9 - 1e-9));
  assert.equal(count(store.wallsNear(0, 0)), 0);
});

test('the tile walls keep the shore up to the deck and leave the rest to the rails', () => {
  const json = { a: [waterIn(0, 0, [2, 10, 6, 40])], p: [] };
  const length = (w) => { let n = 0; for (let i = 0; i < w.length; i += 4) n += Math.hypot(w[i + 2] - w[i], w[i + 3] - w[i + 1]); return n; };
  const dry = length(buildTileWalls([], json, 0, 0));
  assert.equal(dry, 68);
  const decks = handRoads('bridge');
  const across = { a: [waterIn(0, 0, [2, -5, 6, 40])], p: [], r: encodeRoads(cutByTile(decks).get('0_0'), 0, 0) };
  const ring = across.a[0].r[0].map((v) => v / 10);
  const kept = length(buildTileWalls([], across, 0, 0));
  const moved = roadRails(decodeRoads(across.r, 0, 0), [ring]).filter((r) => r.walls.length === 4 && !Number.isFinite(r.y0));
  assert.ok(Math.abs(kept + moved.reduce((n, r) => n + length(r.walls), 0) - 98) < 1e-3);
  assert.ok(Math.abs(kept - (98 - 2 * 8.6)) < 1e-3, `kept ${kept}`); // the deck is 3.8 m each way and the margin 0.5
});

test('a sloping deck keeps its walker from end to end', () => {
  const { env } = world(handRoads('bridge', { slope: 0.08 }), { ground: (x, z) => cutGround(x) + 0.08 * x + 0.04 * z });
  for (const s of walk(env, -19, 0, EAST + 0.3, 9, 6 - 0.08 * 19)) assert.ok(s.z < 3.5 && Math.abs(s.y - (6 + 0.08 * s.x)) < 0.05, `x ${s.x} z ${s.z} y ${s.y}`);
});
