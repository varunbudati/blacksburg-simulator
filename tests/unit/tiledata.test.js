import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBuildings, wallSpans, isSkipped, passageParts, clearanceAt } from '../../src/shared/tiledata.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
const tileJson = b => ({ v: 1, b: [b], p: [], a: [], t: [] });

test('decodes to world metres', () => {
  const [rec] = decodeBuildings(tileJson({ id: 'w1', n: 'Hall', h: 10, y: 3, y0: 2.5, lv: 3, k: 'yes', r: [[0, 0, 100, 0, 100, 100, 0, 100]] }), 1, -1);
  assert.deepEqual(rec.rings, [[256, -256, 266, -256, 266, -246, 256, -246]]);
  assert.equal(rec.id, 'w1');
  assert.equal(rec.name, 'Hall');
  assert.equal(rec.kind, 'yes');
  assert.equal(rec.base, 3);
  near(rec.foot, 1.9, 'foot');
  assert.equal(rec.top, 13);
  assert.deepEqual(rec.gaps, []);
});

test('decodes a passage', () => {
  const [rec] = decodeBuildings(tileJson({
    id: 'w1', h: 10, y: 3, y0: 2.5, k: 'yes', r: [[0, 0, 100, 0, 100, 100, 0, 100]], g: [{ a: [0, 50], b: [100, 50], w: 6, c: 3 }],
  }), 1, -1);
  assert.deepEqual(rec.gaps, [{ ax: 256, az: -251, bx: 266, bz: -251, w: 6, c: 3 }]);
});

test('a tile with no JSON or no buildings decodes to nothing', () => {
  assert.deepEqual(decodeBuildings(null, 0, 0), []);
  assert.deepEqual(decodeBuildings({ v: 1 }, 0, 0), []);
});

const square = [0, 0, 20, 0, 20, 20, 0, 20];

test('no gaps', () => {
  const spans = wallSpans(square, []);
  assert.equal(spans.length, 4);
  assert.ok(spans.every(s => !s.raised));
});

test('one passage', () => {
  const spans = wallSpans(square, [{ ax: -5, az: 10, bx: 25, bz: 10, w: 6, c: 3 }]);
  assert.equal(spans.length, 8);
  const raised = spans.filter(s => s.raised);
  assert.equal(raised.length, 2);
  for (const s of raised) near(Math.hypot(s.x1 - s.x0, s.z1 - s.z0), 6, 'raised length');
});

test('spans keep the ring order and add up to the perimeter', () => {
  const spans = wallSpans(square, [{ ax: -5, az: 10, bx: 25, bz: 10, w: 6, c: 3 }]);
  let sum = 0;
  for (const s of spans) sum += Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
  near(sum, 80, 'perimeter');
  assert.deepEqual([spans[0].x0, spans[0].z0], [0, 0]);
  for (let i = 1; i < spans.length; i++) {
    near(spans[i].x0, spans[i - 1].x1, 'joined x');
    near(spans[i].z0, spans[i - 1].z1, 'joined z');
  }
});

test('passage parts lie inside the footprint', () => {
  const p = passageParts([square], { ax: -5, az: 10, bx: 25, bz: 10, w: 6, c: 3 });
  assert.equal(p.sides.length, 2);
  for (const s of p.sides) { near(s.x0, 0, 'side start'); near(s.x1, 20, 'side end'); }
  assert.deepEqual(p.sides.map(s => s.z0).sort((a, b) => a - b), [7, 13]);
  assert.equal(p.ceilings.length, 1);
  assert.deepEqual(p.ceilings[0].map(Math.round), [0, 7, 20, 7, 20, 13, 0, 13]);
});

test('isSkipped', () => {
  const skip = new Set(['r1074686']);
  assert.equal(isSkipped('r1074686', skip), true);
  assert.equal(isSkipped('r1074686_1', skip), true);
  assert.equal(isSkipped('r10746860', skip), false);
  assert.equal(isSkipped('w5', skip), false);
  assert.equal(isSkipped('w5', new Set()), false);
});

test('a passage that ends exactly on the wall still opens it', () => {
  // The bake puts the ends of a passage on the outline: a at x = 0 and b at x = 20, on two walls of the square.
  const g = { ax: 0, az: 10, bx: 20, bz: 10, w: 6, c: 3 };
  const spans = wallSpans(square, [g]);
  assert.equal(spans.filter(s => s.raised).length, 2);
  const p = passageParts([square], g);
  near(p.sides[0].x0, 0, 'side meets the wall');
  near(p.sides[0].x1, 20, 'side meets the far wall');
});

test('clearance is found for a wall piece cut by a passage', () => {
  const g = { ax: 0, az: 10, bx: 20, bz: 10, w: 6, c: 3 };
  const raised = wallSpans(square, [g]).filter(s => s.raised);
  for (const s of raised) assert.equal(clearanceAt([g], (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2), 3);
  assert.equal(clearanceAt([g], 10, 0), 0);
});
