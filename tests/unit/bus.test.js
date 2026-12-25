// bus.js: the town bus. Its size, stops and way on unseen on made-up paths; then the shipped loop on the shipped roads,
// with the whole body against the drawn carriageway on every corner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUS, createBus, newBus } from '../../src/shared/bus.js';
import { SWING } from '../../src/shared/bus-swing.js';
import { SIZES } from '../../src/world/traffic-mesh.js';
import { createRoads } from '../../src/shared/lanes.js';
import { decodeRoads, MARK, project, roadSurface } from '../../src/shared/road.js';
import { decodeWalk, WALK_FLAG_BITS } from '../../src/shared/walk-graph.js';
import { pointInRing } from '../../src/shared/poly.js';
import { crosswalks } from '../../tools/lib/roads/traffic.mjs';

const DT = 1 / 30;

// a path of places [x, z] 0.5 m apart along x, then round a right turn of radius R to the south
function corner(R = 12, lead = 30) {
  const pts = [];
  for (let s = 0; s < lead; s += 0.5) pts.push([s - lead, -R]);
  for (let a = 0; a < Math.PI / 2; a += 0.5 / R) pts.push([R * Math.sin(a), -R * Math.cos(a)]);
  for (let s = 0; s <= 30; s += 0.5) pts.push([R, s]);
  const path = { n: pts.length, x: new Float32Array(pts.length), y: new Float32Array(pts.length), z: new Float32Array(pts.length), s: new Float32Array(pts.length) };
  pts.forEach(([x, z], i) => { path.x[i] = x; path.z[i] = z; path.s[i] = i ? path.s[i - 1] + Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]) : 0; });
  return path;
}

// two legs of 100 m with a stop 40 m along the first
const two = () => createBus([0, 2], [[0, 400]], null, [0, 2].map((d) => ({ d, k: 0, len: 100, edge: 100, from: 0, w: [0, 0] })));

// metres from (x, z) to the body of a bus
function toBody(bus, x, z) {
  const hx = Math.sin(bus.yaw), hz = -Math.cos(bus.yaw), dx = x - bus.x, dz = z - bus.z;
  return Math.hypot(Math.max(Math.abs(dx * hx + dz * hz) - BUS.length / 2, 0), Math.max(Math.abs(dz * hx - dx * hz) - BUS.width / 2, 0));
}

test('the bus is the size of the one drawn', () => {
  assert.deepEqual([BUS.length, BUS.width, BUS.height], [SIZES.bus.length, SIZES.bus.width, SIZES.bus.height]);
});

test('unseen it goes along the loop at 8 m/s and stands 15 s at a stop', () => {
  const api = two(), bus = newBus();
  api.advance(bus, 5);
  assert.deepEqual([bus.i, bus.s], [0, 40]);
  api.advance(bus, 14.9);
  assert.equal(bus.s, 40);
  api.advance(bus, 0.1 + 1);
  assert.ok(Math.abs(bus.s - 48) < 1e-6, `${bus.s}`);
  api.advance(bus, (52 + 100) / 8);
  assert.equal(bus.i, 0);
  assert.ok(Math.abs(bus.s) < 1e-6, `once round, ${bus.s}`);
  api.advance(bus, 5 + 15 + 1);
  assert.ok(Math.abs(bus.s - 48) < 1e-6, `it stops there again, ${bus.s}`);
});

test('where it can be seen it stands 15 s at its stop, once', () => {
  const api = two(), bus = newBus();
  assert.equal(api.stopAt(0), 40);
  assert.equal(api.stopAt(1), null);
  assert.equal(api.stand(bus, DT, 20, 8), 20);
  let t = 0;
  while (api.stand(bus, DT, 0.2, 0) !== Infinity) t += DT;
  assert.ok(Math.abs(t - BUS.dwell) < 0.1, `${t}`);
  assert.equal(api.stand(bus, DT, 0, 0), Infinity);
});

