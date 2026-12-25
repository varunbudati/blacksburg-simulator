// The Realistic look's trees: the shapes and their levels of detail, which trees each mesh holds, and the leaf atlas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { treeShape, SEEN } from '../../src/realistic/tree-shapes.js';
import { realTrees } from '../../src/realistic/trees.js';
import { LOD, FADE } from '../../src/realistic/layout.js';
import { parseKey, tileKey } from '../../src/shared/tilegrid.js';
import { shippedTiles } from './shipped.js';

const root = new URL('../../', import.meta.url);
const SHAPES = [0, 1, 2, 3, 4], LEVELS = [0, 1, 2], DETAILS = [0, 1];
const PROFILE = ['smooth', 'detailed'];
const flat = () => 0;

// height and reach of what is seen of a shape: the middles of each card's sides, pulled in as the picture's margin is
function extent(g) {
  let top = 0, out = 0;
  const at = i => [g.position[3 * i], g.position[3 * i + 1], g.position[3 * i + 2]];
  for (let i = 0; i < g.tint.length;) {
    if (!g.tint[i]) { i++; continue; }
    const centre = at(i).map((v, k) => (v + at(i + 2)[k]) / 2);
    for (let side = 0; side < 4; side++) {
      const p = at(i + side).map((v, k) => centre[k] + ((v + at(i + (side + 1) % 4)[k]) / 2 - centre[k]) * SEEN);
      top = Math.max(top, p[1]);
      out = Math.max(out, Math.hypot(p[0], p[2]));
    }
    i += 4;
  }
  return { top, out };
}

test('every level has a trunk from the ground, marked as bark', () => {
  for (const detail of DETAILS) for (const s of SHAPES) for (const l of LEVELS) {
    const g = treeShape(s, l, detail);
    let low = 1, bark = 0;
    for (let i = 0; i < g.tint.length; i++) {
      if (g.tint[i] !== 0) continue;
      bark++;
      low = Math.min(low, g.position[3 * i + 1]);
    }
    assert.ok(bark > 0 && low <= 0, `shape ${s} level ${l}: ${bark} bark vertices from ${low}`);
    const n = g.tint.length;
    assert.ok(g.position.length === 3 * n && g.normal.length === 3 * n && g.uv.length === 2 * n && g.ao.length === n);
    assert.ok(g.index.every(i => i < n));
  }
});

test('a near trunk is no thicker than 1/60 of the height in radius above its flare', () => {
  for (const detail of DETAILS) for (const s of SHAPES) {
    const g = treeShape(s, 0, detail), ring = [];
    // the first ring of bark above the ground: where the flare ends
    for (let i = 0; i < g.tint.length; i++) {
      const y = g.position[3 * i + 1];
      if (g.tint[i] === 0 && y > 0.02 && y < 0.05) ring.push([g.position[3 * i], g.position[3 * i + 2]]);
    }
    const sides = ring.slice(1); // the first corner is there twice
    const middle = [0, 1].map(k => sides.reduce((sum, p) => sum + p[k], 0) / sides.length);
    const radius = Math.max(...sides.map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1])));
    assert.ok(radius > 0.008 && radius <= 1 / 60, `shape ${s}: ${radius}`);
  }
});

test('levels share height and width within 8%', () => {
  for (const detail of DETAILS) for (const s of SHAPES) {
    const near = extent(treeShape(s, 0, detail));
    assert.ok(Math.abs(near.top - 1) < 0.01, `height ${near.top}`);
    assert.ok(near.out <= (s < 3 ? 0.31 : 0.30) + 1e-6, `shape ${s} reaches ${near.out}`);
    for (const l of [1, 2]) {
      const e = extent(treeShape(s, l, detail));
      assert.ok(Math.abs(e.top / near.top - 1) <= 0.08 && Math.abs(e.out / near.out - 1) <= 0.08, `shape ${s} level ${l}: ${e.top}, ${e.out}`);
    }
  }
});

test('triangles stay within the profile table', () => {
  const limit = [[450, 150, 40], [900, 220, 60]];
  for (const detail of DETAILS) for (const s of SHAPES) for (const l of LEVELS) {
    const n = treeShape(s, l, detail).index.length / 3;
    assert.ok(n <= limit[detail][l], `detail ${detail} shape ${s} level ${l}: ${n}`);
  }
});

test('the same shape twice gives the same bytes', () => {
  for (const s of SHAPES) for (const l of LEVELS) {
    const a = treeShape(s, l), b = treeShape(s, l);
    for (const key of Object.keys(a)) assert.deepEqual(a[key], b[key], `${s} ${l} ${key}`);
  }
});

