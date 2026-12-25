import test from 'node:test';
import assert from 'node:assert/strict';
import { IDM, accel } from '../../src/shared/idm.js';
import { conflicts, createJunctions } from '../../src/shared/junction.js';

// -- a crossroads made by hand -----------------------------------------------------------------

const N = 0, E = 1, S = 2, W = 3;
const OUT = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // from the node towards each arm
const CUT = 7, FAR = 40, LANE = 1.75;

function pathOf(points, boxFrom, boxTo, move, stopAt = boxFrom - 0.7) {
  const n = points.length, x = new Float32Array(n), z = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    [x[i], z[i]] = points[i];
    if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  }
  return { n, x, z, s, boxFrom: boxFrom ?? s[1], boxTo: boxTo ?? s[n - 2], stopAt: stopAt || s[1] - 0.7, move };
}

// the path from one arm to another, right-hand lanes, a cubic through the box. Arm i is edge i with its a end here.
function path(from, to) {
  const at = (arm, r, side) => [OUT[arm][0] * r - OUT[arm][1] * LANE * side, OUT[arm][1] * r + OUT[arm][0] * LANE * side];
  const a = at(from, CUT, -1), b = at(to, CUT, 1); // right of travel: inbound heads -OUT, outbound OUT
  const h = 0.4 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  const c = [a[0] - OUT[from][0] * h, a[1] - OUT[from][1] * h], d = [b[0] - OUT[to][0] * h, b[1] - OUT[to][1] * h];
  const points = [at(from, FAR, -1)];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    points.push([0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * c[k] + 3 * u * t * t * d[k] + t * t * t * b[k]));
  }
  points.push(at(to, FAR, 1));
  return pathOf(points, undefined, undefined, `${from * 2 + 1}>${to * 2}:0>0`, 0);
}
const PATHS = OUT.map((_, from) => OUT.map((_, to) => (from === to ? null : path(from, to))));

const FIRST = 0, STOP = 1, GIVE = 2, EQUAL = 5;
const crossroads = (controls = [FIRST, FIRST, FIRST, FIRST]) => createJunctions({ j: [{ a: controls.map((c, edge) => [edge, 0, c, 0, 0]) }] });

// a car at its stop line, unless told otherwise
const car = (id, from, to, more = {}) => ({ id, path: PATHS[from][to], s: PATHS[from][to].stopAt, v: 0, exitFree: true, ...more });
const ask = (junctions, t, ...cars) => { for (const c of cars) junctions.request(c, t); junctions.tick(t); return cars.map((c) => junctions.granted(c)); };

// -- conflicts -----------------------------------------------------------------------------------

test('crossing straights conflict, opposite ones do not', () => {
  assert.equal(conflicts(PATHS[N][S], PATHS[E][W]), true);
  assert.equal(conflicts(PATHS[E][W], PATHS[N][S]), true);
  assert.equal(conflicts(PATHS[N][S], PATHS[S][N]), false);
  assert.equal(conflicts(PATHS[E][W], PATHS[W][E]), false);
  assert.equal(conflicts(PATHS[N][W], PATHS[S][E]), false, 'two right turns on opposite corners');
  assert.equal(conflicts(PATHS[S][W], PATHS[N][S]), true, 'a left turn across the oncoming lane');
  assert.equal(conflicts(PATHS[N][S], PATHS[N][S]), false, 'a movement and itself');
  assert.equal(conflicts(PATHS[N][S], PATHS[N][W]), true, 'two ways on from one lane');
});

