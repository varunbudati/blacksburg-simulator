// The Realistic batch and the seam it hangs on: what each vertex says it is made of, where the door is, and that the
// buildings themselves are the Classic ones. The dress is written out here, so these do not depend on the rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { RealBatch, SHAPE } from '../../src/realistic/batch.js';
import { buildRealisticTile, realisticPieces } from '../../src/realistic/index.js';
import { surroundings } from '../../src/realistic/site.js';
import { addBuilding, buildTileBuildings } from '../../src/world/buildings.js';
import { FACADE } from '../../src/world/batch.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { HAND } from './hand-roofs.js';

const sq = (x, z, s) => [x, z, x + s, z, x + s, z + s, x, z + s].map(v => v * 10); // decimetres
const base = { h: 10, y: 3, y0: 2.5, k: 'yes' };
const PLAIN_ONE = { ...base, id: 'w1', r: [sq(0, 0, 20)] };
const PASSAGE = { ...base, id: 'r2', r: [sq(0, 0, 20)], g: [{ a: [0, 100], b: [200, 100], w: 6, c: 3 }] };
const GABLE = { id: 'w3', k: 'house', y: 3, y0: 2.5, h: 5, r: HAND.gable.rings, f: HAND.gable.f };
const decode = record => decodeBuildings({ v: 1, b: [record], p: [], a: [], t: [] }, 0, 0, () => 2.5)[0];

const DRESS = {
  wall: [0.3, 0.2, 0.1], roof: [0.1, 0.1, 0.12], flat: [0.25, 0.25, 0.25], trim: [0.6, 0.55, 0.5],
  wallLayer: 1, roofLayer: 7, flatLayer: 9, trimLayer: 5, windowType: 1, style: [3, 1, 2.7, 0], seed: 0.5,
};

// Draws the records into one batch, each after begin(). `after` is called with the record's first vertex.
function draw(records, after = () => {}) {
  const B = new RealBatch();
  for (const record of records) {
    const from = B.n;
    addBuilding(B, decode(record), 0, () => {
      const d = structuredClone(DRESS);
      B.begin(d);
      return d;
    });
    after(B, from);
  }
  return B;
}
const vertex = (B, i) => ({
  p: B.P.slice(3 * i, 3 * i + 3), n: B.N.slice(3 * i, 3 * i + 3), c: B.C.slice(3 * i, 3 * i + 3),
  u: B.F[4 * i], kind: B.F[4 * i + 3], layer: B.M[3 * i], door: Array.from(B.D.subarray(4 * i, 4 * i + 4)),
});
const vertices = B => Array.from({ length: B.n }, (_, i) => vertex(B, i));
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

test('aMat and aDoor have one entry per vertex', () => {
  const B = draw([PLAIN_ONE, PASSAGE, GABLE]);
  B.box([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], DRESS.trim, 3);
  const { attributes: a } = B.mesh(new THREE.MeshBasicMaterial()).geometry;
  assert.equal(a.aMat.itemSize, 3);
  assert.equal(a.aDoor.itemSize, 4);
  assert.equal(a.aMat.count, a.position.count);
  assert.equal(a.aDoor.count, a.position.count);
  assert.deepEqual([...a.aMat.array.slice(1, 3)], [1, 0.5]); // window type and seed
});

test('new shapes are never tinted as foundation', () => {
  const B = new RealBatch();
  B.begin(DRESS);
  B.quad3([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], DRESS.roof, 2);
  B.box([0, 0, 0], [2, 0, 0], [0, 1, 0], [0, 0, 3], DRESS.wall, 4);
  assert.equal(B.n, 4 + 6 * 4);
  for (const v of vertices(B)) assert.equal(v.kind, SHAPE);
  // the layer is the one asked for, whatever the colour or the way the face looks
  assert.deepEqual([...new Set(vertices(B).slice(0, 4).map(v => v.layer))], [2]);
  assert.deepEqual([...new Set(vertices(B).slice(4).map(v => v.layer))], [4]);
  assert.ok(vertices(B).slice(4).every(v => same(v.c, DRESS.wall)));
});

