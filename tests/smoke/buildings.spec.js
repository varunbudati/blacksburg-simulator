import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// Nobody walks in these (?people=0&traffic=0), but in the tests that hold a budget: they give ''.
async function boot(page, people = '&people=0&traffic=0') {
  await page.goto(`./?style=classic${people}`); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

test('boxes follow terrain', async ({ page }) => {
  await boot(page);
  const bad = await page.evaluate(() => {
    const out = [];
    for (let tx = -4; tx <= 3; tx++) {
      for (let tz = -3; tz <= 4; tz++) {
        const key = `${tx}_${tz}`, lod = window.__sim.tileLod(key);
        if (lod.farBoxes !== lod.farTerrain) out.push(key);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('budget', async ({ page }) => {
  await boot(page, '');
  await page.evaluate(() => window.__sim.step(2));
  const s = await page.evaluate(() => window.__sim.stats());
  expect(s.calls).toBeLessThanOrEqual(250);
  expect(s.triangles).toBeLessThanOrEqual(1_200_000);
  expect(s.glError).toBe(0);
});

test('far boxes appear only where the tile is coarse', async ({ page }) => {
  await boot(page);
  // Lane Stadium's tile 1_3 is outside the 5 x 5 ring at the spawn, so it is coarse and its boxes show.
  const lod = await page.evaluate(() => window.__sim.tileLod('1_3'));
  expect(lod).toEqual({ detail: false, farTerrain: true, farBoxes: true });
  const near = await page.evaluate(() => window.__sim.tileLod('-1_-1'));
  expect(near).toEqual({ detail: true, farTerrain: false, farBoxes: false });
});

test('a house stands under its real roof', async ({ page }) => {
  await boot(page);
  // Christ's Church at Virginia Tech, a house with one gable: a point on its ridge and one near the eaves below it.
  const at = await page.evaluate(async () => {
    await window.__sim.teleport(564.6, 370);
    await window.__sim.settled();
    const s = window.__sim;
    return { ridge: s.topAt(564.55, 387.35), eaves: s.topAt(561.6, 383.95), ground: s.heightAt(561.6, 383.95) };
  });
  expect(at.ridge - at.eaves).toBeGreaterThan(1.8); // a flat box has the same height at both
  expect(at.eaves - at.ground).toBeGreaterThan(2.5);
});

// In a window of a quarter of the pixels, and only the frames that are stepped are drawn: without a graphics card a frame
// of this look takes over a second at full size.
async function bootRealistic(page, quality, people = '&people=0&traffic=0') {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto(`./?style=realistic&quality=${quality}${people}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.setDrawing(false));
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
  expect((await page.evaluate(() => window.__sim.choice())).style).toBe('realistic');
}

// at the start, and in the woods where the most trees stand round the player
for (const quality of ['smooth', 'detailed']) {
  test(`Realistic keeps the budget with its shadow redraw, ${quality}`, async ({ page }) => {
    test.slow();
    await bootRealistic(page, quality, '');
    for (const at of [null, [-448, 352]]) {
      const s = await page.evaluate(async at => {
        if (at) { await window.__sim.teleport(...at); await window.__sim.settled(); }
        window.__sim.step(2); // draws the shadows as they are here
        return window.__sim.stats();
      }, at);
      expect(s.shadowCalls).toBeGreaterThan(0);
      expect(s.calls + s.shadowCalls).toBeLessThanOrEqual(250);
      expect(s.triangles + s.shadowTriangles).toBeLessThanOrEqual(1_200_000);
      expect(s.glError).toBe(0);
    }
  });
}

// Which tiles stay loaded depends on the way come, so the same round is gone twice and the counts at its end compared.
test('Realistic gives its textures back after walking away and back', async ({ page }) => {
  test.slow();
  await bootRealistic(page, 'smooth');
  const round = () => page.evaluate(async () => {
    const S = window.__sim;
    for (const [x, z] of [[-600, 700], [700, -500], [600, 900], [0, 0]]) {
      await S.teleport(x, z);
      await S.settled();
      S.step(2); // a texture is counted once it has been drawn
    }
    return S.stats().textures;
  });
  const first = await round();
  expect(await round()).toBe(first);
});

test('a house in Realistic still stands under its roof', async ({ page }) => {
  test.slow(); // two areas of this look on a software renderer
  await bootRealistic(page, 'smooth'); // the roof is the same shape in both, and fewer tiles load
  const at = await page.evaluate(async () => {
    await window.__sim.teleport(564.6, 370);
    await window.__sim.settled();
    const s = window.__sim;
    return { ridge: s.topAt(564.55, 387.35), eaves: s.topAt(561.6, 383.95), ground: s.heightAt(561.6, 383.95) };
  });
  expect(at.ridge - at.eaves).toBeGreaterThan(1.8);
  expect(at.eaves - at.ground).toBeGreaterThan(2.5);
});
