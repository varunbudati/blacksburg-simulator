import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';

const projector = makeProjector(JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8')));

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

async function boot(page) {
  await page.goto('./');
  await page.waitForFunction(() => window.__sim, null, { timeout: 30_000 });
  await page.evaluate(() => window.__sim.ready);
  await page.evaluate(() => window.__sim.settled());
}

// Start the game, with the pointer capture calls counted and never really made.
async function start(page, isMobile) {
  await page.evaluate(() => {
    window.__locks = { exit: 0, request: 0 };
    document.exitPointerLock = () => { window.__locks.exit++; };
    document.getElementById('game').requestPointerLock = () => { window.__locks.request++; return Promise.resolve(); };
  });
  if (isMobile) await page.tap('#start .go');
  else await page.click('#start .go');
}

const openMap = (page, isMobile) => (isMobile ? page.tap('#btn-map') : page.keyboard.press('KeyM'));
const state = page => page.evaluate(() => window.__sim.state());
const minimap = page => page.evaluate(() => document.getElementById('minimap').toDataURL());
const focusInMap = page => page.evaluate(() => document.getElementById('map').contains(document.activeElement));

test('minimap draws', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#minimap')).toBeVisible();
  // Not blank: it holds several colours.
  const colours = () => page.evaluate(() => {
    const c = document.getElementById('minimap'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size;
  });
  await expect.poll(colours).toBeGreaterThan(5);
  const before = await minimap(page);
  await page.evaluate(() => window.__sim.teleport('lane'));
  await expect.poll(() => minimap(page)).not.toBe(before);
  // It lets a finger or a click through to the game.
  const under = await page.evaluate(() => {
    const r = document.getElementById('minimap').getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id;
  });
  expect(under).not.toBe('minimap');
});

test('without the overview the minimap stays hidden and the places are still listed', async ({ page, isMobile }) => {
  await page.route('**/data/overview.json*', route => route.abort());
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#map-places button')).toHaveCount(9);
  await expect(page.locator('#minimap')).toBeHidden();
});

test('map opens', async ({ page, isMobile }) => {
  const problems = watch(page);
  await boot(page);
  if (!isMobile) await page.keyboard.press('KeyM'); // before the game has started, M does nothing
  await page.evaluate(() => window.__sim.step(2));
  await expect(page.locator('#map')).toBeHidden();
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  expect(await page.evaluate(() => window.__locks.exit)).toBe(1);
  await expect(page.locator('#credit')).toBeVisible();
  const [map, credit] = await Promise.all([page.locator('#map').boundingBox(), page.locator('#credit').boundingBox()]);
  expect(map.y + map.height).toBeLessThanOrEqual(credit.y + 0.5);
  await expect(page.locator('#map-pins button')).toHaveCount(9);
  // The player's arrow lies over the pins (arrivals are close to them), is drawn, and lets a click through.
  const me = await page.evaluate(() => {
    const c = document.getElementById('map-me'), r = c.getBoundingClientRect();
    const painted = c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
    const pins = document.getElementById('map-pins');
    return { painted, above: !!(pins.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING), events: getComputedStyle(c).pointerEvents, width: r.width };
  });
  expect(me).toEqual({ painted: true, above: true, events: 'none', width: 28 });
  // Focus is in the dialog and Tab keeps it there.
  await expect.poll(() => focusInMap(page)).toBe(true);
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab');
    expect(await focusInMap(page)).toBe(true);
  }
  expect(problems).toEqual([]);
});

