// The front builder on made-up buildings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UPPER, rgb } from '../../src/world/batch.js';
import { LEVEL } from '../../src/realistic/batch.js';
import style from '../../src/styles/realistic.js';
import { LAYER } from '../../src/realistic/rules.js';
import { frontLine, addFront, frontDress } from '../../src/realistic/fronts.js';
import { rayTree } from './rays.js';
import { record, entry, unit, drawn, all, geometry, json, GABLE } from './front-kit.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';

const flat = () => 0;
// Builds the entry's front on its building; gives the batch, the first vertex of the front and the triangle count.
function build(e, { rec = record(), paving = flat, detail = 1 } = {}) {
  const { B, dress } = drawn(rec);
  const from = B.n, d = frontDress(dress, [e]);
  const tris = addFront(B, 0, rec, e, d, { paving, detail });
  return { B, from, tris, rec };
}

test('a front line is found on a chain of edges, and not on a wall that is not there', () => {
  const chain = record(undefined, [0, 0, 120, 0, 120, 80, 70, 80, 40, 80, 0, 80]);
  chain.roof = null;
  const line = frontLine(entry(), chain);
  assert.equal(line.pieces.length, 1);
  assert.deepEqual([line.pieces[0].lx, line.pieces[0].lz, line.pieces[0].rx, line.pieces[0].rz, line.len], [0, 8, 12, 8, 12]);
  // a jog of 0.4 m makes two pieces, left to right
  const jog = record(undefined, [0, 0, 120, 0, 120, 84, 60, 84, 60, 80, 0, 80]);
  jog.roof = null;
  const two = frontLine(entry(), jog).pieces;
  assert.deepEqual(two.map((p) => [p.lx, p.rx, p.lz, p.s0]), [[0, 6, 8, 0], [6, 12, 8.4, 6]]);
  assert.equal(frontLine(entry({ walls: [[0, 10, 12, 10]] }), record()), null);
  assert.equal(frontLine(entry({ walls: [[12, 8, 0, 8]] }), record()), null, 'right to left');
});

test('a wall whose corner is a little off its line is taken from corner to corner', () => {
  const bent = record(undefined, [0, 0, 120, 0, 120, 80, 60, 80, 0, 79.6]); // the left corner 4 cm behind
  bent.roof = null;
  const [p, ...more] = frontLine(entry(), bent).pieces;
  assert.equal(more.length, 0);
  // the front meets both side walls at their own corners, or the sky shows between
  [p.lx, p.lz, p.rx, p.rz].forEach((v, i) => assert.ok(Math.abs(v - [0, 7.96, 12, 8][i]) < 1e-6, `end ${i} at ${v}`));
});

