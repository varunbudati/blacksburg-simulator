import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Mesh3, surface, coursed, hokieStone } from '../../src/landmarks/shared.js';
import { courses } from '../../src/landmarks/war-memorial.js';
import { ashlar, SILL } from '../../src/landmarks/burruss-hall.js';
import { COURT } from '../../src/landmarks/war-memorial-frame.js';
import { SURFACES, FINISH } from '../../src/realistic/surfaces.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import style from '../../src/styles/realistic.js';
import classic from '../../src/styles/classic.js';
import { built, heightAt, record, MODELS } from './landmark-ground.js';

const material = new THREE.MeshBasicMaterial();
const dress = detail => landmarkDress(style, detail, material);
const FRAME = { ox: 0, oz: 0, cos: 1, sin: 0, y0: 0 };
const NAMES = ['burruss', 'memorial'];
const made = new Map();
const dressed = (name, detail) => {
  if (!made.has(name + detail)) made.set(name + detail, built(name, dress(detail)));
  return made.get(name + detail);
};
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('the dress says how much shape there is room for, and passes the hooks and the material on', () => {
  assert.equal(dress(1).fine, 2);
  assert.equal(dress(0).fine, 1);
  assert.equal(dress(1).material, material);
  assert.equal(typeof dress(1).burruss, 'object');
  assert.equal(typeof dress(1).memorial, 'object');
});

test('a tag survives clone, lerp and multiplyScalar', () => {
  const lead = new THREE.Color(0.4, 0.4, 0.4);
  const c = surface(new THREE.Color(0.2, 0.2, 0.2), 'granite', lead);
  const d = c.clone().lerp(new THREE.Color(1, 0, 0), 0.5).multiplyScalar(0.5).clone().clone();
  assert.equal(d.mat, 'granite');
  assert.ok(Math.abs(d.ref - 0.4) < 1e-9, `${d.ref}`);
  assert.ok(Math.abs(d.r - 0.3) < 1e-9 && Math.abs(c.r - 0.2) < 1e-9);
});

test('a colour with no material, or a material nobody knows, is refused', () => {
  const M = new Mesh3(FRAME, dress(1));
  const square = [[0, 0, 0], [1, 0, 0], [1, 1, 0]];
  assert.throws(() => M.poly(square, [0, 0, -1], new THREE.Color()), /material/);
  assert.throws(() => M.poly(square, [0, 0, -1], surface(new THREE.Color(), 'cheese')), /cheese/);
});

test('every polygon of both Realistic landmarks names a known material', () => {
  for (const name of NAMES) {
    for (const detail of [0, 1]) {
      const g = dressed(name, detail), n = g.attributes.position.count;
      assert.equal(g.attributes.aFac.count, n);
      assert.equal(g.attributes.aMat.count, n);
      for (const a of ['position', 'normal', 'color', 'aFac', 'aMat']) assert.ok(g.attributes[a].array.every(Number.isFinite), a);
    }
  }
});

test('what is not coursed stonework lies where Classic draws it', () => {
  // the Realistic look adds shape through hooks; with none filled in it draws no point of its own
  for (const name of NAMES) {
    const points = g => {
      const P = g.attributes.position.array, set = new Set();
      for (let i = 0; i < P.length; i += 3) set.add(`${P[i].toFixed(3)} ${P[i + 1].toFixed(3)} ${P[i + 2].toFixed(3)}`);
      return set;
    };
    const d = dress(1), hooks = [...Object.keys(d.burruss), ...Object.keys(d.memorial)];
    if (hooks.length) return;
    const classicPoints = points(built(name));
    const stray = [...points(dressed(name, 1))].filter(p => !classicPoints.has(p));
    assert.deepEqual(stray.slice(0, 5), [], `${name}: ${stray.length}`);
  }
});