test('list teleports', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  const item = page.locator('#map-places button', { hasText: 'Burruss Hall' });
  if (isMobile) await item.tap();
  else await item.click();
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden();
  const p = PLACES.find(q => q.id === 'burruss'), [x, z] = projector.toWorld(p.lat, p.lon);
  await expect.poll(async () => { const s = await state(page); return Math.hypot(s.x - x, s.z - z); }).toBeLessThan(100);
  const s = await state(page);
  expect(await page.evaluate(([a, b]) => window.__sim.inside(a, b), [s.x, s.z])).toBe(false);
  // The view faces the building.
  const facing = Math.atan2(x - s.x, s.z - z);
  expect(Math.abs(s.viewYaw - facing)).toBeLessThan(0.01);
  expect(Math.abs(s.yaw - facing)).toBeLessThan(0.01);
  // Back in the game; a mouse click tries to capture the pointer again, a tap does not.
  expect(await page.evaluate(() => document.activeElement.id)).toBe('game');
  expect(await page.evaluate(() => window.__locks.request)).toBe(isMobile ? 0 : 2); // the start click was the first
});

test('a pin can be chosen like its button, and a second choice is ignored', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  const pin = page.locator('#map-pins button[data-place="duck-pond"]');
  if (isMobile) await pin.tap();
  else await pin.click();
  await page.evaluate(() => window.__sim.teleport('lane')); // while the first is under way, or just after
  await expect(page.locator('#loading')).toBeHidden();
});

test('a second choice while one is under way is ignored', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => Promise.all([window.__sim.teleport('duck-pond'), window.__sim.teleport('lane')]));
  const p = PLACES.find(q => q.id === 'duck-pond'), [x, z] = projector.toWorld(p.lat, p.lon);
  const s = await state(page);
  expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(150);
});

test('every place works', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  for (const { id } of PLACES) {
    const r = await page.evaluate(async id => {
      await window.__sim.teleport(id);
      const s = window.__sim.state();
      return { y: s.y, inside: window.__sim.inside(s.x, s.z), cover: window.__sim.coverAt(s.x, s.z) };
    }, id);
    expect(r.inside, id).toBe(false);
    expect(r.cover, id).not.toBe('water');
    expect(Number.isFinite(r.y), id).toBe(true);
  }
  expect(problems).toEqual([]);
});

test('the player stands still while the map is open, and keys must be pressed again', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  const step = n => page.evaluate(k => { window.__sim.step(k); return window.__sim.state(); }, n);
  if (isMobile) {
    await page.evaluate(() => window.__sim.setIntent({ moveZ: 1 }));
  } else {
    await page.keyboard.down('KeyW');
    const a = await state(page);
    const b = await step(30);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(0.5);
  }
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  const a = await step(60); // long enough to come to a stop
  const b = await step(60);
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.01);
  if (isMobile) return;
  await page.keyboard.press('Escape');
  await page.keyboard.down('KeyW'); // the auto-repeat of the key that is still held
  const c = await step(60);
  expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeLessThan(0.01);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyW');
  const d = await step(60);
  expect(Math.hypot(d.x - c.x, d.z - c.z)).toBeGreaterThan(1);
});

test('closes', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  if (isMobile) await page.tap('#map-close');
  else await page.keyboard.press('Escape');
  await expect(page.locator('#map')).toBeHidden();
  if (isMobile) return;
  // M closes it too, and so does the close button; only the mouse click asks for the pointer again.
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeHidden();
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeVisible();
  expect(await page.evaluate(() => window.__locks.request)).toBe(1);
  await page.click('#map-close');
  await expect(page.locator('#map')).toBeHidden();
  expect(await page.evaluate(() => window.__locks.request)).toBe(2);
});

test('the map screen takes a tap while another finger is down, and scrolls on a short screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await boot(page);
  await start(page, true);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const centre = async selector => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const stick = { id: 1, x: 80, y: 600 };
  await touch('touchStart', [stick]);
  const tapWith = async selector => {
    const p = { id: 2, ...(await centre(selector)) };
    await touch('touchStart', [stick, p]);
    await touch('touchEnd', [p]);
  };
  await tapWith('#btn-map');
  await expect(page.locator('#map')).toBeVisible();
  await tapWith('#map-close');
  await expect(page.locator('#map')).toBeHidden();
  await touch('touchEnd', []);
  await page.setViewportSize({ width: 740, height: 360 });
  await page.tap('#btn-map');
  const last = page.locator('#map-places button').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(page.locator('#credit')).toBeInViewport();
});
