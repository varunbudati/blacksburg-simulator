import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noCars, noParked } from '../../src/no-cars.js';
import { createVehicles } from '../../src/vehicles.js';
import { makeStore } from '../../src/world/store.js';

const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: 0, tz0: 0, tx1: 0, tz1: 0 }, bakedAt: 'test' };
const store = () => makeStore(manifest, { meta: { nx: 17, nz: 17, x0: 0, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(17 * 17) } });

test('where the cars cannot be made, what stands in for them has all that main.js asks of them', () => {
  const real = createVehicles({ store: store(), config: { cars: [], noDrive: [[0, 0, 1, 0, 1, 1]], plainGround: [] }, player: {} });
  const stand = noCars(store());
  assert.deepEqual(Object.keys(stand).sort(), Object.keys(real).sort());
  assert.equal(stand.mode, 'foot');
  assert.deepEqual(stand.resolve(10, 10, 0.35, 0), [10, 10], 'the walker goes where he goes');
  stand.frame({}, 1 / 60, null);
  assert.equal(stand.hint(), null);
});

test('a parked car stays solid to the walker', () => {
  const s = store();
  s.parkedNear = () => [{ x: 10, z: 10, yaw: 0, halfLength: 2, halfWidth: 1, y: 0 }];
  const [x] = noCars(s).resolve(10.9, 10, 0.35, 0);
  assert.ok(x >= 11.35 - 1e-6, `out of the car: ${x}`);
});

test('the layer that stands in for the parked cars builds and is let go', () => {
  const layer = noParked();
  layer.dispose(layer.build({}));
  layer.keepClear(0, 0);
  layer.update(0, 0);
  assert.equal(layer.count(), 0);
});
