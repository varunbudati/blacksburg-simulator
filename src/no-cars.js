// no-cars.js: what main.js has in place of the cars where they cannot be made, so that the page still starts and is walked.
// The walker goes on as before: walls, trunks and whatever parked cars there are stay solid. No DOM.
import * as THREE from 'three';
import { resolveCircle } from './shared/collide.js';
import { outOfBox } from './shared/car-walls.js';

// What vehicles.js offers, with no car in it.
export function noCars(store) {
  const none = () => null, no = () => false;
  return {
    mode: 'foot', active: null, cars: [], prompt: null, atCar: false, mph: null, waiting: false, pose: null,
    car: none, shown: no, hint: none, view: none, beside: none, drawn: none, wheelAngle: none,
    frame() {}, dismount() {}, bring: no, enter: no, put: no,
    info: () => ({ mode: 'foot', kind: null }),
    resolve(x, z, r, y) {
      let at = resolveCircle(x, z, r, store.wallsNear(x, z, y), store.trunksNear(x, z));
      for (const c of store.parkedNear(x, z)) {
        if (Math.abs(c.y - y) < 2.5) at = outOfBox(at[0], at[1], r, c.x, c.z, c.yaw, c.halfLength, c.halfWidth) ?? at;
      }
      return at;
    },
  };
}

// The same for the layer of parked cars.
export const noParked = () => ({
  name: 'parked', object: new THREE.Group(),
  build: () => new THREE.Group(), dispose() {},
  keepClear() {}, update() {}, count: () => 0,
});
