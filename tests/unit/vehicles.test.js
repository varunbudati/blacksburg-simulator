import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../../src/world/store.js';
import { createPlayer } from '../../src/player/player.js';
import { resolveCircle } from '../../src/shared/collide.js';
import { makeLine, roadSurface, CLASSES, FLAG } from '../../src/shared/road.js';
import { CARS, DRIVE } from '../../src/shared/drive.js';
import { outOfBox } from '../../src/shared/car-walls.js';
import { createVehicles, allowed, HINT, HINT_TOUCH } from '../../src/vehicles.js';
import { markSpot } from '../../src/ui/minimap.js';
import { stillWalkers } from './still-walkers.js';

// Four by one tiles of flat ground at 1 m: x from -256 to 768, z from 0 to 256. A street along z = 100 over tiles
// -1_0 to 1_0, a deck 6 m up over it between x 40 and 60, and an area no car goes into north of the street.
const manifest = { tileSize: 256, nearStep: 4, farStep: 16, tileRange: { tx0: -1, tz0: 0, tx1: 2, tz1: 0 }, bakedAt: 'test' };
const farPack = () => ({ meta: { nx: 65, nz: 17, x0: -256, z0: 0, farStep: 16 }, arrays: { h: new Int16Array(65 * 17).fill(100) } });
const square = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const LAWN = square(-40, 40, 40, 90);

function street(x0, x1, z, y = 1, flags = 0) {
  const n = Math.ceil((x1 - x0) / 2), at = (f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const line = makeLine(at((t) => x0 + (x1 - x0) * t), at(() => z), at(() => y), at(() => 4), at(() => 4));
  return { id: 0, s: 0, o: [0, line.s[n]], cls: CLASSES.indexOf('tertiary'), flags, lanes: [1, 1], nom: 4, line, ends: [0, line.s[n]], parking: [], gaps: [], lot: [], marks: [], piers: [], skirt: [] };
}
const tile = (tx, streets = true) => {
  const x0 = tx * 256, edges = streets && tx <= 1 ? [street(x0, x0 + 256, 100)] : [];
  const deck = tx === 0 ? [street(40, 60, 100, 6, FLAG.BRIDGE)] : [];
  return {
    key: `${tx}_0`, tx, tz: 0, heights: new Int16Array(65 * 65).fill(100), walls: [], records: [], ready: true,
    json: { a: [], b: [], p: [], t: [] }, roads: { edges }, roadSurface: roadSurface({ edges: [...edges, ...deck], polys: [], walks: [] }),
  };
};

// cars: the pickup on the street at x 0 facing east, the small car at x -100. The walker starts beside the pickup.
function world({ cars = [['pickup', 0, 102, Math.PI / 2], ['small', -100, 102, Math.PI / 2]], keys = true, at = [0, 104.5], streets = true, people, traffic } = {}) {
  const store = makeStore(manifest, farPack());
  for (const tx of [-1, 0, 1, 2]) store.addTile(`${tx}_0`, tile(tx, streets));
  let car = null;
  const env = {
    heightAt: store.heightAt, inside: store.inside, wallsNear: store.wallsNear, surfaces: store.surfacesNear, footprintAt: store.footprintAt,
    worldBounds: store.worldBounds,
    resolve: (x, z, r, y, fx, fz) => (car ? car.resolve(x, z, r, y, fx, fz) : resolveCircle(x, z, r, store.wallsNear(x, z, y))),
  };
  const player = createPlayer({ env, x: at[0], z: at[1] });
  const said = [];
  let released = 0;
  const vehicles = createVehicles({
    store, config: { cars, noDrive: [LAWN], plainGround: [] }, player,
    say: (m) => said.push(m), hasKeys: () => keys, release: () => released++,
    ...(people && { people }),
    ...(traffic && { traffic }),
  });
  car = vehicles;
  const intent = (over = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, handbrake: false, useCount: 0, resetCount: 0, ...over });
  // frames of 1/60 s, as main.js runs them: the walker moves only when no one sits in a car
  const run = (n, over = {}, hold = null) => {
    for (let i = 0; i < n; i++) {
      const it = intent(over);
      vehicles.frame(it, 1 / 60, hold);
      if (!vehicles.active && allowed('foot', hold).walk) player.update(it, 1 / 60);
    }
  };
  const press = (name, hold = null) => run(1, { [`${name}Count`]: 1 }, hold);
  run(1); // the cars settle on their ground
  return { store, player, vehicles, said, run, press, intent, released: () => released };
}
const pickup = (w) => w.vehicles.car('pickup');
const small = (w) => w.vehicles.car('small');
const driving = () => { const w = world(); w.press('use'); assert.equal(w.vehicles.mode, 'car'); return w; };

