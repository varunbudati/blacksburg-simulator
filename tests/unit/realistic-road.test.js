// The Realistic look's road material: what each role of the road mesh is made of. How it looks is judged by eye.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SURFACES, ROLE_SURFACE, realRoadMaterial } from '../../src/realistic/road.js';
import { GROUND } from '../../src/realistic/layout.js';
import { ROLE } from '../../src/shared/road-mesh.js';
import style from '../../src/styles/realistic.js';

const sheet = { isTexture: true };
const hex = /^#[0-9a-f]{6}$/;

test('every role has a colour and a sheet layer', () => {
  for (const [name, role] of Object.entries(ROLE)) {
    const surface = SURFACES[ROLE_SURFACE[role]];
    assert.ok(surface, `${name} has a surface`);
    assert.ok(Object.values(GROUND).includes(surface.layer), `${name} has a layer of the ground sheet`);
    assert.match(surface.colour, hex, `${name} has a colour`);
  }
  assert.match(style.roadParts.paint, hex);
  assert.match(style.roadParts.paintYellow, hex);
});

test('the shader takes its surfaces from that table', () => {
  const byRole = Object.values(ROLE).sort((a, b) => a - b).map((role) => ROLE_SURFACE[role]);
  const { fragmentShader } = realRoadMaterial(sheet, style, 1);
  assert.ok(fragmentShader.includes(`int[${byRole.length}](${byRole.join(', ')})`), 'the table is in the shader, in role order');
  assert.match(fragmentShader, /low = SURFACE_OF\[/);
});

test('grass, asphalt and walks are the ground\'s own, so that no seam shows', () => {
  const of = (name) => SURFACES.find((s) => s.name === name);
  assert.deepEqual([of('grass').colour, of('grass').tile, of('grass').twice], [style.ground.grass, [1.4, 1.4], 1]);
  assert.equal(of('walk').colour, style.ground.concrete);
  assert.equal(of('asphalt').colour, style.ground.asphalt);
});

test('no new picture file is asked for', () => {
  const material = realRoadMaterial(sheet, style, 1);
  assert.equal(material.uniforms.uSheet.value, sheet);
  const source = readFileSync(new URL('../../src/realistic/road.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\.webp|\.png|\.jpg|Loader|fetch\(|#[0-9a-f]{6}/i);
});

test('Smooth has the cheaper form', () => {
  assert.ok('DETAIL' in realRoadMaterial(sheet, style, 1).defines);
  assert.ok(!('DETAIL' in realRoadMaterial(sheet, style, 0).defines));
});
