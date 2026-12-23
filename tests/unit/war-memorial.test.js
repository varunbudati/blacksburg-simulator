import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { buildTileWalls, resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { stepPlayer, groundAt, MOVE } from '../../src/shared/move.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { landmarksLayer, LANDMARKS } from '../../src/landmarks/index.js';
import { toWorld, toLocal, COURT, TERRACE, FORECOURT } from '../../src/landmarks/war-memorial.js';
import { rayTree, rimEdges, seeded } from './rays.js';
import { Mesh3 } from '../../src/landmarks/shared.js';
import { relief } from '../../src/landmarks/war-memorial-relief.js';
import { cameraPose, CAMERA } from '../../src/player/camera.js';
import { cameraDeps } from '../../src/player/camera-deps.js';
import { pointInRing } from '../../src/shared/poly.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const ID = 'w49151374';

let store, layer, mesh, env, tree;
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  layer = landmarksLayer({ heightAt: store.heightAt, onError: (m, e) => { throw e; } });
  const tiles = [];
  for (const f of readdirSync(`${data}t/`).filter(n => n.endsWith('.json'))) {
    const key = f.slice(0, -5), [tx, tz] = parseKey(key);
    const json = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    t.records = decodeBuildings(json, tx, tz, store.heightAt);
    t.walls = buildTileWalls(t.records, json, tx, tz);
    layer.prepare(t);
    tiles.push(t);
  }
  const group = layer.build(tiles.find(t => t.records.some(r => r.id === ID)));
  group.updateMatrixWorld(true);
  group.traverse(o => { if (o.isMesh) mesh = o; });
  tree = rayTree(mesh.geometry);
  env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    surfaces: store.surfacesNear,
    worldBounds: store.worldBounds,
  };
});

// The model's own frame: a from the chapel door toward the road, b to the south-east.
const local = s => toLocal(s.x, s.z);
const walked = (a, b, from = Infinity) => {
  const [x, z] = toWorld(a, b);
  return groundAt(x, z, from, store.heightAt, store.surfacesNear(x, z));
};

// Walk from a point through the others, turning at each; returns every state on the way.
function walk(points, seconds = 60, from = Infinity) {
  const [x, z] = toWorld(...points[0]);
  let s = { x, y: walked(...points[0], from), z, yaw: 0, vx: 0, vz: 0, phase: 0 };
  const out = [s];
  let next = 1;
  for (let i = 0; i < seconds * 60 && next < points.length; i++) {
    const [tx, tz] = toWorld(...points[next]);
    if (Math.hypot(tx - s.x, tz - s.z) < 0.25) { next++; continue; }
    const yaw = Math.atan2(tx - s.x, -(tz - s.z));
    s = stepPlayer(s, { moveX: 0, moveZ: 1 }, yaw, 1 / 60, env);
    out.push(s);
  }
  out.reached = next >= points.length;
  return out;
}
const smooth = (states, what) => {
  for (let i = 1; i < states.length; i++) {
    const rise = states[i].y - states[i - 1].y;
    assert.ok(Math.abs(rise) <= 0.2, `${what}: a jump of ${rise.toFixed(2)} at ${local(states[i]).map(v => v.toFixed(2))}`);
  }
};

test('one mesh, within the landmark budget, with sound numbers', () => {
  const info = layer.list().find(l => l.id === 'war-memorial');
  assert.deepEqual([info.present, info.drawCalls], [true, 1]);
  assert.ok(info.triangles > 3000 && info.triangles <= 20_000, `${info.triangles} triangles`);
  for (const name of ['position', 'normal', 'color']) assert.ok(mesh.geometry.attributes[name].array.every(Number.isFinite), name);
  assert.ok(LANDMARKS.find(m => m.id === 'war-memorial').osmIds.includes(ID));
});

// The first surface a ray meets, going from a point of the frame toward another.
function hit(from, to) {
  const [x0, z0] = toWorld(from[0], from[1]), [x1, z1] = toWorld(to[0], to[1]);
  const o = new THREE.Vector3(x0, from[2], z0), d = new THREE.Vector3(x1, to[2], z1).sub(o);
  const far = d.length();
  mesh.material.side = THREE.DoubleSide;
  return new THREE.Raycaster(o, d.normalize(), 0, far).intersectObject(mesh)[0];
}
const topAt = (a, b) => hit([a, b, 40], [a, b, 0])?.point.y;

// The pylons, road end first: a, the inner and outer b. Both rows.
const PYLONS = [[20.4, 8, 10.8], [15.75, 7.25, 10.05], [11.1, 6.45, 9.3], [6.45, 5.75, 8.6]];

test('eight pylons stand in two rows, all one height over the court', () => {
  for (const s of [1, -1]) {
    for (const [a, inner, outer] of PYLONS) {
      const at = topAt(a - 0.1, s * (inner + outer) / 2);
      assert.ok(Math.abs(at - (COURT + 8.57)) < 0.12, `pylon at a ${a}, side ${s}: top ${at}`);
      assert.ok(topAt(a - 0.1, s * (inner - 0.4)) < COURT + 2, `nothing tall inside the row at a ${a}`);
    }
  }
});

test('the reliefs are on the road faces, two forms on the pylon at the road end of each row and one on the others', () => {
  // the forms that stand out from a road face at chest height, as the width of each
  const forms = (s, a, inner, outer) => {
    const runs = [];
    let n = 0;
    for (let b = inner + 0.02; b < outer; b += 0.02) {
      const p = hit([a + 3, s * b, COURT + 1.5], [a - 1, s * b, COURT + 1.5]);
      const face = a + 0.25 + (0.25 * (b - inner)) / (outer - inner);
      if (p && toLocal(p.point.x, p.point.z)[0] > face + 0.07) n++;
      else if (n) { runs.push(n * 0.02); n = 0; }
    }
    return runs;
  };
  for (const s of [1, -1]) {
    PYLONS.forEach((p, i) => {
      const found = forms(s, ...p);
      assert.equal(found.length, i ? 1 : 2, `side ${s}, pylon ${i} from the road: ${found}`);
      for (const w of found) assert.ok(w > 0.3 && w < 0.52, `side ${s}, pylon ${i}: ${found}`);
    });
    // and nothing on the face that looks at the Drillfield
    for (const [a, inner, outer] of PYLONS) {
      const p = hit([a - 3, s * (inner + 1), COURT + 1.5], [a + 1, s * (inner + 1), COURT + 1.5]);
      assert.ok(toLocal(p.point.x, p.point.z)[0] > a - 0.55, `something stands off the back at a ${a}`);
    }
  }
});