test('who does what when', () => {
  const none = { walk: false, drive: false, use: false, reset: false, view: false, choose: false };
  assert.deepEqual(allowed('foot', null), { ...none, walk: true, use: true, view: true, choose: true });
  assert.deepEqual(allowed('car', null), { ...none, drive: true, use: true, reset: true, view: true, choose: true });
  for (const mode of ['foot', 'car']) {
    assert.deepEqual(allowed(mode, 'map'), { ...none, choose: true }, `${mode}, the map open`);
    assert.deepEqual(allowed(mode, 'travel'), none, `${mode}, travelling`);
    assert.deepEqual(allowed(mode, 'error'), none, `${mode}, an error`);
    assert.deepEqual(allowed(mode, 'unstarted'), { ...none, view: true }, `${mode}, not started`);
    assert.deepEqual(allowed(mode, 'loading'), { ...none, use: true, view: true, choose: true }, `${mode}, loading`);
  }
});

test('on foot the keys walk and no car moves', () => {
  const w = world(), before = { ...pickup(w) };
  w.run(60, { moveZ: 1 });
  assert.ok(w.player.state.z < 104, 'the walker walked');
  assert.equal(pickup(w).x, before.x);
  assert.equal(pickup(w).z, before.z);
});

test('E enters only near a car', () => {
  const far = world({ at: [0, 110] });
  far.press('use');
  assert.equal(far.vehicles.mode, 'foot');
  const w = world({ at: [2.5, 104.9] });
  w.press('use');
  assert.equal(w.vehicles.mode, 'car');
  assert.equal(w.vehicles.active, pickup(w));
  assert.ok(w.released() >= 1, 'no key stays down');
  assert.ok(Math.hypot(w.player.state.x - pickup(w).x, w.player.state.z - pickup(w).z) < 0.01, 'the player is where the car is');
});

test('E does nothing when the car\'s tile is not ready', () => {
  const w = world();
  w.store.tile('0_0').ready = false;
  w.press('use');
  assert.equal(w.vehicles.mode, 'foot');
});

test('the prompt shows by a car, and not on a device without keys', () => {
  assert.equal(world().vehicles.prompt, 'Press E to drive');
  assert.equal(world({ at: [0, 115] }).vehicles.prompt, null);
  assert.equal(world({ keys: false }).vehicles.prompt, null);
  const w = world();
  w.run(1, {}, 'map');
  assert.equal(w.vehicles.prompt, null);
});

test('in a car the keys drive it, and the player follows', () => {
  const w = driving(), from = pickup(w).x, parked = small(w).x;
  w.run(120, { moveZ: 1 });
  assert.ok(pickup(w).x > from + 4, `drove ${pickup(w).x - from} m`);
  assert.equal(small(w).x, parked);
  const s = w.player.state;
  assert.deepEqual([s.x, s.y, s.z, s.yaw], [pickup(w).x, pickup(w).y, pickup(w).z, pickup(w).yaw]);
  assert.equal(w.player.view.yaw, pickup(w).yaw, 'the minimap turns with the car');
});

test('two steps of the car in a frame of 1/60 s', () => {
  const w = driving();
  w.run(60, { moveZ: 1 });
  assert.ok(pickup(w).acc < 1e-8, 'nothing left over');
});