// -- the field -------------------------------------------------------------------------------------------------------

function make(profileName = 'detailed') {
  const scene = new THREE.Scene();
  const trees = realTrees({ scene, atlas: new THREE.Texture(), heightAt: flat, profileName });
  const drawn = () => {
    const levels = [0, 0, 0];
    for (const s of SHAPES) for (const l of LEVELS) levels[l] += scene.getObjectByName(`tree:${s}:${l}`).count;
    return levels;
  };
  const cast = () => SHAPES.reduce((n, s) => n + scene.getObjectByName(`tree:cast:${s}`).count, 0);
  const add = (tx, tz, t) => {
    const tileData = { tx, tz, json: { t } };
    const object = trees.layer.build(tileData);
    trees.show(tileKey(tx, tz));
    return object;
  };
  return { scene, trees, drawn, cast, add };
}

// one broadleaf tree at (10, 10)
const ONE = [100, 100, 10, 0];

test('levels are picked by distance, both inside a fade band', () => {
  for (const profile of PROFILE) {
    const { trees, drawn, add } = make(profile), [near, far] = LOD[profile];
    add(0, 0, ONE);
    const at = d => { trees.update(new THREE.Vector3(10 + d, 0, 10)); return drawn(); };
    assert.deepEqual(at(3), [1, 0, 0]);
    assert.deepEqual(at(near - FADE / 2), [1, 1, 0]);
    assert.deepEqual(at(near + FADE / 2), [1, 1, 0]);
    assert.deepEqual(at((near + far) / 2), [0, 1, 0]);
    assert.deepEqual(at(far + FADE / 2), [0, 1, 1]);
    assert.deepEqual(at(far + 60), [0, 0, 1]);
  }
});

test('the meshes are refilled only when the camera has moved 2 m or a tile came or went', () => {
  const { trees, add } = make(), at = x => trees.update(new THREE.Vector3(x, 0, 0));
  add(0, 0, ONE);
  assert.equal(at(0), true);
  assert.equal(at(1.9), false);
  assert.equal(at(2.1), true);
  add(1, 0, ONE);
  assert.equal(at(2.1), true);
});

test('a built tile is drawn only once it is shown, and many trees grow the meshes', () => {
  const { trees, drawn } = make(), t = [];
  for (let i = 0; i < 400; i++) t.push((i * 37) % 2560, (i * 91) % 2560, 9, i % 4 === 0 ? 1 : 0);
  trees.layer.build({ tx: 0, tz: 0, json: { t } });
  assert.equal(trees.layer.count(), 400);
  trees.update(new THREE.Vector3(-1000, 0, 0));
  assert.deepEqual(drawn(), [0, 0, 0]);
  trees.show(tileKey(0, 0));
  trees.update(new THREE.Vector3(-1000, 0, 0));
  assert.deepEqual(drawn(), [0, 0, 400]);
});

test('casters are one level for every tree in the box', () => {
  for (const profile of PROFILE) {
    const { scene, trees, cast, add } = make(profile);
    add(0, 0, [...ONE, 2000, 2000, 9, 1]);
    trees.cast(() => true);
    assert.equal(cast(), 2);
    trees.cast(x => x < 100);
    assert.equal(cast(), 1);
    const level = profile === 'smooth' ? 2 : 1;
    for (const s of SHAPES) {
      const caster = scene.getObjectByName(`tree:cast:${s}`), view = scene.getObjectByName(`tree:${s}:${level}`);
      assert.equal(caster.geometry, view.geometry);
      assert.ok(caster.userData.depth && caster.layers.mask === 2 && !caster.frustumCulled, 'seen by the sun only');
      assert.equal(caster.visible, caster.count > 0);
      for (const l of LEVELS) {
        const { userData } = scene.getObjectByName(`tree:${s}:${l}`);
        assert.ok(!userData.depth && !userData.cast, 'what is seen does not cast');
      }
    }
  }
});

test('trees of a released tile leave the meshes and the count', () => {
  const { trees, drawn, cast, add } = make();
  const a = add(0, 0, ONE);
  add(1, 0, [...ONE, 200, 200, 9, 0]);
  assert.equal(trees.layer.count(), 3);
  trees.update(new THREE.Vector3());
  trees.layer.dispose(a);
  assert.equal(trees.layer.count(), 2);
  assert.equal(trees.update(new THREE.Vector3()), true);
  trees.cast(() => true);
  assert.equal(cast(), 2);
  const [n0, n1, n2] = drawn();
  assert.ok(n0 + n1 + n2 >= 2 && n2 === 2, `${n0} ${n1} ${n2}`);
});

