import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readPack } from '../../src/shared/binpack.js';
import { makeStore } from '../../src/world/store.js';
import { decodeRoads, roadSurface } from '../../src/shared/road.js';
import { resolveCircle, segmentHit } from '../../src/shared/collide.js';
import { stepPlayer, MOVE } from '../../src/shared/move.js';
import { cameraPose } from '../../src/player/camera.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import bridge, { toWorld, toLocal, archAt, WINDOWS, PIERS, Y0 } from '../../src/landmarks/torgersen-bridge.js';
import { landmarkDress } from '../../src/realistic/dress.js';
import style from '../../src/styles/realistic.js';
import classic from '../../src/styles/classic.js';
import { fixture } from './landmark-ground.js';
import { watertight } from './watertight.js';

const data = fileURLToPath(new URL('../../public/data/', import.meta.url));
const toBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

let store, layer, tile, mesh, env, roads;
before(() => {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  store = makeStore(manifest, readPack(toBuffer(readFileSync(`${data}far.bin`))));
  layer = landmarksLayer({ heightAt: store.heightAt, onError: (m, e) => { throw e; } });
  // the ground and roads of the two tiles the bridge stands in, and no building but the bridge
  for (const [key, tx] of [['0_-1', 0], ['1_-1', 1]]) {
    const json = JSON.parse(readFileSync(`${data}t/${key}.json`, 'utf8'));
    const heights = new Int16Array(toBuffer(readFileSync(`${data}t/${key}.h.bin`)));
    const t = { key, tx, tz: -1, heights, json, walls: [], records: [], ready: true };
    store.addTile(key, t);
    if (tx === 0) {
      t.records = fixture('r19275724', store.heightAt);
      layer.prepare(t);
      tile = t;
      roads = roadSurface(decodeRoads(json.r, 0, -1));
    }
  }
  const group = layer.build(tile);
  group.updateMatrixWorld(true);
  group.traverse(o => { if (o.isMesh) mesh = o; });
  mesh.material.side = THREE.DoubleSide;
  env = {
    heightAt: store.heightAt,
    resolve: (x, z, r) => resolveCircle(x, z, r, store.wallsNear(x, z)),
    inside: store.inside,
    surfaces: store.surfacesNear,
    worldBounds: store.worldBounds,
  };
});

const dressed = (level, heightAt = store.heightAt) => bridge.build({ THREE, palette: classic.palette, heightAt, material: new THREE.MeshBasicMaterial(), dress: landmarkDress(style, level, new THREE.MeshBasicMaterial()) }).geometry;
const triangles = g => g.index.count / 3;
const hits = (from, to) => {
  const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a), far = d.length();
  return new THREE.Raycaster(a, d.normalize(), 0, far).intersectObject(mesh);
};
const at = (u, v, y) => { const [x, z] = toWorld(u, v); return [x, y, z]; };

test('one mesh within budget at both levels, the same bytes twice', () => {
  const [info] = layer.list().filter(i => i.id === 'torgersen-bridge');
  assert.deepEqual([info.present, info.drawCalls], [true, 1]);
  assert.ok(info.triangles > 2000 && info.triangles <= 10_000, `${info.triangles} triangles in Classic`);
  for (const [level, most] of [[0, 10_000], [1, 16_000]]) { // Smooth, then Detailed
    // another height function of the same ground builds it afresh
    const a = dressed(level), b = dressed(level, (x, z) => store.heightAt(x, z));
    assert.notEqual(a, b);
    assert.ok(triangles(a) <= most, `${triangles(a)} triangles at detail ${level}`);
    assert.deepEqual(a.attributes.position.array, b.attributes.position.array);
    for (const name of ['position', 'normal', 'color', 'aFac', 'aMat']) assert.ok(a.attributes[name].array.every(Number.isFinite), name);
  }
});

test('it is built once and kept: a tile loaded again gets the same geometry', () => {
  const dress = landmarkDress(style, 1, new THREE.MeshBasicMaterial());
  const of = () => bridge.build({ THREE, palette: classic.palette, heightAt: store.heightAt, material: new THREE.MeshBasicMaterial(), dress }).geometry;
  assert.equal(of(), of());
});