test('E leaves a car only when it is slow, and beside the left door', () => {
  const w = driving();
  w.run(120, { moveZ: 1 });
  w.press('use');
  assert.equal(w.vehicles.mode, 'car', 'too fast');
  w.run(120, { moveZ: -1 });
  w.run(1, { handbrake: true });
  while (Math.hypot(pickup(w).u, pickup(w).w) >= 0.5) w.run(1, { handbrake: true });
  const releases = w.released();
  w.press('use');
  assert.equal(w.vehicles.mode, 'foot');
  assert.ok(w.released() > releases);
  assert.ok(w.player.state.z < pickup(w).z - 1.2, 'left of a car that heads east is north of it');
  assert.equal(w.player.state.y, pickup(w).y);
});

test('E cannot leave before the tile under the car is ready', () => {
  const w = driving();
  w.store.tile('0_0').ready = false;
  w.press('use');
  assert.equal(w.vehicles.mode, 'car');
});

test('getting out under a bridge stays under it', () => {
  const w = world({ cars: [['pickup', 50, 102, Math.PI / 2]], at: [50, 104.5] });
  w.press('use');
  w.press('use');
  assert.equal(w.vehicles.mode, 'foot');
  assert.equal(w.player.state.y, 1);
});

test('R in a car puts it back on the road, at rest; on foot it does nothing', () => {
  const w = world({ cars: [['pickup', 0, 108, 1.2]], at: [0, 110.5] });
  const foot = { ...pickup(w) };
  w.press('reset');
  assert.equal(pickup(w).z, foot.z);
  w.press('use');
  w.press('reset');
  assert.ok(Math.abs(pickup(w).z - 100) < 3, `back on the street, z ${pickup(w).z}`);
  assert.equal(pickup(w).u, 0);
  assert.ok(Math.abs(w.player.state.z - pickup(w).z) < 0.01);
});

test('R with no road near moves nothing and says so', () => {
  const w = world({ cars: [['pickup', 700, 50, 0]], at: [702.5, 50], streets: false });
  w.press('use');
  w.press('reset');
  assert.equal(pickup(w).x, 700);
  assert.deepEqual(w.said, ['No road near enough.']);
});

for (const hold of ['map', 'travel', 'error', 'unstarted', 'loading']) {
  test(`held (${hold}): the car stands still and its keys do nothing`, () => {
    const w = driving();
    w.run(120, { moveZ: 1 });
    const { x, z } = pickup(w);
    w.run(30, { moveZ: 1, moveX: 1 }, hold);
    assert.deepEqual([pickup(w).x, pickup(w).z, pickup(w).u, pickup(w).w], [x, z, 0, 0]);
    w.press('reset', hold);
    assert.equal(pickup(w).x, x, 'R is ignored');
    if (hold !== 'loading') {
      w.press('use', hold);
      assert.equal(w.vehicles.mode, 'car', 'E is ignored');
    }
  });
}

for (const hold of ['map', 'travel', 'error', 'unstarted']) {
  test(`held (${hold}) on foot: E and R do nothing`, () => {
    const w = world();
    w.press('use', hold);
    w.press('reset', hold);
    assert.equal(w.vehicles.mode, 'foot');
  });
}

test('a press is counted once, and a held debug flag acts once', () => {
  const w = world();
  w.run(30, { use: true });
  assert.equal(w.vehicles.mode, 'car');
  w.run(1);
  w.run(30, { use: true });
  assert.equal(w.vehicles.mode, 'foot');
});

test('choosing a place leaves you on foot and sets the car on a road near the arrival', () => {
  const w = driving();
  w.run(60, { moveZ: 1 });
  const car = w.vehicles.active.kind;
  w.vehicles.dismount();
  assert.equal(w.vehicles.mode, 'foot');
  w.player.place(400, 130, 0);
  w.vehicles.bring(car, 400, 130, 0);
  const c = pickup(w);
  // out of the lanes, which are 2 m either side of z = 100: its circles more than 1 m and their radius from both
  assert.ok(Math.abs(c.z - 100) > 4 && Math.abs(c.z - 100) < 6 && Math.abs(c.x - 400) < 20, `at ${c.x}, ${c.z}`);
  assert.equal(c.u, 0, 'a jump never arrives moving');
});

