// The moving cars to look at: their sizes, their triangles, their colours, and that they are one batch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildTrafficMesh, trafficShape, levelAt, SHAPES, SIZES } from '../../src/world/traffic-mesh.js';
import { MAT } from '../../src/world/vehicle-mesh.js';
import { palette } from '../../src/world/look.js';
import { avatarMaterial } from '../../src/realistic/light.js';

const limit = (kind, level) => (level === 0 ? (kind === 'bus' ? 1500 : 1200) : level === 1 ? 400 : 100);
const key = (c) => c.map((x) => x.toFixed(4)).join();
const all = () => SHAPES.flatMap((kind) => [0, 1, 2].map((level) => [kind, level, trafficShape(kind, level, palette)]));
const car = (over) => ({ on: true, shape: 'sedan', colour: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, braking: false, fade: 1, rolled: 0, ...over });

test('five shapes and the bus are within their sizes, on their wheels and fill them', () => {
  assert.deepEqual(SHAPES, ['small', 'pickup', 'sedan', 'van', 'delivery', 'bus']);
  assert.deepEqual([SIZES.small.length, SIZES.pickup.length, SIZES.bus.length], [4.2, 5.3, 12.2]);
  for (const [kind, level, g] of all()) {
    const { length, width, height } = SIZES[kind];
    g.computeBoundingBox();
    const { min, max } = g.boundingBox, at = `${kind} ${level}`;
    assert.ok(Math.abs(min.y) < 0.005, `${at}: stands at ${min.y}`);
    assert.ok(max.y <= height + 0.001 && max.y > height - 0.1, `${at}: ${max.y} high`);
    assert.ok(max.z <= length / 2 + 0.001 && min.z >= -length / 2 - 0.001, `${at}: z ${min.z} to ${max.z}`);
    assert.ok(max.z - min.z > length - 0.05, `${at}: ${max.z - min.z} long`);
    assert.ok(max.x <= width / 2 + 0.001 && min.x >= -width / 2 - 0.001, `${at}: x ${min.x} to ${max.x}`);
    assert.ok(max.x - min.x > width - 0.2, `${at}: ${max.x - min.x} wide`);
  }
});

test('each level is within its triangle limit', () => {
  for (const [kind, level, g] of all()) {
    const tris = g.attributes.position.count / 3;
    assert.ok(tris <= limit(kind, level) && tris > 40, `${kind} ${level}: ${tris}`);
    assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite));
  }
});

test('every colour is from the style, and the batch colour reaches body panels only', () => {
  const roles = new Set(Object.values(palette).filter((v) => typeof v === 'string').map((v) => key(new THREE.Color(v).toArray())));
  roles.add(key([1, 1, 1])); // the paint, which the batch colour supplies
  for (const [kind, level, g] of all()) {
    const { color, aMat, aTint, aMove } = g.attributes;
    let tinted = 0;
    for (let i = 0; i < color.count; i++) {
      assert.ok(roles.has(key([color.getX(i), color.getY(i), color.getZ(i)])), `${kind} ${level}: no role`);
      if (!aTint.getX(i)) continue;
      tinted++;
      assert.equal(aMat.getX(i), MAT.PAINT, 'glass, lamps and trim take no paint');
      assert.equal(aMove.getW(i), 0, 'nor wheels');
    }
    assert.ok(kind === 'bus' ? tinted === 0 : tinted > color.count / 8, `${kind} ${level}: ${tinted} tinted`);
  }
});

test('no part reads as a plate: no light patch low in the middle of an end', () => {
  for (const [kind, level, g] of all()) {
    const { position, aTint, color } = g.attributes, end = SIZES[kind].length / 2;
    for (let i = 0; i < position.count; i += 3) {
      const mid = [0, 1, 2].reduce((m, k) => [m[0] + position.getX(i + k) / 3, m[1] + position.getY(i + k) / 3, m[2] + position.getZ(i + k) / 3], [0, 0, 0]);
      const xs = [0, 1, 2].map((k) => position.getX(i + k)), zs = [0, 1, 2].map((k) => Math.abs(position.getZ(i + k)));
      // a small flat piece facing fore or aft, narrow, about the middle, at a plate's height, not paint and not dark
      if (Math.min(...zs) < end - 0.05 || Math.abs(mid[0]) > 0.2 || mid[1] > 1.2) continue;
      if (Math.max(...xs) - Math.min(...xs) > 1.2 || aTint.getX(i)) continue;
      assert.ok(color.getX(i) + color.getY(i) + color.getZ(i) < 0.6, `${kind} ${level}: a light patch at ${mid}`);
    }
  }
});

