import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARS, DRIVE, createCar, stepCar, drawnPose, exitSpot, roadSpot } from '../../src/shared/drive.js';
import { makeGrid, push } from '../../src/shared/car-walls.js';
import { laneOffset } from '../../src/shared/road.js';
import { blockedAt, bodyCount, bodyOver } from '../../src/shared/nodrive.js';
import { handDrive } from './hand-drive.js';
import { stillWalkers } from './still-walkers.js';

const NORTH = 0, EAST = Math.PI / 2, SOUTH = Math.PI, WEST = -Math.PI / 2;
const KINDS = ['pickup', 'small'];
const open = () => ({
  ground: () => ({ h: 0, paved: true }),
  solids: (() => { const grid = makeGrid([]); return () => grid; })(),
  blocked: () => null,
});
const car = (kind, x, y, z, yaw, over) => Object.assign(createCar(kind, x, y, z, yaw), over);
// runs for `seconds` of 60 Hz frames; input may be a function of (car, t); each(car, t) after every frame
function run(c, env, input, seconds, each, hz = 60) {
  const n = Math.round(seconds * hz);
  for (let i = 0; i < n; i++) {
    const now = typeof input === 'function' ? input(c, i / hz) : input;
    stepCar(c, now, 1 / hz, env);
    each?.(c, (i + 1) / hz);
  }
  return c;
}
const GAS = { throttle: 1 }, BACK = { throttle: -1 };
const circles = (c) => CARS[c.kind].offsets.map((o) => [c.x + Math.sin(c.yaw) * o, c.z - Math.cos(c.yaw) * o, CARS[c.kind].radius]);
const finite = (c) => ['x', 'y', 'z', 'yaw', 'u', 'w', 'steer', 'pitch', 'roll', 'vy', 'vpitch', 'vroll', 'acc'].forEach((k) => assert.ok(Number.isFinite(c[k]), `${k} is ${c[k]}`));

test('a new car is at rest', () => {
  const c = createCar('small', 1, 2, 3, 0.5);
  assert.deepEqual([c.kind, c.x, c.y, c.z, c.yaw, c.u, c.w, c.steer, c.pitch, c.roll, c.blocked, c.braking, c.reversing],
    ['small', 1, 2, 3, 0.5, 0, 0, 0, 0, 0, null, false, false]);
  run(c, { ...open(), ground: () => ({ h: 2, paved: true }) }, {}, 2);
  assert.ok(Math.hypot(c.x - 1, c.z - 3) < 1e-9 && Math.abs(c.y - 2) < 1e-6);
});

test('full lock turns on a 4.9 m radius', () => {
  for (const [kind, want] of [['pickup', 4.9], ['small', 3.75]]) {
    const c = car(kind, 0, 0, 0, NORTH), env = open();
    run(c, env, (x) => ({ throttle: x.u < 1 ? 1 : 0, steer: 1 }), 2);
    let minX = Infinity, maxX = -Infinity;
    run(c, env, (x) => ({ throttle: x.u < 1 ? 1 : 0, steer: 1 }), 40, () => { minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); });
    const radius = (maxX - minX) / 2;
    assert.ok(Math.abs(radius - want) < 0.3, `${kind}: ${radius}`);
    assert.ok(c.steer > 0, 'positive steers right');
  }
});

test('it stops from 11.2 m/s within 8 m and from 25 within 35', () => {
  for (const kind of KINDS) {
    for (const [v, most] of [[11.2, 8], [25, 35]]) {
      const c = car(kind, 0, 0, 0, NORTH, { u: v });
      let stopped = null;
      run(c, open(), BACK, 4, () => { if (stopped === null && c.u <= 0) stopped = -c.z; });
      assert.ok(stopped !== null && stopped <= most && stopped > most * 0.6, `${kind} from ${v}: ${stopped}`);
    }
  }
});

test('the top speed is 30 m/s and 4 in reverse; without throttle it rolls to a stop', () => {
  const c = car('pickup', 0, 0, 0, NORTH), env = open();
  run(c, env, GAS, 20);
  assert.ok(Math.abs(c.u - 30) < 1e-6, c.u);
  run(c, env, {}, 1);
  assert.ok(Math.abs(c.u - (30 - DRIVE.roll)) < 0.05, c.u);
  run(c, env, {}, 25);
  assert.equal(c.u, 0);
  run(c, env, BACK, 5);
  assert.ok(Math.abs(c.u + 4) < 1e-6 && c.reversing && !c.braking, c.u);
  stepCar(c, GAS, 1 / 60, env);
  assert.ok(c.braking && !c.reversing);
});

test('off the road it slows to 8 m/s', () => {
  const env = { ...open(), ground: () => ({ h: 0, paved: false }) };
  const c = car('small', 0, 0, 0, NORTH, { u: 20 });
  run(c, env, GAS, 6);
  assert.equal(c.paved, false);
  assert.ok(Math.abs(c.u - DRIVE.offTop) < 0.05, c.u);
  assert.ok(Math.abs(c.y) < 0.05, 'the bump is small');
});

test('the handbrake lets the tail slide, grip brings it back', () => {
  const slide = (handbrake) => {
    const c = car('small', 0, 0, 0, NORTH, { u: 12 });
    let most = 0;
    run(c, open(), { throttle: 1, steer: 1, handbrake }, 0.6, () => { most = Math.max(most, Math.abs(c.w)); });
    return { c, most };
  };
  const held = slide(true), free = slide(false);
  assert.ok(held.most > 1.8 * free.most, `${held.most} against ${free.most}`);
  run(held.c, open(), {}, 3);
  assert.ok(Math.abs(held.c.w) < 0.05);
});

test('a wall stops it and it slides along', () => {
  for (const kind of KINDS) {
    const { env } = handDrive();
    const head = car(kind, 55, 0, 0, EAST);
    run(head, env, GAS, 6, () => assert.ok(head.x + CARS[kind].offsets[2] + CARS[kind].radius < 70.3, `${head.x}`));
    assert.ok(Math.abs(head.u) < 0.5 && head.x > 66, `${head.x} at ${head.u}`);
    const slant = car(kind, 62, 0, 0, EAST - 0.6);
    run(slant, env, GAS, 4, () => assert.ok(slant.x < 70 - CARS[kind].radius + 0.2, `${slant.x}`));
    assert.ok(slant.z < -6, `it slid north to ${slant.z}`);
  }
});

test('a trunk and another car stop it', () => {
  const { env } = handDrive();
  const c = car('small', -20, 0, 8, EAST);
  run(c, env, GAS, 1.5, () => { for (const [x, z, r] of circles(c)) assert.ok(Math.hypot(x + 10, z - 8) > r + 0.3 - 0.05); });
  const d = car('small', 0, 0, 0, EAST);
  run(d, { ...open(), others: [10, 0, 1] }, GAS, 4, () => { for (const [x, z, r] of circles(d)) assert.ok(Math.hypot(x - 10, z) > r + 1 - 0.05); });
});