test('within 2.5 m in the box, or into the same lane, is a conflict', () => {
  const line = (z, move) => pathOf([[-20, z], [-7, z], [7, z], [20, z]], 13, 27, move);
  assert.equal(conflicts(line(0, '1>2:0>0'), line(2.4, '3>4:0>0')), true);
  assert.equal(conflicts(line(0, '1>2:0>0'), line(2.6, '3>4:0>0')), false);
  assert.equal(conflicts(line(0, '1>2:0>0'), line(9, '3>2:0>0')), true, 'the same lane out');
  assert.equal(conflicts(line(0, '1>2:0>0'), line(9, '3>2:0>1')), false, 'the next lane of the same road');
  // crossing in the middle, every end of either 7 m from the other
  assert.equal(conflicts(line(0, '1>2:0>0'), pathOf([[0, -20], [0, -7], [0, 7], [0, 20]], 13, 27, '7>8:0>0')), true);
  // these two meet only before the box of the second
  const after = pathOf([[0, -20], [0, 0], [0, 10], [0, 30]], 25, 40, '5>6:0>0');
  assert.equal(conflicts(line(0, '1>2:0>0'), after), false);
});

// -- who goes ------------------------------------------------------------------------------------

test('the better rank goes first', () => {
  // the stop arm asks first and on the right: the road that goes first still has it
  let j = crossroads([FIRST, STOP, FIRST, STOP]);
  let side = car(1, E, W), main = car(2, N, S);
  j.request(side, 0);
  assert.deepEqual(ask(j, 0.1, main, side), [true, false]);
  // on the road that goes first, straight before left
  j = crossroads();
  const left = car(1, S, W), straight = car(2, N, S);
  j.request(left, 0);
  assert.deepEqual(ask(j, 0.1, straight, left), [true, false]);
  // left on that road before an arm that gives way, and that before a stop
  j = crossroads([FIRST, GIVE, FIRST, STOP]);
  const give = car(1, E, W), major = car(2, S, W);
  j.request(give, 0);
  assert.deepEqual(ask(j, 0.1, major, give), [true, false]);
  j = crossroads([STOP, GIVE, STOP, STOP]);
  const stop = car(1, N, S), yields = car(2, E, W);
  j.request(stop, 0);
  assert.deepEqual(ask(j, 0.1, yields, stop), [true, false]);
});

test('at the same rank who asked first, then the one on the right, then the lower id', () => {
  const equal = () => crossroads([EQUAL, EQUAL, EQUAL, EQUAL]);
  let j = equal();
  let a = car(1, N, S), b = car(2, E, W);
  j.request(b, 0);
  assert.deepEqual(ask(j, 0.1, a, b), [false, true], 'who asked first');
  // the car from the north is on the right of the one from the east, whatever their numbers
  for (const [north, east] of [[1, 2], [2, 1]]) {
    j = equal();
    assert.deepEqual(ask(j, 0, car(east, E, W), car(north, N, S)), [false, true], `ids ${north} ${east}`);
  }
  j = equal();
  assert.deepEqual(ask(j, 0, car(7, N, W), car(3, S, W)), [false, true], 'neither is on the right: the lower id');
  // four at once, everybody with somebody on the right: still somebody goes, and always the same
  j = equal();
  assert.deepEqual(ask(j, 0, car(4, N, S), car(3, E, W), car(2, S, N), car(9, W, E)), [true, false, true, false]);
});

test('no grant without room on the exit', () => {
  const j = crossroads(), c = car(1, N, S, { exitFree: false });
  assert.deepEqual(ask(j, 0, c), [false]);
  assert.deepEqual(ask(j, 30, c), [false], 'not even after a long wait');
  c.exitFree = true;
  assert.deepEqual(ask(j, 30.1, c), [true]);
});

test('a car that cannot be granted holds nobody back', () => {
  // the better rank has no room on its exit: the stop arm goes
  let j = crossroads([FIRST, STOP, FIRST, STOP]);
  const full = car(1, N, S, { exitFree: false }), side = car(2, E, W);
  assert.deepEqual(ask(j, 0, full, side), [false, true]);
  // the better rank waits for a grant: a third one that is clear of that grant goes, though it crosses the waiting one
  j = crossroads([FIRST, STOP, FIRST, FIRST]);
  const granted = car(1, N, W), left = car(2, S, W), other = car(3, E, S);
  assert.deepEqual([conflicts(granted.path, left.path), conflicts(left.path, other.path), conflicts(granted.path, other.path)], [true, true, false]);
  assert.deepEqual(ask(j, 0, granted), [true]);
  assert.deepEqual(ask(j, 0.1, left, other), [false, true]);
});

