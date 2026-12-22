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