test('the levels change with distance, and not to and fro at an edge', () => {
  assert.deepEqual([levelAt(10, 2), levelAt(60, 0), levelAt(150, 0)], [0, 1, 2]);
  assert.deepEqual([levelAt(40.9, 0), levelAt(41.1, 0), levelAt(39.1, 1), levelAt(38.9, 1)], [0, 1, 1, 0]);
  assert.deepEqual([levelAt(120.9, 1), levelAt(121.1, 1), levelAt(119.1, 2), levelAt(118.9, 2)], [1, 2, 2, 1]);
});

test('25 cars are one batch, and their shade one more call', () => {
  const t = buildTrafficMesh(palette, undefined, 25);
  const meshes = [];
  t.object.traverse((o) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 2);
  const [batch, shade] = meshes;
  assert.ok(batch.isBatchedMesh && shade.isInstancedMesh);
  for (let i = 0; i < 25; i++) t.set(i, car({ shape: i % 6, colour: i % 7, x: i * 8, z: -i }));
  assert.ok([...Array(25).keys()].every((i) => batch.getVisibleAt(i)));
  t.hide(3);
  assert.equal(batch.getVisibleAt(3), false);
  t.set(3, car({ on: false }));
  assert.equal(batch.getVisibleAt(3), false);
  const colour = new THREE.Color();
  batch.getColorAt(1, colour);
  assert.equal(key(colour.toArray()), key(new THREE.Color(palette.trafficPaint[1]).toArray()));
  batch.getColorAt(5, colour); // a bus keeps its own colours
  assert.deepEqual(colour.toArray(), [1, 1, 1]);
  t.dispose();
});

test('the delivery van has its windscreen high up, over a face in its own paint, and is never black', () => {
  for (const level of [0, 1]) {
    const g = trafficShape('delivery', level, palette);
    const meets = (y) => cast(g, [0.3, y, 6], [0, 0, -1]).mat;
    assert.equal(meets(1.55), MAT.PAINT, `${level}: under the windscreen`);
    assert.equal(meets(2.1), MAT.GLASS, `${level}: the windscreen`);
    assert.equal(meets(2.53), MAT.PAINT, `${level}: the lip over it`);
  }
  const t = buildTrafficMesh(palette, undefined, 1), colour = new THREE.Color();
  t.set(0, car({ shape: 'delivery', colour: 2 }));
  t.object.children[0].getColorAt(0, colour);
  assert.equal(key(colour.toArray()), key(new THREE.Color(palette.trafficPaint[1]).toArray()));
  t.dispose();
});

test('fade, the distance rolled and braking are in the texture the shader reads', () => {
  const t = buildTrafficMesh(palette, avatarMaterial, 4);
  const batch = t.object.children[0], state = batch.material.uniforms.uState.value;
  t.set(2, car({ fade: 0.5, rolled: 100, braking: true }));
  const d = state.image.data;
  assert.equal(d[8], 0.5);
  assert.ok(Math.abs(d[9] - (100 % (2 * Math.PI * SIZES.sedan.wheel))) < 1e-4);
  assert.equal(d[10], 1);
  assert.match(batch.material.vertexShader, /batching_pars_vertex[\s\S]*batching_vertex/);
  assert.match(batch.material.fragmentShader, /rlFinish/);
  t.dispose();
});