test('a car behind an ungranted one cannot be granted', () => {
  const j = crossroads(), crossing = car(1, W, E);
  assert.deepEqual(ask(j, 0, crossing), [true]);
  // the front one waits for that; the one behind turns off clear of it, but cannot get past
  const front = car(2, N, S), behind = car(3, N, W, { s: front.s - 7 });
  assert.equal(conflicts(crossing.path, behind.path), false);
  assert.deepEqual(ask(j, 0.1, behind, front), [false, false]);
  assert.deepEqual(ask(j, 25, behind), [false], 'not after a long wait either');
  j.release(crossing);
  assert.deepEqual(ask(j, 25.1, behind, front), [false, true]);
  // nor behind one that has no room on its exit
  const k = crossroads();
  assert.deepEqual(ask(k, 0, car(4, N, S, { exitFree: false }), car(5, N, S, { s: front.s - 7 })), [false, false]);
});

test('asking again keeps the place in the queue', () => {
  const j = crossroads([EQUAL, EQUAL, EQUAL, EQUAL]), first = car(9, E, W, { exitFree: false }), second = car(1, N, S, { exitFree: false });
  ask(j, 0, first);
  ask(j, 5, second);
  ask(j, 6, first); // asked again: still of second 0
  first.exitFree = second.exitFree = true;
  j.tick(7);
  assert.deepEqual([j.granted(first), j.granted(second)], [true, false]);
});

test('a 20 s wait gets through', () => {
  const j = crossroads([FIRST, STOP, FIRST, STOP]);
  const side = car(0, W, E);
  // a new car on the main road every second, each in the box for two: it is never empty
  let cars = [], id = 1, gotAt = null;
  for (let step = 0; step <= 400 && gotAt === null; step++) {
    const t = step / 10;
    if (step % 10 === 0) cars.push({ c: car(id++, N, S), since: null });
    if (step >= 5) j.request(side, t);
    for (const k of cars) j.request(k.c, t);
    j.tick(t);
    if (j.granted(side)) gotAt = t;
    for (const k of cars) if (j.granted(k.c)) { k.since ??= t; k.c.v = 8; k.c.s = k.c.path.boxFrom + 1; }
    for (const k of cars) if (k.since !== null && t - k.since >= 2) { j.release(k.c); k.gone = true; }
    cars = cars.filter((k) => !k.gone);
  }
  assert.ok(gotAt >= 20.5 && gotAt < 23, `granted at ${gotAt}`);
});

test('one that has waited long holds nobody back while the car it waits for stands', () => {
  const j = crossroads(), stands = car(1, N, S), waits = car(2, E, W), other = car(3, S, N);
  assert.deepEqual(ask(j, 0, stands), [true]);
  stands.s = stands.path.boxFrom + 2; // in the box, and standing there for somebody
  assert.deepEqual(ask(j, 0.1, waits), [false]);
  ask(j, 1, waits);
  assert.equal(conflicts(waits.path, other.path), true);
  assert.equal(conflicts(stands.path, other.path), false);
  assert.deepEqual(ask(j, 30, other, waits), [true, false]);
});

// -- giving back ---------------------------------------------------------------------------------

test('a grant held while standing before the box comes back', () => {
  const j = crossroads(), holds = car(1, N, S), other = car(2, E, W);
  assert.deepEqual(ask(j, 0, holds, other), [true, false]);
  for (let t = 0.1; t < 2.95; t += 0.1) assert.deepEqual(ask(j, t, holds, other), [true, false], `at ${t.toFixed(1)}`);
  let got = null;
  for (let t = 3; t < 3.5 && got === null; t += 0.1) if (ask(j, t, holds, other)[1]) got = t;
  assert.notEqual(got, null, 'given back after three seconds, and to the one that waits');
  assert.equal(j.granted(holds), false);
  // alone, it is not handed straight back to the car that stood with it
  const k = crossroads(), alone = car(3, N, S);
  ask(k, 0, alone);
  for (let t = 0.1; t < 3.25; t += 0.1) k.tick(t);
  assert.equal(k.granted(alone), false);
  assert.deepEqual(ask(k, 9, alone), [true], 'but it may have it again');
});