test('there is no tunnelling through a wall at 30 m/s', () => {
  const env = { ...open(), solids: (() => { const g = makeGrid([Float32Array.of(-500, -40, 500, -40)]); return () => g; })() };
  for (const kind of KINDS) {
    for (const yaw of [NORTH, 0.5, 1.2, -1.3]) {
      const c = car(kind, -Math.sin(yaw) * 20, 0, -35 + Math.cos(yaw) * 8, yaw, { u: 30 });
      run(c, env, GAS, 3, () => { for (const [, z] of circles(c)) assert.ok(z > -40 + CARS[kind].radius - 0.25, `${kind} ${yaw}: ${z}`); });
    }
  }
  const slow = car('pickup', 0, 0, -30, NORTH, { u: 30 });
  run(slow, env, GAS, 2, undefined, 10); // slow frames too
  assert.ok(slow.z > -40);
});

test('under a deck it stays under, on it stays on', () => {
  for (const kind of KINDS) {
    const { env } = handDrive();
    const low = car(kind, 15, 0, 0, EAST);
    run(low, env, GAS, 5, () => assert.ok(low.y < 0.3, `${low.x}: ${low.y}`));
    assert.ok(low.x > 45, `passed under, at ${low.x}`);
    const high = car(kind, 40, 0, -78, SOUTH);
    let top = 0;
    run(high, env, (c) => ({ throttle: c.u < 12 ? 1 : 0 }), 14, () => {
      if (Math.abs(high.z) < 19) assert.ok(Math.abs(high.y - 6) < 0.35, `${high.z}: ${high.y}`);
      top = Math.max(top, high.y);
    });
    assert.ok(top > 5.9 && high.z > 60, `${top}, ${high.z}`);
    run(high, env, BACK, 4);
    assert.ok(Math.abs(high.x - 40) < 0.5);
  }
});

test('fast up a ramp it keeps to the ramp', () => {
  const { env } = handDrive();
  const c = car('pickup', 40, 0, -78, SOUTH, { u: 30 });
  run(c, env, GAS, 1.6, () => { if (Math.abs(c.z) < 18) assert.ok(c.y > 5.6, `${c.z}: ${c.y}`); });
  assert.ok(c.z > -35);
});

test('a kerb and a walk\'s skirt are driven both ways', () => {
  const { env } = handDrive();
  const c = car('small', 0, 0, 0, SOUTH);
  let high = 0, jump = 0, was = 0;
  const each = () => { high = Math.max(high, c.y); jump = Math.max(jump, Math.abs(c.y - was)); was = c.y; };
  run(c, env, (x) => ({ throttle: x.u < 3 ? 1 : 0 }), 4, each);
  assert.ok(c.z > 8 && high > 0.05, `${c.z}, ${high}`);
  run(c, env, (x) => ({ throttle: x.u > -3 ? -1 : 0 }), 6, each);
  assert.ok(c.z < 0, `back at ${c.z}`);
  assert.ok(jump < 0.03, `a jump of ${jump} in a frame`);
});

test('a 25% ramp is climbed, a 50% one is not, water is not', () => {
  for (const kind of KINDS) {
    const { env } = handDrive();
    const gentle = car(kind, -62, 0, 0, NORTH);
    run(gentle, env, (c) => ({ throttle: c.u < 6 ? 1 : 0 }), 6);
    assert.ok(gentle.z < -28 && gentle.y > 2.8, `${gentle.z}, ${gentle.y}`);
    const steep = car(kind, -37, 0, 0, NORTH);
    run(steep, env, GAS, 6, () => assert.ok(steep.y < 1, `${steep.y}`));
    run(steep, env, BACK, 3);
    assert.ok(steep.z > -5, `backed out to ${steep.z}`);
    const wet = car(kind, 20, 0, 0, NORTH);
    run(wet, env, GAS, 6, () => { for (const [x, z, r] of circles(wet)) assert.equal(env.blocked(x, z, wet.y, r), null); });
    assert.equal(wet.u, 0);
  }
});

test('whatever it drives down it can drive back up', () => {
  for (const [x, goes] of [[-62, true], [-37, false]]) {
    const { env } = handDrive();
    const top = goes ? 3 : 6;
    const c = car('pickup', x, top, -28, SOUTH);
    run(c, env, (d) => ({ throttle: d.u < 5 ? 1 : 0 }), 6);
    if (goes) {
      assert.ok(c.y < 0.2 && c.z > -6, `${c.y}, ${c.z}`);
      run(c, env, (d) => ({ throttle: d.u > -3.9 ? -1 : 0 }), 12);
      assert.ok(c.y > 2.8, `back up to ${c.y}`);
    } else {
      assert.ok(c.y > 5, `not down, ${c.y}`);
    }
  }
});

test('at a blocked edge it brakes gently and can reverse out', () => {
  for (const kind of KINDS) {
    for (const v of [5, 12, 30]) {
      const env = { ...open(), blocked: (x, z, y, r) => (z - r < -200 ? 'keep' : null) };
      const c = car(kind, 0, 0, 0, NORTH, { u: v });
      let hardest = 0, was = v;
      run(c, env, GAS, 25, () => { hardest = Math.max(hardest, (was - c.u) * 60); was = c.u; });
      const front = c.z - CARS[kind].offsets[2] - CARS[kind].radius;
      assert.ok(c.u === 0 && front >= -200 && front < -196, `${kind} from ${v}: front at ${front}, ${c.u}`);
      assert.ok(hardest < DRIVE.softBrake + 0.2, `${kind} from ${v}: ${hardest} m/s2`);
      assert.equal(c.blocked, 'keep');
      run(c, env, BACK, 3);
      assert.ok(c.u < -3 && c.blocked === null, `reversing at ${c.u}`);
    }
  }
});

test('it does not enter an unloaded tile, braking from 3 s out', () => {
  const env = { ...open(), blocked: (x, z, y, r) => (z - r < -256 ? 'unloaded' : null) };
  const c = car('pickup', 0, 0, -100, NORTH, { u: 20 });
  let began = null, was = 20;
  run(c, env, GAS, 30, () => { if (began === null && c.u < was) began = c.z + 256; was = c.u; });
  assert.ok(c.z - 2.6 >= -256 && c.u === 0, `${c.z} at ${c.u}`);
  assert.ok(began > 45, `braking began ${began} m out`);
  assert.equal(c.blocked, 'unloaded');
});

