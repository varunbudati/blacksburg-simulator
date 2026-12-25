import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PLACES, listedPlaces, viewPins } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';
import { ARRIVE } from '../../src/landmarks/lane-stadium-plan.js';
import style from '../../src/styles/classic.js';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const projector = makeProjector(json('../../world.config.json'));
const { tileRange: r, tileSize } = json('../../public/data/manifest.json');
const world = { minX: r.tx0 * tileSize, maxX: (r.tx1 + 1) * tileSize, minZ: r.tz0 * tileSize, maxZ: (r.tz1 + 1) * tileSize };
const listed = listedPlaces(PLACES, projector, world);

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// Most of the tests here wait for frames, and without a graphics card a large one is slow: a smaller desktop window, still
// tall enough for the desktop layout.
async function boot(page) {
  if (page.viewportSize().width > 800) await page.setViewportSize({ width: 800, height: 520 });
  await page.goto('./?style=classic');
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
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
const project = id => { const p = PLACES.find(q => q.id === id); return projector.toWorld(p.lat, p.lon); };
const fromPlace = async (page, id) => { const [x, z] = project(id), s = await state(page); return Math.hypot(s.x - x, s.z - z); };
const choose = async (locator, isMobile) => { if (isMobile) await locator.tap(); else await locator.click(); };

// Real multi-touch through the DevTools protocol: each event lists the finger it is about, or all that are down.
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const centre = async selector => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  // Tap a button with a second finger while `held` stays down.
  const tapBeside = async (held, selector) => {
    const p = { id: 2, ...(await centre(selector)) };
    await touch('touchStart', [held, p]);
    await touch('touchEnd', [p]);
  };
  return { touch, tapBeside };
}

const focusInMap = page => page.evaluate(() => document.getElementById('map').contains(document.activeElement));

// The world points read off the minimap: a building 90 m away, and grass where a mirrored or wrongly turned picture would
// look for it (picked from overview.json: each has 5 m of one kind all round).
const EYE = [-100, -130], OFF = [-72, -54];
const SAMPLES = [
  [OFF[0], OFF[1], 'building'], [-OFF[0], -OFF[1], 'grass'], [-OFF[0], OFF[1], 'grass'], [OFF[0], -OFF[1], 'grass'],
];

// The palette kinds at those points, as the minimap draws them with the view turned to `yaw`.
const read = (page, yaw) => page.evaluate(({ samples, yaw, colours }) => {
  const c = document.getElementById('minimap'), ctx = c.getContext('2d');
  const k = c.width / 300; // canvas pixels per metre: it shows 300 m across
  return samples.map(([dx, dz]) => {
    const x = c.width / 2 + (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * k;
    const y = c.height / 2 + (-dx * Math.sin(yaw) + dz * Math.cos(yaw)) * k;
    const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    const near = Object.keys(colours).find(n => [0, 1, 2].every(i => Math.abs(parseInt(colours[n].slice(1 + 2 * i, 3 + 2 * i), 16) - d[i]) <= 6));
    return near ?? `rgb(${d[0]},${d[1]},${d[2]})`;
  });
}, { samples: SAMPLES, yaw, colours: { building: style.palette.building, grass: style.palette.grass } });

// The land of a whole town takes many frames to build, and without a graphics card a frame is slow.
test.describe.configure({ timeout: 300_000 });

test('minimap draws', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await expect(page.locator('#minimap')).toBeVisible();
  await page.evaluate(([x, z]) => window.__sim.teleport(x, z), EYE);
  const s = await state(page);
  expect(Math.hypot(s.x - EYE[0], s.z - EYE[1])).toBeLessThan(0.01);
  for (const yaw of [0, Math.PI / 2]) {
    await page.evaluate(a => window.__sim.look(a, 0), yaw);
    await expect.poll(() => read(page, yaw), { message: `view turned to ${yaw}` }).toEqual(SAMPLES.map(p => p[2]));
  }
  // It lets a finger or a click through to the game.
  const under = await page.evaluate(() => {
    const r = document.getElementById('minimap').getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id;
  });
  expect(under).not.toBe('minimap');
  // On a short screen it is smaller, drawn at that size, and still turns with the view.
  await page.setViewportSize({ width: 844, height: 390 });
  const sized = () => page.evaluate(() => {
    const c = document.getElementById('minimap');
    return [c.clientWidth, c.width / Math.min(devicePixelRatio, 2)];
  });
  await expect.poll(sized).toEqual([110, 110]);
  for (const yaw of [0, Math.PI / 2]) {
    await page.evaluate(a => window.__sim.look(a, 0), yaw);
    await expect.poll(() => read(page, yaw), { message: `small, view turned to ${yaw}` }).toEqual(SAMPLES.map(p => p[2]));
  }
});

