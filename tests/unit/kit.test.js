import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { worldFrame, walls, bays, windowAt, archPoints, roofMassing, tier, column, beam } from '../../src/landmarks/kit.js';
import { Mesh3, surface } from '../../src/landmarks/shared.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import { FINISH } from '../../src/realistic/surfaces.js';
import style from '../../src/styles/realistic.js';
import { fixture } from './landmark-ground.js';
import { rayTree } from './rays.js';
import { watertight } from './watertight.js';

const dress = () => landmarkDress(style, 1, new THREE.MeshBasicMaterial());
const colour = (mat, v = 0.5) => surface(new THREE.Color(v, v, v), mat);
const C = { glass: colour('glazing', 0.1), frame: colour('cream', 0.7), surround: colour('limestone', 0.8) };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const points = M => Array.from({ length: M.P.length / 3 }, (_, i) => [M.P[3 * i], M.P[3 * i + 1], M.P[3 * i + 2]]);
const used = M => [...new Set(M.I)].map(i => points(M)[i]);
// the first front face a ray meets, in metres along it
const front = (M, from, to) => {
  const g = M.geometry(THREE), d = to.map((v, k) => v - from[k]), length = Math.hypot(...d);
  return rayTree(g)(from, d.map(v => v / length), 500).front;
};

test('the world frame puts [x, h, -z] at world x, y0 + h, z', () => {
  const M = new Mesh3(worldFrame(10));
  M.vertex([3, 2, -7], [0, 0, -1], C.glass);
  assert.deepEqual(M.P, [3, 12, 7]);
  near(M.N[2], 1);
});

test('walls of a ring face outward', () => {
  // clockwise on a north-up map, as a record's outer ring runs; its hole runs the other way and faces into the hole
  const outer = [0, 0, 10, 0, 10, 8, 0, 8], hole = [4, 2, 4, 6, 6, 6, 6, 2];
  for (const [ring, middle, outward] of [[outer, [5, 4], 1], [hole, [5, 4], -1]]) {
    const faces = walls(ring);
    assert.equal(faces.length, 4);
    for (let i = 0; i < 4; i++) {
      const f = faces[i], [x, , d] = f.at(f.length / 2, 0);
      near(x, (ring[2 * i] + ring[(2 * i + 2) % 8]) / 2);
      near(-d, (ring[2 * i + 1] + ring[(2 * i + 3) % 8]) / 2);
      assert.ok(outward * (f.out[0] * (x - middle[0]) + f.out[2] * (d + middle[1])) > 0, `face ${i}`);
      near(Math.hypot(...f.at(f.length, 0).map((v, k) => v - f.at(0, 0)[k])), f.length);
    }
  }
  assert.equal(walls([0, 0, 10, 0, 10, 0, 10, 8]).length, 3, 'an edge of no length is left out');
});

test('bays are whole and centred', () => {
  assert.deepEqual(bays(10, 3), [2, 5, 8]);
  assert.deepEqual(bays(9, 3), [1.5, 4.5, 7.5]);
  assert.deepEqual(bays(2.9, 3), []);
  const many = bays(43, 3.8);
  assert.equal(many.length, 11);
  near(many[0] - 1.9, 43 - many.at(-1) - 1.9);
});

test('an arch is a segment of a circle over its chord', () => {
  const arch = archPoints(40.5, 43, 3.3, 3.3, 20);
  assert.equal(arch.length, 21);
  assert.deepEqual([arch[0], arch.at(-1)], [[19, 3.3], [62, 3.3]]);
  near(arch[10][1], 6.6);
  for (const [u, h] of arch) near(h, Math.sqrt(71.7 ** 2 - (u - 40.5) ** 2) - 65.1, 0.02);
  assert.deepEqual(archPoints(0, 4, 2, 0, 2), [[-2, 2], [0, 2], [2, 2]]);
  near(archPoints(0, 2, 5, 9, 2)[1][1], 6, 1e-9); // no more than a half circle
});

const WALL = [0, 0, 20, 0, 20, 10, 0, 10];  // its first face looks north, from x 0 to 20 at z 0

test('a window has its glass proud of the wall, its bars over the glass and its surround round both', () => {
  const [f] = walls(WALL);
  const M = new Mesh3(worldFrame(0));
  windowAt(M, C, f, 10, { w: 2, sill: 1, head: 4, lights: 3, transom: 2, rise: 0.5, recess: 0.2, surround: 0.25 });
  const all = used(M), xs = all.map(p => p[0]), ys = all.map(p => p[1]), zs = all.map(p => p[2]);
  near(Math.min(...xs), 8.75, 1e-9); near(Math.max(...xs), 11.25, 1e-9);
  near(Math.min(...ys), 0.75, 1e-9); near(Math.max(...ys), 4.25, 1e-9);
  near(Math.max(...zs), 0, 1e-9); // nothing behind the wall's face
  near(Math.min(...zs), -0.23, 1e-9); // the surround stands `recess` proud of the glass
  near(front(M, [9.5, 3, -5], [9.5, 3, 0]), 5 - 0.03); // the glass
  near(front(M, [10 - 1 + 2 / 3, 3, -5], [10 - 1 + 2 / 3, 3, 0]), 5 - 0.045); // a mullion
  near(front(M, [9.5, 2, -5], [9.5, 2, 0]), 5 - 0.05); // the transom
  near(front(M, [8.9, 2, -5], [8.9, 2, 0]), 5 - 0.23); // the surround
});

