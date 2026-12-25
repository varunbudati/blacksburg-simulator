import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, pickProfile, resolveProfile, pixelRatio, nextRenderScale, createScaler } from '../../src/quality.js';

test('profiles', () => {
  assert.deepEqual(PROFILES.smooth, { pixelCap: 1_200_000, nearRadius: 1, paintPx: 256, mapPx: 0.5, townPx: 2048, parkedCars: 150, parkedPerTile: 60, antialias: false, people: 25, near: 4, mid: 8, traffic: 10, trafficRadius: 180, buses: 1 });
  assert.deepEqual(PROFILES.detailed, { pixelCap: 3_700_000, nearRadius: 2, paintPx: 512, mapPx: 1, townPx: 4096, parkedCars: 300, parkedPerTile: 120, antialias: true, people: 60, near: 12, mid: 20, traffic: 25, trafficRadius: 250, buses: 2 });
  assert.equal(pickProfile({ coarsePointer: true, minScreen: 412 }), 'smooth');
  assert.equal(pickProfile({ coarsePointer: true, minScreen: 1024 }), 'detailed');
  assert.equal(pickProfile({ coarsePointer: true, minScreen: 900 }), 'detailed');
  assert.equal(pickProfile({ coarsePointer: false, minScreen: 412 }), 'detailed');
  assert.equal(resolveProfile('smooth', { coarsePointer: false, minScreen: 1440 }), 'smooth');
  assert.equal(resolveProfile('detailed', { coarsePointer: true, minScreen: 412 }), 'detailed');
  assert.equal(resolveProfile('auto', { coarsePointer: false, minScreen: 1440 }), 'detailed');
  assert.equal(resolveProfile('auto', { coarsePointer: true, minScreen: 412 }), 'smooth');
});

test('quality gives each profile its numbers', () => {
  const people = ({ people, near, mid }) => ({ people, near, mid });
  assert.deepEqual(people(PROFILES.detailed), { people: 60, near: 12, mid: 20 });
  assert.deepEqual(people(PROFILES.smooth), { people: 25, near: 4, mid: 8 });
});

test('the pixel cap limits the drawing buffer', () => {
  assert.equal(pixelRatio(1, 1280, 720, 3_700_000), 1);
  assert.equal(pixelRatio(3, 800, 600, 3_700_000), 2);
  assert.equal(pixelRatio(undefined, 800, 600, 3_700_000), 1);
  for (const [dpr, w, h, cap] of [[2.625, 412, 839, 1_200_000], [1, 3840, 2160, 3_700_000], [2, 1920, 1080, 3_700_000]]) {
    const r = pixelRatio(dpr, w, h, cap);
    assert.ok(Math.abs(w * r * h * r - cap) < 1, `${w}x${h} fills the cap`);
  }
  assert.equal(pixelRatio(1, 1280, 720, 3_700_000, 0.6), 0.6);
});

test('next render scale', () => {
  assert.equal(nextRenderScale(1, 25), 0.9);
  assert.equal(nextRenderScale(0.6, 30), 0.6);
  assert.equal(nextRenderScale(0.8, 12), 0.85);
  assert.equal(nextRenderScale(1, 12), 1);
  assert.equal(nextRenderScale(0.8, 18), 0.8);
});

// A simulated screen: each frame takes the larger of the refresh interval and the drawing cost.
function screen(refresh = 1000 / 60) {
  const scaler = createScaler();
  const sim = { scale: 1, t: 0, changes: [], at: new Map() };
  sim.run = (seconds, cost, busy = false) => {
    const end = sim.t + seconds * 1000;
    while (sim.t < end) {
      const ms = Math.max(refresh, cost(sim.scale));
      sim.t += ms;
      sim.at.set(sim.scale, (sim.at.get(sim.scale) || 0) + ms);
      const next = scaler.frame(ms, busy);
      if (next !== sim.scale) { sim.changes.push({ t: sim.t, scale: next }); sim.scale = next; }
    }
    return sim;
  };
  return sim;
}
const heavy = s => 70 * s * s; // slow, and quicker with fewer pixels: 25 ms at 0.6
// The number of changes in each whole minute from `from` to `to` minutes.
const perMinute = (changes, from, to) => Array.from({ length: to - from }, (_, i) => changes.filter(c => c.t >= (from + i) * 60_000 && c.t < (from + i + 1) * 60_000).length);
const secondsToFull = (sim, since) => (sim.changes.find(c => c.t > since && c.scale === 1).t - since) / 1000;

test('scaler: one slow spell lowers the scale, and it is back at 1 within 5 minutes of the cost falling', t => {
  const sim = screen().run(30, () => 10);
  assert.equal(sim.scale, 1);
  sim.run(20, heavy);
  assert.equal(sim.scale, 0.6);
  const fell = sim.t;
  sim.run(300, () => 10);
  assert.equal(sim.scale, 1);
  t.diagnostic(`back at 1 after ${secondsToFull(sim, fell).toFixed(1)} s`);
});

