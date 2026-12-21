import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limbPose, poseFromState, buildAvatar, LEG } from '../../src/player/avatar.js';
import { MOVE, stepPlayer, strideAt } from '../../src/shared/move.js';
import { palette } from '../../src/world/look.js';

const flat = () => ({ heightAt: () => 0, resolve: (x, z) => [x, z], worldBounds: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } });
const EAST = Math.PI / 2; // view yaw: forward is +x

// Drive the real movement rule through a schedule of [seconds, intent], reading the pose the way the avatar does, and
// return every run of frames in which one foot is the planted one: how far that foot moved against the ground, and how far
// the body went in the meantime.
function runs(schedule, fps = 60) {
  const env = flat(), pose = {}, out = [];
  let s = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25 };
  const open = { L: null, R: null };
  const close = k => { const r = open[k]; if (r) out.push({ slide: r.max - r.min, dist: r.last - r.x0, from: r.t }); open[k] = null; };
  let t = 0;
  for (const [secs, intent] of schedule) {
    for (let i = 0; i < secs * fps; i++, t++) {
      s = stepPlayer(s, intent, EAST, 1 / fps, env);
      poseFromState(pose, s);
      for (const k of ['L', 'R']) {
        if (!pose['planted' + k]) { close(k); continue; }
        const w = s.x + pose['footF' + k]; // where that foot is on the ground
        const r = open[k] || (open[k] = { x0: s.x, min: w, max: w, last: s.x, t });
        r.min = Math.min(r.min, w); r.max = Math.max(r.max, w); r.last = s.x;
      }
    }
  }
  close('L'); close('R');
  return out.filter(r => r.dist > 0.1);
}

const go = (run = false) => ({ moveX: 0, moveZ: 1, run });
const still = { moveX: 0, moveZ: 0, run: false };

for (const [name, schedule, steps] of [
  ['at WALK', [[0.3, still], [4, go(false)]], 8],
  ['at RUN', [[0.3, still], [1, go(false)], [4, go(true)]], 10],
  ['through a start from rest and a stop', [[0.5, still], [2, go(false)], [1.5, still], [2, go(true)], [1.5, still]], 14],
]) {
  test(`feet don't slide ${name}`, () => {
    const r = runs(schedule);
    assert.ok(r.length >= steps, `${r.length} planted steps`);
    for (const x of r) assert.ok(x.slide < 0.15 * x.dist, `slid ${x.slide.toFixed(3)} m over ${x.dist.toFixed(3)} m (frame ${x.from})`);
  });
}

// A stop begun at any moment of the walk cycle, at three frame rates: the body stops by the plain rule, the feet that are
// on the ground do not move more than 2 cm, and the figure is standing soon after the body is still.
for (const [name, run] of [['WALK', false], ['RUN', true]]) {
  test(`feet don't slide through a stop begun at any moment of the cycle at ${name}`, () => {
    const cycle = 2 * (run ? MOVE.STRIDE_RUN : MOVE.STRIDE_WALK) / (run ? MOVE.RUN : MOVE.WALK); // seconds
    let worst = 0, settleWorst = 0;
    for (const fps of [30, 60, 144]) {
      for (let j = 0; j < 40; j++) {
        const go1 = 3 + Math.round(cycle * j / 40 * fps) / fps;
        const r = runs([[0.2, still], [run ? 1 : 0.1, go(false)], [go1, go(run)], [2.5, still]], fps);
        assert.ok(r.length >= 4, `${r.length} planted steps`);
        for (const x of r) { worst = Math.max(worst, x.slide); assert.ok(x.slide < 0.02, `${fps} fps, offset ${j}: slid ${x.slide.toFixed(3)} m`); }
        // standing: from the moment the body is nearly still, within 0.5 s
        const env = flat(); let s = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
        const sched = [[0.2, still], [run ? 1 : 0.1, go(false)], [go1, go(run)], [2.5, still]];
        let t = 0, stillAt = -1, stoodAt = -1, releasedAt = 0, acc = 0;
        for (const [secs, it] of sched) {
          if (it === still && acc > 0.2 && !releasedAt) releasedAt = t;
          for (let i = 0; i < Math.round(secs * fps); i++, t += 1 / fps) {
            s = stepPlayer(s, it, EAST, 1 / fps, env);
            if (releasedAt && stillAt < 0 && Math.hypot(s.vx, s.vz) < 0.15) stillAt = t;
            if (releasedAt && stoodAt < 0 && s.step === 0) stoodAt = t;
          }
          acc += secs;
        }
        assert.ok(stoodAt > 0 && stoodAt - stillAt <= 0.5 + 1 / fps, `${fps} fps, offset ${j}: still at ${stillAt}, standing at ${stoodAt}`);
        settleWorst = Math.max(settleWorst, stoodAt - stillAt);
        const p = {}; poseFromState(p, s);
        assert.ok(Math.abs(p.footFL) < 1e-9 && Math.abs(p.footFR) < 1e-9, 'feet together at the end');
      }
    }
    globalThis.__stop = { ...(globalThis.__stop || {}), [name]: [worst, settleWorst] };
  });
}

