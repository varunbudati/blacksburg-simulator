import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

async function boot(page) {
  await page.goto('./?style=classic&people=0&traffic=0'); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

const state = page => page.evaluate(() => window.__sim.state());
const step = (page, n) => page.evaluate(k => { window.__sim.step(k); return window.__sim.state(); }, n);
const size = page => page.evaluate(() => [innerWidth, innerHeight]);
const travelled = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

// Real multi-touch through the DevTools protocol (Playwright's own touchscreen can only tap). A touch event lists every
// finger that is down, each with its id.
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const down = new Map();
  const send = type => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [...down].map(([id, [x, y]]) => ({ id, x, y })),
  });
  return {
    down: (id, x, y) => { down.set(id, [x, y]); return send('touchStart'); },
    move: (id, x, y) => { down.set(id, [x, y]); return send('touchMove'); },
    end: () => { down.clear(); return send('touchEnd'); },
    // Lift one finger and leave the others down.
    lift: id => {
      const [x, y] = down.get(id);
      down.delete(id);
      return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, x, y }] });
    },
    cancel: () => { down.clear(); return send('touchCancel'); },
  };
}

// Start the game and put a finger on the left, pushed 56 px up: a full stick.
async function walk(page) {
  await page.tap('#start .go');
  await page.evaluate(() => window.__sim.look(0, 0));
  const touch = await fingers(page);
  const [w, h] = await size(page);
  const x = Math.round(w * 0.2), y = Math.round(h * 0.7);
  await touch.down(1, x, y);
  await touch.move(1, x, y - 56);
  return { touch, x, y, w, h };
}

test('is a phone', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await expect(page.locator('#credit')).toBeVisible();
  await expect(page.locator('#start .go')).toContainText('Tap to play', { useInnerText: true });
  await expect(page.locator('#start')).toContainText('The Map button jumps to places.', { useInnerText: true });
  expect(await page.evaluate(() => window.__sim.choice().profile)).toBe('smooth');
  const buffer = await page.evaluate(() => { const c = document.getElementById('game'); return c.width * c.height; });
  expect(buffer).toBeLessThanOrEqual(1_200_000);
  expect(problems).toEqual([]);
});

test('stick moves', async ({ page }) => {
  await boot(page);
  const before = await state(page);
  await walk(page);
  await expect(page.locator('#touch .stick')).toBeVisible();
  const after = await step(page, 60);
  expect(before.z - after.z).toBeGreaterThan(2.5); // forward is north
  expect(Math.abs(after.x - before.x)).toBeLessThan(0.1);
});

test('a full push runs', async ({ page }) => {
  await boot(page);
  const { touch, x, y } = await walk(page);
  const speed = async () => { const s = await step(page, 90); return Math.hypot(s.vx, s.vz); };
  expect(await speed()).toBeCloseTo(3.6, 1);
  await touch.move(1, x, y - 110);
  expect(await speed()).toBeCloseTo(7.2, 1);
});

test('two fingers', async ({ page }) => {
  await boot(page);
  const { touch, w, h } = await walk(page);
  const first = await step(page, 30);
  await touch.down(2, w * 0.7, h * 0.5);
  await touch.move(2, w * 0.7 + 100, h * 0.5);
  const after = await step(page, 30);
  expect(after.viewYaw - first.viewYaw).toBeCloseTo(0.4, 2); // 100 px at 0.004 radians
  expect(travelled(first, after)).toBeGreaterThan(1);
  await expect(page.locator('#touch .stick')).toHaveCount(1);
  await touch.lift(2); // the look finger leaving does not let go of the stick
  const still = await step(page, 30);
  expect(travelled(after, still)).toBeGreaterThan(1);
  await touch.lift(1);
  const stopped = await step(page, 30);
  expect(Math.hypot(stopped.vx, stopped.vz)).toBeLessThan(0.05);
});

test('cancel resets', async ({ page }) => {
  await boot(page);
  const { touch } = await walk(page);
  await step(page, 30);
  await touch.cancel();
  await expect(page.locator('#touch .stick')).toBeHidden();
  const stopped = await step(page, 30);
  expect(Math.hypot(stopped.vx, stopped.vz)).toBeLessThan(0.05);
  expect(travelled(stopped, await step(page, 30))).toBeLessThan(0.02);
});

test('leaving the page lets go of the stick', async ({ page }) => {
  await boot(page);
  const { touch, x, y } = await walk(page);
  for (const leave of ['window.dispatchEvent(new Event("blur"))', 'document.dispatchEvent(new Event("visibilitychange"))']) {
    await step(page, 30);
    await page.evaluate(leave);
    await expect(page.locator('#touch .stick')).toBeHidden();
    const s = await step(page, 60);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(0.05);
    // the finger still on the glass does nothing until it lands again
    await touch.end();
    await touch.down(1, x, y);
    await touch.move(1, x, y - 56);
    await expect(page.locator('#touch .stick')).toBeVisible();
  }
});

