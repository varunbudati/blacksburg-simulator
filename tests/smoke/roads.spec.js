import { test, expect } from '@playwright/test';

// Walking the streets, with the real app on the shipped data. The places are world coordinates read off the baked road
// records, so a bake that moves a street moves them too; heights are never written down here but compared with what the
// page itself says the ground and the walked surface are.

const STEP_UP = 0.45; // MOVE.STEP_UP: more than this between two looks is a fall or a snag

// Without a graphics card a large frame takes over a second.
test.use({ viewport: { width: 640, height: 360 } });
test.describe.configure({ timeout: 300_000 });

// Console and page errors, and the warnings that say a tile or a road file did not arrive.
function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error' || /road graph|tile /.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`page: ${e.message}`));
  return problems;
}

// A picture is slow without a graphics card, and no test here looks at one: only the counted frames are drawn.
// Nobody walks in these (?people=0&traffic=0), but in the test that holds a budget: it gives ''.
async function boot(page, people = '&people=0&traffic=0') {
  await page.goto(`./?style=classic${people}`); // a first visit on a graphics card is Realistic
  await page.waitForFunction(() => window.__sim, null, { timeout: 60_000 });
  await page.evaluate(() => { window.__sim.setDrawing(false); return window.__sim.ready; });
}

// Stands at the first point and runs from point to point. Gives what was seen on the way, about every half metre:
// { x, y, z, ground (the terrain), top (the highest surface) }, and whether the last point was reached.
async function walk(page, points) {
  const [x0, z0] = points[0];
  await page.evaluate(async ([x, z]) => {
    await window.__sim.teleport(x, z);
    await window.__sim.settled();
  }, [x0, z0]);
  const seen = await page.evaluate(([way]) => {
    const sim = window.__sim, out = [];
    const look = () => {
      const s = sim.state();
      out.push({ x: s.x, y: s.y, z: s.z, ground: sim.heightAt(s.x, s.z), top: sim.surfaceAt(s.x, s.z) });
      return s;
    };
    let s = look();
    for (const [tx, tz] of way.slice(1)) {
      const limit = Math.ceil(Math.hypot(tx - s.x, tz - s.z) * 4) + 20;
      for (let i = 0; i < limit && Math.hypot(tx - s.x, tz - s.z) > 0.6; i++) {
        sim.look(Math.atan2(tx - s.x, s.z - tz), 0);
        sim.setIntent({ moveZ: 1, run: Math.hypot(tx - s.x, tz - s.z) > 3 });
        sim.step(6, false);
        s = look();
      }
    }
    sim.setIntent(null);
    return out;
  }, [points]);
  const [tx, tz] = points.at(-1), last = seen.at(-1);
  return { seen, reached: Math.hypot(tx - last.x, tz - last.z) <= 1 };
}

const steps = seen => Math.max(...seen.slice(1).map((s, i) => Math.abs(s.y - seen[i].y)));
const above = seen => Math.min(...seen.map(s => s.y - s.ground)); // never under the terrain

async function crosses(page, points, what) {
  const { seen, reached } = await walk(page, points);
  expect(reached, `${what}: reached the end, got to ${seen.at(-1).x.toFixed(1)} ${seen.at(-1).z.toFixed(1)}`).toBe(true);
  const worst = seen.slice(1).find((s, i) => Math.abs(s.y - seen[i].y) > STEP_UP);
  expect(steps(seen), `${what}: the largest step${worst ? ` at ${worst.x.toFixed(1)} ${worst.z.toFixed(1)}` : ''}`).toBeLessThanOrEqual(STEP_UP);
  expect(above(seen), `${what}: under the ground`).toBeGreaterThanOrEqual(-0.01);
  return seen;
}

test('a kerb and a crosswalk at College and Main can be walked', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  // across Main Street on its crosswalk, from pavement to pavement
  const seen = await crosses(page, [[601.8, -327.9], [616.4, -339.8]], 'Main Street');
  const road = seen.filter(s => Math.hypot(s.x - 609.8, s.z + 334.4) < 3);
  expect(road.length).toBeGreaterThan(0);
  for (const s of road) expect(Math.abs(s.y - s.top), 'on the road, not sunk into it').toBeLessThan(0.02);
  // away from the crosswalk, where the walk is not dropped: down the kerb into the street and up again
  const kerb = await crosses(page, [[619.4, -313.1], [623.9, -316.9], [619.4, -313.1]], 'the kerb');
  const height = kerb.map(s => s.y);
  expect(height[0] - Math.min(...height), 'down').toBeGreaterThan(0.1);
  expect(height.at(-1) - Math.min(...height), 'and up').toBeGreaterThan(0.1);
  expect(problems).toEqual([]);
});

test('a walk is stepped onto from the grass', async ({ page }) => {
  await boot(page);
  // beside Drillfield Drive's west end, from the side away from the road
  const seen = await crosses(page, [[-264.6, 199.6], [-268.3, 201.1]], 'walk');
  const end = seen.at(-1);
  expect(Math.abs(end.y - end.top)).toBeLessThan(0.02);
  expect(end.y - end.ground, 'raised over the lawn').toBeGreaterThan(0.1);
});

