import { test, expect } from '@playwright/test';

async function boot(page) {
  await page.goto('./');
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.evaluate(() => window.__sim.settled());
}

async function toBurruss(page) {
  await page.evaluate(() => window.__sim.teleport('burruss'));
  await page.evaluate(() => window.__sim.settled());
}

// The building's own frame: u along the front toward the north-east, d back from the tower's face.
const W = (u, d) => [-102.956 + 0.729 * u - 0.6845 * d, -119.525 - 0.6845 * u - 0.729 * d];
const UD = (x, z) => [0.729 * (x + 102.956) - 0.6845 * (z + 119.525), -0.6845 * (x + 102.956) - 0.729 * (z + 119.525)];
const SILL = 9.12;

// Put the player at (u, d), aim at (u1, d1) and walk for `frames` frames of 1/60 s.
async function walk(page, from, to, frames) {
  await page.evaluate(([x, z]) => window.__sim.teleport(x, z), W(...from));
  await page.evaluate(() => window.__sim.settled());
  const [x1, z1] = W(...to);
  return page.evaluate(([x1, z1, frames]) => {
    const sim = window.__sim, s = sim.state();
    sim.look(Math.atan2(x1 - s.x, -(z1 - s.z)), 0);
    sim.setIntent({ moveZ: 1 });
    sim.step(frames);
    sim.setIntent(null);
    return { start: s, end: sim.state() };
  }, [x1, z1, frames]);
}

test('Burruss Hall is built, within its budget, and solid', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await boot(page);
  await toBurruss(page);
  const info = (await page.evaluate(() => window.__sim.landmarks())).find(l => l.id === 'burruss-hall');
  expect(info.present).toBe(true);
  expect(info.triangles).toBeGreaterThan(8000);
  expect(info.triangles).toBeLessThanOrEqual(20_000);
  expect(info.drawCalls).toBeLessThanOrEqual(3);
  const p = await page.evaluate(() => window.__sim.pointInside('r1074686'));
  expect(p).not.toBeNull();
  expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), p)).toBe(true);
  // the arrival is out on the front axis, facing the tower
  const s = await page.evaluate(() => window.__sim.state());
  const [u, d] = UD(s.x, s.z);
  expect(Math.abs(u)).toBeLessThan(0.1);
  expect(d).toBeLessThan(-55);
  expect(d).toBeGreaterThan(-65);
  await page.evaluate(() => window.__sim.step(2));
  const stats = await page.evaluate(() => window.__sim.stats());
  expect(stats.calls).toBeLessThanOrEqual(250);
  expect(stats.triangles).toBeLessThanOrEqual(1_200_000);
  expect(stats.glError).toBe(0);
  expect(errors).toEqual([]);
});

test('the tunnel can be walked from end to end', async ({ page }) => {
  await boot(page);
  await toBurruss(page);
  const { end } = await walk(page, [-42, 24.6], [42, 24.15], 25 * 60);
  const [u, d] = UD(end.x, end.z);
  expect(u).toBeGreaterThan(38);
  expect(Math.abs(d - 24.4)).toBeLessThan(1.6);
});

test('the front steps lift the player to the sill, and the door stops them', async ({ page }) => {
  await boot(page);
  await toBurruss(page);
  const { start, end } = await walk(page, [0, -29], [0, 0], 12 * 60);
  expect(start.y).toBeLessThan(SILL - 2);
  expect(Math.abs(end.y - SILL)).toBeLessThan(0.02);
  const [u, d] = UD(end.x, end.z);
  expect(Math.abs(u)).toBeLessThan(0.2);
  expect(d).toBeGreaterThan(-0.8);
  expect(d).toBeLessThan(-0.5);
});

test('the camera stays on top of the steps, not on the ground under them', async ({ page }) => {
  await boot(page);
  await toBurruss(page);
  // Part way down the steps, back to the door and looking well up: the camera would drop under the floor behind.
  const cases = [];
  for (const [u, d] of [[0, -10], [-3, -9], [3, -12], [-3, -14], [3, -17], [0, -19]]) {
    await page.evaluate(([x, z]) => window.__sim.teleport(x, z), W(u, d));
    await page.evaluate(() => window.__sim.settled());
    const [ax, az] = W(u, d - 5);
    cases.push(await page.evaluate(([ax, az]) => {
      const sim = window.__sim, s = sim.state();
      sim.look(Math.atan2(ax - s.x, -(az - s.z)), 0.8);
      sim.step(1);
      const { camera } = sim.state();
      return { above: camera[1] - sim.heightAt(camera[0], camera[2]) };
    }, [ax, az]));
  }
  // It keeps 0.3 m above what it stands over. Where a step stands higher than the lawn under it, that shows.
  for (const c of cases) expect(c.above).toBeGreaterThan(0.3 - 0.001);
  expect(Math.max(...cases.map(c => c.above))).toBeGreaterThan(0.4);
});

test('a jump elsewhere and back builds it again, with nothing left behind', async ({ page }) => {
  await boot(page);
  await toBurruss(page);
  const present = () => page.evaluate(() => window.__sim.landmarks()[0].present);
  expect(await present()).toBe(true);
  await page.evaluate(() => window.__sim.teleport('lane'));
  await page.evaluate(() => window.__sim.settled());
  expect(await present()).toBe(false);
  await toBurruss(page);
  expect(await present()).toBe(true);
  await page.evaluate(() => window.__sim.step(2));
  expect((await page.evaluate(() => window.__sim.stats())).glError).toBe(0);
});
