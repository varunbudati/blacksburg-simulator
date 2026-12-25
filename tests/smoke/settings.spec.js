import { test, expect } from '@playwright/test';
import { softwareRenderer } from './machine.js';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// Nobody walks in these (?people=0&traffic=0), but where the address is read back or a budget held: they say `people`.
async function boot(page, url = './', { people = false } = {}) {
  await page.goto(people ? url : `${url}${url.includes('?') ? '&' : '?'}people=0&traffic=0`);
  await ready(page);
}

async function ready(page) {
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
}

// Without a graphics card a frame of the Realistic look takes over a second at full size: its tests use a quarter of the
// pixels. The shape is the same, so the same things are in view.
const smallWindow = page => page.setViewportSize({ width: 640, height: 360 });

const choice = page => page.evaluate(() => window.__sim.choice());

async function choose(page, name) {
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name, exact: true }).click();
  await reloaded;
  await ready(page);
}

// Without a graphics card a frame is slow, and every test here waits for some.
test.describe.configure({ timeout: 300_000 });

// These tests begin in Classic. A machine with a graphics card would open in Realistic, so it says it draws in software,
// as CI does; first-look.spec.js tries the other side.
test.beforeEach(({ page }) => page.addInitScript(softwareRenderer));

test('smooth by link', async ({ page }) => {
  await boot(page, './?quality=smooth');
  expect((await choice(page)).profile).toBe('smooth');
  await page.evaluate(() => window.__sim.settled());
  expect((await page.evaluate(() => window.__sim.stats())).nearTiles).toBe(9);
});

test('the choice is kept', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => localStorage.setItem('blacksburg-simulator', JSON.stringify({ other: 1 })));
  await choose(page, 'Smooth');
  await expect(page.locator('#start')).toBeVisible(); // choosing does not start the game
  await boot(page);
  expect(await choice(page)).toMatchObject({ quality: 'smooth', profile: 'smooth' });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('blacksburg-simulator')))).toEqual({ other: 1, quality: 'smooth' });
  await expect(page.getByRole('button', { name: 'Smooth' })).toHaveAttribute('aria-pressed', 'true');

  await boot(page, './?quality=detailed&style=classic', { people: true });
  await choose(page, 'Smooth');
  expect((await choice(page)).quality).toBe('smooth');
  expect(new URL(page.url()).search).toBe('?style=classic');
});

test('the choice goes into the address when storage is refused', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('refused'); }; });
  await boot(page, './', { people: true });
  await choose(page, 'Smooth');
  expect(new URL(page.url()).search).toBe('?quality=smooth');
  expect(await choice(page)).toMatchObject({ quality: 'smooth', profile: 'smooth' });
});

test('Enter on a quality button chooses it and does not start the game', async ({ page }) => {
  await boot(page);
  await page.getByRole('button', { name: 'Detailed' }).focus();
  const reloaded = page.waitForEvent('load');
  await page.keyboard.press('Enter');
  await reloaded;
  await ready(page);
  await expect(page.locator('#start')).toBeVisible();
  expect((await choice(page)).quality).toBe('detailed');
});

test('auto on a laptop', async ({ page }) => {
  await boot(page);
  expect(await choice(page)).toMatchObject({ quality: 'auto', profile: 'detailed' });
  await page.evaluate(() => window.__sim.settled());
  expect((await page.evaluate(() => window.__sim.stats())).nearTiles).toBe(25);
});

test("the profile's antialias and ground paint size reach the game", async ({ page }) => {
  // note every canvas the page makes: the ground of each tile is painted on one, paintPx + 8 pixels square
  // (the canvas is emptied once it is on the graphics card, so the size is read when it is taken up)
  await page.addInitScript(() => {
    window.__painted = [];
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type === '2d') window.__painted.push(this.width);
      return real.call(this, type, ...rest);
    };
  });
  for (const [quality, antialias, side] of [['smooth', false, 264], ['detailed', true, 520]]) {
    await boot(page, `./?quality=${quality}`);
    await page.evaluate(() => window.__sim.settled());
    const got = await page.evaluate(() => ({
      antialias: document.getElementById('game').getContext('webgl2').getContextAttributes().antialias,
      sides: [...new Set(window.__painted.filter(w => w > 200 && w < 600 && w % 256 === 8))], // the map's pictures have other sizes
    }));
    expect(got, quality).toEqual({ antialias, sides: [side] });
  }
});

// the requests for what only the Realistic look uses: its own script chunk beside the page's one, and the sheet
function realisticRequests(page) {
  const urls = [];
  page.on('request', r => { if (/\/assets\/[^/]*\.js$|\/materials\//.test(r.url())) urls.push(r.url()); });
  return { scripts: () => urls.filter(u => u.endsWith('.js')).length, sheets: () => urls.filter(u => u.includes('/materials/')).length };
}

test('the look is kept', async ({ page }) => {
  test.slow(); // a load of each look
  await smallWindow(page);
  await boot(page, './?quality=smooth'); // fewer tiles to wait for
  expect((await choice(page)).style).toBe('classic');
  await choose(page, 'Realistic');
  await expect(page.locator('#start')).toBeVisible();
  await boot(page, './?quality=smooth');
  expect((await choice(page)).style).toBe('realistic');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('blacksburg-simulator')))).toEqual({ style: 'realistic' });
  await expect(page.getByRole('button', { name: 'Realistic' })).toHaveAttribute('aria-pressed', 'true');
});