test('the court, the lower terrace and the forecourt are level and clear of the ground under them', () => {
  assert.ok(Math.abs(COURT - 9.4) < 1e-9 && Math.abs(COURT - TERRACE - 0.6) < 1e-9, `${COURT} ${TERRACE}`);
  assert.ok(FORECOURT >= 4 && FORECOURT < 4.2, `${FORECOURT}`);
  const flat = [[6.2, 24, -6.8, 6.8, COURT], [21.2, 23, -13, 13, COURT], [0.8, 4.8, -5.8, 5.8, TERRACE], [-11, -7, -8.1, 8.1, FORECOURT], [-6.5, -0.3, -3, 3, FORECOURT], [-6.9, -5, -11.8, -9, FORECOURT], [-6.9, -5, 9, 11.8, FORECOURT], [-6.5, -5, -8.4, -3.3, FORECOURT]];
  for (const [a0, a1, b0, b1, level] of flat) {
    for (let a = a0; a <= a1; a += 0.37) {
      for (let b = b0; b <= b1; b += 0.41) {
        const [x, z] = toWorld(a, b);
        assert.ok(store.heightAt(x, z) < level - 0.02, `ground ${store.heightAt(x, z)} above the deck ${level} at ${a.toFixed(1)}, ${b.toFixed(1)}`);
      }
    }
  }
});

// The height of the first thing drawn under (x, y, z), or -Infinity.
function drawnUnder(x, y, z) {
  const h = tree([x, y, z], [1e-9, -1, 1e-9]);
  const far = Math.min(h.front, h.back);
  return far === Infinity ? -Infinity : y - far;
}

// The sweep for drops over an edge is in war-memorial-edges.test.js, so that the two run side by side.
// Every place walked on: [a from, a to, |b| from, |b| to].
const DECKS = [[6.2, 25.6, 0, 6.8], [21.3, 23, 8, 13.4], [0.8, 4.8, 0, 5.8], [-11, -1, 0, 2.4], [20.3, 20.8, 11.4, 13]];

test('on every deck and stair the feet are close to what is drawn under them, and no lawn shows through', () => {
  const bad = [];
  const check = (a, b) => {
    const [x, z] = toWorld(a, b), ground = store.heightAt(x, z), feet = walked(a, b);
    if (feet < ground + 0.015) return; // on the ground itself
    const drawn = drawnUnder(x, feet + 0.6, z);
    if (drawn < ground || Math.abs(drawn - feet) > 0.25) bad.push(`${a.toFixed(2)}, ${b.toFixed(2)}: feet ${feet.toFixed(2)}, drawn ${drawn.toFixed(2)}, ground ${ground.toFixed(2)}`);
  };
  // the decks, away from the pylons and the cenotaph
  for (const [a0, a1, b0, b1] of DECKS) for (const s of [1, -1]) for (let a = a0; a <= a1; a += 0.43) for (let b = b0; b <= b1; b += 0.47) if (!(a > 5.5 && a < 9.2 && b < 1.8)) check(a, s * b);
  // the front steps and the steps at the ends of the terrace
  for (let b = -12.8; b <= 12.8; b += 0.53) for (let a = Math.sqrt(35 ** 2 - b * b) - 9 - 0.1; a < 33; a += 0.21) check(a, b);
  for (const s of [1, -1]) for (let a = 20.3; a < 23; a += 0.41) for (let b = 13.7; b < 17.2; b += 0.17) check(a, s * b);
  // the side stairs, along their middles
  for (const s of [1, -1]) for (let a = -4.9; a < 20.9; a += 0.19) for (const off of [-0.8, 0, 0.8]) check(a, s * (stairB(a) + off));
  assert.deepEqual(bad.slice(0, 6), [], `${bad.length} places`);
});

