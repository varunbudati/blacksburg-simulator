import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';

const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));

// Collect console errors and page errors for the whole test.
function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

async function boot(page, url = './') {
  await page.goto(url);
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
}

test('boots clean', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  const stats = await page.evaluate(() => window.__sim.stats());
  expect(stats.glError).toBe(0);
  expect(problems).toEqual([]);
});

test('loading bar hides when ready', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#start')).toBeVisible();
});

test('shows the map credit', async ({ page }) => {
  await boot(page);
  const credit = page.locator('#credit');
  await expect(credit).toBeVisible();
  await expect(credit).toContainText('© OpenStreetMap contributors');
});

test('walks', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  const z0 = await page.evaluate(() => {
    window.__sim.look(0, 0);
    window.__sim.setIntent({ moveZ: 1 });
    const z = window.__sim.state().z;
    window.__sim.step(120);
    return z;
  });
  const z1 = await page.evaluate(() => window.__sim.state().z);
  expect(z0 - z1).toBeGreaterThan(6);
});

test('no WebGL 2', async ({ page }) => {
  const problems = watch(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type === 'webgl2' ? null : real.call(this, type, ...rest);
    };
  });
  await page.goto('./');
  const error = page.locator('#error');
  await expect(error).toBeVisible();
  await expect(error).toContainText('WebGL');
  expect(problems.filter(p => p.startsWith('page:'))).toEqual([]);
});

test('pointer lock refused', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('refused'));
  });
  await boot(page);
  await page.click('#start');
  const before = await page.evaluate(() => window.__sim.state().viewYaw);
  const box = await page.locator('#game').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(() => window.__sim.state().viewYaw);
  expect(Math.abs(after - before)).toBeGreaterThan(0.05);
});

test('pointer lock can be retried', async ({ page }) => {
  await page.addInitScript(() => {
    window.__lockCalls = 0;
    HTMLCanvasElement.prototype.requestPointerLock = () => {
      window.__lockCalls++;
      return window.__lockCalls === 1 ? Promise.reject(new Error('refused')) : Promise.resolve();
    };
  });
  await boot(page);
  await page.click('#start');
  const before = await page.evaluate(() => window.__lockCalls);
  await page.click('#game');
  await page.click('#game');
  const after = await page.evaluate(() => window.__lockCalls);
  expect(after - before).toBe(2);
});

test('unknown style', async ({ page }) => {
  const problems = watch(page);
  await boot(page, './?style=nope');
  const choice = await page.evaluate(() => window.__sim.choice());
  expect(choice.style).toBe('classic');
  expect(problems).toEqual([]);
});

// Every place on the map screen, in one game: arrive, walk, and hold the Detailed budgets there.
test('whole tour', async ({ page }) => {
  test.setTimeout(360_000); // up to a minute on a laptop's CPU; CI's is several times slower
  const problems = watch(page);
  await boot(page, './?quality=detailed');
  expect((await page.evaluate(() => window.__sim.choice())).profile).toBe('detailed');
  for (const place of PLACES) {
    const { id } = place;
    // Start far from every place: a jump that did nothing would leave the player here, free to walk on.
    await page.evaluate(() => window.__sim.teleport(700, 700));
    const from = await page.evaluate(async id => {
      await window.__sim.teleport(id);
      await window.__sim.settled();
      return window.__sim.state();
    }, id);
    const [px, pz] = projector.toWorld(place.lat, place.lon);
    expect(Math.hypot(from.x - px, from.z - pz), `${id}: distance from the place on arrival`).toBeLessThan(150);
    const r = await page.evaluate(async () => {
      const sim = window.__sim;
      sim.setIntent({ moveZ: 1 });
      sim.step(120);
      sim.setIntent(null);
      await sim.settled(); // count the tiles the walk asked for too
      sim.step(1);
      const s = sim.state();
      return { x: s.x, z: s.z, inside: sim.inside(s.x, s.z), stats: sim.stats() };
    });
    expect(Math.hypot(r.x - from.x, r.z - from.z), `${id}: metres walked`).toBeGreaterThan(5);
    expect(r.inside, `${id}: inside a building or water`).toBe(false);
    expect(r.stats.glError, `${id}: glError`).toBe(0);
    expect(r.stats.failedTiles, `${id}: failed tiles`).toBe(0);
    expect(r.stats.calls, `${id}: draw calls`).toBeLessThanOrEqual(250);
    expect(r.stats.triangles, `${id}: triangles`).toBeLessThanOrEqual(1_200_000);
    expect(problems, `${id}: console and page errors`).toEqual([]);
  }
});