test('a car that gave its grant back keeps its place, and does not hold others off at once', () => {
  const j = crossroads([EQUAL, EQUAL, EQUAL, EQUAL]), stood = car(1, E, W), later = car(2, N, S, { exitFree: false });
  assert.deepEqual(ask(j, 0, stood), [true]);
  ask(j, 1, later);
  for (let t = 1.1; t < 25; t += 0.1) { j.tick(t); if (!j.granted(stood)) break; } // given back at 3 s
  assert.equal(j.granted(stood), false);
  later.exitFree = true;
  stood.exitFree = false;
  assert.deepEqual(ask(j, 4, later), [true], 'the one that can go, goes');
  j.release(later);
  // both ask: the one that asked first still comes first
  stood.exitFree = true;
  const again = car(3, N, S);
  j.request(again, 8);
  j.tick(8);
  assert.deepEqual([j.granted(stood), j.granted(again)], [true, false]);
});

test('after giving its grant back a car waits 20 s again before it holds others off', () => {
  const j = crossroads([FIRST, STOP, FIRST, FIRST]);
  const stands = car(1, S, W, { exitFree: false }), goes = car(2, N, W), other = car(3, E, S);
  ask(j, 0, stands);
  stands.exitFree = true;
  assert.deepEqual(ask(j, 30, stands), [true]);
  let t = 30;
  while (j.granted(stands) && t < 40) j.tick((t += 0.1)); // long since asking, and now given back
  assert.equal(j.granted(stands), false);
  stands.exitFree = false;
  assert.deepEqual(ask(j, t + 4, goes), [true]);
  goes.s = goes.path.boxFrom + 1;
  goes.v = 8;
  stands.exitFree = true;
  assert.deepEqual(ask(j, t + 4.1, stands, other), [false, true], 'clear of the car in the box, so it goes');
});

test('a grant comes back when the exit stops being free, but not from a car that cannot stop or is in the box', () => {
  const j = crossroads();
  const c = car(1, N, S, { v: 8 });
  c.s = c.path.boxFrom - 30;
  assert.deepEqual(ask(j, 0, c), [true]);
  c.exitFree = false;
  c.s = c.path.boxFrom - 20; // 8 m/s wants 10.7 m
  j.tick(0.1);
  assert.equal(j.granted(c), false);
  c.exitFree = true;
  j.tick(0.2);
  assert.equal(j.granted(c), true);
  c.exitFree = false;
  c.s = c.path.boxFrom - 5;
  j.tick(0.3);
  assert.equal(j.granted(c), true, 'too late to stop');
  Object.assign(c, { s: c.path.boxFrom + 3, v: 0, exitFree: false });
  for (let t = 0.4; t < 12; t += 0.1) j.tick(t);
  assert.equal(j.granted(c), true, 'in the box it stays granted');
  assert.deepEqual(ask(j, 12, car(2, E, W)), [false]);
});

test('a box is given up when the tail has left it, the next one kept', () => {
  // two crossroads: arm i of the second is edge 10 + i
  const j = createJunctions({ j: [0, 10].map((base) => ({ a: [0, 1, 2, 3].map((i) => [base + i, 0, FIRST, 0, 0]) })) });
  const c = car(1, N, S);
  assert.deepEqual(ask(j, 0, c), [true]);
  c.s = c.path.boxFrom + 1;
  j.tick(0.1);
  // on its next path, at the next crossing, the tail still in the first box
  const next = { ...PATHS[N][S], move: '21>24:0>0' };
  Object.assign(c, { path: next, s: 2, v: 8 });
  assert.deepEqual(ask(j, 0.2, c), [true]);
  assert.deepEqual(ask(j, 0.3, car(2, E, W)), [false], 'the first box is still taken');
  j.passed(c);
  assert.equal(j.granted(c), true, 'the grant ahead is kept');
  const e = car(3, E, W);
  assert.deepEqual(ask(j, 0.4, e), [true]);
  j.release(c); // gone
  j.release(e);
  assert.deepEqual(ask(j, 0.5, car(4, E, W), { ...car(5, N, S), path: next }), [true, true]);
});