test('no lawn comes through any paving, step or apron', () => {
  const bad = [];
  let looked = 0;
  // the apron and steps at the front, the paving before the door, the landings, and the open decks
  const regions = [
    [b => Math.sqrt(35 ** 2 - b * b) - 9, () => 32.6, -15.5, 15.5],
    [() => 23.8, () => 32.6, -16.8, -15.5], [() => 23.8, () => 32.6, 15.5, 16.8],
    [() => -10, () => -7.1, -11.7, -9.1], [() => -10, () => -7.1, 9.1, 11.7], [() => -11.8, () => -7.1, -8.1, 8.1],
    [() => -6.9, () => -5.1, -11.7, -9], [() => -6.9, () => -5.1, 9, 11.7], [() => -6.5, () => -0.3, -3, 3], [() => -6.5, () => -5, -8.4, -3.3],
    [() => 6.2, () => 20, -6.8, 6.8], [() => 0.5, () => 5, -5.8, 5.8],
  ];
  for (const [from, to, b0, b1] of regions) {
    for (let b = b0; b <= b1; b += 0.23) {
      for (let a = from(b) + 0.05; a < to(b); a += 0.17) {
        if (a > 5.5 && a < 9.2 && Math.abs(b) < 1.8) continue; // the cenotaph's platform
        const [x, z] = toWorld(a, b);
        const drawn = drawnUnder(x, 20, z), ground = store.heightAt(x, z);
        looked++;
        if (drawn < ground) bad.push(`${a.toFixed(2)}, ${b.toFixed(2)}: ground ${ground.toFixed(3)}, drawn ${drawn.toFixed(3)}`);
      }
    }
  }
  assert.ok(looked > 5000, `${looked}`);
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} of ${looked} places`);
});

test('three wide, level steps lead up to the court across the whole front', () => {
  // out along the radius of the curve: the court, then 0.15 m down at each of two treads, then the apron
  for (let b = -12.5; b <= 12.5; b += 2.5) {
    const angle = Math.asin(b / 36);
    for (const [r, level] of [[34.8, COURT], [35.35, COURT - 0.15], [36.05, COURT - 0.3]]) {
      const [x, z] = toWorld(-9 + r * Math.cos(angle), r * Math.sin(angle));
      assert.ok(Math.abs(drawnUnder(x, 20, z) - level) < 0.01, `at b ${b}, radius ${r}: ${drawnUnder(x, 20, z)}, not ${level}`);
    }
    const [x, z] = toWorld(-9 + 36.45 * Math.cos(angle), 36.45 * Math.sin(angle));
    assert.ok(Math.abs(drawnUnder(x, 20, z) - (COURT - 0.45)) < 0.03, `the apron at b ${b}: ${drawnUnder(x, 20, z)}`);
  }
});

// The middle of a side stair, as |b| at a.
function stairB(a) {
  const P = [[-5, 10.4], [15.3, 12.9], [20, 12.25], [21, 12.25]];
  for (let i = 1; i < P.length; i++) {
    if (a <= P[i][0]) return P[i - 1][1] + ((P[i][1] - P[i - 1][1]) * (a - P[i - 1][0])) / (P[i][0] - P[i - 1][0]);
  }
  return P.at(-1)[1];
}
// `off` to one side of the middle
const stairWay = (s, off = 0) => [[-7.5, 10.4], [-5, 10.4], [15.3, 12.9], [20.5, 12.25], [22, 11.5]].map(([a, b]) => [a, s * (b + off)]);

test('both side stairs are walked up from the forecourt level to the court, and down again', () => {
  for (const s of [1, -1]) for (const off of [-0.6, 0, 0.6]) {
    // nothing on the treads: between the foot and the head no wall is met
    const clear = (states, what) => {
      for (const state of states) {
        const [a] = local(state);
        if (a < -3 || a > 19) continue;
        const [x, z] = resolveCircle(state.x, state.z, MOVE.RADIUS + 0.01, store.wallsNear(state.x, state.z));
        assert.ok(Math.hypot(x - state.x, z - state.z) < 1e-6, `${what}: a wall at ${local(state).map(v => v.toFixed(2))}`);
      }
    };
    const up = walk(stairWay(s, off), 60, FORECOURT);
    assert.ok(up.reached, `side ${s}: stopped at ${local(up.at(-1))}`);
    clear(up, `up, side ${s}, ${off}`);
    assert.ok(up[0].y < FORECOURT + 0.1, `starts below, at ${up[0].y}`);
    assert.ok(Math.abs(up.at(-1).y - COURT) < 0.02, `ends at ${up.at(-1).y}`);
    smooth(up, `up, side ${s}`);
    const back = walk(stairWay(s, off).reverse(), 60);
    clear(back, `down, side ${s}, ${off}`);
    assert.ok(back.reached, `side ${s} down: stopped at ${local(back.at(-1))}`);
    assert.ok(Math.abs(back[0].y - COURT) < 0.02 && back.at(-1).y < FORECOURT + 0.1, `${back[0].y} to ${back.at(-1).y}`);
    smooth(back, `down, side ${s}`);
  }
});

test('the front steps lift the player from the apron to the court, at the middle and at both corners', () => {
  for (const b of [-12, -6, 0, 6, 12]) {
    const states = walk([[33, b * 1.1], [21.6, b]], 20);
    assert.ok(states.reached, `b ${b}: stopped at ${local(states.at(-1))}`);
    assert.ok(Math.abs(states.at(-1).y - COURT) < 0.02 && states[0].y < COURT - 0.3, `${states[0].y} to ${states.at(-1).y}`);
    smooth(states, `front, b ${b}`);
  }
});

test('the ends of the entrance terrace are stepped down to the ground on both sides', () => {
  for (const s of [1, -1]) {
    const states = walk([[22, s * 12], [22, s * 19]], 20);
    assert.ok(states.reached, `side ${s}: stopped at ${local(states.at(-1))}`);
    const end = states.at(-1);
    assert.ok(Math.abs(end.y - store.heightAt(end.x, end.z)) < 0.02, 'on the ground');
    smooth(states, `end, side ${s}`);
    const back = walk([[22, s * 19], [22, s * 12]], 20, store.heightAt(...toWorld(22, s * 19)));
    assert.ok(back.reached && Math.abs(back.at(-1).y - COURT) < 0.02, `back up: ${back.at(-1).y}`);
  }
});

test('the court steps down to the lower terrace and back beside the cenotaph', () => {
  for (const b of [-4, 4]) {
    const down = walk([[10, b], [2, b]], 10);
    assert.ok(down.reached && Math.abs(down.at(-1).y - TERRACE) < 0.02, `${down.at(-1).y}`);
    smooth(down, 'down');
    const up = walk([[2, b], [10, b]], 10, TERRACE);
    assert.ok(up.reached && Math.abs(up.at(-1).y - COURT) < 0.02, `${up.at(-1).y}`);
  }
});

test('the pylons, the cenotaph and the chapel door stop the player', () => {
  const end = (points, from) => local(walk(points, 8, from).at(-1));
  assert.ok(end([[18.5, 9.4], [14, 9.4]])[0] > 16, 'a pylon');
  assert.ok(end([[12, 0], [2, 0]])[0] > 9, 'the cenotaph platform, from the court');
  assert.ok(end([[2, 0], [12, 0]], TERRACE)[0] < 5.6, 'and from the lower terrace');
  assert.ok(end([[-8, 0], [3, 0]], FORECOURT)[0] < -0.3, 'the chapel door stays closed');
  assert.ok(Math.abs(end([[14, 0], [14, 14]])[1]) < 8.6, 'the wall at the side of the court');
  assert.ok(end([[-8, 4], [-16, 4]], FORECOURT)[0] > -12, 'the front wall of the forecourt');
});

// The carved forms: pylon by pylon, a few points on the front of each, 0.16 m out from the face.
const CARVINGS = [1, -1].flatMap(s => PYLONS.map(([a, inner, outer], i) => {
  const wide = i === 0 ? 1.12 : 0.6, points = [];
  for (const t of [0.15, 0.5, 0.85]) {
    for (const h of [1.3, 2, 2.5]) {
      const b = inner + 0.24 + wide * t;
      points.push([a + 0.25 + (0.25 * (b - inner)) / (outer - inner) + 0.16, s * b, COURT + h]);
    }
  }
  return points;
}));
const CENOTAPH = [-0.6, 0, 0.6].flatMap(b => [0.5, 1.1].map(h => [8.15, b, COURT + h]));

// What the camera behind an arrival sees on a view of this shape: how many carvings, how many points of the cenotaph,
// and how many of those stand behind the figure.
function view(aspect) {
  const spot = layer.spawn('war-memorial', { aspect });
  const y = groundAt(spot.x, spot.z, Infinity, store.heightAt, store.surfacesNear(spot.x, spot.z));
  const [a, b] = toLocal(spot.x, spot.z);
  const c = cameraAt(a, b, y, spot.yaw, 0);
  const camera = new THREE.PerspectiveCamera(aspect < 1 ? CAMERA.FOV_PORTRAIT : CAMERA.FOV_LANDSCAPE, aspect, 0.15, 500);
  camera.position.set(c.x, c.y, c.z);
  camera.lookAt(c.px, c.py, c.pz);
  camera.updateMatrixWorld(true);
  const from = [c.x, c.y, c.z];
  const seen = ([pa, pb, h]) => {
    const [x, z] = toWorld(pa, pb), on = new THREE.Vector3(x, h, z).project(camera);
    if (Math.abs(on.x) > 0.98 || Math.abs(on.y) > 0.98 || on.z > 1) return false;
    const d = [x - from[0], h - from[1], z - from[2]], far = Math.hypot(...d);
    const hit = tree(from, d.map(v => v / far));
    // something is drawn there, and nothing in front of it: with the thing left out, the ray would go on to what is behind
    return Math.abs(Math.min(hit.front, hit.back) - far) < 0.13;
  };
  // does the line to a point pass through the figure, a post 0.6 m across and 1.8 m high?
  const covered = ([pa, pb, h]) => {
    const [x, z] = toWorld(pa, pb);
    for (let t = 0.02; t < 0.5; t += 0.002) {
      if (Math.hypot(c.x + (x - c.x) * t - spot.x, c.z + (z - c.z) * t - spot.z) < 0.3 && c.y + (h - c.y) * t < y + 1.8) return true;
    }
    return false;
  };
  const cenotaph = CENOTAPH.filter(seen);
  return { spot, a, b, y, carvings: CARVINGS.filter(points => points.some(seen)).length, cenotaph: cenotaph.length, covered: cenotaph.filter(covered).length };
}

test('the arrival is at the road end, beside the axis, facing the Drillfield, on wide and narrow screens', () => {
  for (const aspect of [16 / 9, 412 / 839]) {
    const { spot, a, b, y } = view(aspect);
    assert.ok(Math.abs(b) >= 2 && Math.abs(b) <= 3, `beside the axis: ${b}`);
    assert.ok(a > 25 && a < 35, `at the road end: ${a}`);
    const [fa, fb] = toLocal(spot.x + Math.sin(spot.yaw), spot.z - Math.cos(spot.yaw));
    assert.ok(Math.abs(fb - b) < 0.01 && fa < a - 0.9, 'looks along the axis, toward the Drillfield');
    assert.equal(store.inside(spot.x, spot.z), false);
    assert.ok(y > COURT - 1.3 && y - store.heightAt(spot.x, spot.z) < 1, `stands at ${y}`);
    assert.ok(Math.hypot(spot.x - 156.4, spot.z + 142.7) < 25);
    assert.equal(segmentHit(spot.x, spot.z, spot.x - Math.sin(spot.yaw) * CAMERA.DISTANCE, spot.z + Math.cos(spot.yaw) * CAMERA.DISTANCE, store.wallsNear(spot.x, spot.z)), null);
  }
});

test('from the arrival the cenotaph is clear of the figure and the carved faces are in sight', () => {
  const wide = view(16 / 9), narrow = view(412 / 839);
  assert.equal(wide.carvings, 8, `${wide.carvings} carvings on a wide screen`);
  assert.ok(narrow.carvings >= 6, `${narrow.carvings} carvings on a narrow screen`);
  for (const v of [wide, narrow]) assert.ok(v.cenotaph >= 3 && v.covered === 0, `cenotaph: ${v.cenotaph} points in sight, ${v.covered} behind the figure`);
});

test('the wall before the chapel is low: the door is seen over it from the Drillfield', () => {
  const [x, z] = toWorld(-12.2, 2);
  assert.ok(Math.abs(drawnUnder(x, 8, z) - (FORECOURT + 0.45)) < 0.01, `top ${drawnUnder(x, 8, z)}`);
  const from = [...toWorld(-42, 0)], to = [...toWorld(0.35, 0.5)];
  const eye = [from[0], 5.2, from[1]], d = [to[0] - eye[0], FORECOURT + 0.55 - eye[1], to[1] - eye[2]], far = Math.hypot(...d);
  const hit = tree(eye, d.map(v => v / far));
  assert.ok(Math.min(hit.front, hit.back) > far - 0.3, `something ${(far - Math.min(hit.front, hit.back)).toFixed(1)} m in front of the foot of the door`);
});

test('no tree stands in the memorial', () => {
  for (const f of readdirSync(`${data}t/`).filter(n => n.endsWith('.json'))) {
    const [tx, tz] = parseKey(f.slice(0, -5)), t = JSON.parse(readFileSync(`${data}t/${f}`, 'utf8')).t;
    for (let i = 0; i < t.length; i += 4) {
      const [a, b] = toLocal(tx * 256 + t[i] / 10, tz * 256 + t[i + 1] / 10);
      assert.ok(!(a > -13 && a < 33 && Math.abs(b) < 15), `a tree at ${a.toFixed(1)}, ${b.toFixed(1)}`);
    }
  }
});

// The rings the walls are made of.
const rings = () => store.record(ID).solid.rings;

test('what stops the player is what is drawn there, all round', () => {
  mesh.material.side = THREE.DoubleSide;
  const off = [];
  for (const ring of rings()) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = ring[j], az = ring[j + 1], dx = ring[i] - ax, dz = ring[i + 1] - az, L = Math.hypot(dx, dz);
      if (L < 1) continue;
      let nx = dz / L, nz = -dx / L;
      if (pointInRing(ring, ax + dx / 2 + nx * 0.05, az + dz / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
      for (let t = 0.5; t <= L - 0.5; t += 0.4) {
        const x = ax + (dx / L) * t, z = az + (dz / L) * t;
        const fx = x + nx * 0.6, fz = z + nz * 0.6;
        if ([0.25, 0.4, 0.6].some(far => store.inside(x + nx * far, z + nz * far))) continue; // another wall stands there
        const [pa, pb] = toLocal(fx, fz);
        if (pa > 0 && pa < 6 && Math.abs(pb) > 6.3) continue; // the closed pocket beside the chapel: nobody gets in
        // seen from the ground, or the deck, just outside
        const stand = groundAt(fx, fz, Infinity, store.heightAt, store.surfacesNear(fx, fz));
        const gaps = [stand + 0.1, stand + 0.45].map(y => {
          const h = new THREE.Raycaster(new THREE.Vector3(fx, y, fz), new THREE.Vector3(-nx, 0, -nz), 0, 3).intersectObject(mesh)[0];
          return h ? h.distance - 0.6 : Infinity;
        });
        if (!gaps.some(g => Math.abs(g) <= 0.4)) off.push(`${toLocal(x, z).map(v => v.toFixed(1))} from ${toLocal(fx, fz).map(v => v.toFixed(1))}: ${gaps.map(g => g.toFixed(2))}`);
      }
    }
  }
  assert.deepEqual(off.slice(0, 8), [], `${off.length} places`);
});

test('no two wall rings overlap', () => {
  const all = rings(), bad = [];
  for (let p = 0; p < all.length; p++) {
    for (let q = 0; q < all.length; q++) {
      if (p === q) continue;
      const r = all[p];
      for (let i = 0; i < r.length; i += 2) {
        // each corner of one, drawn a little toward its middle, is outside the other
        let cx = 0, cz = 0;
        for (let k = 0; k < r.length; k += 2) { cx += (r[k] * 2) / r.length; cz += (r[k + 1] * 2) / r.length; }
        const x = r[i] + (cx - r[i]) * 0.04, z = r[i + 1] + (cz - r[i + 1]) * 0.04;
        if (pointInRing(all[q], x, z)) bad.push(`ring ${p} into ${q} at ${toLocal(x, z).map(v => v.toFixed(2))}`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 6), [], `${bad.length}`);
});

// The camera as main.js sets it up, for a player standing at (a, b) at height y.
function cameraAt(a, b, y, yaw, pitch) {
  const [x, z] = toWorld(a, b);
  return cameraPose({}, { x, y, z }, { yaw, pitch }, cameraDeps(store, { state: { y } }));
}

test('the camera is never in a low wall, nor under its top behind it', () => {
  mesh.material.side = THREE.DoubleSide;
  const walls = rings().filter(r => r.low), bad = [];
  assert.ok(walls.length > 10);
  let poses = 0;
  for (let a = -13.5; a <= 28; a += 1.45) {
    for (let b = -15; b <= 15; b += 1.35) {
      const [x, z] = toWorld(a, b);
      const [nx, nz] = resolveCircle(x, z, MOVE.RADIUS, store.wallsNear(x, z));
      if (store.inside(x, z) || Math.hypot(nx - x, nz - z) > 0.001) continue;
      const y = walked(a, b);
      for (let k = 0; k < 12; k++) {
        for (const pitch of [-0.3, 0, 0.3, 0.9]) {
          const c = cameraAt(a, b, y, (k * Math.PI) / 6, pitch);
          poses++;
          for (const ring of walls) {
            let crosses = pointInRing(ring, c.x, c.z);
            for (let i = 0, j = ring.length - 2; i < ring.length && !crosses; j = i, i += 2) {
              crosses = segmentHit(x, z, c.x, c.z, [[ring[j], ring[j + 1], ring[i], ring[i + 1]]]) !== null;
            }
            if (crosses && c.y < ring.top - 0.001) bad.push(`player ${a.toFixed(2)}, ${b.toFixed(2)} yaw ${k * 30} pitch ${pitch}: camera ${toLocal(c.x, c.z).map(v => v.toFixed(2))} ${(ring.top - c.y).toFixed(2)} m under a top`);
          }
        }
      }
    }
  }
  assert.ok(poses > 10_000, `${poses} poses`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${poses} poses`);
});