test('the rear axle is dragged: it cuts inside the corner and the front keeps to the path', () => {
  const api = two(), bus = newBus(), path = corner();
  let inmost = Infinity;
  for (bus.s = 12; bus.s < path.s[path.n - 1]; bus.s += 0.3) {
    api.trail(bus, path);
    const hx = Math.sin(bus.yaw), hz = -Math.cos(bus.yaw);
    assert.ok(Math.abs(Math.hypot(bus.x + hx * BUS.length / 2 - bus.rx, bus.z + hz * BUS.length / 2 - bus.rz) - BUS.axle) < 1e-6);
    if (bus.rx > 0 && bus.rz < 0) inmost = Math.min(inmost, Math.hypot(bus.rx, bus.rz));
  }
  assert.ok(inmost < 11, `the axle rounds the corner at ${inmost} m of 12`);
});

test('the outline ahead is where the body then is', () => {
  const api = two(), bus = newBus(), path = corner(), list = new Float64Array(6 * 80);
  bus.s = 20;
  api.trail(bus, path);
  const n = api.sweep(bus, path, list);
  assert.equal(n, 61);
  for (let j = 0; j < n; j++) {
    api.trail(bus, path);
    assert.ok(Math.hypot(bus.x - list[6 * j], bus.z - list[6 * j + 2]) < 0.05, `place ${j}`);
    bus.s += 0.5;
  }
  assert.equal(api.blocks(list, n, list[6 * 40], 0, list[6 * 40 + 2], 0.35) >= 0, true);
  assert.equal(api.blocks(list, n, list[6 * 40], 9, list[6 * 40 + 2], 0.35), -1);
});

test('no 0.35 m walker gets more than 0.15 m into its side', () => {
  const api = two(), bus = newBus(), list = [];
  assert.equal(api.circles(bus, list, 0), 3 * BUS.circles);
  for (let along = -BUS.length / 2; along <= BUS.length / 2; along += 0.05) {
    // walking at the side from 3 m off, as far as the circles let them
    let out = 3;
    const free = (v) => list.every((_, i) => i % 3 || Math.hypot(v - list[i], -along - list[i + 1]) >= list[i + 2] + 0.35);
    while (out > 0 && free(out - 0.005)) out -= 0.005;
    assert.ok(BUS.width / 2 - (out - 0.35) <= 0.15, `${along.toFixed(2)} along: ${(BUS.width / 2 - (out - 0.35)).toFixed(2)}`);
  }
});

// -- the shipped loop ------------------------------------------------------------------------------

const read = (name) => JSON.parse(readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8'));
let world;
function shipped() {
  if (world) return world;
  const graph = read('public/data/roads.graph.json'), traffic = read('public/data/traffic.json'), config = read('world.config.json');
  const roads = createRoads(graph, traffic), cells = new Map();
  for (const key of Object.keys(read('public/data/manifest.json').tiles)) {
    const tile = read(`public/data/t/${key}.json`);
    if (!tile.r) continue;
    const decoded = decodeRoads(tile.r, ...key.split('_').map(Number));
    roads.addPieces(key, decoded.edges, decoded.polys);
    const surface = roadSurface(decoded), b = surface.box;
    for (let i = Math.floor(b.minX / 32); i <= Math.floor(b.maxX / 32); i++) {
      for (let j = Math.floor(b.minZ / 32); j <= Math.floor(b.maxZ / 32); j++) {
        const c = i * 100003 + j;
        if (!cells.has(c)) cells.set(c, []);
        cells.get(c).push(surface);
      }
    }
  }
  const onRoad = (x, z, y) => {
    let best = null;
    for (const surface of cells.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32)) ?? []) {
      const hit = surface.at(x, z, y + 1.5);
      if (hit && !(best?.h >= hit.h)) best = hit;
    }
    return best?.kind === 'road' || best?.kind === 'junction' || best?.kind === 'deck';
  };
  // the baked pieces meet with hairline gaps: what is within 3 cm of carriageway is on it
  const paved = (x, z, y) => onRoad(x, z, y) || around.some(([a, b]) => onRoad(x + a * 0.03, z + b * 0.03, y));
  const bus = traffic.bus;
  return (world = { graph, roads, traffic, cells, onRoad: paved, kept: [...config.noDrive, ...config.plainGround], api: createBus(bus.route, bus.stops, roads) });
}