test('nothing is lower than 5.0 m over a carriageway, and no pier is within 0.5 m of one', () => {
  let asked = 0;
  for (let u = 19; u <= 62; u += 0.5) {
    for (let v = -9; v <= 9; v += 0.5) {
      const [x, z] = toWorld(u, v), road = roads.at(x, z);
      if (!road || (road.kind !== 'road' && road.kind !== 'junction')) continue;
      asked++;
      assert.deepEqual(hits([x, road.h + 0.05, z], [x, road.h + 5, z]), [], `something low over the road at u ${u}, v ${v}`);
      for (const p of PIERS) assert.ok(Math.hypot(Math.max(0, Math.abs(u - p.u) - p.half), Math.max(0, Math.abs(v - p.v) - p.half)) >= 0.5, `a pier by the road at u ${u}, v ${v}`);
    }
  }
  assert.ok(asked > 400, `${asked} points of road under the span`);
});

// Walk from (u, v) toward (u1, v1); true when it gets within 1 m.
function reaches([u, v], [u1, v1]) {
  const [x, z] = toWorld(u, v), [x1, z1] = toWorld(u1, v1);
  const yaw = Math.atan2(x1 - x, -(z1 - z));
  let s = { x, y: env.heightAt(x, z), z, yaw, vx: 0, vz: 0, phase: 0 };
  for (let i = 0; i < 60 * 40; i++) {
    s = stepPlayer(s, { moveX: 0, moveZ: 1, run: false }, yaw, 1 / 60, env);
    if (Math.hypot(s.x - x1, s.z - z1) < 1) return true;
  }
  return false;
}

test('each mapped walk under the span can be walked from end to end', () => {
  for (const [from, to] of [[[21.2, 20], [21.1, -30]], [[60.4, -12], [60.5, 12]], [[19.5, -0.8], [61, -0.6]]]) {
    assert.ok(reaches(from, to), `from ${from}`);
    assert.ok(reaches(to, from), `from ${to}`);
  }
});

test('a pavilion stops a walker', () => {
  assert.ok(!reaches([10, -20], [10, 0]));
  assert.ok(!reaches([72, 18], [72, 0]));
});

test('a car of the pickup size passes on each carriageway', () => {
  for (const u of [32, 49]) {
    for (let v = -13; v <= 13; v += 0.5) {
      const [x, z] = toWorld(u, v), [px, pz] = resolveCircle(x, z, 1.3, store.wallsNear(x, z));
      assert.ok(Math.hypot(px - x, pz - z) < 1e-6, `stopped at u ${u}, v ${v}`);
    }
  }
});

test('eleven windows a face', () => {
  assert.equal(WINDOWS.length, 11);
  for (const v of [-30, 30]) {
    const panes = [];
    let open = false;
    for (let u = 19.5; u < 61.5; u += 0.04) {
      const [hit] = hits(at(u, v, Y0 + 11), at(u, -v, Y0 + 11));
      const c = hit && mesh.geometry.attributes.color, glass = new THREE.Color(classic.palette.glass);
      const is = !!hit && Math.abs(c.getX(hit.face.a) - glass.r) < 1e-4 && Math.abs(c.getZ(hit.face.a) - glass.b) < 1e-4;
      // the lights of one window are a bar apart, the windows themselves well over a metre
      if (is && (!open || u - panes.at(-1)[1] > 0.5)) panes.push([u, u]);
      if (is) panes.at(-1)[1] = u;
      open ||= is;
    }
    assert.deepEqual(panes.map(([a, b]) => Math.round(((a + b) / 2) * 10) / 10), WINDOWS.map(u => Math.round(u * 10) / 10), `face at v ${v}`);
  }
});

