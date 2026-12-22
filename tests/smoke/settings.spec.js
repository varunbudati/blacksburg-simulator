import { test, expect } from '@playwright/test';

async function boot(page, url = './') {
  await page.goto(url);
  await ready(page);
}

async function ready(page) {
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
}

const choice = page => page.evaluate(() => window.__sim.choice());

async function choose(page, name) {
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name, exact: true }).click();
  await reloaded;
  await ready(page);
}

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

  await boot(page, './?quality=detailed&style=classic');
  await choose(page, 'Smooth');
  expect((await choice(page)).quality).toBe('smooth');
  expect(new URL(page.url()).search).toBe('?style=classic');
});

test('the choice goes into the address when storage is refused', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('refused'); }; });
  await boot(page);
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
      sides: [...new Set(window.__painted.filter(w => w > 200 && w < 600))],
    }));
    expect(got, quality).toEqual({ antialias, sides: [side] });
  }
});
