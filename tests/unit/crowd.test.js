import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from 'node:inspector/promises';
import { segmentHit } from '../../src/shared/collide.js';
import { PEOPLE, createCrowd } from '../../src/shared/crowd.js';
import { STATE } from '../../src/shared/people-look.js';
import { WALK_FLAG_BITS as F } from '../../src/shared/walk-graph.js';
import { denseWalk, handCar, handEnv, handWalk, handWorld, walkGraphOf } from './hand-walk.js';

const DT = PEOPLE.step;

// The player in a car far from everyone in height, so that they are only the middle of the crowd.
const at = (x, z) => ({ x, y: 0, z, vx: 0, vz: 0, onFoot: false });
const you = (x, z, more) => ({ x, y: 0, z, vx: 0, vz: 0, onFoot: true, ...more });

// The number of the edge from (ax, az) to (bx, bz), and whether it runs that way.
function edgeOf(graph, ax, az, bx, bz) {
  const same = (q, i, x, z) => Math.abs(q[i] - x) < 0.01 && Math.abs(q[i + 2] - z) < 0.01;
  for (let id = 0; id < graph.edges.length; id++) {
    const q = graph.edges[id].pts, end = q.length - 3;
    if (same(q, 0, ax, az) && same(q, end, bx, bz)) return { edge: id, dir: 1 };
    if (same(q, 0, bx, bz) && same(q, end, ax, az)) return { edge: id, dir: -1 };
  }
  throw new Error(`no edge ${ax},${az} - ${bx},${bz}`);
}

// A crowd with nobody in it, on the test ground or on walks of its own.
function scripted(graph, env, more) {
  const world = handWorld(env, more);
  const crowd = createCrowd(graph, { cap: 12, seed: 1, fill: false });
  crowd.reset(world);
  return { crowd, world };
}
const run = (crowd, world, seconds, each) => {
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    crowd.step(DT, world);
    each?.(k * DT);
  }
};

const gapTo = (pts, x, z) => {
  let best = Infinity;
  for (let i = 3; i < pts.length; i += 3) {
    const ax = pts[i - 3], az = pts[i - 1], dx = pts[i] - ax, dz = pts[i + 2] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};

// whether (x, z) is in the car's rectangle grown by `by`
const inCar = (car, x, z, by) => {
  const hx = Math.sin(car.yaw), hz = -Math.cos(car.yaw), rx = x - car.x, rz = z - car.z;
  return Math.abs(rx * hx + rz * hz) < car.length / 2 + by - 1e-4 && Math.abs(rz * hx - rx * hz) < car.width / 2 + by - 1e-4;
};

// First in the file: V8 compiles a crowd's step best while it has seen only one.
test('a step of 60 takes under 0.3 ms in Node and allocates nothing', async () => {
  const graph = denseWalk(), env = handEnv();
  const crowd = createCrowd(graph, { cap: 60, seed: 2 }), world = handWorld(env, { player: you(0, 0), cars: [handCar(30, 40, 0, 0)] });
  crowd.reset(world);
  run(crowd, world, 200); // warm: until V8 has compiled it, numbers on their way between functions are boxed
  let best = Infinity;
  for (let k = 0; k < 8; k++) {
    const t0 = performance.now();
    for (let j = 0; j < 300; j++) crowd.step(DT, world);
    best = Math.min(best, (performance.now() - t0) / 300);
  }
  assert.equal(crowd.count, 60);
  assert.ok(best < 0.3, `${best} ms a step`);

  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.enable');
  await session.post('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  for (let j = 0; j < 3000; j++) crowd.step(DT, world);
  const { profile } = await session.post('HeapProfiler.stopSampling');
  session.disconnect();
  let bytes = 0;
  const add = (node) => {
    if (/(crowd|walk-graph|collide)\.js$/.test(node.callFrame.url)) bytes += node.selfSize;
    node.children.forEach(add);
  };
  add(profile.head);
  // one small array a walker a step would be some 3000: what is left is V8 boxing a number now and then
  assert.ok(bytes / 3000 < 1200, `${(bytes / 3000).toFixed(0)} bytes a step`);
});

test('same seed and steps, same crowd', () => {
  const go = (seed) => {
    const { graph, env } = handWalk();
    const crowd = createCrowd(graph, { cap: 30, seed }), world = handWorld(env, { player: at(0, 0) });
    crowd.reset(world);
    run(crowd, world, 30);
    const n = crowd.count;
    return JSON.stringify([n, [...crowd.x.slice(0, n)], [...crowd.z.slice(0, n)], [...crowd.yaw.slice(0, n)], [...crowd.look.slice(0, 6 * n)], [...crowd.state.slice(0, n)]]);
  };
  assert.equal(go(5), go(5));
  assert.notEqual(go(5), go(6));
});

test('60 in a dense place, none in woods', () => {
  const graph = denseWalk(), env = handEnv();
  const crowd = createCrowd(graph, { cap: 60, seed: 2 });
  crowd.reset(handWorld(env, { player: at(0, 0) }));
  assert.equal(crowd.target, 60);
  assert.equal(crowd.count, 60);
  for (let i = 0; i < 60; i++) {
    assert.equal(crowd.fade[i], 1);
    assert.ok(crowd.height[i] >= 1.55 - 1e-6 && crowd.height[i] <= 1.92 + 1e-6);
    assert.ok(crowd.width[i] >= 0.88 - 1e-6 && crowd.width[i] <= 1.15 + 1e-6);
  }
  // about one in three is in a pair: beside one another
  let paired = 0;
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) if (i !== j && Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]) < 1.2) { paired++; break; }
  assert.ok(paired >= 8 && paired <= 36, `${paired} beside another`);

  const hand = handWalk(), woods = createCrowd(hand.graph, { cap: 60, seed: 2 }), far = handWorld(hand.env, { player: at(0, 300) });
  woods.reset(far);
  run(woods, far, 5);
  assert.deepEqual([woods.target, woods.count], [0, 0]);
});

