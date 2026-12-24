import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTileBuildings, hash } from '../../src/world/buildings.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { palette } from '../../src/world/look.js';
import { rgb } from '../../src/world/batch.js';
import { triangulate } from '../../src/world/roofs.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { HAND, V } from './hand-roofs.js';

const tile = (b, heightAt) => {
  const json = { v: 1, b: Array.isArray(b) ? b : [b], p: [], a: [], t: [] };
  return { json, records: decodeBuildings(json, 0, 0, heightAt) };
};
const sq = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s].map(v => v * 10); // decimetres
const base = { h: 10, y: 3, y0: 2.5, k: 'yes' };
const tris = mesh => mesh.geometry.index.count / 3;
const ys = (mesh, near) => { const P = mesh.geometry.attributes.position, out = new Set(); for (let i = 0; i < P.count; i++) if (near(P.getX(i), P.getZ(i))) out.add(+P.getY(i).toFixed(2)); return [...out].sort((a, b) => a - b); };

test('a plain building is one mesh whose top is base + h', () => {
  const m = buildTileBuildings(tile({ id: 'w1', ...base, r: [sq(0, 0, 20)] }));
  assert.ok(m.isMesh);
  const top = Math.max(...ys(m, () => true));
  assert.ok(top >= 13 + 0.7 - 1e-6 && top <= 13 + 0.7 + 0.05 + 1e-6, `top ${top}`); // 400 m2: parapet on top
  assert.ok(Math.min(...ys(m, () => true)) <= 1.9 + 1e-6, 'walls reach below the lowest ground');
});

test('a ring with a hole has a cap that leaves the courtyard open', () => {
  const m = buildTileBuildings(tile({ id: 'w2', ...base, r: [sq(0, 0, 40), sq(10, 10, 20).reverse().reduce((a, v, i, r) => (i % 2 ? a : [...a, r[i + 1], v]), [])] }));
  // total area of the cap triangles at the roof height must be 40 * 40 - 20 * 20 = 1200 (minus the parapet inset)
  const P = m.geometry.attributes.position, I = m.geometry.index, N = m.geometry.attributes.normal;
  let area = 0;
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2);
    if (N.getY(a) < 0.99 || P.getY(a) < 12.9 || P.getY(a) > 13.1) continue; // roof triangles only (parapet top is 0.7 higher)
    area += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a))) / 2;
  }
  assert.ok(area > 1000 && area < 1200, `roof area ${area}`);
});

test('a skipped id gives an empty Group, and an _k suffix is skipped with its relation', () => {
  const t = tile([{ id: 'r5', ...base, r: [sq(0, 0, 20)] }, { id: 'r5_1', ...base, r: [sq(30, 0, 20)] }]);
  const g = buildTileBuildings(t, new Set(['r5']));
  assert.ok(g.isGroup && g.children.length === 0);
  assert.ok(buildTileBuildings(t, new Set()).isMesh);
});

test('a tile with no buildings, or a tiny ring, gives an empty Group', () => {
  assert.ok(buildTileBuildings({ json: null, records: [] }).isGroup);
  const m = buildTileBuildings(tile({ id: 'w3', ...base, r: [[0, 0, 10, 0]] }));
  assert.ok(m.isGroup && m.children.length === 0);
});

test('the winding of every triangle matches its stored normal, so FrontSide is enough', () => {
  const t = tile({ id: 'r9', ...base, r: [sq(0, 0, 20)], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] }, () => 2.5);
  const m = buildTileBuildings(t), P = m.geometry.attributes.position, N = m.geometry.attributes.normal, I = m.geometry.index;
  let bad = 0;
  for (let k = 0; k < I.count; k += 3) {
    const a = I.getX(k), b = I.getX(k + 1), c = I.getX(k + 2);
    const u = new THREE.Vector3(P.getX(b) - P.getX(a), P.getY(b) - P.getY(a), P.getZ(b) - P.getZ(a));
    const v = new THREE.Vector3(P.getX(c) - P.getX(a), P.getY(c) - P.getY(a), P.getZ(c) - P.getZ(a));
    if (u.cross(v).dot(new THREE.Vector3(N.getX(a), N.getY(a), N.getZ(a))) < 0) bad++;
  }
  assert.equal(bad, 0);
});

