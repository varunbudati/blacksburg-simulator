// The shape the Realistic look adds to Burruss Hall (src/realistic/burruss.js), on made-up ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Mesh3, front } from '../../src/landmarks/shared.js';
import { SILL, toLocal, toWorld } from '../../src/landmarks/burruss-hall.js';
import { overlaps } from './overlaps.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import { FINISH } from '../../src/realistic/surfaces.js';
import burruss from '../../src/realistic/burruss.js';
import style from '../../src/styles/realistic.js';
import { built, heightAt } from './landmark-ground.js';

const material = new THREE.MeshBasicMaterial();
const dress = detail => landmarkDress(style, detail, material);
const made = new Map();
const dressed = detail => {
  if (!made.has(detail)) made.set(detail, built('burruss', dress(detail)));
  return made.get(detail);
};

test('the shape keeps within 40,000 triangles detailed and 20,000 smooth', () => {
  const fine = dressed(1).index.count / 3, smooth = dressed(0).index.count / 3;
  assert.ok(fine <= 40_000 && fine > 14_000, `${fine} detailed`);
  assert.ok(smooth <= 20_000 && smooth < fine, `${smooth} smooth`);
});

// Every window the model asks for, as the arguments of the hook.
function windowCalls() {
  const d = dress(1), calls = [];
  d.burruss = { ...burruss, window: (...args) => { calls.push(args); burruss.window(...args); } };
  built('burruss', d);
  return calls;
}

// One window on a flat wall facing -d, so that p is -d: its glass and its stone.
function alone(detail, args) {
  const M = new Mesh3({ ox: 0, oz: 0, cos: 1, sin: 0, y0: 0 }, dress(detail)), [, C, , , w, sill, head, opts] = args;
  burruss.window(M, C, front(0), 0, w, sill, head, opts);
  const glass = [], stone = [];
  for (const i of new Set(M.I)) {
    const v = { x: M.P[3 * i], y: M.P[3 * i + 1], p: M.P[3 * i + 2], uv: M.F.slice(4 * i, 4 * i + 4) };
    (M.M[3 * i + 1] === FINISH.pane ? glass : stone).push(v);
  }
  return { M, glass, stone };
}

test('every window has a surround proud of its glass, by no more than 0.08 m', () => {
  const calls = windowCalls();
  assert.ok(calls.length > 200, `${calls.length}`);
  for (const detail of [0, 1]) {
    for (const args of calls) {
      const { glass, stone } = alone(detail, args);
      assert.ok(glass.length >= 4 && stone.length >= 8, `${glass.length} of glass, ${stone.length} of stone`);
      const pane = Math.max(...glass.map(v => v.p)), proud = Math.max(...stone.map(v => v.p));
      assert.ok(pane >= 0.029, `glass ${pane} off the wall`);
      assert.ok(proud > pane + 0.03 && proud <= pane + 0.0801, `surround ${proud}, glass ${pane}`);
    }
  }
});

test('each wing bay has three lights', () => {
  const bays = windowCalls().filter(args => args[4] === 1.95);
  assert.equal(bays.length, 24);
  for (const args of bays) {
    for (const detail of [0, 1]) {
      // the lights, by where their panes' left edges are along the wall
      const lights = new Set(alone(detail, args).glass.map(v => (v.x - v.uv[0]).toFixed(2)));
      assert.equal(lights.size, 3, [...lights].join(' '));
    }
  }
});

