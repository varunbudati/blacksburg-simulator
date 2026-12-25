import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildTileTrees, treePlace, treesLayer, treeGeometry } from '../../src/world/trees.js';
import { palette } from '../../src/world/look.js';

const flat = (x, z) => 0.01 * x + 0.02 * z; // a slope: a tree that ignored the ground would be caught
const tile = (t, tx = 0, tz = 0) => ({ tx, tz, json: { v: 1, b: [], p: [], a: [], t } });
const meshes = g => g.children.filter(c => c.isInstancedMesh);
const lin = hex => new THREE.Color(hex);

test('two shapes, each under 120 triangles', () => {
  for (const kind of [0, 1]) {
    const g = treeGeometry(kind);
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    assert.ok(tris > 10 && tris < 120, `shape ${kind}: ${tris} triangles`);
  }
});

test('one instanced mesh per shape that the tile has, none for an empty tile', () => {
  const g = buildTileTrees(tile([100, 100, 9, 0, 300, 200, 10, 1, 500, 500, 8, 0]), flat);
  const ms = meshes(g);
  assert.equal(ms.length, 2);
  assert.deepEqual(ms.map(m => m.count).sort(), [1, 2]);
  assert.equal(meshes(buildTileTrees(tile([100, 100, 9, 0]), flat)).length, 1);
  assert.equal(meshes(buildTileTrees(tile([]), flat)).length, 0);
});

test('every tree stands on the ground at its own position, in its own tile', () => {
  const t = [0, 0, 8, 0, 1234, 567, 12, 0, 2559, 2559, 7, 0];
  const g = buildTileTrees(tile(t, 2, -1), flat);
  const m = meshes(g)[0], mat = new THREE.Matrix4(), p = new THREE.Vector3();
  for (let i = 0; i < 3; i++) {
    m.getMatrixAt(i, mat);
    p.setFromMatrixPosition(mat);
    const wx = 2 * 256 + t[i * 4] / 10, wz = -256 + t[i * 4 + 1] / 10;
    assert.ok(Math.abs(p.x - wx) < 1e-4 && Math.abs(p.z - wz) < 1e-4);
    assert.ok(Math.abs(p.y - flat(wx, wz)) < 1e-4, `tree ${i} at y ${p.y}, ground ${flat(wx, wz)}`);
  }
});

test('size follows h and varies with position; the same position always gives the same tree', () => {
  const t = [100, 100, 8, 0, 900, 700, 12, 0, 1700, 300, 8, 0];
  const a = meshes(buildTileTrees(tile(t), flat))[0], b = meshes(buildTileTrees(tile(t), flat))[0];
  assert.deepEqual([...a.instanceMatrix.array], [...b.instanceMatrix.array]);
  assert.deepEqual([...a.instanceColor.array], [...b.instanceColor.array]);
  const sy = i => { const m = new THREE.Matrix4(), s = new THREE.Vector3(); a.getMatrixAt(i, m); m.decompose(new THREE.Vector3(), new THREE.Quaternion(), s); return s.y; };
  assert.ok(sy(1) > sy(0) * 1.2, 'a 12 m tree is taller than an 8 m one');
  assert.ok(Math.abs(sy(0) - 8) < 2.5 && Math.abs(sy(1) - 12) < 3.5);
});

test('trunks are the palette trunk colour and crowns take only palette colours', () => {
  for (const kind of [0, 1]) {
    const g = treeGeometry(kind), c = g.attributes.color, tint = g.attributes.aTint;
    const trunk = lin(palette.trunk);
    let trunkVerts = 0, crownVerts = 0;
    for (let i = 0; i < c.count; i++) {
      if (tint.getX(i) === 0) {
        trunkVerts++;
        assert.ok(Math.abs(c.getX(i) - trunk.r) < 1e-5 && Math.abs(c.getY(i) - trunk.g) < 1e-5 && Math.abs(c.getZ(i) - trunk.b) < 1e-5, 'trunk vertex is not the trunk colour');
      } else crownVerts++;
    }
    assert.ok(trunkVerts > 0 && crownVerts > trunkVerts, 'both a trunk and a crown');
  }
  // instance colours: broadleaf from leaf / leafWarm, conifer from needle (a little darker or lighter)
  const t = [];
  for (let i = 0; i < 300; i++) t.push((i * 37) % 2560, (i * 91) % 2560, 9, 0);
  const g = buildTileTrees(tile(t), flat), m = meshes(g)[0];
  const allowed = [...palette.leaf, ...palette.leafWarm].map(lin);
  const seen = new Set();
  for (let i = 0; i < m.count; i++) {
    const c = new THREE.Color().fromArray(m.instanceColor.array, i * 3);
    const match = allowed.findIndex(a => { const f = (c.r + c.g + c.b) / (a.r + a.g + a.b); return f > 0.8 && f < 1.25 && Math.abs(c.r / (c.r + c.g + c.b) - a.r / (a.r + a.g + a.b)) < 0.02; });
    assert.ok(match >= 0, `instance ${i} colour is not a palette leaf colour`);
    seen.add(match);
  }
  assert.ok(seen.size >= 3, 'crowns vary');
});

