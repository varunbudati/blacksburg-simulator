import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limbPose, buildAvatar, LEG } from '../../src/player/avatar.js';
import { MOVE } from '../../src/shared/move.js';
import { palette } from '../../src/world/look.js';

// Over each step the planted foot is held where it landed: the player covers 2 * STRIDE per phase, and the foot, which
// is placed by the limb pose, must move less than 15% of that distance against the ground. A foot is planted while it
// is within 5 mm of the ground.
function drift(samplesPerCycle = 2000, cycles = 4) {
  const pose = {};
  const worst = [];
  for (const leg of ['footYL', 'footYR']) {
    const fwd = leg === 'footYL' ? 'footFL' : 'footFR';
    let run = null;
    const finish = () => {
      if (run && run.dist > 0.2 * MOVE.STRIDE) worst.push({ slide: run.max - run.min, dist: run.dist });
      run = null;
    };
    for (let i = 0; i <= samplesPerCycle * cycles; i++) {
      const phase = i / samplesPerCycle;
      limbPose(pose, phase, 1);
      const world = 2 * MOVE.STRIDE * phase + pose[fwd]; // where the foot is on the ground, walking +x
      if (pose[leg] < 0.005) {
        if (!run) run = { start: phase, min: world, max: world, dist: 0 };
        run.min = Math.min(run.min, world); run.max = Math.max(run.max, world);
        run.dist = (phase - run.start) * 2 * MOVE.STRIDE;
      } else finish();
    }
    finish();
  }
  return worst;
}

test("feet don't slide", () => {
  const runs = drift();
  assert.ok(runs.length >= 7, `found ${runs.length} planted runs`);
  for (const r of runs) assert.ok(r.slide < 0.15 * r.dist, `slid ${r.slide.toFixed(3)} m over a step of ${r.dist.toFixed(3)} m`);
});

test('the limbs swing: legs and arms opposite, the figure rests when still', () => {
  const p = {};
  limbPose(p, 0.1, 1);
  assert.ok(p.legL * p.legR < 0, 'legs opposite');
  assert.ok(p.armL * p.armR < 0, 'arms opposite');
  assert.ok(p.legL * p.armL < 0, 'each arm swings against its own-side leg');
  limbPose(p, 0.1, 0);
  for (const k of ["legL", "legR", "armL", "armR", "bob"]) assert.ok(Math.abs(p[k]) < 1e-12, `${k} ${p[k]}`);
});

test('feet never go below the ground', () => {
  const p = {};
  for (let i = 0; i < 1000; i++) {
    limbPose(p, i / 400, 1);
    assert.ok(p.footYL > -1e-6 && p.footYR > -1e-6, `foot at ${p.footYL}, ${p.footYR}`);
  }
});

test('the figure is small, one mesh, and wears the palette', () => {
  const a = buildAvatar(palette);
  let meshes = 0, tris = 0;
  a.object.traverse(o => { if (o.isMesh) { meshes++; tris += o.geometry.attributes.position.count / 3; } });
  assert.equal(meshes, 1, 'one draw call');
  assert.ok(tris > 100 && tris < 1500, `${tris} triangles`);
  const col = a.object.children[0].geometry.attributes.color;
  const seen = new Set();
  for (let i = 0; i < col.count; i++) seen.add([col.getX(i), col.getY(i), col.getZ(i)].map(v => v.toFixed(3)).join());
  assert.ok(seen.size >= 4, `${seen.size} colours`);
  assert.ok(LEG > 0.7 && LEG < 1);
});

test('update places the figure and turns it without allocating a new mesh', () => {
  const a = buildAvatar(palette);
  const mesh = a.object.children[0];
  a.update({ x: 3, y: 4, z: -2, yaw: 0.5, vx: 1, vz: 1, phase: 0.2 });
  assert.equal(a.object.position.x, 3); assert.equal(a.object.position.y, 4); assert.equal(a.object.position.z, -2);
  assert.ok(Math.abs(a.object.rotation.y + 0.5) < 1e-12);
  assert.equal(a.object.children[0], mesh);
});