// Places to look from: at eye height all round, 5 to 120 m away and on the decks, and from a ring 40 m up.
function viewpoints() {
  const eyes = [];
  for (let k = 0; k < 64; k++) {
    const t = (k * Math.PI) / 32;
    for (const far of [1, 4, 10, 30, 90]) {
      const a = 11 + Math.cos(t) * (24 + far), b = Math.sin(t) * (20 + far);
      const [x, z] = toWorld(a, b);
      if (!store.inside(x, z)) eyes.push([x, store.heightAt(x, z) + MOVE.EYE, z]);
    }
    const [x, z] = toWorld(11 + 50 * Math.cos(t), 45 * Math.sin(t));
    eyes.push([x, COURT + 40, z]);
  }
  for (const a of [-9, -5, 2, 9, 15, 24]) {
    for (const b of [-4, 0, 4]) {
      const [x, z] = toWorld(a, b);
      if (!store.inside(x, z)) eyes.push([x, walked(a, b) + MOVE.EYE, z]);
    }
  }
  return eyes;
}

test('watertight: from outside, no ray gets to the back of a surface', () => {
  const geometry = mesh.geometry, cast = rayTree(geometry), eyes = viewpoints(), random = seeded(49151374);
  const underground = (eye, d, far) => {
    for (let t = 0.5; t < far + 0.5; t += 0.5) {
      const s = Math.min(t, far);
      if (eye[1] + d[1] * s < store.heightAt(eye[0] + d[0] * s, eye[2] + d[2] * s) - 0.02) return true;
    }
    return false;
  };
  const bad = [];
  let rays = 0;
  const look = (eye, at) => {
    const d = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], far = Math.hypot(...d);
    for (let k = 0; k < 3; k++) d[k] /= far;
    const h = cast(eye, d);
    rays++;
    if (!(h.back < h.front - 0.002) || underground(eye, d, h.back)) return;
    const point = eye.map((v, k) => v + d[k] * h.back);
    const [a, b] = toLocal(point[0], point[2]);
    bad.push([a, b, point[1], toLocal(eye[0], eye[2])]);
  };
  for (const [a, b] of rimEdges(geometry, cast)) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let t = random(); t < length; t += 0.9) {
      const at = a.map((v, k) => v + ((b[k] - v) * t) / length + (random() - 0.5) * 0.05);
      for (let n = 0; n < 3; n++) look(eyes[Math.floor(random() * eyes.length)], at);
    }
  }
  for (let i = 0; i < 20000; i++) {
    const [x, z] = toWorld(-13 + 46 * random(), -19 + 38 * random());
    const at = [x, 2.5 + 16 * random() * random(), z];
    for (let n = 0; n < 4; n++) look(eyes[Math.floor(random() * eyes.length)], at);
  }
  const places = [...new Map(bad.map(([a, b, h, eye]) => [`${Math.round(a)},${Math.round(b)},${Math.round(h)}`, `a ${a.toFixed(2)} b ${b.toFixed(2)} h ${h.toFixed(2)} from ${eye.map(Math.round)}`])).values()];
  if (process.env.LEAKS) console.log(`${rays} rays, ${bad.length} leaks\n${places.join('\n')}`);
  assert.ok(rays > 100_000, `${rays} rays`);
  assert.deepEqual(places.slice(0, 8), [], `${bad.length} of ${rays} rays got through, at ${places.length} places`);
});

