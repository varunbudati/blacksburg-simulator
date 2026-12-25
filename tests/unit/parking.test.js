import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bays, parkingBays, PARKED, KINDS, ALLOWED } from '../../src/shared/parking.js';
import { makeLine, MARK, roadSurface } from '../../src/shared/road.js';
import { blockedAt } from '../../src/shared/nodrive.js';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url)));

// A made-up tile 0_0. Coordinates of areas and paths in the JSON are decimetres from the tile's corner.
const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const dm = (ring) => ring.map((v) => v * 10);
function tile({ areas = [], paths = [], trees = [], edges = [], walls = [], records = [] } = {}) {
  const roads = { edges, walks: [], polys: [] };
  return {
    tx: 0, tz: 0, records, walls: Float32Array.from(walls), ranged: [], surfaces: [],
    json: { a: areas.map(([k, ...ring]) => ({ k, r: ring.map(dm) })), p: paths, t: trees },
    roads, roadSurface: roadSurface(roads),
  };
}
// A straight road along +x at z, `half` metres either side, parking on the given sides from a to b.
function road({ z = 100, x0 = 0, x1 = 200, half = 5.8, nom = 3.6, parking = [[8, 190, 1], [8, 190, -1]], id = 1, cls = 6, flags = 0, o } = {}) {
  const n = 2, line = makeLine([x0, x1], [z, z], [0, 0], [half, half], [half, half]);
  assert.equal(line.n, n);
  return { id, cls, flags, lanes: [1, 1], nom, line, o: o ?? [0, x1 - x0], ends: [0, x1 - x0], parking, gaps: [], lot: [], marks: [], piers: [], skirt: [] };
}
const none = { noDrive: [], plain: [], keep: [] };

// the four corners of a parked car
function corners({ x, z, yaw, kind }) {
  const { length, width } = PARKED[KINDS[kind]], fx = Math.sin(yaw), fz = -Math.cos(yaw);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [
    x + (fx * u * length) / 2 - (fz * v * width) / 2, z + (fz * u * length) / 2 + (fx * v * width) / 2,
  ]);
}
function overlap(a, b) {
  const A = corners(a), B = corners(b);
  for (const quad of [A, B]) {
    for (let i = 0; i < 4; i++) {
      const [px, pz] = quad[i], [qx, qz] = quad[(i + 1) % 4], nx = qz - pz, nz = px - qx;
      const on = (s) => s.map(([x, z]) => x * nx + z * nz);
      const a1 = on(A), b1 = on(B);
      if (Math.max(...a1) < Math.min(...b1) || Math.max(...b1) < Math.min(...a1)) return false;
    }
  }
  return true;
}
const noOverlaps = (list) => {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) assert.ok(!overlap(list[i], list[j]), `cars ${i} and ${j} are in each other`);
};
const lot = () => tile({ areas: [['parking', rect(20, 20, 80, 60)]] });

test('same input, same cars', () => {
  const a = bays(lot(), none), b = bays(lot(), none);
  assert.ok(a.length > 10);
  assert.deepEqual(a, b);
  for (const c of a) assert.ok(c.kind >= 0 && c.kind < KINDS.length && c.colour >= 0 && c.colour < ALLOWED.colours);
});

test('a 60 x 40 m lot with no aisle gets at least three rows, all inside it, none in another', () => {
  const list = bays(lot(), none);
  const rows = new Set(list.map((c) => Math.round(c.z)));
  assert.ok(rows.size >= 3, [...rows].join());
  for (const c of list) for (const [x, z] of corners(c)) assert.ok(x >= 20 && x <= 80 && z >= 20 && z <= 60);
  noOverlaps(list);
});

test('about two bays in three are taken, and the cars are not all alike', () => {
  const list = bays(tile({ areas: [['parking', rect(10, 10, 240, 240)]] }), none, { cap: Infinity });
  // rows of 85 bays; 13 rows
  const all = bays(tile({ areas: [['parking', rect(10, 10, 240, 240)]] }), none, { cap: Infinity, taken: 1 });
  assert.ok(list.length / all.length > 0.6 && list.length / all.length < 0.7, `${list.length}/${all.length}`);
  assert.equal(new Set(list.map((c) => c.kind)).size, KINDS.length);
  assert.ok(new Set(list.map((c) => c.colour)).size >= 5);
});

