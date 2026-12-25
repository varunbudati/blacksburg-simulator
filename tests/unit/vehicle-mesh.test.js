import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildVehicle, cabinPoints, MAT } from '../../src/world/vehicle-mesh.js';
import { CARS, DRIVE } from '../../src/shared/drive.js';
import { CHECKED } from '../../src/vehicles.js';
import { createCrowd, PEOPLE } from '../../src/shared/crowd.js';
import { palette } from '../../src/world/look.js';
import { avatarMaterial } from '../../src/realistic/light.js';
import { handCar } from './hand-drive.js';

const KINDS = ['pickup', 'small'];
const meshOf = (v) => v.object.children[0];
// every vertex with what it is made of
function* vertices(v) {
  const { position, color, aMat, aMove, normal } = meshOf(v).geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    yield {
      x: position.getX(i), y: position.getY(i), z: position.getZ(i), mat: aMat.getX(i), part: aMove.getW(i),
      colour: [color.getX(i), color.getY(i), color.getZ(i)], n: [normal.getX(i), normal.getY(i), normal.getZ(i)],
    };
  }
}
const key = (c) => c.map((x) => x.toFixed(4)).join();

test('each car is one mesh and under 9,000 triangles', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette);
    let meshes = 0;
    v.object.traverse((o) => { if (o.isMesh) meshes++; });
    assert.equal(meshes, 1, 'one draw call, wheels included');
    const tris = meshOf(v).geometry.attributes.position.count / 3;
    assert.ok(tris > 1500 && tris < 9000, `${kind}: ${tris} triangles`);
  }
});

test('each car is within its stated size, stands on its tyres and fills that size', () => {
  for (const kind of KINDS) {
    const { length, width, height } = CARS[kind];
    const box = new THREE.Box3(), p = new THREE.Vector3();
    for (const v of vertices(buildVehicle(kind, palette))) if (v.mat !== MAT.SHADE) box.expandByPoint(p.set(v.x, v.y, v.z));
    const size = box.getSize(new THREE.Vector3());
    assert.ok(box.max.x <= width / 2 + 1e-3 && box.min.x >= -width / 2 - 1e-3, `${kind}: x ${box.min.x} to ${box.max.x}`);
    assert.ok(box.max.z <= length / 2 + 1e-3 && box.min.z >= -length / 2 - 1e-3, `${kind}: z ${box.min.z} to ${box.max.z}`);
    assert.ok(box.max.y <= height + 1e-3 && box.min.y >= -1e-3, `${kind}: y ${box.min.y} to ${box.max.y}`);
    assert.ok(box.min.y < 0.01, 'the tyres reach the ground');
    assert.ok(size.x > width - 0.05 && size.y > height - 0.03 && size.z > length - 0.05, `${kind}: ${size.toArray()}`);
  }
});

test('normals are unit and no number is broken', () => {
  for (const kind of KINDS) {
    for (const v of vertices(buildVehicle(kind, palette))) {
      assert.ok([v.x, v.y, v.z, ...v.n].every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(...v.n) - 1) < 1e-4);
    }
  }
});

test('every colour is a role of the style, and the paint is neither orange nor maroon', () => {
  const roles = new Set(Object.values(palette).filter((v) => typeof v === 'string').map((v) => key(new THREE.Color(v).toArray())));
  for (const kind of KINDS) {
    const used = new Set([...vertices(buildVehicle(kind, palette))].map((v) => key(v.colour)));
    for (const c of used) assert.ok(roles.has(c), `${kind}: ${c} is no role`);
    assert.ok(used.has(key(new THREE.Color(palette[`${kind}Paint`]).toArray())), 'wears its own paint');
    const hsl = new THREE.Color(palette[`${kind}Paint`]).getHSL({}, THREE.SRGBColorSpace);
    assert.ok(hsl.h > 0.2 && hsl.h < 0.8, `${kind}: hue ${hsl.h}`); // not red, orange or maroon
  }
  // a style with other colours recolours the car
  const other = Object.fromEntries(Object.keys(palette).map((k) => [k, palette.water]));
  for (const v of vertices(buildVehicle('pickup', other))) assert.equal(key(v.colour), key(new THREE.Color(palette.water).toArray()));
});