test('a tile that vanishes under the car holds it where it is', () => {
  let gone = false;
  const env = { ...open(), ground: () => ({ h: gone ? NaN : 5, paved: true }), blocked: () => (gone ? 'unloaded' : null) };
  const c = car('small', 0, 5, 0, NORTH);
  run(c, env, GAS, 2);
  gone = true;
  const z = c.z;
  run(c, env, GAS, 2);
  assert.deepEqual([c.z, c.y, c.u, c.blocked], [z, 5, 0, 'unloaded']);
  finite(c);
});

test('reversing, sliding and handbrake turns never put a circle in a blocked area', () => {
  const inside = (x, z, r) => Math.hypot(Math.max(Math.abs(x) - 12, 0), Math.max(Math.abs(z) - 12, 0)) < r;
  const env = { ...open(), blocked: (x, z, y, r) => (inside(x, z, r) ? 'keep' : null) };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const kind of KINDS) {
    const c = car(kind, 0, 0, 30, NORTH);
    let input = GAS, until = 0, moved = 0;
    run(c, env, (x, t) => {
      if (t >= until) {
        until = t + 0.2 + random() * 2;
        input = { throttle: Math.sign(random() - 0.4), steer: Math.sign(random() - 0.5) * (random() < 0.8), handbrake: random() < 0.3 };
      }
      if (Math.hypot(c.x, c.z) > 60) { c.x = 0; c.z = 30; c.u = 0; c.w = 0; }
      return input;
    }, 400, () => {
      moved += Math.abs(c.u) / 60;
      for (const [x, z, r] of circles(c)) assert.ok(!inside(x, z, r), `${kind}: ${x}, ${z} at ${c.u}, ${c.w}`);
    });
    assert.ok(moved > 500, `${kind} moved only ${moved} m`);
  }
});