test('a run, not the splits: at RUN a foot is down 40% of the cycle with a flight phase, legs within 45 degrees; at WALK half the cycle', () => {
  const p = {};
  for (const [stride, planted, maxDeg] of [[strideAt(MOVE.RUN), 0.4, 45], [strideAt(MOVE.WALK), 0.5, 40]]) {
    let down = 0, air = 0, maxAngle = 0, n = 4000;
    for (let i = 0; i < n; i++) {
      limbPose(p, i / n, stride);
      if (p.plantedL) down++;
      if (!p.plantedL && !p.plantedR) air++;
      maxAngle = Math.max(maxAngle, Math.abs(p.legL), Math.abs(p.legR));
    }
    assert.ok(Math.abs(down / n - planted) < 0.02, `foot down ${down / n}`);
    assert.ok(maxAngle * 180 / Math.PI <= maxDeg, `legs ${maxAngle * 180 / Math.PI} degrees`);
    if (planted < 0.5) assert.ok(air / n > 0.15 && air / n < 0.25, `airborne ${air / n}`); else assert.equal(air, 0);
  }
});

test('natural cadence: step length grows with speed, at most 3.6 steps/s walking and 5.2 running', () => {
  const walk = strideAt(MOVE.WALK), run = strideAt(MOVE.RUN);
  assert.ok(walk >= 1.0 && walk <= 1.1, `walking step ${walk}`);
  assert.ok(run >= 1.4 && run <= 1.5, `running step ${run}`);
  assert.ok(MOVE.WALK / walk <= 3.6, `${MOVE.WALK / walk} steps/s walking`);
  assert.ok(MOVE.RUN / run <= 5.2, `${MOVE.RUN / run} steps/s running`);
  let prev = 0;
  for (let v = 0.05; v <= MOVE.RUN; v += 0.05) {
    const s = strideAt(v);
    assert.ok(s >= prev - 1e-12, `grows at ${v}`);
    assert.ok(v / s <= 3.6 + (v > MOVE.WALK ? 1.6 * (v - MOVE.WALK) / (MOVE.RUN - MOVE.WALK) : 0) + 1e-9, `${v / s} steps/s at ${v} m/s`);
    prev = s;
  }
  assert.equal(strideAt(0), 0);
});

test('phase counts strides: one cycle is two steps of the speed-dependent length', () => {
  const env = flat();
  for (const run of [false, true]) {
    let s = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    for (let i = 0; i < 60 * 4; i++) s = stepPlayer(s, go(run), EAST, 1 / 60, env); // settle at speed
    const p0 = s.phase, x0 = s.x;
    for (let i = 0; i < 60; i++) s = stepPlayer(s, go(run), EAST, 1 / 60, env);
    assert.ok(Math.abs(s.step - strideAt(run ? MOVE.RUN : MOVE.WALK)) < 1e-3, `step ${s.step}`);
    assert.ok(Math.abs((s.phase - p0) - (s.x - x0) / (2 * s.step)) < 1e-3, `phase ${s.phase - p0}`);
  }
});