test('the shade comes first and the glass last, so one call blends both', () => {
  for (const kind of KINDS) {
    const order = [...vertices(buildVehicle(kind, palette))].map((v) => (v.mat === MAT.SHADE ? 0 : v.mat === MAT.GLASS ? 2 : 1));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.ok(order.includes(0) && order.includes(2));
    const m = meshOf(buildVehicle(kind, palette)).material;
    assert.ok(m.transparent && m.forceSinglePass && m.depthWrite);
  }
});

test('the lamps change with braking and reverse', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette), tail = meshOf(v).material.uniforms.uTail.value;
    const seen = (over) => { v.update(handCar(kind, over), 1 / 60); return tail.getHexString(); };
    const hex = (role) => new THREE.Color(palette[role]).getHexString();
    assert.equal(seen({}), hex('lampTail'));
    assert.equal(seen({ braking: true }), hex('lampBrake'));
    assert.equal(seen({ reversing: true }), hex('lampReverse'));
    assert.equal(seen({ reversing: true, braking: true }), hex('lampReverse'));
    assert.equal(seen({}), hex('lampTail'));
    const lamps = [...vertices(v)].filter((p) => p.mat === MAT.TAIL);
    assert.ok(lamps.length && lamps.every((p) => p.z > CARS[kind].length / 2 - 0.2), 'at the back');
    assert.ok(lamps.some((p) => p.x < 0) && lamps.some((p) => p.x > 0), 'two of them');
  }
});

test('update places the car, rolls its wheels by the distance and steers the front ones', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette), wheels = meshOf(v).material.uniforms.uWheels.value;
    v.update(handCar(kind, { x: 3, y: 4, z: -2, yaw: 0.5, pitch: 0.1, roll: -0.05, u: 3, steer: 0.3 }), 0.1);
    assert.deepEqual(v.object.position.toArray(), [3, 4, -2]);
    assert.deepEqual([v.object.rotation.x, v.object.rotation.y, v.object.rotation.z, v.object.rotation.order], [0.1, -0.5, -0.05, 'YXZ']);
    assert.ok(Math.abs(wheels.x - 0.3 / CARS[kind].wheel) < 1e-9, `rolled ${wheels.x}`);
    assert.equal(wheels.y, 0.3);
    assert.ok(wheels.z > 1, 'the steering wheel turns further');
    // the nose goes up with pitch and the right side up with roll
    v.update(handCar(kind, { pitch: 0.1 }), 0);
    v.object.updateMatrixWorld();
    assert.ok(new THREE.Vector3(0, 0, -2).applyMatrix4(v.object.matrixWorld).y > 0.1);
    v.update(handCar(kind, { roll: 0.1 }), 0);
    v.object.updateMatrixWorld();
    assert.ok(new THREE.Vector3(1, 0, 0).applyMatrix4(v.object.matrixWorld).y > 0.05);
    // four wheels, each turning about its own hub: front ones are the ones ahead
    const parts = [...vertices(v)];
    assert.ok(parts.filter((p) => p.part === 2).every((p) => p.z < -CARS[kind].wheelbase / 2 + 0.5));
    assert.ok(parts.filter((p) => p.part === 1).every((p) => p.z > CARS[kind].wheelbase / 2 - 0.5));
  }
});

// What a line from the driver's eye meets first, glass and the painted shade aside: `down` and `right` in degrees.
function sight(v, kind, down, right = 0) {
  const { eye } = CARS[kind];
  const d = (down * Math.PI) / 180, a = (right * Math.PI) / 180;
  const ray = new THREE.Raycaster(new THREE.Vector3(eye.right, eye.up, -eye.forward),
    new THREE.Vector3(Math.sin(a) * Math.cos(d), -Math.sin(d), -Math.cos(a) * Math.cos(d)));
  const aMat = meshOf(v).geometry.attributes.aMat;
  return ray.intersectObject(meshOf(v)).find((h) => aMat.getX(h.face.a) !== MAT.GLASS && aMat.getX(h.face.a) !== MAT.SHADE) ?? null;
}

