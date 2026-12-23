import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildTileBuildings } from '../../src/world/buildings.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';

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