test('a passage opens the wall from the ceiling up and has a ceiling slab at ceil', () => {
  const ground = () => 2.5;
  const t = tile({ id: 'r9', ...base, r: [sq(0, 0, 20)], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] }, ground);
  const { ceil } = t.records[0].gaps[0];
  assert.ok(Math.abs(ceil - 5.5) < 1e-9, `ceil ${ceil}`);
  const m = buildTileBuildings(t);
  // the west wall (x = 0) has vertices at the ceiling inside the passage band (z 7..13), and none below it there
  const edge = ys(m, (x, z) => Math.abs(x) < 1e-6 && Math.abs(z - 7) < 1e-6); // where the raised piece meets the wall
  assert.ok(edge.includes(5.5), `west wall heights at the band edge ${edge}`);
  // ceiling slab: horizontal triangles at ceil facing down
  const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
  let slab = 0;
  for (let i = 0; i < P.count; i++) if (N.getY(i) < -0.99 && Math.abs(P.getY(i) - 5.5) < 1e-6) slab++;
  assert.ok(slab >= 4, 'ceiling vertices at ceil');
  // without ceilings from the streamer, the fallback is base + c
  const fb = tile({ id: 'r9', ...base, r: [sq(0, 0, 20)], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] });
  assert.ok(ys(buildTileBuildings(fb), (x, z) => Math.abs(x) < 1e-6 && Math.abs(z - 7) < 1e-6).includes(6)); // base 3 + c 3
});

test('a thin building whose parapet inset would fold gets no parapet and a roof inside its footprint', () => {
  // 100 m2, so it wants a parapet, but 0.3 m of inset on each side would turn it inside out
  const m = buildTileBuildings(tile({ id: 'w4', ...base, r: [[0, 0, 2000, 0, 2000, 5, 0, 5]] })); // 200 m x 0.5 m
  const top = Math.max(...ys(m, () => true));
  assert.ok(top < 13.06, `no parapet, top ${top}`);
});

test('a passage with one band edge outside the footprint still gets a downward ceiling over the whole band inside', () => {
  const t = tile({ id: 'w6', ...base, r: [sq(0, 0, 20)], g: [{ a: [0, 10], b: [200, 10], w: 6, c: 3 }] }, () => 2.5); // z -2..4: north edge outside
  const { ceil } = t.records[0].gaps[0];
  const m = buildTileBuildings(t), P = m.geometry.attributes.position, N = m.geometry.attributes.normal, I = m.geometry.index;
  let area = 0;
  for (let k = 0; k < I.count; k += 3) {
    const a = I.getX(k), b = I.getX(k + 1), c = I.getX(k + 2);
    if (N.getY(a) > -0.99 || Math.abs(P.getY(a) - ceil) > 1e-6) continue;
    area += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a))) / 2;
  }
  assert.ok(Math.abs(area - 80) < 0.8, `ceiling area ${area}, band inside the footprint is 80`);
});

test('a stadium’s walls are rows 0.9 m apart with no windows, in as many triangles as any building', () => {
  const of = k => buildTileBuildings(tile({ id: 'w7', ...base, k, r: [sq(0, 0, 20)] }));
  // The [floor height, window width, bay width, span of whole bays] of every windowed-wall vertex.
  const styles = mesh => {
    const { aFac: F, aStyle: S } = mesh.geometry.attributes, out = new Set();
    for (let i = 0; i < F.count; i++) if (F.getW(i) === 1) out.add([+S.getX(i).toFixed(3), +S.getY(i).toFixed(3), S.getZ(i), S.getW(i)].join());
    return [...out];
  };
  assert.deepEqual(styles(of('stadium')), ['0.9,0,1000000,0'], 'window width 0 and no bay on any wall');
  assert.ok(styles(of('yes')).every(st => +st.split(',')[1] > 0 && +st.split(',')[3] > 0), 'other buildings keep their windows');
  assert.equal(tris(of('stadium')), tris(of('yes')));
});

// -- roofs ----------------------------------------------------------------------------------