// drives the loop's legs from..to (a leg before them to settle), calling seen(bus, leg, path) every 0.3 m
function drive(api, from, to, seen) {
  const bus = newBus(), path = {}, wrap = (i) => (i + api.legs) % api.legs;
  bus.i = wrap(from - 2);
  for (let i = from - 2; i <= to; i++) {
    bus.i = wrap(i);
    assert.ok(api.path(bus.i, path), `leg ${bus.i} is loaded`);
    for (; bus.s < path.boxTo; bus.s += 0.3) {
      api.trail(bus, path);
      if (i >= from) seen(bus, bus.i, path);
    }
    bus.s -= path.boxTo;
  }
}

// the body's outline, at most `gap` apart: [along from the front, right of the middle]
function outlineOf(gap) {
  const out = [], nu = Math.ceil(BUS.length / gap), nv = Math.ceil(BUS.width / gap);
  for (let i = 0; i <= nu; i++) out.push([(BUS.length * i) / nu, -BUS.width / 2], [(BUS.length * i) / nu, BUS.width / 2]);
  for (let i = 1; i < nv; i++) out.push([0, -BUS.width / 2 + (BUS.width * i) / nv], [BUS.length, -BUS.width / 2 + (BUS.width * i) / nv]);
  return out;
}
const worldAt = (bus, [u, v]) => {
  const hx = Math.sin(bus.yaw), hz = -Math.cos(bus.yaw), back = BUS.length / 2 - u;
  return [bus.x + hx * back - hz * v, bus.z + hz * back + hx * v];
};
const around = Array.from({ length: 32 }, (_, a) => [Math.cos((a * Math.PI) / 16), Math.sin((a * Math.PI) / 16)]);

test('the table of the swing fits the shipped loop, and its stops are on it', () => {
  const { api, traffic, roads } = shipped(), { route, stops } = traffic.bus;
  assert.deepEqual(SWING.map((l) => l.d), route, 'run node tools/bus-swing.mjs');
  const path = {};
  for (let i = 0; i < route.length; i++) {
    assert.ok(api.path(i, path), `leg ${i}`);
    assert.ok(Math.abs(path.boxTo - api.lengthOf(i)) < 0.1, `leg ${i}: run node tools/bus-swing.mjs`);
    assert.equal(Number(path.move.split('>')[2]), api.lane((i + 1) % route.length), `leg ${i} leads into the next one's lane`);
    assert.ok(roads.next(route[i]).includes(api.next(i)), `leg ${i}`);
  }
  const at = Array.from({ length: route.length }, (_, i) => api.stopAt(i)).filter((s) => s !== null);
  assert.equal(at.length, stops.length);
});