test('with no road within 150 m of the arrival the car stays, and it is said', () => {
  const w = driving();
  w.vehicles.dismount();
  const { x, z } = pickup(w);
  w.vehicles.bring('pickup', 700, 250, 0);
  assert.deepEqual([pickup(w).x, pickup(w).z], [x, z]);
  assert.equal(w.said.length, 1);
});

test('walking travel moves no car', () => {
  const w = world();
  const before = JSON.stringify(w.vehicles.cars);
  w.player.place(400, 130, 0);
  w.run(10);
  assert.equal(JSON.stringify(w.vehicles.cars), before);
});

test('"My pickup" is a place beside the pickup, facing it', () => {
  const w = world({ at: [300, 104] });
  const spot = w.vehicles.beside('pickup');
  assert.ok(Math.hypot(spot.x - pickup(w).x, spot.z - pickup(w).z) < 3);
  assert.equal(spot.y, pickup(w).y);
  assert.ok(Math.abs(spot.yaw - Math.atan2(pickup(w).x - spot.x, spot.z - pickup(w).z)) < 1e-9);
});

test('a walker cannot pass through a car', () => {
  const w = world({ at: [0, 106] });
  w.player.setView(0, 0); // north, at the pickup
  w.run(240, { moveZ: 1 });
  assert.ok(w.player.state.z >= pickup(w).z + CARS.pickup.radius, `stopped at z ${w.player.state.z}`);
});

test('a car on a deck does not stop a walker under it', () => {
  const w = world({ at: [50, 104] });
  Object.assign(pickup(w), { x: 50, z: 102, y: 6 });
  const moved = (x, y) => w.vehicles.resolve(x, 102, 0.35, y)[1] !== 102;
  assert.deepEqual([moved(50, 1), moved(-100, 1)], [false, true]);
  assert.deepEqual([moved(50, 6), moved(-100, 6)], [true, false]);
});

test('a tile arriving does not move a moving car', () => {
  const w = driving();
  w.run(60, { moveZ: 1 });
  const before = { ...pickup(w) };
  w.store.removeTile('2_0');
  w.store.addTile('2_0', tile(2));
  w.run(1, {}, 'travel');
  assert.deepEqual([pickup(w).x, pickup(w).z, pickup(w).y], [before.x, before.z, before.y]);
});

test('a car survives its tile unloading, hidden until it is back', () => {
  const w = world({ at: [300, 104] });
  const before = { ...pickup(w) };
  w.store.removeTile('0_0');
  w.run(5);
  assert.equal(w.vehicles.shown('pickup'), false);
  assert.deepEqual(w.vehicles.resolve(0, 102, 0.35, 1), [0, 102], 'nothing to walk into where it was');
  w.store.addTile('0_0', tile(0));
  w.run(5);
  assert.equal(w.vehicles.shown('pickup'), true);
  assert.deepEqual([pickup(w).x, pickup(w).z], [before.x, before.z]);
  assert.ok(Math.abs(pickup(w).y - before.y) < 0.05);
});

test('a tab hidden for a minute does not jump the car forward', () => {
  const w = driving();
  w.run(120, { moveZ: 1 });
  const x = pickup(w).x;
  w.vehicles.frame(w.intent({ moveZ: 1 }), 60, null);
  assert.ok(pickup(w).x - x < 0.5, `${pickup(w).x - x} m`);
});

test('at the lawn it says where to walk, once; other closed ground says cars stop', () => {
  const w = world({ cars: [['pickup', 0, 99, 0]], at: [2.5, 99] });
  w.press('use');
  w.run(240, { moveZ: 1 });
  assert.ok(pickup(w).z - 2.6 >= 90, 'no circle on the lawn');
  assert.deepEqual(w.said, ['The Drillfield lawn is for walking.']);
});

