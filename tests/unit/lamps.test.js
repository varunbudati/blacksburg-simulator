// Where the street lamps stand: the shipped list against the shipped town, a test a line of the rule.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LAMP, LAMPS } from '../../src/shared/lamp-posts.js';
import { stretches, loadTown, placeLamps, moduleText } from '../../tools/lib/lamps.mjs';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';
import { RIM } from '../../src/shared/nodrive.js';
import { decodeWalk, WALK_FLAG_BITS } from '../../src/shared/walk-graph.js';
import { distanceTo } from '../../src/shared/parking.js';
import { config } from './shipped-world.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const lamps = Array.from({ length: LAMPS.length / 2 }, (_, i) => [Math.round(LAMPS[2 * i] * 100) / 100, Math.round(LAMPS[2 * i + 1] * 100) / 100]);

let town;
before(() => { town = loadTown(stretches()); });

const gap = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const round = (x, z, r) => [[x, z], ...RIM.map(([c, s]) => [x + c * r, z + s * r])];
const ringGap = (ring, x, z) => {
  if (pointInRing(ring, x, z)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) best = Math.min(best, gap(x, z, ring[j], ring[j + 1], ring[i], ring[i + 1]));
  return best;
};
const walkEdges = () => decodeWalk(JSON.parse(read('public/data/walk.graph.json'))).edges;
const food = () => JSON.parse(read('public/data/food.json')).spots;

// No lamp of the list breaks the rule, and the first of them moved to `wrong` does.
function holds(broken, wrong) {
  assert.deepEqual(lamps.filter(([x, z]) => broken(x, z)), []);
  assert.ok(broken(...wrong), `a lamp at ${wrong} passes`);
}

test('the tool gives the file that is shipped, and the same twice', () => {
  const text = moduleText(placeLamps(stretches(), town));
  assert.equal(read('src/shared/lamp-posts.js').replace(/\r/g, ''), text.replace(/\r/g, ''));
  assert.equal(moduleText(placeLamps(stretches(), town)), text);
});

test('there are lamps along both sides of Main Street and College Avenue, each as solid and tall as agreed', () => {
  assert.deepEqual(LAMP, { foot: 0.22, height: 4 });
  assert.ok(lamps.length >= 30, `${lamps.length}`);
  for (const s of stretches().filter((v) => /^(Main|College)/.test(v.street))) {
    const n = lamps.filter(([x, z]) => gap(x, z, ...s.from, ...s.to) < 3).length;
    assert.ok(n >= 2, `${s.street}: ${n}`);
  }
});

test('the north-east side of Main Street has no long stretch without a lamp, from College Avenue to Roanoke Street', () => {
  const a = [620.7, -331.9], b = [728.1, -206.6], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along = lamps.filter(([x, z]) => gap(x, z, ...a, ...b) < 4)
    .map(([x, z]) => ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L).sort((p, q) => p - q);
  // 41 m: the last house fronts before Roanoke Street stand too near the kerb for one
  along.slice(1).forEach((s, i) => assert.ok(s - along[i] <= 41, `${Math.round(s - along[i])} m without one, ${Math.round(along[i])} m along`));
  assert.ok(along[0] < 5 && along.at(-1) > L - 5, `${along[0]} to ${along.at(-1)} of ${L}`);
});

test('none on a carriageway', () => {
  const driven = new Set(['road', 'junction', 'deck']);
  holds((x, z) => round(x, z, LAMP.foot + 0.1).some(([a, b]) => driven.has(town.store.roadAt(a, b)?.kind)), RIM.map(([c, s]) => [lamps[0][0] + 3 * c, lamps[0][1] + 3 * s]).find((p) => driven.has(town.store.roadAt(...p)?.kind)));
});

test('none where it narrows a pavement too much or stands in a kerb drop', () => {
  // a walk's middle is what a post there would leave least of
  const path = town.tiles.flatMap((t) => (t.roads?.walks ?? []).flatMap((w) => w.drops.map(([a, b]) => {
    const s = (a + b) / 2, i = w.line.s.findIndex((v) => v >= s);
    return i < 0 ? null : [w.line.x[i], w.line.z[i]];
  }))).find((p) => p && !town.ask.walkable(...p, LAMP.foot));
  holds((x, z) => !town.ask.walkable(x, z, LAMP.foot), path);
});