test('the layer counts its trees, shares one material and leaves shared things alone on dispose', () => {
  const layer = treesLayer(flat);
  assert.equal(layer.name, 'trees');
  assert.equal(layer.count(), 0);
  const a = layer.build(tile([100, 100, 9, 0, 300, 200, 10, 1]));
  const b = layer.build(tile([100, 100, 9, 0]));
  assert.equal(layer.count(), 3);
  assert.equal(meshes(a)[0].material, meshes(b)[0].material, 'one material for all tiles');
  assert.equal(meshes(a)[0].geometry, meshes(b)[0].geometry, 'one geometry per shape for all tiles');
  let matDisposed = 0, geoDisposed = 0;
  meshes(a)[0].material.addEventListener('dispose', () => matDisposed++);
  meshes(a)[0].geometry.addEventListener('dispose', () => geoDisposed++);
  layer.dispose(a);
  assert.equal(layer.count(), 1);
  assert.equal(matDisposed + geoDisposed, 0);
});

test('a tile with no JSON gives an empty group', () => {
  const g = buildTileTrees({ tx: 0, tz: 0, json: null }, flat);
  assert.ok(g.isGroup && g.children.length === 0);
});

test('conifer crowns are the palette needle colour, a little darker or lighter', () => {
  const t = [];
  for (let i = 0; i < 120; i++) t.push((i * 41) % 2560, (i * 97) % 2560, 9, 1);
  const m = meshes(buildTileTrees(tile(t), flat))[0], needle = lin(palette.needle), sum = c => c.r + c.g + c.b;
  assert.equal(m.count, 120);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < m.count; i++) {
    const c = new THREE.Color().fromArray(m.instanceColor.array, i * 3), f = sum(c) / sum(needle);
    assert.ok(Math.abs(c.r / sum(c) - needle.r / sum(needle)) < 1e-3 && Math.abs(c.g / sum(c) - needle.g / sum(needle)) < 1e-3, `instance ${i} is not needle-coloured`);
    lo = Math.min(lo, f); hi = Math.max(hi, f);
  }
  assert.ok(lo >= 0.89 && hi <= 1.11 && hi - lo > 0.05, `brightness ${lo}..${hi}`);
});

test('each mesh bounding sphere holds every instance, so tiles are culled as a unit and never vanish early', () => {
  const t = [];
  for (let i = 0; i < 200; i++) t.push((i * 53) % 2560, (i * 131) % 2560, 7 + (i % 8), i % 3 === 0 ? 1 : 0);
  const mat = new THREE.Matrix4(), p = new THREE.Vector3();
  for (const m of meshes(buildTileTrees(tile(t, 3, -2), flat))) {
    assert.ok(m.boundingSphere, 'bounding sphere is set');
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, mat);
      p.setFromMatrixPosition(mat);
      assert.ok(m.boundingSphere.containsPoint(p), `instance ${i} is outside the sphere`);
      p.y += 7 * 1.15; // the crown top of the tallest tree is inside too
      assert.ok(m.boundingSphere.containsPoint(p) || p.distanceTo(m.boundingSphere.center) < m.boundingSphere.radius + 20);
    }
  }
});

test('a tall tree is slender: over 14 m the width grows half as fast as the height', () => {
  const at = (h, kind) => treePlace([700, 900, h, kind], 0, 0, 0);
  for (const kind of [0, 1]) {
    const share = at(14, kind).wide / 14;
    for (const [h, wide] of [[7, 7], [10, 10], [14, 14], [20, 17], [30, 22]]) assert.ok(Math.abs(at(h, kind).wide - wide * share) < 1e-9, `${h} m, kind ${kind}`);
    assert.ok(Math.abs(at(30, kind).tall / at(14, kind).tall - 30 / 14) < 1e-9);
  }
});

