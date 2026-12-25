import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// Nobody walks in these (?people=0&traffic=0), but in the test that holds a budget: it gives ''.
async function boot(page, people = '&people=0&traffic=0') {
  await page.goto(`./?style=classic${people}`); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

test('trees stand around the spawn and the budgets still hold', async ({ page }) => {
  await boot(page, '');
  await page.evaluate(() => window.__sim.step(2));
  const s = await page.evaluate(() => window.__sim.stats());
  expect(s.trees).toBeGreaterThan(300);
  expect(s.calls).toBeLessThanOrEqual(250);
  expect(s.triangles).toBeLessThanOrEqual(1_200_000);
  expect(s.glError).toBe(0);
});

test('trees are released with their tiles', async ({ page }) => {
  test.slow(); // three areas on a software renderer
  await boot(page);
  await page.evaluate(() => window.__sim.setDrawing(false));
  const before = await page.evaluate(() => window.__sim.stats());
  await page.evaluate(() => window.__sim.teleport(2000, 2000)); // far off, and with few trees: the spawn's tiles fall out of range
  await page.evaluate(() => window.__sim.settled());
  const after = await page.evaluate(() => window.__sim.stats());
  expect(after.nearTiles).toBeLessThanOrEqual(before.nearTiles + 2);
  expect(after.trees).toBeGreaterThan(0);
  // the spawn's 25 tiles are gone (all but at most the 9 around the new spot): their trees must have left the count
  expect(after.trees).toBeLessThan(before.trees);
  // coming back loads the spawn tiles again (and a ring of tiles that were never unloaded): the count is back up
  await page.evaluate(() => window.__sim.teleport(0, 0));
  await page.evaluate(() => window.__sim.settled());
  const back = await page.evaluate(() => window.__sim.stats());
  expect(back.trees).toBeGreaterThanOrEqual(before.trees);
  expect(back.trees).toBeGreaterThan(after.trees);
  expect(after.glError).toBe(0);
});
