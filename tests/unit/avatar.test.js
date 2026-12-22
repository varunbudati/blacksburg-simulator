import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limbPose, poseFromState, buildAvatar, LEG } from '../../src/player/avatar.js';
import { MOVE, stepPlayer, strideAt } from '../../src/shared/move.js';
import { palette } from '../../src/world/look.js';

const flat = () => ({ heightAt: () => 0, resolve: (x, z) => [x, z], worldBounds: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } });
const EAST = Math.PI / 2; // view yaw: forward is +x

// How high a foot really is, from what the shader is given (the leg's angle, its lift and the figure's bob), not from any
// flag the gait code sets. Below GROUND it is on the ground.
const GROUND = 0.003;
const footY = (p, k) => LEG * (1 - Math.cos(p['leg' + k])) + p['lift' + k] + p.bob;
const footF = (p, k) => LEG * Math.sin(p['leg' + k]);

// Drive the real movement rule through a schedule of [seconds, intent], reading the pose the way the avatar does, and
// return every run of frames in which one foot is on the ground: how far that foot moved against the ground, and how far
// the body went in the meantime. Runs with less body travel than minDist are left out.
function runs(schedule, fps = 60, minDist = 0.1) {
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
        if (footY(pose, k) >= GROUND) { close(k); continue; }
        const w = s.x + footF(pose, k); // where that foot is on the ground
        const r = open[k] || (open[k] = { x0: s.x, min: w, max: w, last: s.x, t });
        r.min = Math.min(r.min, w); r.max = Math.max(r.max, w); r.last = s.x;
      }
    }
  }
  close('L'); close('R');
  return out.filter(r => r.dist >= minDist);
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
    for (const fps of [30, 60, 144]) {
      for (let j = 0; j < 40; j++) {
        const go1 = 3 + Math.round(cycle * j / 40 * fps) / fps;
        const r = runs([[0.2, still], [run ? 1 : 0.1, go(false)], [go1, go(run)], [2.5, still]], fps, 0); // every run counts: a settling foot drags while the body is still
        assert.ok(r.length >= 4, `${r.length} planted steps`);
        for (const x of r) assert.ok(x.slide < 0.02, `${fps} fps, offset ${j}: slid ${x.slide.toFixed(3)} m`);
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
        const p = {}; poseFromState(p, s);
        assert.ok(Math.abs(p.footFL) < 1e-9 && Math.abs(p.footFR) < 1e-9, 'feet together at the end');
      }
    }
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
    for (const fps of [30, 60, 144]) for (let j = 0; j < 20; j++) {
    // a wall at x = 10: the move is resolved against it, but the velocity (as in the game) is left alone
    const env = { ...flat(), resolve: (x, z) => [Math.min(x, 10), z] };
    let st = { x: -j * 0.11, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    let hitAt = -1;
    for (let i = 0; i < 10 * fps && hitAt < 0; i++) { st = stepPlayer(st, go(run), EAST, 1 / fps, env); if (st.x >= 10 - 1e-9) hitAt = i; }
    assert.ok(hitAt > 0, 'reached the wall');
    let stoodAt = -1;
    for (let i = 0; i < 2 * fps; i++) { st = stepPlayer(st, go(run), EAST, 1 / fps, env); if (st.step === 0 && stoodAt < 0) stoodAt = i; }
    assert.ok(stoodAt >= 0 && (stoodAt + 1) / fps <= 0.385, `stood after ${(stoodAt + 1) / fps} s`);
    assert.equal(st.step, 0, 'still standing while the key is held');
    const p = {};
    limbPose(p, st.phase, st.step);
    assert.ok(Math.abs(p.footFL) < 1e-9 && Math.abs(p.footFR) < 1e-9, 'feet together');
    }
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
    for (const fps of [30, 60, 144]) for (let j = 0; j < 20; j++) {
    const env = { ...flat(), resolve: (x, z) => [Math.min(x, 10), z] };
    let st = { x: -j * 0.11, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0 };
    for (let i = 0; i < 10 * fps && st.x < 10 - 0.02; i++) st = stepPlayer(st, go(run), EAST, 1 / fps, env);
    let stoodAt = -1;
    for (let i = 0; i < 2 * fps; i++) { st = stepPlayer(st, still, EAST, 1 / fps, env); if (st.step === 0 && stoodAt < 0) stoodAt = (i + 1) / fps; }
    assert.ok(stoodAt > 0 && stoodAt <= 0.385, `stood after ${stoodAt} s`);
    }
  });
}

const rest = (extra = {}) => ({ x: 0, y: 0, z: 0, yaw: EAST, vx: 0, vz: 0, phase: 0.25, step: 0, settle: null, settleT: 0, ...extra });
const isStepping = s => s.step > 0 && !s.settle;

// The furthest either foot moves relative to the hip in one 1/60 s frame of a schedule of [frames, intent].
function worstJump(schedule, env = flat(), view = EAST, s = rest()) {
  const p = {}; let was = null, worst = 0;
  for (const [n, it] of schedule) {
    for (let i = 0; i < n; i++) {
      s = stepPlayer(s, it, view, 1 / 60, env);
      poseFromState(p, s);
      const now = ['L', 'R'].map(k => [footF(p, k), footY(p, k) - p.bob]);
      if (was) for (let k = 0; k < 2; k++) worst = Math.max(worst, Math.hypot(now[k][0] - was[k][0], now[k][1] - was[k][1]));
      was = now;
    }
  }
  return worst;
}