test('a box faces outward, and skip leaves faces out', () => {
  const box = skip => {
    const B = new RealBatch();
    B.begin(DRESS);
    B.box([0, 0, 0], [2, 0, 0], [0, 1, 0], [0, 0, 3], DRESS.wall, 0, skip);
    return B;
  };
  const whole = box(''), centre = new THREE.Vector3(1, 0.5, 1.5);
  assert.equal(whole.I.length, 36);
  for (let t = 0; t < whole.I.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3(...vertex(whole, whole.I[t + k]).p));
    const front = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
    assert.ok(front.dot(a.clone().add(b).add(c).divideScalar(3).sub(centre)) > 0, 'wound outward');
    assert.ok(front.dot(new THREE.Vector3(...vertex(whole, whole.I[t]).n)) > 0.999, 'normal matches');
  }
  const open = box('back bottom');
  assert.equal(open.I.length, 24);
  assert.ok(vertices(open).every(v => !same(v.n, [0, 0, -1]) && !same(v.n, [0, -1, 0])));
});

test('every drawn parapet top is in parapetEdges', () => {
  const dir = new URL('../../public/data/t/', import.meta.url), up = [0, 1, 0];
  let edges = 0;
  for (const name of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const json = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
    const [tx, tz] = parseKey(name.slice(0, -5));
    const B = new RealBatch();
    for (const rec of decodeBuildings(json, tx, tz, () => 0)) {
      if (rec.rings[0].length < 6) continue;
      const from = B.I.length;
      addBuilding(B, rec, 0, () => {
        const d = structuredClone(DRESS);
        B.begin(d);
        return d;
      });
      // the tops are the trim triangles that look straight up
      const tops = [];
      for (let t = from; t < B.I.length; t += 3) {
        const v = [0, 1, 2].map(k => vertex(B, B.I[t + k]));
        if (v.every(q => same(q.n, up) && same(q.c, DRESS.trim))) tops.push(v.map(q => q.p));
      }
      const at = (p, x, z, y) => Math.hypot(p[0] - x, p[2] - z) < 1e-6 && Math.abs(p[1] - y) < 1e-6;
      const list = B.parapetEdges;
      edges += list.length;
      for (const e of list) {
        assert.ok(tops.some(t => t.some(p => at(p, e.x0, e.z0, e.y)) && t.some(p => at(p, e.x1, e.z1, e.y))), `${rec.id}: a listed edge is not drawn`);
      }
      for (const t of tops) {
        assert.ok(list.some(e => t.some(p => at(p, e.x0, e.z0, e.y))), `${rec.id}: a drawn top is not listed`);
      }
    }
  }
  assert.ok(edges > 1000, `${edges} parapet edges`);
});

test('begin empties the parapet edges, and a plain Batch keeps no list', () => {
  const B = draw([PLAIN_ONE]);
  assert.equal(B.parapetEdges.length, 4);
  B.begin(DRESS);
  assert.equal(B.parapetEdges.length, 0);
});

test('trim, roof and flat faces get their own layer', () => {
  const of = (B, test) => [...new Set(vertices(B).filter(test).map(v => `${v.layer}:${v.c.join()}`))];
  const flat = draw([PASSAGE]);
  assert.deepEqual(of(flat, v => v.kind === FACADE), [`1:${DRESS.wall}`]);
  assert.deepEqual(of(flat, v => same(v.c, DRESS.trim)), [`5:${DRESS.trim}`]);
  assert.deepEqual(of(flat, v => v.n[1] === -1), [`5:${DRESS.trim}`], 'the passage ceiling');
  assert.deepEqual(of(flat, v => v.n[1] === 1 && !same(v.c, DRESS.trim)), [`9:${DRESS.flat}`]);
  const pitched = draw([GABLE]);
  assert.deepEqual(of(pitched, v => v.n[1] > 0.5), [`7:${DRESS.roof}`]);
  assert.deepEqual(of(pitched, v => Math.abs(v.n[1]) < 0.5), [`1:${DRESS.wall}`]);
});

