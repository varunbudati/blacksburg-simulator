import { test, expect, devices } from '@playwright/test';
import { TRAFFIC } from '../../src/shared/traffic.js';
import { BUS } from '../../src/shared/bus.js';
import { readFileSync } from 'node:fs';

// The cars that drive the town, with the real app on the shipped data. As in people.spec.js nothing waits on the clock:
// the game is run by counted updates through __sim, and only the pictures that are counted are drawn.

// Without a graphics card a large frame takes over a second.
test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 300_000 });

// Places read off the baked road records: a bake that moves a street moves them too.
const DOWNTOWN = [603, -343], HOUSES = [2400, 900], BRIDGE = [-1600, 150];
// Main Street at College Avenue (crossing 73 of traffic.json, whose two Main Street arms have the lights), a place in the
// lane just inside one of its stop lines, and a stop of the bus's loop on Drillfield Drive (where the bus's front comes
// to stand).
const COLLEGE = [603, -343], CROSSWALK = [610.5, -337.5], STOP = [476, -517];
// the crossings of the town: within them two lefts from opposite ways rightly pass on each other's right
const read = name => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const graph = read('roads.graph.json');
const CROSSINGS = read('traffic.json').j.flatMap(j => j.n.map(n => [graph.n[4 * n] / 10, graph.n[4 * n + 1] / 10]));
const DECK = { x: -1639.1, z: 109.7, yaw: Math.atan2(11.9, 9.9) }; // the Prices Fork bridge, and the way along it

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || /traffic|road graph/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// window.__cars(n): runs n updates and gives the cars. window.__gap(car, x, z): metres from a point to a car's outline.
const tracker = (page) => page.evaluate((shapes) => {
  window.__cars = (n = 6) => {
    window.__sim.step(n, false);
    return window.__sim.traffic().cars.map(([x, z, v, shape, yaw]) => ({ x, z, v, shape, yaw }));
  };
  window.__gap = (c, x, z) => {
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), { length, width } = shapes[c.shape];
    const along = Math.abs((x - c.x) * fx + (z - c.z) * fz) - length / 2, across = Math.abs((z - c.z) * fx - (x - c.x) * fz) - width / 2;
    return Math.hypot(Math.max(along, 0), Math.max(across, 0));
  };
}, [...TRAFFIC.shapes, { length: BUS.length, width: BUS.width }]); // the bus is shape 5

