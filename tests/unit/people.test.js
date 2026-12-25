// The drawing of the walkers, with a crowd made by hand and a box for a figure: what is drawn at which level, what is
// packed, and what the instances carry. No GPU.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as THREE from 'three';
import { createPeople } from '../../src/world/people.js';
import { peopleMaterial, peopleSpot } from '../../src/realistic/people.js';
import { palette } from '../../src/world/look.js';
import { getStyle } from '../../src/styles/index.js';
import { handCrowd } from './hand-walk.js';

const box = () => {
  const g = new THREE.BoxGeometry(0.3, 1, 0.2).translate(0, 0.5, 0).toNonIndexed(), n = g.attributes.position.count;
  for (const name of ['aPart', 'aRole', 'aOpt']) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
};

// walkers on a line going away north from a camera at eye height at the origin, at the distances given
function scene(distances, { realistic = true, near = 12, mid = 20, cap = 60, more } = {}) {
  const crowd = handCrowd(cap, distances.length);
  distances.forEach((d, i) => { crowd.x[i] = crowd.px[i] = 0; crowd.z[i] = crowd.pz[i] = -d; });
  more?.(crowd);
  const spot = realistic ? peopleSpot(cap) : undefined;
  const people = createPeople({ crowd, palette, makeMaterial: realistic ? peopleMaterial : undefined, spot, near, mid, shape: box });
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000);
  camera.position.set(0, 1.7, 0);
  people.update(camera);
  const meshes = people.object.children.filter((m) => m !== spot?.object);
  return { crowd, people, camera, spot, meshes, counts: meshes.map((m) => (m.visible ? m.geometry.instanceCount : 0)) };
}

// the 16 numbers of the instance in place k of a level's mesh
const instance = (mesh, k) => {
  const data = mesh.geometry.attributes.aPlace.data.array;
  return Array.from(data.slice(16 * k, 16 * k + 16));
};

test('at most 4 meshes, Classic 2', () => {
  const real = scene([3, 25, 80]);
  assert.equal(real.people.object.children.length, 4);
  assert.deepEqual(real.counts, [1, 1, 1]);
  assert.equal(real.spot.object.geometry.instanceCount, 3);
  const classic = scene([3, 25, 80], { realistic: false });
  assert.equal(classic.people.object.children.length, 2);
  assert.deepEqual(classic.counts, [2, 1], 'mid and far only');
  for (const m of [...real.people.object.children, ...classic.people.object.children]) {
    assert.ok(!m.frustumCulled && !m.userData.cast && !m.userData.depth, 'never culled as a whole, and no caster');
  }
});

test('slots full: the next level, the nearest first', () => {
  const s = scene([10, 4, 8, 6, 12], { near: 2, mid: 2 });
  assert.deepEqual(s.counts, [2, 2, 1]);
  assert.deepEqual([instance(s.meshes[0], 0)[2], instance(s.meshes[0], 1)[2]], [-4, -6]);
  assert.deepEqual([instance(s.meshes[1], 0)[2], instance(s.meshes[1], 1)[2]], [-8, -10]);
  assert.equal(instance(s.meshes[2], 0)[2], -12);
});

test('a slot is kept until another is a metre nearer', () => {
  const s = scene([8, 8.6], { near: 1 });
  assert.equal(instance(s.meshes[0], 0)[2], -8);
  s.crowd.z[1] = s.crowd.pz[1] = -7.6;
  s.people.update(s.camera);
  assert.equal(instance(s.meshes[0], 0)[2], -8);
  s.crowd.z[1] = s.crowd.pz[1] = -6.5;
  s.people.update(s.camera);
  assert.equal(instance(s.meshes[0], 0)[2], -6.5);
});

test('between two levels both are drawn, each in its own pixels', () => {
  // the camera is 0.845 m above the middle of the walker
  const s = scene([Math.sqrt(15 ** 2 - 0.845 ** 2)]);
  assert.deepEqual(s.counts, [1, 1, 0]);
  const [lo, hi] = instance(s.meshes[0], 0).slice(14), [lo2, hi2] = instance(s.meshes[1], 0).slice(14);
  assert.ok(lo === 0 && Math.abs(hi - 0.5) < 0.01 && lo2 === hi && hi2 === 1, `${lo} ${hi}, ${lo2} ${hi2}`);
  const far = scene([Math.sqrt(40 ** 2 - 0.845 ** 2)], { realistic: false, more: (c) => { c.fade[0] = 0.5; } });
  assert.deepEqual(far.counts, [1, 1]);
  const a = instance(far.meshes[0], 0).slice(14), b = instance(far.meshes[1], 0).slice(14);
  assert.ok(a[0] === 0 && Math.abs(a[1] - 0.25) < 0.01 && b[0] === a[1] && b[1] === 0.5, `${a}, ${b}`);
});