test('none over the cap of a tile', () => {
  const data = tile({ areas: [['parking', rect(10, 10, 240, 240)]] });
  assert.equal(bays(data, none, { cap: 50 }).length, 50);
});

test('street bays are parallel, along the traffic, 1.1 m in from the paved edge and inside o', () => {
  const list = bays(tile({ edges: [road({ o: [0, 100] })] }), none, { taken: 1 });
  assert.ok(list.length >= 20);
  for (const c of list) {
    assert.ok(Math.abs(Math.abs(c.z - 100) - 4.7) < 0.01, `z ${c.z}`);
    assert.ok(c.x < 100 && c.x > 8 && c.x < 190);
    // right of an eastbound road is south, and faces east; the other side faces west
    assert.ok(Math.abs(Math.sin(c.yaw) - (c.z > 100 ? 1 : -1)) < 1e-6);
  }
  const xs = list.filter((c) => c.z > 100).map((c) => c.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1] - 6) < 1e-6);
});

test('a street with no room beside the lanes gets none', () => {
  assert.equal(bays(tile({ edges: [road({ half: 3.6 })] }), none, { taken: 1 }).length, 0);
});

test('lots with aisles park at right angles on both sides of them', () => {
  const aisle = road({ z: 40, x0: 20, x1: 80, half: 3, nom: 3, parking: [], cls: 10 });
  aisle.lot = [[0, 60]]; // in a car park: no ribbon
  const list = bays(tile({ areas: [['parking', rect(20, 20, 80, 60)]], edges: [aisle] }), none, { taken: 1 });
  assert.ok(list.length >= 30, `${list.length}`);
  for (const c of list) {
    assert.ok(Math.abs(Math.cos(c.yaw)) > 0.999, 'across the aisle');
    for (const [, z] of corners(c)) assert.ok(Math.abs(z - 40) >= 3, 'clear of the aisle');
  }
  assert.ok(list.some((c) => c.z < 40) && list.some((c) => c.z > 40));
  noOverlaps(list);
});

test('a shallow lot gets one row, a sliver one parked along it', () => {
  const one = bays(tile({ areas: [['parking', rect(20, 20, 80, 30)]] }), none, { taken: 1 });
  assert.ok(one.length > 10);
  assert.equal(new Set(one.map((c) => Math.round(c.z))).size, 1);
  const along = bays(tile({ areas: [['parking', rect(20, 20, 80, 23)]] }), none, { taken: 1 });
  assert.ok(along.length >= 8);
  for (const c of along) assert.ok(Math.abs(Math.sin(c.yaw)) > 0.999);
});

test('none in a wall, a building, a walk, another road, a tree trunk or past the edge of its tile', () => {
  const data = tile({
    areas: [['parking', rect(20, 20, 80, 60)], ['parking', rect(236, 20, 263, 80)], ['paving', rect(20, 20, 30, 60)]],
    walls: [50, 0, 50, 100],
    records: [{ rings: [rect(60, 20, 70, 60)], gaps: [] }],
    paths: [{ k: 'walk', w: 2, pts: [200, 420, 900, 420] }],
    trees: [350, 228, 8, 0],
    edges: [road({ z: 52, x0: 0, x1: 100, half: 3, nom: 3, parking: [] })],
  });
  const list = bays(data, none, { taken: 1 });
  assert.ok(list.length > 0);
  for (const c of list) {
    const q = corners(c), xs = q.map((p) => p[0]), zs = q.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    assert.ok(!(x0 < 50 && x1 > 50), 'wall');
    assert.ok(!(x0 < 70 && x1 > 60 && x1 < 90), 'building');
    assert.ok(!(z0 < 43 && z1 > 41 && x0 < 90), 'walk');
    assert.ok(!(z0 < 55 && z1 > 49 && x0 < 100), 'road');
    assert.ok(Math.hypot(Math.max(x0 - 35, 0, 35 - x1), Math.max(z0 - 22.8, 0, 22.8 - z1)) >= 0.4, 'trunk');
    assert.ok(x0 >= 30 || x0 > 200, 'paving');
    assert.ok(x1 < 256, 'tile edge');
  }
});