const roofed = (r, extra = {}, heightAt) => tile({ id: 'w1', k: 'house', h: 5, y: 3, y0: 2.5, r: r.rings, f: r.f, ...extra }, heightAt);
const LIFT = hash('w1') * 0.05;
// The triangles of a mesh, each { p: three points, n: the normal, kind: aFac.w, top: aFac.z, trim }.
function triangles(mesh) {
  const { position: P, normal: N, color: C, aFac: F } = mesh.geometry.attributes, I = mesh.geometry.index, t = rgb(palette.trim);
  const out = [];
  for (let k = 0; k < I.count; k += 3) {
    const at = [0, 1, 2].map((i) => I.getX(k + i)), a = at[0];
    out.push({
      p: at.map((i) => [P.getX(i), P.getY(i), P.getZ(i)]), n: [N.getX(a), N.getY(a), N.getZ(a)], kind: F.getW(a), top: F.getZ(a),
      trim: Math.abs(C.getX(a) - t[0]) + Math.abs(C.getY(a) - t[1]) + Math.abs(C.getZ(a) - t[2]) < 1e-4,
    });
  }
  return out;
}
const planArea = ({ p }) => Math.abs((p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) - (p[2][0] - p[0][0]) * (p[1][2] - p[0][2])) / 2;
const wound = ({ p, n, kind, trim }) => {
  // A roof face is wound by what is seen from above: a sliver of one that is not quite flat may be far off its normal.
  if (kind === 0 && !trim && n[1] > 0) return (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) >= -1e-3;
  const u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]);
  return (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2] >= -1e-3; // three corners in a line have no side
};

test('a gabled house reaches its ridge, has its cornice at the eaves and no window on the gable', () => {
  const all = triangles(buildTileBuildings(roofed(HAND.gable)));
  const top = Math.max(...all.flatMap((t) => t.p.map((p) => p[1])));
  assert.ok(Math.abs(top - (8 + LIFT)) < 1e-5, `ridge ${top}`);
  assert.equal(all.filter((t) => t.trim).length, 0, 'no parapet on a pitched roof');
  const windowed = all.filter((t) => t.kind === 1);
  assert.ok(windowed.length > 0);
  for (const t of windowed) for (const p of t.p) assert.ok(p[1] <= 6 + LIFT + 1e-5, `facade up to ${p[1]}`);
  const gables = all.filter((t) => Math.abs(t.n[1]) < 0.01 && t.p.some((p) => p[1] > 6.5));
  assert.equal(gables.length, 4, 'two halves at each end');
  for (const t of gables) assert.equal(t.kind, 2, 'the wall under the rake is plain');
  // the eave sides have a cornice (a positive top), the gable ends have none
  for (const t of windowed) assert.equal(t.top > 0, Math.abs(t.n[2]) > 0.9, `top ${t.top} on a wall facing ${t.n}`);
});

test('triangles of a face use a corner in the middle of a straight side', () => {
  const xz = [0, 0, 50, 0, 100, 0, 100, 40, 100, 100, 0, 100];
  const cut = triangulate(xz);
  assert.equal(cut.length, 4);
  assert.equal(new Set(cut.flat()).size, 6);
  const area = cut.reduce((sum, [a, b, c]) => sum + Math.abs((xz[2 * b] - xz[2 * a]) * (xz[2 * c + 1] - xz[2 * a + 1]) - (xz[2 * c] - xz[2 * a]) * (xz[2 * b + 1] - xz[2 * a + 1])) / 2, 0);
  assert.equal(area, 10000);
});

test('parapets go round a flat roof and join where it is cut into pieces', () => {
  const top = (name, y) => triangles(buildTileBuildings(roofed(HAND[name], { k: 'yes' })))
    .filter((t) => t.trim && t.n[1] > 0.9 && Math.abs(t.p[0][1] - (y + LIFT + 0.7)) < 1e-4).reduce((sum, t) => sum + planArea(t), 0);
  // 10 m square round a 4 m courtyard in four faces: a strip 0.3 m wide inside each of the two outlines, nothing twice
  assert.ok(Math.abs(top('court', 8) - ((100 - 9.4 ** 2) + (4.6 ** 2 - 16))) < 1e-3, `${top('court', 8)}`);
  // the block's own parapet, and the one of the roof round it, along the outline only
  assert.ok(Math.abs(top('block', 9) - (32 - 7.4 * 3.4)) < 1e-3, `block ${top('block', 9)}`);
  assert.ok(Math.abs(top('block', 7) - (200 - 19.4 * 9.4)) < 1e-3, `round it ${top('block', 7)}`);
});

