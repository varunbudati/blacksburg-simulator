import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

async function boot(page) {
  await page.goto('./?style=classic&people=0&traffic=0'); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => { window.__sim.setDrawing(false); return window.__sim.ready; }); // nothing here looks at the picture
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

async function go(page, x, z) {
  await page.evaluate(([a, b]) => window.__sim.teleport(a, b), [x, z]);
  await page.evaluate(() => window.__sim.settled());
}

// Waiting for tiles is waiting for frames, and without a graphics card a large one is slow: a small window, and time.
test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 180_000 });

// Squires (tile 1_-1), Cassell (tile 1_2) and Newman Library (tile 1_-1), with a point in each tile to load it by.
const BUILDINGS = [
  { id: 'w32937985', near: [440, -245] },
  { id: 'r2422983', near: [336, 582] },
  { id: 'r548450', near: [276, -176] },
];

test('buildings block', async ({ page }) => {
  await boot(page);
  for (const { id, near } of BUILDINGS) {
    await go(page, near[0], near[1]);
    const p = await page.evaluate(i => window.__sim.pointInside(i), id);
    expect(p, `${id} has an inside point`).not.toBeNull();
    expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), p), `${id} is inside at its point`).toBe(true);
    await go(page, p[0], p[1]);
    const s = await page.evaluate(() => window.__sim.state());
    expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), [s.x, s.z]), `${id}: the player is not left inside`).toBe(false);
  }
});

test('Alumni Mall is open', async ({ page }) => {
  await boot(page);
  await go(page, 240, -200); // Torgersen Bridge, tile 0_-1
  const gaps = await page.evaluate(() => window.__sim.passages('r19275724'));
  expect(gaps.length).toBeGreaterThanOrEqual(2);
  for (const g of gaps) {
    const mid = [(g.ax + g.bx) / 2, (g.az + g.bz) / 2];
    expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), mid)).toBe(false);
    await go(page, g.ax, g.az);
    const len = Math.hypot(g.bx - g.ax, g.bz - g.az);
    const frames = Math.ceil(((len + 4) / 3.6) * 60) + 60;
    const end = await page.evaluate(([g, frames]) => {
      const sim = window.__sim;
      sim.look(Math.atan2(g.bx - g.ax, -(g.bz - g.az)), 0); // forward is (sin yaw, -cos yaw)
      sim.setIntent({ moveZ: 1 });
      sim.step(frames);
      sim.setIntent(null);
      return sim.state();
    }, [g, frames]);
    const ux = (g.bx - g.ax) / len, uz = (g.bz - g.az) / len;
    const along = (end.x - g.ax) * ux + (end.z - g.az) * uz;
    const off = Math.abs(-(end.x - g.ax) * uz + (end.z - g.az) * ux);
    expect(off, `passage from ${g.ax},${g.az}: ${off} m off the line`).toBeLessThan(2);
    expect(along, `passage from ${g.ax},${g.az}: ended ${along} m along, of ${len}`).toBeGreaterThan(len);
  }
});

test('water blocks', async ({ page }) => {
  await boot(page);
  await go(page, -560, 168); // the Duck Pond's tile
  const water = await page.evaluate(() => {
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const x = -560 + i * 20, z = 168 + j * 20;
      if (window.__sim.coverAt(x, z) === 'water') return [x, z];
    }
    return null;
  });
  expect(water).not.toBeNull();
  await go(page, water[0], water[1]);
  const s = await page.evaluate(() => window.__sim.state());
  expect(await page.evaluate(([x, z]) => window.__sim.coverAt(x, z), [s.x, s.z])).not.toBe('water');
});
