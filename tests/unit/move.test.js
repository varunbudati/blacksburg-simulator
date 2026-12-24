import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepPlayer, groundAt, MOVE, REST_PHASE, strideAt } from '../../src/shared/move.js';

const WIDE = { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 };
const flat = (worldBounds = WIDE) => ({ heightAt: () => 0, resolve: (x, z) => [x, z], worldBounds });
const rest = () => ({ x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, phase: 0 });
const intent = (o = {}) => ({ moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, toggleCamera: false, openMap: false, ...o });

function run(state, it, seconds, dt, env = flat(), viewYaw = 0) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) state = stepPlayer(state, it, viewYaw, dt, env);
  return state;
}

test('walks at WALK', () => {
  const s = run(rest(), intent({ moveZ: 1 }), 2, 1 / 60);
  const d = -s.z;
  assert.ok(d > 6.6 && d < 7.2, `walked ${d} m`);
});

test('runs at RUN', () => {
  const s = run(rest(), intent({ moveZ: 1, run: true }), 3, 1 / 60);
  assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - 7.2) < 0.01, `speed ${Math.hypot(s.vx, s.vz)}`);
  assert.equal(MOVE.RUN, 7.2);
});

test('30 Hz equals 120 Hz', () => {
  const a = run(rest(), intent({ moveZ: 1 }), 3, 1 / 30);
  const b = run(rest(), intent({ moveZ: 1 }), 3, 1 / 120);
  assert.ok(Math.abs(a.z - b.z) < 0.02, `${a.z} vs ${b.z}`);
});

test('stays in bounds', () => {
  const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
  const s0 = { ...rest(), x: bounds.maxX - 1 };
  const s = run(s0, intent({ moveZ: 1, run: true }), 5, 1 / 60, flat(bounds), Math.PI / 2); // east
  assert.ok(s.x <= bounds.maxX, `x ${s.x}`);
  assert.ok(s.x > bounds.maxX - 0.5, 'reached the edge');
});

test('follows the ground', () => {
  const env = { ...flat(), heightAt: x => 0.1 * x };
  let s = rest();
  for (let i = 0; i < 120; i++) {
    s = stepPlayer(s, intent({ moveZ: 1 }), Math.PI / 2, 1 / 60, env);
    assert.ok(Math.abs(s.y - 0.1 * s.x) < 1e-9, `y ${s.y} at x ${s.x}`);
  }
  assert.ok(s.x > 5, 'moved');
});

test('clamps a long frame', () => {
  const s = stepPlayer({ ...rest(), vz: -MOVE.RUN }, intent({ moveZ: 1, run: true }), 0, 2, flat());
  assert.ok(Math.hypot(s.x, s.z) <= MOVE.RUN * MOVE.DT_MAX + 0.01, `moved ${Math.hypot(s.x, s.z)}`);
});

test('forward follows the view', () => {
  const north = run(rest(), intent({ moveZ: 1 }), 1, 1 / 60, flat(), 0);
  assert.ok(north.z < -1 && Math.abs(north.x) < 1e-9, `north ${north.x}, ${north.z}`);
  const east = run(rest(), intent({ moveZ: 1 }), 1, 1 / 60, flat(), Math.PI / 2);
  assert.ok(east.x > 1 && Math.abs(east.z) < 1e-9, `east ${east.x}, ${east.z}`);
});

test('phase counts strides: one cycle is two steps of the length for the speed', () => {
  for (const [run, step] of [[false, MOVE.STRIDE_WALK], [true, MOVE.STRIDE_RUN]]) {
    let s = rest();
    const it = intent({ moveZ: 1, run });
    for (let i = 0; i < 240; i++) s = stepPlayer(s, it, 0, 1 / 60, flat()); // up to speed
    const p0 = s.phase, z0 = s.z;
    for (let i = 0; i < 60; i++) s = stepPlayer(s, it, 0, 1 / 60, flat());
    const walked = z0 - s.z;
    assert.ok(Math.abs(walked - (run ? MOVE.RUN : MOVE.WALK)) < 0.05, `walked ${walked}`);
    assert.ok(Math.abs(s.step - step) < 1e-3, `step ${s.step}`);
    assert.ok(Math.abs((s.phase - p0) - walked / (2 * s.step)) < 1e-6, `phase ${s.phase - p0}`);
  }
});

