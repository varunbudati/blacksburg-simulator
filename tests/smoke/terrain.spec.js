import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// Collect page errors for the whole test.
function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

async function boot(page) {
  await page.goto('./?style=classic&people=0&traffic=0'); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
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

// Waiting for tiles is waiting for frames, and without a graphics card a large one is slow: a small window, and time.
test.use({ viewport: { width: 800, height: 520 } });
test.describe.configure({ timeout: 180_000 });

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
  await page.evaluate(() => window.__sim.setDrawing(false)); // each stop is drawn once, by step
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
  await page.evaluate(() => window.__sim.teleport(4340, 0));
  const x = await page.evaluate(() => {
    window.__sim.look(0, 0);
    window.__sim.setIntent({ moveX: 1 });
    window.__sim.step(600);
    return window.__sim.state().x;
  });
  expect(x).toBeLessThanOrEqual(4344);
  expect(await toasts(page)).toContain('This is the edge of the map for now.');
});

test('credits panel opens and keeps the map credit', async ({ page }) => {
  await boot(page);
  await page.click('#credits-link');
  await expect(page.locator('#credits')).toBeVisible();
  await expect(page.locator('#start')).toBeVisible(); // the link did not start the game
  await expect(page.locator('#credits')).toContainText('Elevation data courtesy of the U.S. Geological Survey');
  await expect(page.locator('#credits')).toContainText('Building heights: Town of Blacksburg (CC0)');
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

test('on a short screen the credits open at the top, with Close focused and reachable', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 300 });
  await boot(page);
  await page.click('#credits-link');
  const panel = page.locator('#credits .panel'), close = page.locator('#credits-close');
  await expect(close).toBeFocused();
  await expect(panel.locator('h2')).toBeInViewport({ ratio: 1 });
  await expect(close).not.toBeInViewport(); // the screen is too short for both
  await panel.hover();
  await page.mouse.wheel(0, 1000);
  await expect(close).toBeInViewport({ ratio: 1 });
  await page.click('#credits-close');
  await expect(page.locator('#credits')).toBeHidden();
});

// A request that is taken and never answered.
const never = () => {};

test('a jump into a tile that never answers gives up and says so', async ({ page }) => {
  await boot(page);
  await settled(page);
  await recordToasts(page);
  await page.evaluate(() => window.__sim.setIdleLimit(1000)); // one attempt: a stall is not retried at once
  await page.route('**/data/t/1_3.h.bin*', never);
  const before = await page.evaluate(() => window.__sim.state());
  await page.evaluate(() => window.__sim.teleport('lane'));
  await expect(page.locator('#loading')).toBeHidden();
  expect(await toasts(page)).toContain("Couldn't load Lane Stadium. Try again in a moment.");
  const after = await page.evaluate(() => window.__sim.state());
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.5);
});

test('walking into a tile that is still on its way waits for it', async ({ page }) => {
  // On Smooth, tile 2_1 (from x 512) is first asked for when the walk reaches x 256.
  await page.goto('./?style=classic&quality=smooth&people=0&traffic=0');
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  let arrive;
  const held = new Promise(r => { arrive = r; });
  await page.route('**/data/t/2_1.*', async route => { await held; await route.continue(); });
  await page.click('#start');
  await page.evaluate(() => window.__sim.setIdleLimit(80_000)); // a slow machine's walk must not give the held tile up
  await page.evaluate(() => window.__sim.teleport(250, 300)); // open ground all the way east from here
  const walk = n => page.evaluate(k => {
    window.__sim.look(Math.PI / 2, 0);
    window.__sim.setIntent({ moveZ: 1, run: true });
    window.__sim.step(k);
    return window.__sim.state().x;
  }, n);
  await expect(page.locator('#area-loading')).toBeHidden();
  let x = await walk(1);
  for (let i = 0; i < 40 && x < 512; i++) { x = await walk(120); await page.waitForTimeout(20); }
  expect(x).toBeGreaterThanOrEqual(512);
  expect(x).toBeLessThan(515);
  await walk(60);
  await expect(page.locator('#area-loading')).toBeVisible();
  await expect(page.locator('#area-loading')).toContainText('Loading this area');
  const stopped = await walk(60);
  expect(await walk(120) - stopped).toBeLessThan(0.05);
  arrive();
  await settled(page);
  expect(await walk(60) - stopped).toBeGreaterThan(3);
  await expect(page.locator('#area-loading')).toBeHidden();
});
