import { test } from 'node:test';
import assert from 'node:assert/strict';
import { push } from '../../src/shared/car-walls.js';
import { handDrive } from './hand-drive.js';

const { env } = handDrive();
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a}, not ${b}`);

test('the made-up place has its deck, kerb, walk, banks, wall and blocked ground', () => {
  assert.deepEqual(env.ground(0, 0, 0.45), { h: 0, paved: true });
  near(env.ground(40, 0, 0.45).h, 0); // under the deck
  near(env.ground(40, 0, 6.45).h, 6); // on it
  near(env.ground(40, -50, 3.45).h, 3); // half way up the ramp
  near(env.ground(0, 4.5, 0.45).h, 0.15);
  assert.equal(env.ground(0, 4.5, 0.45).paved, false);
  near(env.ground(-62, -18, 2.45).h, 2);
  near(env.ground(-37, -18, 4.45).h, 4);
  near(push(env.solids(69.5, 0, 0), 69.5, 0, 1)[0], 69);
  assert.equal(env.blocked(-10, -20, 0, 1), 'keep');
  assert.equal(env.blocked(20, -20, 0, 1), 'water');
  assert.equal(env.blocked(-105, 0, 0, 1), 'unloaded');
  assert.equal(env.blocked(0, -125, 0, 1), 'edge');
  assert.equal(env.blocked(0, 0, 0, 1), null);
});

test('its parapets hold on the deck only, and leave both ends open', () => {
  const at = (x, z, y) => push(env.solids(x, z, y), x, z, 1);
  assert.notDeepEqual(at(43, 0, 6), [43, 0]);
  assert.deepEqual(at(43, 0, 0), [43, 0]);
  for (const z of [-22, -20, -18, 18, 20, 22]) assert.deepEqual(at(40, z, 6), [40, z], `z ${z}`);
});