// What a ray meets first in one shape: [right, up, forward] to start from, and the way it goes in the same frame.
function cast(geometry, from, way) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const hit = new THREE.Raycaster(new THREE.Vector3(from[0], from[1], -from[2]), new THREE.Vector3(way[0], way[1], -way[2]).normalize()).intersectObject(mesh)[0];
  return hit && { f: -hit.point.z, y: hit.point.y, mat: geometry.attributes.aMat.getX(hit.face.a) };
}

test('the brake strip over the back window is seen from behind and above', () => {
  for (const kind of SHAPES.filter((k) => k !== 'bus')) {
    const g = trafficShape(kind, 0, palette), { position: p, aMat } = g.attributes;
    let rays = 0;
    for (let i = 0; i < p.count; i += 3) {
      const corners = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
      if (aMat.getX(i) !== MAT.TAIL || corners.some((c) => Math.abs(c.x) > 0.2)) continue;
      for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) {
        const at = [0, 1, 2].reduce((v, k) => v.addScaledVector(corners[k], w[k]), new THREE.Vector3());
        for (const deg of [0, 10, 20]) {
          const s = Math.sin((deg * Math.PI) / 180), c = Math.cos((deg * Math.PI) / 180);
          const hit = cast(g, [at.x, at.y + 30 * s, -at.z - 30 * c], [0, -s, c]);
          assert.equal(hit?.mat, MAT.TAIL, `${kind}: hidden from ${deg} degrees up`);
          rays++;
        }
      }
    }
    assert.ok(rays > 0, `${kind}: no strip`);
  }
});

test('the pickup has no slit under its back window', () => {
  for (const level of [0, 1]) {
    const g = trafficShape('pickup', level, palette);
    for (const y of [1.155, 1.165, 1.172, 1.19]) {
      const hit = cast(g, [0.05, y, -8], [0, 0, 1]);
      assert.ok(Math.abs(hit.f + 0.66) < 0.05, `level ${level}: at ${y} high the ray goes on to ${hit.f}`);
    }
  }
});

test('the middle level keeps every post of the bus and the pickup', () => {
  for (const level of [0, 1]) {
    const bus = trafficShape('bus', level, palette);
    for (const f of [4.55, 3.2, 1.85, 0.5, -0.85, -2.2, -3.55, -4.8]) {
      assert.equal(cast(bus, [-8, 1.9, f], [1, 0, 0]).mat, MAT.PAINT, `bus ${level}: no post at ${f}`);
      assert.equal(cast(bus, [-8, 1.9, f - 0.6], [1, 0, 0]).mat, MAT.GLASS, `bus ${level}: no window after ${f}`);
    }
    for (const side of [-8, 8]) assert.equal(cast(trafficShape('pickup', level, palette), [side, 1.5, 0], [-side, 0, 0]).mat, MAT.PAINT, `pickup ${level}: no post`);
  }
});

test('the box on the bus roof is closed and stands on the roof at every level', () => {
  for (const level of [0, 1, 2]) {
    const g = trafficShape('bus', level, palette);
    const sides = [2.97, 3.08, 3.15].flatMap((y) => [[[8, y, -0.5], [-1, 0, 0]], [[-8, y, -0.5], [1, 0, 0]]]);
    const ends = [3.08, 3.15].flatMap((y) => [[[0, y, 9], [0, 0, -1]], [[0, y, -9], [0, 0, 1]]]); // lower, the crown hides it
    for (const [from, way] of [...sides, ...ends]) {
      const hit = cast(g, from, way);
      assert.ok(hit && hit.f <= 1.201 && hit.f >= -2.201, `level ${level}: sky from ${from}`);
    }
    assert.ok(cast(g, [0, 9, -0.5], [0, -1, 0]).y > 3.19, `level ${level}: no top`);
  }
});

test('the level drawn follows the camera', () => {
  const t = buildTrafficMesh(palette, undefined, 2), batch = t.object.children[0];
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 2000);
  t.set(0, car());
  const drawn = (z) => {
    camera.position.set(0, 2, z);
    camera.updateMatrixWorld();
    batch.onBeforeRender({}, null, camera, batch.geometry, batch.material);
    return batch.getGeometryRangeAt(batch.getGeometryIdAt(0)).vertexCount;
  };
  const count = (level) => trafficShape('sedan', level, palette).attributes.position.count;
  assert.deepEqual([drawn(10), drawn(60), drawn(150), drawn(10)], [count(0), count(1), count(2), count(0)]);
  t.dispose();
});