test('a bus standing at any stop is clear of the crossing behind, of crosswalks and of the line ahead', () => {
  const { graph, traffic } = shipped(), { route, stops } = traffic.bus, E = graph.e;
  const marks = new Map(); // edge -> s of its crosswalks, painted or walked
  const walked = crosswalks(decodeWalk(read('public/data/walk.graph.json')));
  for (const key of Object.keys(read('public/data/manifest.json').tiles)) {
    const tile = read(`public/data/t/${key}.json`);
    for (const p of tile.r ? decodeRoads(tile.r, ...key.split('_').map(Number)).edges : []) {
      if (!marks.has(p.id)) marks.set(p.id, new Set());
      for (const [s, kind] of p.marks ?? []) if (kind >= MARK.LADDER && kind <= MARK.BRICK) marks.get(p.id).add(s);
      for (const c of walked) {
        const hit = project(p.line, c.x, c.z);
        if (hit.dist < p.nom + 1 && hit.s > p.o[0] && hit.s <= p.o[1]) marks.get(p.id).add(hit.s);
      }
    }
  }
  // where roads meet: the crossings, and a service road's mouth too
  const crossing = new Set(traffic.j.flatMap((j) => j.n)), nodes = new Set(crossing), meet = new Map();
  for (let e = 0; e < E.length / 9; e++) if (E[9 * e + 3] <= 8) for (const n of [E[9 * e], E[9 * e + 1]]) meet.set(n, (meet.get(n) ?? 0) + 1);
  for (const [n, count] of meet) if (count >= 3) nodes.add(n);
  const arms = new Map(traffic.j.flatMap((j) => j.a).map((a) => [`${a[0]} ${a[1]}`, a[3] / 10]));
  const lengthOf = (d) => E[9 * (d >> 1) + 2] / 10;
  for (const [index, dm] of stops) {
    let i = index, d = route[i], u = d & 1 ? lengthOf(d) - dm / 10 : dm / 10, left = BUS.length;
    const line = arms.get(`${d >> 1} ${d & 1 ? 0 : 1}`);
    if (line !== undefined) assert.ok(u <= (d & 1 ? lengthOf(d) - line : line) + 0.05, `stop of leg ${index} is past its line`);
    for (const s of marks.get(d >> 1)) {
      const at = d & 1 ? lengthOf(d) - s : s;
      assert.ok(at - 1.5 >= u - 0.05 || at + 1.5 <= u - left + 0.05, `stop of leg ${index}: a crosswalk at ${at}, the front at ${u}`);
    }
    // back along the road, the whole bus
    while (left > u) {
      assert.ok(!nodes.has(E[9 * (d >> 1) + (d & 1)]), `stop of leg ${index}: the rear is in the crossing behind, ${(left - u).toFixed(1)} m`);
      left -= u;
      i = (i + route.length - 1) % route.length;
      d = route[i];
      u = lengthOf(d);
      for (const s of marks.get(d >> 1)) {
        const at = d & 1 ? lengthOf(d) - s : s;
        assert.ok(at + 1.5 <= u - left + 0.05, `stop of leg ${index}: a crosswalk at ${at} of the road behind`);
      }
    }
    const behind = E[9 * (d >> 1) + (d & 1)], least = crossing.has(behind) ? Math.min(7, lengthOf(d) / 2) : 2.5;
    if (nodes.has(behind)) assert.ok(u - left >= least, `stop of leg ${index}: ${(u - left).toFixed(1)} m from the node behind`);
  }
});

