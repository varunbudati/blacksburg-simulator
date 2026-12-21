import { test, expect } from '@playwright/test';

// Collect page errors for the whole test.
function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

async function boot(page) {
  await page.goto('./');
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
}

const settled = page => page.evaluate(() => window.__sim.settled());

test('streams the near ring', async ({ page }) => {
  await boot(page);
  await settled(page);
  expect((await page.evaluate(() => window.__sim.stats())).nearTiles).toBe(25);
});

test('one level of detail per tile', async ({ page }) => {
  await boot(page);
  await settled(page);
  const bad = await page.evaluate(() => {
    const out = [];
    for (let tx = -4; tx <= 3; tx++) {
      for (let tz = -3; tz <= 4; tz++) {
        const key = `${tx}_${tz}`, lod = window.__sim.tileLod(key);
        if (lod.detail === lod.farTerrain) out.push(key);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('stands on the ground', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.teleport(300, 200));
  const { y, ground } = await page.evaluate(() => {
    const s = window.__sim.state();
    return { y: s.y, ground: window.__sim.heightAt(s.x, s.z) };
  });
  expect(Math.abs(y - ground)).toBeLessThan(0.01);
  expect(ground).not.toBe(0);
});

test('does not leak', async ({ page }) => {
  await boot(page);
  const hop = async (x, z) => {
    await page.evaluate(([a, b]) => window.__sim.teleport(a, b), [x, z]);
    await settled(page);
    await page.evaluate(() => window.__sim.step(2));
    return page.evaluate(() => window.__sim.stats());
  };
  await hop(-900, -600);
  await hop(800, 1100);
  const recorded = (await hop(-900, -600)).geometries;
  const there = await hop(800, 1100);
  const back = await hop(-900, -600);
  expect(back.geometries).toBe(recorded);
  expect(there.nearTiles).toBeLessThanOrEqual(49);
  expect(back.nearTiles).toBeLessThanOrEqual(49);
});

test('survives a failed tile', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  await page.route('**/t/1_0.h.bin*', route => route.abort());
  await boot(page);
  await page.evaluate(() => window.__sim.teleport(300, 100));
  await expect(page.locator('#toast')).toBeVisible();
  const y = await page.evaluate(() => window.__sim.state().y);
  expect(Number.isFinite(y)).toBe(true);
  expect((await page.evaluate(() => window.__sim.stats())).failedTiles).toBe(1);
  await page.unroute('**/t/1_0.h.bin*');
  await page.waitForTimeout(12_000); // the tile is tried again every 10 s
  await settled(page);
  expect((await page.evaluate(() => window.__sim.stats())).failedTiles).toBe(0);
  expect(problems).toEqual([]);
});

test('stops at the edge', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  await page.evaluate(() => window.__sim.teleport(1010, 0));
  const x = await page.evaluate(() => {
    window.__sim.look(Math.PI / 2, 0); // yaw pi/2 faces east
    window.__sim.setIntent({ moveZ: 1 });
    window.__sim.step(600);
    return window.__sim.state().x;
  });
  expect(x).toBeLessThanOrEqual(1016);
});

test('credits panel opens and keeps the map credit', async ({ page }) => {
  await boot(page);
  await page.click('#credits-link');
  await expect(page.locator('#credits')).toBeVisible();
  await expect(page.locator('#start')).toBeVisible(); // the link did not start the game
  await expect(page.locator('#credits')).toContainText('Elevation data courtesy of the U.S. Geological Survey');
  await expect(page.locator('#credit')).toBeVisible();
  await page.click('#credits-close');
  await expect(page.locator('#credits')).toBeHidden();
});
