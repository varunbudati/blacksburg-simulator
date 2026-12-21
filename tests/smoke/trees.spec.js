import { test, expect } from '@playwright/test';

async function boot(page) {
  await page.goto('./');
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.evaluate(() => window.__sim.settled());
}

test('trees stand around the spawn and the budgets still hold', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.step(2));
  const s = await page.evaluate(() => window.__sim.stats());
  expect(s.trees).toBeGreaterThan(300);
  expect(s.calls).toBeLessThanOrEqual(250);
  expect(s.triangles).toBeLessThanOrEqual(1_200_000);
  expect(s.glError).toBe(0);
});

test('trees are released with their tiles', async ({ page }) => {
  await boot(page);
  const before = await page.evaluate(() => window.__sim.stats());
  await page.evaluate(() => window.__sim.teleport(-900, 1100)); // far corner: the spawn's tiles fall out of range
  await page.evaluate(() => window.__sim.settled());
  const after = await page.evaluate(() => window.__sim.stats());
  expect(after.nearTiles).toBeLessThanOrEqual(before.nearTiles + 2);
  expect(after.trees).not.toBe(before.trees);
  expect(after.glError).toBe(0);
});
