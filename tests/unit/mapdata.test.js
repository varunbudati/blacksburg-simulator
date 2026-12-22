import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitTransform, worldToMap, mapToWorld, clearSpot } from '../../src/ui/mapdata.js';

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