// Two faces of different colours in one plane, looking the same way, flicker.
function overlaps() {
  const P = mesh.geometry.attributes.position.array, C = mesh.geometry.attributes.color.array, ix = mesh.geometry.index.array;
  const tris = [], cells = new Map();
  for (let t = 0; t < ix.length; t += 3) {
    const v = [0, 1, 2].map(k => [P[3 * ix[t + k]], P[3 * ix[t + k] + 1], P[3 * ix[t + k] + 2]]);
    const u = v[1].map((x, k) => x - v[0][k]), w = v[2].map((x, k) => x - v[0][k]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n);
    if (l < 1e-6) continue;
    n = n.map(x => x / l);
    const min = [0, 1, 2].map(k => Math.min(v[0][k], v[1][k], v[2][k])), max = [0, 1, 2].map(k => Math.max(v[0][k], v[1][k], v[2][k]));
    const tri = { v, n, min, max, colour: [C[3 * ix[t]], C[3 * ix[t] + 1], C[3 * ix[t] + 2]] };
    const id = tris.push(tri) - 1;
    for (let x = Math.floor(min[0]); x <= Math.floor(max[0]); x++) {
      for (let z = Math.floor(min[2]); z <= Math.floor(max[2]); z++) {
        if (!cells.has(`${x},${z}`)) cells.set(`${x},${z}`, []);
        cells.get(`${x},${z}`).push(id);
      }
    }
  }
  // the area two triangles share, seen along the normal of the first: one cut to the inside of the other
  const shared = (p, q) => {
    const drop = p.n.map(Math.abs).indexOf(Math.max(...p.n.map(Math.abs)));
    const flat = v => v.filter((_, k) => k !== drop);
    const turn = ([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const clip = q.v.map(flat);
    if (turn(clip) < 0) clip.reverse();
    let out = p.v.map(flat);
    for (let e = 0; e < 3 && out.length; e++) {
      const a = clip[e], b = clip[(e + 1) % 3];
      const side = c => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
      const next = [];
      out.forEach((c, i) => {
        const d = out[(i + 1) % out.length], sc = side(c), sd = side(d);
        if (sc >= 0) next.push(c);
        if ((sc >= 0) !== (sd >= 0)) next.push(c.map((x, k) => x + ((d[k] - x) * sc) / (sc - sd)));
      });
      out = next;
    }
    let area = 0;
    for (let i = 1; i + 1 < out.length; i++) area += Math.abs(turn([out[0], out[i], out[i + 1]])) / 2;
    return area / Math.abs(p.n[drop]);
  };
  const seen = new Set(), found = [];
  for (const ids of cells.values()) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const p = tris[ids[i]], q = tris[ids[j]];
        if (p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2] < 0.9999) continue;
        if ([0, 1, 2].some(k => p.min[k] > q.max[k] + 0.002 || q.min[k] > p.max[k] + 0.002)) continue;
        if (p.colour.every((x, k) => Math.abs(x - q.colour[k]) < 0.004)) continue;
        if (q.v.some(v => Math.abs(p.n[0] * (v[0] - p.v[0][0]) + p.n[1] * (v[1] - p.v[0][1]) + p.n[2] * (v[2] - p.v[0][2])) > 0.003)) continue;
        const key = ids[i] * 100000 + ids[j];
        if (seen.has(key)) continue;
        seen.add(key);
        const area = shared(p, q);
        if (area > 0.002) {
          const c = [0, 1, 2].map(k => (p.min[k] + p.max[k]) / 2), [a, b] = toLocal(c[0], c[2]);
          found.push({ a, b, h: c[1], up: p.n[1], area });
        }
      }
    }
  }
  return found;
}