test('scaler: a device that can only hold 0.7 settles, changing at most 4 times a minute after the first', t => {
  const cost = s => (s > 0.701 ? 30 : 14);
  const sim = screen().run(600, cost);
  const counts = perMinute(sim.changes, 1, 10);
  t.diagnostic(`changes per minute, minutes 2 to 10: ${counts.join(' ')}`);
  assert.ok(counts.every(n => n <= 4), counts.join(' '));
  assert.ok(sim.at.get(0.7) / sim.t > 0.9, 'spends its time at 0.7');
  assert.ok(sim.changes.some(c => c.t > 300_000), 'and still tries a step up now and then');
  // after many failed tries the device speeds up: still back at 1 within 5 minutes
  const fell = sim.t;
  sim.run(300, () => 10);
  assert.equal(sim.scale, 1);
  t.diagnostic(`back at 1 after ${secondsToFull(sim, fell).toFixed(1)} s`);
});

test('scaler: a 90 Hz screen, where frames take one or two refreshes, does not swing every second', t => {
  const sim = screen(1000 / 90).run(600, s => (s > 0.701 ? 2000 / 90 + 0.01 : 8));
  const counts = perMinute(sim.changes, 1, 10);
  t.diagnostic(`changes per minute, minutes 2 to 10: ${counts.join(' ')}`);
  assert.ok(counts.every(n => n <= 4), counts.join(' '));
});

test('scaler: a fast screen rises on frames under 15 ms, a step a second', () => {
  const sim = screen(1000 / 120).run(10, heavy);
  assert.equal(sim.scale, 0.6);
  sim.run(10, () => 5);
  assert.equal(sim.scale, 1);
});

test('scaler: one long frame is not a slow spell', () => {
  const sim = screen().run(5.5, () => 10);
  let first = true;
  sim.run(5, () => { const c = first ? 200 : 10; first = false; return c; });
  assert.equal(sim.changes.length, 0);
});

test('scaler: frames over 250 ms and frames marked busy change nothing', () => {
  const sim = screen().run(30, () => 300);
  sim.run(30, () => 40, true);
  assert.equal(sim.changes.length, 0);
  sim.run(20, heavy);
  assert.equal(sim.scale, 0.6);
  const n = sim.changes.length;
  sim.run(60, () => 10, true);
  sim.run(60, () => 300);
  assert.equal(sim.changes.length, n);
});

test('scaler gives up when it does not help', t => {
  // A battery saver holding the screen at 30 Hz, or a slow processor: the frame time does not depend on the scale.
  for (const ms of [25, 100 / 3, 40]) {
    const sim = screen().run(30, () => ms);
    assert.equal(sim.scale, 1, `${ms} ms: back at 1 within 30 s`);
    t.diagnostic(`${ms.toFixed(1)} ms: ${sim.changes.map(c => `${c.scale}@${(c.t / 1000).toFixed(0)}s`).join(' ')}`);
    const n = sim.changes.length;
    sim.run(600, () => ms);
    assert.equal(sim.changes.length, n, `${ms} ms: stays there`);
    // then the frames really depend on the scale: it works again
    sim.run(20, s => 90 * s * s);
    assert.equal(sim.scale, 0.6, `${ms} ms, then heavy drawing`);
  }
  // or become much slower: it tries again (and gives up again)
  const sim = screen().run(30, () => 25);
  const n = sim.changes.length;
  sim.run(30, () => 50);
  assert.ok(sim.changes.length > n, 'tried again');
  assert.equal(sim.scale, 1);
});

// A seeded generator, so the noisy frames are the same on every run.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test('scaler is calm: noisy frames near an edge do not keep it swinging', t => {
  const bad = [];
  for (const hz of [60, 90, 120]) {
    const interval = 1000 / hz;
    let worstMean = [0, 0], worstMinute = [0, 0];
    for (let base = 10; base <= 40; base += 0.5) {
      const random = seeded(hz * 1000 + base * 2);
      const scaler = createScaler();
      const minutes = new Array(20).fill(0);
      let scale = 1;
      for (let at = 0; at < 1_200_000;) {
        const cost = base * scale * scale * (0.9 + 0.2 * random());
        const ms = Math.ceil(cost / interval) * interval; // whole refresh intervals
        at += ms;
        const next = scaler.frame(ms, false);
        if (next !== scale) { scale = next; if (at < 1_200_000) minutes[Math.floor(at / 60_000)]++; }
      }
      const after = minutes.slice(3);
      const mean = after.reduce((a, b) => a + b) / after.length, most = Math.max(...after);
      if (mean > worstMean[0]) worstMean = [mean, base];
      if (most > worstMinute[0]) worstMinute = [most, base];
      if (mean > 1 || most > 4) bad.push(`${hz} Hz ${base} ms: ${mean.toFixed(2)} a minute, up to ${most}`);
    }
    t.diagnostic(`${hz} Hz: worst average ${worstMean[0].toFixed(2)} a minute (${worstMean[1]} ms), worst minute ${worstMinute[0]} (${worstMinute[1]} ms)`);
  }
  assert.deepEqual(bad, []);
});
