// The areas and the start places of world.config.json, against the map they were taken from: the lawn's outline and the
// driven ways round it, and the road records and outlines beside each car.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blockedAt } from '../../src/shared/nodrive.js';
import { CARS } from '../../src/shared/drive.js';
import { laneOffset, makeLine, project } from '../../src/shared/road.js';
import { pointInRing } from '../../src/shared/poly.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const { noDrive, plainGround, cars } = read('world.config.json');
const { lawn, roads } = read('tests/fixtures/drillfield-lawn.json');
const { starts } = read('tests/fixtures/car-starts.json');

function toSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
// metres to a chain of points [x, z, ...], closed when asked
function toChain(x, z, f, closed = false) {
  let best = Infinity;
  for (let i = closed ? 0 : 2; i < f.length; i += 2) {
    const j = (i + f.length - 2) % f.length;
    best = Math.min(best, toSegment(x, z, f[j], f[j + 1], f[i], f[i + 1]));
  }
  return best;
}
const ROAD_HALF = 4; // metres either side of a mapped way that count as its carriageway here
const onRoad = (x, z) => roads.some((w) => toChain(x, z, w.pts) < ROAD_HALF);

test('every point 2 m inside the mapped lawn and off a carriageway is blocked', () => {
  const xs = lawn.filter((_, i) => !(i % 2)), zs = lawn.filter((_, i) => i % 2);
  let n = 0;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 2) {
      if (!pointInRing(lawn, x, z) || toChain(x, z, lawn, true) < 2 || onRoad(x, z)) continue;
      n++;
      assert.equal(blockedAt(x, z, 0, noDrive, onRoad), true, `${x}, ${z} is open`);
    }
  }
  assert.ok(n > 10000, `only ${n} points`);
});

test('no area holds the centre line of a road but the third, which two streets cross', () => {
  // the fourth is the stadium's, see stadium-cars.test.js; the fifth, the lawn before the hall
  const allowed = [[], [], ['Alumni Mall', 'Drillfield Drive'], [], []];
  assert.equal(noDrive.length, allowed.length);
  noDrive.forEach((ring, k) => assert.deepEqual(heldBy(ring), allowed[k], `area ${k}`));
});

// Drillfield Drive runs through a corner of the plain ground, and its carriageway stays open there like any other.
test('of the roads, the plain ground holds the centre line of Drillfield Drive alone', () => {
  assert.deepEqual(plainGround.map(heldBy), [['Drillfield Drive']]);
});

// the roads whose centre line a ring holds, by name
function heldBy(ring) {
  const held = new Set();
  for (const way of roads) {
    const p = way.pts;
    for (let i = 2; i < p.length; i += 2) {
      const steps = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 0.5);
      for (let s = 0; s <= steps; s++) {
        const x = p[i - 2] + ((p[i] - p[i - 2]) * s) / steps, z = p[i - 1] + ((p[i + 1] - p[i - 1]) * s) / steps;
        if (pointInRing(ring, x, z)) held.add(way.name || String(way.id));
      }
    }
  }
  return [...held].sort();
}

test('the start point is blocked', () => {
  assert.equal(blockedAt(0, 0, 0.35, noDrive, onRoad), true);
});

test('both cars start at the kerb, clear of every lane and area', () => {
  assert.deepEqual(cars.map((c) => c[0]), ['pickup', 'small']);
  assert.deepEqual(starts.map((s) => s.kind), ['pickup', 'small']);
  cars.forEach(([kind, x, z, yaw], k) => {
    const { edges, walls } = starts[k], car = CARS[kind];
    const lines = edges.map((e) => ({ e, line: makeLine(e.line.x, e.line.z, e.line.x.map(() => 0), e.line.hl, e.line.hr, e.s0) }));
    const at = lines.map((l) => ({ ...l, p: project(l.line, x, z) })).sort((a, b) => a.p.dist - b.p.dist)[0];
    const { e, line, p } = at;
    assert.ok(e.parking.some(([a, b, side]) => p.s >= a && p.s <= b && Math.sign(p.off) === side), `${kind}: not in a parking stretch`);
    const i = line.s.findIndex((s) => s >= p.s), paved = p.off > 0 ? line.hr[i] : line.hl[i];
    assert.ok(Math.abs(paved - Math.abs(p.off) - 1.1) < 0.2, `${kind}: ${paved - Math.abs(p.off)} m in from the paved edge`);
    const along = project(line, x + Math.sin(yaw), z - Math.cos(yaw));
    assert.ok(along.s - p.s > 0.95, `${kind}: not facing along its road`);
    for (const l of lines) {
      const q = project(l.line, x, z);
      for (const dir of [1, -1]) assert.ok(Math.hypot(q.off - laneOffset(l.e, 0, dir), Math.sqrt(Math.max(0, q.dist ** 2 - q.off ** 2))) >= 2, `${kind}: in a lane`);
    }
    for (const off of car.offsets) {
      const cx = x + Math.sin(yaw) * off, cz = z - Math.cos(yaw) * off;
      assert.equal(blockedAt(cx, cz, car.radius, noDrive, () => false), false, `${kind}: in an area`);
      for (let w = 0; w < walls.length; w += 4) assert.ok(toSegment(cx, cz, ...walls.slice(w, w + 4)) >= car.radius + 2, `${kind}: by a wall`);
    }
  });
});