test('a tap of the wheel toward closed ground neither brakes the car nor says anything', () => {
  // on plain ground: on a street such a tap does not even brake
  const w = world({ streets: false }), car = pickup(w);
  w.press('use');
  car.x = -30;
  car.z = 101;
  car.u = 14;
  w.run(14, { moveZ: 1, moveX: -1 });
  const looked = car.blocked;
  w.run(30, { moveZ: 1, moveX: 1 });
  assert.equal(looked, null, 'the nose never pointed at the lawn');
  assert.equal(car.blocked, null);
  assert.equal(car.braking, false);
  assert.deepEqual(w.said, []);
});

test('throttle that gets nowhere for 3 s asks about R', () => {
  const w = driving();
  w.store.tile('0_0').walls = Float32Array.of(3, 80, 3, 120);
  w.run(400, { moveZ: 1 });
  assert.deepEqual(w.said, ['Stuck? Press R']);
  const touch = world({ keys: false });
  touch.press('use');
  touch.store.tile('0_0').walls = Float32Array.of(3, 80, 3, 120);
  touch.run(400, { moveZ: 1 });
  assert.deepEqual(touch.said, ['Stuck? Tap Reset']);
});

test('the speed shows in miles an hour while in a car', () => {
  const w = world();
  assert.equal(w.vehicles.mph, null);
  w.press('use');
  w.run(120, { moveZ: 1 });
  assert.equal(w.vehicles.mph, Math.round(Math.hypot(pickup(w).u, pickup(w).w) * 2.23694));
});

test('without keys the words are about the buttons on the screen', () => {
  const w = world({ keys: false });
  assert.equal(w.vehicles.atCar, true); // the Enter button's cue
  assert.equal(world({ at: [0, 115] }).vehicles.atCar, false);
  w.run(1, {}, 'map');
  assert.equal(w.vehicles.atCar, false);
  assert.equal(w.vehicles.hint(), HINT_TOUCH);
  assert.equal(w.vehicles.hint(), null);
  w.press('use');
  assert.equal(w.vehicles.atCar, false); // in it now
});

test('the hint shows once', () => {
  const w = world();
  assert.equal(w.vehicles.hint(), HINT);
  assert.equal(w.vehicles.hint(), null);
});

test('the debug handles seat the player and set a car down, but never on closed ground', () => {
  const w = world({ at: [300, 104] });
  assert.equal(w.vehicles.enter('small'), true);
  assert.equal(w.vehicles.active.kind, 'small');
  assert.equal(w.vehicles.put('small', 0, 70, 0), false, 'the lawn');
  assert.equal(w.vehicles.put('small', 120, 98, -Math.PI / 2), true);
  assert.deepEqual([small(w).x, small(w).z], [120, 98]);
  assert.equal(w.player.state.x, 120);
  const info = w.vehicles.info();
  assert.deepEqual(Object.keys(info), ['mode', 'kind', 'x', 'y', 'z', 'yaw', 'u', 'w', 'paved', 'blocked']);
  assert.equal(info.mode, 'car');
  assert.equal(info.kind, 'small');
});

test('the marker of a far car stays on the minimap', () => {
  const size = 160, near = markSpot(0, 0, 0, 30, 0, size), far = markSpot(0, 0, 0, 3000, 0, size);
  assert.deepEqual(near.map(Math.round), [96, 80]);
  assert.ok(far[0] > near[0] && far[0] < size && Math.abs(far[1] - 80) < 1e-9);
  const turned = markSpot(0, 0, Math.PI / 2, 3000, 0, size); // looking east, a car to the east is ahead
  assert.ok(turned[1] < 20 && Math.abs(turned[0] - 80) < 1e-6);
});

// how far the walker's circle is into the body of a car that heads east
const sunk = (s, car) => {
  const { length, width } = CARS[car.kind];
  const dx = Math.abs(s.x - car.x) - length / 2, dz = Math.abs(s.z - car.z) - width / 2;
  return 0.35 - (dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz));
};