// Where the third-person camera goes for a player standing at (x, z).
function camera(x, z, yaw, pitch) {
  return cameraPose({}, { x, y: store.heightAt(x, z), z }, { yaw, pitch }, {
    heightAt: store.heightAt, ceilingAt: (a, b) => store.ceilingAt(a, b),
    hit: (ax, az, bx, bz) => segmentHit(ax, az, bx, bz, store.boomWallsNear(ax, az)),
    clear: (cx, cz, r) => resolveCircle(cx, cz, r, store.boomWallsNear(cx, cz)),
  });
}
const free = (x, z) => {
  const [px, pz] = resolveCircle(x, z, MOVE.RADIUS, store.wallsNear(x, z));
  return Math.hypot(px - x, pz - z) < 1e-6;
};

// The eight buttresses: the one along u, the face they stand on and the way out of it.
const BUTTRESSES = [5.9, 12.5, 68.5, 75.1].flatMap(u => [{ u, face: -8.75, way: -1 }, { u, face: 8.2, way: 1 }]);

// Walk straight from (u, v) toward (u1, v1) until it stops: where, and how far the body's centre then is short of the
// first stone drawn on that line (less than the radius, or below nothing, and the body is in the stone).
function stops([u, v], [u1, v1]) {
  const [x, z] = toWorld(u, v), [x1, z1] = toWorld(u1, v1), yaw = Math.atan2(x1 - x, -(z1 - z));
  let s = { x, y: env.heightAt(x, z), z, yaw, vx: 0, vz: 0, phase: 0 };
  for (let i = 0; i < 180; i++) s = stepPlayer(s, { moveX: 0, moveZ: 1, run: false }, yaw, 1 / 60, env);
  const dx = Math.sin(yaw), dz = -Math.cos(yaw), gone = (s.x - x) * dx + (s.z - z) * dz;
  let room = Infinity;
  for (const h of [0.3, 1, 1.7]) {
    for (const off of [-0.2, 0, 0.2]) {
      const from = [x - dz * off, s.y + h, z + dx * off];
      const [hit] = hits(from, [from[0] + dx * 6, from[1], from[2] + dz * 6]);
      if (hit) room = Math.min(room, hit.distance - gone);
    }
  }
  return { at: toLocal(s.x, s.z), room };
}

test('every buttress is solid to a walker where it is drawn', () => {
  for (const { u, face, way } of BUTTRESSES) {
    const front = stops([u, face + way * 2.5], [u, face]);
    assert.ok(front.room > MOVE.RADIUS - 0.03, `into the front at u ${u}, v ${face}: ${front.room} m short of the stone`);
    for (const from of [-1.7, 1.7]) { // along the face, into each flank
      const flank = stops([u + from, face + way * 0.45], [u, face + way * 0.45]);
      assert.ok(Math.abs(flank.at[0] - u) > 0.6 + MOVE.RADIUS - 0.03, `along the face at v ${face} from u ${u + from}: reached u ${flank.at[0]}`);
    }
  }
});

test('the camera is never inside a buttress', () => {
  for (const { u, face, way } of BUTTRESSES) {
    for (const du of [-2.5, -1.1, 0, 1.1, 2.5]) {
      for (const out of [0.4, 1.1, 2.5]) {
        const [x, z] = toWorld(u + du, face + way * out);
        if (!free(x, z)) continue;
        for (let yaw = 0; yaw < 16; yaw++) {
          for (const pitch of [-0.6, -0.1]) {
            const c = camera(x, z, (yaw * Math.PI) / 8, pitch), [cu, cv] = toLocal(c.x, c.z), depth = (cv - face) * way;
            assert.ok(!(Math.abs(cu - u) < 0.75 && depth > -0.1 && depth < 0.8 && c.y - Y0 < 12), `camera in the buttress at u ${u}, v ${face}: from u ${u + du}, ${out} out, yaw ${yaw}`);
          }
        }
      }
    }
  }
});

