import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WALK_FLAG_BITS as F, decodeWalk } from '../../src/shared/walk-graph.js';
import { denseWalk, handWalk, walkGraphOf } from './hand-walk.js';

test('the flags are distinct bits', () => {
  assert.deepEqual(F, { STEPS: 1, CROSSING: 2, BRIDGE: 4, PASSAGE: 8, NOSTAND: 16, KEEP: 32, DOOR_A: 64, DOOR_B: 128, HALL: 256 });
});

test('a graph decodes and finds the edges near a point', () => {
  // one bent walk of 30 m that climbs 3 m, and a spur off its end
  const g = walkGraphOf([
    { pts: [[0, 0, 0], [20, 0, 2], [20, -10, 3]], w: 2.5, flags: F.STEPS, weight: 80 },
    { pts: [[20, -10, 3], [20, -40, 3]] },
  ]);
  assert.equal(g.edges.length, 2);
  assert.deepEqual([...g.nodes], [0, 0, 0, 20, 3, -10, 20, 3, -40]); // x, y, z a node, in metres
  const [e, spur] = g.edges;
  assert.deepEqual([e.a, e.b, e.width, e.flags, e.weight], [0, 1, 2.5, F.STEPS, 0.8]);
  assert.ok(e.pts instanceof Float32Array);
  assert.deepEqual([...e.pts.slice(0, 3)], [0, 0, 0]);
  assert.deepEqual([...e.pts.slice(-3)], [20, 3, -10]);
  for (let i = 3; i < e.pts.length; i += 3) assert.ok(Math.hypot(e.pts[i] - e.pts[i - 3], e.pts[i + 2] - e.pts[i - 1]) <= 8 + 1e-5);
  assert.ok(Math.abs(e.len - 30) < 1e-4, `len is in plan: ${e.len}`);
  assert.ok(Math.abs(spur.len - 30) < 1e-4);
  assert.deepEqual([g.at(0), g.at(1), g.at(2)], [[0], [0, 1], [1]]);

  const out = [99]; // emptied first
  assert.equal(g.near(10, 3, 5, out), out);
  assert.deepEqual(out, [0]);
  assert.deepEqual(g.near(10, 6, 5, out), []);
  assert.deepEqual(g.near(21, -10, 2, out).sort(), [0, 1]);
  assert.deepEqual(g.near(23, -25, 3, out), [1]);
  assert.deepEqual(g.near(0, 0, 500, out).sort(), [0, 1]); // each once
});

test('near agrees with a scan of every edge', () => {
  const g = denseWalk(), out = [];
  const far = (e, x, z) => {
    let best = Infinity;
    for (let i = 3; i < e.pts.length; i += 3) {
      const ax = e.pts[i - 3], az = e.pts[i - 1], dx = e.pts[i] - ax, dz = e.pts[i + 2] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  for (const [x, z, r] of [[0, 0, 120], [-70.5, 63, 7], [200, 200, 50], [-64, -64, 0.5]]) {
    const want = g.edges.flatMap((e, i) => (far(e, x, z) <= r ? [i] : []));
    assert.deepEqual(g.near(x, z, r, out).sort((a, b) => a - b), want, `${x}, ${z}, ${r}`);
  }
});

test('the hand place joins up, and another version is refused', () => {
  const { json, graph } = handWalk();
  assert.ok(graph.edges.every((e) => e.len > 1 && e.len <= 100));
  // all one piece
  const seen = new Set([0]), todo = [0];
  while (todo.length) {
    const e = graph.edges[todo.pop()];
    for (const id of [...graph.at(e.a), ...graph.at(e.b)]) if (!seen.has(id)) { seen.add(id); todo.push(id); }
  }
  assert.equal(seen.size, graph.edges.length);
  assert.throws(() => decodeWalk({ ...json, v: 2 }));
});