test('the minimap and the buttons wait for the game to start', async ({ page, isMobile }) => {
  await boot(page);
  const hud = ['#minimap', '#btn-camera', '#btn-map'];
  for (const id of hud) await expect(page.locator(id)).toBeHidden();
  await start(page, isMobile);
  for (const id of hud) await expect(page.locator(id)).toBeVisible();
});

test('the overview is asked for with the data version', async ({ page }) => {
  const asked = [];
  page.on('request', r => { if (r.url().includes('/data/overview.json')) asked.push(r.url()); });
  await boot(page);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatch(/overview\.json\?v=./);
});

test('without the overview the minimap stays hidden and the places are still listed', async ({ page, isMobile }) => {
  await page.route('**/data/overview.json*', route => route.abort());
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#map-places > ol button')).toHaveCount(listed.length);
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
  await expect(page.locator('#map-pins button')).toHaveCount(viewPins(listed, 'campus', projector).length);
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

test('the view button switches between Campus and Town', async ({ page, isMobile }) => {
  const problems = watch(page);
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile); // the spawn is on campus
  const button = page.locator('#map-view'), pins = page.locator('#map-pins button');
  await expect(button).toBeInViewport({ ratio: 1 });
  // Its name holds both of the words it shows, so it can be asked for by either.
  await expect(button).toHaveAccessibleName('Campus and downtown shown. Switch to Town');
  await expect(pins).toHaveCount(viewPins(listed, 'campus', projector).length);
  const picture = () => page.evaluate(() => document.getElementById('map-canvas').toDataURL());
  const campus = await picture();
  await choose(button, isMobile);
  await expect(button).toHaveAccessibleName('Town shown. Switch to Campus and downtown');
  await expect(pins).toHaveCount(viewPins(listed, 'town', projector).length);
  await expect(pins.first()).toHaveText('Campus');
  // The canvas has the shape of the whole area.
  const box = await page.locator('#map-canvas').boundingBox();
  expect(box.width / box.height).toBeCloseTo((world.maxX - world.minX) / (world.maxZ - world.minZ), 1);
  // The list is the same in both views, under its two headings.
  await expect(page.locator('#map-places > h3')).toHaveText(['Campus', 'Town']);
  await expect(page.locator('#map-places > ol button')).toHaveCount(listed.length);
  await choose(button, isMobile);
  await expect(button).toHaveAccessibleName('Campus and downtown shown. Switch to Town');
  await expect.poll(picture).toBe(campus);
  expect(problems).toEqual([]);
});

test('a player outside the view has no arrow on it', async ({ page, isMobile }) => {
  // The area is made wider to the east than the first view, so that there is somewhere outside it to stand.
  await page.route('**/data/manifest.json*', async route => {
    const manifest = await (await route.fetch()).json();
    manifest.tileRange.tx1 += 4;
    await route.fulfill({ json: manifest });
  });
  await boot(page);
  await start(page, isMobile);
  await page.evaluate(x => window.__sim.teleport(x, 0), world.maxX + 500);
  await openMap(page, isMobile); // on Town, which holds the player
  const me = page.locator('#map-me'), button = page.locator('#map-view');
  await expect(me).toBeVisible();
  await choose(button, isMobile);
  await expect(me).toBeHidden();
  await choose(button, isMobile);
  await expect(me).toBeVisible();
});

test('list teleports', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  const item = page.locator('#map-places > ol button', { hasText: 'Burruss Hall' });
  if (isMobile) await item.tap();
  else await item.click();
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 }); // the player moves when the area is there
  const p = PLACES.find(q => q.id === 'burruss'), [x, z] = projector.toWorld(p.lat, p.lon);
  // Burruss Hall's own arrival stands far enough out to show the whole tower: about 112 m from the pin in its middle.
  await expect.poll(async () => { const s = await state(page); return Math.hypot(s.x - x, s.z - z); }).toBeLessThan(120);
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

test('a pin can be chosen like its button', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map-pins')).toHaveAttribute('aria-hidden', 'true'); // the list is the accessible way
  await choose(page.locator('#map-pins button[data-place="duck-pond"]'), isMobile);
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 }); // the player moves when the area is there
  await expect.poll(() => fromPlace(page, 'duck-pond')).toBeLessThan(150);
});