// the Realistic look reads the same places (treePlace): Classic's matrices and colours must not move by it
test('Classic places its trees as before', () => {
  for (const [tx, tz, count, hash] of [[0, 0, 182, 'fce999ad776fa432d340e7eb036580079232d2c9'], [-3, 2, 127, 'b20f7945497abcab143b868b0ed8e2c45a9a0c9e']]) {
    const json = JSON.parse(readFileSync(new URL(`../../public/data/t/${tx}_${tz}.json`, import.meta.url)));
    const g = buildTileTrees({ tx, tz, json }, flat), sha = createHash('sha1');
    for (const m of meshes(g)) for (const a of [m.instanceMatrix.array, m.instanceColor.array]) sha.update(Array.from(a, v => v.toFixed(3)).join());
    assert.deepEqual([g.userData.count, sha.digest('hex')], [count, hash], `tile ${tx}_${tz}`);
  }
});

const broadleaf = group => meshes(group).find(m => m.geometry !== treeGeometry(1)).geometry;
const trianglesOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const campus = { tx0: 0, tz0: 0, tx1: 1, tz1: 1 };
const one = [100, 100, 9, 0];

test('seen from the town, a broadleaf tree two tiles off or further is drawn with fewer triangles', () => {
  const layer = treesLayer(flat, campus);
  const groups = [10, 11, 12, 15].map(tx => layer.build(tile(one, tx, 10)));
  layer.follow(10 * 256 + 5, 10 * 256 + 5);
  assert.deepEqual(groups.map(g => broadleaf(g) === treeGeometry(0)), [true, true, false, false]);
  assert.ok(trianglesOf(broadleaf(groups[2])) * 2.5 < trianglesOf(treeGeometry(0)));
  layer.follow(13 * 256 + 5, 10 * 256 + 5);
  assert.deepEqual(groups.map(g => broadleaf(g) === treeGeometry(0)), [false, true, true, false]); // two off: as before
  layer.follow(14 * 256 + 5, 10 * 256 + 5);
  assert.deepEqual(groups.map(g => broadleaf(g) === treeGeometry(0)), [false, false, true, true]);
});

test('pacing across a tile edge does not swap the trees two tiles off back and forth', () => {
  const layer = treesLayer(flat, campus);
  const west = layer.build(tile(one, 9, 10)), east = layer.build(tile(one, 12, 10));
  layer.follow(10 * 256 + 250, 10 * 256 + 5);
  layer.follow(11 * 256 + 5, 10 * 256 + 5);
  const shapes = () => [west, east].map(g => broadleaf(g) === treeGeometry(0));
  const after = shapes();
  for (let i = 0; i < 3; i++) {
    layer.follow(10 * 256 + 250, 10 * 256 + 5);
    assert.deepEqual(shapes(), after);
    layer.follow(11 * 256 + 5, 10 * 256 + 5);
    assert.deepEqual(shapes(), after);
  }
});

test('a tile built after the player arrived takes its shape at once', () => {
  const layer = treesLayer(flat, campus);
  layer.follow(10 * 256 + 5, 10 * 256 + 5);
  assert.notEqual(broadleaf(layer.build(tile(one, 13, 10))), treeGeometry(0));
  assert.equal(broadleaf(layer.build(tile(one, 9, 9))), treeGeometry(0));
});

test('campus trees are always whole, and so is every tree seen from campus', () => {
  const layer = treesLayer(flat, campus);
  const home = layer.build(tile(one, 1, 1)), out = layer.build(tile(one, 6, 1));
  layer.follow(5 * 256, 5 * 256);
  assert.equal(broadleaf(home), treeGeometry(0));
  layer.follow(5, 5); // on campus
  assert.equal(broadleaf(out), treeGeometry(0));
  layer.follow(5 * 256, 5 * 256);
  assert.equal(broadleaf(home), treeGeometry(0));
});

test('a released tile is forgotten', () => {
  const layer = treesLayer(flat, campus);
  const group = layer.build(tile(one, 13, 10));
  layer.dispose(group);
  layer.follow(10 * 256, 10 * 256);
  assert.equal(broadleaf(group), treeGeometry(0));
});