test('standing still, the phase rests at mid-stance and does not move', () => {
  let s = { ...rest(), phase: 3.1, step: 0.8 };
  for (let i = 0; i < 40; i++) s = stepPlayer(s, intent({}), 0, 1 / 60, flat()); // the step closes up, then rests
  assert.ok(Math.abs((s.phase - REST_PHASE) * 2 - Math.round((s.phase - REST_PHASE) * 2)) < 1e-9, `phase ${s.phase}`);
  assert.equal(s.step, 0);
  const p = s.phase;
  s = stepPlayer(s, intent({}), 0, 1 / 60, flat());
  assert.equal(s.phase, p);
});

test('strideAt is zero at rest and grows with speed', () => {
  assert.equal(strideAt(0), 0);
  assert.ok(strideAt(1) < strideAt(2) && strideAt(2) < strideAt(MOVE.WALK) && strideAt(MOVE.WALK) < strideAt(MOVE.RUN));
  assert.equal(strideAt(MOVE.WALK), MOVE.STRIDE_WALK);
  assert.equal(strideAt(MOVE.RUN), MOVE.STRIDE_RUN);
});

test('resolve is asked for the player radius, once per piece', () => {
  const radii = [];
  const env = { ...flat(), resolve: (x, z, r) => { radii.push(r); return [x, z]; } };
  stepPlayer(rest(), intent({ moveZ: 1, run: true }), 0, 2, env); // a long frame is cut to DT_MAX, then to short pieces
  assert.ok(radii.length >= 1 && radii.every(r => r === MOVE.RADIUS));
});

test('never steps inside', () => {
  // Nothing blocks the way except `inside`: the guard alone must keep the player out of x > 0.
  const inside = x => x > 0;
  const env = { ...flat(), inside: (x) => inside(x) };
  let s = { ...rest(), x: -1 };
  for (let i = 0; i < 120; i++) { s = stepPlayer(s, intent({ moveZ: 1, run: true }), Math.PI / 2, 1 / 60, env); assert.ok(s.x <= 0, `x ${s.x}`); }
  // Against the world edge: the clamp (maxX 0.2) would carry the player to x = 0.2, which is inside.
  const edge = { ...env, worldBounds: { ...WIDE, maxX: 0.2 } };
  s = { ...rest(), x: -1 };
  for (let i = 0; i < 120; i++) { s = stepPlayer(s, intent({ moveZ: 1, run: true }), Math.PI / 2, 1 / 60, edge); assert.ok(s.x <= 0, `x ${s.x}`); }
  // A player already inside can still move.
  s = stepPlayer({ ...rest(), x: 5 }, intent({ moveZ: 1 }), Math.PI / 2, 1 / 60, env);
  assert.ok(s.x > 5);
});

test('movement ignores the animation: a stop ends at the same point at any frame rate, and nothing brakes harder than the natural decay', () => {
  const E = Math.PI / 2;
  const env = flat();
  const from = run => ({ x: 0, y: 0, z: 0, yaw: E, vx: 0, vz: 0, phase: 0.25, step: 0 });
  const drive = (run, frames, extra = {}) => {
    let s = { ...from(run), ...extra }, worstBrake = 1;
    const go = intent({ moveZ: 1, run }), stop = intent({});
    const sched = frames; // [[dt, intent], ...]
    for (const [dt, it] of sched) {
      const before = Math.hypot(s.vx, s.vz);
      s = stepPlayer(s, it === 'go' ? go : stop, E, dt, env);
      const after = Math.hypot(s.vx, s.vz);
      if (it === 'stop' && before > 1e-6) worstBrake = Math.min(worstBrake, after / (before * Math.exp(-MOVE.ACCEL * Math.min(dt, MOVE.DT_MAX))));
    }
    return { x: s.x, worstBrake };
  };
  const plan = (dt, hitch) => {
    const out = [];
    for (let i = 0; i < Math.round(3 / dt); i++) out.push([dt, 'go']);
    if (hitch) out.push([0.05, 'go']);
    for (let i = 0; i < Math.round(2 / dt); i++) out.push([dt, 'stop']);
    if (hitch) out.push([0.05, 'stop']);
    return out;
  };
  for (const run of [false, true]) {
    const ref = drive(run, plan(1 / 60, false));
    for (const dt of [1 / 30, 1 / 144]) {
      const r = drive(run, plan(dt, false));
      assert.ok(Math.abs(r.x - ref.x) < 1e-3, `dt ${dt}: ${r.x} against ${ref.x}`);
      assert.ok(r.worstBrake > 1 - 1e-9, `braked ${r.worstBrake} times the natural decay`);
    }
    const hitch = drive(run, plan(1 / 60, true)), hitchRef = drive(run, [...plan(1 / 60, false).slice(0, 180), [0.05, 'go'], ...plan(1 / 60, false).slice(180), [0.05, 'stop']]);
    assert.ok(Math.abs(hitch.x - hitchRef.x) < 1e-3);
    // the animation state does not change where the body goes
    const odd = drive(run, plan(1 / 60, false), { phase: 3.7, step: 1.2, settle: null });
    assert.ok(Math.abs(odd.x - ref.x) < 1e-9, 'phase and step do not matter');
    // the stop is the plain exponential: the distance after release is v / ACCEL
    const v = run ? MOVE.RUN : MOVE.WALK;
    assert.ok(Math.abs((ref.x - drive(run, plan(1 / 60, false).slice(0, 180)).x) - v / MOVE.ACCEL) < 1e-3, 'stops in v / ACCEL');
  }
});