test('from the driver\'s eye the view ahead is clear and a ray below it meets the hood', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette);
    v.object.updateMatrixWorld();
    for (const down of [-6, -3, 0, 2, 4]) {
      for (const right of [-20, -10, 0, 10, 20]) {
        const hit = sight(v, kind, down, right);
        assert.equal(hit, null, `${kind}: ${down} down, ${right} right meets something at ${hit?.point.toArray()}`);
      }
    }
    const paint = key(new THREE.Color(palette[`${kind}Paint`]).toArray()), colour = meshOf(v).geometry.attributes.color;
    const hood = [7, 8, 9, 10, 11, 12].map((down) => sight(v, kind, down)).find((h) =>
      h && -h.point.z > CARS[kind].eye.forward + 0.9 && key([colour.getX(h.face.a), colour.getY(h.face.a), colour.getZ(h.face.a)]) === paint);
    assert.ok(hood, `${kind}: no hood in view`);
    // the steering wheel stands low in front of the driver
    assert.ok(sight(v, kind, 28), 'something of the dash below');
  }
});

test('a look with its own light gives the car its material, with the sky in its glass', () => {
  for (const kind of KINDS) {
    const m = meshOf(buildVehicle(kind, palette, avatarMaterial)).material;
    assert.ok(m.fragmentShader.includes('rlSky(') && !m.fragmentShader.includes('twoTone'));
    assert.equal(m.fragmentShader.match(/void main/g).length, 1);
    for (const name of ['uWheels', 'uTail', 'uInside', 'uColumn', 'uSunDir']) assert.ok(m.uniforms[name]?.value, name);
    assert.ok(m.transparent && m.forceSinglePass);
  }
});

test('the steering wheel turns in its own plane: its column runs through it, toward the driver', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette), axis = meshOf(v).material.uniforms.uColumn.value;
    const { aMove } = meshOf(v).geometry.attributes;
    const helm = [...vertices(v)].map((p, i) => ({ p, i })).filter(({ p }) => p.part === 3)
      .map(({ p, i }) => new THREE.Vector3(p.x - aMove.getX(i), p.y - aMove.getY(i), p.z - aMove.getZ(i)));
    assert.ok(helm.length > 100, 'there is one');
    const deep = Math.max(...helm.map((p) => Math.abs(p.dot(axis))));
    const wide = Math.max(...helm.map((p) => p.clone().addScaledVector(axis, -p.dot(axis)).length()));
    assert.ok(deep < 0.05 && wide > 0.15, `${kind}: ${deep} along the column, ${wide} across it`);
    assert.ok(axis.z > 0.5 && axis.y > 0, 'back and up, toward the driver');
  }
});

// ---- the driver's seat

const rgb = (role) => key(new THREE.Color(palette[role]).toArray());
const hitColour = (v, h) => {
  const c = meshOf(v).geometry.attributes.color;
  return key([c.getX(h.face.a), c.getY(h.face.a), c.getZ(h.face.a)]);
};
// What the eye meets first on the way to a point of the model.
function toward(v, kind, [r, y, f]) {
  const { eye } = CARS[kind], from = new THREE.Vector3(eye.right, eye.up, -eye.forward);
  const ray = new THREE.Raycaster(from, new THREE.Vector3(r, y, -f).sub(from).normalize());
  const aMat = meshOf(v).geometry.attributes.aMat;
  return ray.intersectObject(meshOf(v)).find((h) => aMat.getX(h.face.a) !== MAT.GLASS && aMat.getX(h.face.a) !== MAT.SHADE) ?? null;
}
const built = (kind) => {
  const v = buildVehicle(kind, palette);
  v.object.updateMatrixWorld();
  return v;
};

