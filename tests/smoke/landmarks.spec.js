import { test, expect } from '@playwright/test';

// The land of a whole town is built a little each frame, and without a graphics card a frame is slow: many updates in one
// go build all of it for the price of one frame.
const farLand = page => page.evaluate(() => window.__sim.step(900));

// A test that only walks or aims the camera needs no picture: with drawing off only its `step` calls draw.
const UNDRAWN = { drawing: false };

// Nobody walks in these (?people=0&traffic=0), but in the tests that hold a budget: they say `people`.
async function boot(page, query = '?style=classic', { drawing = true, people = false } = {}) {
  await page.goto(`./${query}${people ? '' : '&people=0&traffic=0'}`);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  if (!drawing) await page.evaluate(() => window.__sim.setDrawing(false));
  await page.evaluate(() => window.__sim.ready);
  await farLand(page);
  await page.evaluate(() => window.__sim.settled());
}

async function toBurruss(page) {
  await page.evaluate(() => window.__sim.teleport('burruss'));
  await page.evaluate(() => window.__sim.settled());
}

// The building's own frame: u along the front toward the north-east, d back from the tower's face.
const W = (u, d) => [-102.956 + 0.729 * u - 0.6845 * d, -119.525 - 0.6845 * u - 0.729 * d];
const UD = (x, z) => [0.729 * (x + 102.956) - 0.6845 * (z + 119.525), -0.6845 * (x + 102.956) - 0.729 * (z + 119.525)];
const SILL = 9.12;

// Put the player at (u, d), aim at (u1, d1) and walk for `frames` frames of 1/60 s.
async function walk(page, from, to, frames) {
  await page.evaluate(([x, z]) => window.__sim.teleport(x, z), W(...from));
  await page.evaluate(() => window.__sim.settled());
  const [x1, z1] = W(...to);
  return page.evaluate(([x1, z1, frames]) => {
    const sim = window.__sim, s = sim.state();
    sim.look(Math.atan2(x1 - s.x, -(z1 - s.z)), 0);
    sim.setIntent({ moveZ: 1 });
    sim.step(frames, false);
    sim.setIntent(null);
    return { start: s, end: sim.state() };
  }, [x1, z1, frames]);
}

test('Burruss Hall is built, within its budget, and solid', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await boot(page, undefined, { people: true });
  await toBurruss(page);
  const info = (await page.evaluate(() => window.__sim.landmarks())).find(l => l.id === 'burruss-hall');
  expect(info.present).toBe(true);
  expect(info.triangles).toBeGreaterThan(8000);
  expect(info.triangles).toBeLessThanOrEqual(20_000);
  expect(info.drawCalls).toBeLessThanOrEqual(3);
  const p = await page.evaluate(() => window.__sim.pointInside('r1074686'));
  expect(p).not.toBeNull();
  expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), p)).toBe(true);
  // the arrival is out on the front axis, facing the tower
  const s = await page.evaluate(() => window.__sim.state());
  const [u, d] = UD(s.x, s.z);
  expect(Math.abs(u)).toBeLessThan(0.1);
  expect(d).toBeLessThan(-55);
  expect(d).toBeGreaterThan(-65);
  await page.evaluate(() => window.__sim.step(2));
  const stats = await page.evaluate(() => window.__sim.stats());
  expect(stats.calls).toBeLessThanOrEqual(250);
  expect(stats.triangles).toBeLessThanOrEqual(1_200_000);
  expect(stats.glError).toBe(0);
  expect(errors).toEqual([]);
});

test('the tunnel can be walked from end to end', async ({ page }) => {
  await boot(page, '?style=classic', UNDRAWN);
  await toBurruss(page);
  const { end } = await walk(page, [-42, 24.6], [42, 24.15], 25 * 60);
  const [u, d] = UD(end.x, end.z);
  expect(u).toBeGreaterThan(38);
  expect(Math.abs(d - 24.4)).toBeLessThan(1.6);
});

test('the front steps lift the player to the sill, and the door stops them', async ({ page }) => {
  await boot(page, '?style=classic', UNDRAWN);
  await toBurruss(page);
  const { start, end } = await walk(page, [0, -29], [0, 0], 12 * 60);
  expect(start.y).toBeLessThan(SILL - 2);
  expect(Math.abs(end.y - SILL)).toBeLessThan(0.02);
  const [u, d] = UD(end.x, end.z);
  expect(Math.abs(u)).toBeLessThan(0.2);
  expect(d).toBeGreaterThan(-0.8);
  expect(d).toBeLessThan(-0.5);
});

