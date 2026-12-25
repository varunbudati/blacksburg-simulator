import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

async function boot(page) {
  await page.goto('./?style=classic&people=0&traffic=0'); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

// Waiting for tiles is waiting for frames, and without a graphics card a large one is slow: a small window, and time.
test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 180_000 });

test('paints near tiles', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.step(2));
  const { textures, nearTiles } = await page.evaluate(() => window.__sim.stats());
  expect(nearTiles).toBe(25);
  expect(textures).toBeGreaterThanOrEqual(25);
  expect(textures).toBeLessThanOrEqual(32);
});

test('frees textures', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.setDrawing(false)); // each stop is drawn once, by step
  const hop = async (x, z) => {
    await page.evaluate(([a, b]) => window.__sim.teleport(a, b), [x, z]);
    await page.evaluate(() => window.__sim.settled());
    await page.evaluate(() => window.__sim.step(2));
    return page.evaluate(() => window.__sim.stats());
  };
  await hop(-900, -600);
  await hop(800, 1100);
  const recorded = (await hop(-900, -600)).textures;
  const there = await hop(800, 1100);
  const back = await hop(-900, -600);
  expect(back.textures).toBe(recorded);
  expect(there.textures).toBeLessThanOrEqual(50); // at most 49 tiles are held while the area changes
});

test('Drillfield is grass', async ({ page }) => {
  await boot(page);
  expect(await page.evaluate(() => window.__sim.coverAt(0, 0))).toBe('grass');
});

test('the pond is water', async ({ page }) => {
  await boot(page);
  const kinds = await page.evaluate(() => {
    const out = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) out.push(window.__sim.coverAt(-560 + i * 20, 168 + j * 20));
    return out;
  });
  expect(kinds.filter(k => k === 'water').length).toBeGreaterThanOrEqual(15);

  // Now with the pond's own tile loaded: this reads the tile's areas, and the island's hole.
  await page.evaluate(() => window.__sim.teleport(-560, 168));
  await page.evaluate(() => window.__sim.settled());
  const loaded = await page.evaluate(() => {
    const out = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) out.push(window.__sim.coverAt(-560 + i * 20, 168 + j * 20));
    return { out, island: window.__sim.coverAt(-520, 168) };
  });
  expect(loaded.out.filter(k => k === 'water').length).toBeGreaterThanOrEqual(15);
  expect(loaded.island).not.toBe('water'); // an island of the pond
});