test('a way picked again before the box takes the old grant with it', () => {
  const j = crossroads(), c = car(1, N, S);
  assert.deepEqual(ask(j, 0, c), [true]);
  c.path = PATHS[N][W];
  assert.equal(j.granted(c), false, 'the grant was for the other way');
  assert.deepEqual(ask(j, 0.1, c), [true]);
  assert.deepEqual(ask(j, 0.2, car(2, W, E)), [true], 'clear of the new way, not of the old');
});

test('a way picked again keeps the place in the queue, and the old grant goes even unasked', () => {
  const j = crossroads([EQUAL, EQUAL, EQUAL, EQUAL]), first = car(9, N, S, { exitFree: false }), second = car(1, E, W, { exitFree: false });
  ask(j, 0, first);
  ask(j, 5, second);
  first.path = PATHS[N][E];
  assert.equal(conflicts(first.path, second.path), true);
  ask(j, 6, first);
  first.exitFree = second.exitFree = true;
  j.tick(7);
  assert.deepEqual([j.granted(first), j.granted(second)], [true, false]);
  first.path = PATHS[N][W];
  assert.deepEqual(ask(j, 7.1, second), [true], 'the grant for the way not taken is gone');
});

test('where there is no crossing to ask for, nobody is held', () => {
  const j = crossroads();
  const c = { id: 1, path: { ...PATHS[N][S], move: '99>100:0>0', stopAt: -1 }, s: 0, v: 5, exitFree: true };
  assert.deepEqual(ask(j, 0, c), [true]);
});

// -- loops, asking ahead, where a car waits -------------------------------------------------------

// a road that leads back to the same crossing: the next path has the same move, and s begins again
test('a car that has gone round a loop gives the box up, and asks anew', () => {
  const j = crossroads([EQUAL, EQUAL, EQUAL, EQUAL]), loop = car(1, N, S), other = car(2, E, W);
  assert.deepEqual(ask(j, 0, loop), [true]);
  loop.s = loop.path.boxFrom + 1;
  loop.v = 8;
  j.tick(1);
  loop.s = 2; // on the lap's path, the same move, the tail still in the box
  assert.deepEqual(ask(j, 2, other), [false], 'the box is still taken');
  assert.equal(j.granted(loop), false, 'the grant of the lap before is not one for this lap');
  loop.s = 6;
  j.passed(loop);
  j.tick(3);
  assert.equal(j.granted(other), true);
  // its next time round is a new asking: the box is the other's
  loop.s = loop.path.boxFrom - 20;
  assert.deepEqual(ask(j, 4, loop), [false]);
  // and the same with passed() before any tick has seen the car on the new path
  const k = crossroads(), again = car(3, N, S), side = car(4, E, W);
  assert.deepEqual(ask(k, 0, again), [true]);
  again.s = again.path.boxFrom + 1;
  k.tick(1);
  again.s = 6;
  k.passed(again);
  assert.deepEqual(ask(k, 2, side), [true]);
});

// a car on a road with no crossing to ask for, the one north to south after it
function before(id, s, extra = {}) {
  const path = { ...PATHS[N][S], move: '99>1:0>0', boxFrom: 20, boxTo: 27 };
  return { id, path, next: PATHS[N][S], s, v: 8, exitFree: true, nextExitFree: true, ...extra };
}