test('the camera stays on top of the steps, not on the ground under them', async ({ page }) => {
  await boot(page, '?style=classic', UNDRAWN);
  await toBurruss(page);
  // Near the foot of the steps, back to the door and looking well up: the camera would drop under the floor behind.
  const cases = [];
  for (const [u, d] of [[0, -22], [0, -23], [0, -19], [0, -13], [3, -17], [-3, -14]]) {
    await page.evaluate(([x, z]) => window.__sim.teleport(x, z), W(u, d));
    await page.evaluate(() => window.__sim.settled());
    const [ax, az] = W(u, d - 5);
    cases.push(await page.evaluate(([ax, az]) => {
      const sim = window.__sim, s = sim.state();
      sim.look(Math.atan2(ax - s.x, -(az - s.z)), 0.8);
      sim.step(1); // the camera is placed when the picture is drawn
      const { camera: [x, y, z] } = sim.state();
      return { above: y - sim.surfaceAt(x, z), lift: sim.surfaceAt(x, z) - sim.heightAt(x, z) };
    }, [ax, az]));
  }
  // The camera keeps 0.3 m above what is walked on. Somewhere here the steps stand at least 0.08 m over the lawn, so a
  // camera that only knew the lawn would be at most 0.22 m above them.
  expect(Math.min(...cases.map(c => c.above))).toBeGreaterThan(0.27);
  expect(Math.max(...cases.map(c => c.lift))).toBeGreaterThan(0.08);
});

test('the camera does not sink into or behind the low walls', async ({ page }) => {
  await boot(page, '?style=classic', UNDRAWN);
  await toBurruss(page);
  // [player u, d, view yaw in degrees (null: looking at the building, away from the wall), pitch, wall as |u| and d ranges]
  for (const [u, d, yaw, pitch, us, ds] of [
    [-8.95, -12.6, 210, 0.2, [4.5, 5.1], [-21, -9]],
    [6.5, 0, null, 1.0, [5.1, 13], [-2.7, -2.2]],
    [9, -3.6, 'away', 0.3, [5.1, 13], [-2.7, -2.2]],
  ]) {
    await page.evaluate(([x, z]) => window.__sim.teleport(x, z), W(u, d));
    await page.evaluate(() => window.__sim.settled());
    const forward = W(u, d + (yaw === 'away' ? -5 : 5));
    const out = await page.evaluate(([yaw, pitch, fx, fz]) => {
      const sim = window.__sim, s = sim.state();
      sim.look(typeof yaw === 'number' ? (yaw * Math.PI) / 180 : Math.atan2(fx - s.x, -(fz - s.z)), pitch);
      sim.step(1); // the camera is placed when the picture is drawn
      const { camera: [x, y, z] } = sim.state();
      return { x, z, above: y - sim.heightAt(x, z) };
    }, [yaw, pitch, ...forward]);
    const [cu, cd] = UD(out.x, out.z);
    const near = Math.abs(cu) > us[0] - 0.3 && Math.abs(cu) < us[1] + 0.3 && cd > ds[0] - 0.3 && cd < ds[1] + 0.3;
    // the walls stand at least 0.6 m over the lawn, and the camera keeps 0.3 m over their tops
    if (near || yaw !== 210) expect(out.above, `player ${u}, ${d}: camera at ${cu}, ${cd}`).toBeGreaterThan(0.85);
  }
});

test('a jump elsewhere and back builds it again, with nothing left behind', async ({ page }) => {
  await boot(page, '?style=classic', UNDRAWN);
  await toBurruss(page);
  const present = () => page.evaluate(() => window.__sim.landmarks()[0].present);
  expect(await present()).toBe(true);
  await page.evaluate(() => window.__sim.teleport('lane'));
  await page.evaluate(() => window.__sim.settled());
  expect(await present()).toBe(false);
  await toBurruss(page);
  expect(await present()).toBe(true);
  await page.evaluate(() => window.__sim.step(2));
  expect((await page.evaluate(() => window.__sim.stats())).glError).toBe(0);
});

// The Pylons: the memorial's own frame has a from the chapel door toward the road and b to the south-east.
const WM = (a, b) => [141.15 + 0.775 * a + 0.632 * b, -128.25 - 0.632 * a + 0.775 * b];
const COURT = 9.4;

