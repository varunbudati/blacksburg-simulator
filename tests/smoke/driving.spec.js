import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pointInRing } from '../../src/shared/poly.js';

// Driving, with the real app on the shipped data. The places are world coordinates read off the baked road records, so a
// bake that moves a street moves them too. The keys are held through __sim, which runs the game without a clock. The game's
// own drawing is off: without a graphics card a frame can take seconds, and the car would drive on through each of them.

test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 300_000 });

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const lawn = config.noDrive[0];

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || /road graph|tile /.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// Started, as a player would have it: behind the start panel the cars are held still.
// Nobody walks in these (?people=0&traffic=0), but in the tests that hold a budget: they give ''.
async function boot(page, look = 'classic', people = '&people=0&traffic=0') {
  await page.goto(`./?style=${look}${people}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.click('#start');
  await page.evaluate(() => { document.exitPointerLock?.(); window.__sim.setDrawing(false); });
}

// Waits for the ground at the first point, sets a car down there facing the second, and sits in it.
async function sitAt(page, [[x, z, y], [nx, nz]], kind = 'pickup') {
  const sat = await page.evaluate(async ([kind, x, z, yaw, y]) => {
    const sim = window.__sim;
    await sim.teleport(x, z);
    await sim.settled();
    return sim.putCar(kind, x, z, yaw, y === null ? undefined : y) && sim.enter(kind);
  }, [kind, x, z, Math.atan2(nx - x, z - nz), y ?? null]);
  expect(sat, `a car at ${x}, ${z}`).toBe(true);
}

// Drives from point to point at about `speed` m/s. Gives what was seen every tenth of a second:
// { x, z, y, over (y above the terrain), u, blocked, paved }, and whether the last point was reached.
async function drive(page, points, speed = 11) {
  const seen = [];
  let at = 0, reached = false;
  for (let run = 0; run < 60 && !reached; run++) {
    const part = await page.evaluate(([way, from, speed]) => {
      const sim = window.__sim, out = [], last = way[way.length - 1];
      let i = from;
      for (let n = 0; n < 10; n++) { // 120 updates
        const c = sim.car();
        out.push({ x: c.x, z: c.z, y: c.y, over: c.y - sim.heightAt(c.x, c.z), u: c.u, blocked: c.blocked, paved: c.paved });
        if (Math.hypot(last[0] - c.x, last[1] - c.z) < 6) return { out, i, reached: true };
        const off = k => Math.hypot(way[k][0] - c.x, way[k][1] - c.z);
        while (i < way.length - 1 && off(i + 1) < off(i)) i++;
        let j = i;
        while (j < way.length - 1 && off(j) < 6 + Math.abs(c.u) * 0.6) j++;
        let turn = Math.atan2(way[j][0] - c.x, c.z - way[j][1]) - c.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        const want = Math.abs(turn) > 0.35 ? Math.min(speed, 7) : speed;
        sim.setIntent({ moveZ: c.u < want ? 1 : c.u > want + 3 ? -1 : 0, moveX: Math.max(-1, Math.min(1, turn * 3)) });
        sim.step(12, false);
      }
      return { out, i, reached: false };
    }, [points, at, speed]);
    await page.evaluate(() => window.__sim.settled());
    seen.push(...part.out);
    at = part.i;
    reached = part.reached;
  }
  await page.evaluate(() => window.__sim.setIntent(null));
  return { seen, reached };
}

// Holds keys for `steps` updates, in runs of 120, and gives the car afterwards.
async function hold(page, intent, steps) {
  for (let n = 0; n < steps; n += 120) {
    await page.evaluate(([intent]) => { window.__sim.setIntent(intent); window.__sim.step(120); window.__sim.setIntent(null); }, [intent]);
    await page.evaluate(() => window.__sim.settled());
  }
  return page.evaluate(() => window.__sim.car());
}

// A one-shot key: E as `use`, R as `reset`.
const press = (page, key) => page.evaluate(key => {
  window.__sim.setIntent({ [key]: true });
  window.__sim.step(2);
  window.__sim.setIntent(null);
}, key);

// The largest step in height between two looks, over what a slope of 12% gives for the way between them. The car also rolls
// on while tiles load, so two looks can be many metres apart.
const jump = seen => Math.max(...seen.slice(1).map((s, i) => Math.abs(s.y - seen[i].y) - 0.12 * Math.hypot(s.x - seen[i].x, s.z - seen[i].z)));

// 200 m of it, up to the sharp bend at its end: a driver who aims 11 m ahead cuts that corner over the grass.
const DRILLFIELD_DRIVE = [
  [76.3, 85.9], [88.1, 75.1], [99.8, 64.3], [111.6, 53.6], [123.2, 42.7], [134.2, 31.1], [145.4, 19.8], [156.6, 8.5],
  [167.8, -2.9], [178.2, -16.1], [187.2, -28.8], [196.2, -41.4], [210.9, -48.2], [226.1, -48.4],
];

test('in a car, Space presses Reload after the graphics context is lost', async ({ page }) => {
  await boot(page);
  await sitAt(page, [[610, -337], [597.6, -353]], 'small'); // on Main Street
  await page.evaluate(() => { window.__old = true; window.__sim.step(2); document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
  await expect(page.locator('#reload')).toBeFocused();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__sim && window.__old === undefined, null, { timeout: 60_000 }); // a new page
});

test('walk to the pickup, get in, drive 200 m of Drillfield Drive and get out', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await expect(page.locator('#toast')).toContainText('A pickup is parked behind you');
  // walking to the side of the pickup
  await page.evaluate(async () => {
    const sim = window.__sim, c = sim.car();
    for (let i = 0; i < 200 && document.getElementById('prompt').hidden; i++) {
      const s = sim.state();
      sim.look(Math.atan2(c.x - s.x, s.z - c.z), 0);
      sim.setIntent({ moveZ: 1, run: true });
      sim.step(12, false);
    }
    sim.setIntent(null);
    await sim.settled();
  });
  await expect(page.locator('#prompt')).toHaveText('Press E to drive');
  await page.keyboard.press('e');
  await expect.poll(() => page.evaluate(() => window.__sim.car().mode)).toBe('car');
  await expect(page.locator('#speed')).toBeVisible();
  await expect(page.locator('#toast')).toBeHidden(); // the line about where the pickup is has done its work

  const { seen, reached } = await drive(page, DRILLFIELD_DRIVE);
  expect(reached, `got to ${seen.at(-1).x.toFixed(1)} ${seen.at(-1).z.toFixed(1)}`).toBe(true);
  expect(seen.filter(s => !s.paved).length, 'kept to the road').toBeLessThan(seen.length / 10);
  expect(jump(seen), 'no jump in height').toBeLessThan(0.3);

  await hold(page, { handbrake: true }, 240);
  await press(page, 'use');
  const end = await page.evaluate(() => ({ car: window.__sim.car(), me: window.__sim.state() }));
  expect(end.car.mode).toBe('foot');
  expect(Math.hypot(end.me.x - end.car.x, end.me.z - end.car.z), 'beside the car').toBeLessThan(5);
  expect(problems).toEqual([]);
});

test('the car stops at the lawn, forward and backward', async ({ page }) => {
  await boot(page);
  // across Drillfield Drive, nose to the lawn, then tail to it
  for (const [yaw, moveZ] of [[-0.743, 1], [2.398, -1]]) {
    const set = await page.evaluate(async yaw => {
      await window.__sim.teleport(80, 87);
      await window.__sim.settled();
      return window.__sim.putCar('pickup', 77, 86.5, yaw) && window.__sim.enter('pickup');
    }, yaw);
    expect(set).toBe(true);
    const car = await hold(page, { moveZ }, 360);
    for (const along of [-1.6, 0, 1.6]) {
      const x = car.x + Math.sin(car.yaw) * along, z = car.z - Math.cos(car.yaw) * along;
      expect(pointInRing(lawn, x, z), `throttle ${moveZ}: ${x.toFixed(1)} ${z.toFixed(1)} off the lawn`).toBe(false);
    }
    expect(Math.abs(car.u), 'at rest').toBeLessThan(0.5);
    await expect(page.locator('#toast')).toHaveText('The Drillfield lawn is for walking.');
    await page.evaluate(() => { document.getElementById('toast').hidden = true; });
    await page.evaluate(() => window.__sim.teleport(80, 87));
  }
});

test('off the road it is slow, and it comes back', async ({ page }) => {
  await boot(page);
  await sitAt(page, [[-262, 243], [-262, 253]]);
  const off = await hold(page, { moveZ: 1 }, 360);
  expect(off.paved, 'on the grass').toBe(false);
  expect(Math.abs(off.u), 'no faster than the grass allows').toBeLessThanOrEqual(8.05);
  let back = off;
  for (let i = 0; i < 10 && !back.paved; i++) back = await hold(page, { moveZ: -1 }, 120);
  expect(back.paved, 'back on the road').toBe(true);
});

for (const look of ['classic', 'realistic']) {
  test(`over and under the Prices Fork bridge, ${look}`, async ({ page }) => {
    const problems = watch(page);
    await boot(page, look);
    const over = [[-1676.4, 136.8, 21.3], [-1663.7, 128.6], [-1651.3, 119.3], [-1639.1, 109.7], [-1627.2, 99.6], [-1615.7, 89.3], [-1604.5, 78.3]];
    await sitAt(page, over);
    const deck = await drive(page, over);
    expect(deck.reached, 'over').toBe(true);
    const middle = deck.seen.filter(s => Math.hypot(s.x + 1634.1, s.z - 108.2) < 8);
    expect(Math.min(...middle.map(s => s.over)), 'on the deck').toBeGreaterThan(4);

    const under = [[-1648.6, 45.5, 12.6], [-1645.6, 60.8], [-1643.5, 84.6], [-1641.6, 108.5], [-1639.6, 132.2], [-1637.9, 148]];
    await sitAt(page, under);
    const low = await drive(page, under);
    expect(low.reached, 'under').toBe(true);
    expect(Math.max(...low.seen.map(s => s.over)), 'below the decks').toBeLessThan(1);
    expect(problems).toEqual([]);
  });
}

// The ramp off US 460 up to Prices Fork Road, and the one from there down to it.
const RAMPS = {
  off: [
    [-1618.6, -393.6, 13], [-1624, -362.9], [-1629.1, -332.2], [-1633.6, -301.4], [-1637.8, -270.6], [-1640.8, -239.8],
    [-1641.2, -209.7], [-1643.3, -180.4], [-1645.5, -151], [-1657.1, -121.4], [-1664.6, -91.1], [-1678.3, -63.1],
    [-1695.7, -37.2], [-1718.2, -10.3], [-1735, 16.2],
  ],
  on: [
    [-1604.5, 78.3, 19.6], [-1588.6, 60.8], [-1573.3, 42.9], [-1559.3, 23.9], [-1546, 4.3], [-1533.1, -15.6],
    [-1522.8, -38.2], [-1510.7, -57.9], [-1498.5, -77.6], [-1484.7, -94.2], [-1483.8, -113.2], [-1503.4, -124.7],
    [-1523.2, -136], [-1539.4, -149], [-1555.9, -165.3], [-1570.1, -183.6], [-1582.1, -203.4], [-1591.7, -224.5],
    [-1598.4, -246.7], [-1603.3, -269.4],
  ],
};

for (const [name, way] of Object.entries(RAMPS)) {
  test(`the ramp ${name} US 460 at speed`, async ({ page }) => {
    const problems = watch(page);
    await boot(page);
    await sitAt(page, way);
    const { seen, reached } = await drive(page, way, 22);
    expect(reached, `got to ${seen.at(-1).x.toFixed(1)} ${seen.at(-1).z.toFixed(1)}`).toBe(true);
    expect(Math.max(...seen.map(s => s.u)), 'at speed').toBeGreaterThan(18);
    expect(seen.filter(s => s.blocked).length, 'nothing held it').toBe(0);
    expect(jump(seen), 'no jump in height').toBeLessThan(0.3);
    expect(problems).toEqual([]);
  });
}

// The two carriageways of Alumni Mall under Torgersen Bridge, each the way it is driven, and a point past it.
const MALL = {
  north: [[224.9, -181.6], [240.3, -193.7], [248.4, -199.9], [256.6, -206.2], [266, -213.5]],
  south: [[261, -231], [250.6, -223.3], [239.1, -214.3], [230.1, -207.2], [221, -200]],
};

for (const [name, way] of Object.entries(MALL)) {
  test(`under Torgersen Bridge, the ${name} carriageway, without being stopped`, async ({ page }) => {
    const problems = watch(page);
    await boot(page);
    await sitAt(page, way);
    const { seen, reached } = await drive(page, way, 9);
    expect(reached, `got to ${seen.at(-1).x.toFixed(1)} ${seen.at(-1).z.toFixed(1)}`).toBe(true);
    expect(seen.filter(s => s.blocked).length, 'nothing held it').toBe(0);
    expect(Math.min(...seen.slice(10).map(s => s.u)), 'it kept going').toBeGreaterThan(3);
    expect(jump(seen), 'it stayed on the road').toBeLessThan(0.3);
    // the middle of the bridge lies between the two ends of the drive
    const side = (x, z) => (x - 244.6) * 0.788 - (z + 208.5) * 0.616;
    expect(side(...way[0]) * side(seen.at(-1).x, seen.at(-1).z), 'on the other side').toBeLessThan(0);
    expect(problems).toEqual([]);
  });
}

// A place and a yaw outside two of the stadium's open corners, headed in.
for (const [name, [x, z, yaw]] of Object.entries({ 'north-east': [420, 754, Math.PI], 'south-west': [314.7, 949.6, 0.196] })) {
  test(`a car is kept out of the stadium at its ${name} corner`, async ({ page }) => {
    const problems = watch(page);
    await boot(page);
    await sitAt(page, [[x, z], [x + Math.sin(yaw) * 10, z - Math.cos(yaw) * 10]]);
    const car = await hold(page, { moveZ: 1 }, 480);
    // what holds it, read with the key still down: a car let be at rest is held by nothing
    const held = await page.evaluate(() => { const sim = window.__sim; sim.setIntent({ moveZ: 1 }); sim.step(30, false); const c = sim.car(); sim.setIntent(null); return c.blocked; });
    expect(held).toBe('keep');
    expect(Math.abs(car.u), 'at rest').toBeLessThan(0.5);
    expect(Math.hypot(car.x - x, car.z - z), 'drove up to it').toBeGreaterThan(8);
    for (const along of [-1.6, 0, 1.6]) {
      const cx = car.x + Math.sin(car.yaw) * along, cz = car.z - Math.cos(car.yaw) * along;
      expect(cx > 315 && cx < 442 && cz > 772 && cz < 932, `${cx.toFixed(1)} ${cz.toFixed(1)} outside`).toBe(false);
    }
    await expect(page.locator('#toast')).toHaveText('Cars stop here.');
    const back = await hold(page, { moveZ: -1 }, 240);
    expect(Math.hypot(back.x - car.x, back.z - car.z), 'it backs out').toBeGreaterThan(5);
    expect(problems).toEqual([]);
  });
}

test('a building stops it', async ({ page }) => {
  await boot(page);
  await sitAt(page, [[559, -410], [566.07, -417.07]]);
  const car = await hold(page, { moveZ: 1 }, 480);
  expect(Math.hypot(car.x - 559, car.z + 410), 'drove up to it').toBeGreaterThan(12);
  expect(Math.abs(car.u)).toBeLessThan(0.5);
  for (const along of [-1.6, 0, 1.6]) {
    const inside = await page.evaluate(([x, z]) => window.__sim.inside(x, z), [car.x + Math.sin(car.yaw) * along, car.z - Math.cos(car.yaw) * along]);
    expect(inside).toBe(false);
  }
  // and R takes it back to the road
  await press(page, 'reset');
  const back = await page.evaluate(() => window.__sim.car());
  expect(back.paved).toBe(true);
});

for (const look of ['classic', 'realistic']) {
  test(`budgets hold while driving downtown, ${look}`, async ({ page }) => {
    const problems = watch(page);
    await boot(page, look, '');
    await sitAt(page, [[610, -337], [597.6, -353]], 'small'); // on Main Street
    await hold(page, { moveZ: 1 }, 240);
    const stats = await page.evaluate(() => { window.__sim.step(2); return window.__sim.stats(); }); // with every tile there
    expect(stats.glError).toBe(0);
    expect(stats.failedTiles).toBe(0);
    expect(stats.calls, 'draw calls').toBeLessThanOrEqual(250);
    expect(stats.triangles + stats.shadowTriangles, 'triangles with the shadow redraw').toBeLessThanOrEqual(1_200_000);
    expect(await page.evaluate(() => window.__sim.parked()), 'parked cars drawn').toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
}

test('loading fails: without the road graph and the overview the page starts, is walked and is driven', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/\/data\/(roads\.graph|overview)\.json/, route => route.fulfill({ status: 404 }));
  await boot(page);
  const from = await page.evaluate(() => window.__sim.state());
  const to = await page.evaluate(() => { window.__sim.setIntent({ moveZ: 1 }); window.__sim.step(90); window.__sim.setIntent(null); return window.__sim.state(); });
  expect(Math.hypot(to.x - from.x, to.z - from.z), 'walked').toBeGreaterThan(1);
  await sitAt(page, [[610, -337], [597.6, -353]], 'small'); // on Main Street
  const car = await hold(page, { moveZ: 1 }, 240);
  expect(Math.hypot(car.x - 610, car.z + 337), 'drove').toBeGreaterThan(15);
  expect(errors).toEqual([]);
});

test('driving away and back holds no more than before', async ({ page }) => {
  await boot(page);
  const at = async (x, z) => page.evaluate(async ([x, z]) => {
    await window.__sim.teleport(x, z);
    await window.__sim.settled();
    window.__sim.step(2);
    return window.__sim.stats().geometries;
  }, [x, z]);
  await at(600, -340);
  await at(-2400, 1600);
  const before = await at(600, -340);
  await at(-2400, 1600);
  expect(await at(600, -340)).toBeLessThanOrEqual(before + 5);
});

// A street lamp on College Avenue, and the way from it to its road.
const LAMP_AT = [563.27, -306.1], ROADWARD = [-0.623, -0.782];
const byLamp = m => [LAMP_AT[0] + ROADWARD[0] * m, LAMP_AT[1] + ROADWARD[1] * m];

for (const look of ['classic', 'realistic']) {
  test(`street lamps stand on College Avenue, ${look}`, async ({ page }) => {
    const problems = watch(page);
    await boot(page, look);
    await page.evaluate(async ([x, z]) => {
      window.__sim.setDrawing(false);
      await window.__sim.teleport(x, z);
      await window.__sim.settled();
    }, byLamp(3));
    await page.evaluate(() => window.__sim.step(2));
    const lamps = await page.evaluate(() => window.__sim.lamps());
    expect(lamps.n, 'lamps drawn').toBeGreaterThanOrEqual(6);
    expect(lamps.triangles).toBeLessThanOrEqual(10_000);
    expect(problems).toEqual([]);
  });
}

test('walking at a street lamp stops you', async ({ page }) => {
  await boot(page);
  const nearest = await page.evaluate(async ([[x, z], [lx, lz]]) => {
    const sim = window.__sim;
    sim.setDrawing(false);
    await sim.teleport(x, z);
    await sim.settled();
    const s = sim.state();
    sim.look(Math.atan2(lx - s.x, -(lz - s.z)), 0);
    sim.setIntent({ moveZ: 1 });
    let best = Infinity;
    for (let i = 0; i < 90; i++) {
      sim.step(1, false);
      const p = sim.state();
      best = Math.min(best, Math.hypot(p.x - lx, p.z - lz));
    }
    sim.setIntent(null);
    return best;
  }, [byLamp(2), LAMP_AT]);
  expect(nearest, 'got to it').toBeLessThan(0.75);
  expect(nearest, 'and not into it').toBeGreaterThan(0.5); // your radius and the lamp's foot
});

test('a street lamp stops the pickup', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await page.evaluate(() => window.__sim.setDrawing(false));
  await sitAt(page, [byLamp(6), LAMP_AT]);
  const car = await hold(page, { moveZ: 1 }, 360);
  // along the car from its middle to the lamp: its nose is 2.65 m ahead
  const ahead = (LAMP_AT[0] - car.x) * Math.sin(car.yaw) - (LAMP_AT[1] - car.z) * Math.cos(car.yaw);
  expect(ahead, 'drove up to it').toBeLessThan(3.6);
  expect(ahead, 'and not through it').toBeGreaterThan(2.4);
  expect(Math.abs(car.u)).toBeLessThan(0.5);
  expect(problems).toEqual([]);
});
