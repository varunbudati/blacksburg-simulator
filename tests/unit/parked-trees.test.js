// The trees of the laser scan stand in car parks and along streets. A bay with a trunk in it stays empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippedWorld, config } from './shipped-world.js';
import { bays, distanceTo, outline } from '../../src/shared/parking.js';
import { trunksOf } from '../../src/shared/trunks.js';
import { tileKey } from '../../src/shared/tilegrid.js';

test('no parked car of the middle of town stands with its body through a trunk', () => {
  const { store } = shippedWorld(0, 0, 3);
  const areas = { noDrive: config.noDrive, plain: config.plainGround };
  let cars = 0;
  for (let tx = -2; tx <= 2; tx++) {
    for (let tz = -2; tz <= 2; tz++) {
      // the trunks of the tile and of the eight round it
      const trunks = [];
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const t = store.tile(tileKey(tx + i, tz + j));
          if (t) trunks.push(trunksOf(t.json, t.tx, t.tz));
        }
      }
      for (const car of bays(store.tile(tileKey(tx, tz)), areas)) {
        const body = outline(car.x, car.z, car.yaw, car.kind);
        cars++;
        for (const set of trunks) {
          for (let n = 0; n < set.length; n += 3) {
            if (Math.abs(set[n] - car.x) > 5 || Math.abs(set[n + 1] - car.z) > 5) continue;
            assert.ok(distanceTo(body, set[n], set[n + 1]) >= set[n + 2], `car at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}, trunk at ${set[n]}, ${set[n + 1]}`);
          }
        }
      }
    }
  }
  assert.ok(cars > 500, `${cars} cars`);
});