async function toMemorial(page) {
  await page.evaluate(() => window.__sim.teleport('war-memorial'));
  await page.evaluate(() => window.__sim.settled());
}

test('the War Memorial is built, within its budget, and the player arrives at the foot of its court', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await boot(page, undefined, { people: true });
  await toMemorial(page);
  const info = (await page.evaluate(() => window.__sim.landmarks())).find(l => l.id === 'war-memorial');
  expect(info).toMatchObject({ present: true });
  expect(info.triangles).toBeGreaterThan(3000);
  expect(info.triangles).toBeLessThanOrEqual(20_000);
  expect(info.drawCalls).toBeLessThanOrEqual(3);
  const s = await page.evaluate(() => window.__sim.state());
  expect(Math.hypot(s.x - 156.4, s.z + 142.7)).toBeLessThan(25);
  expect(await page.evaluate(([x, z]) => window.__sim.inside(x, z), [s.x, s.z])).toBe(false);
  expect(s.y - await page.evaluate(([x, z]) => window.__sim.heightAt(x, z), [s.x, s.z])).toBeGreaterThanOrEqual(0.04);
  await page.evaluate(() => window.__sim.step(2));
  const stats = await page.evaluate(() => window.__sim.stats());
  expect(stats.calls).toBeLessThanOrEqual(250);
  expect(stats.triangles).toBeLessThanOrEqual(1_200_000);
  expect(stats.glError).toBe(0);
  expect(errors).toEqual([]);
});

// A small view and the Smooth setting keep software rendering quick.
const SMALL = { width: 320, height: 180 };
const QUICK = '?style=classic&quality=smooth';

test('on a narrow screen the arrival is further back, so the rows still show', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await boot(page, QUICK, UNDRAWN);
  await toMemorial(page);
  const s = await page.evaluate(() => window.__sim.state());
  // a, from the chapel door toward the road: the wide arrival is under 29
  expect(0.775 * (s.x - 141.15) - 0.632 * (s.z + 128.25)).toBeGreaterThan(34);
});

// The sweep of many starts and headings is a unit test; this shows that the game uses the same walls and surfaces.
for (const [toward, turn] of [['the Drillfield', 0], ['one side', Math.PI / 2]]) test(`walking from the arrival toward ${toward} never drops over an edge`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(SMALL);
  await boot(page, QUICK, UNDRAWN);
  await toMemorial(page);
  const worst = await page.evaluate(turn => {
    const sim = window.__sim;
    sim.look(sim.state().viewYaw + turn, -1);
    sim.setIntent({ moveZ: 1 });
    let last = sim.state().y, worst = 0;
    for (let i = 0; i < 900; i++) {
      sim.step(1, false);
      const { y } = sim.state();
      worst = Math.max(worst, last - y);
      last = y;
    }
    sim.setIntent(null);
    return worst;
  }, turn);
  expect(worst, `turned ${turn}`).toBeLessThanOrEqual(0.2);
});

for (const [side, s] of [['south-east', 1], ['north-west', -1]]) test(`the ${side} side stairs lead from the lower level to the court and back`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize(SMALL);
  await boot(page, QUICK, UNDRAWN);
  await toMemorial(page);
  const way = [WM(-7.5, s * 10.4), WM(-5, s * 10.4), WM(15.3, s * 12.9), WM(20.5, s * 12.3), WM(22, s * 11.5)];
  for (const up of [true, false]) {
    const path = up ? way : [...way].reverse();
    await page.evaluate(([x, z]) => window.__sim.teleport(x, z), path[0]);
    await page.evaluate(() => window.__sim.settled());
    const { start, end } = await page.evaluate(path => {
      const sim = window.__sim, start = sim.state();
      sim.setIntent({ moveZ: 1 });
      for (let next = 1, i = 0; next < path.length && i < 1200; i++) {
        const p = sim.state(), [x, z] = path[next];
        if (Math.hypot(x - p.x, z - p.z) < 0.25) { next++; continue; }
        sim.look(Math.atan2(x - p.x, -(z - p.z)), -1);
        sim.step(3, false); // about 0.18 m, under the 0.25 m that counts as reached
      }
      sim.setIntent(null);
      return { start, end: sim.state() };
    }, path);
    expect(Math.hypot(end.x - path.at(-1)[0], end.z - path.at(-1)[1])).toBeLessThan(0.6);
    expect(up ? start.y < 4.3 : Math.abs(start.y - COURT) < 0.05).toBe(true);
    expect(up ? Math.abs(end.y - COURT) < 0.05 : end.y < 4.3).toBe(true);
  }
});