function area(M) {
  const P = M.P, v = i => new THREE.Vector3(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
  let sum = 0;
  for (let t = 0; t < M.I.length; t += 3) {
    const a = v(M.I[t]);
    sum += v(M.I[t + 1]).sub(a).cross(v(M.I[t + 2]).sub(a)).length() / 2;
  }
  return sum;
}

test('a Realistic stone face covers what its blocks covered', () => {
  const lime = surface(new THREE.Color(0.5, 0.5, 0.4), 'pylon'), rock = surface(new THREE.Color(0.3, 0.3, 0.3), 'hokie');
  const f = { at: (s, h, p = 0) => [s, h, -p], out: [0, 0, -1], along: [1, 0, 0] };
  const draw = {
    coursed: M => coursed(M, f, -3, 8.3, 0.2, 5.9, { course: 0.72, length: 1.2, mix: [0.6, 0.4], tone: () => rock.clone() }),
    courses: M => courses(M, (t, h) => [t * (6 - 0.1 * h), h, 0], [0, 0, -1], 0, 4.4, { width: 6, course: 0.62, length: 1.25, tones: [lime], key: 3, mix: [1] }),
    'courses with a sloped top': M => courses(M, (t, h) => [t * 4, h, 0], [0, 0, -1], 0, 2, { width: 4, course: 0.4, length: 1, tones: [lime], key: 5, mix: [1], top: t => 2 + 0.5 * t }),
    ashlar: M => ashlar(M, { trim: surface(new THREE.Color(0.6, 0.55, 0.4), 'limestone') }, f, -5.6, 5.6, -0.3, 11.8),
  };
  for (const [name, fn] of Object.entries(draw)) {
    const plain = new Mesh3(FRAME), fine = new Mesh3(FRAME, dress(1));
    fn(plain);
    fn(fine);
    assert.equal(fine.I.length, 6, `${name}: one quad`);
    assert.ok(plain.I.length > 6, `${name}: blocks in Classic`);
    assert.ok(Math.abs(area(fine) / area(plain) - 1) < 0.001, `${name}: ${area(fine)} of ${area(plain)}`);
  }
});

// The tone of every vertex of a material, rounded so that equal tones are one.
function tones(g, name) {
  const { finish, layer, scale } = SURFACES[name], M = g.attributes.aMat.array, C = g.attributes.color.array;
  const tint = new THREE.Color(style.landmarks[name]), out = new Set();
  for (let i = 0; i < g.attributes.position.count; i++) {
    if (M[3 * i] !== layer || M[3 * i + 1] !== finish || Math.abs(M[3 * i + 2] - scale) > 1e-6) continue;
    const k = lum(C[3 * i], C[3 * i + 1], C[3 * i + 2]) / lum(tint.r, tint.g, tint.b);
    // the same ratio in all three channels, or it is another material that shares the sheet and finish
    if (Math.abs(C[3 * i] - k * tint.r) < 0.002 && Math.abs(C[3 * i + 2] - k * tint.b) < 0.002) out.add(Math.round(k * 100) / 100);
  }
  return [...out].sort((a, b) => a - b);
}

test('the tones within a material stay apart', () => {
  const memorial = dressed('memorial', 1), burruss = dressed('burruss', 1);
  const wood = tones(memorial, 'memorialWood');
  assert.ok(wood.some(k => k === 1), `the door ${wood}`);
  assert.ok(wood.some(k => k > 1.15), `the panel is lighter ${wood}`);
  assert.ok(wood.some(k => k < 0.8), `its shade is darker ${wood}`);
  const stone = tones(burruss, 'limestone');
  assert.ok(stone.includes(1) && stone.some(k => k < 0.85), `shade is darker than trim ${stone}`);
  // three tones of flag, each a little lighter or darker block by block
  const flags = tones(memorial, 'flag');
  assert.ok(flags.at(-1) - flags[0] > 0.25, `${flags}`);
  const groups = flags.filter((k, i) => i === 0 || k - flags[i - 1] > 0.06).length;
  assert.ok(groups >= 2, `${flags}`);
  for (const g of [memorial, burruss]) {
    for (const [name, s] of Object.entries(SURFACES)) {
      // neither model draws the newer surfaces, and several of those share a sheet and finish with a stone of theirs
      if (!s.classic && !(name in NEW)) for (const k of tones(g, name)) assert.ok(k >= 0.39 && k <= 1.41, `${name} ${k}`);
    }
  }
});

test('every flag or pane vertex lies inside its flag or pane', () => {
  for (const name of NAMES) {
    for (const detail of [0, 1]) {
      const g = dressed(name, detail), F = g.attributes.aFac.array, M = g.attributes.aMat.array;
      let found = 0;
      for (const i of new Set(g.index.array)) { // a polygon with no area leaves vertices that nothing draws
        if (M[3 * i + 1] !== FINISH.flag && M[3 * i + 1] !== FINISH.pane) continue;
        const [x, y, w, h] = F.slice(4 * i, 4 * i + 4);
        assert.ok(w > 0 && h > 0 && x >= 0 && x <= w && y >= 0 && y <= h, `${name}: ${[x, y, w, h]} in layer ${M[3 * i]} finish ${M[3 * i + 1]}`);
        found++;
      }
      assert.ok(found > 100, `${name}: ${found}`);
    }
  }
});

test('every material has a tint in the style, or keeps the colour Classic gives it', () => {
  for (const [name, s] of Object.entries(SURFACES)) {
    assert.equal(name in style.landmarks, !s.classic, name);
    assert.ok(Object.values(FINISH).includes(s.finish), name);
    assert.ok(Number.isInteger(s.layer) && s.layer >= 0 && s.layer < 10, name);
    for (const key of ['scale', 'course', 'length', 'datum']) assert.ok(Number.isFinite(s[key]), `${name} ${key}`);
  }
  for (const name of Object.keys(style.landmarks)) assert.ok(name in SURFACES, name);
  assert.equal(SURFACES.limestone.datum, SILL);
  assert.equal(SURFACES.pylon.datum, COURT);
  const hokie = dress(1).vertex('hokie'), stone = new THREE.Color(style.landmarks.hokie);
  assert.deepEqual(hokie.rgb, [stone.r, stone.g, stone.b]);
  assert.equal(dress(1).vertex('lamp').rgb, null);
});

// the surfaces of the stadium, the bridge, the library and Squires: layer, finish, scale, tint
const NEW = {
  hokieBuff: [0, 'plain', 1.35, '#a2957f'], brick: [1, 'plain', 1, '#9a5540'], cream: [5, 'plain', 1, '#c6bba6'],
  precast: [5, 'plain', 1, '#bdb8aa'], aluminium: [6, 'metal', 1, '#b4b8bc'], aisle: [4, 'plain', 1, '#b06a48'],
  steel: [4, 'metal', 1, '#8d9194'], darkSteel: [4, 'metal', 1, '#3a3436'], canopyRoof: [4, 'plain', 1, '#2c221d'], turf: [9, 'plant', 1, '#4f7a34'],
  paint: [4, 'plain', 1, '#e6e4de'], darkGlass: [4, 'plain', 1, '#232a30'], glazing: [4, 'glazing', 1, '#2b333b'],
  gold: [4, 'plain', 1, '#d8b23a'], column: [4, 'plain', 1, '#d9d6cd'],
};

test('every new surface has a tint', () => {
  assert.equal(FINISH.glazing, 9);
  for (const [name, [layer, finish, scale, tint]] of Object.entries(NEW)) {
    assert.deepEqual([SURFACES[name]?.layer, SURFACES[name]?.finish, SURFACES[name]?.scale], [layer, FINISH[finish], scale], name);
    assert.equal(style.landmarks[name], tint, name);
    const c = new THREE.Color(tint);
    assert.deepEqual(dress(1).vertex(name).rgb, [c.r, c.g, c.b], name);
  }
  assert.deepEqual([classic.palette.redBrick, classic.palette.metal, classic.palette.gold], ['#9a5540', '#b4b8bc', '#d8b23a']);
  assert.equal(classic.palette.brick, '#c08e76', 'the brick of the walks stays');
});

test('a landmark keeps the colour of a material marked as Classic\'s', () => {
  const [grey] = hokieStone(THREE, classic.palette);
  const M = new Mesh3(FRAME, dress(1));
  M.poly([[0, 0, 0], [1, 0, 0], [1, 1, 0]], [0, 0, -1], surface(grey.clone().multiplyScalar(0.3), 'plaster', grey));
  assert.ok(Math.abs(M.C[0] - 0.3 * grey.r) < 1e-9);
});

test('a wall lit as though it faced another way says which way it really faces', () => {
  const M = new Mesh3(FRAME, dress(1)), colour = surface(new THREE.Color(0.2, 0.2, 0.2), 'hokieDark');
  const wall = [[0, 0, 0], [4, 0, 0], [4, 2, 0], [0, 2, 0]];
  M.poly(wall, [0, 0, -1], colour, [0, -1, 0]); // faces -d, which is world +z here
  M.poly(wall, [0, 0, -1], colour);
  assert.ok(Math.abs(M.F[1] - (10 + Math.PI / 2)) < 1e-6, `${M.F[1]}`);
  assert.equal(M.F[17], 0);
});

test('a landmark calls every hook where the look may add shape, and says which windows are plain', () => {
  const seen = {};
  const spy = name => (...args) => (seen[name] ||= []).push(args);
  const hooked = names => Object.fromEntries(names.map(n => [n, spy(n)]));
  const d = dress(1);
  d.burruss = hooked(['window', 'merlons', 'ledge', 'lancets', 'panel', 'extras']);
  built('burruss', d);
  d.memorial = hooked(['coping', 'nosing', 'contact', 'extras']);
  built('memorial', d);
  for (const name of Object.keys({ ...d.burruss, ...d.memorial })) assert.ok(seen[name]?.length, name);
  // the grids of windows on the ends and the back are the plain ones
  const plain = seen.window.filter(args => args[7]?.plain);
  assert.ok(plain.length > 30 && plain.length < seen.window.length, `${plain.length} of ${seen.window.length}`);
});

test('both hand-built landmarks are drawn with the material of the dress', () => {
  for (const name of Object.keys(MODELS)) {
    const d = landmarkDress(style, 1, new THREE.MeshBasicMaterial());
    const plain = new THREE.MeshBasicMaterial();
    assert.equal(MODELS[name].build({ THREE, records: [record], heightAt, palette: classic.palette, material: plain, dress: d }).material, d.material, name);
    assert.equal(MODELS[name].build({ THREE, records: [record], heightAt, palette: classic.palette, material: plain }).material, plain, name);
  }
});