test('placed and removed only out of sight or at a door', () => {
  const { graph, env } = handWalk();
  const crowd = createCrowd(graph, { cap: 30, seed: 3 });
  // you walk east along the north sidewalk, looking east
  const player = you(-90, -6, { vx: 1.4 }), view = { x: -90, z: -6, dx: 1, dz: 0, cosHalf: 0.64 };
  const world = handWorld(env, { player, view });
  crowd.reset(world);
  const wide = Math.acos(view.cosHalf) + (15 * Math.PI) / 180;
  const doorEnd = (x, z) => Math.hypot(x + 30, z + 30) < 1.6; // the door spur's end
  const inSight = (x, z) => {
    const d = Math.min(Math.hypot(x - view.x, z - view.z), Math.hypot(x - player.x, z - player.z));
    const angle = Math.acos(((x - view.x) * view.dx + (z - view.z) * view.dz) / (Math.hypot(x - view.x, z - view.z) || 1));
    const hidden = d > 25.2 && segmentHit(view.x, view.z, x, z, env.walls()) !== null;
    return !(d > 99.8 || (d > 40 && angle > wide) || hidden);
  };
  // walkers are told apart by their height and width, which never change
  const key = (i) => `${crowd.height[i]}:${crowd.width[i]}`;
  let before = new Map();
  for (let i = 0; i < crowd.count; i++) before.set(key(i), [crowd.x[i], crowd.z[i], crowd.fade[i]]);
  let came = 0, went = 0;
  run(crowd, world, 150, () => {
    player.x += 1.4 * DT;
    view.x = player.x;
    const now = new Map();
    for (let i = 0; i < crowd.count; i++) now.set(key(i), [crowd.x[i], crowd.z[i], crowd.fade[i]]);
    for (const [k, [x, z, fade]] of now) {
      if (before.has(k)) {
        assert.ok(Math.abs(fade - before.get(k)[2]) <= DT + 1e-4, 'fades over a second');
        continue;
      }
      came++;
      assert.ok(fade <= DT + 1e-4, `comes in faded out: ${fade}`);
      assert.ok(Math.hypot(x - player.x, z - player.z) >= 8 - 0.1, 'never within 8 m of you');
      assert.ok(!inSight(x, z) || doorEnd(x, z), `appeared in sight at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    for (const [k, [x, z, fade]] of before) {
      if (now.has(k)) continue;
      went++;
      const gone = Math.hypot(x - player.x, z - player.z) > PEOPLE.gone - 0.2;
      assert.ok(gone || fade <= 2 * DT, `vanished while drawn at ${x.toFixed(1)}, ${z.toFixed(1)}, fade ${fade}`);
    }
    before = now;
  });
  assert.ok(came > 0 && went > 0, `${came} came, ${went} went`);
});

test('they keep right and pass', () => {
  const graph = walkGraphOf([{ pts: [[-40, 0], [40, 0]], w: 3 }]);
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0) });
  const east = crowd.put({ edge: 0, s: 30, dir: 1 }), west = crowd.put({ edge: 0, s: 30, dir: -1 });
  let closest = Infinity;
  run(crowd, world, 20, () => {
    closest = Math.min(closest, Math.hypot(crowd.x[east] - crowd.x[west], crowd.z[east] - crowd.z[west]));
    assert.ok(crowd.z[east] > 0.3, 'going east, right is south');
    assert.ok(crowd.z[west] < -0.3, 'going west, right is north');
  });
  assert.ok(closest > 0.55, `${closest}`);
  assert.ok(crowd.x[east] > 10 && crowd.x[west] < -10);
});

test('a faster walker passes on the left', () => {
  const graph = walkGraphOf([{ pts: [[-40, 0], [40, 0]], w: 3 }]);
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0) });
  const slow = crowd.put({ edge: 0, s: 14, dir: 1, speed: 1 }), fast = crowd.put({ edge: 0, s: 10, dir: 1, speed: 1.7 });
  let least = Infinity;
  run(crowd, world, 25, () => {
    if (Math.abs(crowd.x[fast] - crowd.x[slow]) < 0.3) least = Math.min(least, crowd.z[slow] - crowd.z[fast]);
  });
  assert.ok(least >= 0.5 && least < Infinity, `passed ${least} to the left`);
  assert.ok(crowd.x[fast] > crowd.x[slow] + 3);
});

test('two head-on on a narrow path do not jam', () => {
  const graph = walkGraphOf([{ pts: [[-20, 0], [20, 0]], w: 1 }]);
  for (const env of [handEnv(), handEnv({ walls: [-20, 0.6, 20, 0.6, -20, -0.6, 20, -0.6] })]) {
    const { crowd, world } = scripted(graph, env, { player: at(0, 0) });
    const a = crowd.put({ edge: 0, s: 10, dir: 1 }), b = crowd.put({ edge: 0, s: 10, dir: -1 });
    let halted = 0, longest = 0;
    const walled = env.walls().at(0).length > 0;
    run(crowd, world, 30, () => {
      halted = crowd.v[a] < 0.2 && crowd.v[b] < 0.2 ? halted + DT : 0;
      longest = Math.max(longest, halted);
    });
    // with room beside the path they pass; between two walls they turn back after 8 s
    assert.ok(longest < (walled ? 12 : 1), `stood ${longest} s`);
    assert.ok(Math.hypot(crowd.x[a] - crowd.x[b], crowd.z[a] - crowd.z[b]) > 5, 'gone their ways');
  }
});

test('you stand mid-path on a 3 m walk and are passed', () => {
  const graph = walkGraphOf([{ pts: [[-40, 0], [40, 0]], w: 3 }]);
  const { crowd, world } = scripted(graph, handEnv(), { player: you(0, 0) });
  const a = crowd.put({ edge: 0, s: 30, dir: 1 }), b = crowd.put({ edge: 0, s: 25, dir: -1 });
  const least = [Infinity, Infinity];
  run(crowd, world, 30, () => {
    for (const [k, i] of [a, b].entries()) least[k] = Math.min(least[k], Math.hypot(crowd.x[i], crowd.z[i]));
  });
  assert.ok(crowd.x[a] > 5 && crowd.x[b] < -5, `passed: ${crowd.x[a]}, ${crowd.x[b]}`);
  for (const d of least) assert.ok(d >= 0.65, `came within ${d}`);
  assert.ok(Math.abs(Math.abs(crowd.z[a]) - 0.45) < 0.05, 'and come back to the right');
});

test('where you cannot be passed they stop short, wait and turn round', () => {
  const graph = walkGraphOf([{ pts: [[-40, 0], [40, 0]], w: 1 }]);
  const env = handEnv({ walls: [-40, 0.6, 40, 0.6, -40, -0.6, 40, -0.6] });
  const { crowd, world } = scripted(graph, env, { player: you(0, 0) });
  const a = crowd.put({ edge: 0, s: 30, dir: 1 });
  let nearest = -Infinity, waited = 0;
  run(crowd, world, 25, () => {
    nearest = Math.max(nearest, crowd.x[a]);
    if (crowd.v[a] < 0.05) waited += DT;
  });
  assert.ok(nearest < -0.75 && nearest > -1.1, `stopped at ${nearest}`);
  assert.ok(waited > 1.5 && waited < 3.5, `waited ${waited}`);
  assert.ok(crowd.x[a] < -10, 'and went back');
});

test('a car creeping up a walk is made way for where there is room', () => {
  const graph = walkGraphOf([{ pts: [[-50, 0], [50, 0]], w: 6 }]);
  const car = handCar(-12, 0.6, Math.PI / 2, 1, { width: 0.8, length: 2 });
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0), cars: [car] });
  const a = crowd.put({ edge: 0, s: 50, dir: -1, speed: 1 }); // walking west, straight at it
  let passed = false;
  // the car moves as drive.js will: never on into a walker
  const drive = (c, o) => { c.x += c.u * DT; if (o.nearCar(c)) c.x -= c.u * DT; };
  run(crowd, world, 14, () => {
    drive(car, crowd);
    assert.ok(!inCar(car, crowd.x[a], crowd.z[a], PEOPLE.carGap));
    if (crowd.x[a] < car.x - 2) passed = true;
  });
  assert.ok(passed, `the walker went by it: walker ${crowd.x[a]}, car ${car.x}`);

  // no room between walls: the walker turns and walks on ahead of it
  const tight = walkGraphOf([{ pts: [[-50, 0], [50, 0]], w: 1 }]);
  const truck = handCar(-12, 0, Math.PI / 2, 1);
  const t = scripted(tight, handEnv({ walls: [-60, 0.6, 60, 0.6, -60, -0.6, 60, -0.6] }), { player: at(0, 0), cars: [truck] });
  const b = t.crowd.put({ edge: 0, s: 50, dir: -1, speed: 1.4 });
  run(t.crowd, t.world, 14, () => {
    drive(truck, t.crowd);
    assert.ok(!inCar(truck, t.crowd.x[b], t.crowd.z[b], PEOPLE.carGap));
  });
  assert.ok(t.crowd.x[b] > truck.x + 3 && Math.sin(t.crowd.yaw[b]) > 0.9, `ahead of it and going its way: ${t.crowd.x[b]}`);
});

test('never moves into a car\'s rectangle, and stops short of one parked across a walk', () => {
  const graph = walkGraphOf([{ pts: [[-30, 0], [30, 0]], w: 2 }]);
  // a car across the walk, wider than anyone can get round
  const car = handCar(0, 0, 0, 0);
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0), cars: [car] });
  const a = crowd.put({ edge: 0, s: 20, dir: 1 });
  let nearest = -Infinity;
  run(crowd, world, 20, () => {
    assert.ok(!inCar(car, crowd.x[a], crowd.z[a], PEOPLE.carGap));
    assert.equal(crowd.nearCar(car), false);
    nearest = Math.max(nearest, crowd.x[a]);
  });
  assert.ok(nearest < -1.3 && nearest > -2.5, `came to ${nearest}`);
  assert.ok(crowd.x[a] < -8, 'turned round');

  // whatever is thrown at a crowd: cars put down all over it and driven, between steps only where nobody is
  const dense = denseWalk(), env = handEnv();
  const c = createCrowd(dense, { cap: 60, seed: 9 });
  const cars = Array.from({ length: 24 }, (_, k) => handCar(-70 + 28 * (k % 6), -70 + 40 * Math.floor(k / 6), (k * Math.PI) / 5, k % 3 ? 6 : 0));
  const w = handWorld(env, { player: at(0, 0), cars });
  c.reset(w);
  let checked = 0;
  run(c, w, 90, () => {
    for (const car of cars) {
      if (!car.u) continue;
      const bx = car.x, bz = car.z;
      car.x += Math.sin(car.yaw) * car.u * DT;
      car.z -= Math.cos(car.yaw) * car.u * DT;
      if (Math.abs(car.x) > 90 || Math.abs(car.z) > 90) car.yaw += Math.PI;
      // what drive.js does: a substep that would reach a walker is dropped
      if (c.nearCar(car)) { car.x = bx; car.z = bz; car.yaw += 0.02; if (c.nearCar(car)) car.yaw -= 0.02; }
    }
    for (const car of cars) {
      for (let i = 0; i < c.count; i++) {
        if (Math.abs(c.x[i] - car.x) > 5 || Math.abs(c.z[i] - car.z) > 5) continue;
        checked++;
        assert.ok(!inCar(car, c.x[i], c.z[i], PEOPLE.carGap), `walker ${i} inside a car`);
      }
    }
  });
  assert.ok(checked > 1000, `${checked}`);
});

test('one walking away from a standing car goes on, however close', () => {
  const graph = walkGraphOf([{ pts: [[-30, 0], [30, 0]], w: 1 }]);
  // a car along the walk, 2 cm clear of where one passing beside it is held off, and no room to step aside
  const car = handCar(0, -1.47, Math.PI / 2, 0);
  const { crowd, world } = scripted(graph, handEnv({ walls: [-60, 0.25, 60, 0.25, -60, -0.25, 60, -0.25] }), { player: at(0, 0), cars: [car] });
  const a = crowd.put({ edge: 0, s: 30.5, dir: 1 }); // the car's middle just behind
  run(crowd, world, 6);
  assert.ok(crowd.x[a] > 4, `at ${crowd.x[a]}`);
});

test('nearCar reads the car\'s own size and height', () => {
  const graph = walkGraphOf([{ pts: [[-10, 0], [10, 0]], w: 1 }]);
  const { crowd } = scripted(graph, handEnv(), { player: at(0, 0) });
  crowd.put({ edge: 0, s: 10 });
  assert.equal(crowd.nearCar({ x: 3.0, y: 0, z: 0, yaw: Math.PI / 2 }), true, 'a pickup where nothing says');
  assert.equal(crowd.nearCar({ x: 3.2, y: 0, z: 0, yaw: Math.PI / 2 }), false);
  assert.equal(crowd.nearCar({ x: 3.0, y: 0, z: 0, yaw: Math.PI / 2, length: 3, width: 2 }), false);
  assert.equal(crowd.nearCar({ x: 0, y: 2.5, z: 0, yaw: 0 }), false, 'on a deck over them');
  assert.equal(crowd.nearCar({ x: 0, y: 9, gy: 0, z: 0, yaw: 0 }), true, 'gy first');
});

// The crossing of street A: the walk from (0, -6) to (0, -4), then the crossing to (0, 4).
function atKerb(cars, n = 1, more) {
  const { graph, env } = handWalk();
  const s = scripted(graph, env, { player: at(0, 0), cars, ...more });
  const link = edgeOf(graph, 0, -6, 0, -4), over = edgeOf(graph, 0, -4, 0, 4);
  const walk = edgeOf(graph, -30, -6, 0, -6), who = [];
  for (let k = 0; k < n; k++) who.push(s.crowd.put({ ...walk, s: 28 - 1.5 * k, speed: 1.3, next: link.edge }));
  return { ...s, graph, link, over, who };
}

test('waits at a kerb for a car, crosses when clear, never stands on it', () => {
  const car = handCar(-60, 0, Math.PI / 2, 8);
  const { crowd, world, over, who: [a] } = atKerb([car]);
  let waited = 0, across = false;
  run(crowd, world, 25, () => {
    car.x += car.u * DT;
    const onRoad = Math.abs(crowd.z[a]) < 3.99 && Math.abs(crowd.x[a]) < 2;
    if (crowd.state[a] === STATE.wait) {
      waited += DT;
      assert.ok(crowd.z[a] <= -4.3, `waits short of the kerb: ${crowd.z[a]}`);
      assert.equal(crowd.cross[a], over.edge);
    }
    if (onRoad) {
      assert.ok(crowd.v[a] > 0.5, `stood on the carriageway at ${crowd.z[a]}: ${crowd.v[a]}`);
      assert.ok(car.x > 2, 'only once the car is by');
      assert.equal(crowd.state[a], STATE.cross);
    }
    if (crowd.z[a] > 4) across = true;
  });
  assert.ok(waited > 3, `waited ${waited}`);
  assert.ok(across);
  // a stopped car short of the crossing is clear, one standing on it is not
  for (const [x, goes] of [[-6, true], [0, false]]) {
    const parked = handCar(x, 0, Math.PI / 2, 0);
    const p = atKerb([parked]);
    run(p.crowd, p.world, 6);
    assert.equal(p.crowd.z[p.who[0]] > -3, goes, `standing car at ${x}: walker at ${p.crowd.z[p.who[0]]}`);
  }
});

test('nobody sets off in front of a car whose way turns onto their crossing', () => {
  // heading south past the end of the street, then round onto it and over the crossing
  const way = [-10, -11, -10, -6, -8, -2, -4, 0, 0, 0, 6, 0];
  for (const [extra, goes] of [[{}, true], [{ way, wayN: way.length / 2 }, false]]) {
    const p = atKerb([{ ...handCar(-10, -14, Math.PI, 6), ...extra }]);
    run(p.crowd, p.world, 8);
    assert.equal(p.crowd.z[p.who[0]] > -3.9, goes, `walker at ${p.crowd.z[p.who[0]]}`);
  }
});

test('gives up after 20 s, never more than 3 at a kerb', () => {
  const car = handCar(0, 0, Math.PI / 2, 0);
  const { crowd, world, who } = atKerb([car], 5);
  let most = 0, longest = 0;
  const left = new Set();
  run(crowd, world, 40, () => {
    let n = 0;
    for (const i of who) {
      if (crowd.state[i] === STATE.wait) { n++; longest = Math.max(longest, crowd.wait[i]); }
      if (crowd.z[i] < -5.5) left.add(i);
    }
    most = Math.max(most, n);
  });
  assert.equal(most, 3);
  assert.ok(longest > 19.5 && longest <= 20.1, `waited ${longest}`);
  assert.equal(left.size, 5, 'all of them went back');
});

test('`waiting` lists who is at a kerb, and for how long', () => {
  const { crowd, world, who } = atKerb([handCar(0, 0, Math.PI / 2, 0)], 2);
  const out = [];
  assert.equal(crowd.waiting(out), 0);
  run(crowd, world, 8);
  assert.equal(crowd.waiting(out), 2);
  for (let k = 0; k < 2; k++) {
    const [ax, az, bx, bz, y, seconds] = out.slice(6 * k, 6 * k + 6);
    assert.deepEqual([ax, az, bx, bz, y], [0, -4, 0, 4, 0]);
    assert.ok(seconds > 3 && seconds < 8, `${seconds}`);
  }
  const apart = Math.abs(crowd.x[who[0]] - crowd.x[who[1]]);
  assert.ok(apart > 0.45, `side by side: ${apart}`);
});

test('a walker on a deck is no circle under it', () => {
  const { graph, env } = handWalk();
  const { crowd } = scripted(graph, env, { player: at(0, 0) });
  const deck = edgeOf(graph, -80, -12, -80, 12);
  crowd.put({ ...deck, s: 12 });
  assert.deepEqual([...crowd.circles(-80, 0, 0)], []);
  const up = [...crowd.circles(-80, 0, 5)];
  assert.equal(up.length, 3);
  assert.ok(Math.abs(up[0] + 80) < 0.6 && up[2] === PEOPLE.body);
  assert.deepEqual([...crowd.circles(-70, 0, 5)], [], 'only those within 6 m');
});

test('a walled edge is closed, a tight side has no offset', () => {
  const { graph, env } = handWalk();
  const { crowd } = scripted(graph, env, { player: at(0, 0) });
  const of = (ax, az, bx, bz) => crowd.edgeAt(edgeOf(graph, ax, az, bx, bz).edge);
  assert.equal(of(-30, 6, -30, 30).closed, true, 'a wall across it');
  assert.equal(of(-30, -6, -30, -30).closed, false, 'a door spur ends on its wall');
  const tight = of(-60, 6, -30, 6); // a wall 0.7 m to the right of the way east
  assert.equal(tight.closed, false);
  assert.ok(Math.abs(tight.aside[0] - 0.45) < 0.01 && tight.aside[1] > 1.19, `${tight.aside}`);
  const trunk = of(-30, 6, 0, 6);
  assert.ok(Math.abs(trunk.keep[0] - 0.25) < 0.01 && trunk.keep[1] === 0.45, `a trunk on the right: ${trunk.keep}`);
  assert.deepEqual(of(-60, 6, -60, 40).keep, [0, 0], 'a narrow path');
  const road = of(0, -6, 54, -6); // a sidewalk 2 m from the carriageway, on the left of the way east seen south of it
  assert.ok(road.aside[1] === 1.2 && road.aside[0] < 1.99, `${road.aside}`);
  const plain = of(30, 6, 50, 6);
  assert.ok(plain.keep[0] <= 0.2 && Math.abs(plain.aside[0] - 0.75) < 0.01, `${plain.keep} ${plain.aside}`);
  // nobody is let onto a closed edge
  const link = edgeOf(graph, -60, 6, -30, 6);
  const i = crowd.put({ ...link, s: 25 }), world = handWorld(env, { player: at(0, 0) });
  run(crowd, world, 30, () => assert.ok(crowd.z[i] < 8, `walked into the walled path at ${crowd.z[i]}`));
});

test('offsets are cut back from a carriageway', () => {
  const graph = walkGraphOf([{ pts: [[-20, 4.6], [20, 4.6]], w: 2 }]);
  const { crowd } = scripted(graph, handEnv({ roads: [[-100, -4, 100, 4]] }), { player: at(0, 0) });
  const { keep, aside } = crowd.edgeAt(0); // heading east the road is on the left, north
  assert.ok(aside[1] <= 0.6 && aside[1] >= 0.4 && aside[0] === 1.2, `${aside}`);
  assert.ok(keep[1] <= aside[1]);
});

test('nobody stands on NOSTAND or a landmark ring', () => {
  const { graph, env } = handWalk();
  const ring = [-100, -10, 0, -10, 0, -2, -100, -2]; // over the west end of the north sidewalk
  const where = { ...env, surfaces: () => [{ ring }] };
  const crowd = createCrowd(graph, { cap: 40, seed: 4 }), world = handWorld(where, { player: at(0, 0) });
  let stood = 0;
  for (let k = 0; k < 4; k++) {
    crowd.reset(world);
    run(crowd, world, 60, () => {
      let n = 0;
      for (let i = 0; i < crowd.count; i++) {
        if (crowd.state[i] !== STATE.stand) continue;
        n++;
        const e = graph.edges[crowd.edge[i]];
        assert.equal(e.flags & (F.NOSTAND | F.CROSSING | F.STEPS), 0, `stands on flags ${e.flags}`);
        if (crowd.v[i] < 0.01) assert.ok(!(crowd.x[i] < 0 && crowd.z[i] > -10 && crowd.z[i] < -2), `stands on the ring at ${crowd.x[i]}, ${crowd.z[i]}`);
      }
      stood = Math.max(stood, n);
      assert.ok(n <= Math.max(1, Math.ceil(0.08 * crowd.count)), `${n} of ${crowd.count} stand`);
    });
  }
  assert.ok(stood > 0, 'somebody stands somewhere');
});

test('on a NOSTAND walk, wide as it may be, nobody stops to stand or waits at its kerb', () => {
  const graph = walkGraphOf([
    { pts: [[-90, 0], [0, 0]], w: 3, flags: F.NOSTAND },
    { pts: [[0, 0], [8, 0]], w: 3, flags: F.CROSSING },
  ]);
  const env = handEnv({ roads: [[0.05, -100, 7.95, 100]] });
  const crowd = createCrowd(graph, { cap: 100, seed: 3 }), world = handWorld(env, { player: at(0, 0), cars: [handCar(4, 0, 0, 0)] });
  let standing = 0, waiting = 0;
  for (let k = 0; k < 4; k++) {
    crowd.reset(world);
    const slow = new Map();
    run(crowd, world, 60, () => {
      for (let i = 0; i < crowd.count; i++) {
        const key = crowd.height[i] * 1000 + crowd.width[i];
        const s = crowd.v[i] < 0.5 ? (slow.get(key) ?? 0) + DT : 0;
        slow.set(key, s);
        assert.ok(s <= 1 + 1e-6, `${s} s slow at ${crowd.x[i]}, ${crowd.z[i]}`);
        if (crowd.state[i] === STATE.stand) standing++;
        if (crowd.state[i] === STATE.wait) waiting++;
      }
    });
    assert.ok(crowd.count > 5);
  }
  assert.deepEqual([standing, waiting], [0, 0]);
});

test('600 s with you standing on a NOSTAND edge: nobody under 0.5 m/s there for more than 1 s', () => {
  const { graph, env } = handWalk();
  // on the narrow path beside the plain square, where nobody can get by
  const spot = you(40, 8.5);
  const crowd = createCrowd(graph, { cap: 30, seed: 7 }), world = handWorld(env, { player: spot });
  crowd.reset(world);
  const slow = new Map();
  let longest = 0, seen = 0, where = '';
  run(crowd, world, 600, () => {
    for (let i = 0; i < crowd.count; i++) {
      const key = crowd.height[i] * 1000 + crowd.width[i];
      const flags = graph.edges[crowd.edge[i]].flags;
      if (flags & F.NOSTAND) seen++;
      const s = flags & F.NOSTAND && crowd.v[i] < 0.5 ? (slow.get(key) ?? 0) + DT : 0;
      slow.set(key, s);
      if (s > longest) { longest = s; where = `${crowd.x[i].toFixed(1)}, ${crowd.z[i].toFixed(1)}, state ${crowd.state[i]}`; }
    }
  });
  assert.ok(seen > 1000, `${seen} steps on such edges`);
  assert.ok(longest <= 1 + 1e-6, `${longest} s slow at ${where}`);
});

// Nobody off their edge by more than what it allows.
function offEdge(crowd, graph, before) {
  for (let i = 0; i < crowd.count; i++) {
    const key = crowd.height[i] * 1000 + crowd.width[i], id = crowd.edge[i];
    let seen = before.get(key);
    if (!seen) before.set(key, (seen = [id, id]));
    if (seen[1] !== id) { seen[0] = seen[1]; seen[1] = id; }
    let fine = false;
    for (const e of seen) {
      const lim = crowd.edgeAt(e).aside;
      if (gapTo(graph.edges[e].pts, crowd.x[i], crowd.z[i]) <= Math.max(lim[0], lim[1]) + 0.02) fine = true;
    }
    assert.ok(fine, `walker off edge ${id} by ${gapTo(graph.edges[id].pts, crowd.x[i], crowd.z[i])} at ${crowd.x[i]}, ${crowd.z[i]}`);
  }
}

test('600 s run: nobody off an edge by more than its aside limit', () => {
  const { graph, env } = handWalk();
  const car = handCar(-60, 0, Math.PI / 2, 5);
  const crowd = createCrowd(graph, { cap: 40, seed: 8 }), world = handWorld(env, { player: you(12, 6), cars: [car] });
  crowd.reset(world);
  const before = new Map(), last = new Map();
  run(crowd, world, 600, (t) => {
    car.x += car.u * DT;
    if (Math.abs(car.x) > 90) { car.u = -car.u; car.x += car.u * DT; }
    offEdge(crowd, graph, before);
    for (let i = 0; i < crowd.count; i++) {
      const key = crowd.height[i] * 1000 + crowd.width[i], was = last.get(key);
      // no jumps: from one step to the next nobody moves more than they could
      if (was && was[2] > t - 1.5 * DT) assert.ok(Math.hypot(crowd.x[i] - was[0], crowd.z[i] - was[1]) < 0.2, `jumped at ${crowd.x[i]}, ${crowd.z[i]}`);
      last.set(key, [crowd.x[i], crowd.z[i], t]);
    }
  });
});

test('a tile that leaves takes its people, and no one enters it', () => {
  const graph = walkGraphOf([{ pts: [[-60, 0], [0, 0]], w: 2 }, { pts: [[0, 0], [60, 0]], w: 2 }]);
  let edge = 100;
  const env = { ...handEnv(), ready: (x) => x <= edge };
  const crowd = createCrowd(graph, { cap: 20, seed: 1 }), world = handWorld(env, { player: at(0, 0) });
  crowd.reset(world);
  run(crowd, world, 5);
  edge = 0.5;
  run(crowd, world, 1, (t) => {
    if (t > 0.6) for (let i = 0; i < crowd.count; i++) assert.ok(crowd.x[i] <= 1, `still at ${crowd.x[i]}`);
  });
  run(crowd, world, 60, () => { for (let i = 0; i < crowd.count; i++) assert.ok(crowd.x[i] <= 1.5, `went to ${crowd.x[i]}`); });
  assert.ok(crowd.count > 0);
});

test('the step is fixed, and at most 0.25 s of a frame is made up', () => {
  const graph = walkGraphOf([{ pts: [[-90, 0], [0, 0]], w: 3 }]);
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0) });
  const a = crowd.put({ edge: 0, s: 1, speed: 1.5 });
  const x0 = crowd.x[a];
  crowd.step(10, world);
  assert.ok(Math.abs(crowd.x[a] - x0 - 1.5 * 7 * DT) < 1e-3, `${crowd.x[a] - x0}`);
  assert.ok(crowd.alpha >= 0 && crowd.alpha < 1);
  const phase = crowd.phase[a], px = crowd.x[a];
  crowd.step(DT, world);
  const d = crowd.x[a] - px;
  assert.ok(Math.abs(crowd.px[a] - px) < 1e-6);
  assert.ok(Math.abs(((crowd.phase[a] - phase + 1) % 1) - d / (0.8 * crowd.height[a])) < 1e-5, 'phase goes by distance');
});

test('far from the middle of the town, where places are kept less finely, a step puts nobody in a car', () => {
  const X = 1800, Z = -900;
  const graph = walkGraphOf([{ pts: [[X - 20, Z], [X + 20, Z]], w: 1 }]);
  let held = 0;
  for (let k = 0; k < 400; k++) {
    // said to be moving away, so only its rectangle holds the walker behind it
    const car = handCar(X + k * 0.000137, Z, Math.PI / 2, 1);
    const { crowd, world } = scripted(graph, handEnv(), { player: at(X, Z), cars: [car] });
    const a = crowd.put({ edge: 0, s: 16.4, dir: 1 });
    run(crowd, world, 1.5, () => assert.equal(crowd.nearCar(car), false, `car ${k}, walker at ${crowd.x[a]}`));
    if (car.x - crowd.x[a] < 3.2) held++;
  }
  assert.ok(held > 300, `${held} came up to the car`);
});

// walls 0.35 m either side of a path along x: no room to go round anyone
const lane = () => handEnv({ walls: [-60, 0.35, 60, 0.35, -60, -0.35, 60, -0.35] });
const straight = (w = 2, more) => walkGraphOf([{ pts: [[-40, 0], [40, 0]], w, ...more }]);

test('a pace is gathered at 1 m/s2 at most, and a body turns at 150 degrees a second at most', () => {
  const { crowd, world } = scripted(straight(), handEnv(), { player: at(0, 0) });
  const a = crowd.put({ edge: 0, s: 76, dir: 1, speed: 1.4, stand: 2 }); // 4 m short of a dead end
  let v = 0, was = crowd.x[a], face = crowd.yaw[a], turned = 0;
  run(crowd, world, 12, () => {
    const pace = Math.abs(crowd.x[a] - was) / DT; // along the walk; the side offset has its own
    // it stands for the step it turns in, and sets off from 0.15 m/s
    assert.ok(pace - v <= (v ? DT : 0.15 + DT) + 2e-3 && v - pace <= 0.2, `from ${v} to ${pace} m/s`);
    v = pace; was = crowd.x[a];
    const by = Math.abs(Math.atan2(Math.sin(crowd.yaw[a] - face), Math.cos(crowd.yaw[a] - face)));
    assert.ok(by <= (150 * Math.PI / 180) * DT + 1e-4, `turned ${by} rad in a step`);
    turned += by; face = crowd.yaw[a];
  });
  assert.ok(turned > 3, 'and did turn round');
});

test('paces differ, from 1.0 to 1.7 m/s about 1.35', () => {
  const graph = walkGraphOf(Array.from({ length: 12 }, (_, k) => ({ pts: [[-40, 4 * k], [40, 4 * k]], w: 2 })));
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0) });
  for (let k = 0; k < 12; k++) crowd.put({ edge: k, s: 10, dir: 1 });
  run(crowd, world, 4);
  const v = [...crowd.v.slice(0, 12)], mean = v.reduce((a, b) => a + b) / 12, sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / 12);
  assert.ok(v.every((s) => s > 0.99 && s < 1.71), `${v}`);
  assert.ok(mean > 1.2 && mean < 1.5 && sd > 0.05, `mean ${mean}, sd ${sd}`);
});

test('a crossing is walked at 1.5 m/s at least, and one held up on it for a second goes back', () => {
  const slow = atKerb([]); // whose walker goes at 1.3 m/s
  let least = Infinity;
  run(slow.crowd, slow.world, 14, () => { const z = slow.crowd.z[slow.who[0]]; if (z > -2 && z < 3) least = Math.min(least, slow.crowd.v[slow.who[0]]); });
  assert.ok(least > 1.45 && least < Infinity, `${least} m/s on the crossing`);

  const held = atKerb([]), [a] = held.who;
  let since = 0, back = -1;
  run(held.crowd, held.world, 16, () => {
    // once they are on it, something across their way that they cannot judge: it is said to be moving
    if (!held.world.cars.length && held.crowd.z[a] > -3) held.world.cars.push(handCar(0, 1, Math.PI / 2, 1));
    if (held.world.cars.length && held.crowd.v[a] < 0.2) since += DT;
    if (back < 0 && held.crowd.state[a] === STATE.back) back = since;
  });
  assert.ok(back > 0.9 && back < 2, `turned after ${back} s`);
  assert.ok(held.crowd.z[a] < -4, `and off it: ${held.crowd.z[a]}`);
});

test('one held up for 8 s turns round', () => {
  const car = handCar(0, 0, Math.PI / 2, 1); // said to be moving away, and going nowhere
  const { crowd, world } = scripted(straight(1), handEnv(), { player: at(0, 0), cars: [car] });
  const a = crowd.put({ edge: 0, s: 33, dir: 1 });
  let back = -1;
  run(crowd, world, 20, (t) => { if (back < 0 && Math.sin(crowd.yaw[a]) < -0.9) back = t; });
  assert.ok(back > 8 && back < 15, `turned at ${back} s`);
  assert.ok(crowd.x[a] < -10);
});

test('two held up face to face for a second brush past', () => {
  const { crowd, world } = scripted(straight(1), lane(), { player: at(0, 0) });
  const a = crowd.put({ edge: 0, s: 36, dir: 1 }), b = crowd.put({ edge: 0, s: 36, dir: -1 });
  let early = Infinity, t0 = -1, halted = 0;
  run(crowd, world, 14, (t) => {
    const d = Math.hypot(crowd.x[a] - crowd.x[b], crowd.z[a] - crowd.z[b]);
    if (t0 < 0 && d < 0.6) t0 = t;
    if (t0 >= 0 && t < t0 + 0.8) early = Math.min(early, d);
    if (crowd.v[a] < 0.2 && crowd.v[b] < 0.2) halted += DT;
  });
  assert.ok(early >= 0.49, `${early} at first`);
  assert.ok(halted < 1.5, `${halted} s face to face`);
  assert.ok(crowd.x[a] > crowd.x[b], 'gone by');
});

test('one brushing past somebody face to face still keeps clear of everybody else', () => {
  const { crowd, world } = scripted(straight(1.2), lane(), { player: at(0, 0) });
  const a = crowd.put({ edge: 0, s: 36, dir: 1 });
  crowd.put({ edge: 0, s: 36, dir: -1 });
  run(crowd, world, 4.5); // the two are now held up face to face
  crowd.put({ edge: 0, s: crowd.x[a] + 40 + 0.5, dir: 1, stand: 12 }); // 0.5 m ahead of the first
  const close = new Map();
  let longest = 0;
  run(crowd, world, 4, () => {
    for (let i = 0; i < crowd.count; i++) for (let j = 0; j < i; j++) {
      const s = Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]) < 0.3 ? (close.get(i + ':' + j) ?? 0) + DT : 0;
      close.set(i + ':' + j, s);
      longest = Math.max(longest, s);
    }
  });
  assert.ok(longest <= 1, `${longest} s under 0.3 m`);
});

test('one brushing past the first of a file goes on past those behind', () => {
  let longest = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const crowd = createCrowd(straight(1), { cap: 12, seed, fill: false }), world = handWorld(lane(), { player: at(0, 0) });
    crowd.reset(world);
    const a = crowd.put({ edge: 0, s: 36, dir: 1 });
    const file = [0, 1, 2].map((k) => crowd.put({ edge: 0, s: 36 - 0.9 * k, dir: -1 })); // 0.9 m one behind another
    let halted = 0;
    run(crowd, world, 14, () => { if (crowd.v[a] < 0.2) halted += DT; });
    longest = Math.max(longest, halted);
    for (const k of file) assert.ok(crowd.x[a] > crowd.x[k] + 1, `by them all, seed ${seed}: ${crowd.x[a]}, ${crowd.x[k]}`);
  }
  assert.ok(longest < 3.2, `${longest} s halted`);
});

// A straight walk on the test ground, for the tests of walks by kept ground: flags and width as asked.
const kept = (flags, w = 1.8) => walkGraphOf([{ pts: [[-40, 0], [40, 0]], w, flags }]);

test('by kept ground, inside a ring too, nobody steps off the path for you', () => {
  for (const flags of [F.NOSTAND, F.NOSTAND | F.KEEP]) {
    for (const side of [-0.4, 0, 0.4]) {
      const { crowd, world } = scripted(kept(flags), handEnv(), { player: you(0, side) });
      assert.ok(Math.max(...crowd.edgeAt(0).aside) <= 1.8 / 2 - 0.25 + 1e-6);
      for (const dir of [1, -1]) crowd.put({ edge: 0, s: 34, dir });
      run(crowd, world, 20, () => {
        for (let i = 0; i < crowd.count; i++) assert.ok(Math.abs(crowd.z[i]) <= 0.9, `${crowd.z[i]} off the middle, you at ${side}`);
      });
    }
  }
});

test('by kept ground you stop nobody for long', () => {
  const { crowd, world } = scripted(kept(F.NOSTAND), handEnv(), { player: you(0, 30) });
  const a = crowd.put({ edge: 0, s: 34, dir: 1 });
  run(crowd, world, 3);
  let slow = 0, longest = 0;
  // you step in beside them: 0.55 m ahead of them and 0.2 m north of their middle
  world.player = you(crowd.x[a] + 0.55, crowd.z[a] - 0.2);
  run(crowd, world, 10, () => { slow = crowd.v[a] < 0.5 ? slow + DT : 0; longest = Math.max(longest, slow); });
  assert.ok(longest <= 1.2, `${longest} s`);
});

test('one slowing to stand is not carried on to stand on a NOSTAND walk', () => {
  // short pieces, by turns free and NOSTAND
  const lines = [];
  for (let z = 0; z < 24; z += 4) {
    for (let k = 0; k < 40; k++) lines.push({ pts: [[2 * k - 40, z], [2 * k - 38, z]], flags: k % 2 ? F.NOSTAND : 0 });
  }
  const graph = walkGraphOf(lines), world = handWorld(handEnv(), { player: at(0, 0) });
  const crowd = createCrowd(graph, { cap: 200, seed: 3 });
  crowd.reset(world);
  let wrong = 0, stood = 0;
  run(crowd, world, 600, () => {
    for (let i = 0; i < crowd.count; i++) {
      if (crowd.state[i] !== STATE.stand) continue;
      stood++;
      if (graph.edges[crowd.edge[i]].flags & F.NOSTAND) wrong++;
    }
  });
  assert.ok(stood > 1000 && wrong === 0, `${wrong} of ${stood}`);
});

test('by kept ground nobody walks on inside the one ahead', () => {
  const { crowd, world } = scripted(kept(F.NOSTAND), handEnv(), { player: at(0, 0) });
  // the second 0.05 m behind the first and no slower
  const a = crowd.put({ edge: 0, s: 20.05, dir: 1, speed: 1.3 }), b = crowd.put({ edge: 0, s: 20, dir: 1, speed: 1.3 });
  let close = 0;
  run(crowd, world, 10, () => { if (Math.hypot(crowd.x[a] - crowd.x[b], crowd.z[a] - crowd.z[b]) < 0.3) close += DT; });
  assert.ok(close <= 1, `${close} s under 0.3 m`);
});

test('by kept ground, pairs too never walk on as one', () => {
  const graph = walkGraphOf([-60, 0].map((x) => ({ pts: [[x, 0], [x + 60, 0]], w: 1.8, flags: F.NOSTAND })));
  let longest = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const crowd = createCrowd(graph, { cap: 40, seed }), world = handWorld(handEnv(), { player: at(0, 0) });
    crowd.reset(world);
    const close = new Map();
    run(crowd, world, 120, () => {
      for (let i = 0; i < crowd.count; i++) {
        for (let j = 0; j < i; j++) {
          // the same way, and one in the other
          const merged = Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]) < 0.3 && Math.cos(crowd.yaw[i] - crowd.yaw[j]) > 0.5;
          const key = crowd.height[i] + ':' + crowd.height[j], s = merged ? (close.get(key) ?? 0) + DT : 0;
          close.set(key, s);
          longest = Math.max(longest, s);
        }
      }
    });
  }
  assert.ok(longest <= 1.5, `${longest} s under 0.3 m`);
});

test('a pair waiting at a kerb stand apart', () => {
  const car = handCar(14, 0, Math.PI / 2, -5);
  const lines = [{ pts: [[0, -60], [0, -4]] }, { pts: [[0, -4], [0, 4]], flags: F.CROSSING, w: 3 }, { pts: [[0, 4], [0, 60]] }];
  const graph = walkGraphOf(lines);
  let least = Infinity, seen = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const crowd = createCrowd(graph, { cap: 30, seed }), world = handWorld(handEnv(), { player: at(0, 0), cars: [car] });
    crowd.reset(world);
    run(crowd, world, 40, () => {
      for (let i = 0; i < crowd.count; i++) for (let j = 0; j < i; j++) {
        if (crowd.state[i] !== STATE.wait || crowd.state[j] !== STATE.wait) continue;
        seen++;
        least = Math.min(least, Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]));
      }
    });
  }
  assert.ok(seen > 100 && least >= 0.45, `${least} m apart, ${seen}`);
});

test('a standing walker that a car sets walking is walking', () => {
  const car = handCar(10, 0, -Math.PI / 2, 3);
  const { crowd, world } = scripted(straight(1), lane(), { player: at(0, 0), cars: [car] });
  const a = crowd.put({ edge: 0, s: 40, dir: -1, stand: 30 });
  run(crowd, world, 2, () => { car.x += -car.u * DT; });
  assert.ok(crowd.state[a] === STATE.walk, `state ${crowd.state[a]}`);
});

test('nearCar from a pose counts only those the car comes nearer', () => {
  const { crowd } = scripted(straight(2), handEnv(), { player: at(0, 0) });
  crowd.put({ edge: 0, s: 40, dir: 1 });
  const car = (x) => ({ x, y: 0, z: 1.2, yaw: Math.PI / 2, length: 5, width: 2 });
  const x = crowd.x[0];
  assert.ok(crowd.nearCar(car(x - 2)));
  assert.ok(crowd.nearCar(car(x - 2), car(x - 8)), 'into one who was clear');
  assert.ok(!crowd.nearCar(car(x - 8), car(x - 2)), 'away');
  assert.ok(!crowd.nearCar(car(x - 2), car(x - 2)), 'standing still');
});

test('a move into you is not made, however late you are there', () => {
  const me = you(0, 0);
  const { crowd, world } = scripted(straight(1), lane(), { player: me });
  me.x = 20;
  const a = crowd.put({ edge: 0, s: 30, dir: 1, speed: 1.6 });
  run(crowd, world, 4);
  me.x = crowd.x[a] + 0.75; // too near to stop at 1 m/s2
  run(crowd, world, 3, () => assert.ok(Math.hypot(crowd.x[a] - me.x, crowd.z[a] - me.z) > 0.69, `${me.x - crowd.x[a]}`));
});

test('where one left by a door, the next may come out, in view or not', () => {
  // long walks in full view, where nobody can appear, and a door spur that the draw by length all but never takes
  const walks = Array.from({ length: 5 }, (_, k) => ({ pts: [[-40, 20 + 3 * k], [40, 20 + 3 * k]], w: 2 }));
  const graph = walkGraphOf([...walks, { pts: [[0, 0], [0, 12]], w: 2, flags: F.DOOR_A, weight: 1 }]);
  let there = false; // nothing is loaded at first, so that the crowd starts with only those put here
  const env = { ...handEnv(), ready: () => there }, world = handWorld(env, { player: at(0, 15), view: { x: 0, z: 15, dx: 0, dz: -1, cosHalf: 0.64 } });
  const crowd = createCrowd(graph, { cap: 40, seed: 5 });
  crowd.reset(world);
  there = true;
  const door = edgeOf(graph, 0, 0, 0, 12);
  for (let k = 0; k < 8; k++) crowd.put({ edge: door.edge, s: 1.2 + 1.3 * k, dir: -door.dir });
  const known = new Set();
  for (let i = 0; i < crowd.count; i++) known.add(crowd.height[i]);
  let out = 0;
  run(crowd, world, 40, () => {
    for (let i = 0; i < crowd.count; i++) {
      if (known.has(crowd.height[i])) continue;
      known.add(crowd.height[i]);
      if (crowd.z[i] < 1) out++;
    }
  });
  assert.ok(out >= 1, `${out} came out of the door`);
});

test('at a node the way straight on is preferred', () => {
  const graph = walkGraphOf([{ pts: [[-10, 0], [0, 0]] }, { pts: [[0, 0], [10, 0]] }, { pts: [[0, 0], [-8.7, 5]] }]);
  const env = handEnv(), world = handWorld(env, { player: at(0, 0) });
  let on = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const crowd = createCrowd(graph, { cap: 2, seed: seed * 7919, fill: false });
    crowd.reset(world);
    crowd.put({ edge: 0, s: 8.5, dir: 1, speed: 1.4 });
    run(crowd, world, 3);
    if (crowd.edge[0] === 1) on++;
  }
  assert.ok(on > 65 && on < 95, `${on} of 100 straight on`);
});

test('a trunk on the walk closes the edge', () => {
  const { crowd } = scripted(straight(), handEnv({ trunks: [5, 0.1, 0.2] }), { player: at(0, 0) });
  assert.equal(crowd.edgeAt(0).closed, true);
});

test('settled heights are the ground\'s within 1 m of the walk\'s own, and settled anew when the tile comes back', () => {
  let high = 0.6, there = true;
  const env = { ...handEnv(), ground: () => high, ready: () => there };
  const { crowd, world } = scripted(straight(), env, { player: at(0, 0) });
  const feet = () => crowd.y[crowd.put({ edge: 0, s: 40 })];
  assert.ok(Math.abs(feet() - 0.6) < 1e-6);
  there = false;
  run(crowd, world, 1);
  assert.equal(crowd.count, 0);
  there = true;
  high = 2; // too far from the walk: its own height
  assert.equal(feet(), 0);
});

test('nobody walks onto an edge whose ground is not loaded', () => {
  const graph = walkGraphOf([{ pts: [[-20, 0], [20, 0]] }, { pts: [[20, 0], [60, 0]] }]);
  const env = { ...handEnv(), ready: (x) => x < 40 };
  const { crowd, world } = scripted(graph, env, { player: at(0, 0) });
  const a = crowd.put({ edge: 0, s: 30, dir: 1 });
  run(crowd, world, 30, () => assert.ok(crowd.count === 1 && crowd.x[a] < 20.1, `${crowd.count}, ${crowd.x[a]}`));
});

test('out of a door and back into it, a walker stays on the line of the way at the wall', () => {
  // a door spur that meets its wall at a slant: the wall runs through the door end, 40 degrees off square, either way
  const graph = walkGraphOf([{ pts: [[0, 0], [20, 0]], w: 2, flags: F.DOOR_A }]);
  for (const k of [Math.tan((40 * Math.PI) / 180), -Math.tan((40 * Math.PI) / 180)]) {
    for (const dir of [1, -1]) {
      const { crowd, world } = scripted(graph, handEnv({ walls: [-3 * k, -3, 3 * k, 3] }), { player: at(0, 0) });
      crowd.put({ edge: 0, s: dir > 0 ? 0 : 17, dir });
      run(crowd, world, 5, () => {
        for (let i = 0; i < crowd.count; i++) assert.ok(crowd.x[i] - k * crowd.z[i] > -0.02, `through the wall at ${crowd.x[i]}, ${crowd.z[i]}`);
      });
    }
  }
});

// ---- Lights: world.signal(midX, midZ, dirX, dirZ) -> 'walk' | 'wait' | null, as crossings.js answers it.

test('at a signalled crossing they wait for walk, whatever the cars do, and neither give up nor ask for a car to stop', () => {
  const { crowd, world, who } = atKerb([], 2);
  let light = 'wait';
  world.signal = () => light;
  run(crowd, world, 45, () => { for (const i of who) assert.ok(crowd.z[i] < -4, `set off against the light: ${crowd.z[i]}`); });
  for (const i of who) {
    assert.equal(crowd.state[i], STATE.wait);
    assert.ok(crowd.wait[i] > 35, `waited ${crowd.wait[i]}`);
  }
  assert.equal(crowd.waiting([]), 0, 'no car is to stop for them as at a crossing without lights');
  // a car coming, still far enough to stop: at 'walk' they go
  world.cars.push(handCar(-60, 0, Math.PI / 2, 3));
  light = 'walk';
  run(crowd, world, 1);
  for (const i of who) assert.equal(crowd.state[i], STATE.cross);
});

test('where the signal says null, the cars are looked at as ever', () => {
  const car = handCar(0, 0, Math.PI / 2, 0);
  const { crowd, world, who } = atKerb([car]);
  world.signal = () => null;
  run(crowd, world, 8);
  assert.equal(crowd.state[who[0]], STATE.wait);
  assert.equal(crowd.waiting([]), 1);
});

test('the signal is asked with the middle and way of the whole crosswalk, from either side of its island', () => {
  // two halves over an island that has a walk along it
  const graph = walkGraphOf([
    { pts: [[0, -12], [0, -8]] }, { pts: [[0, -8], [0, 0]], flags: F.CROSSING }, { pts: [[0, 0], [0, 10]], flags: F.CROSSING },
    { pts: [[0, 10], [0, 14]] }, { pts: [[0, 0], [20, 0]] },
  ]);
  for (const [s, dir, e] of [[2, 1, 0], [2, -1, 3], [15, -1, 4]]) {
    const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 0) });
    const asked = new Set();
    world.signal = (x, z, dx, dz) => { asked.add([x, z, Math.abs(dx), Math.abs(dz)].map((v) => +v.toFixed(1)).join()); return 'wait'; };
    crowd.put({ edge: e, s, dir, next: e === 0 ? 1 : 2 });
    run(crowd, world, 4);
    assert.deepEqual([...asked], ['0,1,0,18'], `from edge ${e}`);
  }
});

test('nobody sets off on, or waits at, a crosswalk the lights never give', () => {
  const graph = walkGraphOf([{ pts: [[-10, 0], [0, 0]] }, { pts: [[0, 0], [10, 0]], flags: F.CROSSING }, { pts: [[10, 0], [30, 0]] }, { pts: [[0, 0], [0, 30]] }]);
  for (let seed = 1; seed <= 30; seed++) {
    const crowd = createCrowd(graph, { cap: 2, seed: seed * 7919, fill: false }), world = handWorld(handEnv(), { player: at(0, 50) });
    world.signal = () => 'shut';
    crowd.reset(world);
    crowd.put({ edge: 0, s: 8, dir: 1, speed: 1.4 });
    run(crowd, world, 20, () => {
      assert.ok(crowd.edge[0] !== 1, `seed ${seed}: on it`);
      assert.notEqual(crowd.state[0], STATE.wait, `seed ${seed}: waiting for good`);
    });
  }
});

test('nobody turns from one signalled crosswalk into another without waiting at the corner', () => {
  // a crossing west to east, a second one south from its far corner, and a sidewalk on from there
  const graph = walkGraphOf([
    { pts: [[-10, 0], [0, 0]] }, { pts: [[0, 0], [10, 0]], flags: F.CROSSING }, { pts: [[10, 0], [10, 10]], flags: F.CROSSING },
    { pts: [[10, 0], [30, 0]] }, { pts: [[10, 10], [10, 30]] },
  ]);
  let round = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const crowd = createCrowd(graph, { cap: 2, seed: seed * 7919, fill: false }), world = handWorld(handEnv(), { player: at(0, 50) });
    // the second is never walked with
    world.signal = (x, z, dx, dz) => (Math.abs(dx) > Math.abs(dz) ? 'walk' : 'wait');
    crowd.reset(world);
    crowd.put({ edge: 0, s: 8, dir: 1, speed: 1.4 });
    run(crowd, world, 20, () => assert.ok(!(crowd.edge[0] === 2 && crowd.z[0] > 0.6), `seed ${seed}: on it at ${crowd.z[0]}`));
    if (crowd.edge[0] === 3) round++;
  }
  assert.ok(round > 40, `${round} went on along the sidewalk`);
});

// ---- Class changes: createCrowd(..., { classes: true }).

// denseWalk's grid with six hall doors on short spurs, far apart.
const HALL_DOORS = [[-70, -70], [10, -70], [70, -30], [-70, 30], [-10, 70], [70, 70]];
function hallWalk() {
  const lines = [];
  for (let a = -80; a <= 80; a += 20) for (let b = -80; b < 80; b += 20) lines.push({ pts: [[b, a], [b + 20, a]] }, { pts: [[a, b], [a, b + 20]] });
  // each from a corner of the grid to its door, 8 m off into a block
  for (const [x, z] of HALL_DOORS) lines.push({ pts: [[x + 10, z + 10], [x + 4, z + 4]], flags: F.DOOR_B | F.HALL });
  return walkGraphOf(lines);
}
const DOOR_ENDS = HALL_DOORS.map(([x, z]) => [x + 4, z + 4]);
const doorBy = (x, z) => DOOR_ENDS.findIndex(([a, b]) => Math.hypot(x - a, z - b) < 1.6);
const classWalk = (seed = 2) => {
  const world = handWorld(handEnv(), { player: at(0, 0) });
  const crowd = createCrowd(hallWalk(), { cap: 60, seed, classes: true });
  crowd.reset(world);
  return { crowd, world };
};

test('between classes 0.8 of the number, in a change all of it, and it falls again; a phone too', () => {
  const { crowd, world } = classWalk();
  assert.deepEqual([crowd.target, crowd.count, crowd.changing], [48, 48, false]);
  crowd.classChange();
  let most = 0;
  run(crowd, world, 100, () => { most = Math.max(most, crowd.count); assert.ok(crowd.count <= 60); });
  assert.deepEqual([crowd.changing, crowd.target], [true, 60]);
  assert.ok(most >= 58, `${most}`);
  run(crowd, world, 200);
  assert.deepEqual([crowd.changing, crowd.target], [false, 48]);
  assert.ok(crowd.count <= 49, `${crowd.count}`);
  const phone = createCrowd(hallWalk(), { cap: 25, seed: 3, classes: true });
  phone.reset(world);
  assert.equal(phone.target, 20);
  phone.classChange();
  run(phone, world, 30);
  assert.equal(phone.target, 25);
});

test('the walkers of a change come out at hall doors, in view too, and go in at another', () => {
  const { crowd, world } = classWalk();
  const key = (i) => `${crowd.height[i]}:${crowd.width[i]}`;
  let before = new Map();
  for (let i = 0; i < crowd.count; i++) before.set(key(i), null);
  crowd.classChange();
  const from = new Map(), used = new Set();
  let came = 0, reached = 0;
  run(crowd, world, 320, (t) => {
    const now = new Map();
    for (let i = 0; i < crowd.count; i++) {
      const k = key(i);
      now.set(k, [crowd.x[i], crowd.z[i]]);
      if (before.has(k)) continue;
      if (t < 119) {
        const door = doorBy(crowd.x[i], crowd.z[i]);
        assert.ok(door >= 0, `appeared at ${crowd.x[i]}, ${crowd.z[i]}, ${t} s`);
        assert.ok(crowd.fade[i] < 0.1);
        from.set(k, door);
        used.add(door);
        came++;
      }
    }
    for (const [k, p] of before) {
      if (now.has(k) || !from.has(k)) continue;
      const door = doorBy(p[0], p[1]);
      if (door >= 0 && door !== from.get(k)) reached++;
    }
    before = now;
  });
  assert.ok(came >= 14 && used.size >= 3, `${came} from ${used.size} doors`);
  assert.ok(reached >= 0.7 * came, `${reached} of ${came} got to another hall`);
});

test('a change comes every 8 to 10 minutes of play and lasts 2; none passes while nothing is stepped', () => {
  const { crowd, world } = classWalk(4);
  const starts = [], ends = [];
  let was = false, t = 0;
  const go = (seconds) => run(crowd, world, seconds, () => {
    t += DT;
    if (crowd.changing !== was) (crowd.changing ? starts : ends).push(t);
    was = crowd.changing;
    if (Math.round(t / DT) % 3000 === 0) crowd.reset(world); // a jump does not put it off
  });
  go(300);
  crowd.step(0, world);
  crowd.step(0, world);
  go(1500);
  assert.equal(starts.length, 3, `${starts}`);
  for (const [k, s] of starts.entries()) {
    const gap = s - (k ? starts[k - 1] : 0);
    assert.ok(gap >= 479.9 && gap <= 600.1, `${gap} s`);
    if (ends[k]) assert.ok(Math.abs(ends[k] - s - 120) < 0.2, `${ends[k] - s}`);
  }
});

test('one who has not reached the road when walk is over waits again', () => {
  const { crowd, world, who } = atKerb([]);
  const [a] = who;
  let light = 'wait';
  world.signal = () => light;
  run(crowd, world, 12);
  assert.equal(crowd.state[a], STATE.wait);
  light = 'walk';
  run(crowd, world, DT);
  assert.equal(crowd.state[a], STATE.cross);
  light = 'wait';
  run(crowd, world, 20, () => assert.ok(crowd.z[a] < -4, `set off against the light: ${crowd.z[a]}`));
  assert.equal(crowd.state[a], STATE.wait);
});

test('nobody too near a crossing to stop for it walks on against the light', () => {
  // a link too short to stop in, with two ways off its near end so that the crossing is not looked for before it
  const graph = walkGraphOf([
    { pts: [[-20, 0], [-0.6, 0]] }, { pts: [[-0.6, 0], [0, 0]] }, { pts: [[-0.6, 0], [-0.6, 20]] }, { pts: [[0, 0], [10, 0]], flags: F.CROSSING },
    { pts: [[0, 0], [0, -20]] },
  ]);
  const { crowd, world } = scripted(graph, handEnv(), { player: at(0, 50) });
  world.signal = () => 'wait';
  const a = crowd.put({ edge: 0, s: 12, dir: 1, speed: 1.6, next: 1 });
  run(crowd, world, 30, () => assert.ok(!(crowd.edge[a] === 3 && crowd.x[a] > 0.05), `on it at ${crowd.x[a]}`));
});

test('in the road, where the walks fork, they keep to the way their light is for', () => {
  // over the road, then either on aslant (the same way) or off to the side (the other way)
  const graph = walkGraphOf([
    { pts: [[-12, 0], [-8, 0]] }, { pts: [[-8, 0], [0, 0]], flags: F.CROSSING },
    { pts: [[0, 0], [6, 5]], flags: F.CROSSING }, { pts: [[0, 0], [0, 9]], flags: F.CROSSING },
    { pts: [[6, 5], [20, 5]] }, { pts: [[0, 9], [0, 20]] },
  ]);
  for (let seed = 1; seed <= 200; seed++) {
    const crowd = createCrowd(graph, { cap: 2, seed: seed * 7919, fill: false }), world = handWorld(handEnv(), { player: at(0, 50) });
    world.signal = () => 'walk';
    crowd.reset(world);
    crowd.put({ edge: 0, s: 2, dir: 1, speed: 1.4 });
    run(crowd, world, 15, () => assert.notEqual(crowd.edge[0], 3, `seed ${seed}`));
  }
});

test('a crosswalk with lights that ends in the road, at a fork, is not set off on', () => {
  // from the near kerb a way that ends in the middle of a second crosswalk, which runs the other way
  const graph = walkGraphOf([
    { pts: [[-12, 0], [-8, 0]] }, { pts: [[-8, 0], [0, 0]], flags: F.CROSSING },
    { pts: [[0, -6], [0, 0]], flags: F.CROSSING }, { pts: [[0, 0], [0, 6]], flags: F.CROSSING },
    { pts: [[0, -6], [0, -12]] }, { pts: [[0, 6], [0, 12]] }, { pts: [[-8, 0], [-8, 12]] },
  ]);
  for (let seed = 1; seed <= 20; seed++) {
    const crowd = createCrowd(graph, { cap: 2, seed: seed * 7919, fill: false }), world = handWorld(handEnv(), { player: at(0, 50) });
    world.signal = () => 'walk';
    crowd.reset(world);
    crowd.put({ edge: 0, s: 2, dir: 1, speed: 1.4 });
    run(crowd, world, 8, () => assert.notEqual(crowd.edge[0], 1, `seed ${seed}`));
  }
});

// However many meet on a narrow walk, none of them stands there for good.
test('two streams head-on at the door of a narrow dead-end walk all get by', () => {
  const graph = walkGraphOf([{ pts: [[-20, 0], [20, 0]], w: 1.8, flags: F.DOOR_B | F.HALL }]);
  for (const n of [6, 12, 20]) {
    const world = handWorld(handEnv(), { player: at(0, 0) });
    const crowd = createCrowd(graph, { cap: 2 * n, seed: n, fill: false });
    crowd.reset(world);
    for (let k = 0; k < n; k++) {
      crowd.put({ edge: 0, s: 33 - 0.7 * k, dir: 1 });
      crowd.put({ edge: 0, s: 0.7 * k + 0.5, dir: -1 });
    }
    const last = new Map();
    let longest = 0;
    run(crowd, world, 90, (t) => {
      for (let i = 0; i < crowd.count; i++) {
        const k = crowd.height[i] + ':' + crowd.width[i], was = last.get(k);
        if (!was || Math.hypot(crowd.x[i] - was[0], crowd.z[i] - was[1]) > 1) last.set(k, [crowd.x[i], crowd.z[i], t]);
        else longest = Math.max(longest, t - was[2]);
      }
    });
    assert.ok(longest < 15, `${n} each way: one stood ${longest.toFixed(1)} s`);
  }
});

// One who stops to stand is still walking for a metre or so.
test('one who stops to stand just short of a NOSTAND walk does not coast onto it and stand there', () => {
  const lines = [];
  for (let k = -20; k < 20; k++) lines.push({ pts: [[4 * k, 0], [4 * k + 4, 0]], w: 3, flags: k % 2 ? F.NOSTAND : 0, weight: 800 });
  const graph = walkGraphOf(lines);
  const world = handWorld(handEnv(), { player: at(0, 0) });
  const crowd = createCrowd(graph, { cap: 60, seed: 5 });
  crowd.reset(world);
  let stood = 0;
  run(crowd, world, 600, () => {
    for (let i = 0; i < crowd.count; i++) {
      if (crowd.state[i] !== STATE.stand) continue;
      stood++;
      assert.equal(graph.edges[crowd.edge[i]].flags & F.NOSTAND, 0, `stands at ${crowd.x[i].toFixed(1)}`);
    }
  });
  assert.ok(stood > 0);
});

// Walks and hall doors along a long way, so that the doors first picked are soon left behind.
test('a change does not empty the streets of one who moves off fast', () => {
  const lines = [];
  for (let x = -80; x < 720; x += 20) {
    for (const z of [-20, 0, 20]) lines.push({ pts: [[x, z], [x + 20, z]] });
    lines.push({ pts: [[x, -20], [x, 0]] }, { pts: [[x, 0], [x, 20]] });
  }
  for (const x of [-60, 0, 60]) lines.push({ pts: [[x, 0], [x + 4, 6]], flags: F.DOOR_B | F.HALL });
  const world = handWorld(handEnv(), { player: at(0, 0) });
  const crowd = createCrowd(walkGraphOf(lines), { cap: 60, seed: 27, classes: true });
  crowd.reset(world);
  crowd.classChange();
  let least = 1;
  run(crowd, world, 100, (t) => {
    world.player.x = 5 * t;
    least = Math.min(least, crowd.count / crowd.target);
  });
  assert.ok(crowd.changing);
  assert.ok(least > 0.65, `down to ${least.toFixed(2)} of the number`);
});

test('one bound for a door does not stop to stand', () => {
  const { crowd, world } = classWalk();
  const key = (i) => crowd.height[i] + ':' + crowd.width[i];
  const old = new Set();
  for (let i = 0; i < crowd.count; i++) old.add(key(i));
  crowd.classChange();
  let came = 0;
  run(crowd, world, 119, () => {
    for (let i = 0; i < crowd.count; i++) {
      if (old.has(key(i))) continue;
      came++;
      assert.notEqual(crowd.state[i], STATE.stand);
    }
  });
  assert.ok(came > 0);
});

test('a change is seen: those out near you set off for the same few doors', () => {
  const { crowd, world } = classWalk();
  const near = () => {
    let n = 0;
    for (let i = 0; i < crowd.count; i++) if (DOOR_ENDS.some(([a, b]) => Math.hypot(crowd.x[i] - a, crowd.z[i] - b) < 30)) n++;
    return n / crowd.count;
  };
  run(crowd, world, 30);
  const before = near();
  crowd.classChange();
  run(crowd, world, 90);
  const used = new Set();
  run(crowd, world, 25, () => {
    for (let i = 0; i < crowd.count; i++) { const door = doorBy(crowd.x[i], crowd.z[i]); if (door >= 0) used.add(door); }
  });
  assert.ok(used.size <= 3, `${used.size} doors busy`);
  assert.ok(near() > before, `${before.toFixed(2)} -> ${near().toFixed(2)}`);
});