// A frame of the Realistic look takes over a second on a software renderer at full size: only the counted ones are drawn.
for (const quality of ['smooth', 'detailed']) {
  test(`Realistic keeps the budget beside both landmarks, shadow redraw included, ${quality}`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.setViewportSize({ width: 640, height: 360 });
    await boot(page, `?style=realistic&quality=${quality}`, { ...UNDRAWN, people: true });
    expect((await page.evaluate(() => window.__sim.choice())).style).toBe('realistic');
    const smooth = quality === 'smooth';
    for (const [id, cap] of [['burruss-hall', smooth ? 20_000 : 40_000], ['war-memorial', smooth ? 12_000 : 16_000]]) {
      const { info, stats } = await page.evaluate(async id => {
        const sim = window.__sim;
        await sim.teleport(id === 'burruss-hall' ? 'burruss' : id);
        await sim.settled();
        sim.step(2); // draws the shadows as they are here
        return { info: sim.landmarks().find(l => l.id === id), stats: sim.stats() };
      }, id);
      expect(info).toMatchObject({ present: true, drawCalls: 1 });
      expect(info.triangles, id).toBeLessThanOrEqual(cap);
      expect(stats.shadowCalls).toBeGreaterThan(0);
      expect(stats.calls + stats.shadowCalls).toBeLessThanOrEqual(250);
      expect(stats.triangles + stats.shadowTriangles).toBeLessThanOrEqual(1_200_000);
      expect(stats.glError).toBe(0);
    }
    expect(errors).toEqual([]);
  });
}

// Lane Stadium, Torgersen Bridge, Newman Library and Squires: the teleport's name, the module's id and its caps [Classic and Smooth, Detailed].
const PLACES4 = [
  ['lane', 'lane-stadium', 20_000, 40_000], ['torgersen', 'torgersen-bridge', 10_000, 16_000],
  ['newman', 'newman-library', 10_000, 16_000], ['squires', 'squires', 8_000, 12_000],
];
// The middle of the field, and the campus south of the Drillfield with the stadium ahead: the spot and the view's yaw.
const VIEWS = [['mid-field', 371.8, 842.7, 0], ['toward the stadium', 0, 500, Math.atan2(371.8, -342.7)]];

for (const style of ['classic', 'realistic']) for (const quality of ['smooth', 'detailed']) {
  test(`the budgets hold at the four places, mid-field and toward the stadium, ${style} ${quality}`, async ({ page }) => {
    test.setTimeout(480_000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.setViewportSize({ width: 640, height: 360 });
    await boot(page, `?style=${style}&quality=${quality}`, { drawing: style !== 'realistic', people: true });
    expect((await page.evaluate(() => window.__sim.choice())).style).toBe(style);
    const within = (stats, where) => {
      expect(stats.calls + (stats.shadowCalls ?? 0), `${where}: draw calls`).toBeLessThanOrEqual(250);
      expect(stats.triangles + (stats.shadowTriangles ?? 0), `${where}: triangles`).toBeLessThanOrEqual(1_200_000);
      if (style === 'realistic') expect(stats.shadowCalls, `${where}: shadows`).toBeGreaterThan(0);
      expect(stats.glError).toBe(0);
    };
    const detailed = style === 'realistic' && quality === 'detailed';
    for (const [place, id, plain, fine] of PLACES4) {
      const { info, stats } = await page.evaluate(async ([place, id]) => {
        const sim = window.__sim;
        await sim.teleport(place);
        await sim.settled();
        sim.step(2); // draws the shadows as they are here
        return { info: sim.landmarks().find(l => l.id === id), stats: sim.stats() };
      }, [place, id]);
      expect(info).toMatchObject({ present: true, drawCalls: 1 });
      expect(info.triangles, id).toBeLessThanOrEqual(detailed ? fine : plain);
      within(stats, id);
    }
    for (const [where, x, z, yaw] of VIEWS) {
      within(await page.evaluate(async ([x, z, yaw]) => {
        const sim = window.__sim;
        await sim.teleport(x, z);
        await sim.settled();
        sim.look(yaw, 0);
        sim.step(2);
        return sim.stats();
      }, [x, z, yaw]), where);
    }
    expect(errors).toEqual([]);
  });
}