// The south wall of the 20 m square: it runs from x = 20 to x = 0 and faces +z.
const DOOR = { x: 5, z: 20, nx: 0, nz: 1, half: 1.2, low: -0.5, high: 2.75 };
const onSouth = v => v.kind === FACADE && v.n[2] > 0.999 && Math.abs(v.p[2] - 20) < 0.01;

test('the door carries its half width and how low and high it reaches', () => {
  for (const z of [20, 20.12]) { // on the wall, and as far proud of it as a door stands
    const B = draw([PLAIN_ONE], (B, from) => B.setDoor(from, { ...DOOR, z }));
    const south = vertices(B).filter(onSouth);
    assert.ok(south.length >= 4);
    for (const v of south) assert.deepEqual(v.door.slice(1), [Math.fround(1.2), -0.5, 2.75]);
    for (const v of vertices(B).filter(v => !onSouth(v))) assert.deepEqual(v.door, [-1e4, 0, 0, 0]);
  }
});

test('the door is only told to the building it belongs to', () => {
  let second;
  const B = draw([PLAIN_ONE, { ...PLAIN_ONE, id: 'w9' }], (B, from) => { second = from; });
  B.setDoor(second, DOOR);
  assert.ok(vertices(B).slice(0, second).every(v => v.door[0] === -1e4));
  assert.ok(vertices(B).slice(second).some(v => v.door[0] !== -1e4));
});

test('the door position is the same along one wall', () => {
  // a passage cuts the west wall into pieces, each with its own run of u
  const door = { x: 0, z: 3, nx: -1, nz: 0, half: 1, low: 0, high: 2 };
  const B = draw([PASSAGE], (B, from) => B.setDoor(from, door));
  const marked = vertices(B).filter(v => v.door[1] > 0);
  assert.ok(marked.length > 4, `${marked.length} vertices`);
  for (const v of marked) {
    const along = v.door[0] - v.u; // u runs toward (-nz, nx)
    assert.ok(Math.abs(v.p[0] - along * door.nz - door.x) < 1e-6 && Math.abs(v.p[2] + along * door.nx - door.z) < 1e-6, `${v.p}`);
  }
});

test('Realistic holds every Classic triangle at the same place', () => {
  const dir = new URL('../../public/data/t/', import.meta.url), heightAt = () => 0;
  const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
  const tiles = readdirSync(dir).filter(n => n.endsWith('.json')).map(name => {
    const [tx, tz] = parseKey(name.slice(0, -5));
    return { tx, tz, json: JSON.parse(readFileSync(new URL(name, dir), 'utf8')) };
  });
  const ctx = { heightAt, around: surroundings(tiles), campus: config.campus, plain: config.plainGround, detail: 1, material: new THREE.MeshBasicMaterial() };
  // every triangle as a string of its corners, whichever one it starts from
  const triangles = mesh => {
    const out = new Map(), g = mesh.geometry;
    if (!g) return out;
    const P = g.attributes.position.array, I = g.index.array;
    for (let t = 0; t < I.length; t += 3) {
      const c = [0, 1, 2].map(k => [0, 1, 2].map(a => Math.round(P[3 * I[t + k] + a] * 100)).join(' '));
      const key = [0, 1, 2].map(k => `${c[k]},${c[(k + 1) % 3]},${c[(k + 2) % 3]}`).sort()[0];
      out.set(key, (out.get(key) || 0) + 1);
    }
    return out;
  };
  let total = 0;
  for (const tile of tiles) {
    const records = decodeBuildings(tile.json, tile.tx, tile.tz, heightAt);
    const real = triangles(buildRealisticTile({ ...tile, records }, new Set(), ctx));
    for (const [key, count] of triangles(buildTileBuildings({ ...tile, records }))) {
      total += count;
      assert.ok((real.get(key) || 0) >= count, `tile ${tile.tx},${tile.tz}: ${key}`);
    }
  }
  assert.ok(total > 10_000, `${total} triangles`);
});

