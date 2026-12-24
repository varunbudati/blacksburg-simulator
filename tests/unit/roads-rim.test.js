import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meetPlain } from '../../tools/lib/roads/rim.mjs';

// Two tiles side by side, tx 0 and 1, and a third below the first; the rest of the rectangle holds plain land.
const KEYS = new Set(['0_0', '1_0', '0_1']);
const NX = 193, NZ = 129; // 4 m nodes over 768 m by 512 m
const node = (x, z) => (z / 4) * NX + x / 4;
function land(height) {
  const h = new Int16Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) h[j * NX + i] = Math.round(height(i * 4, j * 4) * 100);
  return Object.assign(h, { minX: 0, minZ: 0, nx: NX, nz: NZ });
}
// How far the north edge, z = 0, is off the straight lines between its 16 m nodes, in cm.
const offLine = (h, x0, x1) => {
  let worst = 0;
  for (let x = x0; x < x1; x += 4) { const a = x - (x % 16), u = (x - a) / 16; worst = Math.max(worst, Math.abs(h[node(a, 0)] * (1 - u) + h[node(a + 16, 0)] * u - h[node(x, 0)])); }
  return worst;
};
// A road that crosses the north edge at x = 100, 3 m under the land and 12 m wide, or 2 m over it.
const crossed = (by) => land((x, z) => (Math.abs(x - 100) <= 6 && z < 200 ? 20 + by : 20));

test('land that no road has moved stays as it is', () => {
  const h = land((x, z) => 20 + z / 50), before = h.slice();
  meetPlain(h, KEYS);
  assert.deepEqual([...h], [...before]);
});

test('beside plain land the edge lies on the straight line between the 16 m nodes, over and under a road', () => {
  for (const by of [-3, 2]) {
    const h = crossed(by);
    assert.ok(offLine(h, 0, 512) > 100);
    meetPlain(h, KEYS);
    assert.ok(offLine(h, 0, 512) <= 1, `${by}: ${offLine(h, 0, 512)} cm`);
  }
});

test('the ground is only ever lowered, so that none comes up through a road', () => {
  for (const by of [-3, 2]) {
    const h = crossed(by), before = h.slice();
    meetPlain(h, KEYS);
    assert.ok(h.every((v, k) => v <= before[k]));
  }
});

test('from an edge that came down the ground rises like a bank, and further in it stays', () => {
  const h = crossed(-3), before = h.slice();
  meetPlain(h, KEYS);
  for (let x = 0; x <= 252; x += 4) {
    for (let z = 0; z < 60; z += 4) if (h[node(x, z)] < before[node(x, z)]) assert.ok(h[node(x, z + 4)] - h[node(x, z)] <= 4 / 1.5 * 100 + 1, `${x}, ${z}`);
    for (let z = 32; z <= 256; z += 4) assert.equal(h[node(x, z)], before[node(x, z)], `${x}, ${z}`);
  }
});

test('an edge between two tiles with files is left alone', () => {
  const h = land((x) => (Math.abs(x - 256) <= 6 ? 17 : 20)), before = h.slice(); // a ditch down the edge of 0_0 and 1_0
  meetPlain(h, KEYS);
  for (let z = 40; z <= 220; z += 4) assert.equal(h[node(256, z)], before[node(256, z)], `z ${z}`);
});

test('at the corner of an edge both sides hold', () => {
  const h = land((x, z) => (x > 490 && z > 236 && x < 508 && z <= 256 ? 15 : 20));
  meetPlain(h, KEYS); // the south edge of 1_0 lies beside plain land, and so does its east edge
  let worst = 0;
  for (let x = 256; x < 512; x += 4) { const a = x - (x % 16), u = (x - a) / 16; worst = Math.max(worst, Math.abs(h[node(a, 256)] * (1 - u) + h[node(a + 16, 256)] * u - h[node(x, 256)])); }
  for (let z = 0; z < 256; z += 4) { const a = z - (z % 16), u = (z - a) / 16; worst = Math.max(worst, Math.abs(h[node(512, a)] * (1 - u) + h[node(512, a + 16)] * u - h[node(512, z)])); }
  assert.ok(worst <= 1, `${worst} cm`);
});

test('the edge beside plain land is marked, so that nothing later takes it off its lines', () => {
  const h = crossed(-3);
  meetPlain(h, KEYS);
  for (let x = 0; x <= 512; x += 4) assert.ok(h.held.has(node(x, 0)), `${x}`);
  assert.ok(!h.held.has(node(256, 128)), 'between two tiles with files there is no plain land');
});