test('no two faces of different colour lie in one plane over each other', () => {
  const found = overlaps();
  const list = found.sort((p, q) => q.area - p.area).map(f => `a ${f.a.toFixed(2)} b ${f.b.toFixed(2)} h ${f.h.toFixed(2)}, ${f.up > 0.9 ? 'up' : 'side'}: ${f.area.toFixed(3)} m2`);
  assert.deepEqual(list.slice(0, 8), [], `${found.length} pairs, ${found.reduce((s, f) => s + f.area, 0).toFixed(2)} m2`);
});

test('the side stairs are light: low kerbs beside the treads, and no more triangles than they need', () => {
  const high = [];
  for (const s of [1, -1]) {
    for (let a = -3.9; a < 19.5; a += 0.23) {
      const [x, z] = toWorld(a, s * (stairB(a) + 1.26));
      const above = drawnUnder(x, 20, z) - walked(a, s * stairB(a), 20);
      if (above > 0.32) high.push(`a ${a.toFixed(1)}, side ${s}: ${above.toFixed(2)}`);
    }
  }
  assert.deepEqual(high.slice(0, 6), [], `${high.length} places`);
  // the carvings counted by themselves
  const carved = new Mesh3({ ox: 0, oz: 0, cos: 1, sin: 0, y0: 0 }), colour = new THREE.Color();
  const C = new Proxy({}, { get: () => colour });
  for (const s of [1, -1]) PYLONS.forEach((spec, i) => relief(carved, C, s, spec, i === 0, i + (s > 0 ? 1 : 5)));
  const rest = mesh.geometry.index.count / 3 - carved.I.length / 3;
  assert.ok(carved.I.length > 0 && rest <= 17_500, `${rest} triangles besides the carvings`);
});