test('the limbs swing: legs and arms opposite; they close up at a stop', () => {
  const p = {};
  limbPose(p, 0.1, strideAt(MOVE.WALK));
  assert.ok(p.legL * p.legR < 0, 'legs opposite');
  assert.ok(p.armL * p.armR < 0, 'arms opposite');
  assert.ok(p.legL * p.armL < 0, 'each arm swings against its own-side leg');
  limbPose(p, 0.1, 0);
  for (const k of ['legL', 'legR', 'armL', 'armR', 'bob', 'footFL', 'footFR']) assert.ok(Math.abs(p[k]) < 1e-12, `${k} ${p[k]}`);
});

test('feet never go below the ground', () => {
  const p = {};
  for (const v of [0.3, 1, MOVE.WALK, 5, MOVE.RUN]) {
    for (let i = 0; i < 1000; i++) {
      limbPose(p, i / 400, strideAt(v));
      assert.ok(p.footYL > -1e-6 && p.footYR > -1e-6, `foot at ${p.footYL}, ${p.footYR} at ${v} m/s`);
    }
  }
});

const meshOf = a => a.object.children[0];

test('the figure is small, one mesh, and wears the palette', () => {
  const a = buildAvatar(palette);
  let meshes = 0, tris = 0;
  a.object.traverse(o => { if (o.isMesh) { meshes++; tris += o.geometry.attributes.position.count / 3; } });
  assert.equal(meshes, 1, 'one draw call');
  assert.ok(tris > 100 && tris < 1500, `${tris} triangles`);
  const col = meshOf(a).geometry.attributes.color;
  const seen = new Set();
  for (let i = 0; i < col.count; i++) seen.add([col.getX(i), col.getY(i), col.getZ(i)].map(v => v.toFixed(3)).join());
  const has = hex => {
    const c = new (col.constructor === Float32Array ? Object : Object)();
    const n = parseInt(hex.slice(1), 16);
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return seen.has([lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)].map(v => v.toFixed(3)).join());
  };
  assert.ok(has(palette.accent), 'the top is palette.accent');
  assert.ok(has(palette.accent2), 'the trim is palette.accent2');
  for (const role of ['skin', 'cloth', 'shoe']) assert.ok(has(palette[role]), `palette.${role} is worn`);
  assert.ok(LEG > 0.7 && LEG < 1);
});

test('update places the figure and drives the limbs from the phase', () => {
  const a = buildAvatar(palette);
  const mesh = meshOf(a), u = mesh.material.uniforms;
  const speed = MOVE.WALK;
  a.update({ x: 3, y: 4, z: -2, yaw: 0.5, vx: speed, vz: 0, phase: 0.1, step: strideAt(speed) });
  assert.equal(a.object.position.x, 3); assert.equal(a.object.position.y, 4); assert.equal(a.object.position.z, -2);
  assert.ok(Math.abs(a.object.rotation.y + 0.5) < 1e-12);
  assert.equal(a.object.children[0], mesh);
  const p = {};
  limbPose(p, 0.1, strideAt(speed));
  assert.ok(Math.abs(u.uAng.value.x - p.legL) < 1e-6 && Math.abs(u.uAng.value.y - p.legR) < 1e-6, 'legs from the phase');
  assert.ok(Math.abs(u.uAng.value.z - p.armL) < 1e-6 && Math.abs(u.uAng.value.w - p.armR) < 1e-6, 'arms from the phase');
  assert.ok(Math.abs(u.uLift.value.z - p.bob) < 1e-6);
  const before = u.uAng.value.x;
  a.update({ x: 3, y: 4, z: -2, yaw: 0.5, vx: speed, vz: 0, phase: 0.3, step: strideAt(speed) });
  assert.notEqual(u.uAng.value.x, before, 'a new phase moves the legs');
});

