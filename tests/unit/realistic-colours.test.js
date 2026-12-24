import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Color } from 'three';
import style from '../../src/styles/realistic.js';

const { ground, farCover } = style;

test('the far land is drawn in the colours of the near ground', () => {
  const near = { grass: ground.grass, pitch: ground.pitch, paving: ground.paver, parking: ground.asphalt };
  for (const [kind, colour] of Object.entries(near)) assert.equal(farCover[kind], colour, kind);
});

// hills.js knows far woods by their colour, and mottles whatever is within 0.06 of it
test('no other far cover is taken for woods', () => {
  const wood = new Color(farCover.wood);
  for (const [kind, hex] of Object.entries({ ...style.palette, ...farCover })) {
    if (kind === 'wood' || !(kind in farCover)) continue;
    const c = new Color(hex), apart = Math.hypot(c.r - wood.r, c.g - wood.g, c.b - wood.b);
    assert.ok(apart >= 0.06, `${kind} is ${apart.toFixed(3)} from wood`);
  }
});