test('the worst shipped 5 x 5 sums under 300,000 with the bands', () => {
  const dir = new URL('public/data/t/', root);
  const tiles = new Map(readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
    const key = f.slice(0, -5);
    return [key, JSON.parse(readFileSync(new URL(f, dir))).t ?? []];
  }));
  const { scene, trees, add } = make();
  const meshes = scene.children.filter(m => !m.userData.depth);
  let worst = 0;
  for (const centre of shippedTiles().map(f => f.slice(0, -5))) {
    const [cx, cz] = parseKey(centre), built = [];
    let count = 0;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const t = tiles.get(tileKey(cx + dx, cz + dz));
      if (t) { built.push(add(cx + dx, cz + dz, t)); count += t.length / 4; }
    }
    if (count > 2000) {
      // the camera walks the middle tile
      for (let x = 32; x < 256; x += 64) for (let z = 32; z < 256; z += 64) {
        trees.update(new THREE.Vector3(cx * 256 + x, 1.7, cz * 256 + z));
        worst = Math.max(worst, meshes.reduce((sum, m) => sum + m.count * m.geometry.index.count / 3, 0));
      }
    }
    for (const object of built) trees.layer.dispose(object);
  }
  assert.ok(worst > 100_000 && worst < 300_000, `${worst} triangles`);
});

test('the leaf atlas is 1024 square WebP with alpha under 700 KB', () => {
  const file = readFileSync(new URL('public/materials/leaves.webp', root));
  assert.equal(file.toString('latin1', 0, 4), 'RIFF');
  // an extended WebP: the flags say it has alpha, and the size is kept as 24 bits each, less one
  assert.equal(file.toString('latin1', 8, 16), 'WEBPVP8X');
  assert.ok(file[20] & 0x10, 'alpha');
  assert.equal(file.readUIntLE(24, 3) + 1, 1024);
  assert.equal(file.readUIntLE(27, 3) + 1, 1024);
  assert.ok(file.length < 700_000, `${file.length} bytes`);
});

test('a town wood stays within 300,000 tree triangles, thinned only far off', () => {
  for (const profile of PROFILE) {
    const { scene, trees, add } = make(profile), list = [];
    for (let i = 0; i < 400; i++) list.push((i % 20) * 128 + 64, ((i / 20) | 0) * 128 + 64, 9, 0); // every 12.8 m
    for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) add(x, z, list);
    const meshes = scene.children.filter(m => !m.userData.depth);
    const places = () => {
      const all = new Set();
      for (const m of meshes) for (let i = 0; i < m.count; i++) all.add(`${m.instanceMatrix.array[16 * i + 12].toFixed(1)} ${m.instanceMatrix.array[16 * i + 14].toFixed(1)}`);
      return all;
    };
    trees.update(new THREE.Vector3(128, 1.7, 128));
    const triangles = meshes.reduce((sum, m) => sum + m.count * m.geometry.index.count / 3, 0);
    assert.ok(triangles < 300_000 && triangles > 100_000, `${profile}: ${triangles} triangles`);
    const before = places();
    assert.ok(before.size < 10_000, 'thinned');
    for (let x = 6.4 - 512; x < 768; x += 12.8) {
      for (let z = 6.4 - 512; z < 768; z += 12.8) {
        const at = `${x.toFixed(1)} ${z.toFixed(1)}`;
        if (Math.hypot(x - 128, z - 128) < 140) assert.ok(before.has(at), `${profile}: a near tree is missing at ${at}`);
      }
    }
    trees.update(new THREE.Vector3(131, 1.7, 128)); // a step on: the same trees, or nearly
    const after = places(), changed = [...before].filter(p => !after.has(p)).length;
    assert.ok(changed < before.size / 50, `${profile}: ${changed} of ${before.size} trees went`);
  }
});

test('the way through the crowns to a car is set for every level, and taken away', () => {
  const { scene, trees } = make();
  trees.layer.build({ tx: 0, tz: 0, json: { t: ONE } });
  const materials = [];
  scene.traverse((o) => { if (o.name?.startsWith('tree:') && !o.name.startsWith('tree:cast')) materials.push(o.material); });
  assert.equal(materials.length, SHAPES.length * LEVELS.length);
  trees.seeTo({ x: 1, y: 2, z: 3 });
  for (const m of materials) assert.deepEqual(m.uniforms.uSee.value.toArray(), [1, 3, 3, 3]);
  trees.seeTo(null);
  for (const m of materials) assert.equal(m.uniforms.uSee.value.w, 0);
});