test('a second choice while one is under way is ignored', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => Promise.all([window.__sim.teleport('duck-pond'), window.__sim.teleport('lane')]));
  const p = PLACES.find(q => q.id === 'duck-pond'), [x, z] = projector.toWorld(p.lat, p.lon);
  const s = await state(page);
  expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(150);
});

// Every place is a distant load, so they are shared out: no one test is long on a machine that draws on its processor.
for (const area of ['campus', 'town']) for (const half of [0, 1]) test(`every ${area} place works, ${half + 1} of 2`, async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  for (const { id } of listed.filter(p => p.area === area).filter((_, i) => i % 2 === half)) {
    await page.evaluate(() => window.__sim.teleport(700, 700)); // far from every place, so a jump that did nothing shows
    const r = await page.evaluate(async id => {
      await window.__sim.teleport(id);
      const s = window.__sim.state();
      return { y: s.y, inside: window.__sim.inside(s.x, s.z), cover: window.__sim.coverAt(s.x, s.z) };
    }, id);
    expect(r.inside, id).toBe(false);
    expect(r.cover, id).not.toBe('water');
    expect(Number.isFinite(r.y), id).toBe(true);
    expect(await fromPlace(page, id), id).toBeLessThan(150);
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

test('opening the map stops the player at once', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await page.evaluate(() => window.__sim.setIntent({ moveZ: 1, run: true }));
  // All in one go, so that no frame runs between the reading, the opening and the steps.
  const [before, after] = await page.evaluate(() => {
    window.__sim.step(60);
    const before = window.__sim.state();
    document.getElementById('btn-map').click();
    window.__sim.step(60);
    return [before, window.__sim.state()];
  });
  expect(Math.hypot(before.vx, before.vz)).toBeGreaterThan(3);
  await expect(page.locator('#map')).toBeVisible();
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.001);
  expect(Math.hypot(after.vx, after.vz)).toBe(0);
});

test('a stick held while the map opens and closes does nothing until it is pressed again', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await boot(page);
  await start(page, true);
  await page.evaluate(() => window.__sim.look(0, 0));
  const { touch, tapBeside } = await fingers(page);
  const moved = async () => {
    const a = await state(page);
    const b = await page.evaluate(() => { window.__sim.step(60); return window.__sim.state(); });
    return Math.hypot(b.x - a.x, b.z - a.z);
  };
  const stick = { id: 1, x: 80, y: 600 }, pushed = { id: 1, x: 80, y: 544 };
  await touch('touchStart', [stick]);
  await touch('touchMove', [pushed]);
  expect(await moved()).toBeGreaterThan(2);
  await tapBeside(pushed, '#btn-map');
  await expect(page.locator('#map')).toBeVisible();
  await tapBeside(pushed, '#map-close');
  await expect(page.locator('#map')).toBeHidden();
  await touch('touchMove', [{ id: 1, x: 80, y: 540 }]);
  expect(await moved()).toBeLessThan(0.001);
  await touch('touchEnd', []);
  await touch('touchStart', [stick]);
  await touch('touchMove', [pushed]);
  expect(await moved()).toBeGreaterThan(2);
});

test('the map does not open until the first loading is over', async ({ page, isMobile }) => {
  await page.route('**/data/t/**', async route => { await new Promise(r => setTimeout(r, 800)); await route.continue(); });
  await page.goto('./?style=classic');
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.keyboard.press('Enter'); // starts the game behind the loading screen
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#loading')).toBeVisible();
  await expect(page.locator('#btn-map')).toBeHidden();
  await page.keyboard.press('KeyM');
  await page.evaluate(() => window.__sim.step(2));
  await expect(page.locator('#map')).toBeHidden();
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await expect(page.locator('#btn-map')).toBeVisible();
  await page.evaluate(() => document.exitPointerLock()); // Enter captured the pointer, which would take the tap
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
});

test('during a jump the map stays shut and only the jump is announced', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await page.route('**/data/t/**', async route => { await new Promise(r => setTimeout(r, 1000)); await route.continue(); });
  await openMap(page, isMobile);
  await choose(page.locator('#map-places > ol button', { hasText: 'Lane Stadium' }), isMobile);
  await expect(page.locator('#loading')).toBeVisible();
  await expect(page.locator('#status')).toHaveText('Going to Lane Stadium');
  await expect(page.locator('#btn-map')).toBeHidden();
  await page.keyboard.press('KeyM');
  await page.evaluate(() => window.__sim.step(2));
  await expect(page.locator('#map')).toBeHidden();
  expect(await page.locator('#area-loading').isVisible()).toBe(false);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#btn-map')).toBeVisible();
  const at = await state(page); // at the stadium's own arrival, not the map's point
  expect(Math.hypot(at.x - ARRIVE.x, at.z - ARRIVE.z)).toBeLessThan(1);
});