test('Drillfield Drive is walked across, edge to edge', async ({ page }) => {
  await boot(page);
  const seen = await crosses(page, [[-257.2, 209.5], [-250.2, 226.1]], 'Drillfield Drive');
  expect(seen.some(s => s.y - s.ground > 0.1), 'the road lies over the lattice').toBe(true);
});

test('over and under the Prices Fork bridge', async ({ page }) => {
  const problems = watch(page);
  await boot(page);
  const over = await crosses(page, [[-1672.4, 137], [-1662.6, 130.2], [-1634.1, 108.2], [-1610.4, 86.7], [-1600.6, 79.9]], 'over');
  const middle = over.filter(s => Math.hypot(s.x + 1634.1, s.z - 108.2) < 8);
  expect(Math.min(...middle.map(s => s.y - s.ground)), 'on the deck').toBeGreaterThan(4);
  // along the motorway, under both decks
  const under = await crosses(page, [[-1651.4, 48], [-1650.5, 90], [-1648, 150]], 'under');
  expect(Math.max(...under.map(s => s.y - s.ground)), 'below the decks').toBeLessThan(1);
  expect(problems).toEqual([]);
});

// Each place where a street and US 460 cross: along the street's (or the motorway's) deck from before it to past it.
// At (-1156, 1228) the street runs through a tunnel, which has no road, so it is US 460 that is walked there.
const CROSSINGS = {
  'Southgate Drive': [[-501.5, 2036.2], [-493, 2026.3], [-475.1, 2004.8], [-457.1, 1983.3], [-448.6, 1973.4]],
  'South Main Street': [[1726.4, 3723.6], [1729.8, 3733.9], [1694.7, 3843.8], [1656.1, 3953.1], [1652.8, 3963.4]],
  'the service road by the research park': [
    [1904.5, 4250.1], [1913.1, 4261.2], [1929.2, 4284.1], [1946.8, 4305.9], [1964.6, 4327.4], [1984.8, 4346.9], [1992, 4353.6],
  ],
  'US 460 over the tunnel': [[-1183, 1209], [-1164.2, 1234], [-1145, 1258]],
  'Toms Creek Road': [[-789.8, -1983], [-798.2, -1991.5], [-822.9, -2017.7], [-844.9, -2041], [-853.2, -2049.6]],
  'Glade Road': [[-1510.2, -848.2], [-1499.1, -843.6], [-1473.2, -832.9], [-1447.3, -822.3], [-1436.2, -817.7]],
  'Prices Fork Road': [[-1600.9, 61.3], [-1610.8, 69.6], [-1637, 94.2], [-1661.9, 114.3], [-1671.4, 122.5]],
};

for (const [name, points] of Object.entries(CROSSINGS)) {
  test(`the US 460 crossing at ${name} can be walked`, async ({ page }) => {
    await boot(page);
    await crosses(page, points, name);
  });
}

test('along a highway', async ({ page }) => {
  await boot(page);
  const seen = await crosses(page, [[-1651.4, 48], [-1651.2, 53.3], [-1650, 10], [-1648, -30]], 'US 460');
  for (const s of seen.slice(5)) expect(Math.abs(s.y - s.top), 'on the carriageway').toBeLessThan(0.02);
});

test('from a street into a car park and out again', async ({ page }) => {
  await boot(page);
  await crosses(page, [[-262, 243], [-255.9, 245], [-235.7, 248.5], [-228, 228], [-235.7, 248.5], [-255.9, 245]], 'car park');
});

test('budgets hold downtown, at the start and at Hethwood with the shadow redraw, and no tile fails', async ({ page }) => {
  const problems = watch(page);
  await boot(page, '');
  for (const place of [null, 'downtown', 'hethwood']) {
    const stats = await page.evaluate(async id => {
      if (id) await window.__sim.teleport(id);
      await window.__sim.settled();
      window.__sim.step(3);
      return window.__sim.stats();
    }, place);
    const where = place ?? 'the start';
    expect(stats.glError, `${where}: glError`).toBe(0);
    expect(stats.failedTiles, `${where}: failed tiles`).toBe(0);
    expect(stats.calls, `${where}: draw calls`).toBeLessThanOrEqual(250);
    expect(stats.triangles + stats.shadowTriangles, `${where}: triangles with the shadow redraw`).toBeLessThanOrEqual(1_200_000);
  }
  expect(problems).toEqual([]);
});

test('a jump arrives off the carriageway and clear of kerbs', async ({ page }) => {
  await boot(page);
  for (const id of ['downtown', 'market-square', 'library', 'squires', 'torgersen', 'newman', 'lane']) {
    const uneven = await page.evaluate(async place => {
      await window.__sim.teleport(place);
      const s = window.__sim.state();
      return [0, 1, 2, 3].map(i => Math.abs(window.__sim.surfaceAt(s.x + 0.45 * Math.cos(i * Math.PI / 2), s.z + 0.45 * Math.sin(i * Math.PI / 2)) - s.y));
    }, id);
    expect(Math.max(...uneven), id).toBeLessThanOrEqual(0.13);
  }
});

test('a street can be walked without the road graph', async ({ page }) => {
  await page.route('**/data/roads.graph.json*', route => route.fulfill({ status: 404 }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await boot(page);
  await crosses(page, [[601.8, -327.9], [616.4, -339.8]], 'Main Street');
  expect(errors).toEqual([]);
});