test('the limbs rest at zero when the player stands still', () => {
  const a = buildAvatar(palette);
  const u = meshOf(a).material.uniforms;
  a.update({ x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, phase: 0.37, step: 0 });
  for (const k of ['x', 'y', 'z', 'w']) assert.ok(Math.abs(u.uAng.value[k]) < 1e-12, `angle ${k}`);
  assert.ok(Math.abs(u.uLift.value.x) < 1e-12 && Math.abs(u.uLift.value.y) < 1e-12 && Math.abs(u.uLift.value.z) < 1e-12);
});

test('after a stop the figure is standing: step 0, the feet together, the body stopped', () => {
  for (const run of [false, true]) {
    let st = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    for (let i = 0; i < 200; i++) st = stepPlayer(st, go(run), EAST, 1 / 60, flat());
    for (let i = 0; i < 150; i++) st = stepPlayer(st, still, EAST, 1 / 60, flat());
    assert.equal(st.step, 0);
    assert.ok(Math.abs(st.vx) < 1e-6, `vx ${st.vx}`);
    const p = {};
    limbPose(p, st.phase, st.step);
    assert.ok(Math.abs(p.footFL) < 1e-9 && Math.abs(p.footFR) < 1e-9 && p.footYL < 1e-9 && p.footYR < 1e-9);
  }
});

for (const [name, run] of [['WALK', false], ['RUN', true]]) {
  test(`blocked by a wall at ${name}: standing within 0.4 s, not frozen mid-stride`, () => {
    // a wall at x = 10: the move is resolved against it, but the velocity (as in the game) is left alone
    const env = { ...flat(), resolve: (x, z) => [Math.min(x, 10), z] };
    let st = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    let hitAt = -1;
    for (let i = 0; i < 600 && hitAt < 0; i++) { st = stepPlayer(st, go(run), EAST, 1 / 60, env); if (st.x >= 10 - 1e-9) hitAt = i; }
    assert.ok(hitAt > 0, 'reached the wall');
    let stoodAt = -1;
    for (let i = 0; i < 120; i++) { st = stepPlayer(st, go(run), EAST, 1 / 60, env); if (st.step === 0 && stoodAt < 0) stoodAt = i; }
    assert.ok(stoodAt >= 0 && (stoodAt + 1) / 60 <= 0.4, `stood after ${(stoodAt + 1) / 60} s`);
    assert.equal(st.step, 0, 'still standing while the key is held');
    const p = {};
    limbPose(p, st.phase, st.step);
    assert.ok(Math.abs(p.footFL) < 1e-9 && Math.abs(p.footFR) < 1e-9, 'feet together');
  });
}

test('the step follows the speed actually achieved, not the speed asked for', () => {
  // pushing into a wall almost head-on: a little slides along it, so the ground speed is low
  const env = { ...flat(), resolve: (x, z) => [Math.min(x, 10), z] };
  let st = { x: 9.9, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
  const it = { moveX: 0.25, moveZ: 0.97, run: true }; // forward is +x; a quarter of the push is sideways, along the wall
  let va = 0;
  for (let i = 0; i < 240; i++) { const z0 = st.z; st = stepPlayer(st, it, EAST, 1 / 60, env); va = Math.abs(st.z - z0) * 60; }
  assert.ok(va > 0.5 && va < 5, `sliding at ${va} m/s`);
  assert.ok(st.step <= strideAt(va) * 1.2 + 1e-6, `step ${st.step} for ${va} m/s`);
});

for (const [name, run] of [['WALK', false], ['RUN', true]]) {
  test(`released just short of a wall at ${name}: standing within 0.4 s`, () => {
    const env = { ...flat(), resolve: (x, z) => [Math.min(x, 10), z] };
    let st = { x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    for (let i = 0; i < 600 && st.x < 10 - 0.02; i++) st = stepPlayer(st, go(run), EAST, 1 / 60, env);
    let stoodAt = -1;
    for (let i = 0; i < 120; i++) { st = stepPlayer(st, still, EAST, 1 / 60, env); if (st.step === 0 && stoodAt < 0) stoodAt = (i + 1) / 60; }
    assert.ok(stoodAt > 0 && stoodAt <= 0.4, `stood after ${stoodAt} s`);
  });
}