test('a place whose tiles cannot be loaded is not gone to', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await page.route('**/data/t/**', route => route.abort());
  const a = await state(page);
  await openMap(page, isMobile);
  await choose(page.locator('#map-places > ol button', { hasText: 'Lane Stadium' }), isMobile);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#toast')).toContainText('Lane Stadium');
  const b = await state(page);
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.5);
});

test('once the error panel is up there is no map', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map')).toBeVisible();
  await page.evaluate(() => document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#btn-map')).toBeHidden();
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(200);
  await expect(page.locator('#map')).toBeHidden();
});

test('the arrow covers no pin, standing right on a place', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile); // the spawn is the Drillfield pin
  await expect(page.locator('#map')).toBeVisible();
  const nearest = await page.evaluate(() => {
    const centre = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const [x, y] = centre(document.getElementById('map-me'));
    return Math.min(...[...document.querySelectorAll('#map-pins button')].map(p => { const [a, b] = centre(p); return Math.hypot(x - a, y - b); }));
  });
  expect(nearest).toBeGreaterThanOrEqual(17);
  expect(nearest).toBeLessThan(30); // and still beside it
});

test('on a short screen the list scrolls and Close stays in view', async ({ page, isMobile }) => {
  await boot(page);
  await start(page, isMobile);
  await page.setViewportSize({ width: 740, height: 360 });
  await openMap(page, isMobile);
  const last = page.locator('#map-places button:visible').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#map-close')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#credit')).toBeInViewport();
  // The list scrolls inside the panel, not the whole screen with it.
  expect(await page.evaluate(() => { const m = document.getElementById('map'); return m.scrollHeight - m.clientHeight; })).toBeLessThanOrEqual(0);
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

test('the map screen takes a tap while another finger is down', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await boot(page);
  await start(page, true);
  const { touch, tapBeside } = await fingers(page);
  const stick = { id: 1, x: 80, y: 600 };
  await touch('touchStart', [stick]);
  await tapBeside(stick, '#btn-map');
  await expect(page.locator('#map')).toBeVisible();
  await tapBeside(stick, '#map-close');
  await expect(page.locator('#map')).toBeHidden();
  await touch('touchEnd', []);
});

// ---- The places to eat ------------------------------------------------------------------------------------------------
// A made-up food file, served in the place of the shipped one: no test names a real business. The arrivals are real spots
// before real doors, taken from the shipped file.

const shipped = json('../../public/data/food.json').spots.filter(s => s[2] === 'downtown');
// [name, kind, area, where, x, z, ax, az, yaw, group]
const made = (name, area, i, group = '') => {
  const [, , , , x, z, ax, az, yaw] = shipped[i % shipped.length];
  return [name, 'cafe', area, '', x, z, ax, az, yaw, group];
};
const two = i => String(i).padStart(2, '0');
const FOOD = {
  v: 1,
  date: '2026-12-24',
  spots: [
    made('Test Counter', 'campus', 0, 'Made-up Hall'), made('Test Bakery', 'campus', 1, 'Made-up Hall'),
    made('Test Grill', 'campus', 2, 'Made-up Hall'), made('Test Cart', 'campus', 3),
    ...Array.from({ length: 30 }, (_, i) => made(`Test Diner ${two(i + 1)}`, 'downtown', i)),
  ],
};
const eat = page => page.route('**/data/food.json*', route => route.fulfill({ json: FOOD }));
const area = (page, id) => page.locator(`#map-food button[data-area="${id}"]`);
const row = (page, name) => page.locator('#map-food button', { hasText: name });
const picture = page => page.evaluate(() => document.getElementById('map-canvas').toDataURL());

async function openFood(page, isMobile) {
  await eat(page);
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map-food h3')).toHaveText('Food');
}

test('food is closed at first', async ({ page, isMobile }) => {
  const problems = watch(page);
  await openFood(page, isMobile);
  await expect(page.locator('#map-food button:visible')).toHaveText([/^Campus\s*4$/, /^Downtown\s*30$/]);
  for (const id of ['campus', 'downtown']) await expect(area(page, id)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#map-food')).toContainText('From OpenStreetMap, 24 December 2026');
  await expect(page.locator('#map-view')).toHaveAttribute('data-view', 'campus');
  expect(problems).toEqual([]);
});

test('opening Downtown lists names and shows the date, and its picture', async ({ page, isMobile }) => {
  const problems = watch(page);
  await openFood(page, isMobile);
  const campus = await picture(page), button = page.locator('#map-view');
  await choose(area(page, 'downtown'), isMobile);
  await expect(area(page, 'downtown')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page, 'Test Diner 01')).toBeVisible();
  await expect(row(page, 'Test Diner 30')).toBeVisible();
  await expect(row(page, 'Test Cart')).toBeHidden();
  await expect(page.locator('#map-food')).toContainText('From OpenStreetMap, 24 December 2026');
  await expect(page.locator('#map-pins button')).toHaveCount(0);
  await expect.poll(() => picture(page)).not.toBe(campus);
  // one area at a time
  await choose(area(page, 'campus'), isMobile);
  await expect(area(page, 'downtown')).toHaveAttribute('aria-expanded', 'false');
  await expect(row(page, 'Test Diner 01')).toBeHidden();
  await expect(row(page, 'Test Cart')).toBeVisible();
  // the view button goes back to the view that was there
  await expect(button).toHaveAccessibleName('Campus food shown. Switch to Campus and downtown');
  await choose(button, isMobile);
  await expect(button).toHaveAttribute('data-view', 'campus');
  await expect(page.locator('#map-pins button')).toHaveCount(viewPins(listed, 'campus', projector).length);
  await expect.poll(() => picture(page)).toBe(campus);
  // and closes the list with it, so that the next press on the area brings its picture back
  await expect(area(page, 'campus')).toHaveAttribute('aria-expanded', 'false');
  await expect(row(page, 'Test Cart')).toBeHidden();
  // the triangle before an area's name is not part of what it is called
  await expect(area(page, 'campus')).toHaveAccessibleName(/^Campus/);
  // and closing the area does too
  await choose(area(page, 'campus'), isMobile);
  await expect(button).toHaveAttribute('data-view', 'food');
  await choose(area(page, 'campus'), isMobile);
  await expect(button).toHaveAttribute('data-view', 'campus');
  // Opened again, the screen has everything closed.
  await choose(area(page, 'downtown'), isMobile);
  await choose(page.locator('#map-close'), isMobile);
  await openMap(page, isMobile);
  await expect(area(page, 'downtown')).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toHaveAttribute('data-view', 'campus');
  expect(problems).toEqual([]);
});

test('a group row opens to its names', async ({ page, isMobile }) => {
  await openFood(page, isMobile);
  await choose(area(page, 'campus'), isMobile);
  const group = row(page, 'Made-up Hall');
  await expect(group).toHaveText(/^Made-up Hall\s*3$/);
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await expect(row(page, 'Test Grill')).toBeHidden();
  await choose(group, isMobile);
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Test Bakery', 'Test Counter', 'Test Grill']) await expect(row(page, name)).toBeVisible();
  await choose(group, isMobile);
  await expect(row(page, 'Test Grill')).toBeHidden();
});

test('choosing a place to eat lands at its arrival, facing the door', async ({ page, isMobile }) => {
  await openFood(page, isMobile);
  await choose(area(page, 'downtown'), isMobile);
  await choose(row(page, 'Test Diner 01'), isMobile);
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
  const [, , , , , , ax, az, yaw] = FOOD.spots.find(s => s[0] === 'Test Diner 01');
  const s = await state(page);
  expect(Math.hypot(s.x - ax, s.z - az)).toBeLessThan(0.5);
  for (const turned of [s.viewYaw, s.yaw]) expect(Math.abs(Math.atan2(Math.sin(turned - yaw), Math.cos(turned - yaw)))).toBeLessThan(0.01);
});

test('choosing a place to eat from a car brings the car, as any place does', async ({ page, isMobile }) => {
  await openFood(page, isMobile);
  await choose(page.locator('#map-close'), isMobile);
  const sat = await page.evaluate(async () => {
    await window.__sim.teleport(80, 87);
    await window.__sim.settled();
    return window.__sim.putCar('pickup', 77, 86.5, 1) && window.__sim.enter('pickup');
  });
  expect(sat).toBe(true);
  await page.evaluate(() => window.__sim.step(2));
  // the Map button, which a car has too
  if (isMobile) await page.tap('#btn-map');
  else await page.keyboard.press('KeyM');
  await choose(area(page, 'downtown'), isMobile);
  await choose(row(page, 'Test Diner 01'), isMobile);
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
  const [, , , , , , ax, az] = FOOD.spots.find(s => s[0] === 'Test Diner 01');
  const [me, car] = await page.evaluate(() => [window.__sim.state(), window.__sim.car()]);
  expect(car.mode).toBe('foot');
  expect(Math.hypot(me.x - ax, me.z - az)).toBeLessThan(0.5);
  expect(Math.hypot(car.x - ax, car.z - az), 'the pickup came along').toBeLessThan(150);
});

test('the food list works from the keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keys only');
  await openFood(page, false);
  const focused = () => page.evaluate(() => (document.activeElement.textContent ?? '').replace(/\s+/g, ' ').trim());
  const tabTo = async (start, key = 'Tab') => {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press(key);
      expect(await focusInMap(page)).toBe(true);
      if ((await focused()).startsWith(start)) return;
    }
    throw new Error(`Tab did not reach ${start}`);
  };
  // closed, the rows are not in the way: Tab goes on round from the last area to the view button
  await tabTo('Downtown');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement.id)).toBe('map-view');
  await tabTo('Downtown', 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(area(page, 'downtown')).toHaveAttribute('aria-expanded', 'true');
  await expect(area(page, 'downtown')).toBeFocused();
  await tabTo('Test Diner 30');
  await expect(row(page, 'Test Diner 30')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Space');
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 60_000 });
  expect(await page.evaluate(() => document.activeElement.id)).toBe('game');
});

