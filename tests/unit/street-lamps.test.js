// The street lamps downtown: their shape, where they are drawn, and what they cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createStreetLamps, lampShapes, VIEW } from '../../src/world/street-lamps.js';
import { LAMPS, LAMP } from '../../src/shared/lamp-posts.js';
import { tileKey, tileOf } from '../../src/shared/tilegrid.js';
import { palette } from '../../src/world/look.js';

const triangles = (g) => g.attributes.position.count / 3;
const reach = (g, from, to) => { // the widest it is between two heights
  const p = g.attributes.position;
  let r = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) >= from && p.getY(i) <= to) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  return r;
};

test('the lamp is 4 m tall on a foot that goes into the ground, with a globe wider than its post', () => {
  for (const [name, g] of Object.entries(lampShapes(palette))) {
    g.computeBoundingBox();
    assert.ok(Math.abs(g.boundingBox.max.y - LAMP.height) < 0.05, `${name}: ${g.boundingBox.max.y} m`);
    assert.ok(g.boundingBox.min.y <= -0.25, `${name}: foot at ${g.boundingBox.min.y} m`);
    assert.ok(reach(g, -1, 4) <= LAMP.foot + 0.02, `${name}: wider than what is solid`);
    assert.ok(reach(g, 3.3, 3.75) > 2.5 * reach(g, 1, 3), `${name}: no globe`);
  }
});

test('up to 350 triangles near and few far off', () => {
  const g = lampShapes(palette);
  assert.ok(triangles(g.near) <= 350, `${triangles(g.near)}`);
  assert.ok(triangles(g.far) <= 60, `${triangles(g.far)}`);
  assert.ok(triangles(g.shade) <= 60, `${triangles(g.shade)}`);
});

// lamps along x from the origin, `step` m apart, and a world holding the tiles they are on
function world(n, step, more = {}) {
  const at = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) at.set([i * step + 1, 1], 2 * i);
  const lamps = createStreetLamps({ lamps: at, palette, ground: (x) => x / 100, ...more });
  const scene = new THREE.Scene(), tileGroups = new Map();
  const load = (x, z) => {
    const [tx, tz] = tileOf(x, z), key = tileKey(tx, tz);
    if (tileGroups.has(key)) return;
    const group = lamps.layer.build({ key }), tile = new THREE.Group();
    tile.add(group); scene.add(tile);
    tileGroups.set(key, [tile, group]);
  };
  for (let i = 0; i < n; i++) load(at[2 * i], at[2 * i + 1]);
  const drop = (x, z) => {
    const key = tileKey(...tileOf(x, z)), [tile, group] = tileGroups.get(key);
    scene.remove(tile); lamps.layer.dispose(group); tileGroups.delete(key);
  };
  const mesh = (name) => lamps.object.getObjectByName(name);
  const places = (name) => Array.from({ length: mesh(name).count }, (_, i) => {
    const m = new THREE.Matrix4();
    mesh(name).getMatrixAt(i, m);
    return new THREE.Vector3().setFromMatrixPosition(m);
  });
  return { lamps, mesh, places, load, drop };
}

test('a lamp stands on the ground where its tile is, and goes with it', () => {
  const { lamps, places, drop } = world(2, 1000);
  lamps.update(0, 0);
  assert.equal(places('lamps-near').length, 1);
  assert.ok(Math.abs(places('lamps-near')[0].y - 0.01) < 1e-6);
  drop(1, 1);
  lamps.update(0, 0);
  assert.equal(places('lamps-near').length + places('lamps-far').length, 0);
});

test('a tile that is disposed of is forgotten, though its group is still in the scene', () => {
  const lamps = createStreetLamps({ lamps: new Float32Array([1, 1]), palette, ground: () => 0 });
  const group = lamps.layer.build({ key: tileKey(...tileOf(1, 1)) }), tile = new THREE.Group();
  tile.add(group);
  new THREE.Scene().add(tile);
  lamps.update(0, 0);
  assert.equal(lamps.shown(), 1);
  lamps.layer.dispose(group);
  lamps.update(0, 0);
  assert.equal(lamps.shown(), 0);
});

test('far off the globe is as full as near, so that it does not change size at 40 m', () => {
  const g = lampShapes(palette);
  // a ring low on the globe, not only its foot and its top
  assert.ok(reach(g.far, 3.38, 3.5) >= 0.9 * reach(g.near, 3.38, 3.5), `${reach(g.far, 3.38, 3.5)} of ${reach(g.near, 3.38, 3.5)}`);
});

test('a tile that is not in the scene yet shows nothing, and shows when it is', () => {
  const lamps = createStreetLamps({ lamps: new Float32Array([1, 1]), palette, ground: () => 0 });
  const group = lamps.layer.build({ key: tileKey(...tileOf(1, 1)) }), tile = new THREE.Group();
  tile.add(group);
  lamps.update(0, 0);
  assert.equal(lamps.shown(), 0);
  new THREE.Scene().add(tile);
  lamps.update(0, 0);
  assert.equal(lamps.shown(), 1);
});

test('the whole lamp near, a simple one from 40 m, none beyond 250 m', () => {
  const { lamps, places } = world(30, 10);
  lamps.update(0, 0);
  assert.ok(places('lamps-near').every((p) => Math.hypot(p.x, p.z) < VIEW.near) && places('lamps-near').length === 4);
  assert.ok(places('lamps-far').every((p) => Math.hypot(p.x, p.z) >= VIEW.near && Math.hypot(p.x, p.z) < VIEW.far));
  assert.equal(lamps.shown(), 25);
  assert.ok(VIEW.near === 40 && VIEW.far === 250);
  lamps.update(200, 0);
  assert.ok(places('lamps-near').some((p) => p.x > 190));
});

test('two draw calls, and in Realistic one more that only the sun sees', () => {
  const eye = new THREE.Layers(), sun = new THREE.Layers();
  sun.set(1);
  const plain = world(3, 10);
  plain.lamps.update(0, 0);
  assert.deepEqual(plain.lamps.object.children.map((m) => m.name), ['lamps-near', 'lamps-far']);
  const makeMaterial = () => new THREE.ShaderMaterial();
  const lit = world(3, 10, { makeMaterial });
  lit.lamps.update(0, 0);
  const meshes = lit.lamps.object.children;
  assert.equal(meshes.filter((m) => m.layers.test(eye)).length, 2);
  const cast = meshes.filter((m) => m.userData.cast);
  assert.equal(cast.length, 1);
  assert.ok(cast[0].layers.test(sun) && !cast[0].layers.test(eye));
  assert.equal(cast[0].count, 3);
});

test('never more than 10,000 triangles, the nearest first', () => {
  const { lamps, mesh, places } = world(400, 0.5, { makeMaterial: () => new THREE.ShaderMaterial() });
  lamps.update(0, 0);
  const total = lamps.object.children.reduce((sum, m) => sum + m.count * triangles(m.geometry), 0);
  assert.ok(total <= 10_000 && total > 9_000, `${total}`);
  assert.equal(lamps.shownTriangles(), total);
  assert.ok(places('lamps-near').some((p) => p.x < 2) && mesh('lamps-near').count > 0);
});

test('the list is pairs of metres', () => {
  assert.ok(LAMPS instanceof Float32Array && LAMPS.length % 2 === 0 && LAMPS.length > 0);
  assert.deepEqual(LAMP, { foot: 0.22, height: 4 });
});
