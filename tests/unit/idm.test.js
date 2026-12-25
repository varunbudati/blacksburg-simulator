import test from 'node:test';
import assert from 'node:assert/strict';
import { IDM, accel } from '../../src/shared/idm.js';

const DT = 1 / 30;
// one car from x = 0 behind a thing at `at` that moves at vLead, or none
function drive(v, v0, seconds, at = Infinity, vLead = 0) {
  let x = 0, lowest = 0, closest = at;
  for (let t = 0; t < seconds; t += DT) {
    const a = accel(v, v0, at - x, vLead, IDM);
    lowest = Math.min(lowest, a);
    v = Math.max(0, v + a * DT);
    x += v * DT;
    at += vLead * DT;
    closest = Math.min(closest, at - x);
  }
  return { x, v, gap: at - x, closest, lowest };
}

test('free road reaches v0', () => {
  const car = drive(0, 11, 60);
  assert.ok(Math.abs(car.v - 11) < 0.05, `v ${car.v}`);
  assert.ok(accel(12, 11, Infinity, 0, IDM) < 0, 'over the wanted speed it slows');
});

test('stops s0 short of a standing leader', () => {
  for (const v of [0, 5, 11, 20]) {
    const car = drive(v, 20, 90, 150);
    assert.ok(car.v < 0.01, `from ${v}: still ${car.v}`);
    assert.ok(car.gap > IDM.s0 - 0.1 && car.gap < IDM.s0 + 0.2, `from ${v}: gap ${car.gap}`);
    assert.ok(car.closest > IDM.s0 - 0.2, `from ${v}: came to ${car.closest}`);
  }
});

test('behind a slower leader it keeps its headway', () => {
  const car = drive(11, 11, 120, 40, 6);
  assert.ok(Math.abs(car.v - 6) < 0.05, `v ${car.v}`);
  assert.ok(car.gap > IDM.s0 + 6 * IDM.T - 0.5, `gap ${car.gap}`);
});

test('never below -8', () => {
  for (const v of [0, 3, 11, 30]) {
    for (const gap of [100, 10, 1, 0.01, 0, -0.5, -40]) {
      const a = accel(v, 11, gap, 0, IDM);
      assert.ok(a >= -8 && Number.isFinite(a), `v ${v} gap ${gap}: ${a}`);
    }
  }
  assert.equal(accel(11, 11, -40, 0, IDM), -8, 'past the thing ahead is as hard as it gets');
  assert.equal(accel(11, 11, 0, 0, IDM), -8);
});

// The rule alone keeps a queue apart. (That a car never moves past what is ahead less 0.5 m is the simulation's own.)
test('a queue behind a car that brakes and goes at random never touches', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  // the first car does as it likes, the rest follow the rule; 10 m apart at the start, all standing
  const cars = Array.from({ length: 8 }, (_, i) => ({ x: -10 * i, v: 0, v0: 9 + 6 * random() }));
  let a = 0, until = 0, closest = Infinity, stops = 0;
  for (let step = 0; step < 30 * 3600; step++) { // an hour
    if (step >= until) {
      until = step + 30 * (1 + random() * 12);
      const next = random() < 0.35 ? -(2 + 6 * random()) : 0.3 + random() * 2;
      if (next < 0) stops++;
      a = next;
    }
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i], lead = cars[i - 1];
      const rate = lead ? accel(c.v, c.v0, lead.x - c.x - 5, lead.v, IDM) : a;
      c.v = Math.max(0, Math.min(c.v + rate * DT, 15));
    }
    for (const c of cars) c.x += c.v * DT;
    for (let i = 1; i < cars.length; i++) closest = Math.min(closest, cars[i - 1].x - cars[i].x - 5);
  }
  assert.ok(stops > 100, `${stops} stops`);
  console.log(`queue of 8 for an hour: ${stops} stops, closest ${closest.toFixed(2)} m`);
  assert.ok(closest > 1, `closest ${closest}`);
});