test('a small stair head gets no parapet, and a flat strip in a pitched roof none either', () => {
  // the block of the hand-made roof, shrunk to 2 m by 4 m: 8 m2
  const small = structuredClone(HAND.block);
  for (let i = 0; i < small.f.v.length; i += 3) {
    if (small.f.v[i] === 100) small.f.v[i] = 70;
    else if (small.f.v[i] === 140) small.f.v[i] = 80;
  }
  const t = triangles(buildTileBuildings(roofed(small, { k: 'yes' })));
  assert.equal(t.filter((q) => q.trim && q.p[0][1] > 9.5).length, 0);
  // a flat strip 4 m wide along the ridge of a roof that falls to both sides of it
  const strip = {
    rings: [[0, 0, 200, 0, 200, 100, 0, 100]],
    f: { v: V([0, 0, 300], [200, 0, 300], [200, 30, 500], [0, 30, 500], [200, 70, 500], [0, 70, 500], [200, 100, 300], [0, 100, 300]),
      f: [[0, 1, 2, 3], [3, 2, 4, 5], [5, 4, 6, 7]] },
  };
  assert.equal(triangles(buildTileBuildings(roofed(strip, { k: 'yes' }))).filter((q) => q.trim).length, 0);
});

test('a wall between parts that is high and long has windows measured from the lower roof', () => {
  // 20 m by 10 m: the west half at 4 m, the east half at 9 m
  const two = {
    rings: [[0, 0, 200, 0, 200, 100, 0, 100]],
    f: { v: V([0, 0, 400], [100, 0, 400], [100, 100, 400], [0, 100, 400], [100, 0, 900], [200, 0, 900], [200, 100, 900], [100, 100, 900]), f: [[0, 1, 2, 3], [4, 5, 6, 7]] },
  };
  const mesh = buildTileBuildings(roofed(two, { k: 'yes', h: 9 }));
  const { position: P, normal: N, aFac: F } = mesh.geometry.attributes;
  const v = [];
  for (let i = 0; i < P.count; i++) if (F.getW(i) === 3) { v.push(F.getY(i)); assert.ok(N.getX(i) < -0.99 && P.getX(i) === 10, 'faces the lower part'); }
  assert.equal(v.length, 4);
  assert.ok(Math.abs(Math.min(...v)) < 1e-5 && Math.abs(Math.max(...v) - 5.7) < 1e-4, `from the lower roof to the parapet: ${v}`);
});

// Every upright windowed panel is centred on its run of bays: its two ends are as far from the ends of the span.
function runs(mesh, kind) {
  const { position: P, normal: N, aFac: F, aStyle: S } = mesh.geometry.attributes, out = [];
  for (let i = 0; i < P.count; i++) if (F.getW(i) === kind) out.push({ x: P.getX(i), y: P.getY(i), z: P.getZ(i), nx: N.getX(i), u: F.getX(i), top: Math.abs(F.getZ(i)), span: S.getW(i) });
  return out;
}

test('a step in the height of a wall between parts starts a new run of bays', () => {
  // 20 m by 20 m: the west half flat at 4 m, east of it two blocks in one line, at 9 m and at 12 m
  const three = {
    rings: [[0, 0, 200, 0, 200, 200, 0, 200]],
    f: {
      v: V([0, 0, 400], [100, 0, 400], [100, 100, 400], [100, 200, 400], [0, 200, 400],
        [100, 0, 900], [200, 0, 900], [200, 100, 900], [100, 100, 900],
        [100, 100, 1200], [200, 100, 1200], [200, 200, 1200], [100, 200, 1200]),
      f: [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]],
    },
  };
  const at = runs(buildTileBuildings(roofed(three, { k: 'yes', h: 12 })), 3).filter((q) => q.x === 10 && q.nx < 0);
  for (const [from, to] of [[0, 10], [10, 20]]) {
    const u = at.filter((q) => q.z >= from && q.z <= to && (q.z !== 10 || q.y < 20)).map((q) => q.u);
    assert.ok(u.length >= 4, `a windowed wall from z ${from} to ${to}`);
  }
  // no panel carries the bays of one block on into the other: each run of 10 m is centred on itself
  for (const q of at) assert.ok(q.u <= q.span + 1.5 && q.span <= 10, `u ${q.u} of a run whose bays span ${q.span}`);
});