// The distance from a point to the nearest of Classic's triangles, looked up by the square metre.
function nearClassic() {
  const g = built('burruss'), P = g.attributes.position, I = g.index.array, cells = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const tri = new THREE.Triangle(...[0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(P, I[t + k])));
    const box = new THREE.Box3().setFromPoints([tri.a, tri.b, tri.c]).expandByScalar(0.25);
    for (let x = Math.floor(box.min.x); x <= box.max.x; x++) {
      for (let z = Math.floor(box.min.z); z <= box.max.z; z++) {
        const key = `${x} ${z}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(tri);
      }
    }
  }
  const to = new THREE.Vector3();
  return p => Math.min(Infinity, ...(cells.get(`${Math.floor(p.x)} ${Math.floor(p.z)}`) ?? []).map(t => t.closestPointToPoint(p, to).distanceTo(p)));
}

test('below 2.5 m nothing reaches more than 0.25 m past what Classic draws', () => {
  const far = nearClassic(), p = new THREE.Vector3();
  for (const detail of [0, 1]) {
    const g = dressed(detail), P = g.attributes.position, bad = [];
    for (const i of new Set(g.index.array)) {
      p.fromBufferAttribute(P, i);
      const [u, d] = toLocal(p.x, p.z);
      // the floor under the figure: the ground, or the landing at the door
      const floor = Math.abs(u) < 5.7 && d < 1 && d > -2.5 ? SILL : heightAt(p.x, p.z);
      if (p.y > floor + 2.5) continue;
      const gap = far(p);
      if (gap > 0.25) bad.push(`u ${u.toFixed(2)} d ${d.toFixed(2)} h ${(p.y - SILL).toFixed(2)}: ${gap.toFixed(2)}`);
    }
    assert.deepEqual(bad.slice(0, 5), [], `${bad.length} points`);
  }
});

test('out on the lawn in front nothing is drawn but the one bastion', () => {
  for (const detail of [0, 1]) {
    const P = dressed(detail).attributes.position, others = [];
    for (let i = 0; i < P.count; i++) {
      const [u, d] = toLocal(P.getX(i), P.getZ(i));
      if (d < -23.05 && !(Math.abs(u) <= 4.55 && d >= -31.75 && d <= -30.65)) others.push(`${u.toFixed(1)}, ${d.toFixed(1)}`);
    }
    assert.deepEqual(others.slice(0, 5), [], `${others.length} vertices`);
  }
});

test('windings match normals, and building twice gives the same bytes', () => {
  for (const detail of [0, 1]) {
    const g = dressed(detail), P = g.attributes.position, N = g.attributes.normal, I = g.index.array;
    let wrong = 0;
    const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
    for (let t = 0; t < I.length; t += 3) {
      a.fromBufferAttribute(P, I[t]); b.fromBufferAttribute(P, I[t + 1]).sub(a); c.fromBufferAttribute(P, I[t + 2]).sub(a);
      n.fromBufferAttribute(N, I[t]);
      if (b.cross(c).normalize().dot(n) < -0.01) wrong++;
    }
    assert.equal(wrong, 0);
    const again = built('burruss', dress(detail));
    for (const name of ['position', 'normal', 'color', 'aFac', 'aMat']) assert.deepEqual(again.attributes[name].array, g.attributes[name].array, name);
    assert.deepEqual(again.index.array, g.index.array);
  }
});

// Depth is coarse from across the Drillfield, so faces a few millimetres apart fight there.
test('no two faces of the entrance that look out lie within a centimetre over each other', () => {
  const [[x0, z0], [x1, z1]] = [toWorld(0, 0), toWorld(0, -1)], out = [x1 - x0, 0, z1 - z0];
  for (const detail of [0, 1]) {
    const bad = overlaps(dressed(detail), toLocal, 0.011)
      .filter(f => Math.abs(f.a) < 6 && f.b < 0 && f.h > SILL && f.h < SILL + 13 && f.n[0] * out[0] + f.n[2] * out[2] > 0.5);
    const list = bad.map(f => `u ${f.a.toFixed(2)} d ${f.b.toFixed(2)} h ${(f.h - SILL).toFixed(2)}: ${f.area.toFixed(3)} m2`);
    assert.deepEqual(list.slice(0, 12), [], `${bad.length} pairs`);
  }
});

test('the lights of the door are dark glass with dark bars', () => {
  for (const detail of [0, 1]) {
    const g = dressed(detail), P = g.attributes.position, M = g.attributes.aMat, scales = [];
    for (let i = 0; i < P.count; i++) {
      const [u, d] = toLocal(P.getX(i), P.getZ(i));
      if (Math.abs(u) < 1.8 && d > -0.06 && d < -0.02 && P.getY(i) < SILL + 4.7 && M.getY(i) === FINISH.pane) scales.push(M.getZ(i));
    }
    assert.ok(scales.length >= 40, `${scales.length}`);
    assert.deepEqual([...new Set(scales)], [0]);
  }
});

test('the underside of the door arch is lit as it curves', () => {
  const g = dressed(1), P = g.attributes.position, N = g.attributes.normal, normals = new Set();
  for (let i = 0; i < P.count; i++) {
    const [u, d] = toLocal(P.getX(i), P.getZ(i)), h = P.getY(i) - SILL;
    // the underside ends here, just behind the doors
    if (Math.abs(u) <= 1.7501 && Math.abs(d + 0.02) < 1e-3 && h > 3.54 && N.getY(i) < -0.01) normals.add(N.getY(i).toFixed(3));
  }
  assert.ok(normals.size >= 8, [...normals].join(' '));
});

test('the mullions of a window stand on its sill', () => {
  const calls = windowCalls().filter(args => args[4] === 1.95);
  for (const args of calls) {
    const [, , , s, w, sill] = args, { stone } = alone(1, args);
    for (const at of [-w / 6, w / 6]) {
      const foot = Math.min(...stone.filter(v => Math.abs(v.x - at) < 0.08 && Math.abs(v.p - 0.08) < 1e-6).map(v => v.y));
      assert.ok(Math.abs(foot - (sill - 0.045)) < 1e-6, `${foot} under a sill at ${sill}, window at ${s}`);
    }
  }
});