// A view 16:9 and level, 58 degrees tall standing and 68 at speed: 15.1 degrees down is where the lower 30% begins at
// the widest of them.
test('dash and wheel keep to the lower part of the view: straight ahead there is only road and bonnet above them', () => {
  for (const kind of KINDS) {
    const v = built(kind);
    for (let down = 0; down <= 14.8; down += 0.2) {
      const hit = sight(v, kind, down);
      assert.ok(!hit || hitColour(v, hit) === rgb(`${kind}Paint`), `${kind}: ${down.toFixed(1)} down meets ${hit?.point.toArray()}`);
    }
    assert.ok(sight(v, kind, 17), `${kind}: the cabin is there below`);
  }
});

test('the steering wheel is a smooth ring', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette), { aMove } = meshOf(v).geometry.attributes, axis = meshOf(v).material.uniforms.uColumn.value;
    const up = new THREE.Vector3(0, axis.z, -axis.y), across = new THREE.Vector3(1, 0, 0), around = new Set();
    [...vertices(v)].forEach((p, i) => {
      if (p.part !== 3) return;
      const d = new THREE.Vector3(p.x - aMove.getX(i), p.y - aMove.getY(i), p.z - aMove.getZ(i));
      const x = d.dot(across), y = d.dot(up);
      if (Math.hypot(x, y) > 0.15) around.add(Math.round(Math.atan2(x, y) * 100));
    });
    assert.ok(around.size >= 32, `${kind}: ${around.size} corners round`);
  }
});

test('two dials are read past the wheel, and a mirror inside and one outside show sky over ground', () => {
  for (const kind of KINDS) {
    const v = built(kind), { dials, mirror, wing } = cabinPoints(kind);
    for (const d of dials) {
      const hit = toward(v, kind, d);
      assert.ok(hit && Math.hypot(hit.point.x - d[0], hit.point.y - d[1], -hit.point.z - d[2]) < 0.02, `${kind}: dial at ${d} is hidden`);
    }
    for (const [name, c] of [['inside', mirror], ['outside', wing]]) {
      const up = toward(v, kind, [c[0], c[1] + 0.012, c[2]]), low = toward(v, kind, [c[0], c[1] - 0.012, c[2]]);
      assert.equal(up && hitColour(v, up), rgb('skyMid'), `${kind}: ${name} mirror, sky`);
      assert.equal(low && hitColour(v, low), rgb('road'), `${kind}: ${name} mirror, ground`);
    }
  }
});

test('nothing of the cabin stands outside the glass, the sides or the roof', () => {
  const SIZE = { // as SHAPE has it: body, roof, belt, windscreen
    pickup: { body: 0.93, roof: 0.74, belt: 1.08, screen: [1.05, 0.52] },
    small: { body: 0.855, roof: 0.66, belt: 0.95, screen: [0.82, 0.05] },
  };
  for (const kind of KINDS) {
    const { body, roof, belt, screen } = SIZE[kind], roofY = CARS[kind].height - 0.045, foot = body - 0.065;
    let n = 0;
    for (const v of vertices(buildVehicle(kind, palette))) {
      if (v.mat !== MAT.CABIN && v.mat !== MAT.LINING) continue;
      n++;
      const t = Math.max(0, (v.y - belt) / (roofY - belt)), across = foot + (roof - foot) * t, s = Math.min(1, Math.abs(v.x) / across);
      assert.ok(v.y < roofY + 1e-3, `${kind}: over the roof at ${v.y}`);
      assert.ok(Math.abs(v.x) <= across + 0.006, `${kind}: through the side at ${v.x}, ${v.y}`);
      assert.ok(-v.z <= screen[0] + (screen[1] - screen[0]) * t + 0.07 * (1 - s * s) + 1e-3, `${kind}: through the windscreen at ${v.x}, ${v.y}, ${-v.z}`);
    }
    assert.ok(n > 1000, `${kind}: ${n}`);
  }
});

// Level view, 58 degrees tall: the screens it is seen on.
const inView = (kind, [r, y, f], aspect) => {
  const { eye } = CARS[kind], half = Math.tan((29 * Math.PI) / 180), d = f - eye.forward;
  return d > 0 && Math.abs((y - eye.up) / d) < half && Math.abs((r - eye.right) / d) < half * aspect;
};

