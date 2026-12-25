import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkTable, footTable } from '../../src/shared/people-gait.js';
import { BODY } from '../../src/shared/people-look.js';
import { PEOPLE } from '../../src/shared/crowd.js';

const walk = walkTable(), foot = footTable(), CYCLE = 2 * PEOPLE.stepLen; // in shares of the height
const L1 = BODY.hipY - BODY.kneeY, L2 = BODY.kneeY - BODY.ankleY;

// As the shader reads them: linear between rows, wrapping.
function read(table, stride, col, phase) {
  const u = (phase - Math.floor(phase)) * 32, i = Math.floor(u) % 32, j = (i + 1) % 32, w = u - Math.floor(u);
  return table[stride * i + col] * (1 - w) + table[stride * j + col] * w;
}

// One leg at `phase`: the knee, the ankle, and the sole's two ends, forward of the hip and above the ground.
function leg(phase, amp = 1) {
  const hip = read(walk, 4, 0, phase) * amp, knee = read(walk, 4, 1, phase) * amp, pitch = read(foot, 1, 0, phase) * amp * amp;
  const y = BODY.hipY + (read(walk, 4, 3, phase) - BODY.hipY) * amp * amp;
  const kneeAt = [L1 * Math.sin(hip), y - L1 * Math.cos(hip)];
  const ankle = [kneeAt[0] + L2 * Math.sin(hip - knee), kneeAt[1] - L2 * Math.cos(hip - knee)];
  const end = (f, up) => [ankle[0] + f * Math.cos(pitch) - up * Math.sin(pitch), ankle[1] + f * Math.sin(pitch) + up * Math.cos(pitch)];
  return { ankle, heel: end(-BODY.heelZ, -BODY.ankleY), toe: end(-BODY.toeZ, -BODY.ankleY) };
}

test('a planted sole moves under 1 cm over a stance at every height', () => {
  for (const height of [1.55, 1.71, 1.92]) {
    // the sole is on its heel, then flat, then on its toe: whatever touches stays where it was in the world
    for (const [end, from, to] of [['heel', 0, 0.25], ['toe', 0.1, PEOPLE.duty]]) {
      const at = [], up = [];
      for (let k = 0; k <= 200; k++) {
        const p = from + (to - from) * k / 200, point = leg(p)[end];
        at.push((point[0] + p * CYCLE) * height);
        up.push(point[1] * height);
      }
      const slid = Math.max(...at) - Math.min(...at);
      assert.ok(slid < 0.01, `${end} at ${height} m slid ${slid}`);
      assert.ok(Math.max(...up) < 0.01, `${end} at ${height} m lifted ${Math.max(...up)}`);
    }
  }
});

test('no foot below ground', () => { // walking, and (to about 1 cm) while the legs ease together or apart
  for (const amp of [0, 0.25, 0.5, 0.65, 0.75, 0.9, 1]) {
    for (let k = 0; k < 640; k++) {
      const { heel, toe } = leg(k / 640, amp);
      assert.ok(Math.min(heel[1], toe[1]) > -0.007, `phase ${k / 640}, amp ${amp}: ${Math.min(heel[1], toe[1])}`);
    }
  }
});

test('the swinging foot clears the ground and passes the standing one', () => {
  for (let k = 0; k <= 100; k++) {
    const p = 0.64 + 0.28 * k / 100, { heel, toe } = leg(p);
    assert.ok(Math.min(heel[1], toe[1]) > 0.006, `phase ${p}: ${Math.min(heel[1], toe[1])}`);
  }
});

test('hip bob under 0.04 H, the same for both legs', () => {
  const ys = [...Array(32)].map((_, i) => walk[4 * i + 3]);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.04);
  assert.ok(Math.max(...ys) <= BODY.hipY + 1e-6);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(ys[i] - ys[i + 16]) < 1e-6);
});

test('knees bend one way, and arms go against legs', () => {
  for (let i = 0; i < 32; i++) assert.ok(walk[4 * i + 1] >= 0, `row ${i}: ${walk[4 * i + 1]}`);
  assert.ok(walk[0] > 0.2 && walk[2] < -0.1, 'at heel strike the leg is forward and its arm back');
  assert.ok(walk[4 * 16] < 0 && walk[4 * 16 + 2] > 0.1);
});

test('no joint jumps from one row to the next', () => {
  for (let i = 0; i < 32; i++) {
    const j = (i + 1) % 32;
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(walk[4 * i + c] - walk[4 * j + c]) < 0.35, `row ${i}, column ${c}`);
    assert.ok(Math.abs(foot[i] - foot[j]) < 0.35, `row ${i}, foot`);
  }
});