test('a zero-length frame leaves the walk alone (the browser can repeat a frame)', () => {
  let s = { ...rest(), yaw: 0, step: 0 };
  for (let i = 0; i < 60; i++) s = stepPlayer(s, intent({ moveZ: 1 }), 0, 1 / 60, flat());
  const after = stepPlayer(s, intent({ moveZ: 1 }), 0, 0, flat());
  assert.equal(after.settle, null);
  assert.equal(after.step, s.step);
  assert.equal(after.phase, s.phase);
});

test('with surfaces only y changes: up a ramp the path is the same as on flat ground', () => {
  const ramp = [{ ring: [2, -5, 20, -5, 20, 5, 2, 5], plane: [0.2, 0, -0.4] }]; // 0 at x = 2, rising 0.2 per metre east
  const env = { ...flat(), surfaces: () => ramp };
  let a = rest(), b = rest();
  for (let i = 0; i < 150; i++) {
    a = stepPlayer(a, intent({ moveZ: 1, run: true }), Math.PI / 2, 1 / 60, env);
    b = stepPlayer(b, intent({ moveZ: 1, run: true }), Math.PI / 2, 1 / 60, flat());
    assert.deepEqual([a.x, a.z, a.vx, a.vz, a.phase], [b.x, b.z, b.vx, b.vz, b.phase]);
    const want = a.x >= 2 && a.x <= 20 ? 0.2 * a.x - 0.4 : 0;
    assert.ok(Math.abs(a.y - want) < 1e-9, `y ${a.y} at ${a.x}`);
  }
  assert.ok(a.x > 10 && a.y > 1.5, 'climbed');
});

test('walking under a deck stays on the ground', () => {
  const env = { ...flat(), surfaces: () => [{ ring: [2, -5, 20, -5, 20, 5, 2, 5], plane: [0, 0, 2.5] }] };
  const s = run(rest(), intent({ moveZ: 1 }), 2, 1 / 60, env, Math.PI / 2);
  assert.ok(s.x > 5, 'under it');
  assert.equal(s.y, 0);
});

// A road, a walk or a deck gives its own height under a limit, where a landmark's deck has a ring and a plane.
test('a surface with heightAt raises the walker, from no higher than a step above its feet', () => {
  const asked = [];
  const road = { heightAt: (x, z, maxY) => { asked.push(maxY); return 0.3 <= maxY ? 0.3 : -Infinity; } };
  const high = { heightAt: (x, z, maxY) => (5 <= maxY ? 5 : -Infinity) };
  assert.equal(groundAt(0, 0, 0, () => 0, [road, high]), 0.3);
  assert.deepEqual(asked, [MOVE.STEP_UP]);
  assert.equal(groundAt(0, 0, Infinity, () => 0, [road, high]), 5);
  assert.equal(groundAt(0, 0, 0, () => 1, [road]), 1, 'ground over the road wins');
});

test('the walls and the forbidden places are asked about with the height of the feet', () => {
  const asked = [];
  const env = { ...flat(), heightAt: () => 7, resolve: (x, z, r, y) => { asked.push(['resolve', y]); return [x, z]; }, inside: (x, z, y) => { asked.push(['inside', y]); return false; } };
  stepPlayer({ ...rest(), y: 7 }, intent({ moveZ: 1 }), 0, 1 / 60, env);
  assert.deepEqual(asked, [['inside', 7], ['resolve', 7], ['inside', 7]]);
});