test('the whole glass of the outside mirror is seen, clear of the windscreen pillar, on 16:9 and 21:9', () => {
  for (const kind of KINDS) {
    const v = built(kind), [r, y, f] = cabinPoints(kind).wing;
    const hh = kind === 'pickup' ? 0.077 : 0.048;
    const glass = new Set([rgb('skyMid'), rgb('road')]);
    // the glass, and the housing's edge 2 cm past it on the pillar's side
    for (const x of [-0.05, -0.025, 0, 0.025, 0.05, 0.072]) {
      for (const h of [-hh, -hh / 2, 0, hh / 2, hh]) {
        const p = [r + x, y + h, f], hit = toward(v, kind, p);
        for (const aspect of [16 / 9, 21 / 9]) assert.ok(inView(kind, p, aspect), `${kind}: ${p} is off a ${aspect.toFixed(2)} screen`);
        assert.ok(hit, `${kind}: nothing at ${p}`);
        const c = hitColour(v, hit);
        if (x < 0.06) assert.ok(glass.has(c), `${kind}: glass at ${x}, ${h.toFixed(3)} is hidden at ${hit.point.toArray()}`);
        else assert.ok(hit.point.z < -f + 0.1, `${kind}: the housing's edge at ${h.toFixed(3)} is behind something at ${hit.point.toArray()}`);
      }
    }
  }
});

test('the radio or screen is seen whole in the level view', () => {
  for (const kind of KINDS) {
    const v = built(kind), [r, y, f, hw, hh] = cabinPoints(kind).radio;
    for (const x of [-hw, 0, hw]) {
      for (const h of [-hh, 0, hh]) {
        const p = [r + x * 0.97, y + h * 0.95, f], hit = toward(v, kind, p);
        assert.ok(inView(kind, p, 16 / 9), `${kind}: ${p} is below the screen`);
        assert.ok(hit && Math.abs(-hit.point.z - f) < 0.02, `${kind}: ${p} is hidden at ${hit?.point.toArray()}`);
      }
    }
  }
});

test('the top of the dash slopes to the driver as one surface, with nothing standing through it', () => {
  for (const kind of KINDS) {
    const v = built(kind), aMat = meshOf(v).geometry.attributes.aMat;
    for (const right of [12, 25]) {
      for (let down = 16.3; down < 19.1; down += 0.1) {
        const hit = sight(v, kind, down, right);
        assert.ok(hit && aMat.getX(hit.face.a) === MAT.CABIN && hit.face.normal.y > 0.85,
          `${kind}: ${down.toFixed(1)} down, ${right} right meets ${hit?.point.toArray()} facing ${hit?.face.normal.toArray()}`);
      }
    }
  }
});

test('the inside of the roof is lining, in both looks', () => {
  for (const kind of KINDS) {
    const v = built(kind), aMat = meshOf(v).geometry.attributes.aMat;
    for (const [up, right] of [[30, 0], [38, 20], [60, 0], [75, 30]]) {
      const hit = sight(v, kind, -up, right);
      if (!hit) continue; // the windscreen or a window
      assert.ok([MAT.ROOF, MAT.LINING].includes(aMat.getX(hit.face.a)) || hitColour(v, hit) !== rgb(`${kind}Paint`), `${kind}: bare paint overhead`);
    }
    assert.ok([MAT.ROOF, MAT.LINING].includes(aMat.getX(sight(v, kind, -70).face.a)), `${kind}: straight up`);
    for (const look of [palette, null]) {
      const m = meshOf(buildVehicle(kind, palette, look ? undefined : avatarMaterial)).material;
      assert.ok(m.uniforms.uLining.value.isColor && m.fragmentShader.includes('uLining'));
    }
  }
});

