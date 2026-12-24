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

test('a house stands under its real roof', async ({ page }) => {
  await boot(page);
  // Christ's Church at Virginia Tech, a house with one gable: a point on its ridge and one near the eaves below it.
  const at = await page.evaluate(async () => {
    await window.__sim.teleport(564.6, 370);
    await window.__sim.settled();
    const s = window.__sim;
    return { ridge: s.topAt(564.55, 387.35), eaves: s.topAt(561.6, 383.95), ground: s.heightAt(561.6, 383.95) };
  });
  expect(at.ridge - at.eaves).toBeGreaterThan(1.8); // a flat box has the same height at both
  expect(at.eaves - at.ground).toBeGreaterThan(2.5);
});

async function bootRealistic(page, quality) {
  await page.goto(`./?style=realistic&quality=${quality}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.evaluate(() => window.__sim.settled());
  expect((await page.evaluate(() => window.__sim.choice())).style).toBe('realistic');
}

for (const quality of ['smooth', 'detailed']) {
  test(`Realistic keeps the budget, ${quality}`, async ({ page }) => {
    await bootRealistic(page, quality);
    await page.evaluate(() => window.__sim.step(2));
    const s = await page.evaluate(() => window.__sim.stats());
    expect(s.calls).toBeLessThanOrEqual(250);
    expect(s.triangles).toBeLessThanOrEqual(1_200_000);
    expect(s.glError).toBe(0);
  });
}

test('a house in Realistic still stands under its roof', async ({ page }) => {
  await bootRealistic(page, 'detailed');
  const at = await page.evaluate(async () => {
    await window.__sim.teleport(564.6, 370);
    await window.__sim.settled();
    const s = window.__sim;
    return { ridge: s.topAt(564.55, 387.35), eaves: s.topAt(561.6, 383.95), ground: s.heightAt(561.6, 383.95) };
  });
  expect(at.ridge - at.eaves).toBeGreaterThan(1.8);
  expect(at.eaves - at.ground).toBeGreaterThan(2.5);
});
