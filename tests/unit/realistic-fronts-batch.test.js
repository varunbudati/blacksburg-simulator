// The three changes a hand-made front makes to the walls already drawn: cut below, restyle, bring the top down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACADE, PLAIN, UPPER } from '../../src/world/batch.js';
import { frontLine } from '../../src/realistic/fronts.js';
import { rayTree } from './rays.js';
import { record, entry, drawn, all, geometry, GABLE, FLAT } from './front-kit.js';

const wallKind = (k) => k === FACADE || k === PLAIN || k === UPPER;
const onFront = (p) => wallKind(p.kind) && p.nz > 0.999 && Math.abs(p.z - 8) < 0.1;
const piece = (rec) => frontLine(entry(), rec).pieces[0];
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} is not ${b}`);

test('cutBelow raises only the wall of that plane and keeps v = y - base', () => {
  const { B, rec } = drawn();
  const before = all(B);
  B.cutBelow(0, piece(rec), 3.6);
  let raised = 0;
  all(B).forEach((p, i) => {
    const was = before[i];
    if (!onFront(was) || was.y >= 3.6) { assert.deepEqual(p, was); return; }
    raised++;
    close(p.y, 3.6, 'y');
    close(p.v, p.y - rec.base, 'v');
  });
  assert.ok(raised >= 2, `${raised} raised`);
});

test('restyle moves the rows to the datum, on a gable panel too, and leaves other walls', () => {
  const { B, rec } = drawn(record(GABLE));
  const before = all(B), p0 = piece(rec);
  assert.ok(before.some((p) => onFront(p) && p.top < 0), 'the gable has a negative top');
  B.restyle(0, p0, { windowType: 3, style: [2.5, 0.8, 1.2, 4.8], datum: 4, uStart: 1 });
  let changed = 0;
  all(B).forEach((p, i) => {
    const was = before[i];
    if (!onFront(was)) { assert.deepEqual(p, was); return; }
    changed++;
    assert.equal(p.kind, UPPER);
    assert.equal(p.type, 3);
    close(p.v, p.y - 4, 'v');
    close(p.u, 11 - p.x, "u runs from right to left"); // seen from the south, x = 12 is the right end
    // the top stays where it was in the world
    close(Math.sign(p.top), Math.sign(was.top), 'the sign of the top');
    close(Math.abs(p.top) + 4, Math.abs(was.top) + rec.base, 'top');
  });
  assert.ok(changed > 3);
});

// Rays from the street and from across it at the front up to `top`: each has to meet the outer side of something there.
function closed(B, top) {
  const cast = rayTree(geometry(B));
  for (const eye of [[6, 1.7, 11], [-5, 1.7, 13], [17, 1.7, 13], [6, 1.7, 30], [3, 6, 30]]) {
    for (let x = 0.03; x < 12; x += 0.19) {
      for (let y = 0.1; y < top - 0.02; y += 0.17) {
        const d = [x - eye[0], y - eye[1], 8 - eye[2]], len = Math.hypot(...d);
        const hit = cast(eye, d.map((v) => v / len), len + 3);
        assert.ok(hit.front <= len + 0.4 && hit.front < hit.back, `a hole at ${x.toFixed(2)}, ${y.toFixed(2)} seen from ${eye}`);
      }
    }
  }
}

test('lowerTop leaves no vertex of the front above the top and nothing to see in through', () => {
  for (const roof of [GABLE, FLAT]) {
    const { B, rec } = drawn(record(roof));
    B.lowerTop(0, piece(rec), 6.5);
    for (const p of all(B)) if (p.z > 7.65) assert.ok(p.y <= 6.5 + 1e-6, `a vertex at ${p.x}, ${p.y}, ${p.z}`);
    for (const p of all(B)) if (onFront(p)) assert.ok(Math.abs(p.top) <= 6.5 - rec.base + 1e-6, `windows may still reach ${p.top}`);
    closed(B, roof === GABLE ? 5.9 : 6.5);
  }
});