test('the needles rest at zero and turn with the speed, the left one over 0 to 80 mph', () => {
  for (const kind of KINDS) {
    const v = buildVehicle(kind, palette), m = meshOf(v).material, dials = m.uniforms.uDials.value;
    const sweep = (270 * Math.PI) / 180, mph = 0.44704;
    for (const [u, share] of [[0, 0], [20 * mph, 0.25], [-8 * mph, 0.1], [40 * mph, 0.5], [200 * mph, 1]]) {
      v.update(handCar(kind, { u }), 0);
      assert.ok(Math.abs(dials.x - share * sweep) < 1e-6, `${kind}: at ${u} m/s the needle has turned ${dials.x}`);
      assert.ok(dials.y >= 0 && dials.y <= dials.x + 1e-9);
    }
    // each needle is built pointing at zero, down and to the left of its own pivot
    const { aMove } = meshOf(v).geometry.attributes, all = [...vertices(v)];
    for (const part of [4, 5]) {
      let tip = [0, 0];
      all.forEach((p, i) => {
        if (p.part !== part) return;
        const d = [p.x - aMove.getX(i), p.y - aMove.getY(i)];
        if (Math.hypot(...d) > Math.hypot(...tip)) tip = d;
      });
      assert.ok(Math.abs(Math.atan2(tip[0], tip[1]) - (-135 * Math.PI) / 180) < 0.01, `${kind}: needle ${part} at ${tip}`);
    }
    assert.ok(m.vertexShader.includes('uDials'));
  }
});

test('looking down past the small car\'s rear bench meets the car, not the ground through its wheel well', () => {
  const v = built('small');
  // over the right rear wheel: under the belt at the side, where the arch stands above the floor
  for (const [r, y, f] of [[0.8, 0.63, -1.42], [0.8, 0.66, -1.36], [0.8, 0.6, -1.5]]) {
    const hit = toward(v, 'small', [r, y, f]);
    assert.ok(hit && Math.abs(hit.point.x) < 0.82, `through at ${[r, y, f]}: ${hit?.point.toArray()}`);
  }
});

// A walker's middle is never inside the checked rectangle grown by carGap, so a drawn part inside the rectangle itself
// is carGap from it, and carGap less a body's radius is the 0.2 m kept from the body.
test('no drawn part of either car comes within 0.2 m of a person\'s body, wheels turned and body leaning', () => {
  assert.ok(PEOPLE.carGap - PEOPLE.body > 0.2 - 1e-9);
  const LEAN = 0.2; // rad of roll and pitch: kerbs, crowned roads and ramps; a car on a steep bank leans more
  const v = new THREE.Vector3(), turn = new THREE.Matrix4();
  for (const kind of KINDS) {
    const { length, width } = CHECKED[kind];
    const { aMat, aMove, position } = meshOf(buildVehicle(kind, palette)).geometry.attributes;
    const leans = [-LEAN, 0, LEAN].flatMap((roll) => [-LEAN, 0, LEAN].map((pitch) => turn.clone().makeRotationFromEuler(new THREE.Euler(pitch, 0, roll, 'YXZ'))));
    let across = 0, along = 0;
    for (let i = 0; i < position.count; i++) {
      if (aMat.getX(i) === MAT.SHADE) continue; // painted on the road
      // the front wheels about their own middles, to the most they turn
      for (const a of aMove.getW(i) === 2 ? [-DRIVE.lock, -DRIVE.lock / 2, 0, DRIVE.lock / 2, DRIVE.lock] : [0]) {
        const rx = position.getX(i) - aMove.getX(i), rz = position.getZ(i) - aMove.getZ(i);
        const x = a ? aMove.getX(i) + rx * Math.cos(a) - rz * Math.sin(a) : position.getX(i);
        const z = a ? aMove.getZ(i) + rx * Math.sin(a) + rz * Math.cos(a) : position.getZ(i);
        for (const lean of leans) {
          v.set(x, position.getY(i), z).applyMatrix4(lean);
          across = Math.max(across, Math.abs(v.x));
          along = Math.max(along, Math.abs(v.z));
        }
      }
    }
    assert.ok(width / 2 >= across && length / 2 >= along, `${kind}: drawn ${2 * across} x ${2 * along}`);
  }
});