test('a transom up in the arch is no wider than the arch there', () => {
  const [f] = walls(WALL), M = new Mesh3(worldFrame(0));
  windowAt(M, C, f, 10, { w: 2.1, sill: 1, head: 6, rise: 1, transom: 5.6 });
  const bar = used(M).filter(p => Math.abs(p[2] + 0.05) < 1e-6).map(p => p[0]); // only the bar lies this far out
  near(Math.max(...bar) - 10, 0.79, 0.02); near(10 - Math.min(...bar), 0.79, 0.02);
});

test('a plain window is one quad of glass, and a surround can be left off', () => {
  const [f] = walls(WALL), M = new Mesh3(worldFrame(0));
  windowAt(M, C, f, 10, { w: 1, sill: 1, head: 2 });
  assert.equal(M.I.length, 6);
});

test('only glass of small panes is told where on the pane a point is', () => {
  const [f] = walls(WALL);
  for (const [mat, finish] of [['glazing', FINISH.glazing], ['glass', FINISH.pane], ['darkGlass', FINISH.plain]]) {
    const M = new Mesh3(worldFrame(0), dress());
    windowAt(M, { ...C, glass: colour(mat) }, f, 10, { w: 3, sill: 6, head: 9 });
    assert.equal(M.M[1], finish, mat);
    if (finish === FINISH.pane) assert.deepEqual(M.F.slice(0, 4), [0, 0, 3, 3], mat);
    else assert.equal(M.F[1], 0, `${mat}: a height there would turn the wall's grain`);
  }
});

const ground = () => -0.4;
function massed(rec = fixture('kit-trial')[0], options) {
  const M = new Mesh3(worldFrame(0)), seen = [];
  const roof = colour('flatRoof', 0.3), stone = colour('hokie');
  roofMassing(M, rec, 0, options ?? {
    roof,
    wall: (into, f, h0, h1, edge) => { seen.push({ f, h0, h1, edge }); into.rect(f, 0, f.length, h0, h1, 0, stone); return stone; },
  });
  return { M, seen };
}

test('roofMassing covers every outline edge to its roof height', () => {
  const [rec] = fixture('kit-trial'), { M, seen } = massed();
  const cast = rayTree(M.geometry(THREE));
  for (const loop of rec.roof.loops) {
    const n = loop.side.length;
    for (let i = 0; i < n; i++) {
      const [ax, az, bx, bz] = [...loop.xz.slice(2 * i, 2 * i + 2), ...loop.xz.slice(2 * ((i + 1) % n), 2 * ((i + 1) % n) + 2)];
      const L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L;
      for (const t of [0.03, 0.5, 0.97]) {
        const top = loop.y[i][0] + (loop.y[i][1] - loop.y[i][0]) * t;
        for (const h of [rec.foot + 0.05, 2, top - 0.02]) {
          const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          near(cast([x + nx, h, z + nz], [-nx, 0, -nz], 5).front, 1, 1e-3);
        }
        assert.ok(cast([ax + (bx - ax) * t + nx, top + 0.05, az + (bz - az) * t + nz], [-nx, 0, -nz], 0.9).front >= 0.9, 'and no higher');
      }
    }
  }
  const outline = seen.filter(s => s.edge.kind === 'outline');
  // the stretches of one side under one level roof are one wall: the trial's outline has two sides cut by a step
  assert.equal(outline.length, 8);
  assert.ok(outline.every(s => s.h0 === rec.foot && s.edge.ring === 0 && s.f.length > 0));
  assert.ok(outline.some(s => s.edge.top[0] !== s.edge.top[1] && s.h1 === Math.min(...s.edge.top)), 'a sloping top is given');
  assert.ok(seen.some(s => s.edge.kind === 'step'));
});

test('roofMassing leaves no hole seen from 24 points round', () => {
  const g = massed().M.geometry(THREE);
  const { rays, leaks } = watertight(g, { heightAt: ground, open: [] });
  assert.ok(rays > 30_000, `${rays} rays`);
  assert.deepEqual(leaks.slice(0, 6), [], `${leaks.length} places`);
});

