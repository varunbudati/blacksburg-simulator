import { test, expect } from '@playwright/test';

async function boot(page) {
  await page.goto('./');
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.evaluate(() => window.__sim.settled());
}

test('boxes follow terrain', async ({ page }) => {
  await boot(page);
  const bad = await page.evaluate(() => {
    const out = [];
    for (let tx = -4; tx <= 3; tx++) {
      for (let tz = -3; tz <= 4; tz++) {
        const key = `${tx}_${tz}`, lod = window.__sim.tileLod(key);
        if (lod.farBoxes !== lod.farTerrain) out.push(key);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('budget', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.step(2));
  const s = await page.evaluate(() => window.__sim.stats());
  expect(s.calls).toBeLessThanOrEqual(250);
  expect(s.triangles).toBeLessThanOrEqual(1_200_000);
  expect(s.glError).toBe(0);
});

test('far boxes appear only where the tile is coarse', async ({ page }) => {
  await boot(page);
  // Lane Stadium's tile 1_3 is outside the 5 x 5 ring at the spawn, so it is coarse and its boxes show.
  const lod = await page.evaluate(() => window.__sim.tileLod('1_3'));
  expect(lod).toEqual({ detail: false, farTerrain: true, farBoxes: true });
  const near = await page.evaluate(() => window.__sim.tileLod('-1_-1'));
  expect(near).toEqual({ detail: true, farTerrain: false, farBoxes: false });
});
