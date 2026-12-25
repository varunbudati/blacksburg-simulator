import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PLACES } from '../../src/ui/places.js';
import { makeProjector } from '../../src/shared/geo.js';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// The spots are picked from the baked map's own index, so that a new bake moves them with it.
const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const projector = makeProjector(json('../../world.config.json'));
const { tileRange, tileSize, tiles } = json('../../public/data/manifest.json');
const listed = (tx, tz) => Object.hasOwn(tiles, `${tx}_${tz}`);
const inRange = (tx, tz) => tx >= tileRange.tx0 && tx <= tileRange.tx1 && tz >= tileRange.tz0 && tz <= tileRange.tz1;
const xz = key => key.split('_').map(Number);
const centre = ([tx, tz]) => [(tx + 0.5) * tileSize, (tz + 0.5) * tileSize];

// The last detailed tile to walk off: no building to walk into, as few areas (water) and trees as there are, and two
// tiles of plain land beyond one side.
function lastTile() {
  const found = [];
  for (const [key, t] of Object.entries(tiles)) {
    const [tx, tz] = xz(key);
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const plain = [1, 2].every(i => inRange(tx + dx * i, tz + dz * i) && !listed(tx + dx * i, tz + dz * i));
      if (plain && t.b === 0) found.push({ key, tx, tz, dx, dz, weight: t.a * 10_000 + t.t });
    }
  }
  return found.sort((a, b) => a.weight - b.weight)[0];
}

// The middle of the tile with the most trees in the 5 x 5 tiles round it.
function woods() {
  const around = key => {
    const [tx, tz] = xz(key);
    let n = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) n += tiles[`${tx + i}_${tz + j}`]?.t ?? 0;
    return n;
  };
  return centre(xz(Object.keys(tiles).reduce((best, key) => (around(key) > around(best) ? key : best))));
}

const place = id => { const p = PLACES.find(q => q.id === id); return projector.toWorld(p.lat, p.lon); };

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// Nobody walks in these (?people=0&traffic=0), but in the tests that hold a budget, which give an address of their own.
async function boot(page, url = './?style=classic&people=0&traffic=0') {
  await page.goto(url);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

async function go(page, x, z) {
  await page.evaluate(([a, b]) => window.__sim.teleport(a, b), [x, z]);
  await page.evaluate(() => window.__sim.settled());
}

// The land of a whole town takes many frames to build, and without a graphics card a frame is slow.
test.describe.configure({ timeout: 180_000 });

test('walking off the last detailed tile stays on plain land with no failed tiles', async ({ page }) => {
  const problems = watch(page);
  const { tx, tz, dx, dz } = lastTile();
  await boot(page);
  await page.click('#start');
  // 20 m short of the side the plain land is on
  const [cx, cz] = centre([tx, tz]), out = tileSize / 2 - 20;
  await go(page, cx + dx * out, cz + dz * out);
  const from = await page.evaluate(() => window.__sim.state());
  // Running, in stretches, so that what the walk asks for arrives on the way.
  let s;
  for (let i = 0; i < 6; i++) {
    s = await page.evaluate(async ([dx, dz]) => {
      const sim = window.__sim;
      sim.look(Math.atan2(dx, -dz), 0);
      sim.setIntent({ moveZ: 1, run: true });
      sim.step(180);
      sim.setIntent(null);
      await sim.settled();
      sim.step(1);
      const { x, y, z } = sim.state();
      return { x, y, z, ground: sim.heightAt(x, z), failed: sim.stats().failedTiles };
    }, [dx, dz]);
    expect(Math.abs(s.y - s.ground), `stretch ${i}: metres off the ground`).toBeLessThan(0.05);
    expect(s.failed, `stretch ${i}: failed tiles`).toBe(0);
  }
  expect((s.x - from.x) * dx + (s.z - from.z) * dz, 'metres gone toward the plain land').toBeGreaterThan(80);
  expect(listed(Math.floor(s.x / tileSize), Math.floor(s.z / tileSize)), 'ends on a tile with no files').toBe(false);
  await expect(page.locator('#area-loading')).toBeHidden();
  await expect(page.locator('#toast')).toBeHidden();
  expect(problems).toEqual([]);
});

// Both looks, with the tiles a walker leaves behind still held: round the eight tiles beside the spot and back. In the
// Realistic look the shadows count too.
for (const style of ['classic', 'realistic']) {
  for (const [where, spot] of [['downtown', place('downtown')], ['at Hethwood', place('hethwood')], ['in the woods', woods()]]) {
    test(`budgets hold ${where}, ${style}`, async ({ page }) => {
      if (style === 'realistic') test.slow(); // every tile of the walk is built with shadows and all
      const problems = watch(page);
      await page.setViewportSize({ width: 640, height: 360 }); // the same shape, so the same things are in view
      await boot(page, `./?style=${style}&quality=detailed`);
      expect((await page.evaluate(() => window.__sim.choice())).style).toBe(style);
      await page.evaluate(() => window.__sim.setDrawing(false)); // the walk is only there to load tiles
      for (const [dx, dz] of [[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [0, 0]]) {
        await go(page, spot[0] + dx * tileSize, spot[1] + dz * tileSize);
      }
      // the four ways to look: what is out of view is not drawn
      for (let turn = 0; turn < 4; turn++) {
        const s = await page.evaluate(turn => {
          window.__sim.look((turn * Math.PI) / 2, 0);
          window.__sim.step(2);
          return window.__sim.stats();
        }, turn);
        expect(s.calls + s.shadowCalls, `turn ${turn}: draw calls`).toBeLessThanOrEqual(250);
        expect(s.triangles + s.shadowTriangles, `turn ${turn}: triangles`).toBeLessThanOrEqual(1_200_000);
        expect(s.nearTiles, `turn ${turn}: the tiles left behind are held`).toBeGreaterThan(25);
        if (style === 'realistic') expect(s.shadowCalls, `turn ${turn}: shadows`).toBeGreaterThan(0);
        expect(s.glError).toBe(0);
      }
      expect((await page.evaluate(() => window.__sim.stats())).failedTiles).toBe(0);
      expect(problems).toEqual([]);
    });
  }
}

test('no request is made for a tile that is not listed', async ({ page }) => {
  const asked = new Set();
  page.on('request', r => { const m = r.url().match(/\/data\/t\/(-?\d+_-?\d+)\./); if (m) asked.add(m[1]); });
  const { tx, tz, dx, dz } = lastTile();
  await boot(page);
  await go(page, ...centre([tx, tz]));
  await go(page, ...centre([tx + dx, tz + dz])); // on the plain land itself
  expect([...asked].filter(key => !Object.hasOwn(tiles, key))).toEqual([]);
  expect(asked.has(`${tx}_${tz}`)).toBe(true);
});
