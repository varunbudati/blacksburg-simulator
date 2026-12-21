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

// Record every time #toast becomes visible, and its text, in window.__toasts.
const recordToasts = page => page.evaluate(() => {
  window.__toasts = [];
  const el = document.getElementById('toast');
  new MutationObserver(() => { if (!el.hidden) window.__toasts.push(el.textContent); })
    .observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
});
const toasts = page => page.evaluate(() => window.__toasts);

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
  test.setTimeout(180_000);
  const problems = watch(page);
  await boot(page);
  await settled(page);
  // Tile 3_4 (x 768 to 1024, z 1024 to 1280) is far outside the spawn ring, so it is requested by the teleport.
  await page.route('**/t/3_4.h.bin*', route => route.abort());
  await recordToasts(page);
  await page.evaluate(() => window.__sim.teleport(850, 1100));
  expect((await toasts(page)).some(t => t.includes("couldn't load"))).toBe(true);
  expect(Number.isFinite(await page.evaluate(() => window.__sim.state().y))).toBe(true);
  const failed = () => page.evaluate(() => window.__sim.stats().failedTiles);
  expect(await failed()).toBe(1);

  // For 15 s, which spans one retry, the player on the failed tile can still walk east and the tile stays failed.
  await page.evaluate(() => { window.__sim.look(Math.PI / 2, 0); window.__sim.setIntent({ moveZ: 1 }); });
  for (let i = 0; i < 15; i++) {
    const before = await page.evaluate(() => window.__sim.state().x);
    await page.evaluate(() => window.__sim.step(30));
    const after = await page.evaluate(() => window.__sim.state().x);
    expect(after - before, `moved in second ${i}`).toBeGreaterThan(0.5);
    expect(await failed(), `failed in second ${i}`).toBe(1);
    await page.waitForTimeout(1000);
  }
  await page.evaluate(() => window.__sim.setIntent(null));

  await page.unroute('**/t/3_4.h.bin*');
  await expect.poll(failed, { timeout: 30_000, intervals: [500] }).toBe(0);
  await settled(page);
  expect(await failed()).toBe(0);
  expect(problems).toEqual([]);
});

test('stops at the edge', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  await recordToasts(page);
  await page.evaluate(() => window.__sim.teleport(1010, 0));
  const x = await page.evaluate(() => {
    window.__sim.look(0, 0);
    window.__sim.setIntent({ moveX: 1 });
    window.__sim.step(600);
    return window.__sim.state().x;
  });
  expect(x).toBeLessThanOrEqual(1016);
  expect(await toasts(page)).toContain('This is the edge of the map for now.');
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

test('credits panel works from the keyboard without starting the game', async ({ page }) => {
  await boot(page);
  await page.focus('#credits-link');
  await page.keyboard.press('Enter');
  await expect(page.locator('#credits')).toBeVisible();
  await expect(page.locator('#start')).toBeVisible();
  await page.keyboard.press('Enter'); // on the focused Close button: closes, and does not start
  await expect(page.locator('#credits')).toBeHidden();
  await expect(page.locator('#start')).toBeVisible();
});