test('roofMassing puts the wall of a roof that is a little off the outline on the outline', () => {
  const [rec] = fixture('kit-trial');
  // the point where the step meets the long side, 5 cm outside it as the map's grid leaves some
  const move = list => { for (let i = 0; i < list.length; i += 2) if (list[i] === 30 && list[i + 1] === 16) list[i] = 30.05; };
  for (const face of rec.roof.faces) move(face.xz);
  for (const loop of rec.roof.loops) move(loop.xz);
  for (const s of rec.roof.steps) { if (s.x0 === 30 && s.z0 === 16) s.x0 = 30.05; if (s.x1 === 30 && s.z1 === 16) s.x1 = 30.05; }
  const { M } = massed(rec);
  assert.ok(used(M).every(p => p[0] <= 30 + 1e-6), 'nothing past the side');
  assert.deepEqual(watertight(M.geometry(THREE), { heightAt: ground, open: [], samples: 2000 }).leaks, []);
});

test('a wall that returns no colour still has its sloping top closed', () => {
  const { M } = massed(undefined, { roof: colour('flatRoof'), wall: (into, f, h0, h1) => { into.rect(f, 0, f.length, h0, h1, 0, C.frame); } });
  assert.deepEqual(watertight(M.geometry(THREE), { heightAt: ground, open: [], samples: 2000 }).leaks, []);
});

test('a tier\'s steps reach from foot to rim', () => {
  // a bank facing west: its foot at x 10, its rim at x 2 ... 0, higher at the far end
  const foot = [10, 0, 10, 6, 10, 12], rim = [2, 0, 1, 6, 0, 12], M = new Mesh3(worldFrame(100));
  tier(M, foot, rim, 1, [5, 5, 7], 4, C.frame, C.surround);
  assert.equal(M.I.length / 3, 2 * 4 * 4);
  const all = used(M);
  near(Math.min(...all.map(p => p[1])), 101); near(Math.max(...all.map(p => p[1])), 107);
  near(Math.max(...all.map(p => p[0])), 10); near(Math.min(...all.map(p => p[0])), 0);
  const cast = rayTree(M.geometry(THREE));
  let before = 101;
  for (let t = 0.02; t < 1; t += 0.04) {
    const x = 10 + (1.5 - 10) * t, h = 200 - cast([x, 200, 3], [0, -1, 0], 500).front;
    assert.ok(h >= before - 1e-6 && h > 101 && h <= 105 + 1e-6, `${h} at ${x}`);
    before = h;
  }
  near(before, 105);
  near(cast([20, 101.5, 3], [-1, 0, 0], 50).front, 10, 1e-6); // the lowest riser looks toward the foot
});

test('a stripe up a tier is a colour of its own on one stretch, not a second bank over the first', () => {
  const M = new Mesh3(worldFrame(0)), grey = colour('aluminium', 0.6), orange = colour('aisle', 0.4);
  tier(M, [10, 0, 10, 5, 10, 6, 10, 12], [0, 0, 0, 5, 0, 6, 0, 12], 1, 5, 4, i => (i === 1 ? orange : grey), i => (i === 1 ? orange : grey));
  assert.equal(M.I.length / 3, 3 * 4 * 4);
  const striped = M.I.filter(i => Math.abs(M.C[3 * i] - 0.4) < 1e-6);
  assert.equal(striped.length / 3, 4 * 4);
  assert.ok(striped.every(i => M.P[3 * i + 2] >= 5 && M.P[3 * i + 2] <= 6));
});

test('a column is closed round and on top', () => {
  const M = new Mesh3(worldFrame(0));
  column(M, 5, 8, 0.5, 1, 4, 8, C.frame);
  assert.equal(M.I.length / 3, 8 * 2 + 6);
  for (const p of used(M)) near(Math.hypot(p[0] - 5, p[2] - 8), 0.5);
  assert.deepEqual(watertight(M.geometry(THREE), { open: [], samples: 500 }).leaks, []);
  assert.ok(front(M, [5, 9, 8], [5, 0, 8]) < 5.001, 'a top');
});

test('a beam is a closed box from one point to the other', () => {
  for (const [p, q] of [[[0, 1, -2], [6, 4, -5]], [[1, 0, 0], [1, 5, 0]]]) {
    const M = new Mesh3(worldFrame(0));
    beam(M, p, q, 0.4, 0.6, C.frame);
    assert.equal(M.I.length / 3, 12);
    const length = Math.hypot(...p.map((v, k) => q[k] - v)), a = p.map((v, k) => (q[k] - v) / length);
    for (const at of used(M)) {
      const d = at.map((v, k) => v - [p[0], p[1], -p[2]][k]), along = d[0] * a[0] + d[1] * a[1] - d[2] * a[2];
      assert.ok(along > -1e-6 && along < length + 1e-6);
      near(Math.sqrt(Math.max(0, d.reduce((s, v) => s + v * v, 0) - along * along)), Math.hypot(0.2, 0.3), 1e-6);
    }
    const g = M.geometry(THREE), mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, -(p[2] + q[2]) / 2];
    for (const from of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const hit = rayTree(g)(mid.map((v, k) => v + 20 * from[k]), from.map(v => -v), 40);
      assert.ok(hit.front <= hit.back, `open from ${from}`);
    }
  }
});
