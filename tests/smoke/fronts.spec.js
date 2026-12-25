import { test, expect } from '@playwright/test';
import { softwareRenderer } from './machine.js';

// The street fronts downtown: what the Realistic look costs where they stand, and that Classic is not given them.

// where the player stands and what is looked at, [x, z]: each of the two streets from the corner where they cross, and
// back along College Avenue from its far end
const VIEWS = {
  'College Avenue from the Main Street corner': [[601, -336], [565, -306]],
  'College Avenue from Draper Road': [[526, -272], [570, -310]],
  'Main Street to the north': [[622, -321], [596, -351]],
  'Main Street to the south': [[615, -334], [642, -303]],
};

test.describe.configure({ timeout: 180_000 });
test.beforeEach(({ page }) => page.addInitScript(softwareRenderer));

async function boot(page, url) {
  // without a graphics card a Realistic frame is slow at full size; the shape is the same, so the same things are in view
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto(url);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => { window.__sim.setDrawing(false); return window.__sim.ready; }); // each view is drawn by step and snap
  await page.evaluate(() => window.__sim.step(900));
}

const view = (page, at, to) => page.evaluate(async ([at, to]) => {
  const sim = window.__sim;
  await sim.teleport(...at);
  await sim.settled();
  sim.step(30);
  const me = sim.state();
  sim.look(Math.atan2(to[0] - me.x, me.z - to[1]), 0);
  sim.step(2, false);
  await sim.settled();
  sim.snap(); // with the shadows drawn anew
  return { ...sim.stats(), parked: sim.parked() };
}, [at, to]);

for (const quality of ['detailed', 'smooth']) {
  test(`Realistic keeps the budget in the four street views, shadow redraw included (${quality})`, async ({ page }) => {
    test.slow();
    await boot(page, `./?style=realistic&quality=${quality}`);
    for (const [name, [at, to]] of Object.entries(VIEWS)) {
      const s = await view(page, at, to);
      expect(s.glError, name).toBe(0);
      expect(s.shadowCalls, name).toBeGreaterThan(0);
      expect(s.parked, name).toBeGreaterThan(0);
      expect(s.calls + s.shadowCalls, name).toBeLessThanOrEqual(250);
      expect(s.triangles + s.shadowTriangles, name).toBeLessThanOrEqual(1_200_000);
    }
  });
}

const collegeAvenue = (page) => page.evaluate(() => window.__sim.signs().filter((s) => / College Ave$/.test(s.of[1] ?? '')).length);

test('the names stand on the fronts of College Avenue in Realistic, and none in Classic', async ({ page }) => {
  test.slow();
  const [at, to] = VIEWS['College Avenue from Draper Road'];
  await boot(page, './?style=realistic');
  const s = await view(page, at, to);
  expect(s.glError).toBe(0);
  expect(await collegeAvenue(page)).toBeGreaterThanOrEqual(3);
  await view(page, [-560, 168], [-560, 100]); // across the campus: the names leave with their tiles
  expect(await collegeAvenue(page)).toBe(0);
  await boot(page, './?style=classic');
  await view(page, at, to);
  expect(await page.evaluate(() => window.__sim.signs())).toEqual([]);
});

test('Classic asks for none of the Realistic code, downtown too', async ({ page }) => {
  const scripts = [];
  page.on('request', r => { if (/\/assets\/[^/]*\.js$|\/materials\//.test(r.url())) scripts.push(r.url()); });
  await boot(page, './?style=classic');
  for (const [at, to] of Object.values(VIEWS)) await view(page, at, to);
  expect(scripts).toHaveLength(1); // the page's own script: the fronts come with the Realistic look's
  expect((await page.evaluate(() => window.__sim.stats())).shadowCalls).toBe(0);
});