test('the same inputs give the same path at 30 and 60 frames a second', () => {
  const input = (c, t) => ({ throttle: t < 4 ? 1 : t < 6 ? 0 : -1, steer: t >= 2 && t < 3 ? 1 : t >= 5 && t < 5.5 ? -1 : 0, handbrake: t >= 4.5 && t < 5 });
  const at = (hz) => run(car('pickup', -50, 0, 0, EAST), handDrive().env, input, 8, undefined, hz);
  const a = at(30), b = at(60);
  for (const k of ['x', 'y', 'z', 'yaw', 'u', 'w']) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]}, ${b[k]}`);
});

test('the state stays finite whatever the input', () => {
  const { env } = handDrive();
  const c = car('small', 0, 0, 0, EAST);
  for (const input of [{ throttle: NaN, steer: NaN }, {}, { throttle: Infinity, steer: -Infinity }, { throttle: 'w' }]) {
    for (const dt of [1 / 60, 0, -1, 1, 100, NaN, Infinity, undefined]) {
      stepCar(c, input, dt, env);
      finite(c);
    }
  }
  run(c, { ...env, ground: () => ({ h: -Infinity, paved: false }) }, GAS, 1);
  finite(c);
  const x = c.x;
  stepCar(c, GAS, 1, env);
  assert.ok(Math.abs(c.x - x) < 10, 'a long frame is not made up for');
});

test('a substep asks no more of the world the faster the car goes', () => {
  const calls = (u) => {
    let n = 0;
    const env = open(), count = (f) => (...a) => { n++; return f(...a); };
    const c = car('pickup', 0, 0, 0, NORTH, { u });
    run(c, { ground: count(env.ground), solids: count(env.solids), blocked: count(env.blocked) }, GAS, 0.1);
    return n / 12;
  };
  assert.ok(calls(30) <= 32 && calls(5) <= 32, `${calls(5)}, ${calls(30)}`);
});

const at = (spot) => [spot.x, spot.z];
const onLane = (edge, spot, dir) => Math.abs(spot.z - laneOffset(edge, 0, dir) * 1) < 0.05;

test('R picks the road at its own height', () => {
  const { edges } = handDrive(), any = () => true;
  const up = roadSpot(edges, 39, 3, 6, EAST, any);
  assert.ok(Math.abs(up.y - 6) < 0.01 && Math.abs(up.x - 40) < 3, JSON.stringify(up));
  assert.equal(Math.abs(Math.cos(up.yaw)).toFixed(3), '1.000');
  const down = roadSpot(edges, 39, 3, 0, EAST, any);
  assert.equal(down.y, 0);
  assert.ok(onLane(edges[0], down, 1) && down.z > 0 && Math.abs(down.yaw - EAST) < 1e-6, JSON.stringify(down));
  const back = roadSpot(edges, 0, 30, 0, WEST + 0.3, any);
  assert.ok(back.z < 0 && Math.abs(back.yaw - WEST) < 1e-6, JSON.stringify(back));
});

test('R keeps a oneway\'s direction and passes by driveways', () => {
  const { edges } = handDrive();
  const oneway = [{ ...edges[0], flags: 1, lanes: [1, 0] }];
  assert.ok(Math.abs(roadSpot(oneway, 0, 5, 0, WEST, () => true).yaw - EAST) < 1e-6);
  assert.equal(roadSpot([{ ...edges[0], cls: 11 }], 0, 5, 0, EAST, () => true), null);
  assert.equal(roadSpot([], 0, 5, 0, EAST, () => true), null);
});

test('R from 6 m below the only road reaches it, but not up onto a bridge', () => {
  const { edges } = handDrive();
  const lone = { ...edges[0], line: { ...edges[0].line, y: edges[0].line.y.map(() => 6) } };
  const spot = roadSpot([lone], 0, 10, 0, EAST, () => true);
  assert.ok(spot && spot.y === 6, JSON.stringify(spot));
  assert.equal(roadSpot([edges[2]], 40, 0, 0, NORTH, () => true), null);
});

test('R under a deck does not go onto it, and passes a taken spot by 6 m', () => {
  const { edges } = handDrive();
  const spot = roadSpot(edges, 40, 0.5, 0, EAST, () => true);
  assert.equal(spot.y, 0);
  const tried = [];
  const next = roadSpot([edges[0]], 0, 3, 0, EAST, (x, z, yaw, y) => { tried.push([x, z, yaw, y]); return Math.abs(x) > 1; });
  assert.ok(Math.abs(Math.abs(next.x) - DRIVE.resetStep) < 0.05, JSON.stringify(next));
  assert.equal(tried[0][3], 0);
  assert.equal(roadSpot([edges[0]], 0, 3, 0, EAST, () => false), null);
});

test('leaving tries left, right, behind', () => {
  for (const kind of KINDS) {
    const c = car(kind, 10, 0, 20, NORTH), { width, length } = CARS[kind];
    const [x, z] = at(exitSpot(c, () => true));
    assert.ok(x < 10 - width / 2 - DRIVE.doorClear && x > 10 - width / 2 - 1 && Math.abs(z - 20) < 1, `left ${x}, ${z}`);
    assert.ok(exitSpot(c, (px) => px > 9).x > 10 + width / 2 + DRIVE.doorClear);
    const behind = exitSpot(c, (px) => Math.abs(px - 10) < 0.5);
    assert.ok(behind.z > 20 + length / 2 + DRIVE.doorClear, `behind ${behind.z}`);
    assert.equal(exitSpot(c, () => false), null);
  }
});

test('brushing ground where no car goes, it is eased along it and never onto it', () => {
  const env = { ...open(), blocked: (x, z, y, r) => (x + r > 2 ? 'keep' : null) };
  for (const kind of KINDS) {
    const c = car(kind, 0, 0, 0, NORTH + 0.1);
    run(c, env, GAS, 5, () => { for (const [x, , r] of circles(c)) assert.ok(x + r <= 2, `${kind}: ${x + r}`); });
    assert.ok(c.z < -30 && c.u > 10, `${kind} went to ${c.z} at ${c.u}`);
  }
});

test('such ground beside the way ahead does not brake it', () => {
  const env = { ...open(), blocked: (x, z, y, r) => (x + r > 2 ? 'keep' : null) };
  const c = car('pickup', 0, 0, 0, NORTH + 0.03, { u: 12 });
  run(c, env, GAS, 0.5);
  assert.ok(c.u > 12 && c.blocked === null, `${c.u}, ${c.blocked}`);
});

// A street 4.8 m wide going north, with such ground all along its right.
const kerbed = () => ({
  ...open(),
  blocked: (x, z, y, r) => (x + r > 2.4 ? 'keep' : null),
  beside: (x, z, y, r) => Math.abs(x) <= 2.4 + r,
});

test('on a street, such ground just off it does not brake a car that steers a little wide', () => {
  const c = car('pickup', 0, 0, 0, NORTH + 0.13, { u: 12 });
  run(c, kerbed(), GAS, 0.25);
  assert.ok(c.u > 12 && c.blocked === null, `${c.u}, ${c.blocked}`);
});

test('on a street, a car that heads across it at such ground is still braked, and never gets onto it', () => {
  for (const kind of KINDS) {
    const c = car(kind, -1, 0, 0, NORTH + 1.2, { u: 7 });
    let braked = false;
    run(c, kerbed(), GAS, 3, () => {
      braked ||= c.blocked === 'keep' && c.u > 1;
      for (const [x, , r] of circles(c)) assert.ok(x + r <= 2.4 + 1e-9, `${kind}: ${x + r}`);
    });
    assert.ok(braked, kind);
  }
});

test('on a hill the body does not lag behind the road', () => {
  const env = { ...open(), ground: (x, z) => ({ h: -0.15 * z, paved: true }) };
  const c = car('pickup', 0, 0, 0, NORTH, { u: 20 });
  run(c, env, GAS, 2);
  run(c, env, GAS, 2, () => assert.ok(Math.abs(c.y + 0.15 * c.z) < 0.05 && Math.abs(c.pitch - Math.atan(0.15)) < 0.01, `${c.y + 0.15 * c.z}, ${c.pitch}`));
});

test('off the edge of a step the body comes down without a jump', () => {
  for (const [kind, top, low] of [['pickup', 0.7, 0], ['small', 0, 0.7]]) {
    const env = { ...open(), ground: (x, z) => ({ h: z > -5 ? top : low, paved: true }) };
    const c = car(kind, 0, top, 0, NORTH, { u: 10 });
    let was = c.y, moved = 0, most = 0; // the most the body's move changes from one frame to the next
    run(c, env, { throttle: 1 }, 2, () => { most = Math.max(most, Math.abs(c.y - was - moved)); moved = c.y - was; was = c.y; });
    assert.ok(most < 0.05, `${kind}: ${most.toFixed(3)} m in a frame`);
    assert.ok(Math.abs(c.y - low) < 0.01, `${kind}: rests at ${c.y}`);
  }
});

test('no part of the body goes onto ground where no car goes, and it can leave it', () => {
  // a square area: the circles leave the corners of the body out, `over` does not
  const area = [[-12, -12, 12, -12, 12, 12, -12, 12]];
  const env = {
    ...open(),
    blocked: (x, z, y, r) => (blockedAt(x, z, r, area, () => false) ? 'keep' : null),
    over: (x, z, yaw, y, { length, width }) => bodyOver(x, z, yaw, length / 2 - 0.005, width / 2 - 0.005, area, () => false),
  };
  const inside = (c, tol) => {
    const { length, width } = CARS[c.kind], fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const u = a * (length / 2 - tol), v = b * (width / 2 - tol);
      if (Math.max(Math.abs(c.x + fx * u - fz * v), Math.abs(c.z + fz * u + fx * v)) < 12) return true;
    }
    return false;
  };
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const kind of KINDS) {
    const c = car(kind, 0, 0, 30, NORTH);
    let input = GAS, until = 0;
    run(c, env, (x, t) => {
      if (t >= until) {
        until = t + 0.2 + random() * 2;
        input = { throttle: Math.sign(random() - 0.4), steer: Math.sign(random() - 0.5) * (random() < 0.8), handbrake: random() < 0.3 };
      }
      if (Math.hypot(c.x, c.z) > 60) Object.assign(c, createCar(kind, 0, 0, 30, random() * 6));
      return input;
    }, 300, () => assert.ok(!inside(c, 0.05), `${kind}: ${c.x}, ${c.z}, ${c.yaw}`));
  }
});

// gentle ground in a bent corridor, with banks of 60% to both sides of it
const corridor = () => {
  const middle = (z) => (z > -12 ? 0 : z > -30 ? (-12 - z) * 0.55 : 9.9);
  return { ...open(), ground: (x, z) => ({ h: 0.6 * Math.max(0, Math.abs(x - middle(z)) - 3), paved: false }) };
};

test('a short step down to the carriageway below is driven down, and a deeper one is not', () => {
  // carriageway at x < 0 a step under carriageway at x > 2, with 2 m of grass between
  const world = (drop) => ({
    ground: (x) => (x > 2 ? { h: drop, paved: true } : x < 0 ? { h: 0, paved: true } : { h: 0.1, paved: false }),
    solids: ((grid) => () => grid)(makeGrid([])),
    blocked: () => null,
  });
  for (const kind of Object.keys(CARS)) {
    for (const [drop, down] of [[1.1, true], [2.5, false]]) {
      const car = createCar(kind, 8, drop, 0, -Math.PI / 2 + 0.2); // heading west, a little north
      car.u = 8;
      for (let f = 0; f < 120; f++) stepCar(car, { throttle: 1 }, 1 / 60, world(drop));
      assert.equal(car.x < -2, down, `${kind}, ${drop} m: at x = ${car.x.toFixed(1)}`);
      if (down) assert.ok(car.u > 7 && Math.abs(car.yaw + Math.PI / 2 - 0.2) < 0.1, `${kind}: ${car.u.toFixed(1)} m/s, nose at ${car.yaw.toFixed(2)}`);
    }
  }
});

test('a car held by a bank can always go back the way it came', () => {
  for (const kind of KINDS) {
    const env = corridor(), c = car(kind, 0, 0, 0, NORTH);
    // along the corridor, round its two bends, and on until a bank holds it
    run(c, env, (d) => {
      const [tx, tz] = d.z > -12 ? [0, d.z - 6] : d.z > -30 ? [(-12 - d.z + 5) * 0.55, d.z - 5] : [9.9, d.z - 6];
      const turn = Math.atan2(tx - d.x, d.z - tz) - d.yaw;
      return { throttle: d.u < 5 ? 1 : 0, steer: Math.max(-1, Math.min(1, 3 * Math.atan2(Math.sin(turn), Math.cos(turn)))) };
    }, 8);
    assert.ok(c.z < -30, `${kind} got to ${c.x}, ${c.z}`);
    run(c, env, { throttle: 1, steer: 1 }, 3);
    const [x, z] = [c.x, c.z];
    let far = 0;
    run(c, env, BACK, 8, () => { far = Math.max(far, Math.hypot(c.x - x, c.z - z)); });
    assert.ok(far >= 10, `${kind} got ${far.toFixed(1)} m from ${x.toFixed(1)}, ${z.toFixed(1)}`);
    finite(c);
  }
});

test('a drop met at a slant slides the car along it, and only head-on stops it from speed', () => {
  const env = { ...open(), ground: (x) => ({ h: x > 6 ? -1.7 : 0, paved: x <= 6 }) };
  for (const kind of KINDS) {
    for (const [angle, stops] of [[0.2, false], [0.5, false], [0.9, false], [Math.PI / 2, true]]) {
      const c = car(kind, angle > 1 ? -20 : 0, 0, 0, NORTH + angle, { u: 27 });
      let dead = false, was = 27;
      run(c, env, GAS, 1.5, () => { const v = Math.hypot(c.u, c.w); if (was > 10 && v < 1) dead = true; was = v; });
      assert.equal(dead, stops, `${kind} at ${angle}: ${c.x}, ${c.u}`);
      if (!stops) assert.ok(c.u > 3 && c.y > -0.2, `${kind} at ${angle}: ${c.u}, ${c.y}`);
      run(c, env, BACK, 8);
      assert.ok(c.x < 0 || c.u < -3, `${kind} at ${angle} backs away: ${c.x}, ${c.u}`);
    }
  }
});

// how deep a car's circles are in the walls of `grid`
const sunk = (c, grid) => Math.max(0, ...circles(c).map(([x, z, r]) => { const p = push(grid, x, z, r); return Math.hypot(p[0] - x, p[1] - z); }));
// whether some throttle and wheel takes the car `far` metres from where it is
const gets = (c, env, far = 3) => [1, -1].some((throttle) => [0, 1, -1].some((steer) => {
  const d = structuredClone(c);
  d.u = d.w = 0;
  let best = 0;
  run(d, env, { throttle, steer }, 6, () => { best = Math.max(best, Math.hypot(d.x - c.x, d.z - c.z)); });
  return best >= far;
}));

test('a wall that begins to count as the car climbs never holds it for good', () => {
  // the ground rises northward; a wall across the way counts from 0.5 m up, where the car is already over its line
  const walls = makeGrid([Float32Array.of(-20, -10, 20, -6)]), none = makeGrid([]);
  const env = { ...open(), ground: (x, z) => ({ h: Math.max(0, Math.min(-z * 0.07, 2)), paved: true }), solids: (x, z, y) => (y >= 0.5 ? walls : none) };
  for (const kind of KINDS) {
    for (const v of [3, 9, 25]) {
      for (const yaw of [NORTH, 0.5, -0.9]) {
        const c = car(kind, 0, 0, 6, yaw, { u: v });
        run(c, env, GAS, 3);
        assert.ok(gets(c, env), `${kind} from ${v} at ${yaw}: stuck at ${c.x}, ${c.z}`);
      }
    }
  }
});

test('a car that a wall runs through drives off it', () => {
  const grid = makeGrid([Float32Array.of(-6, -4, 6, 4)]);
  const env = { ...open(), solids: () => grid };
  for (const kind of KINDS) {
    for (const yaw of [NORTH, EAST, 0.4, 2.2, -0.7]) {
      for (const x of [-0.5, 0, 0.5]) {
        const c = car(kind, x, 0, 0, yaw);
        assert.ok(gets(c, env), `${kind} at ${x}, ${yaw}`);
      }
    }
  }
});

test('a car set down in a solid, wherever, can still be moved', () => {
  const walls = [-8, -8, 8, -8, 8, -8, 8, 8, -8, 8, -8, 3, -3, -8, 0, -2, 0, -2, 3, -8];
  const grid = makeGrid([Float32Array.from(walls)], [Float32Array.of(2, 3, 0.4)]);
  const env = { ...open(), solids: () => grid };
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stuck = [];
  for (let n = 0; n < 150; n++) {
    const c = car(KINDS[n % 2], random() * 16 - 8, 0, random() * 16 - 8, random() * 6.3);
    if (sunk(c, grid) > 0.02 && !gets(c, env, 0.2)) stuck.push([c.kind, +c.x.toFixed(2), +c.z.toFixed(2), +c.yaw.toFixed(2)]);
  }
  assert.deepEqual(stuck, []);
});

test('held by a bank, the pedals, the handbrake and the wheel stay with the player', () => {
  for (const kind of KINDS) {
    const env = corridor(), c = car(kind, 0, 0, 0, NORTH);
    run(c, env, GAS, 1.5);
    run(c, env, { throttle: 1, steer: 1 }, 4);
    c.u = c.w = 0;
    const at = [c.x, c.z];
    run(c, env, { throttle: -1, handbrake: true }, 2);
    assert.ok(Math.hypot(c.x - at[0], c.z - at[1]) < 0.1, `${kind}: the handbrake holds it`);
    run(c, env, {}, 2);
    assert.ok(Math.hypot(c.x - at[0], c.z - at[1]) < 0.1, `${kind}: nothing drives it`);
    run(c, env, { throttle: -1, steer: -1 }, 0.3);
    assert.ok(c.turn < -0.9 && c.u < 0, `${kind}: the wheel is obeyed, ${c.turn}`);
  }
});

test('over its own tracks no bank refuses the way back, and it is no licence to go on', () => {
  for (const kind of KINDS) {
    // gentle for 20 m, then banked by hand under the car: what it came over is steep now
    // then a ridge stands across the way back and a bank across the way on
    let top = null;
    const h = (z) => (top === null ? 0 : 0.6 * Math.max(0, 3 - Math.abs(z - top - 8)) + 0.6 * Math.max(0, top - 3 - z));
    const env = { ...open(), ground: (x, z) => ({ h: h(z), paved: false }) };
    const c = car(kind, 0, 0, 0, NORTH);
    run(c, env, (d) => ({ throttle: d.u < 4 ? 1 : 0 }), 5);
    top = c.z;
    assert.ok(top < -12);
    c.u = 0;
    run(c, env, GAS, 3);
    assert.ok(c.z > top - 3.5, `${kind}: went on to ${c.z}`);
    run(c, env, (d) => ({ throttle: d.u > -3 ? -1 : 0 }), 7);
    assert.ok(c.z > top + 12, `${kind}: back only to ${c.z} from ${top}`);
  }
});

test('a rise under one side and a drop under the other, met from speed, do not stop it dead', () => {
  // west of x = 0 the ground steps up 1 m north of one slanted line, east of it down 1.5 m north of another
  const env = { ...open(), ground: (x, z) => ({ h: x < 0 ? (z < 0.4 * x ? 1 : 0) : (z < -0.8 * x ? -1.5 : 0), paved: false }) };
  for (const kind of KINDS) {
    const c = car(kind, 12 * Math.tan(0.3), 0, 12, -0.3, { u: 20 });
    let was = 20, dead = false;
    run(c, env, GAS, 2, () => { const v = Math.hypot(c.u, c.w); if (was > 6 && v < 0.5) dead = true; was = v; });
    assert.ok(!dead, `${kind}: stopped at ${c.x}, ${c.z}`);
  }
});

test('a car at rest with no key pressed does not turn or move, however it came to stop', () => {
  for (const kind of KINDS) {
    // all but stopped while sliding off a bank: a trace of sideways speed must not swing the nose round
    const c = car(kind, 0, 0, 0, 0.3, { slip: 0.4, w: -0.002 });
    run(c, open(), {}, 1);
    assert.deepEqual([c.x, c.z, c.yaw], [0, 0, 0.3], kind);
    // one still sliding sideways comes to a stand by itself, and then stays
    const d = car(kind, 0, 0, 0, NORTH, { slip: 0.4, u: 1, w: 3 });
    run(d, open(), {}, 3);
    assert.deepEqual([d.u, d.w], [0, 0], `${kind}: still sliding`);
    const was = [d.x, d.z, d.yaw];
    run(d, open(), {}, 2);
    assert.deepEqual([d.x, d.z, d.yaw], was, kind);
  }
});

test('after many stops on banks, kerbs and slopes a car stays exactly where it stopped', () => {
  let seed = 9;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // a kerb, a slanted step and two slopes that cross each other
  const rough = {
    ...open(),
    ground: (x, z) => ({ h: (z < 0.4 * x ? 0.5 : 0) + 0.6 * Math.max(0, Math.abs(x) - 8) + (z > 10 ? 0.15 : 0) - 0.5 * Math.max(0, -z - 12), paved: false }),
  };
  for (const env of [rough, handDrive().env]) {
    for (let n = 0; n < 150; n++) {
      const [x, z] = env === rough ? [random() * 24 - 12, random() * 24 - 12] : [random() * 60 - 75, random() * 16 - 18];
      const c = car(KINDS[n % 2], x, env.ground(x, z, Infinity).h, z, random() * 6.28, { u: 3 + random() * 20 });
      const input = { throttle: random() < 0.8 ? 1 : 0, steer: Math.floor(random() * 3) - 1, handbrake: random() < 0.2 };
      run(c, env, input, 0.3 + random() * 3);
      run(c, env, {}, 25);
      assert.deepEqual([c.u, c.w], [0, 0], `${n}: still moving at ${c.x}, ${c.z}`);
      const was = [c.x, c.z, c.yaw];
      run(c, env, {}, 3);
      assert.deepEqual([c.x, c.z, c.yaw], was, `${n}`);
    }
  }
});

test('a car that already stands over kept ground goes no further into it, and can back out', () => {
  const area = [[0, -20, 30, -20, 30, 20, 0, 20]];
  const env = {
    ...open(),
    blocked: (x, z, y, r) => (blockedAt(x, z, r, area, () => false) ? 'keep' : null),
    over: (x, z, yaw, y, { length, width }) => bodyOver(x, z, yaw, length / 2 - 0.005, width / 2 - 0.005, area, () => false),
    overBy: (x, z, yaw, y, { length, width }) => bodyCount(x, z, yaw, length / 2 - 0.005, width / 2 - 0.005, area, () => false),
  };
  for (const kind of KINDS) {
    const { length } = CARS[kind];
    for (const yaw of [EAST, EAST + 0.4, EAST - 0.4]) {
      const c = car(kind, -length / 2 + 0.6, 0, 0, yaw);
      const front = () => c.x + (Math.sin(c.yaw) * length) / 2;
      const from = front();
      for (const steer of [0, 1, -1]) run(c, env, { throttle: 1, steer }, 2, () => assert.ok(front() < from + 0.15, `${kind}: in to ${front()} from ${from}`));
      run(c, env, BACK, 3);
      assert.ok(!env.over(c.x, c.z, c.yaw, 0, CARS[kind]), `${kind}: not out, at ${c.x}, ${c.z}`);
    }
  }
});

test('a car wedged by kept ground on both sides can go back the way it came, whatever way it steers', () => {
  for (const kind of KINDS) {
    const c = car(kind, 0, 0, 0, NORTH);
    const came = [[c.x, c.z, c.yaw]];
    run(c, open(), { throttle: 1, steer: 0.5 }, 1.6, () => came.push([c.x, c.z, c.yaw]));
    // from here on there is kept ground all round the way it came: 3 mm off it, or turned from it, is on it
    const off = (x, z, yaw) => came.every((b, i) => {
      if (!i) return true;
      const a = came[i - 1], dx = b[0] - a[0], dz = b[1] - a[1], s = Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
      return Math.hypot(x - a[0] - dx * s, z - a[1] - dz * s) > 0.003 || Math.abs(yaw - a[2] - (b[2] - a[2]) * s) > 0.005;
    });
    const env = { ...open(), over: (x, z, yaw) => off(x, z, yaw), overBy: (x, z, yaw) => (off(x, z, yaw) ? 1 : 0) };
    c.u = c.w = c.turn = c.steer = 0;
    const from = [c.x, c.z];
    run(c, env, { throttle: -1, steer: -1 }, 4, () => assert.ok(!env.over(c.x, c.z, c.yaw), `${kind}: off its way at ${c.x}, ${c.z}`));
    const went = Math.hypot(c.x - from[0], c.z - from[1]);
    assert.ok(went > 1, `${kind}: only ${went.toFixed(2)} m back`);
  }
});

test('with the wheel held into kept ground the heading does not saw back and forth', () => {
  const area = [[2, -500, 40, -500, 40, 500, 2, 500]];
  const env = {
    ...open(),
    blocked: (x, z, y, r) => (blockedAt(x, z, r, area, () => false) ? 'keep' : null),
    over: (x, z, yaw, y, { length, width }) => bodyOver(x, z, yaw, length / 2, width / 2, area, () => false),
  };
  for (const kind of KINDS) {
    for (const [off, v] of [[0.06, 3], [0.06, 7], [0.2, 12]]) {
      const c = car(kind, 0, 0, 0, NORTH + off, { u: v });
      let last = c.yaw, way = 0, reversals = 0;
      // one substep a call
      run(c, env, (x) => ({ throttle: x.u < v ? 1 : 0, steer: 1 }), 3, (x) => {
        const by = x.yaw - last;
        last = x.yaw;
        if (Math.abs(by) < 0.0015) return;
        if (by * way < 0) reversals++;
        way = by;
        assert.ok(!env.over(x.x, x.z, x.yaw, 0, CARS[kind]), `${kind}: over at ${x.x}, ${x.z}`);
      }, 120);
      assert.ok(reversals <= 4, `${kind} at ${v} m/s: ${reversals} reversals`);
      assert.ok(c.z < -v, `${kind} at ${v} m/s got to ${c.z}`);
    }
  }
});

test('what is drawn moves in every frame of a screen faster than the substeps', () => {
  const c = car('pickup', 0, 0, 0, NORTH, { u: 12 }), env = open();
  let last = null;
  run(c, env, GAS, 1, () => {
    if (c.z > -0.5) return;
    const seen = drawnPose(c);
    if (last !== null) assert.ok(last - seen.z > 0.07 && last - seen.z < 0.12, `moved ${last - seen.z}`);
    assert.ok(seen.z >= c.z - 1e-9 && seen.z - c.z < 0.15, `drawn ${seen.z - c.z} behind`);
    last = seen.z;
  }, 144);
  const still = car('small', 1, 0, 2, 0.5);
  assert.deepEqual([drawnPose(still).x, drawnPose(still).z], [1, 2]);
});

test('no corner of a car sinks into a parked one', () => {
  const HL = 2.4, HW = 0.95, grid = makeGrid([], [], [Float32Array.of(0, 0, 0, HL, HW, 0, 1.5)]);
  const env = { ...open(), solids: () => grid };
  // points round the outline of a car, and whether one is in the parked car by more than a little
  const inside = (c) => {
    const { length, width } = CARS[c.kind], fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    for (let i = -10; i <= 10; i++) {
      for (const [u, v] of [[i / 10, 1], [i / 10, -1], [1, i / 10], [-1, i / 10]]) {
        const x = c.x + (fx * u * length) / 2 - (fz * v * width) / 2, z = c.z + (fz * u * length) / 2 + (fx * v * width) / 2;
        if (Math.abs(x) < HW - 0.05 && Math.abs(z) < HL - 0.05) return true;
      }
    }
    return false;
  };
  for (const kind of KINDS) {
    for (const yaw of [0, 0.35, 0.87, 1.22, 1.57]) {
      for (let off = -4; off <= 4; off += 0.5) {
        const c = car(kind, off - Math.sin(yaw) * 10, 0, Math.cos(yaw) * 10, yaw, { u: 8 });
        run(c, env, GAS, 3, () => assert.ok(!inside(c), `${kind}, ${yaw} rad, ${off}: ${c.x}, ${c.z}`));
      }
    }
  }
});

test('a short step is driven down only onto a road near by, all the way, and not across a twisted bank', () => {
  const world = (ground) => ({ ...open(), ground });
  const off = (x, z, h) => ({ h, paved: false });
  // heading north from z = 6; the ground falls 1.1 m at z = 0
  const cases = {
    'grass with no road within reach': (x, z) => (z > 0 ? off(x, z, 1.25) : z < -14 ? { h: 0, paved: true } : off(x, z, 0)),
    'a further drop, then road': (x, z) => (z > 0 ? off(x, z, 1.25) : z > -3 ? off(x, z, 0) : { h: -1.4, paved: true }),
    'one side rising': (x, z) => (z > 0 ? off(x, z, x < 0 ? 1.25 : -0.3) : { h: x < 0 ? 0 : 0.3, paved: true }),
  };
  for (const kind of KINDS) {
    const good = car(kind, 0, 1.25, 6, NORTH, { u: 6 });
    run(good, world((x, z) => (z > 0 ? off(x, z, 1.25) : z < -3 ? { h: 0, paved: true } : off(x, z, 0))), GAS, 3);
    assert.ok(good.z < -8, `${kind} got down to ${good.z}`);
    for (const [name, ground] of Object.entries(cases)) {
      const c = car(kind, 0, ground(0, 6).h, 6, NORTH, { u: 6 });
      // straight over it, that is: turned by what holds it, a car may find another way down at a slant
      let over = false;
      run(c, world(ground), GAS, 3, () => { over ||= c.z < 0.5 && Math.abs(c.yaw) < 0.2; });
      assert.ok(!over, `${kind}, ${name}: got to ${c.z} at ${c.yaw}`);
    }
  }
});

test('its own tracks are no way down a sheer bank', () => {
  // 3 m down at 45 degrees north of z = -5, grass
  const env = { ...open(), ground: (x, z) => ({ h: -Math.min(Math.max(-5 - z, 0), 3), paved: false }) };
  for (const kind of KINDS) {
    const c = car(kind, 0, 0, 0, NORTH, { u: 4 });
    // as if it had come from north of here, heading south in reverse
    for (let z = -30; z <= 0; z += 0.3) c.trail.push([0, z, NORTH, 0]);
    let worst = 0;
    run(c, env, GAS, 4, () => { worst = Math.max(worst, -c.pitch); });
    assert.ok(worst < Math.atan(DRIVE.sheer) + 0.03, `${kind}: ${worst} rad nose down`);
  }
});

// ---- people. The walkers stand still: the car alone has to keep off them.
const GAP = 0.45; // m round the car's rectangle that nobody's middle is in (crowd.js)
const among = (env, at) => { const crowd = stillWalkers(at); return { ...env, person: (pose, from) => crowd.nearCar(pose, from) }; };
// how far a point is from the car's rectangle, along or across, whichever is more; a car that says no size is a pickup
const clearance = (c, [x, z]) => {
  const hx = Math.sin(c.yaw), hz = -Math.cos(c.yaw), rx = x - c.x, rz = z - c.z;
  return Math.max(Math.abs(rx * hx + rz * hz) - 2.65, Math.abs(rz * hx - rx * hz) - 1);
};
const never = (at) => (c) => { for (const p of at) assert.ok(clearance(c, p) > GAP - 1e-3, `a person ${clearance(c, p)} m from the ${c.kind} at ${c.x}, ${c.z}`); };

test('asked about people and told of none, a car goes as it did', () => {
  const drive = (env) => {
    const c = car('pickup', 0, 0, 0, NORTH);
    run(c, env, (x, t) => ({ throttle: t < 4 ? 1 : -1, steer: Math.sin(t), handbrake: t > 2 && t < 2.5 }), 8);
    return [c.x, c.z, c.yaw, c.u, c.w, c.blocked];
  };
  assert.deepEqual(drive({ ...open(), person: () => false }), drive(open()));
});

test('it stops short of a person ahead, at 5 and at 30 m/s', () => {
  for (const kind of KINDS) {
    for (const v of [5, 30]) {
      const at = [[0, -200]], c = car(kind, 0, 0, v === 5 ? -180 : -40, NORTH, { u: v });
      run(c, among(open(), at), { throttle: v === 5 ? 0.2 : 1 }, 15, never(at));
      assert.equal(c.u, 0, `${kind} at ${v}`);
      assert.ok(clearance(c, at[0]) < 3, `${kind} at ${v}: ${clearance(c, at[0])} m short`);
      assert.equal(c.blocked, 'person');
    }
  }
});

test('for a person 130 m ahead at 30 m/s it slows at about 4 m/s2, never at once', () => {
  const at = [[0, -130]], c = car('pickup', 0, 0, 0, NORTH, { u: 30 });
  let was = 30, hardest = 0, first = null;
  run(c, among(open(), at), GAS, 15, (x, t) => {
    hardest = Math.max(hardest, (was - x.u) * 60);
    if (first === null && x.u < was - 0.01) first = -x.z;
    was = x.u;
    never(at)(x);
  });
  assert.ok(hardest < DRIVE.softBrake + 0.1, `${hardest} m/s2`);
  assert.ok(first < 25, `it began to slow after ${first} m`);
  assert.equal(c.u, 0);
});

test('reversing and turning, it stops short too', () => {
  for (const kind of KINDS) {
    const behind = [[0, 15]], c = car(kind, 0, 0, 0, NORTH);
    run(c, among(open(), behind), BACK, 10, never(behind));
    assert.ok(c.u === 0 && c.z > 8, `${kind}: u ${c.u}, z ${c.z}`);
    // on a full turn, people at places round the circle it would drive, forward and backward
    for (const throttle of [0.5, -0.5]) {
      for (let a = 0; a < 16; a++) {
        const at = [[7 * Math.sin((a * Math.PI) / 8) + 4, 7 * Math.cos((a * Math.PI) / 8)]];
        const x = car(kind, 0, 0, 0, NORTH), env = among(open(), at);
        if (env.person(x)) continue;
        run(x, env, { throttle, steer: 1 }, 12, never(at));
      }
    }
  }
});

test('a handbrake slide does not reach a person', () => {
  for (const kind of KINDS) {
    let tried = 0;
    for (let x = -2; x <= 14; x += 1.6) {
      for (let z = -30; z <= -6; z += 2.4) {
        const at = [[x, z]], c = car(kind, 0, 0, 0, NORTH, { u: 18 }), env = among(open(), at);
        if (env.person(c)) continue;
        tried++;
        run(c, env, (q, t) => ({ throttle: t < 0.3 ? 1 : 0, steer: 1, handbrake: t > 0.3 }), 6, never(at));
      }
    }
    assert.ok(tried > 100);
  }
});

test('by one person already, it still never reaches another', () => {
  for (const kind of KINDS) {
    // one beside it within the gap, one ahead
    const at = [[1.3, 0], [0, -4]], c = car(kind, 0, 0, 0, NORTH), env = among(open(), at);
    assert.ok(env.person(c), `${kind}: somebody beside it`);
    run(c, env, GAS, 4, never([at[1]]));
    assert.equal(c.blocked, 'person');
    // and from beside the one it is by it may still drive off
    const back = car(kind, 0, 0, 0, NORTH);
    run(back, env, BACK, 3);
    assert.ok(back.z > 1, `${kind}: ${back.z} m back`);
  }
});

test('already on the edge of kept ground, it still stops for a person', () => {
  // the ground east of x = 0.8 is kept: the car runs along its edge with every circle on it already, where the look
  // ahead for blocked ground has nothing to say
  const env = { ...open(), blocked: (x, z, y, r) => (x + r > 0.8 ? 'keep' : null) };
  for (const v of [8, 30]) {
    const at = [[0, v === 8 ? -40 : -130]], c = car('pickup', 0, 0, 0, NORTH, { u: v });
    let hardest = 0, was = v;
    run(c, among(env, at), GAS, 15, (x) => { hardest = Math.max(hardest, (was - x.u) * 60); was = x.u; never(at)(x); });
    assert.ok(hardest < DRIVE.softBrake + 0.1, `${hardest} m/s2 from ${v}`);
    assert.ok(c.u === 0 && c.z < at[0][1] + 8, `${c.u} m/s at ${c.z}`);
  }
});

test('it goes into a moving car no deeper than it does a parked one: the corners count', () => {
  for (const kind of KINDS) {
    for (const off of [0, 0.9, 1.5, -1.2]) {
      // a car standing across the way, and one askew, given as an outline
      for (const turn of [NORTH, EAST, 0.6]) {
        const box = [off, -12, turn, 2.4, 0.92];
        const c = car(kind, 0, 0, 0, NORTH);
        let most = 0;
        run(c, { ...open(), boxes: [box] }, GAS, 4, () => {
          const { length, width } = CARS[kind];
          most = Math.max(most, lies({ x: c.x, z: c.z, yaw: c.yaw, hl: length / 2, hw: width / 2 }, { x: box[0], z: box[1], yaw: box[2], hl: box[3], hw: box[4] }));
        });
        assert.ok(most < 0.1, `${kind}, ${off} aside, turned ${turn}: ${most.toFixed(2)} m in`);
      }
    }
  }
});

// how far two rectangles lie over each other, by the sides of both
function lies(a, b) {
  let least = Infinity;
  for (const yaw of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const ux = Math.sin(yaw), uz = -Math.cos(yaw);
    const half = (c) => c.hl * Math.abs(Math.sin(c.yaw) * ux - Math.cos(c.yaw) * uz) + c.hw * Math.abs(Math.cos(c.yaw) * ux + Math.sin(c.yaw) * uz);
    least = Math.min(least, half(a) + half(b) - Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz));
  }
  return Math.max(least, 0);
}