test('a shop piece has its sill on its own paving, and neighbouring pieces show different rooms', () => {
  const slope = (x) => x * 0.08; // 96 cm over the front
  const { B, from } = build(entry({ units: [unit({ shop: 'panes', door: null })], upper: null }), { paving: slope });
  const shop = all(B, from).filter((p) => p.type === 4 && p.kind === UPPER);
  assert.ok(shop.length >= 5 * 4, `${shop.length / 4} pieces`);
  const spans = [];
  for (let i = 0; i < shop.length; i += 4) {
    const q = shop.slice(i, i + 4), xs = q.map((p) => p.x), middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    for (const p of q) assert.ok(Math.abs(p.y - p.v - slope(middle)) < 1e-6, 'v counts from the paving at its middle');
    assert.ok(Math.min(...q.map((p) => p.y)) <= slope(Math.min(...xs)), 'it starts under the paving');
    spans.push([Math.min(...q.map((p) => p.u)), Math.max(...q.map((p) => p.u))]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) assert.ok(Math.abs(spans[i][0] - spans[i - 1][1]) < 1e-6, 'u carries on from piece to piece');
});

const everything = entry({
  top: 7, cornice: 'bracket', piers: [2], extras: ['balcony', 'gable', 'fins'],
  upper: [{ type: 'dark', floor: 2.6, from: 3.9, bay: 1.4, wide: 0.9, count: 2, at: 0.25, rows: 1, arch: true },
    { type: 'sash', floor: 2.6, from: 3.9, bay: 1.4, wide: 0.9, count: 2, at: 0.75, rows: 1, awning: { kind: 'dome', colour: 'awnRed' } }],
  units: [
    unit({ w: 0.2, shop: 'panes', door: null, transom: 'grid', bulkhead: 'darkWood', band: 'cream', awning: { kind: 'flat', colour: 'awnRed', stripe: 'stripe' } }),
    unit({ w: 0.2, awning: { kind: 'dome', colour: 'awnGreen' } }),
    unit({ w: 0.15, shop: 'arches', door: 0, awning: { kind: 'wrap', colour: 'awnBlue', side: 1 } }),
    unit({ w: 0.15, shop: 'mansard', door: null }),
    unit({ w: 0.15, shop: 'boarded', door: -1, awning: { kind: 'pent', colour: 'maroon' } }),
    unit({ w: 0.15, shop: 'porch', door: 1, wall: ['siding', 'white'], awning: { kind: 'wrap', colour: 'awnBlue' } }),
  ],
});

// How far a point stands out of the house, 0 inside its outline.
const out = (p) => Math.max(0, p.z - 8, -p.z, p.x - 12, -p.x);

test('nothing below 2.5 m is over 0.25 m out, and nothing anywhere over 1.5 m', () => {
  for (const detail of [1, 0]) {
    for (const paving of [flat, (x) => x * 0.05]) {
      const { B, from, tris } = build(everything, { paving, detail });
      assert.ok(tris > 100, `${tris} triangles`);
      for (const p of all(B, from)) {
        if (p.y < paving(Math.max(0, Math.min(12, p.x))) + 2.5) assert.ok(out(p) <= 0.25 + 1e-6, `${out(p)} m out at ${p.x}, ${p.y}`);
        assert.ok(out(p) <= 1.5, `${out(p)} m out`);
      }
    }
  }
});

test('Smooth has fewer triangles and a shallower recess', () => {
  const deep = (detail) => {
    const { B, from, tris } = build(everything, { detail });
    return [Math.min(...all(B, from).filter((p) => p.y < 1 && p.x > 3 && p.x < 4.5).map((p) => p.z)), tris];
  };
  const [full, more] = deep(1), [smooth, fewer] = deep(0);
  assert.ok(Math.abs(full - 7.1) < 1e-6 && Math.abs(smooth - 7.6) < 1e-6, `${full}, ${smooth}`);
  assert.ok(fewer < more, `${fewer} against ${more}`);
});

test('rays into a recess and past every corner meet a face', () => {
  for (const [n, [e, rec, paving]] of [
    [entry(), record(), flat], [entry(), record(), (x) => x * 0.06], [everything, record(), flat],
    [entry({ top: 8 }), record(GABLE), flat], [entry(), record(GABLE), flat], [entry({ upper: null, cornice: 'none' }), record(), flat],
  ].entries()) {
    const { B } = build(e, { rec, paving });
    const cast = rayTree(geometry(B));
    const top = e.top ?? (rec.roof.faces.some((f) => !f.flat) ? 5.9 : 6.9);
    for (const eye of [[6, 1.7, 9], [2.5, 1.7, 10], [9.5, 1.7, 10], [-6, 1.7, 11], [18, 1.7, 11], [6, 2, 28]]) {
      for (let x = 0.02; x < 12; x += 0.13) {
        for (let y = paving(x) + 0.02; y < top; y += 0.16) {
          const d = [x - eye[0], y - eye[1], 8 - eye[2]], len = Math.hypot(...d), ray = d.map((v) => v / len);
          const hit = cast(eye, ray, len + 6);
          // a ray may go on into a recess, but it has to end on the outer side of something behind the mouth
          assert.ok(hit.front < len + 3 && hit.front <= hit.back + 1e-6, `case ${n}: a hole at ${x.toFixed(2)}, ${y.toFixed(2)} seen from ${eye}, ${hit.front} ${hit.back} ${len}`);
        }
      }
    }
  }
});

test('the side walls of a lowered front step down level, with a coping, and do not slope', () => {
  const low = entry({ top: 5, cornice: 'none', upper: null });
  const { B, from } = build(low);
  const trim = rgb(style.fronts.limestone);
  for (const x of [0, 12]) {
    // every side wall vertex is at its full height or at the front's top, and nothing is between the two
    for (const p of all(B)) if (Math.abs(p.x - x) < 0.05 && p.z > 8 - LEVEL + 0.01 && p.z <= 8) assert.ok(p.y <= 5.081, `${p.y} at ${x}, ${p.z}`);
    const coping = all(B, from).filter((p, i) => Math.abs(p.x - x) < 0.34 && p.z < 8 - LEVEL + 0.01 && Math.abs(p.y - 5.08) < 1e-5 && Math.abs(B.C[3 * (from + i)] - trim[0]) < 1e-6);
    assert.ok(coping.length >= 2, `no coping to the back of the level stretch at ${x}`);
  }
  // from the side and from above the low front, nothing is seen in through
  const cast = rayTree(geometry(B));
  for (const eye of [[-9, 1.7, 9], [21, 1.7, 9], [6, 1.7, 25], [-9, 12, 14], [6, 9, 25]]) {
    for (let x = 0.1; x < 12; x += 0.37) {
      for (const [y, z] of [[2, 6], [4.5, 6], [4.9, 7], [4.9, 2], [6.5, 2], [6.9, 1]]) {
        const d = [x - eye[0], y - eye[1], z - eye[2]], len = Math.hypot(...d);
        const hit = cast(eye, d.map((v) => v / len), len + 8);
        assert.ok(hit.front <= hit.back + 1e-6, `seen into at ${x.toFixed(2)}, ${y}, ${z} from ${eye}`);
      }
    }
  }
});

test('the end rails of a balcony have uprights with thickness', () => {
  const arched = { type: 'dark', floor: 2.7, from: 3.9, bay: 2, wide: 0.9, count: 1, at: 0.5, rows: 1, arch: true };
  const { B, from } = build(entry({ upper: [arched], extras: ['balcony'] }));
  const s0 = 6 - 0.45 - 0.55, s1 = 6 + 0.45 + 0.55; // its two ends along x
  for (const [x0, x1] of [[s0 + 0.01, s0 + 0.04], [s1 - 0.04, s1 - 0.01]]) {
    for (const x of [x0, x1]) {
      // the faces of the bars that look along the wall, standing out from it
      const side = all(B, from).filter((p) => Math.abs(p.x - x) < 1e-5 && p.z > 8.05 && p.z < 8.64 && p.nz === 0);
      assert.ok(side.length >= 3 * 4, `${side.length / 4} faces at ${x}`);
    }
  }
});

test('neighbouring units with one band make one board', () => {
  const two = entry({ units: [unit({ w: 0.4, band: 'cream' }), unit({ w: 0.6, band: 'cream' })], cornice: 'none', upper: null });
  const { B } = build(two);
  const cast = rayTree(geometry(B));
  for (let x = 0.1; x < 11.9; x += 0.02) {
    const hit = cast([x, 3.4, 9], [0, 0, -1], 3);
    assert.ok(Math.abs(hit.front - 0.9) < 1e-6, `a gap in the board at ${x.toFixed(2)}: ${hit.front}`);
  }
});

test('an arches unit takes its own windows, a stone base and square heads, and a shop unit no stone base', () => {
  const arches = unit({ shop: 'arches', door: null, count: 1, wide: 2, sill: 1.2, head: 3, flat: true, bulkhead: 'greyStone' });
  const { B, from } = build(entry({ upper: null, cornice: 'none', units: [arches] }));
  const cast = rayTree(geometry(B));
  assert.ok(Math.abs(cast([1, 0.5, 9], [0, 0, -1], 3).front - 0.95) < 1e-6, 'the base stands 5 cm out');
  const glass = all(B, from).filter((p) => Math.abs(p.z - 8.015) < 1e-6).map((p) => p.y);
  assert.deepEqual([Math.min(...glass), Math.max(...glass)].map((y) => +y.toFixed(3)), [1.2, 3]);
  const thin = build(entry({ upper: null, cornice: 'none', units: [unit({ w: 0.95 }), unit({ w: 0.05, shop: 'panes', door: null, bulkhead: 'darkWood' })] }));
  assert.ok(Math.abs(rayTree(geometry(thin.B))([11.8, 0.7, 9], [0, 0, -1], 3).front - 1) < 1e-6, 'a narrow piece of a shop unit is plain wall');
});

test('a stone base follows the walk in one line, however its wall is cut into runs', () => {
  const slope = (x) => x * 0.08;
  const units = [0, 1, 2].map(() => unit({ w: 1 / 3, shop: 'arches', door: null, count: 1, flat: true, bulkhead: 'greyStone' }));
  const { B, from } = build(entry({ upper: null, cornice: 'none', units }), { paving: slope });
  const col = rgb(style.fronts.greyStone);
  const stone = all(B, from).filter((p, i) => Math.abs(p.z - 8.05) < 1e-5 && col.every((v, k) => Math.abs(B.C[3 * (from + i) + k] - v) < 1e-6));
  const tops = stone.filter((p) => p.y > slope(p.x) + 0.01);
  assert.ok(tops.length >= 6, `${tops.length}`);
  for (const p of tops) assert.ok(Math.abs(p.y - slope(p.x) - 0.9) < 1e-4, `${(p.y - slope(p.x)).toFixed(3)} m at ${p.x.toFixed(2)}`);
});

test('piers are the wall unless they are asked for in the trim', () => {
  const trim = rgb(style.fronts.limestone);
  const light = (pierTrim) => {
    const { B, from } = build(entry({ cornice: 'none', piers: [2], pierTrim }));
    // the pier's face stands 10 cm out between the second and third window
    return all(B, from).filter((p, i) => Math.abs(p.z - 8.1) < 1e-6 && Math.abs(p.x - 6) < 0.2 && Math.abs(B.C[3 * (from + i)] - trim[0]) < 1e-6).length;
  };
  assert.equal(light(undefined), 0);
  assert.ok(light(true) >= 4);
});

test('an awning that turns a corner clears the pavement of the side street', () => {
  // the side street's pavement, left of the house, stands 40 cm over the front's
  const side = (x, z) => (x < -0.05 && z < 8 ? 0.4 : 0);
  const wrap = unit({ door: null, shop: 'panes', awning: { kind: 'wrap', colour: 'awnBlue', side: -1 } });
  const { B, from } = build(entry({ upper: null, cornice: 'none', units: [wrap] }), { paving: side });
  const turned = all(B, from).filter((p) => p.x < -0.3 && p.z < 7.9 && p.y > 2);
  assert.ok(turned.length > 0, 'nothing along the side wall');
  for (const p of turned) assert.ok(p.y >= 0.4 + 2.5 - 0.02, `${p.y.toFixed(2)} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
});

test('a pediment is one triangle over its span, with an entablature under it', () => {
  const temple = entry({ upper: null, cornice: 'none', pediment: { span: [0, 1], from: 5, peak: 8, colour: 'white', rake: 'awnGreen', pilasters: [0.5] } });
  const { B } = build(temple, { rec: record(GABLE) });
  const cast = rayTree(geometry(B));
  const front = (x, y) => cast([x, y, 10], [0, 0, -1], 4).front;
  for (let x = 0.5; x < 11.6; x += 0.5) assert.ok(front(x, 4.5) < 1.83, `no entablature at ${x}`);
  assert.ok(Math.abs(front(6.2, 6.5) - 1.88) < 1e-6, `${front(6.2, 6.5)} at the triangle`);
  assert.ok(all(B).every((p) => Number.isFinite(p.x + p.y + p.z)));
});

test('an outside stair lies flat on its wall and a deck stays over head height', () => {
  const house = entry({ upper: null, cornice: 'none', extras: ['gable'], stair: { at: [0.05, 0.4], rise: 3, colour: 'greenTrim' },
    deck: { at: [0.45, 1], y: 3.15, out: 1.2, colour: 'greenTrim' }, gable: { at: 0.7, wide: 0.5, eave: 8, rise: 1.5, door: { wide: 1, from: 3.2, to: 5 } } });
  const { B, from } = build(house);
  const green = rgb(style.fronts.greenTrim);
  const points = all(B, from).filter((p, i) => Math.abs(B.C[3 * (from + i)] - green[0]) < 1e-6);
  assert.ok(points.some((p) => p.x < 4.8 && p.y > 3.5), 'a rail up the stair');
  assert.ok(points.some((p) => p.z > 9.1 && p.y > 2.9), 'a deck');
  for (const p of points) if (p.y < 2.5) assert.ok(out(p) <= 0.25 + 1e-6, `${out(p)} m out at ${p.y}`);
  assert.ok(all(B, from).some((p) => p.y > 9.4), 'the gable stands on its own eave');
});

// a passage 4 m wide and 3 m high through the house, under the left part of its front
const passage = () => decodeBuildings({ b: [{ ...json(), g: [{ a: [30, 0], b: [30, 80], w: 4, c: 3 }] }] }, 0, 0, () => 0)[0];

test('a front leaves a passage through its wall open, and closes the wall over it', () => {
  for (const detail of [1, 0]) {
    for (const units of [[unit()], [unit({ w: 0.3, shop: 'panes', door: null, band: 'cream' }), unit({ w: 0.7, door: -1, awning: { kind: 'flat', colour: 'awnRed' } })]]) {
      const { B } = build(entry({ units }), { rec: passage(), detail });
      const cast = rayTree(geometry(B));
      for (let x = 1.05; x < 5; x += 0.1) {
        for (const y of [0.3, 1.5, 2.4]) assert.ok(!(cast([x, y, 9], [0, 0, -1], 8.5).front < 8), `shut at ${x.toFixed(2)}, ${y} up`);
        const over = cast([x, 3.4, 9], [0, 0, -1], 8.5).front;
        assert.ok(over < 1.01, `open over the passage at ${x.toFixed(2)}`);
      }
      for (const x of [0.5, 5.6, 8, 11.5]) assert.ok(cast([x, 1.5, 9], [0, 0, -1], 8.5).front < 2, `no front at ${x}`);
    }
  }
});

test('the windows of a stepped front stand whole on one wall or another', () => {
  const rec = record(undefined, [0, 0, 120, 0, 120, 80, 90, 80, 90, 90, 40, 90, 40, 80, 0, 80]);
  rec.roof = null;
  const e = entry({ walls: [[0, 8, 4, 8], [4, 9, 9, 9], [9, 8, 12, 8]], upper: [{ type: 'sash', floor: 3, from: 3.8, bay: 2.2, wide: 0.95, count: null, at: 0.5, rows: null }] });
  const { B, rec: r } = build(e, { rec });
  for (const p of frontLine(e, r).pieces) {
    const at = all(B).map((v, i) => ({ ...v, total: B.a.S[4 * i + 3] }))
      .find((v) => v.kind === UPPER && v.type === 1 && v.nz > 0.99 && Math.abs(v.z - p.lz) < 0.05 && v.x >= p.lx - 0.01 && v.x <= p.rx + 0.01);
    assert.ok(at && at.total > 0, `no windows on the wall at ${p.lx}`);
    // u runs from the right, in bays of 2.2 m with the window in the middle of each
    for (let k = 0; k < Math.round(at.total / 2.2); k++) {
      const x = at.x + at.u - (k + 0.5) * 2.2;
      if (x + 0.475 < p.lx || x - 0.475 > p.rx) continue; // beside this wall, so not drawn on it
      assert.ok(x - 0.475 > p.lx + 0.1 && x + 0.475 < p.rx - 0.1, `a window at ${x.toFixed(2)} on the wall ${p.lx} to ${p.rx}`);
    }
  }
});

test('a porch stands on posts, and its posts and rail keep to the wall', () => {
  const house = entry({ upper: null, cornice: 'none', porch: { out: 0.9, colour: 'grey', rail: 'frame', posts: [0, 0.3, 0.7, 1] } });
  const { B, from } = build(house);
  const cast = rayTree(geometry(B));
  for (const x of [0.05, 3.6, 8.4, 11.95]) assert.ok(cast([x, 1.5, 9], [0, 0, -1], 3).front < 0.77, `no post at ${x}`);
  for (const p of all(B, from)) if (p.y < 2.5) assert.ok(p.z <= 8.25, `${(p.z - 8).toFixed(2)} m out at ${p.y}`);
  assert.ok(all(B, from).some((p) => Math.abs(p.z - 8.9) < 1e-5 && p.y > 2.5), 'no roof');
});

test('a plain roof brings the scan down and stands on walls of its own', () => {
  const roof = { top: 3, colour: 'grey', layer: 'shingle', low: [{ s: [-1, 4], top: 2 }],
    gables: [{ ridge: 'across', s: [4, 12], o: [0, -8], from: 3, eave: 5, peak: 7, windows: [8] }] };
  const { B } = build(entry({ upper: null, cornice: 'none', ground: 2.8, roof }), { rec: record(GABLE) });
  for (const p of all(B)) assert.ok(p.y <= 7.3, `${p.y} up at ${p.x}, ${p.z}`);
  for (const p of all(B)) if (p.x < 3.9 && p.z < 7.9) assert.ok(p.y <= 3.001, `the low stretch stands ${p.y} high`);
  // the scan's eaves and chimney go with it: flattened to the new top, they would stick out as tabs
  const dressed = frontDress(drawn().dress, [entry({ roof })]);
  assert.deepEqual([dressed.eave, dressed.chimney], [0, false]);
  const cast = rayTree(geometry(B));
  // from the front, the low side and behind, a ray at the storey under the gable meets a face turned to it
  for (const [eye, to] of [[[8, 4, 20], [8, 4, 0]], [[-9, 4, 4], [12, 4, 4]], [[8, 4, -12], [8, 4, 8]], [[20, 4, 4], [0, 4, 4]]]) {
    const d = to.map((v, i) => v - eye[i]), len = Math.hypot(...d), hit = cast(eye, d.map((v) => v / len), len);
    assert.ok(hit.front < len && hit.front <= hit.back + 1e-6, `open seen from ${eye}`);
  }
  // up from the street into the foot of the street gable: it may not stand out over the storey as a ledge open below
  const eye = [10, 2, 11], d = [0, 3, -3.01], len = Math.hypot(...d), ledge = cast(eye, d.map((v) => v / len), len + 3);
  assert.ok(ledge.front < ledge.back, 'the sky shows through the gable');
});

test('a face of another material keeps to the front, and the rest of the building keeps the wall', () => {
  const e = entry({ wall: ['concrete', 'greyStone'], face: ['metal', 'frame'], upper: null, cornice: 'none', top: 6 });
  const { B } = build(e);
  const metal = rgb(style.fronts.frame), { dress } = drawn();
  assert.deepEqual(frontDress(dress, [e]).wall, rgb(style.fronts.greyStone), 'the building is not dressed in the stone');
  const points = all(B).map((p, i) => ({ ...p, metal: Math.abs(B.C[3 * i] - metal[0]) < 1e-6 && B.M[3 * i] === LAYER.metal }));
  assert.ok(points.some((p) => p.metal && p.nz > 0.99 && p.y > 4), 'no metal front');
  assert.ok(!points.some((p) => p.metal && p.nz < 0.5 && p.y > 4), 'metal round the sides');
});

test('glazing bars go on into a round head, inside its curve, and a round head is round in both profiles', () => {
  const e = entry({ upper: null, cornice: 'none', ground: 4.5, units: [unit({ shop: 'arches', door: null, count: 1, wide: 2, sill: 0.6, head: 2.4, bars: true })] });
  const trim = rgb(style.fronts.limestone);
  for (const detail of [1, 0]) {
    const { B, from } = build(e, { detail });
    const points = all(B, from).map((p, i) => ({ ...p, r: B.C[3 * (from + i)] }));
    const over = points.filter((p) => p.y > 2.45 && Math.abs(p.r - trim[0]) < 1e-6 && Math.abs(p.z - 8.022) < 0.004);
    if (!detail) { assert.equal(over.length, 0, 'Smooth has no bars'); }
    else assert.ok(over.some((p) => p.y > 3.3), 'no bar reaches up into the head');
    for (const p of over) assert.ok(Math.hypot(p.x - 6, p.y - 2.4) <= 1.03, `a bar past the curve at ${p.x}, ${p.y}`);
    const rim = new Set(points.filter((p) => p.y >= 2.4 && Math.abs(Math.hypot(p.x - 6, p.y - 2.4) - 1) < 1e-5).map((p) => p.x.toFixed(3)));
    assert.ok(rim.size >= 9, `a head of ${rim.size - 1} straight pieces`);
  }
});

test('a porch on a deck has posts that keep to the wall under it and a roof over head height', () => {
  const e = entry({ upper: null, cornice: 'none', deck: { at: [0, 1], y: 3, out: 1.2, colour: 'greenTrim', roof: { y: 5.3, colour: 'shingle' } } });
  const { B, from } = build(e);
  const cast = rayTree(geometry(B));
  for (const x of [0.09, 11.91]) {
    assert.ok(cast([x, 1.5, 9], [0, 0, -1], 3).front < 0.77, `no post under the deck at ${x}`);
    assert.ok(cast([x, 4.5, 11], [0, 0, -1], 5).front < 2, `no post on the deck at ${x}`);
  }
  for (const p of all(B, from)) if (p.y < 2.5) assert.ok(p.z <= 8.25, `${(p.z - 8).toFixed(2)} m out at ${p.y}`);
  assert.ok(all(B, from).some((p) => p.y > 5.6 && p.z <= 8.05), 'no roof');
});