// Started, as a player would have it, with the cars there.
async function boot(page, query = '?style=classic&people=0') {
  await page.goto(`./${query}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.setDrawing(false));
  await page.evaluate(() => window.__sim.ready);
  await page.click('#start');
  await page.evaluate(() => document.exitPointerLock?.());
  if (!query.includes('people=0')) await page.evaluate(() => window.__sim.setPeople(true));
  if (!query.includes('traffic=0')) await page.evaluate(() => window.__sim.setTraffic(true)); // resolves when they are there
  await tracker(page);
}

async function at(page, [x, z]) {
  await page.evaluate(async ([x, z]) => {
    const sim = window.__sim;
    await sim.teleport(x, z);
    await sim.settled();
    sim.step(60, false);
  }, [x, z]);
}

test('cars drive on Main Street, on the right, and fewer among houses', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, DOWNTOWN);
  const busy = await page.evaluate((crossings) => {
    const out_of = c => crossings.every(([x, z]) => Math.hypot(c.x - x, c.z - z) > 25);
    const sim = window.__sim, out = { n: sim.traffic().cars.filter(c => c[3] < 5).length, moved: 0, right: 0, wrong: 0 };
    for (let t = 0; t < 300; t++) {
      const moving = window.__cars().filter(c => c.v > 3), cars = moving.filter(out_of);
      out.moved = Math.max(out.moved, moving.length);
      // one coming the other way, close beside, is to the left
      for (const a of cars) {
        for (const b of cars) {
          const fx = Math.sin(a.yaw), fz = -Math.cos(a.yaw);
          const along = (b.x - a.x) * fx + (b.z - a.z) * fz, across = (b.z - a.z) * fx - (b.x - a.x) * fz;
          if (Math.cos(a.yaw - b.yaw) < -0.97 && Math.abs(along) < 15 && Math.abs(across) < 9) out[across < 0 ? 'right' : 'wrong']++;
        }
      }
    }
    return out;
  }, CROSSINGS);
  expect(busy.n).toBeGreaterThan(12);
  expect(busy.n).toBeLessThanOrEqual(25);
  expect(busy.moved).toBeGreaterThan(5);
  expect(busy.right, 'passed on the left of one another').toBeGreaterThan(5);
  expect(busy.wrong).toBe(0);
  await at(page, HOUSES);
  const quiet = await page.evaluate(() => window.__sim.traffic().cars.filter(c => c[3] < 5).length);
  expect(quiet, 'among houses').toBeGreaterThan(0);
  expect(quiet, 'among houses').toBeLessThan(busy.n / 2);
  expect(problems).toEqual([]);
});

// A point of a lane near downtown that many cars take: where moving ones were seen most often in a minute.
const lanePoint = (page) => page.evaluate(() => {
  const seen = new Map();
  let busiest = null;
  for (let t = 0; t < 600; t++) {
    for (const car of window.__cars()) {
      if (car.v < 6 || Math.hypot(car.x - 650, car.z + 290) > 90) continue;
      const key = `${Math.round(car.x / 4)},${Math.round(car.z / 4)},${Math.round(car.yaw)}`;
      const spot = seen.get(key) ?? { ...car, n: 0 };
      seen.set(key, spot);
      if (++spot.n > (busiest?.n ?? 0)) busiest = spot;
    }
  }
  return busiest;
});

// Up to three minutes of game, as cars may first wait at a light: the longest a car stands behind (x, z) in the lane that heads `yaw`, and the nearest any car comes.
const behind = (page, lane) => page.evaluate(({ x, z, yaw }) => {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), out = { stood: 0, nearest: 99 };
  let run = 0;
  for (let t = 0; t < 1800 && out.stood <= 26; t++) {
    const me = window.__sim.state();
    let held = false;
    for (const c of window.__cars()) {
      out.nearest = Math.min(out.nearest, window.__gap(c, me.x, me.z));
      const along = (c.x - x) * fx + (c.z - z) * fz, across = (c.z - z) * fx - (c.x - x) * fz;
      held ||= c.v < 0.1 && along < 0 && along > -45 && Math.abs(across) < 2 && Math.cos(c.yaw - yaw) > 0.9;
    }
    run = held ? run + 0.1 : 0;
    out.stood = Math.max(out.stood, run);
  }
  return out;
}, lane);

test('standing in a lane holds a car, which never touches you', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, DOWNTOWN);
  const lane = await lanePoint(page);
  expect(lane).not.toBeNull();
  await at(page, [lane.x, lane.z]);
  const seen = await behind(page, lane);
  expect(seen.stood, 'seconds a car stood behind').toBeGreaterThan(10);
  expect(seen.nearest).toBeGreaterThan(0.35); // your radius
  expect(problems).toEqual([]);
});

test('your car holds one too, and you get out clear of the cars', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, DOWNTOWN);
  const lane = await lanePoint(page);
  expect(lane).not.toBeNull();
  // your car is left in the lane while the street is empty, and the cars then fill it
  await page.evaluate(() => window.__sim.setTraffic(false));
  await at(page, [lane.x + 10, lane.z + 10]);
  expect(await page.evaluate(async ({ x, z, yaw }) => {
    const sim = window.__sim, put = sim.putCar('pickup', x, z, yaw) && sim.enter('pickup');
    await sim.setTraffic(true);
    return put;
  }, lane)).toBe(true);
  const seen = await behind(page, lane);
  expect(seen.stood, 'seconds a car stood behind').toBeGreaterThan(10);
  const out = await page.evaluate(({ x, z }) => {
    const sim = window.__sim, car = sim.car();
    sim.setIntent({ use: true });
    sim.step(2, false);
    sim.setIntent(null);
    const cars = window.__cars(), me = sim.state();
    return {
      mode: sim.car().mode, pushed: Math.hypot(car.x - x, car.z - z),
      nearest: Math.min(99, ...cars.map(c => window.__gap(c, me.x, me.z))),
    };
  }, lane);
  expect(out.pushed, 'your car is where you left it').toBeLessThan(0.5);
  expect(out.mode).toBe('foot');
  expect(out.nearest).toBeGreaterThan(0.35);
  expect(problems).toEqual([]);
});

test('cars stop for walkers on a crossing and never touch one', async ({ page }) => {
  const problems = watch(page);
  await boot(page, '?style=classic');
  await at(page, [700, -180]); // Main Street
  const seen = await page.evaluate(() => {
    const sim = window.__sim, out = { stood: 0, touched: 0 };
    for (let t = 0; t < 1800 && out.stood < 20; t++) {
      const people = sim.people().list;
      for (const c of window.__cars()) {
        const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        for (const w of people) {
          if (window.__gap(c, w.x, w.z) < 0.25) out.touched++;
          const along = (w.x - c.x) * fx + (w.z - c.z) * fz, across = (w.z - c.z) * fx - (w.x - c.x) * fz;
          // 3 and 4: crossing, and turning back (shared/people-look.js)
          if (c.v < 0.1 && (w.state === 3 || w.state === 4) && along > 0 && along < 10 && Math.abs(across) < 4) out.stood++;
        }
      }
    }
    return out;
  });
  expect(seen.stood, 'tenths of a second a car stood for a walker crossing').toBeGreaterThan(0);
  expect(seen.touched).toBe(0);
  expect(problems).toEqual([]);
});

test('the lights at Main Street and College Avenue go through their colours', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, COLLEGE);
  const seen = await page.evaluate(() => {
    const sim = window.__sim, colours = [[], []], walk = new Set();
    let clash = 0;
    // a second at a time, over two whole turns of the longest cycle
    for (let t = 0; t < 200; t++) {
      sim.step(60, false);
      const light = sim.traffic().lights.find(l => l.j === 73);
      if (!light) return null;
      for (const g of [0, 1]) if (colours[g].at(-1) !== light.through[g]) colours[g].push(light.through[g]);
      if (light.through[0] !== 'red' && light.through[1] !== 'red') clash++;
      walk.add(light.walk[1]);
    }
    return { colours: colours.map(c => c.join(' ')), walk: [...walk].sort(), clash };
  });
  for (const group of seen.colours) expect(group).toContain('green yellow red');
  expect(seen.walk).toEqual(['flash', 'wait', 'walk']);
  expect(seen.clash, 'seconds with both roads let through').toBe(0);
  expect(problems).toEqual([]);
});

test('the town bus stands at a stop', async ({ page }) => {
  const problems = watch(page);
  // the traffic is started here, so the first bus sets out from the start of its loop, short of its first stop
  await boot(page, '?style=classic&people=0&traffic=0');
  await at(page, [STOP[0] + 82, STOP[1] + 92]); // well off its way
  const stood = await page.evaluate(async ([x, z]) => {
    const sim = window.__sim;
    await sim.setTraffic(true);
    let run = 0, most = 0;
    for (let t = 0; t < 1200 && run < 10; t++) {
      sim.step(30, false);
      const here = sim.traffic().cars.some(([bx, bz, v, shape]) => shape === 5 && v < 0.1 && Math.hypot(bx - x, bz - z) < 12);
      run = here ? run + 0.5 : 0;
      most = Math.max(most, run);
    }
    return most;
  }, STOP);
  expect(stood, 'seconds the bus stood at the stop').toBeGreaterThanOrEqual(10);
  expect(problems).toEqual([]);
});

test('cross against a red light and only the cars wait', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, CROSSWALK);
  const seen = await page.evaluate(() => {
    const sim = window.__sim, from = sim.state(), out = { held: 0, nearest: 99, moved: 0 };
    for (let t = 0; t < 2400 && out.held < 50; t++) {
      const cars = window.__cars(), me = sim.state(), light = sim.traffic().lights.find(l => l.j === 73);
      // their light is green, and one stands short of you: your walk light is not on
      for (const c of cars) {
        if (c.yaw === null) continue;
        out.nearest = Math.min(out.nearest, window.__gap(c, me.x, me.z));
        if (light.through[0] === 'green' && c.v < 0.1 && Math.hypot(c.x - me.x, c.z - me.z) < 12) out.held++;
      }
      out.moved = Math.max(out.moved, Math.hypot(me.x - from.x, me.z - from.z));
    }
    return out;
  });
  expect(seen.held, 'tenths of a second a car stood for you on its green').toBeGreaterThanOrEqual(50);
  expect(seen.nearest).toBeGreaterThan(0.35); // your radius
  expect(seen.moved, 'nothing moves you').toBeLessThan(0.1);
  expect(problems).toEqual([]);
});

test('over the Prices Fork bridge', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await at(page, BRIDGE);
  const crossed = await page.evaluate((deck) => {
    const fx = Math.sin(deck.yaw), fz = -Math.cos(deck.yaw);
    for (let t = 0; t < 1200; t++) {
      for (const c of window.__cars()) {
        const across = (c.z - deck.z) * fx - (c.x - deck.x) * fz;
        if (c.v > 3 && Math.hypot(c.x - deck.x, c.z - deck.z) < 8 && Math.abs(across) < 6
          && Math.abs(Math.cos(c.yaw - deck.yaw)) > 0.95) return true;
      }
    }
    return false;
  }, DECK);
  expect(crossed).toBe(true);
  expect(problems).toEqual([]);
});

for (const look of ['classic', 'realistic']) {
  test(`downtown with people and parked cars, the cars stay within the budgets, ${look}`, async ({ page }) => {
    test.slow(); // without a graphics card every tile of the Realistic look is slow to build
    const problems = watch(page);
    await boot(page, `?style=${look}&quality=detailed`);
    await at(page, DOWNTOWN);
    for (let i = 0; i < 4; i++) {
      const cost = await page.evaluate(async (yaw) => {
        const sim = window.__sim;
        sim.look(yaw, -0.1);
        sim.step(2);
        const with_ = sim.stats(), n = sim.traffic().n;
        await sim.setTraffic(false);
        sim.step(2);
        const without = sim.stats();
        await sim.setTraffic(true);
        return { n, calls: with_.calls + with_.shadowCalls, triangles: with_.triangles + with_.shadowTriangles, // the shadows are drawn apart
          moreTriangles: with_.triangles - without.triangles, glError: with_.glError };
      }, (i * Math.PI) / 2);
      expect(cost.glError).toBe(0);
      expect(cost.n).toBeGreaterThan(10);
      expect(cost.calls).toBeLessThanOrEqual(250);
      expect(cost.triangles).toBeLessThanOrEqual(1_200_000);
      expect(cost.moreTriangles).toBeLessThanOrEqual(70_000);
    }
    expect(problems).toEqual([]);
  });
}

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('at most 10 cars', async ({ page }) => {
    await page.goto('./?style=classic&people=0');
    await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
    await page.evaluate(() => window.__sim.setDrawing(false));
    await page.evaluate(() => window.__sim.ready);
    await page.evaluate(() => window.__sim.setTraffic(true));
    expect((await page.evaluate(() => window.__sim.choice())).profile).toBe('smooth');
    await at(page, DOWNTOWN);
    const n = await page.evaluate(() => window.__sim.traffic().cars.filter(c => c[3] < 5).length);
    expect(n).toBeGreaterThan(4);
    expect(n).toBeLessThanOrEqual(10);
  });
});

test('?traffic=0 asks for no file, and nothing drives', async ({ page }) => {
  const asked = [];
  page.on('request', r => { if (r.url().includes('traffic.json')) asked.push(r.url()); });
  await boot(page, '?style=classic&people=0&traffic=0');
  await at(page, DOWNTOWN);
  expect(await page.evaluate(() => window.__sim.traffic())).toMatchObject({ on: false, n: 0 });
  expect(asked).toEqual([]);
});
