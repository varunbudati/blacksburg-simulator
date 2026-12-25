// The heights the bake solves for roads that lie on each other (tools/lib/roads/grade.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drivable } from '../../tools/lib/roads/grade.mjs';
import { CLASSES, makeLine, sample } from '../../src/shared/road.js';

// Two streets that lie side by side near one end of the first, which goes on at both ends into
// streets that are not solved; the second is `dy` m higher. -> the first street's height at its two ends
function ends(dy) {
  const nodes = new Map(), edges = [];
  const street = (a, b, x0, x1, z, y) => {
    const x = Array.from({ length: (x1 - x0) / 2 + 1 }, (_, i) => x0 + 2 * i), all = (v) => x.map(() => v);
    const e = { a, b, way: edges.length, cls: CLASSES.indexOf('residential'), flags: 0, line: makeLine(x, all(z), all(y), all(3), all(3), 0), trim: [0, 0] };
    edges.push(e);
    [a, b].forEach((id, end) => (nodes.get(id) ?? nodes.set(id, { id, arms: [] }).get(id)).arms.push({ edge: e, end }));
    return e;
  };
  const first = street(1, 2, 0, 100, 0, 0);
  street(3, 4, 70, 90, 4, dy);
  street(5, 1, -40, 0, 0, 0);
  street(2, 6, 100, 140, 0, 0);
  drivable({ edges, nodes }, { junctions: { list: [] }, mouths: [], crossings: [], ground: { at: () => 0 }, inLot: () => false });
  return [sample(first.line, 0).y, sample(first.line, 100).y];
}

test('a street that goes on past what is solved is not let down there, and may still come up', () => {
  const [, down] = ends(-1), [start, up] = ends(1);
  assert.ok(down > -0.1, `let down to ${down.toFixed(2)} m`);
  assert.ok(up > 0.5, `held down at ${up.toFixed(2)} m`);
  assert.ok(Math.abs(start) < 0.05, `the far end moved to ${start.toFixed(2)} m`);
});
