import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitTransform, worldToMap, mapToWorld, clearSpot, arrowSpot, indexOverview, paintOverview, townScale, labelSide } from '../../src/ui/mapdata.js';
import { createMinimap } from '../../src/ui/minimap.js';

const bounds = { minX: -1024, maxX: 1024, minZ: -768, maxZ: 1280 }; // Phase 1

test('mapToWorld undoes worldToMap', () => {
  const t = fitTransform(bounds, 800, 600, 8);
  for (const [x, z] of [[0, 0], [-138.9, -157.3], [1024, 1280], [-1024, -768], [372.6, 854.9]]) {
    const [bx, bz] = mapToWorld(t, ...worldToMap(t, x, z));
    assert.ok(Math.abs(bx - x) < 0.001 && Math.abs(bz - z) < 0.001, `${x},${z} came back as ${bx},${bz}`);
  }
});

test('fitTransform keeps the whole area in the box, north up', () => {
  const t = fitTransform(bounds, 800, 600, 8);
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const z of [bounds.minZ, bounds.maxZ]) {
      const [px, py] = worldToMap(t, x, z);
      assert.ok(px >= 8 - 1e-9 && px <= 792 + 1e-9 && py >= 8 - 1e-9 && py <= 592 + 1e-9, `corner ${x},${z} at ${px},${py}`);
    }
  }
  // North (-z) is up and east (+x) is right, at the same scale both ways.
  assert.ok(worldToMap(t, 0, -100)[1] < worldToMap(t, 0, 100)[1]);
  assert.ok(worldToMap(t, 100, 0)[0] > worldToMap(t, -100, 0)[0]);
  // The area is centred and fills the shorter side.
  assert.deepEqual(worldToMap(t, 0, 256), [400, 300]);
  assert.ok(Math.abs(worldToMap(t, 0, bounds.minZ)[1] - 8) < 1e-9);
});

test('clearSpot moves a marker just far enough to clear every pin', () => {
  const clearOf = (p, pins) => pins.every(([x, y]) => Math.hypot(p[0] - x, p[1] - y) >= 18);
  assert.deepEqual(clearSpot(100, 100, [[200, 200]], 18), [100, 100]); // already clear
  for (const pins of [[[100, 100]], [[100, 100], [100, 118], [112, 90]]]) {
    const p = clearSpot(100, 100, pins, 18);
    assert.ok(clearOf(p, pins), `${p} is over a pin`);
    assert.ok(Math.hypot(p[0] - 100, p[1] - 100) <= 40, `${p} is far from where it belongs`);
  }
  const beside = clearSpot(105, 100, [[100, 100]], 18);
  assert.ok(Math.abs(beside[0] - 118) < 1 && Math.abs(beside[1] - 100) < 1, `pushed straight out: ${beside}`);
});

test('the arrow is left off a view that does not hold the player', () => {
  const t = fitTransform(bounds, 640, 640, 0);
  for (const [x, z] of [[-1500, 0], [1500, 0], [0, -900], [0, 1500]]) assert.equal(arrowSpot(bounds, x, z, t, [], 19), null);
  assert.deepEqual(arrowSpot(bounds, 0, 0, t, [], 19), worldToMap(t, 0, 0));
});

test('the arrow keeps clear of a pin only as far as the gap asks', () => {
  const t = fitTransform(bounds, 640, 640, 0), at = worldToMap(t, 0, 0);
  assert.deepEqual(arrowSpot(bounds, 0, 0, t, [at], 0), at); // no gap: the true position
  const moved = arrowSpot(bounds, 0, 0, t, [at], 19);
  assert.ok(Math.hypot(moved[0] - at[0], moved[1] - at[1]) >= 19);
});

// A canvas that only remembers its size: enough for the painter and the minimap outside a browser.
const fakeCanvas = () => {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 0, height: 0, getContext: () => ctx };
};