test('the debug ray meets the Realistic buildings, after a jump', async ({ page }) => {
  test.slow(); // the Realistic look and a jump
  await smallWindow(page);
  await boot(page, './?style=realistic&quality=smooth');
  // the debug ray meets its buildings too: the ridge of a church that stands where it does in Classic
  const ridge = await page.evaluate(async () => {
    await window.__sim.teleport(564.6, 370);
    await window.__sim.settled();
    return window.__sim.topAt(564.55, 387.35);
  });
  expect(ridge).not.toBeNull();
  expect((await page.evaluate(() => window.__sim.stats())).glError).toBe(0);
});

test('Classic can be chosen again', async ({ page }) => {
  await smallWindow(page);
  await boot(page, './?style=realistic', { people: true });
  await choose(page, 'Classic');
  expect((await choice(page)).style).toBe('classic');
  expect(new URL(page.url()).search).toBe('');
});

test('Classic asks for no materials', async ({ page }) => {
  const asked = realisticRequests(page);
  await smallWindow(page);
  await boot(page);
  await page.evaluate(() => window.__sim.settled());
  // nor beside the hand-built landmarks, which have materials in the other look
  for (const place of ['burruss', 'war-memorial']) {
    await page.evaluate(async place => { await window.__sim.teleport(place); await window.__sim.settled(); }, place);
  }
  expect([asked.scripts(), asked.sheets()]).toEqual([1, 0]);
  await boot(page, './?style=realistic'); // the counting does see them when they are asked for
  expect(asked.scripts()).toBeGreaterThan(2);
  expect(asked.sheets()).toBe(3); // walls, ground and leaves
});

test('a failed sheet gives Classic', async ({ page }) => {
  await page.route('**/materials/walls.webp', route => route.fulfill({ status: 404 }));
  await boot(page, './?style=realistic');
  await expect(page.locator('#toast')).toHaveText('The materials could not be loaded, so this is the Classic look.');
  expect((await choice(page)).style).toBe('classic');
  await page.evaluate(() => window.__sim.settled());
  expect((await page.evaluate(() => window.__sim.stats())).glError).toBe(0);
});

// the picture at the start, and how many of its pixels differ from another one by more than a shade
const snap = page => page.evaluate(async () => { await window.__sim.settled(); return window.__sim.snap(); });
const changed = (page, one, two) => page.evaluate(async urls => {
  const [a, b] = await Promise.all(urls.map(async url => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  }));
  let n = a.length === b.length ? 0 : Infinity;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) n++;
  return n;
}, [one, two]);

test('a blocked ground sheet gives the Classic picture', async ({ page }) => {
  await boot(page, './?style=classic&quality=smooth');
  const classic = await snap(page);
  await page.route('**/materials/ground.webp', route => route.fulfill({ status: 404 }));
  await boot(page, './?style=realistic&quality=smooth');
  await expect(page.locator('#toast')).toHaveText('The materials could not be loaded, so this is the Classic look.');
  expect((await choice(page)).style).toBe('classic');
  expect(await changed(page, classic, await snap(page))).toBeLessThan(500);
});

test('the Realistic look casts shadows inside the frame budget', async ({ page }) => {
  test.slow();
  await smallWindow(page);
  await boot(page, './?style=realistic', { people: true });
  await snap(page);
  const s = await page.evaluate(() => window.__sim.stats());
  expect(s.glError).toBe(0);
  expect(s.shadowCalls).toBeGreaterThan(0);
  expect(s.calls + s.shadowCalls).toBeLessThanOrEqual(250);
  expect(s.triangles + s.shadowTriangles).toBeLessThanOrEqual(1_200_000);
});

test('a browser without AbortSignal.timeout gets the Realistic look', async ({ page }) => {
  await smallWindow(page);
  await page.addInitScript(() => { delete AbortSignal.timeout; delete AbortSignal.any; });
  await boot(page, './?style=realistic');
  expect((await choice(page)).style).toBe('realistic');
});

test('one failed tile is asked for again', async ({ page }) => {
  let failed = 0;
  await smallWindow(page);
  await page.route('**/data/t/1_1.json*', route => (failed++ ? route.continue() : route.fulfill({ status: 503 })));
  await boot(page, './?style=realistic');
  expect((await choice(page)).style).toBe('realistic');
  expect(failed).toBeGreaterThan(1);
});

test('a script that never arrives gives Classic', async ({ page }) => {
  await page.clock.install();
  let asked;
  const stalled = new Promise(resolve => { asked = resolve; });
  // the Realistic chunk is the page's second script: never answered
  await page.route(/\/assets\/[^/]*\.js$/, route => (/realistic/.test(route.request().url()) ? asked() : route.continue()));
  await page.goto('./?style=realistic&people=0&traffic=0');
  await stalled;
  await page.clock.fastForward(30_000);
  await ready(page);
  expect((await choice(page)).style).toBe('classic');
  await expect(page.locator('#toast')).toHaveText('The materials could not be loaded, so this is the Classic look.');
});

// The Worker that draws the ground maps is a download of its own. Without it the page draws them, and the picture is the
// same.
for (const [name, fail] of [['is missing', route => route.fulfill({ status: 404 })], ['never arrives', () => {}]]) {
  test(`the ground is drawn when its Worker ${name}`, async ({ page }) => {
    // at full size: in a small window the game may lower the size it draws at, and the two pictures could not be compared
    test.slow();
    await boot(page, './?style=realistic&quality=smooth&traffic=0');
    const usual = await snap(page);
    let asked = 0;
    await page.route(/ground-worker[^/]*\.js$/, route => { asked++; return fail(route); });
    await boot(page, './?style=realistic&quality=smooth&traffic=0');
    await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
    expect(asked).toBe(1);
    expect((await choice(page)).style).toBe('realistic');
    expect(await changed(page, usual, await snap(page))).toBeLessThan(500);
  });
}