test('a car asks ahead for the crossing of its next path, and keeps the grant on reaching it', () => {
  const j = crossroads(), c = before(1, 20);
  j.request(c, 0, c.next);
  j.tick(0);
  assert.equal(j.granted(c, c.next), true);
  assert.equal(j.granted(c), true, 'its own path has nothing to ask for');
  const other = car(2, E, W);
  assert.deepEqual(ask(j, 0.1, other), [false]);
  j.passed(c);
  j.tick(0.2);
  assert.equal(j.granted(c, c.next), true, 'passed keeps what is asked ahead');
  Object.assign(c, { path: c.next, next: undefined, s: c.s + 8 - c.path.boxTo });
  j.tick(0.3);
  assert.equal(j.granted(c), true);
  c.s = c.path.boxFrom + 1;
  j.tick(0.4);
  c.exitFree = false;
  j.tick(0.5);
  assert.equal(j.granted(c), true, 'in the box by now');
});

test('a grant asked ahead comes back like any other', () => {
  const j = crossroads(), c = before(1, 20);
  j.request(c, 0, c.next);
  j.tick(0);
  c.nextExitFree = false;
  j.tick(0.1);
  assert.equal(j.granted(c, c.next), false, 'its exit is not free');
  c.nextExitFree = true;
  j.tick(0.2);
  assert.equal(j.granted(c, c.next), true);
  c.v = 0;
  for (let t = 0.3; t < 3.45; t += 0.1) j.tick(t);
  assert.equal(j.granted(c, c.next), false, 'it has stood three seconds');
});

test('a car is in the crossing from where its path holds it, short of the box', () => {
  const j = crossroads(), c = car(1, N, S, { v: 0 });
  c.path = { ...c.path, hold: c.path.boxFrom - 10 };
  c.s = c.path.hold + 1;
  assert.deepEqual(ask(j, 0, c), [true]);
  for (let t = 0.1; t < 8; t += 0.1) {
    j.tick(t);
    assert.equal(j.granted(c), true, `past the holding place it stays granted, at ${t.toFixed(1)}`);
  }
  assert.deepEqual(ask(j, 8, car(2, E, W)), [false]);
});

// -- long seeded runs ------------------------------------------------------------------------------

// conflicts, asked once a pair
const known = new Map();
function crosses(a, b) {
  const key = `${a.move} ${b.move}`;
  if (!known.has(key)) known.set(key, conflicts(a, b));
  return known.get(key);
}

function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function place(p, s) {
  let i = 1;
  while (i < p.n - 1 && p.s[i] < s) i++;
  const t = Math.min(Math.max((s - p.s[i - 1]) / (p.s[i] - p.s[i - 1]), 0), 1);
  return [p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t, p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t];
}

const LONG = 5, DT = 0.1;

// Cars driving a crossroads as the grants let them. arrivals(t, lanes) adds cars; check(cars, t) looks after each step.
// As in the plan, only the first car of a lane without a grant asks, unless everybody does.
function drive(junctions, lanes, { seconds, arrivals, everybody = false, stall = () => false, check = () => {} }) {
  const done = [];
  for (let step = 0; step * DT < seconds; step++) {
    const t = step * DT;
    arrivals(t, lanes);
    for (const lane of lanes) {
      for (const c of lane) {
        if (c.path.stopAt - c.s < 30 && c.s <= c.path.boxFrom) junctions.request(c, t);
        if (!everybody && !junctions.granted(c)) break;
      }
    }
    junctions.tick(t);
    for (const lane of lanes) {
      for (let i = 0; i < lane.length; i++) {
        const c = lane[i];
        let gap = Infinity, vLead = 0;
        if (i) { gap = lane[i - 1].s - LONG - c.s; vLead = lane[i - 1].v; }
        const held = c.s <= c.path.boxFrom && !junctions.granted(c);
        if (held && c.path.stopAt - c.s < gap) { gap = c.path.stopAt - c.s + IDM.s0; vLead = 0; }
        c.v = stall(c, t) ? 0 : Math.max(0, c.v + accel(c.v, 9, gap, vLead, IDM) * DT);
        const before = c.s;
        c.s += c.v * DT;
        if (held) c.s = Math.max(before, Math.min(c.s, c.path.stopAt));
        if (before <= c.path.boxFrom && c.s > c.path.boxFrom) assert.ok(junctions.granted(c), `car ${c.id} is in the box with no grant at ${t.toFixed(1)}`);
      }
    }
    for (const lane of lanes) {
      while (lane.length && lane[0].s - LONG > lane[0].path.boxTo + 2) {
        const c = lane.shift();
        junctions.release(c);
        done.push({ car: c, t });
      }
    }
    check(lanes.flat(), t);
  }
  return done;
}

