import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildTileTrees, treesLayer, treeGeometry } from '../../src/world/trees.js';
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
