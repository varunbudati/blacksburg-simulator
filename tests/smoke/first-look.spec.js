import { test, expect } from '@playwright/test';
import { capableMachine, softwareRenderer } from './machine.js';

// Which look a visit starts in (src/device.js). Without a graphics card a frame of Realistic takes over a second at full
// size, so the desktop window is small and Smooth is asked for by the address, which does not decide the look.
test.describe.configure({ timeout: 180_000 });
test.beforeEach(async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 640, height: 360 });
});

const NOTE = 'blacksburg-simulator-start';
const START = './?quality=smooth';

// The start draws one picture before it shows the game; the frames after it are not needed here.
async function ready(page) {
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => { window.__sim.setDrawing(false); return window.__sim.ready; });
}
async function boot(page, url = START) {
  await page.goto(url);
  await ready(page);
}
async function reload(page) {
  await page.reload();
  await ready(page);
}
const look = page => page.evaluate(() => window.__sim.choice().style);
const note = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), NOTE);
const stored = page => page.evaluate(() => localStorage.getItem('blacksburg-simulator'));
const button = (page, name) => page.getByRole('button', { name, exact: true });
const pressed = (page, name) => expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
async function press(page, name) {
  const loaded = page.waitForEvent('load');
  await button(page, name).click();
  await loaded;
  await ready(page);
}
// Kept from an earlier visit: written once, before the page's own script, and not again on a reload.
const seed = (page, key, value) => page.addInitScript(([key, value]) => {
  if (!sessionStorage.getItem(`seeded ${key}`)) localStorage.setItem(key, value);
  sessionStorage.setItem(`seeded ${key}`, '1');
}, [key, JSON.stringify(value)]);
const loseContext = async page => {
  await page.evaluate(() => document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('#error')).toBeVisible();
};
const pressReload = async page => {
  const loaded = page.waitForEvent('load');
  await page.click('#reload');
  await loaded;
  await ready(page);
};
// An exception that only the Realistic picture raises: its shadows are drawn into a buffer of their own, Classic draws none.
const throwingShadows = () => {
  const gl = WebGL2RenderingContext.prototype;
  let buffer = null;
  const bind = gl.bindFramebuffer;
  gl.bindFramebuffer = function (target, b) { buffer = b; return bind.call(this, target, b); };
  for (const name of ['drawElements', 'drawArrays']) {
    const real = gl[name];
    gl[name] = function (...args) {
      if (buffer) throw new RangeError('Array buffer allocation failed');
      return real.apply(this, args);
    };
  }
};
// Loads a page that may end on the error panel: true when it did.
const panel = async page => {
  await page.waitForFunction(() => !document.getElementById('error').hidden || document.getElementById('loading').classList.contains('done'), null, { timeout: 60_000 });
  return page.locator('#error').isVisible();
};
// Ends a tab as a phone out of memory does: it gets no word in.
async function crash(context, tab) {
  const gone = tab.waitForEvent('crash');
  const session = await context.newCDPSession(tab);
  session.send('Page.crash').catch(() => {}); // never answered
  await gone;
  await tab.close();
}
const fails = async page => (await note(page))?.fails ?? 0;

// A start that stops half way: the wall sheet is never answered. Waits until Realistic has been asked for.
async function stall(page) {
  await page.route('**/materials/walls.webp', () => {});
  const asked = page.waitForRequest('**/materials/walls.webp');
  await page.goto(START);
  await asked;
}