test('only visible ones are packed and counted', () => {
  const s = scene([20, -20, 0.3, 20, 20], { more: (c) => { c.x[3] = c.px[3] = 200; c.fade[4] = 0; c.height[0] = 1.6; } });
  assert.deepEqual(s.counts, [0, 1, 0]); // behind, too close to the camera, out to the side and faded away are left out
  assert.equal(s.spot.object.geometry.instanceCount, 1);
  assert.ok(Math.abs(instance(s.meshes[1], 0)[6] - 1.6) < 1e-6);
  s.crowd.count = 0;
  s.people.update(s.camera);
  assert.ok(s.people.object.children.every((m) => !m.visible));
});

test('a walker is drawn between its last step and this one, its stride with it', () => {
  const s = scene([20], {
    more: (c) => {
      c.alpha = 0.25; c.phase[0] = 0.5; c.pz[0] = -20 + 0.04; c.pyaw[0] = 3.1; c.yaw[0] = -3.1; c.py[0] = 0.1; c.look.set([3, 2, 4, 6, 1, 7]);
    },
  });
  const v = instance(s.meshes[1], 0);
  assert.ok(Math.abs(v[2] - (-20 + 0.04 * 0.75)) < 1e-5 && Math.abs(v[1] - 0.075) < 1e-6, `${v}`);
  assert.ok(Math.abs(v[3] - (3.1 + 0.25 * (2 * Math.PI - 6.2))) < 1e-5, `the short way round: ${v[3]}`);
  assert.ok(Math.abs(v[4] - (0.5 - 0.75 * 0.04 / (0.8 * 1.71))) < 1e-6, `phase ${v[4]}`);
  assert.deepEqual(v.slice(8, 14), [3, 2, 4, 6, 1, 7]);
});

test('colours come from the style', () => {
  const s = scene([5]), u = s.meshes[0].material.uniforms.uColour.value, p = getStyle('classic').palette.people;
  const want = [...p.skin, ...p.hair, ...p.top, ...p.trousers, ...p.shoes, ...p.bag, p.eyes];
  assert.deepEqual([p.skin.length, p.hair.length, p.top.length, p.trousers.length, p.shoes.length, p.bag.length], [8, 6, 8, 3, 3, 3]);
  assert.equal(u.length, want.length);
  want.forEach((hex, i) => assert.ok(u[i].equals(new THREE.Color(hex)), `colour ${i}`));
});

test('a full crowd of the real figure stays under 30,000 triangles', () => {
  const crowd = handCrowd(60);
  for (let i = 0; i < 60; i++) { crowd.x[i] = crowd.px[i] = (i % 5) - 2; crowd.z[i] = crowd.pz[i] = -3 - i; }
  const spot = peopleSpot(60), people = createPeople({ crowd, palette, makeMaterial: peopleMaterial, spot, near: 12, mid: 20 });
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000);
  camera.position.set(0, 1.7, 0);
  people.update(camera);
  let triangles = 0;
  for (const { geometry, visible } of people.object.children) if (visible) triangles += geometry.instanceCount * geometry.index.count / 3;
  assert.ok(triangles > 10_000 && triangles <= 30_000, `${triangles}`);
});

test('no allocation per update', () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const s = scene(Array.from({ length: 60 }, (_, i) => 2 + i * 1.7), { more: (c) => { c.alpha = 0.5; } });
  for (let i = 0; i < 3000; i++) s.people.update(s.camera);
  let best = Infinity;
  for (let run = 0; run < 5; run++) {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 100; i++) s.people.update(s.camera);
    best = Math.min(best, process.memoryUsage().heapUsed - before);
  }
  assert.ok(best < 60_000, `${best} bytes over 100 updates`); // about 34 kB as it is; one small object a walker is over 100 kB
});

test('the shader eases the sole and the hip by amp twice, as the walk is made for', () => {
  // people-gait.js: taken in a straight line, a toe dips some 5 cm into the ground while the legs ease together
  const { vertexShader } = scene([5]).meshes[0].material;
  assert.match(vertexShader, /float rise = mix\([\d.]+, pose\.w, amp \* amp\) - [\d.]+;/);
  assert.match(vertexShader, /float sole = foot \* amp \* amp;/);
});