test('the browser cannot zoom or open a menu over the game', async ({ page }) => {
  await boot(page);
  const allowed = await page.evaluate(() => {
    const canvas = document.getElementById('game');
    const send = (target, type) => target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    return ['touchstart', 'touchend', 'contextmenu', 'gesturestart', 'gesturechange'].filter(type => send(canvas, type));
  });
  expect(allowed).toEqual([]);
});

test('rotation', async ({ page }) => {
  await boot(page);
  await walk(page);
  await page.setViewportSize({ width: 915, height: 412 });
  await expect.poll(() => page.evaluate(() => {
    const c = document.getElementById('game');
    return [c.clientWidth, c.clientHeight, Math.abs(c.width / c.height - 915 / 412) < 0.01];
  })).toEqual([915, 412, true]);
  expect((await state(page)).fov).toBe(55);
  await expect(page.locator('#touch .stick')).toBeHidden(); // turning the phone lets go
});

test('phone ring', async ({ page }) => {
  await boot(page);
  const stats = await page.evaluate(() => window.__sim.stats());
  expect(stats.nearTiles).toBe(9);
  expect(stats.glError).toBe(0);
});

test('context lost', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error')).toContainText('graphics context');
  await expect(page.locator('#reload')).toBeVisible();
});

test('camera button', async ({ page }) => {
  await boot(page);
  await page.tap('#start .go');
  const look = () => page.locator('#btn-camera').evaluate(b => { const s = getComputedStyle(b); return [s.backgroundColor, s.boxShadow]; });
  const off = await look();
  await page.tap('#btn-camera');
  await expect.poll(async () => (await state(page)).mode).toBe('first');
  await step(page, 3);
  expect((await state(page)).mode).toBe('first'); // one tap, one switch
  // The tap leaves no hover colour behind: the button shows the darker, ringed "on" look.
  expect(await look()).toEqual(['rgb(107, 24, 51)', 'rgb(255, 255, 255) 0px 0px 0px 2px inset']);
  await page.tap('#btn-camera');
  await expect.poll(async () => (await state(page)).mode).toBe('third');
  expect(await look()).toEqual(off);
});

