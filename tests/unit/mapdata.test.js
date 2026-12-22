import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitTransform, worldToMap, mapToWorld } from '../../src/ui/mapdata.js';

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
