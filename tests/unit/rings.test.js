import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stitchRings, assignHoles } from '../../tools/lib/rings.mjs';
import { ringArea } from '../../src/shared/poly.js';

// A 10 x 10 square cut into three open ways that share end nodes.
const wayA = { role: 'outer', pts: [0, 0, 5, 0, 10, 0] };
const wayB = { role: 'outer', pts: [10, 0, 10, 10] };
const wayC = { role: 'outer', pts: [10, 10, 0, 10, 0, 0] };
const reversePts = (flat) => {
  const out = [];
  for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i], flat[i + 1]);
  return out;
};

test('three open ways stitch into one closed ring in any order and direction', () => {
  const orders = [[wayA, wayB, wayC], [wayC, wayA, wayB], [wayB, wayC, wayA]];
  for (const order of orders) {
    for (const flip of [false, true]) {
      const ways = order.map((w, i) => ({ role: w.role, pts: flip && i === 1 ? reversePts(w.pts) : w.pts }));
      const { outers, inners, dropped } = stitchRings(ways);
      assert.equal(outers.length, 1);
      assert.equal(inners.length, 0);
      assert.equal(dropped, 0);
      assert.equal(outers[0].length, 2 * 5); // 5 distinct points: the closing point is not repeated
      assert.equal(Math.abs(ringArea(outers[0])), 100);
    }
  }
});

test('two outers and one inner: the inner goes to the outer that contains it', () => {
  const sq = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s];
  const ways = [
    { role: 'outer', pts: [...sq(0, 0, 10), 0, 0] },
    { role: 'outer', pts: [...sq(100, 100, 10), 100, 100] },
    { role: 'inner', pts: [...sq(102, 102, 3), 102, 102] },
  ];
  const { outers, inners, dropped } = stitchRings(ways);
  assert.equal(outers.length, 2);
  assert.equal(inners.length, 1);
  assert.equal(dropped, 0);
  const groups = assignHoles(outers, inners);
  assert.equal(groups.length, 2);
  const withHole = groups.filter((g) => g.length === 2);
  assert.equal(withHole.length, 1);
  assert.equal(Math.abs(ringArea(withHole[0][0])), 100);
  assert.equal(Math.abs(ringArea(withHole[0][1])), 9);
});

test('ways that cannot close are counted in dropped and not returned', () => {
  const ways = [wayA, wayB, wayC, { role: 'outer', pts: [50, 50, 60, 50, 60, 60] }, { role: 'outer', pts: [80, 80, 90, 90] }];
  const { outers, dropped } = stitchRings(ways);
  assert.equal(outers.length, 1);
  assert.equal(dropped, 2);
});