test('no two conflicting grants, over 10,000 random requests', () => {
  for (const [seed, controls] of [[1, [FIRST, STOP, FIRST, STOP]], [2, [EQUAL, EQUAL, EQUAL, EQUAL]], [3, [FIRST, GIVE, STOP, FIRST]]]) {
    const random = mulberry(seed), junctions = crossroads(controls), lanes = [[], [], [], []];
    let id = 0, removed = 0, blocked = 0, longest = 0, pairs = 0, atLine = 0;
    const done = drive(junctions, lanes, {
      seconds: 14000,
      // the first of the three has every car ask, so that the lane rule is under the long run too
      everybody: seed === 1,
      arrivals(t) {
        for (let from = 0; from < 4; from++) {
          const lane = lanes[from], last = lane[lane.length - 1];
          if ((!last || last.s > LONG + 2) && lane.length < 6 && random() < 0.03) {
            const to = (from + 1 + Math.floor(random() * 3)) % 4;
            lane.push({ id: id++, path: PATHS[from][to], s: 0, v: 5, exitFree: true, born: t, until: 0 });
          }
          for (const c of lane) {
            // the exit fills up now and then, and somebody steps out in front of a car
            if (c.exitFree && random() < 0.001) { c.exitFree = false; c.free = t + random() * 8; blocked++; }
            if (!c.exitFree && t >= c.free) c.exitFree = true;
            if (random() < 0.0008) c.until = t + random() * 6;
          }
          // a car is taken away wherever it is
          if (lane.length && random() < 0.0004) { const [c] = lane.splice(Math.floor(random() * lane.length), 1); junctions.release(c); removed++; }
        }
      },
      stall: (c, t) => t < c.until,
      check(cars, t) {
        // how long the first of a lane, with room beyond, stands without a grant
        for (const lane of lanes) {
          const c = lane.find((o) => o.s <= o.path.boxFrom);
          if (!c || c.path.stopAt - c.s > 1 || !c.exitFree || junctions.granted(c)) continue;
          c.waited = (c.waited ?? 0) + DT;
          atLine = Math.max(atLine, c.waited);
        }
        const holding = cars.filter((c) => junctions.granted(c));
        for (let i = 0; i < holding.length; i++) {
          for (let k = i + 1; k < holding.length; k++) {
            const a = holding[i], b = holding[k];
            pairs++;
            assert.equal(crosses(a.path, b.path), false, `${a.path.move} and ${b.path.move} both granted at ${t.toFixed(1)}`);
          }
        }
        // and by the places themselves: bodies of two movements in the box are never near
        const inBox = [];
        for (const c of cars) {
          const points = [0, LONG / 2, LONG].map((back) => c.s - back).filter((s) => s > c.path.boxFrom && s < c.path.boxTo);
          if (points.length) inBox.push({ c, points: points.map((s) => place(c.path, s)) });
        }
        for (let i = 0; i < inBox.length; i++) {
          for (let k = i + 1; k < inBox.length; k++) {
            const a = inBox[i], b = inBox[k];
            if (a.c.path.move === b.c.path.move) continue;
            for (const p of a.points) for (const q of b.points) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 2.4, `${a.c.path.move} and ${b.c.path.move} meet at ${t.toFixed(1)}`);
          }
        }
      },
    });
    for (const { car: c, t } of done) longest = Math.max(longest, t - c.born);
    for (const c of lanes.flat()) assert.ok(14000 - c.born < 240, `car ${c.id} on ${c.path.move} stands since ${c.born.toFixed(0)}`);
    console.log(`seed ${seed}: ${id} asked, ${done.length} through, ${removed} removed, ${blocked} exits blocked, ${pairs} pairs, longest ${longest.toFixed(0)} s, at the line ${atLine.toFixed(0)} s`);
    assert.ok(id > 3400, `${id} asked`);
    assert.ok(removed > 100 && blocked > 500 && pairs > 1000, `${removed} taken away, ${blocked} exits blocked, ${pairs} pairs looked at`);
    // queues of six at a crossroads that never empties: a long way through, but nobody is left standing
    assert.ok(longest < 240 && atLine < 90, `the longest way through took ${longest.toFixed(0)} s, the longest wait at the line ${atLine.toFixed(0)} s`);
  }
});