test('none within 4 m of a kept point', () => {
  const list = bays(lot(), { ...none, keep: [[35, 30]] }, { taken: 1 });
  assert.ok(list.length > 0);
  for (const c of list) {
    const q = corners(c);
    const dx = Math.max(Math.min(...q.map((p) => p[0])) - 35, 0, 35 - Math.max(...q.map((p) => p[0])));
    const dz = Math.max(Math.min(...q.map((p) => p[1])) - 30, 0, 30 - Math.max(...q.map((p) => p[1])));
    assert.ok(Math.hypot(dx, dz) >= 4);
  }
});

test('none on the lawn or within 50 m of the plain ground or 25 m of a no-drive ring', () => {
  const ringDistance = (ring, x, z) => {
    if (blockedAt(x, z, 0, [ring], () => false)) return 0;
    let best = Infinity;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1];
      const t = Math.max(0, Math.min(1, ((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t));
    }
    return best;
  };
  const areas = { noDrive: config.noDrive, plain: config.plainGround, keep: [] };
  // car parks over the whole of the four tiles round the start
  let count = 0;
  for (let tx = -2; tx <= 1; tx++) {
    for (let tz = -2; tz <= 1; tz++) {
      const data = tile({ areas: [['parking', rect(0, 0, 256, 256)]] });
      Object.assign(data, { tx, tz });
      for (const c of bays(data, areas, { cap: Infinity, taken: 1 })) {
        count++;
        for (const ring of config.plainGround) assert.ok(ringDistance(ring, c.x, c.z) >= 50);
        for (const ring of config.noDrive) assert.ok(ringDistance(ring, c.x, c.z) >= 25);
      }
    }
  }
  assert.ok(count > 1000, 'the rule is not met by parking nowhere');
});

test('a slice of the work is under 4 ms on a full tile', () => {
  const data = tile({
    areas: [['parking', rect(10, 10, 240, 240)]],
    records: Array.from({ length: 200 }, (_, i) => ({ rings: [rect(i, 245, i + 1, 250)], gaps: [] })),
    edges: [road({ z: 5 })],
  });
  // each slice at its quickest of seven runs: a collection or a busy machine slows one run, not the same slice each time
  const times = [];
  for (let run = 0; run < 7; run++) {
    const work = parkingBays(data, none);
    let i = 0, step;
    do { const t = performance.now(); step = work.next(); times[i] = Math.min(times[i] ?? Infinity, performance.now() - t); i++; } while (!step.done);
  }
  const worst = Math.max(...times);
  assert.ok(worst < 4, `${worst} ms`);
});

test('two cars of neighbouring tiles never stand in each other: each keeps to its own tile', () => {
  // the same street, stretches and lot over the edge at x = 256, each tile knowing only its own cars
  const at = (tx, phase) => {
    const data = tile({
      areas: [['parking', rect(tx ? -20 : 180, 120, tx ? 80 : 280, 180)]],
      edges: [road({ x0: tx ? 244 + phase : 100, x1: tx ? 400 : 268, parking: [[0, 150, 1], [0, 150, -1]] })],
    });
    return Object.assign(data, { tx });
  };
  for (let phase = 0; phase < 6; phase += 0.5) {
    const west = bays(at(0, 0), none, { taken: 1 }), east = bays(at(1, phase), none, { taken: 1 });
    assert.ok(west.length > 10 && east.length > 10);
    for (const c of west) for (const [x] of corners(c)) assert.ok(x <= 256 - 0.14, `a car of the west tile at ${x}`);
    for (const c of east) for (const [x] of corners(c)) assert.ok(x >= 256 + 0.14, `a car of the east tile at ${x}`);
    for (const a of west) for (const b of east) assert.ok(!overlap(a, b));
  }
});

// the body of a car without what a mirror may hang over, as a fine mesh of points
function body({ x, z, yaw, kind }, inset) {
  const { length, width } = PARKED[KINDS[kind]], fx = Math.sin(yaw), fz = -Math.cos(yaw), l = length / 2 - inset, w = width / 2 - inset;
  const out = [];
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 16; j++) {
    const u = -l + (i * l) / 20, v = -w + (j * w) / 8;
    out.push([x + fx * u - fz * v, z + fz * u + fx * v]);
  }
  return out;
}