test('round the whole loop the body stays on the carriageway, and never over kept ground', () => {
  const { api, onRoad, kept } = shipped(), outline = outlineOf(0.25);
  let worst = 0, where = '';
  drive(api, 0, api.legs - 1, (bus, leg) => {
    for (const p of outline) {
      const [x, z] = worldAt(bus, p);
      if (onRoad(x, z, bus.y)) continue;
      assert.ok(!kept.some((ring) => pointInRing(ring, x, z)), `kept ground, leg ${leg} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      let off = 0.05;
      while (off < 4 && !around.some(([a, b]) => onRoad(x + a * off, z + b * off, bus.y))) off += 0.05;
      if (off > worst) { worst = off; where = `leg ${leg} at ${x.toFixed(1)}, ${z.toFixed(1)}`; }
    }
  });
  assert.ok(worst <= 0.15, `${worst.toFixed(2)} m off, ${where}`);
});

test('a person at the inner kerb of a turn is not touched and does not hold the bus for good', () => {
  const { api, roads, onRoad, traffic } = shipped(), { route } = traffic.bus, outline = outlineOf(1);
  const list = new Float64Array(6 * 80);
  let turns = 0;
  for (let leg = 0; leg < api.legs; leg++) {
    const turn = roads.turn(route[leg], api.next(leg));
    if (turn === 'through') continue;
    turns++;
    // the place off the carriageway, 0.5 m beyond its edge, that the body comes nearest to
    let near = null, best = Infinity;
    const side = turn === 'right' ? BUS.width / 2 : -BUS.width / 2;
    drive(api, leg, leg, (bus) => {
      for (const p of outline.filter((q) => q[1] === side)) {
        const [x, z] = worldAt(bus, p), hx = Math.sin(bus.yaw), hz = -Math.cos(bus.yaw), out = Math.sign(side);
        let off = 0;
        while (off < 6 && onRoad(x - hz * out * off, z + hx * out * off, bus.y)) off += 0.1;
        if (off < best) { best = off; near = [x - hz * out * (off + 0.5), z + hx * out * (off + 0.5), bus.y]; }
      }
    });
    if (!near) continue;
    const [px, pz, py] = near;
    // as the traffic would drive it: it stops half a metre short of what its outline would meet
    const bus = newBus(), path = {};
    let i = (leg - 1 + api.legs) % api.legs, done = 0, t = 0;
    bus.i = i;
    api.path(i, path);
    const most = (api.lengthOf(i) + api.lengthOf(leg)) / 5 + 10; // at 5 m/s, and no long wait
    while (done < 2 && t < most) {
      api.trail(bus, path);
      assert.ok(toBody(bus, px, pz) >= 0.35, `leg ${leg}: touched by ${(0.35 - toBody(bus, px, pz)).toFixed(2)}`);
      const gap = api.blocks(list, api.sweep(bus, path, list), px, py, pz, 0.35);
      bus.s += Math.min(5 * DT, gap < 0 ? Infinity : Math.max(gap - 0.5, 0));
      t += DT;
      if (bus.s >= path.boxTo) { bus.s -= path.boxTo; i = (i + 1) % api.legs; bus.i = i; api.path(i, path); done++; }
    }
    assert.equal(done, 2, `stuck at the turn of leg ${leg}`);
  }
  assert.ok(turns >= 8, `${turns} turns`);
});

test('a thing already against it holds it only if driving on brings them closer', () => {
  const api = two(), bus = newBus(), path = corner(), list = new Float64Array(6 * 80);
  bus.s = 20;
  api.trail(bus, path); // straight, heading +x
  const n = api.sweep(bus, path, list);
  const gap = (u, v, r = 0.35) => api.blocks(list, n, bus.x + u, 0, bus.z + v, r);
  assert.equal(gap(-BUS.length / 2 - 0.4, 0), -1, 'behind');
  assert.equal(gap(0, BUS.width / 2 + 0.4), -1, 'against the side');
  assert.equal(gap(-BUS.length / 2 - 0.95, 0, 0.92), -1, 'a car behind');
  assert.ok(gap(BUS.length / 2 + 0.4, 0) >= 0 && gap(BUS.length / 2 + 0.4, 0) <= 0.5, 'against the front');
  assert.equal(gap(BUS.length / 2 - 0.1, 0.5), 0.5, 'inside the front');
});

test('its outline is as long and as wide as the body', () => {
  const api = two(), bus = newBus(), path = corner(12, 80), list = new Float64Array(6 * 80);
  bus.s = 40;
  api.trail(bus, path);
  const n = api.sweep(bus, path, list), front = bus.x + BUS.length / 2, side = BUS.width / 2;
  const gap = (x, v) => api.blocks(list, n, x, 0, bus.z + v, 0.05);
  for (const v of [-side, 0, side]) {
    const g = gap(front + 3, v);
    assert.ok(g > 2.5 && g <= 3, `ahead at ${v}: ${g}`);
    assert.equal(gap(front + 3, v + Math.sign(v || 1) * 0.3) >= 0, v === 0, `beside at ${v}`);
  }
});

test('the stop it has served is the stop\'s leg, also from the leg before', () => {
  const api = createBus([0, 2], [[1, 0]], null, [0, 2].map((d) => ({ d, k: 0, len: 100, edge: 100, from: 0, w: [0, 0] })));
  const bus = newBus();
  for (let t = 0; t <= BUS.dwell + DT; t += DT) api.stand(bus, DT, 0.2, 0, 1);
  bus.i = 1;
  assert.equal(api.stand(bus, DT, 0, 0, 1), Infinity);
});

test('a move by metres rolls the legs and forgets a stand', () => {
  const api = two(), bus = newBus();
  bus.wait = 7; bus.rx = bus.rz = 0;
  api.skip(bus, 130);
  assert.deepEqual([bus.i, bus.s, bus.wait, bus.served], [1, 30, 0, -1]);
  assert.ok(Number.isNaN(bus.rx));
});

test('where the front swings, a metre of s is more than a metre of road', () => {
  const api = two(), path = corner();
  assert.ok(Math.abs(api.pace(path, 10) - 1) < 1e-3);
  for (let i = 0; i < path.n; i++) path.x[i] *= 2;
  assert.ok(Math.abs(api.pace(path, 10) - 2) < 1e-3);
});

test('the bus path is its own movement to whoever caches by it', () => {
  const { api } = shipped(), path = {};
  api.path(3, path);
  assert.ok(path.key && path.key !== path.move);
});

test('each stop is where the loop says, on the kerb side', () => {
  const { api, traffic, cells } = shipped(), { route, stops } = traffic.bus;
  const lines = new Map();
  for (const key of Object.keys(read('public/data/manifest.json').tiles)) {
    const tile = read(`public/data/t/${key}.json`);
    if (tile.r) for (const p of decodeRoads(tile.r, ...key.split('_').map(Number)).edges) {
      if (!lines.has(p.id)) lines.set(p.id, []);
      lines.get(p.id).push(p);
    }
  }
  assert.ok(stops.some(([i]) => route[i] & 1), 'a stop on a backward edge');
  for (const [index, dm] of stops) {
    const d = route[index], edge = d >> 1;
    // the leg it is on: the one before where the stop falls behind the cut
    let leg = index;
    if (api.stopAt(leg) === null) leg = (index + api.legs - 1) % api.legs;
    const path = {}, p = [0, 0];
    api.path(leg, path);
    let j = 1;
    while (j < path.n - 1 && path.s[j] < api.stopAt(leg)) j++;
    p[0] = path.x[j]; p[1] = path.z[j];
    let best = { dist: Infinity };
    for (const piece of lines.get(edge)) { const hit = project(piece.line, p[0], p[1]); if (hit.dist < best.dist) best = hit; }
    assert.ok(Math.abs(best.s - dm / 10) < 1.5, `stop of leg ${index}: ${best.s.toFixed(1)} for ${dm / 10}`);
    assert.ok((d & 1 ? -best.off : best.off) > -0.05, `stop of leg ${index} is right of travel`);
  }
});

test('a leg past its box runs on as the next leg begins', () => {
  const { api } = shipped(), a = {}, b = {};
  const at = (path, s) => {
    let j = 1;
    while (j < path.n - 1 && path.s[j] < s) j++;
    const t = (s - path.s[j - 1]) / (path.s[j] - path.s[j - 1] || 1);
    return [path.x[j - 1] + (path.x[j] - path.x[j - 1]) * t, path.z[j - 1] + (path.z[j] - path.z[j - 1]) * t];
  };
  for (let i = 0; i < api.legs; i++) {
    api.path(i, a); api.path((i + 1) % api.legs, b);
    const most = Math.min(a.s[a.n - 1] - a.boxTo, b.boxFrom) - 1.5;
    for (let u = 0.5; u < most; u += 1) {
      const p = at(a, a.boxTo + u), q = at(b, u), p1 = at(a, a.boxTo + u + 1), q1 = at(b, u + 1);
      assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3, `leg ${i} at ${u}: ${Math.hypot(p[0] - q[0], p[1] - q[1]).toFixed(2)} apart`);
      const turn = Math.atan2(p1[1] - p[1], p1[0] - p[0]) - Math.atan2(q1[1] - q[1], q1[0] - q[0]);
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.15, `leg ${i} at ${u}: heading ${turn.toFixed(2)}`);
    }
  }
});

test('placed afresh anywhere it lies as if it had driven there: on the carriageway, never over kept ground', () => {
  const { api, onRoad, kept } = shipped(), outline = outlineOf(0.4), path = {};
  let worst = 0, where = '';
  for (let leg = 0; leg < api.legs; leg++) {
    api.path(leg, path);
    for (let s = 0; s < path.boxTo; s += 1) {
      const bus = newBus();
      bus.i = leg; bus.s = s;
      assert.equal(api.trail(bus, path), true);
      for (const p of outline) {
        const [x, z] = worldAt(bus, p);
        if (onRoad(x, z, bus.y)) continue;
        assert.ok(!kept.some((ring) => pointInRing(ring, x, z)), `kept ground, leg ${leg} at s ${s}`);
        let off = 0.05;
        while (off < 4 && !around.some(([a, b]) => onRoad(x + a * off, z + b * off, bus.y))) off += 0.05;
        if (off > worst) { worst = off; where = `leg ${leg} at s ${s}`; }
      }
    }
  }
  assert.ok(worst <= 0.15, `${worst.toFixed(2)} m off, ${where}`);
});

test('a car waiting at its line on another arm is clear of the body, set back where it must be', () => {
  const { api, traffic, roads, graph } = shipped(), { route } = traffic.bus;
  const driven = new Map();
  const bodies = (leg) => {
    if (!driven.has(leg)) {
      const list = [];
      drive(api, leg - 1, leg + 1, (bus) => list.push({ x: bus.x, y: bus.y, z: bus.z, yaw: bus.yaw }));
      driven.set(leg, list);
    }
    return driven.get(leg);
  };
  const L = 4.8, W = 1.83;
  let most = 0, moved = 0;
  for (let i = 0; i < api.legs; i++) {
    const d = route[i], j = traffic.j.find((q) => q.a.some(([e, end]) => e * 2 + (end ? 0 : 1) === d));
    if (!j) continue;
    for (const [edge, end] of j.a) {
      const c = edge * 2 + (end ? 0 : 1);
      for (const c2 of roads.next(c)) {
        for (let k = 0; k < Math.max(graph.e[9 * edge + 5 + (c & 1)], 1); k++) {
          if (c === d && k === api.lane(i)) continue;
          const p = roads.path(c, c2, undefined, k, {});
          if (!p) continue;
          const line = p.stopAt >= 0 ? p.stopAt : p.hold, s = api.holdLine(i, p, line, L, W);
          assert.ok(s !== null && s <= line, `leg ${i} arm ${c}`);
          if (s < line) moved++;
          most = Math.max(most, line - s);
          const at = (u) => {
            let m = 1;
            while (m < p.n - 1 && p.s[m] < u) m++;
            const t = (u - p.s[m - 1]) / (p.s[m] - p.s[m - 1] || 1);
            return [p.x[m - 1] + (p.x[m] - p.x[m - 1]) * t, p.y[m - 1], p.z[m - 1] + (p.z[m] - p.z[m - 1]) * t];
          };
          const f = at(s), r = at(s - L), l = Math.hypot(f[0] - r[0], f[2] - r[2]) || 1, hx = (f[0] - r[0]) / l, hz = (f[2] - r[2]) / l;
          for (const bus of bodies(i)) {
            if (Math.abs(bus.y - f[1]) > 2.5 || Math.hypot(bus.x - f[0], bus.z - f[2]) > 14) continue;
            for (let a = 0; a <= 16; a++) {
              for (const v of [-W / 2, 0, W / 2]) {
                const u = (a / 16) * L - L / 2, x = (f[0] + r[0]) / 2 + hx * u - hz * v, z = (f[2] + r[2]) / 2 + hz * u + hx * v;
                assert.ok(toBody(bus, x, z) > 0.05, `leg ${i} arm ${c} lane ${k}: ${toBody(bus, x, z).toFixed(2)}`);
              }
            }
          }
        }
      }
    }
  }
  console.log(`set back: ${moved} lanes, at most ${most.toFixed(2)} m`);
  assert.ok(moved > 0 && most < 12, `${most}`);
});

test('the body keeps 0.45 m from where walkers wait to cross', () => {
  const { api, onRoad } = shipped(), walk = decodeWalk(read('public/data/walk.graph.json'));
  const ends = [];
  for (const e of walk.edges) {
    if (!(e.flags & WALK_FLAG_BITS.CROSSING)) continue;
    for (const o of [0, e.pts.length - 3]) if (!onRoad(e.pts[o], e.pts[o + 2], e.pts[o + 1])) ends.push([e.pts[o], e.pts[o + 1], e.pts[o + 2]]);
  }
  assert.ok(ends.length > 100);
  drive(api, 0, api.legs - 1, (bus, leg) => {
    for (const [x, y, z] of ends) {
      if (Math.abs(x - bus.x) > 8 || Math.abs(z - bus.z) > 8 || Math.abs(y - bus.y) > 2.5) continue;
      assert.ok(toBody(bus, x, z) >= 0.45, `leg ${leg}: ${toBody(bus, x, z).toFixed(2)} from ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  });
});