test('a left turner, a straight follower and oncoming traffic are all clear within 60 s', () => {
  const junctions = crossroads(), lanes = [[], [], [], []];
  const make = (id, from, to, s) => ({ id, path: PATHS[from][to], s, v: 0, exitFree: true });
  const left = make(1, S, W, PATHS[S][W].stopAt), follower = make(2, S, N, PATHS[S][W].stopAt - LONG - 2);
  lanes[S].push(left, follower);
  let id = 3, next = 0;
  const done = drive(junctions, lanes, {
    seconds: 60,
    // oncoming traffic that never lets up
    arrivals(t) { const last = lanes[N].at(-1); if (t >= next && (!last || last.s > LONG + 2)) { lanes[N].push({ ...make(id++, N, S, 0), v: 9 }); next = t + 2; } },
  });
  const ids = done.map((d) => d.car.id);
  assert.ok(ids.includes(1), 'the left turner');
  assert.ok(ids.includes(2), 'the follower');
  assert.ok(ids.filter((i) => i > 2).length >= 10, `${ids.length - 2} oncoming`);
});

// The bus is long enough to be held short of one crossing until it has the next as well.
test('a standing bus gives back both grants together, so they cannot take turns for ever', () => {
  const arms = (from) => ({ a: [0, 1, 2, 3].map((e) => [from + e, 0, EQUAL, 0, 0]) });
  const j = createJunctions({ j: [arms(0), arms(4)] });
  const next = { ...PATHS[N][S], move: '9>12:0>0' };
  const bus = car(1, N, S, { bus: {}, next, nextExitFree: true });
  let both = false;
  for (let k = 0; k <= 200; k++) {
    const t = k / 10;
    if (k === 0) j.request(bus, t);
    if (k === 30) j.request(bus, t, next); // as the first is given back
    j.tick(t);
    if (k > 30) both ||= j.granted(bus) && j.granted(bus, next);
  }
  assert.ok(both, 'never both at once');
});

test('a left turner with 15 s behind it goes before new traffic after 5 more', () => {
  const j = crossroads([4, 4, 4, 4]);
  const left = car(1, S, W), first = car(2, N, S, { v: 5 }); // moving on: it keeps its grant
  assert.deepEqual(ask(j, 0, first, left), [true, false]);
  j.tick(15);
  j.cancel(left);
  j.release(first);
  j.request(left, 100);
  const next = car(3, N, S);
  assert.deepEqual(ask(j, 106, next, left), [false, true]);
});

test('a bus is not held by a car that stands behind it, short of the box', () => {
  const j = crossroads([4, 4, 4, 4]);
  const behind = car(1, N, S), bus = car(2, S, W, { bus: {} });
  assert.deepEqual(ask(j, 0, behind), [true]);
  assert.deepEqual(ask(j, 1, bus), [false], 'it has the crossing');
  behind.leader = bus;
  j.tick(2);
  assert.equal(j.granted(bus), true, 'it cannot pass the bus: neither would move again');
});