// A wall across the way north, for a player facing north (view 0).
const northWall = { ...flat(), resolve: (x, z, r) => [x, Math.max(z, -5 + r)] };
const back = run => ({ moveX: 0, moveZ: -1, run });
const POP = 0.2;

for (const [name, run] of [['WALK', false], ['RUN', true]]) {
  const cycle = Math.ceil(60 * 2 * strideAt(run ? MOVE.RUN : MOVE.WALK) / (run ? MOVE.RUN : MOVE.WALK)); // frames
  const sweep = (what, make, env, view) => {
    for (let j = 0; j <= cycle; j++) {
      const m = worstJump(make(j), env, view);
      assert.ok(m <= POP, `${what}, offset ${j}: a foot jumped ${m.toFixed(3)} m in a frame`);
    }
  };
  test(`no pops at ${name}: steady, starting, stopping, reversing, changing pace, turning`, () => {
    sweep('stop', j => [[20, still], [120 + j, go(run)], [60, still]]);
    sweep('short start', j => [[1 + j, go(run)], [60, still]]);
    sweep('reversal', j => [[120 + j, go(run)], [90, back(run)], [60, still]]);
    sweep('strafe', j => [[120 + j, go(run)], [90, { moveX: 1, moveZ: 0, run }], [60, still]]);
    sweep('change of pace', j => [[120 + j, go(run)], [90, go(!run)], [60, still]]);
  });
  test(`no pops at ${name}: setting off again at any moment of a stop`, () => {
    for (let gap = 1; gap <= 50; gap++) {
      for (const next of [go(run), go(!run), back(run), { moveX: 0, moveZ: 0.12, run: false }]) {
        sweep(`off again after ${gap} frames`, j => [[120 + j, go(run)], [gap, still], [60, next], [40, still]]);
      }
    }
  });
  test(`no pops at ${name}: into a wall, head-on and at an angle`, () => {
    for (const side of [0, 0.01, 0.03, 0.06, 0.1, 0.15, 0.3, 0.7]) {
      for (let j = 0; j <= cycle; j++) {
        const m = worstJump([[240, { moveX: side, moveZ: 1, run }], [60, still]], northWall, 0, rest({ z: j * 0.05, yaw: 0 }));
        assert.ok(m <= POP, `side ${side}, start ${j}: a foot jumped ${m.toFixed(3)} m in a frame`);
      }
    }
  });
  test(`no flicker against a wall at ${name}`, () => {
    for (const slide of [0.06, 0.1, 0.15, 0.2, 0.25, 0.29]) { // the speed left over along the wall, m/s
      const side = slide / (run ? MOVE.RUN : MOVE.WALK);
      const it = { moveX: side, moveZ: Math.sqrt(1 - side * side), run };
      const times = [60, 144].map(fps => {
        let s = rest({ yaw: 0 }), contact = -1, on = false; const at = [];
        for (let i = 1; i <= 6 * fps; i++) {
          s = stepPlayer(s, it, 0, 1 / fps, northWall);
          if (contact < 0 && s.z <= -5 + MOVE.RADIUS + 1e-9) { contact = i / fps; on = isStepping(s); continue; }
          if (contact >= 0 && isStepping(s) !== on) { on = !on; at.push(i / fps - contact); }
        }
        assert.ok(contact > 0 && contact < 3, 'reached the wall');
        assert.ok(at.length <= 2 * (6 - contact), `${fps} fps, ${slide} m/s: ${(at.length / (6 - contact)).toFixed(1)} switches a second`);
        for (const t0 of at) assert.ok(at.filter(t => t >= t0 && t < t0 + 1).length <= 2, `${fps} fps: more than two switches within a second`);
        return at;
      });
      assert.equal(times[0].length, times[1].length, 'the same switches at 60 and 144 fps');
      times[0].forEach((t, i) => assert.ok(Math.abs(t - times[1][i]) < 2 / 60, `switch ${i}: ${t} s against ${times[1][i]} s`));
    }
  });
}

test('a foot that settles is really lifted: it clears the ground by a few centimetres', () => {
  for (const run of [false, true]) {
    for (let j = 0; j < 40; j++) {
      let s = rest(); const p = {}, top = { L: 0, R: 0 };
      for (let i = 0; i < 120 + j; i++) s = stepPlayer(s, go(run), EAST, 1 / 60, flat());
      for (let i = 0; i < 60 && !s.settle; i++) s = stepPlayer(s, still, EAST, 1 / 60, flat());
      poseFromState(p, s);
      const far = { L: Math.abs(footF(p, 'L')) > 0.02, R: Math.abs(footF(p, 'R')) > 0.02 };
      while (s.settle) {
        poseFromState(p, s);
        for (const k of ['L', 'R']) { top[k] = Math.max(top[k], footY(p, k)); assert.ok(footY(p, k) > -1e-9, 'not under the ground'); }
        s = stepPlayer(s, still, EAST, 1 / 60, flat());
      }
      for (const k of ['L', 'R']) if (far[k]) assert.ok(top[k] > 0.03, `foot ${k} rose ${top[k].toFixed(3)} m`);
    }
  }
});

test('a gentle push of the stick walks, and never stands gliding', () => {
  for (const moveZ of [0.09, 0.12, 0.2, 0.5]) {
    let s = rest(), stood = 0;
    for (let i = 0; i < 300; i++) { s = stepPlayer(s, { moveX: 0, moveZ, run: false }, EAST, 1 / 60, flat()); if (i > 30 && !isStepping(s)) stood++; }
    assert.equal(stood, 0, `${moveZ}: ${stood} frames gliding`);
  }
});