test('no car on a walk of the road record by more than its mirror, in a car park or along a street', () => {
  for (let offset = 0; offset < 3; offset += 0.3) {
    // a walk that wanders across a car park and cuts into the parking lane of a street
    const roads = {
      edges: [road({ z: 100 })], polys: [],
      walks: [{ flags: 0, width: 1.6, road: 1, strip: [[0, 0, 1]], pave: [[0, 0]], drops: [], skirt: [], line: makeLine([20, 80], [30 + offset, 50 + offset], [0, 0], [0.8, 0.8], [0.8, 0.8]) },
        { flags: 0, width: 1.6, road: 1, strip: [[0, 0, 1]], pave: [[0, 0]], drops: [], skirt: [], line: makeLine([20, 190], [105.3 + offset / 3, 106.3 + offset / 3], [0, 0], [0.8, 0.8], [0.8, 0.8]) }],
    };
    const data = tile({ areas: [['parking', rect(20, 20, 80, 60)]] });
    data.roads = roads;
    data.roadSurface = roadSurface(roads);
    assert.ok(data.roadSurface.at(50, 40 + offset)?.kind === 'walk', 'the walk is laid');
    for (const c of bays(data, none, { taken: 1 })) {
      const on = body(c, 0.14).filter(([x, z]) => data.roadSurface.at(x, z)?.kind === 'walk').length;
      assert.equal(on, 0, `offset ${offset}: a car at ${c.x.toFixed(1)} ${c.z.toFixed(1)} on a walk`);
    }
  }
});

test('no car reaches into the travel lane, at the narrowest widening that parks one', () => {
  let count = 0;
  for (const widened of [1.9, 2, 2.1, 2.2, 2.6]) {
    for (const c of bays(tile({ edges: [road({ half: 3.6 + widened })] }), none, { taken: 1 })) {
      count++;
      for (const [, z] of corners(c)) assert.ok(Math.abs(z - 100) >= 3.6 - 0.001, `${KINDS[c.kind]} ${(3.6 - Math.abs(z - 100)).toFixed(2)} m into the lane at ${widened}`);
      for (const [, z] of corners(c)) assert.ok(Math.abs(z - 100) <= 3.6 + widened + 0.13, 'and no further out than its mirror');
    }
  }
  assert.ok(count > 100);
});

test('a street bay on a narrow road keeps 2.25 m from the middle of a lane', () => {
  // lanes 2.4 m wide: the middle of each 1.2 m from the middle of the road
  const list = bays(tile({ edges: [road({ nom: 2.4, half: 4.4 })] }), none);
  for (const c of list) assert.ok(Math.abs(Math.abs(c.z - 100) - 1.2) >= 2.25 - 1e-9, `at ${c.z - 100} from the middle`);
});

test('no street bay just before a stop or give way bar, or a crosswalk, on the side it is read from', () => {
  // marks [s, kind, side]: side 1 for traffic running +x, whose right is the parking side 1, -1 the other way
  const street = road();
  street.marks = [[150, MARK.STOP, 1, 0], [50, MARK.GIVE, -1, 0], [100, MARK.LINES, 0, 0]];
  const list = bays(tile({ edges: [street] }), none, { taken: 1, cap: Infinity });
  const on = (side) => list.filter((c) => Math.sign(c.z - 100) === side).map((c) => c.x);
  for (const [side, from, to] of [[1, 126, 150], [1, 90, 100], [-1, 50, 74], [-1, 100, 110]]) {
    assert.ok(!on(side).some((x) => x > from && x < to), `${side}: a car in ${from}..${to}: ${on(side)}`);
  }
  // and only there: past a bar, and across the street from it, they park
  assert.ok(on(1).some((x) => x > 150 && x < 170), 'past the bar');
  assert.ok(on(-1).some((x) => x > 126 && x < 150), 'the other side');
  assert.ok(on(1).some((x) => x > 50 && x < 74), 'the other side of the other bar');
});