test('the steps at the ends of the terrace are level treads on one line, then paving that falls to the lawn', () => {
  const top = (a, b) => { const [x, z] = toWorld(a, b); return drawnUnder(x, 20, z); };
  const bad = [];
  for (const s of [1, -1]) {
    // three treads, each level from the wall at the back to where the front steps come in
    for (let k = 1; k <= 3; k++) {
      for (let a = 20.1; a < 23.2; a += 0.21) {
        const h = top(a, s * (13.6 + 0.3 * k - 0.15));
        if (Math.abs(h - (COURT - 0.15 * k)) > 0.005) bad.push(`tread ${k}, side ${s}, at a ${a.toFixed(2)}: ${h.toFixed(3)}`);
      }
    }
    // then one slope all the way down: nothing level, and no step
    for (let a = 20.1; a < 23.2; a += 0.21) {
      for (let b = 14.55; b < 16.9; b += 0.1) {
        const fall = top(a, s * b) - top(a, s * (b + 0.1));
        if (!(fall > 0.012 && fall < 0.1)) bad.push(`side ${s}, at a ${a.toFixed(2)}, b ${b.toFixed(2)}: falls ${fall.toFixed(3)}`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 6), [], `${bad.length} places`);
});

test('the planting beside the chapel door is low and covers most of each bed, in clumps of different heights', () => {
  const colour = mesh.geometry.attributes.color.array, index = mesh.geometry.index.array;
  for (const s of [1, -1]) {
    const front = s > 0 ? -3.7 : -3.95, heights = [], greens = new Set();
    let looked = 0, planted = 0;
    for (let a = front + 0.03; a < -0.03; a += 0.08) {
      for (let b = 3.23; b < stairB(a) - 1.5; b += 0.08) {
        const [x, z] = toWorld(a, s * b);
        const hit = tree([x, 20, z], [1e-9, -1, 1e-9]);
        const top = 20 - hit.front, v = index[3 * hit.frontTri];
        const [r, g] = [colour[3 * v], colour[3 * v + 1]];
        looked++;
        if (g <= r) continue; // earth
        planted++;
        greens.add(Math.round(g * 1000));
        heights.push(top - drawnUnder(x, top - 0.002, z)); // the earth under it
      }
    }
    const share = planted / looked, tallest = Math.max(...heights);
    assert.ok(share > 0.68 && share < 0.85, `side ${s}: ${(share * 100).toFixed(0)}% planted`);
    assert.ok(tallest > 0.38 && tallest <= 0.46, `side ${s}: ${tallest.toFixed(2)} over the earth`);
    for (const [lo, hi] of [[0.12, 0.24], [0.26, 0.36], [0.38, 0.46]]) {
      assert.ok(heights.filter(h => h > lo && h < hi).length > 0.08 * heights.length, `side ${s}: little planting ${lo} to ${hi} high`);
    }
    assert.ok(greens.size >= 4, `side ${s}: ${greens.size} tones`); // two greens, each a side and a crown
    // the bed's front edge is low, though the ground behind it rises
    for (let b = 3.6; b < 8.5; b += 0.5) {
      const [x, z] = toWorld(s > 0 ? -3.67 : -3.92, s * b);
      const edge = drawnUnder(x, 20, z) - Math.max(FORECOURT, store.heightAt(x, z));
      assert.ok(edge > 0 && edge <= 0.3, `side ${s}: the front edge stands ${edge.toFixed(2)} at b ${b}`);
    }
  }
});

// Where a pylon's road face is: s along it from the court side and p out of it, of a point [a, b].
const onFace = (side, [a, inner, outer], x, z) => {
  const [pa, pb] = toLocal(x, z), run = outer - inner, length = Math.hypot(0.25, run);
  const da = pa - (a + 0.25), db = side * pb - inner;
  return [(0.25 * da + run * db) / length, (run * da - 0.25 * db) / length];
};

test('the carvings keep their limits: narrow, shallow, under the crown height, and cheap', () => {
  const colour = new THREE.Color(), C = new Proxy({}, { get: () => colour });
  let figures = 0;
  for (const side of [1, -1]) {
    PYLONS.forEach((spec, i) => {
      const M = new Mesh3({ ox: 141.15, oz: -128.25, cos: 0.775, sin: 0.632, y0: 0 });
      relief(M, C, side, spec, i === 0, i + (side > 0 ? 1 : 5));
      const run = spec[2] - spec[1];
      for (let k = 0; k < M.P.length; k += 3) {
        const [along, out] = onFace(side, spec, M.P[k], M.P[k + 2]), h = M.P[k + 1] - COURT;
        assert.ok(along > 0.1 && along < Math.min(run - 0.1, 1.7), `pylon ${i}: across the face at ${along.toFixed(2)}`);
        assert.ok(out > -0.005 && out <= 0.281, `pylon ${i}: ${out.toFixed(3)} out of the face`);
        assert.ok(h >= 0.89 && h <= 3.2, `pylon ${i}: at ${h.toFixed(2)} over the court`);
      }
      // the ledge and its shadow are two closed blocks of 12 triangles
      const count = i === 0 ? 2 : 1, each = (M.I.length / 3 - 24) / count;
      assert.ok(each > 100 && each <= 205, `pylon ${i}: ${each} triangles a figure`);
      figures += count;
    });
  }
  assert.equal(figures, 10);
});

test('the carvings are closed from every side a visitor can see them from', () => {
  const bad = [];
  let rays = 0, met = 0;
  const random = seeded(1070);
  for (const side of [1, -1]) {
    PYLONS.forEach(([a, inner, outer], i) => {
      const middle = inner + 0.24 + (i === 0 ? 0.57 : 0.31);
      for (let n = 0; n < 2500; n++) {
        // from in front and well to either side, between the court and overhead, at a point in the carving
        const turn = (random() - 0.5) * 2.7, far = 0.8 + random() * 5;
        const from = [...toWorld(a + 0.4 + far * Math.cos(turn), side * (middle + far * Math.sin(turn)))];
        const eye = [from[0], COURT + 0.9 + random() * 3, from[1]]; // over the low walls between the pylons
        // a point 0.16 m out from the face, about the carving
        const along = middle + (random() - 0.5) * (i === 0 ? 1.1 : 0.6);
        const [x, z] = toWorld(a + 0.25 + (0.25 * (along - inner)) / (outer - inner) + 0.16, side * along);
        const d = [x - eye[0], COURT + 0.95 + random() * 2.1 - eye[1], z - eye[2]], length = Math.hypot(...d);
        const [nx, nz] = resolveCircle(eye[0], eye[2], MOVE.RADIUS, store.wallsNear(eye[0], eye[2]));
        if (store.inside(eye[0], eye[2]) || Math.hypot(nx - eye[0], nz - eye[2]) > 1e-6) continue; // nobody's eye is in a wall or against one
        const h = tree(eye, d.map(v => v / length));
        rays++;
        if (Math.abs(h.front - length) < 0.13) met++;
        if (h.back < h.front - 0.002) bad.push(`side ${side}, pylon ${i}: from ${toLocal(eye[0], eye[2]).map(v => v.toFixed(1))} at ${(eye[1] - COURT).toFixed(1)}`);
      }
    });
  }
  assert.ok(rays > 15_000, `${rays}`);
  assert.ok(met > 0.25 * rays, `only ${met} of ${rays} rays met a carving where they aimed`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${rays}`);
});

// The faces are in shade, where the tone of the stone is nearly all there is to tell a carving from its slab.
test('from the arrival each carving has light and dark that stand off the slab beside it', () => {
  const spot = layer.spawn('war-memorial', { aspect: 16 / 9 });
  const y = groundAt(spot.x, spot.z, Infinity, store.heightAt, store.surfacesNear(spot.x, spot.z));
  const c = cameraAt(...toLocal(spot.x, spot.z), y, spot.yaw, 0);
  const colour = mesh.geometry.attributes.color.array, index = mesh.geometry.index.array;
  // the tone met on the way to a point, or null when something else stands in the way
  const toneAt = (x, h, z) => {
    const d = [x - c.x, h - c.y, z - c.z], far = Math.hypot(...d);
    const hit = tree([c.x, c.y, c.z], d.map(v => v / far));
    if (Math.abs(hit.front - far) > 0.3) return null;
    const v = index[3 * hit.frontTri];
    return 0.2126 * colour[3 * v] + 0.7152 * colour[3 * v + 1] + 0.0722 * colour[3 * v + 2];
  };
  const spreads = [];
  for (const side of [1, -1]) {
    PYLONS.forEach((spec, i) => {
      const [a, inner, outer] = spec, run = outer - inner, length = Math.hypot(0.25, run);
      // a point s along the face and p out of it
      const at = (along, h, out) => {
        const [x, z] = toWorld(a + 0.25 + (0.25 * along + run * out) / length, side * (inner + (run * along - 0.25 * out) / length));
        return toneAt(x, COURT + h, z);
      };
      for (const centre of i === 0 ? [0.528, 1.092] : [0.55]) {
        const figure = [], slab = [];
        for (let h = 1.2; h < 2.9; h += 0.04) {
          for (let off = -0.21; off <= 0.21; off += 0.015) figure.push(at(centre + off, h, 0.09));
          slab.push(at(0.1, h, 0), at(run - 0.12, h, 0));
        }
        const seen = figure.filter(v => v !== null).sort((p, q) => p - q), beside = slab.filter(v => v !== null);
        if (seen.length < 200 || beside.length < 20) continue;
        const stone = beside.reduce((sum, v) => sum + v, 0) / beside.length;
        spreads.push((seen[Math.floor(seen.length * 0.95)] - seen[Math.floor(seen.length * 0.05)]) / stone);
      }
    });
  }
  assert.ok(spreads.length >= 8, `${spreads.length} figures in sight`);
  assert.ok(Math.min(...spreads) > 0.4, `the flattest: ${spreads.map(v => v.toFixed(2))}`);
});

test('the ground comes through no paving, deck or step, and the feet are on what is drawn there', () => {
  const STEP = 0.08;
  const half = a => (a < -7 ? 8.15 + (0.85 * (a + 11.95)) / 4.95 : 9);
  // [a from, a to, the sides at a]: the paving before the door, both landings and ramps, the terrace, the court, the
  // apron and the steps at the ends
  const regions = [
    [-11.9, -0.05, a => [[-half(a) + 0.02, half(a) - 0.02]]],
    [-6.98, -4.02, () => [[9.01, 12.83], [-11.83, -9.01]]],
    [-10.18, -7.02, () => [[9.02, 12.8], [-11.8, -9.02]]],
    [0.4, 5.1, () => [[-6.2, 6.2]]],
    [6.2, 20, () => [[-6.8, 6.8]]],
    [20.05, 23, () => [[-16.9, 16.9]]],
    [23, 32.8, () => [[-16.4, 16.4]]],
  ];
  let area = 0, off = 0, looked = 0; const where = [];
  const worst = [];
  for (const [a0, a1, sides] of regions) {
    for (let a = a0; a < a1; a += STEP) {
      for (const [b0, b1] of sides(a)) {
        for (let b = b0; b < b1; b += STEP) {
          const [x, z] = toWorld(a, b), ground = store.heightAt(x, z), drawn = drawnUnder(x, 20, z);
          looked++;
          if (drawn > -Infinity && drawn < ground - 0.001) {
            area += STEP * STEP;
            worst.push([ground - drawn, `${a.toFixed(2)}, ${b.toFixed(2)}: ${(ground - drawn).toFixed(3)}`]);
          }
          // on the paving before the door and the landings, where nothing stands on it
          if (a < -4.02 && drawn > -Infinity && drawn < FORECOURT + 0.25 && Math.abs(walked(a, b, FORECOURT) - drawn) > 0.03) { off++; where.push(`${a.toFixed(2)}, ${b.toFixed(2)}: drawn ${drawn.toFixed(3)}, feet ${walked(a, b, FORECOURT).toFixed(3)}`); }
        }
      }
    }
  }
  assert.ok(looked > 100_000, `${looked}`);
  worst.sort((p, q) => q[0] - p[0]);
  assert.deepEqual(worst.slice(0, 5).map(w => w[1]), [], `${area.toFixed(2)} m2 of ground showing`);
  assert.deepEqual(where.slice(0, 6), [], `${off} places where the feet are not on the paving`);
});

test('the planting along the foot of the front wall ends where the wall does', () => {
  for (const s of [1, -1]) {
    for (let b = 8.2; b < 9; b += 0.1) {
      const [x, z] = toWorld(-12.9, s * b);
      assert.ok(drawnUnder(x, 20, z) < store.heightAt(x, z), `past the end of the wall at b ${(s * b).toFixed(1)}`);
    }
  }
});
