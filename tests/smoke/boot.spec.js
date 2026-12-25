import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PLACES, listedPlaces } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';
import { softwareRenderer } from './machine.js';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));

// Collect console errors and page errors for the whole test.
function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// Nobody walks in these (?people=0&traffic=0), but in the tests that hold a budget.
async function boot(page, url = './?style=classic&people=0&traffic=0') { // a first visit on a graphics card is Realistic
  await page.goto(url);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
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
  await expect(page.locator('#start')).toContainText('M opens the map.');
  await expect(page.locator('#error')).toBeHidden();
});

test('no picture is drawn behind the loading screen but the first of the game', async ({ page }) => {
  await page.addInitScript(() => {
    window.__drawn = 0;
    const real = WebGL2RenderingContext.prototype.clear; // once a picture
    WebGL2RenderingContext.prototype.clear = function (...args) {
      if (!document.getElementById('loading').classList.contains('done')) window.__drawn++;
      return real.apply(this, args);
    };
  });
  await page.goto('./?style=classic&people=0&traffic=0');
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  expect(await page.evaluate(() => window.__drawn)).toBe(1);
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
  await page.goto('./?people=0&traffic=0');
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
  await page.addInitScript(softwareRenderer); // the address names no look: what the machine is decides
  await boot(page, './?style=nope&people=0&traffic=0');
  const choice = await page.evaluate(() => window.__sim.choice());
  expect(choice.style).toBe('classic');
  expect(problems).toEqual([]);
});

// Every place on the map screen: arrive, walk, and hold the Detailed budgets there. A few places to a game, so that no one
// test is long on a machine that draws on its processor.
const { tileRange, tileSize } = JSON.parse(readFileSync(new URL('../../public/data/manifest.json', import.meta.url), 'utf8'));
const world = { minX: tileRange.tx0 * tileSize, maxX: (tileRange.tx1 + 1) * tileSize, minZ: tileRange.tz0 * tileSize, maxZ: (tileRange.tz1 + 1) * tileSize };
const PER_TOUR = 2;
const tours = ['campus', 'town'].flatMap(area => {
  const places = listedPlaces(PLACES, projector, world).filter(p => p.area === area);
  return Array.from({ length: Math.ceil(places.length / PER_TOUR) }, (_, i) =>
    ({ name: `${area} tour ${i + 1}`, places: places.slice(i * PER_TOUR, (i + 1) * PER_TOUR) }));
});

for (const tour of tours) test(tour.name, async ({ page }) => {
  test.setTimeout(360_000); // CI draws on its processor and is several times slower than a laptop
  const problems = watch(page);
  await boot(page, './?style=classic&quality=detailed');
  await page.evaluate(() => window.__sim.setDrawing(false)); // each place is drawn by step
  expect((await page.evaluate(() => window.__sim.choice())).profile).toBe('detailed');
  for (const place of tour.places) {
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

test('a lost graphics context frees the mouse, and Reload works', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  // Whether the capture is granted depends on the renderer, so the call to let it go is watched too.
  await page.evaluate(() => {
    const real = document.exitPointerLock.bind(document);
    window.__exits = 0;
    document.exitPointerLock = () => { window.__exits++; real(); };
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('#error')).toBeVisible();
  expect(await page.evaluate(() => window.__exits)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await expect(page.locator('#reload')).toBeFocused();
  await page.click('#reload');
  await page.waitForFunction(() => window.__sim && window.__exits === undefined, null, { timeout: 60_000 }); // a new page
});

test('a map that cannot be downloaded says so in plain words', async ({ page }) => {
  await page.route('**/data/manifest.json', route => route.fulfill({ status: 404 }));
  await page.goto('./?people=0&traffic=0');
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error-text')).toHaveText('The map could not be downloaded. Check your connection and reload.');
  await expect(page.locator('#reload')).toBeVisible();
  await expect(page.locator('#btn-camera')).toBeHidden();
});

test('a main script that does not load shows the error panel, and Reload works', async ({ page }) => {
  await page.route('**/assets/*.js', route => route.fulfill({ status: 404 }));
  await page.goto('./?people=0&traffic=0');
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error')).toContainText('did not load');
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#start')).toBeHidden();
  await page.unroute('**/assets/*.js');
  await page.click('#reload');
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await expect(page.locator('#error')).toBeHidden();
});

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });
  test('the page says it is needed', async ({ page }) => {
    await page.goto('./?people=0&traffic=0');
    await expect(page.locator('#no-script')).toBeVisible(); // a locator by text skips what is inside <noscript>
    await expect(page.locator('#no-script')).toContainText('This game needs JavaScript.');
  });
});

test('a held key is let go when the window loses focus', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  const step = n => page.evaluate(k => { window.__sim.step(k); return window.__sim.state(); }, n);
  await page.keyboard.down('KeyW');
  const a = await step(1), b = await step(30);
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(0.5);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const c = await step(60), d = await step(60); // time to come to a stop, then stay there
  expect(Math.hypot(d.x - c.x, d.z - c.z)).toBeLessThan(0.01);
});