test('a walker never goes into the body of a parked car, however he presses on it', () => {
  let worst = 0;
  for (let at = -3.2; at <= 3.2; at += 0.2) {
    for (const [from, yaw] of [[104.5, 0], [99.5, Math.PI], [104.5, 0.7], [104.5, -0.7]]) {
      const w = world({ cars: [['pickup', 0, 102, Math.PI / 2]], at: [at, from] });
      w.player.setView(yaw, 0);
      for (let n = 0; n < 120; n++) {
        w.run(1, { moveZ: 1, run: true });
        worst = Math.max(worst, sunk(w.player.state, pickup(w)));
      }
    }
  }
  assert.ok(worst <= 0.03, `${worst.toFixed(3)} m into the car`);
});

test('a gap too narrow for him between a car and a wall neither takes a walker in nor holds him', () => {
  for (const gap of [0.2, 0.45, 0.65, 0.75]) {
    const w = world({ cars: [['pickup', 0, 102, Math.PI / 2]], at: [-4, 103 + gap / 2] });
    w.store.tile('0_0').walls = w.store.tile('-1_0').walls = Float32Array.of(-8, 103 + gap, 8, 103 + gap);
    w.player.setView(Math.PI / 2, 0); // east, into the gap
    let worst = 0;
    for (let n = 0; n < 240; n++) {
      w.run(1, { moveZ: 1, moveX: n % 80 < 40 ? 0.4 : -0.4 });
      const s = w.player.state;
      worst = Math.max(worst, sunk(s, pickup(w)));
      assert.ok(s.z <= 103 + gap - 0.35 + 0.03, `through the wall: ${s.z}`);
    }
    assert.ok(worst <= 0.03, `gap ${gap}: ${worst.toFixed(3)} m into the car`);
    assert.equal(w.player.state.x > 0, gap >= 0.7, `gap ${gap}: at x ${w.player.state.x}`);
    const x = w.player.state.x;
    w.run(120, { moveZ: -1 });
    assert.ok(w.player.state.x < x - 3, `gap ${gap}: back out, from ${x} to ${w.player.state.x}`);
  }
});

test('E in a rolling car brakes it to a stop and then lets the driver out', () => {
  const w = driving();
  w.run(120, { moveZ: 1 });
  w.run(1, { moveZ: 1, useCount: 1 });
  assert.equal(w.vehicles.mode, 'car');
  let was = pickup(w).u, frames = 0;
  while (w.vehicles.mode === 'car' && frames < 120) {
    w.run(1, { moveZ: 1 }); // a key held since before does not call it off
    assert.ok(pickup(w).u <= was + 1e-9, 'it only slows');
    was = pickup(w).u;
    frames++;
  }
  assert.equal(w.vehicles.mode, 'foot', `still in after ${frames} frames at ${was}`);
  assert.equal(pickup(w).u, 0);
  assert.ok(frames > 20 && frames < 90, `${frames} frames`);
});

test('a drive key pressed while it is stopping to let the driver out calls that off', () => {
  for (const key of [{ moveZ: 1 }, { moveZ: -1 }, { moveX: 1 }, { handbrake: true }]) {
    const w = driving();
    w.run(150, { moveZ: 1 });
    w.press('use');
    w.run(3);
    w.run(1, key);
    w.run(200, {});
    assert.equal(w.vehicles.mode, 'car', JSON.stringify(key));
  }
});

test('the driver is not let out into a pocket he cannot walk out of', () => {
  const w = world({ cars: [['pickup', 0, 102, Math.PI / 2]], at: [0, 104.5] });
  const { width, eye } = CARS.pickup, x = eye.forward, z = 102 - width / 2 - 0.6; // where the left door puts him
  const side = 102 - width / 2;
  w.store.tile('0_0').walls = w.store.tile('-1_0').walls = Float32Array.of(
    x - 0.75, side, x - 0.75, z - 0.75, x - 0.75, z - 0.75, x + 0.75, z - 0.75, x + 0.75, z - 0.75, x + 0.75, side);
  w.press('use');
  w.press('use');
  assert.equal(w.vehicles.mode, 'foot');
  assert.ok(w.player.state.z > 102 + width / 2, `beside the right door, not at ${w.player.state.x}, ${w.player.state.z}`);
});