test('the overview index returns every feature touching the bounds', () => {
  const overview = {
    v: 1,
    b: [[10, 10, 20, 10, 20, 20], [600, 600, 620, 600, 620, 620], [-700, -700, -690, -700, -690, -690], [500, 0, 530, 0, 530, 20]],
    p: [{ k: 'road', pts: [-2000, 50, 2000, 50] }, { k: 'walk', pts: [900, 900, 950, 950] }],
    a: [{ k: 'water', r: [[-3000, -3000, 3000, -3000, 3000, 3000, -3000, 3000]] }, { k: 'wood', r: [[2000, 2000, 2100, 2000, 2100, 2100]] }],
  };
  const near = indexOverview(overview);
  const some = near({ minX: 0, maxX: 512, minZ: 0, maxZ: 512 });
  // A road and a lake that cross the box with no point in it are kept, each feature once and in its old order.
  assert.deepEqual(some.b, [overview.b[0], overview.b[3]]);
  assert.deepEqual(some.p, [overview.p[0]]);
  assert.deepEqual(some.a, [overview.a[0]]);
  assert.deepEqual(near({ minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 }), overview);
  // A road just outside the box still paints into it.
  assert.deepEqual(near({ minX: 0, maxX: 100, minZ: 52, maxZ: 100 }).p, [overview.p[0]]);
});

test("the town picture's longest side is townPx", () => {
  globalThis.document = { createElement: fakeCanvas };
  const empty = { b: [], p: [], a: [] };
  for (const world of [bounds, { minX: -5632, maxX: 4352, minZ: -5888, maxZ: 5376 }, { minX: 0, maxX: 3000, minZ: 0, maxZ: 1000 }]) {
    const canvas = paintOverview(empty, {}, townScale(world, 2048), world);
    assert.equal(Math.max(canvas.width, canvas.height), 2048);
    assert.equal(paintOverview(empty, {}, townScale(world, 4096), world, canvas), canvas, 'the canvas is used again');
    assert.equal(Math.max(canvas.width, canvas.height), 4096);
  }
  delete globalThis.document;
});

test('the minimap asks for a new picture after 300 m', () => {
  globalThis.getComputedStyle = () => ({ width: '160px' });
  globalThis.devicePixelRatio = 1;
  const minimap = createMinimap(fakeCanvas(), {}, bounds);
  assert.equal(minimap.needs(0, 0), true);
  const area = minimap.around(100, -50);
  assert.deepEqual(area, { minX: -412, maxX: 612, minZ: -562, maxZ: 462 });
  minimap.setPicture({}, area);
  assert.equal(minimap.needs(100, -50), false);
  assert.equal(minimap.needs(399, -50), false);
  assert.equal(minimap.needs(401, -50), true);
  assert.equal(minimap.needs(314, 164), true); // 303 m away on the slant
  delete globalThis.getComputedStyle;
  delete globalThis.devicePixelRatio;
});

test('the town picture draws its roads wide and light, and no walks', () => {
  const strokes = [];
  const ctx = new Proxy({}, {
    get: (held, name) => (name in held ? held[name] : name === 'stroke' ? () => strokes.push([held.strokeStyle, held.lineWidth]) : () => {}),
    set: (held, name, value) => { held[name] = value; return true; },
  });
  const overview = { v: 1, b: [], a: [], p: [{ k: 'road', pts: [0, 0, 100, 0] }, { k: 'walk', pts: [0, 9, 100, 9] }] };
  const palette = { road: 'road', walk: 'walk', mall: 'mall', steps: 'steps', stream: 'stream' };
  const world = { minX: -5000, maxX: 5000, minZ: -5600, maxZ: 5600 };
  paintOverview(overview, palette, townScale(world, 2048), world, { getContext: () => ctx }, { town: true });
  const drawn = strokes.filter(([, width]) => width > 1);
  // a road a pixel or more wide on the screen: some 20 m to a CSS pixel
  assert.ok(drawn.some(([colour, width]) => colour === 'walk' && width >= 25), JSON.stringify(strokes));
  assert.ok(!strokes.some(([colour]) => colour === 'road'), 'no thin grey road, and no walk drawn as one');
  assert.equal(strokes.length, 1);
});

test('the word on a pin stands on the other side of its point from the player', () => {
  assert.equal(labelSide(-300, 0), 'below'); // the player is to the north
  assert.equal(labelSide(300, 0), 'above');
  assert.equal(labelSide(0, 0), 'above');
});
