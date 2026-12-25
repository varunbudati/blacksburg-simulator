import { test, expect, devices } from '@playwright/test';
import { PEOPLE } from '../../src/shared/crowd.js';
import { CHECKED } from '../../src/vehicles.js';

// The people on the walks, with the real app on the shipped data. Nothing waits on the clock: the game is run by counted
// updates through __sim, and only the pictures that are counted are drawn.

// Without a graphics card a large frame takes over a second.
test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 300_000 });

const DRILLFIELD = [-1, 0], DOWNTOWN = [603, -343];

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || /people|walk graph/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// Started, as a player would have it, with the people there.
async function boot(page, query = '?style=classic&traffic=0') {
  await page.goto(`./${query}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.setDrawing(false));
  await page.evaluate(() => window.__sim.ready);
  await page.click('#start');
  await page.evaluate(() => document.exitPointerLock?.());
  if (!query.includes('people=0')) await page.evaluate(() => window.__sim.setPeople(true)); // resolves when the graph is there
}

async function at(page, [x, z]) {
  await page.evaluate(async ([x, z]) => {
    const sim = window.__sim;
    await sim.teleport(x, z);
    await sim.settled();
    sim.step(60, false);
  }, [x, z]);
}

// How many there are, how many are wanted, and how many are near the player.
const people = page => page.evaluate(() => {
  const sim = window.__sim, s = sim.state(), p = sim.people();
  return { count: p.count, target: p.target, near: p.list.filter(w => Math.hypot(w.x - s.x, w.z - s.z) < 160).length };
});

for (const look of ['classic', 'realistic']) {
  test(`people appear near the Drillfield and downtown, and add little to the picture, ${look}`, async ({ page }) => {
    test.slow(); // without a graphics card every tile of the Realistic look is slow to build
    const problems = watch(page);
    await boot(page, `?style=${look}&quality=detailed`);
    for (const [where, spot] of [['the Drillfield', DRILLFIELD], ['downtown', DOWNTOWN]]) {
      await at(page, spot);
      const p = await people(page);
      expect(p.target, `${where}: wanted`).toBeGreaterThan(10);
      expect(p.count, `${where}: walking`).toBeGreaterThan(10);
      expect(p.count).toBeLessThanOrEqual(60);
      expect(p.near).toBe(p.count);
      // the same view with them and without, looking at the nearest one
      const cost = await page.evaluate(async () => {
        const sim = window.__sim, s = sim.state();
        const far = w => Math.hypot(w.x - s.x, w.z - s.z);
        const one = sim.people().list.filter(w => far(w) > 4).sort((a, b) => far(a) - far(b))[0];
        sim.look(Math.atan2(one.x - s.x, s.z - one.z), -0.1);
        sim.step(2);
        const with_ = sim.stats();
        await sim.setPeople(false);
        sim.step(2);
        const without = sim.stats();
        await sim.setPeople(true);
        return { calls: with_.calls - without.calls, triangles: with_.triangles - without.triangles, glError: with_.glError };
      });
      expect(cost.glError).toBe(0);
      expect(cost.calls, `${where}: draw calls for people`).toBeGreaterThan(0);
      expect(cost.calls, `${where}: draw calls for people`).toBeLessThanOrEqual(look === 'classic' ? 2 : 4);
      expect(cost.triangles, `${where}: triangles for people`).toBeGreaterThan(0);
      expect(cost.triangles, `${where}: triangles for people`).toBeLessThanOrEqual(30_000);
    }
    expect(problems).toEqual([]);
  });
}

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('20 walk between class changes where a desktop has 48', async ({ page }) => {
    await page.goto('./?style=classic');
    await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
    await page.evaluate(() => window.__sim.setDrawing(false));
    await page.evaluate(() => window.__sim.ready);
    await page.evaluate(() => window.__sim.setPeople(true));
    expect((await page.evaluate(() => window.__sim.choice())).profile).toBe('smooth');
    await at(page, DOWNTOWN);
    const p = await people(page);
    expect(p.target).toBe(20); // between class changes, 0.8 of the most
    expect(p.count).toBeGreaterThan(10);
    expect(p.count).toBeLessThanOrEqual(25);
  });
});

test('after a jump from the map they are there', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('KeyM');
  await page.locator('#map-places > ol button', { hasText: 'Burruss Hall' }).click();
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 120_000 });
  const p = await people(page);
  expect(p.count).toBeGreaterThan(10);
  expect(p.near).toBe(p.count);
});

test('a car driven at walkers stops for them and is never on one', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  // A walker on a pavement downtown, the small car 8 m from them, the throttle held for four seconds; then the next, until
  // the car has twice had to stand. Every update, every walker is looked for in the car's rectangle and the gap round it.
  const seen = { tried: 0, stood: 0, inside: 0, frames: 0 };
  for (const spot of [DOWNTOWN, [650, -380], [560, -300], [620, -250]]) {
    if (seen.stood >= 2) break;
    await at(page, spot);
    const part = await page.evaluate(([size, gap]) => {
      const sim = window.__sim, out = { tried: 0, stood: 0, inside: 0, frames: 0 };
      const look = () => {
        const c = sim.car(), fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        for (const w of sim.people().list) {
          if (Math.abs(w.y - c.y) > 1.5) continue;
          const along = (w.x - c.x) * fx + (w.z - c.z) * fz, across = (w.z - c.z) * fx - (w.x - c.x) * fz;
          if (Math.abs(along) < size.length / 2 + gap - 0.02 && Math.abs(across) < size.width / 2 + gap - 0.02) out.inside++;
        }
        out.frames++;
        return c;
      };
      for (const { x, z } of sim.people().list) {
        if (out.tried >= 40 || out.stood >= 2) break;
        for (const back of [Math.PI, 0]) {
          // where they are now: the others have walked on since the list was taken
          const w = sim.people().list.find(o => Math.hypot(o.x - x, o.z - z) < 8);
          if (!w) break;
          const yaw = w.yaw + back;
          if (!sim.putCar('small', w.x - Math.sin(yaw) * 8, w.z + Math.cos(yaw) * 8, yaw, w.y) || !sim.enter('small')) continue;
          out.tried++;
          let stood = false;
          for (let n = 0; n < 240; n++) {
            sim.setIntent({ moveZ: 1 });
            sim.step(1, false);
            const c = look();
            stood ||= c.blocked === 'person' && Math.abs(c.u) < 0.3;
          }
          out.stood += stood;
          sim.setIntent({ handbrake: true });
          sim.step(120, false);
          sim.setIntent({ use: true });
          sim.step(2, false);
          sim.setIntent(null);
          break;
        }
      }
      return out;
    }, [CHECKED.small, PEOPLE.carGap]);
    for (const k in seen) seen[k] += part[k];
  }
  expect(seen.stood, `stood for someone, of ${seen.tried} drives`).toBeGreaterThan(0);
  expect(seen.inside, `walkers in the car or the gap round it, over ${seen.frames} updates`).toBe(0);
  expect(problems).toEqual([]);
});

test('?people=0 asks for no graph, and nobody walks', async ({ page }) => {
  const asked = [];
  page.on('request', r => { if (r.url().includes('walk.graph')) asked.push(r.url()); });
  await boot(page, '?style=classic&people=0&traffic=0');
  await at(page, DOWNTOWN);
  expect(await page.evaluate(() => window.__sim.people())).toMatchObject({ on: false, count: 0 });
  expect(asked).toEqual([]);
});
