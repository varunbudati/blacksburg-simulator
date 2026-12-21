import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepPlayer, MOVE, REST_PHASE, strideAt } from '../../src/shared/move.js';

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
