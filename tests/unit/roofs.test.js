import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRoof, roofHeightAt, meanRoofHeight, lowestRoofOver, roofProblems } from '../../src/shared/roofs.js';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';
import { buildTileBuildings } from '../../src/world/buildings.js';

const near = (a, b, msg = '') => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} is not ${b}`);
const Y = 3, Y0 = 2.5; // the record's pad and lowest ground, metres

// Four roofs by hand, in the tile's units: x, z in decimetres, y in centimetres above the pad.
const V = (...p) => p.flat();
// 10 m by 6 m, ridge east to west
const gable = {
  rings: [[0, 0, 100, 0, 100, 60, 0, 60]],
  f: { v: V([0, 0, 300], [100, 0, 300], [100, 30, 500], [0, 30, 500], [100, 60, 300], [0, 60, 300]), f: [[0, 1, 2, 3], [3, 2, 4, 5]] },
};
// 20 m by 10 m at 4 m, with a block of 8 m by 4 m at 6 m in the middle. The roof round it is two faces, so none has a hole.
const block = {
  rings: [[0, 0, 200, 0, 200, 100, 0, 100]],
  f: {
    v: V([0, 0, 400], [100, 0, 400], [100, 30, 400], [60, 30, 400], [60, 70, 400], [100, 70, 400], [100, 100, 400], [0, 100, 400],
      [200, 0, 400], [200, 100, 400], [140, 70, 400], [140, 30, 400],
      [60, 30, 600], [100, 30, 600], [140, 30, 600], [140, 70, 600], [100, 70, 600], [60, 70, 600]),
    f: [[0, 1, 2, 3, 4, 5, 6, 7], [1, 8, 9, 6, 5, 10, 11, 2], [12, 13, 14, 15, 16, 17]],
  },
};
// 10 m square round a courtyard of 4 m, flat at 5 m
const court = {
  rings: [[0, 0, 100, 0, 100, 100, 0, 100], [30, 30, 30, 70, 70, 70, 70, 30]],
  f: {
    v: V([0, 0, 500], [100, 0, 500], [100, 100, 500], [0, 100, 500], [30, 30, 500], [30, 70, 500], [70, 70, 500], [70, 30, 500]),
    f: [[0, 4, 5, 3], [0, 1, 7, 4], [1, 2, 6, 7], [2, 3, 5, 6]],
  },
};
// the west half flat at 4 m, the east half a shed that climbs from 3 m in the north to 5 m in the south
const shed = {
  rings: [[0, 0, 100, 0, 100, 100, 0, 100]],
  f: {
    v: V([0, 0, 400], [50, 0, 400], [50, 100, 400], [0, 100, 400], [50, 0, 300], [100, 0, 300], [100, 100, 500], [50, 100, 500]),
    f: [[0, 1, 2, 3], [4, 5, 6, 7]],
  },
};
const HAND = { gable, block, court, shed };
const decode = (r) => decodeRoof(r.f, 0, 0, Y, r.rings);
const metres = (ring) => ring.map((v) => v / 10);

// The judge of direction is wall() itself (src/world/buildings.js): the way it faces when it is drawn from p to q.
function wallFaces(x0, z0, x1, z1) {
  const ring = [x0, z0, x1, z1, (x0 + x1) / 2 - (z1 - z0), (z0 + z1) / 2 + (x1 - x0)];
  const mesh = buildTileBuildings({ records: [{ id: 'w1', kind: 'yes', rings: [ring], gaps: [], base: 0, foot: 0, top: 5 }] });
  const n = mesh.geometry.attributes.normal;
  return [n.getX(0), n.getZ(0)];
}

test('the four hand-made roofs break no rule', () => {
  for (const [name, r] of Object.entries(HAND)) assert.deepEqual(roofProblems(r.rings, r.f, Y, Y0), [], name);
});

test('faces are in world metres, with a normal that points up and leans downhill', () => {
  const roof = decodeRoof(gable.f, 256, -256, Y, gable.rings);
  const [north, south] = roof.faces;
  assert.deepEqual(north.xz, [256, -256, 266, -256, 266, -253, 256, -253]);
  assert.deepEqual(north.y, [6, 6, 8, 8]);
  assert.equal(north.flat, false);
  const l = Math.hypot(3, 2);
  [0, 3 / l, -2 / l].forEach((v, i) => near(north.normal[i], v, 'north'));
  [0, 3 / l, 2 / l].forEach((v, i) => near(south.normal[i], v, 'south'));
  for (const f of decode(court).faces) { assert.equal(f.flat, true); assert.deepEqual(f.normal, [0, 1, 0]); }
});

test('loops are the outline with the roof\'s extra points', () => {
  const [loop] = decode(gable).loops;
  assert.deepEqual(loop.xz, [0, 0, 10, 0, 10, 3, 10, 6, 0, 6, 0, 3]);
  assert.deepEqual(loop.side, [0, 1, 1, 2, 3, 3]);
  assert.deepEqual(loop.face, [0, 0, 1, 1, 1, 0]);
  assert.deepEqual(loop.y, [[6, 6], [6, 8], [8, 6], [6, 6], [6, 8], [8, 6]]);
  const [outer, hole] = decode(court).loops;
  assert.deepEqual(outer.xz, metres(court.rings[0]));
  assert.deepEqual(hole.xz, metres(court.rings[1]));
  assert.deepEqual(hole.side, [0, 1, 2, 3]);
});

test('a wall along a loop faces out of the building', () => {
  for (const [name, r] of Object.entries(HAND)) {
    const rings = r.rings.map(metres);
    for (const loop of decode(r).loops) {
      const n = loop.xz.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, [x0, z0, x1, z1] = [loop.xz[2 * i], loop.xz[2 * i + 1], loop.xz[2 * j], loop.xz[2 * j + 1]];
        const [nx, nz] = wallFaces(x0, z0, x1, z1);
        assert.equal(pointInRings(rings, (x0 + x1) / 2 + 0.1 * nx, (z0 + z1) / 2 + 0.1 * nz), false, `${name} edge ${i}`);
        assert.equal(pointInRings(rings, (x0 + x1) / 2 - 0.1 * nx, (z0 + z1) / 2 - 0.1 * nz), true, `${name} edge ${i}`);
      }
    }
  }
});

test('steps: one for each stretch where two faces differ, two where they swap', () => {
  assert.equal(decode(gable).steps.length, 0);
  assert.equal(decode(court).steps.length, 0);
  const round = decode(block).steps;
  assert.equal(round.length, 6);
  for (const s of round) { assert.equal(s.face, 2); assert.deepEqual([s.hi, s.lo], [[9, 9], [7, 7]]); }
  const steps = decode(shed).steps;
  const flat = steps.find((s) => s.face === 0), slope = steps.find((s) => s.face === 1);
  assert.equal(steps.length, 2);
  // the flat half is higher from the north end to the middle, the shed from the middle to the south end
  assert.deepEqual(flat, { x0: 5, z0: 0, x1: 5, z1: 5, hi: [7, 7], lo: [6, 7], face: 0, other: 1 });
  assert.deepEqual(slope, { x0: 5, z0: 10, x1: 5, z1: 5, hi: [8, 7], lo: [7, 7], face: 1, other: 0 });
});

test('a wall along a step faces the lower roof', () => {
  for (const [name, r] of Object.entries({ block, shed })) {
    const roof = decode(r);
    for (const s of roof.steps) {
      const [nx, nz] = wallFaces(s.x0, s.z0, s.x1, s.z1), mx = (s.x0 + s.x1) / 2, mz = (s.z0 + s.z1) / 2;
      assert.ok(pointInRing(roof.faces[s.other].xz, mx + 0.1 * nx, mz + 0.1 * nz), `${name}: faces the lower face`);
      assert.ok(pointInRing(roof.faces[s.face].xz, mx - 0.1 * nx, mz - 0.1 * nz), `${name}: its back is to the higher face`);
      assert.ok(roofHeightAt(roof, mx - 0.1 * nx, mz - 0.1 * nz) >= roofHeightAt(roof, mx + 0.1 * nx, mz + 0.1 * nz), name);
    }
  }
});

test('heights at points', () => {
  const g = decode(gable);
  near(roofHeightAt(g, 5, 1.5), 7, 'half way up the north slope');
  near(roofHeightAt(g, 2, 4.5), 7, 'south slope');
  assert.equal(roofHeightAt(g, 20, 1), null);
  near(roofHeightAt(decode(block), 10, 5), 9, 'on the block');
  near(roofHeightAt(decode(block), 1, 5), 7, 'beside it');
  assert.equal(roofHeightAt(decode(court), 5, 5), null, 'in the courtyard');
  near(roofHeightAt(decode(shed), 7.5, 2.5), 6.5, 'on the shed');
});

test('mean height is weighted by area', () => {
  near(meanRoofHeight(decode(gable)), 7, 'gable');
  near(meanRoofHeight(decode(block)), (7 * 168 + 9 * 32) / 200, 'block');
  near(meanRoofHeight(decode(court)), 8, 'courtyard');
  near(meanRoofHeight(decode(shed)), 7, 'shed');
});

test('the lowest roof over a passage\'s band', () => {
  const b = decode(block);
  near(lowestRoofOver(b, { ax: 10, az: 0, bx: 10, bz: 10, w: 4 }), 7, 'across the block and the roof round it');
  near(lowestRoofOver(b, { ax: 10, az: 4, bx: 10, bz: 6, w: 4 }), 7, 'reaches past its ends as the walls are cut');
  const s = decode(shed);
  near(lowestRoofOver(s, { ax: 5.5, az: 4, bx: 9.5, bz: 4, w: 2 }), 6 + 3 / 5, 'the low edge of the band on a slope');
  assert.equal(lowestRoofOver(b, { ax: 50, az: 0, bx: 50, bz: 10, w: 4 }), null);
});

test('a dent in a sloped face does not lower the roof over a passage', () => {
  // a U that slopes down to the east, round a flat part that fills its notch from the north side
  const rings = [[0, 0, 50, 0, 150, 0, 200, 0, 200, 100, 0, 100]];
  const u = V([0, 0, 900], [50, 0, 800], [50, 70, 800], [150, 70, 600], [150, 0, 600], [200, 0, 500], [200, 100, 500], [0, 100, 900]);
  const notch = V([50, 0, 900], [150, 0, 900], [150, 70, 900], [50, 70, 900]);
  const f = { v: [...u, ...notch], f: [[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11]] };
  assert.deepEqual(roofProblems(rings, f, 0, 0), []);
  const roof = decodeRoof(f, 0, 0, 0, rings);
  // the band ends in the flat part, so its lowest roof is the U's at the notch's west side: 8 m
  near(lowestRoofOver(roof, { ax: 8.5, az: 1.25, bx: 2, bz: 1.25, w: 3.5 }), 8, 'one way');
  near(lowestRoofOver(roof, { ax: 2, az: 1.25, bx: 8.5, bz: 1.25, w: 3.5 }), 8, 'the other way');
});

// -- each rule, broken ----------------------------------------------------------------------

const copy = (r) => structuredClone(r);
const broken = (r, change, rule, y = Y, y0 = Y0) => {
  const c = copy(r);
  change(c.f, c.rings);
  const found = roofProblems(c.rings, c.f, y, y0);
  assert.ok(found.some((p) => p.startsWith(`rule ${rule}:`)), `expected rule ${rule}, got ${JSON.stringify(found)}`);
};

test('rule 1: vertices and faces', () => {
  broken(gable, (f) => { f.v[0] = 0.5; }, 1);
  broken(gable, (f) => { f.f[0][0] = 99; }, 1);
  broken(gable, (f) => { f.v.push(0, 0, 300); }, 1); // the same vertex twice
  broken(gable, (f) => { f.f[0] = [0, 1]; }, 1);
  broken(gable, (f) => { f.f[0] = [0, 1, 2, 3, 0]; }, 1); // a repeated corner
  broken(gable, (f) => { f.f[0].reverse(); }, 1); // the wrong way round: no positive area
  broken(gable, (f) => { f.f[0] = [0, 1, 3, 2]; }, 1); // crosses itself
});

test('rule 2: edges are shared the other way round or are outer edges', () => {
  broken(gable, (f) => { f.f.push([...f.f[0]]); }, 2); // two faces run the same edge the same way
  // the east face of the block no longer has the corner the block has on its side
  broken(block, (f) => { f.f[2] = [12, 13, 14, 15, 17]; }, 2);
});

test('rule 3: the outer edges are the outline', () => {
  broken(block, (f) => { f.f.pop(); }, 3); // a face is missing: a hole in the roof
  broken(gable, (f) => { f.f.pop(); }, 3);
  broken(gable, (f, rings) => { rings[0][2] = 130; }, 3); // the outline is another
  broken(gable, (f) => { f.v[3 * 2] = 102; }, 3); // the extra point is 2 dm off the straight line
  broken(court, (f, rings) => { rings.pop(); }, 3);
});

test('rule 3: an extra point 1 dm off the line is allowed', () => {
  const c = copy(gable);
  c.f.v[3 * 2] = 101;
  assert.deepEqual(roofProblems(c.rings, c.f, Y, Y0), []);
});

test('rule 3: the extra points of a side go forward', () => {
  // flat, 10 m by 6 m: along the north side the edge goes to 6 m, back to 5 m and on
  const rings = [[0, 0, 100, 0, 100, 60, 0, 60]];
  const f = { v: V([0, 0, 300], [60, 0, 300], [50, 1, 300], [100, 0, 300], [100, 60, 300], [0, 60, 300]), f: [[0, 1, 2, 3, 4, 5]] };
  const found = roofProblems(rings, f, Y, Y0);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0], /^rule 3: .*turn back/);
});

test('rule 3: a jog of less than half a decimetre back is what the grid may do', () => {
  // the north side rises 1 in 3; from (30, 11) to (30, 10) is 0.3 dm back along it
  const rings = [[0, 0, 90, 30, 90, 90, 0, 90]];
  const f = { v: V([0, 0, 300], [30, 11, 300], [30, 10, 300], [90, 30, 300], [90, 90, 300], [0, 90, 300]), f: [[0, 1, 2, 3, 4, 5]] };
  assert.deepEqual(roofProblems(rings, f, Y, Y0), []);
});

test('rule 4: the faces add up to the outline within 1%', () => {
  // 10 m by 0.4 m, with a point 1 dm inside the north side: within rule 3, but an eighth of the area is gone
  const rings = [[0, 0, 100, 0, 100, 4, 0, 4]];
  const f = { v: V([0, 0, 300], [50, 1, 300], [100, 0, 300], [100, 4, 300], [0, 4, 300]), f: [[0, 1, 2, 3, 4]] };
  const found = roofProblems(rings, f, Y, Y0);
  assert.equal(found.length, 1);
  assert.match(found[0], /^rule 4:/);
});

test('rule 5: heights', () => {
  broken(gable, (f) => { f.v[2] = 99; }, 5); // under 1.5 m above the lowest ground, 0.5 m below the pad
  broken(gable, (f) => { f.v[3 * 2 + 2] = 7001; }, 5);
  const c = copy(gable);
  c.f.v[2] = 100; c.f.v[3 * 2 + 2] = 7000;
  assert.deepEqual(roofProblems(c.rings, c.f, Y, Y0), []);
});
