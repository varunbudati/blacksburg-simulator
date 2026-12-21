import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBuildings, wallSpans, isSkipped, passageParts, passageCeiling, BAND_REACH } from '../../src/shared/tiledata.js';

const polyArea = f => { let a = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += f[j] * f[i + 1] - f[i] * f[j + 1]; return a / 2; };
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
  assert.equal(p.ceilings[0].length, 1, 'no holes');
  near(Math.abs(polyArea(p.ceilings[0][0])), 120, 'band 6 m wide over the 20 m footprint');
});

test('isSkipped', () => {
  const skip = new Set(['r1074686']);
  assert.equal(isSkipped('r1074686', skip), true);
  assert.equal(isSkipped('r1074686_1', skip), true);
  assert.equal(isSkipped('r10746860', skip), false);
  assert.equal(isSkipped('w5', skip), false);
  assert.equal(isSkipped('w5', new Set()), false);
});

test('BAND_REACH is 1.5 m', () => assert.equal(BAND_REACH, 1.5));

test('an end 0.75 m inside the outline still opens the crossed wall', () => {
  // a is 0.75 m inside the west wall (x = 0), b is 0.75 m inside the east wall (x = 20).
  const g = { ax: 0.75, az: 10, bx: 19.25, bz: 10, w: 6, c: 3 };
  const spans = wallSpans(square, [g]);
  assert.equal(spans.filter(s => s.raised).length, 2);
  const p = passageParts([square], g);
  near(p.sides[0].x0, 0, 'side meets the west wall');
  near(p.sides[0].x1, 20, 'side meets the east wall');
});

test('an end 0.5 m outside the outline still opens the crossed wall', () => {
  const g = { ax: -0.5, az: 10, bx: 20.5, bz: 10, w: 6, c: 3 };
  assert.equal(wallSpans(square, [g]).filter(s => s.raised).length, 2);
  assert.equal(passageParts([square], g).ceilings.length, 1);
});

test('the ceiling is the highest ground along the band plus the clear height, capped under the roof', () => {
  const g = { ax: 0, az: 10, bx: 20, bz: 10, w: 6, c: 3 };
  const slope = x => 0.1 * x; // rises 2 m across the building
  near(passageCeiling([square], g, slope, 30), 2 + 3, 'ceiling');
  near(passageCeiling([square], g, slope, 5), 4.5, 'capped at top - 0.5');
  near(passageCeiling([square], g, () => 7, 30), 10, 'flat ground');
});

test('decodeBuildings stores the ceiling on each gap when it is given the ground', () => {
  const json = tileJson({ id: 'w1', h: 10, y: 3, y0: 2.5, k: 'yes', r: [[0, 0, 200, 0, 200, 200, 0, 200]], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] });
  const [rec] = decodeBuildings(json, 0, 0, (x) => 3 + 0.1 * x);
  near(rec.gaps[0].ceil, 3 + 2 + 3, 'ceil');
  assert.equal(decodeBuildings(json, 0, 0)[0].gaps[0].ceil, undefined);
});

test('crossing passages: side walls are not drawn across the other passage', () => {
  const g1 = { ax: 0, az: 10, bx: 20, bz: 10, w: 4, c: 3 }, g2 = { ax: 10, az: 0, bx: 10, bz: 20, w: 4, c: 3 };
  const alone = passageParts([square], g1).sides;
  const crossed = passageParts([square], g1, [g2]).sides;
  assert.equal(alone.length, 2);
  assert.equal(crossed.length, 4); // each side wall is cut in two around the crossing
  for (const s of crossed) assert.ok(!(Math.min(s.x0, s.x1) < 11.9 && Math.max(s.x0, s.x1) > 8.1), 'nothing inside the other band');
});

test('an oblique passage gets a ceiling clipped to the footprint', () => {
  const g = { ax: -3, az: 3, bx: 8, bz: 17, w: 6, c: 3 };
  const [[q]] = passageParts([square], g).ceilings;
  for (let i = 0; i < q.length; i += 2) assert.ok(q[i] >= -1e-6 && q[i] <= 20 + 1e-6 && q[i + 1] >= -1e-6 && q[i + 1] <= 20 + 1e-6, `corner ${i / 2} inside`);
});

test('a ceiling is kept where one band edge lies outside the footprint, and a hole is carried along', () => {
  const g = { ax: 0, az: 1, bx: 20, bz: 1, w: 6, c: 3 }; // z -2..4: the north edge of the band is outside
  const [poly] = passageParts([square], g).ceilings;
  near(Math.abs(polyArea(poly[0])), 20 * 4, 'area inside');
  const hole = [8, 1, 8, 3, 12, 3, 12, 1].reverse().reduce((a, v, i, r) => (i % 2 ? a : [...a, r[i + 1], v]), []);
  const [withHole] = passageParts([square, hole], g).ceilings;
  assert.equal(withHole.length, 2);
});