test('the food list scrolls to the last name, on a screen held either way', async ({ page, isMobile }) => {
  await openFood(page, isMobile);
  if (!isMobile) await page.setViewportSize({ width: 1024, height: 600 });
  const upright = page.viewportSize(), sideways = { width: upright.height, height: upright.width };
  for (const size of isMobile ? [upright, sideways] : [upright]) {
    await page.setViewportSize(size);
    await page.evaluate(() => { document.getElementById('map-body').scrollTop = 0; });
    await choose(area(page, 'downtown'), isMobile);
    // opening it showed the first names without a scroll
    await expect(row(page, 'Test Diner 01')).toBeInViewport({ ratio: 1 });
    const last = row(page, 'Test Diner 30');
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#map-close')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => { const m = document.getElementById('map'); return m.scrollHeight - m.clientHeight; })).toBeLessThanOrEqual(0);
    // the picture stays while the names go by, beside them or above them, and covers none of them
    await expect(page.locator('#map-canvas')).toBeInViewport({ ratio: 0.9 });
    const clear = name => row(page, name).evaluate(b => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 3)); });
    expect(await clear('Test Diner 30')).toBe(true);
    await row(page, 'Test Diner 01').focus(); // back up, as Shift+Tab goes
    await expect.poll(() => clear('Test Diner 01')).toBe(true);
    await choose(area(page, 'downtown'), isMobile); // closed again, for the other way round
  }
});