// The middle of the view button.
async function button(page) {
  const b = await page.locator('#btn-camera').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
// Count the writes to the button's state. Two presses in one frame write it once and leave the view as it was, so the
// tests check the view too.
const watchFlips = page => page.evaluate(() => {
  window.__flips = 0;
  new MutationObserver(() => window.__flips++).observe(document.getElementById('btn-camera'), { attributes: true, attributeFilter: ['aria-pressed'] });
});
const flips = async page => { await step(page, 3); return page.evaluate(() => window.__flips); };

test('camera button works while the other thumb walks', async ({ page }) => {
  await boot(page);
  const { touch } = await walk(page);
  await watchFlips(page);
  const b = await button(page);
  await touch.down(2, b.x, b.y);
  await touch.lift(2);
  expect(await flips(page)).toBe(1);
  expect((await state(page)).mode).toBe('first');
  const s = await step(page, 30);
  expect(Math.hypot(s.vx, s.vz)).toBeGreaterThan(3); // the stick finger is still down
});

test('camera button: the stick finger lands after the button finger', async ({ page }) => {
  await boot(page);
  await page.tap('#start .go');
  const touch = await fingers(page);
  const [w, h] = await size(page);
  await watchFlips(page);
  const b = await button(page);
  await touch.down(1, b.x, b.y);
  await touch.down(2, w * 0.2, h * 0.7);
  await touch.move(2, w * 0.2, h * 0.7 - 56);
  await touch.lift(1);
  expect(await flips(page)).toBe(1);
  expect((await state(page)).mode).toBe('first');
  await expect(page.locator('#touch .stick')).toBeVisible();
});

test('camera button: a finger that slides off changes nothing', async ({ page }) => {
  await boot(page);
  await page.tap('#start .go');
  const touch = await fingers(page);
  const [w, h] = await size(page);
  await watchFlips(page);
  const b = await button(page);
  for (const withStick of [false, true]) {
    if (withStick) await touch.down(1, w * 0.2, h * 0.7);
    await touch.down(2, b.x, b.y);
    await touch.move(2, b.x - 120, b.y + 150);
    await touch.lift(2);
    expect(await flips(page), `with the stick held: ${withStick}`).toBe(0);
  }
});

test('camera button: a browser that sends a click for a second finger too flips once', async ({ page }) => {
  await boot(page);
  await page.tap('#start .go');
  await watchFlips(page);
  // What iOS may do: pointerup and then click, for a finger that is not the first.
  await page.evaluate(() => {
    const b = document.getElementById('btn-camera'), r = b.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: false, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    b.dispatchEvent(new PointerEvent('pointerdown', at));
    b.dispatchEvent(new PointerEvent('pointerup', at));
    b.dispatchEvent(new PointerEvent('click', { ...at, detail: 1 }));
  });
  expect(await flips(page)).toBe(1);
  expect((await state(page)).mode).toBe('first');
  // the mouse and the keyboard still use click
  await page.locator('#btn-camera').focus();
  await page.keyboard.press('Enter');
  expect(await flips(page)).toBe(2);
  expect((await state(page)).mode).toBe('third');
});

test('starts by tap', async ({ page }) => {
  await page.addInitScript(() => {
    window.__lockCalls = 0;
    HTMLCanvasElement.prototype.requestPointerLock = () => { window.__lockCalls++; return Promise.reject(new Error('refused')); };
  });
  await boot(page);
  await page.tap('#start .panel h1');
  await expect(page.locator('#start')).toBeHidden();
  expect(await page.evaluate(() => window.__lockCalls)).toBe(0);
  // no word about the mouse: what there is to read is where the pickup is, worded for a phone
  await expect(page.locator('#toast')).toContainText('Walk up and tap Enter.');
});

test('a finger drag scrolls the start panel on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 240 });
  await boot(page);
  const last = page.locator('#start .panel p').last();
  const onScreen = () => last.evaluate(node => {
    const r = node.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.top >= 0 && r.bottom <= innerHeight && node.contains(top); // and nothing lies over its middle
  });
  const panelFits = () => page.locator('#start .panel').evaluate(node => node.getBoundingClientRect().bottom <= innerHeight);
  expect(await panelFits(), 'the screen is too short for the panel').toBe(false);
  const touch = await fingers(page);
  await touch.down(1, 320, 200);
  for (let y = 180; y >= 20; y -= 20) await touch.move(1, 320, y);
  await touch.end();
  await expect.poll(() => page.evaluate(() => document.getElementById('start').scrollTop)).toBeGreaterThan(0);
  await expect.poll(panelFits).toBe(true);
  expect(await onScreen()).toBe(true);
  await expect(page.locator('#start')).toBeVisible(); // scrolling is not a tap
  await expect(page.locator('#credit')).toBeVisible();
});

// ---- driving by touch

const car = page => page.evaluate(() => window.__sim.car());
// The middle of an element.
async function middle(page, id) {
  const b = await page.locator(`#${id}`).boundingBox();
  return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
}
// Updates without a picture.
const run = (page, n) => page.evaluate(k => window.__sim.step(k, false), n);
// Start the game, stand by the pickup's left door and tap Enter. The game's own drawing is off from here: without a graphics
// card a frame takes long, and the car drives on through each of them.
async function getIn(page) {
  await page.tap('#start .go');
  await page.evaluate(() => window.__sim.setDrawing(false));
  const c = await car(page);
  await page.evaluate(([x, z]) => window.__sim.teleport(x, z), [c.x - 2 * Math.cos(c.yaw), c.z - 2 * Math.sin(c.yaw)]);
  await page.evaluate(() => window.__sim.settled());
  await run(page, 2);
  await expect(page.locator('#t-enter')).toBeVisible();
  await expect(page.locator('#t-gas')).toBeHidden();
  await page.tap('#t-enter');
  await run(page, 2);
  expect((await car(page)).mode).toBe('car');
  await expect(page.locator('#t-gas')).toBeVisible();
}
const speed = async page => (await car(page)).u;