test('window bays run on across the points a roof adds to a wall', () => {
  const at = runs(buildTileBuildings(roofed(HAND.block, { k: 'yes' })), 1).filter((q) => q.z === 0);
  const joint = at.filter((q) => q.x === 10).map((q) => q.u);
  assert.ok(joint.length >= 4, 'two panels meet at x = 10');
  assert.ok(joint.every((u) => Math.abs(u - joint[0]) < 1e-5), `u at the joint ${joint}`);
});

test('a step along an outline wall starts a new facade, however it is reached', () => {
  // one 30 m wall under three flat parts, at 9.0, 9.3 and 8.75 m: each is within 0.3 m of the first, not of its neighbour
  const steps = {
    rings: [[0, 0, 300, 0, 300, 100, 0, 100]],
    f: {
      v: V([0, 0, 900], [100, 0, 900], [100, 100, 900], [0, 100, 900], [100, 0, 930], [200, 0, 930], [200, 100, 930], [100, 100, 930],
        [200, 0, 875], [300, 0, 875], [300, 100, 875], [200, 100, 875]),
      f: [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]],
    },
  };
  const at = runs(buildTileBuildings(roofed(steps, { k: 'yes', h: 9 })), 1).filter((q) => q.z === 0);
  assert.ok(Math.max(...at.map((q) => q.span)) < 20, 'no run of bays over all three');
});

test('one low end does not leave a long high wall without windows', () => {
  // 20 m by 8 m, a shed that climbs from 2.4 m at the west end to 7 m at the east end
  const shed = {
    rings: [[0, 0, 200, 0, 200, 80, 0, 80]],
    f: { v: V([0, 0, 240], [200, 0, 700], [200, 80, 700], [0, 80, 240]), f: [[0, 1, 2, 3]] },
  };
  const at = runs(buildTileBuildings(roofed(shed, { k: 'yes', h: 7 })), 1).filter((q) => q.z === 0 && q.span > 0 && q.top > 3); // a lower facade has no room for a row
  assert.ok(at.length > 0, 'windows on the long wall');
  assert.ok(Math.min(...at.map((q) => q.x)) > 2, 'the low end stays plain');
});

test('a parking deck has no windows on the walls standing on its roof', () => {
  const two = {
    rings: [[0, 0, 200, 0, 200, 100, 0, 100]],
    f: { v: V([0, 0, 400], [100, 0, 400], [100, 100, 400], [0, 100, 400], [100, 0, 900], [200, 0, 900], [200, 100, 900], [100, 100, 900]), f: [[0, 1, 2, 3], [4, 5, 6, 7]] },
  };
  assert.equal(runs(buildTileBuildings(roofed(two, { k: 'parking', h: 9 })), 3).length, 0);
});

test('a passage under a roof stays below its lowest part there, with or without ground heights', () => {
  // across the north slope and south slope of the gabled house, along the north eave
  const gap = { g: [{ a: [0, 10], b: [100, 10], w: 2, c: 8 }] };
  const known = roofed(HAND.gable, gap, () => 2.5);
  assert.ok(known.records[0].gaps[0].ceil <= 5.5 + 1e-9, `${known.records[0].gaps[0].ceil}`);
  for (const t of [known, roofed(HAND.gable, gap)]) {
    const slab = triangles(buildTileBuildings(t)).filter((q) => q.n[1] < -0.99);
    assert.ok(slab.length > 0);
    for (const q of slab) assert.ok(Math.abs(q.p[0][1] - 5.5) < 1e-5, `ceiling at ${q.p[0][1]}: 0.5 m under the eave`);
  }
});

const DATA = fileURLToPath(new URL('../../public/data/t/', import.meta.url));
const shipped = () => readdirSync(DATA).filter((f) => f.endsWith('.json')).map((file) => {
  const json = JSON.parse(readFileSync(DATA + file, 'utf8')), [tx, tz] = parseKey(file.slice(0, -5));
  return { json, records: decodeBuildings(json, tx, tz) };
});

test('every triangle of every shipped building is wound to match its normal', () => {
  let bad = 0;
  for (const t of shipped()) {
    const mesh = buildTileBuildings(t);
    if (mesh.isMesh) bad += triangles(mesh).filter((q) => !wound(q) || q.p.flat().some((v) => !Number.isFinite(v))).length;
  }
  assert.equal(bad, 0);
});

