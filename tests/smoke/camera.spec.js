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

const view = page => page.evaluate(() => { const s = window.__sim.state(); return { mode: s.mode, visible: s.avatarVisible, x: s.x, z: s.z }; });

test('V switches between third and first person, and the figure hides', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  expect(await view(page)).toMatchObject({ mode: 'third', visible: true });
  await page.keyboard.press('v');
  await expect.poll(() => view(page)).toMatchObject({ mode: 'first', visible: false });
  await page.keyboard.press('v');
  await expect.poll(() => view(page)).toMatchObject({ mode: 'third', visible: true });
  expect((await page.evaluate(() => window.__sim.stats())).glError).toBe(0);
});

test('the on-screen button toggles too, by mouse and by keyboard, without moving the player', async ({ page }) => {
  await boot(page);
  const start = await view(page);
  await expect(page.locator('#btn-camera')).toBeHidden();
  await page.keyboard.press('v'); // before the game starts V still switches the view, and does not start the game
  await expect(page.locator('#start')).toBeVisible();
  await expect.poll(() => view(page)).toMatchObject({ mode: 'first', visible: false });
  await page.keyboard.press('v');
  await expect.poll(() => view(page)).toMatchObject({ mode: 'third', visible: true });
  await page.click('#start');
  await expect(page.locator('#btn-camera')).toBeVisible();
  await page.evaluate(() => document.exitPointerLock?.()); // while the mouse is captured the cursor is hidden: Esc frees it
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await page.click('#btn-camera');
  expect(await page.evaluate(() => document.pointerLockElement === null), 'the button does not capture the mouse').toBe(true);
  await expect.poll(() => view(page)).toMatchObject({ mode: 'first', visible: false });
  await page.locator('#btn-camera').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => view(page)).toMatchObject({ mode: 'third', visible: true });
  await expect(page.locator('#btn-camera')).not.toBeFocused(); // the keys go back to the game: a later Space does not press it again
  await page.evaluate(() => window.__sim.step(30));
  const end = await view(page);
  expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeLessThan(0.01);
});

test('the figure is one draw call and under 1,500 triangles', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.step(2));
  const third = await page.evaluate(() => window.__sim.stats());
  await page.evaluate(() => window.__sim.setIntent({ toggleCamera: true }));
  await page.evaluate(() => { window.__sim.step(1); window.__sim.setIntent(null); });
  const first = await page.evaluate(() => window.__sim.stats());
  expect(third.calls - first.calls).toBe(1);
  expect(third.triangles - first.triangles).toBeLessThan(1500);
});

test('a held toggle intent flips once, and the button reports its state', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__sim.setIntent({ toggleCamera: true }));
  await page.evaluate(() => window.__sim.step(5));
  await page.evaluate(() => window.__sim.setIntent(null));
  expect(await view(page)).toMatchObject({ mode: 'first', visible: false });
  await expect(page.locator('#btn-camera')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__sim.setIntent({ toggleCamera: true }));
  await page.evaluate(() => window.__sim.step(4));
  await page.evaluate(() => window.__sim.setIntent(null));
  expect(await view(page)).toMatchObject({ mode: 'third', visible: true });
  await expect(page.locator('#btn-camera')).toHaveAttribute('aria-pressed', 'false');
});

test('two quick presses in one frame flip twice', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  await page.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' })); });
  await page.evaluate(() => window.__sim.step(3));
  expect(await view(page)).toMatchObject({ mode: 'third', visible: true });
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' })));
  await expect.poll(() => view(page)).toMatchObject({ mode: 'first', visible: false });
});

test('the figure’s legs swing while it walks', async ({ page }) => {
  await boot(page);
  await page.click('#start');
  const legs = await page.evaluate(() => {
    window.__sim.setIntent({ moveZ: 1 });
    const out = [];
    for (let i = 0; i < 12; i++) { window.__sim.step(7); out.push(window.__sim.state().swing.slice(0, 2)); }
    return out;
  });
  for (const leg of [0, 1]) {
    const angles = legs.map(l => l[leg]);
    expect(Math.max(...angles) - Math.min(...angles), `leg ${leg}, radians`).toBeGreaterThan(0.3);
  }
});