test.describe('a capable machine', () => {
  test.beforeEach(({ page }) => page.addInitScript(capableMachine));

  test('a first visit is Realistic and stores no choice', async ({ page, isMobile }) => {
    test.skip(isMobile);
    await boot(page);
    expect(await look(page)).toBe('realistic');
    await pressed(page, 'Realistic');
    expect([await stored(page), await fails(page)]).toEqual([null, 0]);
  });

  test('on a phone a first visit is Realistic and Smooth', async ({ page, isMobile }) => {
    test.skip(!isMobile);
    await boot(page, './');
    expect(await page.evaluate(() => window.__sim.choice())).toEqual({ style: 'realistic', quality: 'auto', profile: 'smooth' });
    await pressed(page, 'Realistic');
  });

  test.describe('on the desktop', () => {
    test.skip(({ isMobile }) => isMobile);

    test('a stored Classic is kept', async ({ page }) => {
      await seed(page, 'blacksburg-simulator', { style: 'classic' });
      await boot(page);
      expect(await look(page)).toBe('classic');
      await pressed(page, 'Classic');
    });

    test('the address wins', async ({ page }) => {
      await seed(page, 'blacksburg-simulator', { style: 'realistic' });
      await boot(page, './?quality=smooth&style=classic');
      expect(await look(page)).toBe('classic');
      expect(await stored(page)).toBe('{"style":"realistic"}');
    });

    test('a failed sheet gives Classic, shown as pressed', async ({ page }) => {
      await page.route('**/materials/walls.webp', route => route.fulfill({ status: 404 }));
      await boot(page);
      expect(await look(page)).toBe('classic');
      await pressed(page, 'Classic');
      await expect(button(page, 'Realistic')).toHaveAttribute('aria-pressed', 'false');
      expect([await stored(page), await note(page)]).toEqual([null, null]); // a download is not a crash
    });

    test('a lost context gives Classic once', async ({ page }) => {
      await boot(page);
      await loseContext(page);
      await expect(page.locator('#error-text')).toContainText('in the Classic look');
      await pressReload(page);
      expect(await look(page)).toBe('classic');
      await pressed(page, 'Classic');
      await expect(page.locator('#toast')).toContainText('did not work here');
      await reload(page);
      expect(await look(page)).toBe('realistic');
    });

    test('a lost context leaves a Realistic address behind', async ({ page }) => {
      await boot(page, './?quality=smooth&style=realistic');
      await loseContext(page);
      await pressReload(page);
      expect(await look(page)).toBe('classic');
      expect(new URL(page.url()).search).toBe('?quality=smooth');
    });

    test('with storage refused, Reload after a lost context asks for Classic', async ({ page }) => {
      await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('refused'); }; });
      await boot(page);
      await loseContext(page);
      await pressReload(page);
      expect(await look(page)).toBe('classic');
      expect(new URL(page.url()).searchParams.get('style')).toBe('classic');
    });

    // The first load is told that no program links. One reload follows by itself, and no more.
    for (const [what, refused, search] of [['kept', false, '?quality=smooth'], ['refused', true, '?quality=smooth&style=classic']]) {
      test(`a shader error reloads once into Classic, storage ${what}`, async ({ page }) => {
        await page.addInitScript(refused => {
          if (refused) Storage.prototype.setItem = () => { throw new Error('refused'); };
          if (window.name === 'loaded') return;
          window.name = 'loaded';
          const real = WebGL2RenderingContext.prototype.getProgramParameter;
          WebGL2RenderingContext.prototype.getProgramParameter = function (program, p) {
            return p === this.LINK_STATUS ? false : real.call(this, program, p);
          };
        }, refused);
        let loads = 0;
        page.on('load', () => loads++);
        await page.goto('./?quality=smooth&style=realistic');
        await page.waitForURL(url => url.search === search);
        await ready(page);
        expect(await look(page)).toBe('classic');
        expect(loads).toBeLessThanOrEqual(2);
        if (!refused) await expect(page.locator('#toast')).toContainText('did not work here');
      });
    }

    test('a start that never finished gives Classic, two of them until a button', async ({ context, page }) => {
      test.slow();
      const crashedStart = async () => {
        const tab = await context.newPage();
        await tab.addInitScript(capableMachine);
        await stall(tab);
        await crash(context, tab);
      };
      await crashedStart();
      await boot(page);
      expect(await look(page)).toBe('classic');
      await expect(page.locator('#toast')).toContainText('did not work here');
      await reload(page);
      expect(await look(page)).toBe('realistic'); // once
      await crashedStart(); // the count is at 2: the good start above had no three minutes of play
      await boot(page);
      expect(await look(page)).toBe('classic');
      await reload(page);
      expect(await look(page)).toBe('classic'); // until a look button
      expect(await note(page)).toMatchObject({ fails: 2 });
      await press(page, 'Smooth');
      expect(await look(page)).toBe('classic'); // a quality button does not bring back what failed
      await press(page, 'Realistic');
      expect(await look(page)).toBe('realistic');
      expect(await fails(page)).toBe(0);
    });

    test('a closed tab does not count', async ({ context, page }) => {
      await stall(page);
      const closed = page.waitForEvent('close');
      await page.close({ runBeforeUnload: true });
      await closed;
      const next = await context.newPage();
      await next.addInitScript(capableMachine);
      await next.setViewportSize({ width: 640, height: 360 });
      await boot(next);
      expect(await look(next)).toBe('realistic');
      expect(await fails(next)).toBe(0);
      expect((await note(next)).trying).toHaveLength(1); // its own
    });

    test('a second tab while the first is still starting is not a crash', async ({ context, page }) => {
      await stall(page);
      const second = await context.newPage();
      await second.addInitScript(capableMachine);
      await second.setViewportSize({ width: 640, height: 360 });
      await boot(second);
      expect(await look(second)).toBe('realistic');
      await expect(second.locator('#toast')).toBeHidden();
      expect(await fails(second)).toBe(0);
    });

    test('a tab that dies in play is counted', async ({ context, page }) => {
      await boot(page);
      const tab = await context.newPage();
      await tab.addInitScript(capableMachine);
      await tab.setViewportSize({ width: 640, height: 360 });
      await boot(tab);
      await crash(context, tab);
      await reload(page);
      expect(await look(page)).toBe('classic');
      await expect(page.locator('#toast')).toContainText('did not work here');
      expect(await fails(page)).toBe(1);
    });

    // Every visit is reached with the Reload button, or by loading again where no panel offers it. The error panel is
    // never there twice running, and the page never loads by itself.
    for (const [what, refused, url] of [
      ['', false, START],
      [', the address asking for Realistic', false, './?quality=smooth&style=realistic'],
      [', storage refused', true, './?quality=smooth&style=realistic'],
      [', storage refused and no look in the address', true, START],
    ]) {
      test(`an exception while Realistic starts gives Classic${what}`, async ({ page }) => {
        test.slow();
        if (refused) await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('refused'); }; });
        await page.addInitScript(throwingShadows);
        let loads = 0;
        page.on('load', () => loads++);
        await page.goto(url);
        const panels = [await panel(page)];
        await expect(page.locator('#error-text')).toContainText('Reload the page to continue in the Classic look.');
        for (let visit = 2; visit <= 4; visit++) {
          const loaded = page.waitForEvent('load');
          if (panels.at(-1)) await page.click('#reload');
          else await page.reload();
          await loaded;
          panels.push(await panel(page));
          if (!panels.at(-1)) await ready(page);
        }
        // with a note kept, the visit after the Classic one tries Realistic once more, and then no longer
        expect(panels).toEqual(refused ? [true, false, false, false] : [true, false, true, false]);
        expect(await look(page)).toBe('classic');
        await page.waitForTimeout(1000);
        expect(loads).toBe(4);
      });
    }

    test('an exception while the materials are made ready is a failed start', async ({ page }) => {
      await page.addInitScript(() => { window.createImageBitmap = async () => { throw new RangeError('no room'); }; });
      await page.goto(START);
      await expect(page.locator('#error-text')).toContainText('no room. Reload the page to continue in the Classic look.');
      await pressReload(page);
      expect(await look(page)).toBe('classic');
    });

    test('a ground map that cannot be drawn is a failed start', async ({ page }) => {
      await page.route(/ground-worker[^/]*\.js$/, route => route.fulfill({
        contentType: 'text/javascript',
        body: "onmessage = e => { if (e.data.id) postMessage({ id: e.data.id, error: 'no room' }); };",
      }));
      await page.goto(START);
      await expect(page.locator('#error-text')).toContainText('no room. Reload the page to continue in the Classic look.');
      await pressReload(page);
      expect(await look(page)).toBe('classic');
    });

    test('after two slow visits the start is Classic', async ({ page }) => {
      await seed(page, NOTE, { slow: 2 });
      await boot(page);
      expect(await look(page)).toBe('classic');
      await expect(page.locator('#toast')).toContainText('was slow here');
      await press(page, 'Realistic');
      expect(await look(page)).toBe('realistic');
    });

    test('the word about a slow start stays up when play starts, and the pickup is told of after it', async ({ page }) => {
      await seed(page, NOTE, { slow: 2 });
      await boot(page);
      await page.click('#start');
      await expect(page.locator('#toast')).toContainText('was slow here');
      await expect(page.locator('#toast')).toContainText('A pickup is parked behind you', { timeout: 30_000 });
    });
  });
});

test('a software renderer starts Classic and can choose Realistic', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.addInitScript(softwareRenderer);
  await boot(page);
  expect(await look(page)).toBe('classic');
  await pressed(page, 'Classic');
  await expect(page.locator('#toast')).toBeHidden();
  await press(page, 'Realistic');
  expect(await look(page)).toBe('realistic');
  await pressed(page, 'Realistic');
});