test('Gas and steer at once with two fingers, and a lifted or lost finger lets go', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  await getIn(page);
  const touch = await fingers(page);
  const [w, h] = await size(page);
  const x = Math.round(w * 0.2), y = Math.round(h * 0.8), gas = await middle(page, 't-gas');
  const start = await car(page);
  await touch.down(1, x, y);
  await touch.move(1, x + 30, y - 60); // the thumb drifts up: only its sideways part steers
  await touch.down(2, ...gas);
  await run(page, 90);
  const driven = await car(page);
  expect(driven.u).toBeGreaterThan(3);
  expect(driven.yaw - start.yaw).toBeGreaterThan(0.1);
  await touch.lift(1); // the steering centres, the gas stays
  await expect(page.locator('#t-gas')).toHaveClass('held');
  const straight = await page.evaluate(({ x, z, yaw }) => { // from where it stood: by now it may be on the grass, or at a wall
    const sim = window.__sim, set = sim.putCar('pickup', x, z, yaw) && sim.enter('pickup');
    sim.step(60, false);
    return { set, ...sim.car() };
  }, start);
  expect(straight.set).toBe(true);
  expect(straight.u).toBeGreaterThan(3);
  expect(Math.abs(straight.yaw - start.yaw)).toBeLessThan(0.02);
  await touch.lift(2);
  const free = await speed(page);
  await run(page, 30);
  expect(await speed(page)).toBeLessThan(free);
  // a call that comes in, and each other way of losing a finger
  for (const lose of [() => touch.cancel(), () => page.evaluate(() => window.dispatchEvent(new Event('blur'))), () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))]) {
    await touch.down(2, ...gas);
    await expect(page.locator('#t-gas')).toHaveClass('held');
    await lose();
    await expect(page.locator('#t-gas')).not.toHaveClass('held');
    const before = await speed(page);
    await run(page, 30);
    expect(await speed(page)).toBeLessThanOrEqual(before);
    await touch.cancel().catch(() => {}); // the finger leaves the glass, if the browser still counts it
  }
  await page.tap('#t-exit');
  await run(page, 240); // it brakes first if it rolls
  expect((await car(page)).mode).toBe('foot');
  await expect(page.locator('#t-gas')).toBeHidden();
  expect(problems).toEqual([]);
});

test('the map and turning the phone let go of the pedals', async ({ page }) => {
  await boot(page);
  await getIn(page);
  const touch = await fingers(page);
  await touch.down(1, ...await middle(page, 't-gas'));
  await expect(page.locator('#t-gas')).toHaveClass('held');
  await touch.down(2, ...await middle(page, 'btn-map'));
  await touch.lift(2);
  await run(page, 2);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#t-gas')).toBeHidden();
  await expect(page.locator('#map-mine')).toBeVisible();
  await touch.end();
  await page.tap('#map-close');
  await run(page, 30);
  await expect(page.locator('#t-gas')).not.toHaveClass('held');
  expect(await speed(page)).toBeCloseTo(0, 1);
  await touch.down(1, ...await middle(page, 't-gas'));
  await expect(page.locator('#t-gas')).toHaveClass('held');
  await page.setViewportSize({ width: 915, height: 412 });
  await expect(page.locator('#t-gas')).not.toHaveClass('held');
});

test('the car controls are large, apart and on the screen, and a long press does nothing', async ({ page }) => {
  await boot(page);
  await getIn(page);
  for (const [width, height] of [[390, 844], [844, 390], [360, 640], [1024, 1366]]) {
    await page.setViewportSize({ width, height });
    await run(page, 2);
    const boxes = {};
    for (const id of ['t-gas', 't-brake', 't-handbrake', 't-exit', 't-reset', 'btn-camera', 'btn-map']) boxes[id] = await page.locator(`#${id}`).boundingBox();
    const at = `${width} x ${height}`;
    for (const [a, p] of Object.entries(boxes)) {
      expect(Math.min(p.width, p.height), `${a} at ${at}`).toBeGreaterThanOrEqual(64);
      expect(p.x >= 0 && p.y >= 0 && p.x + p.width <= width && p.y + p.height <= height, `${a} on screen at ${at}`).toBe(true);
      for (const [b, q] of Object.entries(boxes)) {
        if (a >= b) continue;
        const gap = Math.max(p.x - q.x - q.width, q.x - p.x - p.width, p.y - q.y - q.height, q.y - p.y - p.height);
        expect(gap, `${a} and ${b} at ${at}`).toBeGreaterThanOrEqual(8);
      }
    }
  }
  const left = await page.evaluate(() => {
    const b = document.getElementById('t-gas');
    const allowed = ['touchstart', 'contextmenu'].filter(type => b.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })));
    return { allowed, select: getComputedStyle(b).userSelect, page: getComputedStyle(document.body).userSelect };
  });
  expect(left).toEqual({ allowed: [], select: 'none', page: 'none' });
});

test('a game controller drives', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad];
  });
  await boot(page);
  await page.tap('#start .go');
  await page.evaluate(() => window.__sim.setDrawing(false));
  const c = await car(page);
  await page.evaluate(([x, z]) => window.__sim.teleport(x, z), [c.x - 2 * Math.cos(c.yaw), c.z - 2 * Math.sin(c.yaw)]);
  await page.evaluate(() => window.__sim.settled());
  const button = (i, v) => page.evaluate(([i, v]) => { window.__pad.buttons[i] = { pressed: v > 0.5, value: v }; }, [i, v]);
  await button(3, 1); // Y: get in
  await run(page, 10);
  expect((await car(page)).mode).toBe('car');
  await button(3, 0);
  await button(7, 1); // the right trigger
  await run(page, 90);
  expect(await speed(page)).toBeGreaterThan(3);
});