test('a car brought to an arrival is not set where the walking camera goes', () => {
  for (let x = 390; x <= 410; x += 1) {
    for (const [z, yaw] of [[102, Math.PI / 2], [98, -Math.PI / 2], [106, 0], [94, Math.PI]]) {
      const w = driving();
      w.vehicles.dismount();
      w.player.place(x, z, yaw);
      assert.equal(w.vehicles.bring('pickup', x, z, yaw), true);
      const car = pickup(w), { length, width } = CARS.pickup;
      for (let d = 0; d <= 5; d += 0.1) {
        const px = x - Math.sin(yaw) * d, pz = z + Math.cos(yaw) * d;
        assert.equal(outOfBox(px, pz, 0.3, car.x, car.z, car.yaw, length / 2, width / 2), null, `from ${x}, ${z}: ${d.toFixed(1)} m behind, the car at ${car.x}, ${car.z}`);
      }
    }
  }
});

test('a front wheel that kept ground held straighter turns out again only gradually', () => {
  const { vehicles } = world();
  // heading east alongside the lawn, which lies to the left, with the wheel held over that way
  const car = { kind: 'pickup', x: 0, z: 90 + CARS.pickup.width / 2 + 0.02, yaw: Math.PI / 2, gy: 1, steer: -DRIVE.lock };
  const held = vehicles.wheelAngle(car, 1 / 60);
  assert.ok(Math.abs(held) < DRIVE.lock / 2, `${held}`);
  const away = { ...car, z: car.z + 2 };
  const next = vehicles.wheelAngle(away, 1 / 60);
  assert.ok(next < held && held - next < 0.02, `from ${held} to ${next}`);
  for (let i = 0; i < 60; i++) vehicles.wheelAngle(away, 1 / 60);
  assert.equal(vehicles.wheelAngle(away, 1 / 60), car.steer);
  assert.equal(vehicles.wheelAngle({ ...away, steer: DRIVE.lock }, 1 / 60), DRIVE.lock, 'a wheel nothing held follows the steering');
  assert.equal(vehicles.wheelAngle(car, 1 / 60), held, 'and it comes in at once');
});

// ---- people
const walkers = (at) => stillWalkers(at, 1); // the ground of this place is at 1 m
const off = (car, [x, z]) => {
  const hx = Math.sin(car.yaw), hz = -Math.cos(car.yaw), rx = x - car.x, rz = z - car.z;
  return Math.max(Math.abs(rx * hx + rz * hz) - car.length / 2, Math.abs(rz * hx - rx * hz) - car.width / 2);
};

test('the crowd is asked anew each time, as it comes after the start', () => {
  let crowd = null;
  const w = world({ people: () => crowd });
  w.press('use');
  crowd = walkers([[12, 102]]);
  w.run(360, { moveZ: 1 });
  assert.ok(off(pickup(w), [12, 102]) > 0.45 - 1e-3, `${pickup(w).x}`);
  assert.ok(pickup(w).x > 6, 'it came up to them');
  assert.deepEqual(w.said, [], 'nothing is said of a person');
  crowd = null;
  w.run(120, { moveZ: 1 });
  assert.ok(pickup(w).x > 12, 'and goes on once they are gone');
});

test('held by a person it says nothing and asks for no reset', () => {
  const w = world({ people: () => walkers([[5, 102]]) });
  w.press('use');
  w.run(600, { moveZ: 1 });
  assert.ok(Math.abs(pickup(w).u) < 0.01);
  assert.deepEqual(w.said, []);
});

test('getting out, the driver is not put on or by a walker', () => {
  const free = world();
  free.press('use');
  free.press('use');
  const { x, z } = free.player.state;
  const at = [[x + 0.6, z]];
  const w = world({ people: () => walkers(at) });
  w.press('use');
  w.press('use');
  assert.equal(w.vehicles.mode, 'foot');
  assert.ok(Math.hypot(w.player.state.x - at[0][0], w.player.state.z - at[0][1]) >= 1 - 1e-6, `${w.player.state.x}, ${w.player.state.z}`);
});

