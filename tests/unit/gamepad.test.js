import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAD, deadZone, createGamepad } from '../../src/player/gamepad.js';
import { createInput } from '../../src/player/input.js';

// A pad of the standard layout: left stick (axes 0, 1), right stick (2, 3), buttons with a value.
function fakePad(mapping = 'standard') {
  const pad = { connected: true, mapping, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  pad.set = (i, value) => { pad.buttons[i] = { pressed: value > 0.5, value }; };
  return pad;
}
const A = 0, X = 2, Y = 3, LT = 6, RT = 7, BACK = 8;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const made = () => { const pad = fakePad(); return { pad, game: createGamepad({ pads: () => [null, pad] }) }; };

test('dead zone', () => {
  assert.equal(deadZone(0.15), 0);
  assert.equal(deadZone(-0.1), 0);
  near(deadZone(1), 1);
  near(deadZone(-1), -1);
  near(deadZone(0.575), 0.5); // it starts from nothing at the edge of the dead zone
  const { pad, game } = made();
  pad.axes = [0.14, 0.1, -0.1, 0.1];
  const c = game.read(true, 1 / 60);
  assert.deepEqual([c.moveX, c.moveZ, c.lookYaw, c.lookPitch], [0, 0, 0, 0]);
});

test('triggers are analog, and the brake has the last word', () => {
  const { pad, game } = made();
  pad.set(RT, 0.4);
  near(game.read(true, 1 / 60).moveZ, 0.4);
  pad.set(LT, 0.7);
  near(game.read(true, 1 / 60).moveZ, -0.7);
  pad.set(RT, 0);
  pad.set(LT, 1);
  near(game.read(true, 1 / 60).moveZ, -1);
});

test('in a car the left stick only steers, and A is the handbrake', () => {
  const { pad, game } = made();
  pad.axes = [1, -1, 0, 0];
  let c = game.read(true, 1 / 60);
  near(c.moveX, 1);
  assert.equal(c.moveZ, 0);
  assert.equal(c.handbrake, false);
  pad.set(A, 1);
  c = game.read(true, 1 / 60);
  assert.equal(c.handbrake, true);
});

test('on foot the left stick walks and the right stick looks', () => {
  const { pad, game } = made();
  pad.axes = [0, -1, 1, 1];
  pad.set(RT, 1);
  pad.set(A, 1);
  const c = game.read(false, 0.05);
  near(c.moveZ, 1); // forward is the stick pushed away
  assert.equal(c.moveX, 0);
  assert.equal(c.handbrake, false);
  assert.ok(c.lookYaw > 0, 'right');
  assert.ok(c.lookPitch < 0, 'down');
  near(game.read(false, 0.1).lookYaw, 2 * c.lookYaw); // by time, not by frames
});

test('a button counts once per press', () => {
  const { pad, game } = made();
  for (const [button, name] of [[Y, 'useCount'], [BACK, 'resetCount'], [X, 'toggleCount']]) {
    pad.set(button, 1);
    assert.equal(game.read(true, 1 / 60)[name], 1, name);
    assert.equal(game.read(true, 1 / 60)[name], 0, `${name}, held`);
    pad.set(button, 0);
    assert.equal(game.read(true, 1 / 60)[name], 0, `${name}, let go`);
    pad.set(button, 1);
    assert.equal(game.read(true, 1 / 60)[name], 1, `${name}, again`);
    pad.set(button, 0);
    game.read(true, 1 / 60);
  }
});

test('after a release, what is held counts again only from rest', () => {
  const { pad, game } = made();
  pad.set(RT, 1);
  pad.axes[0] = -1;
  near(game.read(true, 1 / 60).moveZ, 1);
  game.release();
  let c = game.read(true, 1 / 60);
  assert.deepEqual([c.moveX, c.moveZ], [0, 0]);
  pad.set(RT, 0);
  pad.axes[0] = 0;
  game.read(true, 1 / 60);
  pad.set(RT, 1);
  near(game.read(true, 1 / 60).moveZ, 1);
});

test('no pad, no change', () => {
  for (const pads of [() => [], () => [null, null], () => null, () => { throw new Error('refused'); }, () => [fakePad('')], () => [{ ...fakePad(), connected: false }]]) {
    assert.equal(createGamepad({ pads }).read(true, 1 / 60), null);
  }
  assert.equal(PAD.DEAD, 0.15);
});

test('the pad adds to what the keys and mouse ask for, and the map holds it', () => {
  globalThis.addEventListener = () => {};
  globalThis.document = { addEventListener: () => {}, pointerLockElement: null };
  const pad = fakePad();
  const input = createInput({ addEventListener: () => {} }, { pads: () => [pad] });
  input.enable({ lock: false });
  input.setDriving(true);
  pad.axes[0] = 1;
  pad.set(RT, 1);
  pad.set(Y, 1);
  let i = input.read(1 / 60);
  assert.deepEqual([i.moveX, i.moveZ, i.useCount], [1, 1, 1]); // steering does not take from the gas
  input.setBlocked(true);
  i = input.read(1 / 60);
  assert.deepEqual([i.moveX, i.moveZ, i.useCount], [0, 0, 0]);
  input.setBlocked(false);
  i = input.read(1 / 60);
  assert.deepEqual([i.moveX, i.moveZ, i.useCount], [0, 0, 0]); // still held: it waits for rest
  delete globalThis.addEventListener;
  delete globalThis.document;
});