test('the map works with no food file', async ({ page, isMobile }) => {
  await page.route('**/data/food.json*', route => route.fulfill({ status: 404, body: '' }));
  await boot(page);
  await start(page, isMobile);
  await openMap(page, isMobile);
  await expect(page.locator('#map-places > ol button')).toHaveCount(listed.length);
  await expect(page.locator('#map-places button')).toHaveCount(listed.length);
  await expect(page.locator('#map-food')).toHaveText('');
});

test('the view button shows its picture though the list was scrolled down', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'an upright phone only: elsewhere the picture stays beside the list');
  await openFood(page, isMobile);
  await choose(area(page, 'downtown'), isMobile);
  await row(page, 'Test Diner 30').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.getElementById('map-body').scrollTop)).toBeGreaterThan(200);
  await choose(page.locator('#map-view'), isMobile);
  await expect(page.locator('#map-view')).toHaveAttribute('data-view', 'campus');
  await expect(page.locator('#map-canvas')).toBeInViewport({ ratio: 0.9 });
});

test('a square window has the picture beside the list, and nothing of the upright layout', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a window can be made square');
  await openFood(page, isMobile);
  await page.setViewportSize({ width: 800, height: 800 });
  await choose(area(page, 'downtown'), isMobile);
  const [picture, list, head, button] = await Promise.all(['#map-canvas', '#map-places', '#map h2', '#map-view'].map(s => page.locator(s).boundingBox()));
  expect(list.x).toBeGreaterThanOrEqual(picture.x + picture.width);
  expect(button.y, 'the switch has no row of its own').toBeLessThan(head.y + head.height);
});