test('none on ground that is kept plain or for walking', () => {
  const rings = [...config.noDrive, ...config.plainGround];
  holds((x, z) => rings.some((ring) => ringGap(ring, x, z) < LAMP.foot + 0.3), config.plainGround[0].slice(0, 2));
});

test('none in a building, and 1.2 m of paving left to pass between each and a wall', () => {
  const near = (x, z) => town.walls.some((w) => gap(x, z, ...w) < LAMP.foot + 1.2);
  const [ax, az, bx, bz] = town.walls[0];
  holds(near, [(ax + bx) / 2, (az + bz) / 2 + 1]);
  const house = town.records.find((r) => r.rings?.length);
  holds((x, z) => town.records.some((r) => r.rings?.length && pointInRings(r.rings, x, z)), inside(house.rings));
});

// a point within an outline
function inside(rings) {
  const r = rings[0];
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 4) % r.length, p = [(r[i] + r[j]) / 2, (r[i + 1] + r[j + 1]) / 2];
    if (pointInRings(rings, ...p)) return p;
  }
  throw new Error('no point within');
}

test('none in a tree or within 1 m of a trunk', () => {
  holds((x, z) => town.trunks.some(([a, b, r]) => Math.hypot(x - a, z - b) < r + 1), [town.trunks[0][0] + 0.5, town.trunks[0][1]]);
});

test('none within 2.5 m of a light pole, a sign or a bus stop', () => {
  assert.ok(town.posts.length > 10, `${town.posts.length}`);
  holds((x, z) => town.posts.some(([a, b]) => Math.hypot(x - a, z - b) < 2.5), [town.posts[0][0] + 2, town.posts[0][1]]);
});

test('none before a shop door', () => {
  assert.ok(town.fronts.length > 40, `${town.fronts.length}`);
  // the lamp's place as seen from the street: along the door from its left end, and out from its wall
  const before = (x, z) => town.fronts.some(([ax, az, bx, bz]) => {
    const L = Math.hypot(bx - ax, bz - az), s = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L, out = ((z - az) * (bx - ax) - (x - ax) * (bz - az)) / L;
    return s > -1.2 && s < L + 1.2 && out > 0 && out < 9;
  });
  // out from a door is away from the building it is in
  const [ax, az, bx, bz] = town.fronts[0], L = Math.hypot(bx - ax, bz - az);
  const out = [(ax + bx) / 2 - ((bz - az) / L) * 2, (az + bz) / 2 + ((bx - ax) / L) * 2];
  assert.ok(!town.records.some((r) => r.rings?.length && pointInRings(r.rings, ...out)));
  holds(before, out);
});

test('none at an arrival, or behind it where the camera is', () => {
  const spots = food();
  const near = (x, z) => spots.some((s) => gap(x, z, s[6], s[7], s[6] - Math.sin(s[8]) * 4, s[7] + Math.cos(s[8]) * 4) < 1.2);
  holds(near, [spots.find((s) => s[2] === 'downtown')[6], spots.find((s) => s[2] === 'downtown')[7]]);
});

test('none in a parking bay where a car or its door comes', () => {
  assert.ok(town.parked.length > 50, `${town.parked.length}`);
  holds((x, z) => town.parked.some((o) => distanceTo(o, x, z) < LAMP.foot + 0.45), [town.parked[0].x, town.parked[0].z]);
});

test('none in the way of a walk, or close by a crosswalk', () => {
  const edges = walkEdges();
  const near = (x, z) => edges.some(({ pts, flags }) => {
    for (let i = 3; i < pts.length; i += 3) if (gap(x, z, pts[i - 3], pts[i - 1], pts[i], pts[i + 2]) < (flags & WALK_FLAG_BITS.CROSSING ? 1.5 : 0.62)) return true;
    return false;
  });
  const crossing = edges.find((e) => e.flags & WALK_FLAG_BITS.CROSSING && Math.hypot(e.pts[0] - 660, e.pts[2] + 262) < 100);
  holds(near, [crossing.pts[0] + 0.3, crossing.pts[2] + 0.3]);
});

test('none by where your own cars first stand', () => {
  holds((x, z) => config.cars.some(([, a, b]) => Math.hypot(x - a, z - b) < 3), [config.cars[1][1] + 1, config.cars[1][2]]);
});

test('no two close together', () => {
  const near = (x, z) => lamps.some(([a, b]) => { const d = Math.hypot(x - a, z - b); return d > 0 && d < 6; });
  holds(near, [lamps[1][0] + 1, lamps[1][1]]);
});
