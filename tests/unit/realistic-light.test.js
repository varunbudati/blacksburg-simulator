// The Realistic look's light, the numbers its tasks share, and when the sun's picture is drawn again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LIGHT_GLSL, RL } from '../../src/realistic/light.js';
import { coverage, fieldByte, fieldMetres, FIELD_RANGE, SHADOW } from '../../src/realistic/layout.js';
import { snapCentre, shouldRedraw, createShadow } from '../../src/realistic/shadow.js';

test('light and shadow functions are all declared', () => {
  for (const name of ['float rlShadow(vec3', 'vec3 rlLit(vec3', 'vec3 rlFinish(vec3', 'vec3 rlFinishCapped(vec3', 'vec3 rlShade(vec3', 'vec3 rlHaze(vec3', 'vec3 rlTone(vec3', 'vec3 rlSky(vec3', 'vec3 rlDither(vec3']) {
    assert.ok(LIGHT_GLSL.includes(name), name);
  }
});

test('the field bytes round-trip within 4 cm', () => {
  for (let d = -FIELD_RANGE; d <= FIELD_RANGE; d += 0.013) assert.ok(Math.abs(fieldMetres(fieldByte(d)) - d) <= 0.04, `${d}`);
  assert.equal(fieldByte(-100), 0);
  assert.equal(fieldByte(100), 255);
});

test('a surface 4 m away covers nothing at any footprint', () => {
  for (const footprint of [0.001, 0.02, 0.5, 4, 7.5, 100]) assert.equal(coverage(fieldByte(-4), footprint), 0, `${footprint}`);
  assert.equal(coverage(fieldByte(4), 100), 1);
  assert.ok(Math.abs(coverage(127.5, 0.5) - 0.5) < 1e-9, 'on the edge, half of the pixel');
});

// the camera that looks against a sun in the south-west, 38 degrees up
const e = 38 * Math.PI / 180, SUN = { x: -Math.SQRT1_2 * Math.cos(e), y: Math.sin(e), z: Math.SQRT1_2 * Math.cos(e) };

test('the shadow centre snaps to whole texels', () => {
  const texel = 0.0625, len = Math.hypot(SUN.x, SUN.z);
  const right = [SUN.z / len, 0, -SUN.x / len];
  const up = [-SUN.y * SUN.x / len, len, -SUN.y * SUN.z / len];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const p of [[0, 0, 0], [12.34, 9.1, -56.78], [-700.013, 31.7, 402.5]]) {
    const c = snapCentre(...p, SUN, texel);
    for (const axis of [right, up]) assert.ok(Math.abs(dot(c, axis) / texel - Math.round(dot(c, axis) / texel)) < 1e-6);
    assert.ok(Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) <= texel, 'no further than a texel from the player');
  }
});

const state = (dirtyAt = null) => ({ centre: [0, 0, 0], dirtyAt, step: 8 });

test('a move of one step asks for a redraw', () => {
  assert.equal(shouldRedraw({ centre: null, dirtyAt: null, step: 8 }, 0, 0, 0, false, 0), true, 'the first picture');
  assert.equal(shouldRedraw(state(), 7.9, 0, 0, false, 0), false);
  assert.equal(shouldRedraw(state(), 8, 0, 0, true, 0), true);
  assert.equal(shouldRedraw(state(), 0, 0, -500, false, 0), true, 'a jump');
});

test('a tile change waits for a quiet frame, no longer than 1 s', () => {
  assert.equal(shouldRedraw(state(100), 0, 0, 0, true, 100), false);
  assert.equal(shouldRedraw(state(100), 0, 0, 0, true, 1099), false);
  assert.equal(shouldRedraw(state(100), 0, 0, 0, true, 1100), true);
  assert.equal(shouldRedraw(state(100), 0, 0, 0, false, 101), true);
});

// The box moves in whole steps. A fade tied to it would jump with it; tied to the player it moves as the player does.
test('the shadows fade out round the player, and end inside the box wherever the player is in it', () => {
  RL.uSunDir.value.set(SUN.x, SUN.y, SUN.z);
  const renderer = { getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render() {}, info: { render: { calls: 0, triangles: 0 } } };
  for (const profile of ['smooth', 'detailed']) {
    const { half, step } = SHADOW[profile];
    const shadow = createShadow(renderer, new THREE.Scene(), profile), at = RL.uShadowAt.value;
    shadow.update(0, 0, 0, false, 0);
    const first = at.clone(), matrix = RL.uShadowMat.value.clone();
    assert.ok(Math.abs(first.x - 0.5) < 1e-3 && Math.abs(first.z - (1 - step / half)) < 1e-9, profile);
    assert.equal(shadow.update(step - 1, 0, 0, false, 1), false, 'no redraw');
    assert.ok(matrix.equals(RL.uShadowMat.value));
    const moved = Math.hypot((at.x - first.x) * 2 * half, (at.y - first.y) * 2 * half);
    assert.ok(moved > 0.4 * (step - 1), `${profile}: the middle of the fade moved ${moved} m`);
    // on the frame the trees are refilled there is no update, only this
    shadow.follow(0, 0, 0);
    assert.ok(at.distanceTo(first) < 1e-9);
    // 2 * |c - at| < at.z holds everywhere that is not faded out: none of it lies outside the picture
    for (const [x, z] of [[step - 0.01, 0], [0, step - 0.01], [-step * 0.7, step * 0.7]]) {
      shadow.follow(x, 0, z);
      assert.ok(2 * Math.max(Math.abs(at.x - 0.5), Math.abs(at.y - 0.5)) + at.z <= 1 + 1e-6, `${profile} ${x} ${z}`);
    }
  }
});