// Under the span, main arch or low cross arch alike: nothing drawn between the ground under the camera and a little
// over it, so the camera is below the arch and not in the stone above.
function underTheStone(u, v) {
  const [x, z] = toWorld(u, v);
  if (!free(x, z)) return 0;
  let asked = 0;
  for (let yaw = 0; yaw < 12; yaw++) {
    for (const pitch of [-1.2, -0.8, -0.4]) {
      const c = camera(x, z, (yaw * Math.PI) / 6, pitch), [cu, cv] = toLocal(c.x, c.z);
      if (!(cu > 19 && cu < 62 && cv > -8.45 && cv < 7.85)) continue;
      asked++;
      const low = store.heightAt(c.x, c.z) + 0.05;
      const [hit] = hits([c.x, low, c.z], [c.x, c.y + 0.15, c.z]);
      assert.ok(!hit, `camera at h ${(c.y - Y0).toFixed(2)}, u ${cu.toFixed(2)}, v ${cv.toFixed(2)}, stone from ${hit && (hit.point.y - Y0).toFixed(2)}: player u ${u}, v ${v}, yaw ${yaw * 30}, pitch ${pitch}`);
    }
  }
  return asked;
}

test('the camera stays below the arch on both carriageways and both walks', () => {
  let asked = 0;
  for (const u of [21, 24, 32, 49, 57, 60.4]) for (const v of [-6, -3, 0, 3, 6]) asked += underTheStone(u, v);
  assert.ok(asked > 500, `${asked} poses`);
});

test('the camera is never in the stone of the low arches between the piers', () => {
  let asked = 0;
  for (const c of [24, 57]) {
    for (const du of [-3, -2, -1.2, 0, 1.2, 2, 3]) {
      for (const v of [-10, -8.5, -6, -5, -3, 0, 3, 5, 6, 8.5, 10]) asked += underTheStone(c + du, v);
    }
  }
  assert.ok(asked > 1500, `${asked} poses`);
});

// The pale upright at each end of the span stands further out than the pavilion beside it, from the spring of the arch
// up: stone over open ground, which no wall can stand for.
test('the camera is never in the uprights at the ends of the span', () => {
  let asked = 0;
  for (const u of [19, 62]) {
    for (const [face, way] of [[-8.45, -1], [7.85, 1]]) {
      for (let du = -3.5; du <= 3.5; du += 0.7) {
        for (const out of [-1.5, 0, 1, 2, 3.5]) {
          const [x, z] = toWorld(u + du, face + way * out);
          if (!free(x, z) || (du * (u === 19 ? 1 : -1) < 0.35 && out <= 0)) continue; // not inside the pavilion
          for (let yaw = 0; yaw < 12; yaw++) {
            for (const pitch of [-1.2, -0.8, -0.4]) {
              const c = camera(x, z, (yaw * Math.PI) / 6, pitch), [cu, cv] = toLocal(c.x, c.z), depth = (cv - face) * way;
              asked++;
              assert.ok(!(Math.abs(cu - u) < 0.5 && depth > 0.05 && depth < 0.6 && c.y > Y0 + archAt(u) - 0.1),
                `camera at h ${(c.y - Y0).toFixed(2)}, u ${cu.toFixed(2)}, v ${cv.toFixed(2)}: player u ${u + du}, v ${face + way * out}, yaw ${yaw * 30}, pitch ${pitch}`);
            }
          }
        }
      }
    }
  }
  assert.ok(asked > 2000, `${asked} poses`);
});

test('the arrival is clear, off the road, and looks at the span', () => {
  const s = layer.spawn('torgersen-bridge');
  const [u, v] = toLocal(s.x, s.z), road = roads.at(s.x, s.z);
  assert.ok(!road || road.kind === 'walk' || road.kind === 'skirt', road?.kind);
  const [x, z] = resolveCircle(s.x, s.z, MOVE.RADIUS, store.wallsNear(s.x, s.z));
  assert.ok(Math.hypot(x - s.x, z - s.z) < 1e-6 && v < -40 && Math.abs(u - 40.5) < 5);
  const [tu, tv] = toLocal(s.x + Math.sin(s.yaw) * 20, s.z - Math.cos(s.yaw) * 20);
  assert.ok(Math.abs(tu - u) < 0.1 && tv > v + 19, 'faces the span');
});

test('nothing inside it can be seen', () => {
  const { leaks, rays } = watertight(mesh.geometry, { heightAt: store.heightAt });
  assert.ok(rays > 20_000);
  assert.deepEqual(leaks.slice(0, 8), [], `${leaks.length} leaks`);
});