test('a car faces the way it is going, with its shade under it', () => {
  const t = buildTrafficMesh(palette, undefined, 1), [batch, shade] = t.object.children;
  const m = new THREE.Matrix4(), at = new THREE.Vector3(5, 2, -7);
  for (const yaw of [0, 0.7, Math.PI / 2, -2]) {
    t.set(0, car({ x: at.x, y: at.y, z: at.z, yaw }));
    batch.getMatrixAt(0, m);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(m).sub(at);
    assert.ok(ahead.distanceTo(new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw))) < 1e-5, `yaw ${yaw}: faces ${ahead.toArray()}`);
    shade.getMatrixAt(0, m);
    const under = new THREE.Vector3().setFromMatrixPosition(m), size = new THREE.Vector3().setFromMatrixScale(m);
    assert.ok(Math.hypot(under.x - at.x, under.z - at.z) < 1e-5 && under.y > at.y && under.y < at.y + 0.1);
    assert.ok(Math.abs(size.x - SIZES.sedan.width) < 1e-5 && Math.abs(size.z - SIZES.sedan.length) < 1e-5);
  }
  t.dispose();
});

test('in both looks the shader paints by aTint, rolls the wheels, fades dot by dot and lights the brakes', () => {
  for (const make of [undefined, avatarMaterial]) {
    const t = buildTrafficMesh(palette, make, 1), { vertexShader, fragmentShader, uniforms } = t.object.children[0].material;
    assert.match(vertexShader, /getBatchingColor\(float\(car\)\)\.rgb, aTint\)/);
    assert.match(vertexShader, /float a = -state\.y \/ aMove\.y,[\s\S]*p = aMove\.xyz \+ roll \* \(p - aMove\.xyz\);/);
    assert.match(fragmentShader, /void main\(\) \{\s*dither\(\);/);
    assert.match(fragmentShader, /mat == 5\) col = vState\.y > 0\.5 \? uBrake/);
    assert.equal(uniforms.uBrake.value.getHexString(), new THREE.Color(palette.lampBrake).getHexString());
    t.dispose();
  }
});

// The depth buffer steps about 6 mm at 120 m, so a piece laid 6 mm proud of another flickers there.
test('at the middle level, what is laid on a surface stands well clear of it', () => {
  const clear = (g, from, way, what) => {
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const [a, b] = new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...way)).intersectObject(mesh);
    assert.ok(b.distance - a.distance > 0.015, `${what}: ${((b.distance - a.distance) * 1000).toFixed(0)} mm`);
  };
  for (const kind of SHAPES) {
    const g = trafficShape(kind, 1, palette), { position: p, aMat, color } = g.attributes;
    const rim = new THREE.Color(palette.rim);
    let ends = 0, rims = 0;
    for (let i = 0; i < p.count; i += 3) {
      const corners = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
      const mid = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3);
      if (aMat.getX(i) === MAT.TAIL || aMat.getX(i) === MAT.LAMP) { // from z, the way a lamp faces
        const dir = Math.sign(mid.z);
        clear(g, [mid.x, mid.y, mid.z + dir], [0, 0, -dir], `${kind}: a lamp`);
        ends++;
      } else if (Math.abs(color.getX(i) - rim.r) + Math.abs(color.getZ(i) - rim.b) < 1e-4) {
        const dir = Math.sign(mid.x);
        clear(g, [mid.x + dir, mid.y, mid.z], [-dir, 0, 0], `${kind}: a rim`);
        rims++;
      }
    }
    assert.ok(ends > 0 && rims > 0, `${kind}: ${ends} lamps, ${rims} rims`);
  }
  const bus = trafficShape('bus', 1, palette);
  clear(bus, [8, 1.5, -5.3], [-1, 0, 0], 'the glass of a bus door');
  clear(bus, [-8, 1.9, -4.55], [1, 0, 0], 'a post of the bus');
});