test('any five by five tiles stay under 350,000 building triangles', () => {
  const dir = new URL('../../public/data/t/', import.meta.url), heightAt = () => 0;
  const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
  const tiles = readdirSync(dir).filter(n => n.endsWith('.json')).map(name => {
    const [tx, tz] = parseKey(name.slice(0, -5));
    return { tx, tz, json: JSON.parse(readFileSync(new URL(name, dir), 'utf8')) };
  });
  const ctx = { heightAt, around: surroundings(tiles), campus: config.campus, plain: config.plainGround, detail: 1, material: new THREE.MeshBasicMaterial() };
  const count = new Map(tiles.map(tile => {
    const records = decodeBuildings(tile.json, tile.tx, tile.tz, heightAt);
    const mesh = buildRealisticTile({ ...tile, records }, new Set(), ctx);
    return [`${tile.tx},${tile.tz}`, mesh.geometry ? mesh.geometry.index.count / 3 : 0];
  }));
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  let worst = 0;
  for (let z = tz0; z <= tz1; z++) {
    for (let x = tx0; x <= tx1; x++) {
      let sum = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) sum += count.get(`${x + dx},${z + dz}`) || 0;
      worst = Math.max(worst, sum);
    }
  }
  console.log(`# the fullest five by five tiles hold ${worst} building triangles`);
  assert.ok(worst > 50_000 && worst < 350_000, `${worst} triangles`);
});

test('a tile built a building at a time is the tile built at once, also after one given up half way', () => {
  const ctx = { heightAt: () => 0, around: surroundings([]), campus: [0, 0, 1, 0, 1, 1], plain: [], detail: 1, material: new THREE.MeshBasicMaterial() };
  const tile = { tx: 0, tz: 0, records: [PLAIN_ONE, GABLE].map(decode) };
  const arrays = mesh => [...Object.values(mesh.geometry.attributes), mesh.geometry.index].map(a => Array.from(a.array));
  const whole = arrays(buildRealisticTile(tile, new Set(), ctx));
  const given = realisticPieces(tile, new Set(), ctx);
  given.next();
  given.return();
  const pieces = realisticPieces(tile, new Set(), ctx);
  assert.equal(pieces.next().done, false);
  assert.equal(pieces.next().done, false);
  const last = pieces.next();
  assert.equal(last.done, true);
  assert.deepEqual(arrays(last.value), whole);
});

test('a tile built in pieces casts a shadow, as one built at once does', () => {
  const ctx = { heightAt: () => 0, around: surroundings([]), campus: [0, 0, 1, 0, 1, 1], plain: [], detail: 1, material: new THREE.MeshBasicMaterial() };
  const tile = { tx: 0, tz: 0, records: [decode(PLAIN_ONE)] };
  const pieces = realisticPieces(tile, new Set(), ctx);
  let step;
  do step = pieces.next(); while (!step.done);
  assert.equal(step.value.userData.cast, true);
  assert.equal(buildRealisticTile(tile, new Set(), ctx).userData.cast, true);
});

test('every wall vertex knows the ground under it, so the shade follows the true foot of the wall', () => {
  const heightAt = x => 2.5 + x / 10;
  const ctx = { heightAt, around: surroundings([]), campus: [0, 0, 1, 0, 1, 1], plain: [], detail: 1, material: new THREE.MeshBasicMaterial() };
  const tile = { tx: 0, tz: 0, records: [decode(PLAIN_ONE)] };
  const { attributes: a } = buildRealisticTile(tile, new Set(), ctx).geometry;
  let walls = 0;
  for (let i = 0; i < a.position.count; i++) {
    const kind = a.aFac.array[4 * i + 3];
    if (kind !== 1 && kind !== 2) continue;
    walls++;
    assert.ok(Math.abs(a.aGround.array[i] - heightAt(a.position.array[3 * i])) < 1e-3, `vertex ${i}: ${a.aGround.array[i]}`);
  }
  assert.ok(walls > 0);
});