test('R does not set the car on or by a walker', () => {
  const free = world();
  free.press('use');
  free.press('reset');
  const spot = { ...pickup(free) };
  // one in the lane just ahead of where it would have been set: clear of the car and its gap, within 1 m of it
  const at = [[spot.x + Math.sin(spot.yaw) * 3.5, spot.z - Math.cos(spot.yaw) * 3.5]];
  const w = world({ people: () => walkers(at) });
  w.press('use');
  w.press('reset');
  assert.ok(off(pickup(w), at[0]) > 1 - 1e-3, `${off(pickup(w), at[0])} m, at ${pickup(w).x}`);
});

test('a car is not brought onto or by a walker', () => {
  const free = world();
  assert.ok(free.vehicles.bring('small', 200, 100, Math.PI / 2));
  const spot = { ...small(free) };
  const at = [[spot.x, spot.z]];
  const w = world({ people: () => walkers(at) });
  assert.ok(w.vehicles.bring('small', 200, 100, Math.PI / 2));
  assert.ok(off(small(w), at[0]) > 1 - 1e-3, `${off(small(w), at[0])} m`);
  assert.equal(w.vehicles.put('small', spot.x, spot.z, spot.yaw), false);
});

// ---- the traffic
// cars that stand, as createTraffic answers for them: [x, z, r] circles, at the height of the ground here
const standing = (circles) => ({
  circles(out, x, z, y) {
    out.length = 0;
    if (Math.abs(y - 1) <= 2.5) for (const c of circles) out.push(...c);
    return out.length / 3;
  },
  occupied: (x, z, r, y) => Math.abs(y - 1) <= 2.5 && circles.some(([u, v, s]) => Math.hypot(u - x, v - z) < r + s),
});

test('your car is pushed off a traffic car, no more', () => {
  // the small car across the pickup's way, and then traffic circles exactly where its own were
  const cars = [['pickup', 0, 102, Math.PI / 2], ['small', 14, 102.6, 2.4]];
  const own = world({ cars });
  const { x, z, yaw } = small(own);
  const circles = CARS.small.offsets.map((a) => [x + Math.sin(yaw) * a, z - Math.cos(yaw) * a, CARS.small.radius].map(Math.fround));
  const there = world({ cars: [cars[0], ['small', -100, 102, 0]], traffic: () => standing(circles) });
  own.press('use');
  there.press('use');
  let last = pickup(there).x, hit = false;
  for (let n = 0; n < 300; n++) {
    own.run(1, { moveZ: 1 });
    there.run(1, { moveZ: 1 });
    const a = pickup(own), b = pickup(there);
    assert.deepEqual([b.x, b.z, b.yaw, b.u, b.w], [a.x, a.z, a.yaw, a.u, a.w], `frame ${n}`);
    assert.ok(Math.abs(b.x - last) <= 2 * DRIVE.maxMove, `a jump of ${b.x - last} m`);
    last = b.x;
    hit ||= CARS.pickup.offsets.some((o) => circles.some(([u, v, r]) => Math.hypot(b.x + Math.sin(b.yaw) * o - u, b.z - Math.cos(b.yaw) * o - v) < r + CARS.pickup.radius + 0.02));
  }
  assert.ok(hit, 'it came against them');
});

test('the traffic is asked anew each time, and a traffic car under a deck does not push', () => {
  let traffic = null;
  const w = world({ traffic: () => traffic });
  w.press('use');
  w.run(30, { moveZ: 1 });
  traffic = { circles: (out, x, z, y) => { out.length = 0; if (y > 3) out.push(x + 2, z, 1); return out.length / 3; }, occupied: () => false };
  const before = pickup(w).x;
  w.run(120, { moveZ: 1 });
  assert.ok(pickup(w).x > before + 5, 'circles for another height were not given to it');
});
