import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Mesh3 } from '../../src/landmarks/shared.js';
import { toLocal } from '../../src/landmarks/war-memorial.js';
import { relief } from '../../src/landmarks/war-memorial-relief.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import style from '../../src/styles/realistic.js';
import { built } from './landmark-ground.js';

const material = new THREE.MeshBasicMaterial();
const dress = detail => landmarkDress(style, detail, material);
const FRAME = { ox: 141.15, oz: -128.25, cos: 0.775, sin: 0.632, y0: 0 };
const LEVELS = [['detailed', 1], ['smooth', 0]];

// The memorial with some of its hooks left empty, to say what the others add.
const without = (detail, ...hooks) => {
  const d = dress(detail);
  d.memorial = Object.fromEntries(Object.entries(d.memorial).filter(([name]) => !hooks.includes(name)));
  return built('memorial', d);
};
// Every call of one hook, as the model makes them.
function calls(hook) {
  const d = dress(1), seen = [];
  d.memorial = { [hook]: (...args) => seen.push(args) };
  built('memorial', d);
  return seen;
}
const points = M => Array.from({ length: M.P.length / 3 }, (_, i) => [...toLocal(M.P[3 * i], M.P[3 * i + 2]), M.P[3 * i + 1]]);
// How far a point lies from the segment p-q of the plan.
const apart = ([a, b], p, q) => {
  const da = q[0] - p[0], db = q[1] - p[1], t = Math.max(0, Math.min(1, ((a - p[0]) * da + (b - p[1]) * db) / (da * da + db * db)));
  return Math.hypot(a - p[0] - da * t, b - p[1] - db * t);
};

test('at most 16,000 triangles detailed and 12,000 smooth, in one mesh', () => {
  for (const [name, detail] of LEVELS) {
    const triangles = built('memorial', dress(detail)).index.count / 3;
    assert.ok(triangles <= (detail ? 16_000 : 12_000), `${name}: ${triangles}`);
  }
});

test('the copings, the door, the ledges and the steps have more shape than Classic gives them', () => {
  for (const hook of ['coping', 'nosing', 'contact', 'extras']) {
    const all = without(1).index.count, fewer = without(1, hook).index.count;
    // the coping replaces a block of its own, the others only add
    assert.ok(all > fewer, `${hook}: ${all / 3} triangles with it, ${fewer / 3} without`);
  }
});

test('the carvings have the same vertices as in Classic', () => {
  const C = new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : new THREE.Color(0.5, 0.5, 0.5)) });
  const key = (P, i) => [0, 1, 2].map(k => Math.fround(P[i + k]).toFixed(3)).join(' ');
  const carved = new Mesh3(FRAME);
  relief(carved, C, 1, [20.4, 8, 10.8], true, 1);
  relief(carved, C, -1, [11.1, 6.45, 9.3], false, 7);
  for (const [name, detail] of LEVELS) {
    const P = built('memorial', dress(detail)).attributes.position.array, all = new Set();
    for (let i = 0; i < P.length; i += 3) all.add(key(P, i));
    let gone = 0;
    for (let i = 0; i < carved.P.length; i += 3) if (!all.has(key(carved.P, i))) gone++;
    assert.equal(gone, 0, name);
  }
});

test('the nosings stay at the edges of their treads', () => {
  const found = calls('nosing');
  assert.ok(found.length > 100, `${found.length}`);
  const { nosing } = dress(1).memorial;
  for (const [, C, p, q, h] of found) {
    const M = new Mesh3(FRAME, dress(1));
    nosing(M, C, p, q, h);
    for (const [a, b, y] of points(M)) assert.ok(apart([a, b], p, q) < 0.03 && y <= h + 1e-6 && y > h - 0.06, `${[a, b, y]} from the edge ${p} ${q} at ${h}`);
  }
});

test('the copings keep within the plan and the heights of the caps they replace', () => {
  const found = calls('coping');
  assert.ok(found.length > 15, `${found.length}`);
  for (const [, detail] of LEVELS) {
    for (const [, C, plan, h0, top] of found) {
      const M = new Mesh3(FRAME, dress(detail));
      dress(detail).memorial.coping(M, C, plan, h0, top);
      const mid = plan.reduce(([a, b], p) => [a + p[0] / plan.length, b + p[1] / plan.length], [0, 0]);
      for (const [a, b, y] of points(M)) {
        assert.ok(y >= h0 - 1e-6 && y <= top + 1e-6, `${y} of ${h0} to ${top}`);
        // on the inner side of every edge of the plan
        plan.forEach((p, i) => {
          const q = plan[(i + 1) % plan.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const side = (x, z) => ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0])) / l;
          assert.ok(side(a, b) * Math.sign(side(...mid)) > -1e-3, `${[a, b]} outside ${p} ${q}`);
        });
      }
    }
  }
});

test('what is added under a ledge or round the door stands out little', () => {
  for (const [, C, face, s0, s1, h] of calls('contact')) {
    const M = new Mesh3(FRAME, dress(1));
    dress(1).memorial.contact(M, C, face, s0, s1, h);
    for (let i = 0; i < M.P.length; i += 3) assert.ok(M.P[i + 1] <= h + 1e-6 && M.P[i + 1] > h - 0.25);
    const [o, n] = [face.at(0, 0, 0), face.out];
    for (const [a, b] of points(M)) assert.ok((a - o[0]) * n[0] + (-b - o[2]) * n[2] < 0.2, `${[a, b]}`);
  }
  const M = new Mesh3(FRAME, dress(1)), [[, C, L]] = calls('extras');
  dress(1).memorial.extras(M, C, L);
  assert.ok(M.P.length > 0);
  for (const [a, b] of points(M)) assert.ok(a > -0.12 && a < 0.001 && Math.abs(b) < 2.4, `${[a, b]}`);
});
