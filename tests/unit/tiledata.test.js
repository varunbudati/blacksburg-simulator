import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBuildings, wallSpans, isSkipped, passageParts, passageCeiling, BAND_REACH } from '../../src/shared/tiledata.js';
import { outlineKey, outlineList, outlineRings } from '../../tools/lib/outlines.mjs';
import { emitTiles } from '../../tools/lib/tiles.mjs';
import { attachRoofs, markParts } from '../../tools/lib/world.mjs';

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

test('a smaller part of a relation knows its largest', () => {
  const part = (id, area, roof) => ({ id, area, roof, y: 0, rings: [[0, 0, 10, 0, 10, 10, 0, 10]], tx: 0, tz: 0 });
  const ridge = { v: [0, 0, 300, 100, 0, 300, 100, 100, 600, 0, 100, 600], f: [[0, 1, 2, 3]] };
  const list = [part('r1_1', 80), part('r1', 700.4, ridge), part('r1_2', 90), part('w1', 50), part('r2', 900), part('r2_1', 30, ridge)];
  markParts(list);
  assert.deepEqual(list.map(b => b.main), [[700, 1], undefined, [700, 1], undefined, undefined, [900, 0]]);
  const [rec] = decodeBuildings(tileJson({ id: 'r1_1', h: 10, y: 3, y0: 2.5, k: 'yes', m: [700, 1], r: [[0, 0, 100, 0, 100, 100, 0, 100]] }), 0, 0);
  assert.deepEqual(rec.main, { area: 700, pitched: true });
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

// -- roofs ----------------------------------------------------------------------------------

// A building of the model, 20 m square in tile 1, -1, at the map's 10 m.
const hall = (more) => ({
  id: 'w1', name: null, h: 10, source: 'levels', y: 3, y0: 2.5, lv: null, k: 'yes', tx: 1, tz: -1, area: 400,
  rings: [[256, -256, 276, -256, 276, -236, 256, -236]], g: [{ a: [261, -256], b: [261, -236], w: 6, c: 3 }], ...more,
});
// Its roof as tools/roofs.json holds it (world decimetres, cm above the world's zero): the west half flat at `low` cm
// above the pad, the east half flat at 12 m above it.
function roofFor(b, low = 400, from = 'scan') {
  const [x, z] = [2560, -2560], pad = 300;
  const v = [[0, 0, low], [100, 0, low], [100, 200, low], [0, 200, low], [100, 0, 1200], [200, 0, 1200], [200, 200, 1200], [100, 200, 1200]]
    .flatMap(([dx, dz, y]) => [x + dx, z + dz, pad + y]);
  return { v: 1, buildings: { [b.id]: { key: outlineKey(outlineRings(b)), from, v, p: [['flat', [0, 1, 2, 3]], ['flat', [4, 5, 6, 7]]] } } };
}
const recordOf = (b) => emitTiles({ buildings: [b], paths: [], areas: [], trees: [] }).tiles.get('1_-1').b[0];

test('a roof goes into the tile and comes out in world metres', () => {
  const b = hall();
  assert.deepEqual(attachRoofs([b], roofFor(b)), { used: 1, stale: [], gone: [], low: [] });
  assert.equal(b.h, 12);
  assert.equal(b.mapH, 10);
  assert.equal(b.source, 'scan');
  const json = recordOf(b);
  assert.deepEqual(json.f.v.slice(0, 6), [0, 0, 400, 100, 0, 400]); // from the tile's corner and the record's y
  assert.deepEqual(json.f.f, [[0, 1, 2, 3], [4, 5, 6, 7]]);
  const [rec] = decodeBuildings(tileJson(json), 1, -1);
  assert.equal(rec.top, 15);
  assert.deepEqual(rec.roof.faces[0].xz, [256, -256, 266, -256, 266, -236, 256, -236]);
  assert.deepEqual(rec.roof.faces[0].y, [7, 7, 7, 7]);
  assert.equal(rec.roof.loops[0].side.length, 6);
  assert.equal(rec.roof.steps.length, 1);
});

test('a record without a roof says so', () => {
  const [rec] = decodeBuildings(tileJson(recordOf(hall())), 1, -1);
  assert.equal(rec.roof, null);
});

test('a height override wins over the roof', () => {
  const b = hall({ source: 'override' });
  assert.deepEqual(attachRoofs([b], roofFor(b)), { used: 0, stale: [], gone: [], low: [] });
  assert.equal(b.h, 10);
  assert.equal(b.roof, undefined);
});

test('a passage under a low wing is limited by the roof over it, not by the top', () => {
  const b = hall();
  attachRoofs([b], roofFor(b, 320));
  assert.equal(b.g[0].c, 2.7); // 3.2 m of roof less half a metre, though the building reaches 12 m
  const [rec] = decodeBuildings(tileJson(recordOf(b)), 1, -1, () => 4);
  near(rec.gaps[0].ceil, 3 + 3.2 - 0.5, 'ceil'); // the ground is 1 m above the pad here
});

test('a passage gets back its full height under a roof higher than the map said', () => {
  const b = hall({ h: 3, g: [{ a: [261, -256], b: [261, -236], w: 6, c: 2.5, clear: 4.5 }] });
  attachRoofs([b], roofFor(b, 800));
  assert.equal(b.g[0].c, 4.5);
});

test('a passage left under 2.5 m by its roof is reported', () => {
  const b = hall();
  assert.deepEqual(attachRoofs([b], roofFor(b, 280)).low, ['w1']);
  assert.equal(b.g[0].c, 2.3);
});

test('a roof made for another outline is dropped: the building stays as the map has it', () => {
  const made = roofFor(hall());
  const b = hall({ rings: [[256, -256, 278, -256, 278, -236, 256, -236]] });
  const before = structuredClone(b);
  assert.deepEqual(attachRoofs([b], made), { used: 0, stale: ['w1'], gone: [], low: [] });
  assert.deepEqual(b, before);
  assert.equal(recordOf(b).f, undefined);
});

test('a roof whose building is gone, or gets no roof, is reported', () => {
  const made = roofFor(hall());
  made.buildings.r1074686 = made.buildings.w1;
  const result = attachRoofs([hall({ id: 'r1074686' })], made); // drawn by hand: world.config.json noRoof
  assert.deepEqual(result, { used: 0, stale: [], gone: ['w1', 'r1074686'], low: [] });
});

test('the outline list reads the same with a roof as without', () => {
  const list = (b) => outlineList({ buildings: [b], originElevM: 620 }).buildings;
  const b = hall();
  attachRoofs([b], roofFor(b, 400, 'rule'));
  assert.equal(b.source, 'rule');
  assert.deepEqual(list(b), list(hall()));
});

test('a tiny shed takes no roof that stands far over it, which is the tree above it', () => {
  const shed = hall({ k: 'shed', area: 20, h: 3.5, g: [] });
  assert.equal(attachRoofs([shed], roofFor(shed)).used, 0); // 9 m
  assert.equal(shed.h, 3.5);
  assert.equal(shed.roof, undefined);
  const low = hall({ k: 'shed', area: 20, h: 3.5, g: [] });
  assert.equal(attachRoofs([low], roofFor(low, 400, 'rule')).used, 0, 'its highest point is what counts');
  const barn = hall({ k: 'garage', area: 90, g: [] });
  assert.equal(attachRoofs([barn], roofFor(barn)).used, 1);
});