test('no roof triangle is turned over, not even a sliver of a face that is not quite flat', () => {
  let over = 0;
  for (const t of shipped()) {
    for (const rec of t.records.filter((r) => r.roof)) {
      const mesh = buildTileBuildings({ json: t.json, records: [{ ...rec, gaps: [] }] });
      for (const q of triangles(mesh)) {
        if (q.kind !== 0 || q.trim || q.n[1] <= 0) continue;
        const [a, b, c] = q.p;
        const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); // twice the area seen from above
        if (up < -1e-4) over++;
      }
    }
  }
  assert.equal(over, 0);
});

// Counted, not timed: a clock fails on a busy machine. The tiles take about 1.4 times the triangles of flat boxes.
test('roofs cost less than twice the triangles and vertices of flat boxes', () => {
  const roofs = shipped(), flat = roofs.map((t) => ({ json: t.json, records: t.records.map((r) => ({ ...r, roof: null })) }));
  const count = (tiles) => tiles.map((t) => buildTileBuildings(t)).filter((m) => m.isMesh)
    .reduce(([tri, vert], m) => [tri + tris(m), vert + m.geometry.attributes.position.count], [0, 0]);
  const now = count(roofs), before = count(flat);
  now.forEach((n, i) => assert.ok(n < before[i] * 2, `${n} with roofs, ${before[i]} without`));
});

test('a low side of a tall building still gets a row of windows, on lower floors', () => {
  // a shed from 3.1 m on the north side up to 8.8 m on the south: two floors of 4.4 m, and a row of those needs 3.3 m
  const shed = {
    rings: [[0, 0, 200, 0, 200, 200, 0, 200]],
    f: { v: V([0, 0, 310], [200, 0, 310], [200, 80, 880], [0, 80, 880], [200, 200, 880], [0, 200, 880]), f: [[0, 1, 2, 3], [3, 2, 4, 5]] },
  };
  const { position: P, aFac: F, aStyle: S } = buildTileBuildings(roofed(shed, { k: 'yes', h: 8.8 })).geometry.attributes;
  let low = 0;
  for (let i = 0; i < P.count; i++) {
    if (F.getW(i) !== 1 || P.getZ(i) !== 0) continue;
    low++;
    assert.ok(0.6 + 0.612 * S.getX(i) <= Math.abs(F.getZ(i)), `no row fits: floor ${S.getX(i)} under ${F.getZ(i)}`);
  }
  assert.ok(low > 0);
});

test('the short level top of a clipped gable gets no cornice of its own', () => {
  // 10 m by 6 m: eaves at 3 m, rakes up to 5 m, and 2 m of level ridge at each end
  const clipped = {
    rings: [[0, 0, 100, 0, 100, 60, 0, 60]],
    f: { v: V([0, 0, 300], [100, 0, 300], [100, 20, 500], [0, 20, 500], [100, 40, 500], [0, 40, 500], [100, 60, 300], [0, 60, 300]),
      f: [[0, 1, 2, 3], [3, 2, 4, 5], [5, 4, 6, 7]] },
  };
  const windowed = triangles(buildTileBuildings(roofed(clipped))).filter((t) => t.kind === 1);
  for (const t of windowed) for (const p of t.p) assert.ok(p[1] <= 6 + LIFT + 1e-5, `facade up to ${p[1]}`);
});

test('floors are fitted to the height of the main facade', () => {
  // [floor height] of the windowed walls of a building of one kind, height and level count
  const floor = (k, h, lv) => {
    const t = tile({ id: 'w1', ...base, k, h, lv, r: [sq(0, 0, 8)] }), { aFac: F, aStyle: S } = buildTileBuildings(t).geometry.attributes;
    for (let i = 0; i < F.count; i++) if (F.getW(i) === 1) return +S.getX(i).toFixed(3);
  };
  assert.equal(floor('house', 5.2), 2.6);       // two floors
  assert.equal(floor('yes', 5.3), 2.65);        // not one floor of 5.3 m
  assert.equal(floor('yes', 12, 2), 4);         // the map's count does not fit: worked out from the height
  assert.equal(floor('yes', 9, 3), 3);
  assert.equal(floor('shed', 2), 2.4);
});
