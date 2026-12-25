// bus-car.js: what makes one of traffic.js's cars the town bus: its way is the loop, its body is dragged behind its
// front, it stands at its stops, and it and the others look at the whole outline it will sweep. Pure: no DOM, no
// three.js. The rules of bus.js; traffic.js keeps everything a bus does as any car does.
import { BUS, createBus, newBus } from './bus.js';
import { PEOPLE } from './crowd.js';

const PARTS = 12, LONG = 300;  // a leg of its way: at most so many roads and metres, as a car's
const HEIGHT = 2.5;
const NEAR = 1.1;              // m: a car's way this near the outline is in it
const AGAINST = -0.5;          // cosine: they head at each other
const LOOK = 60;               // m: a bus further off than this is nothing to a car
const PLACES = 61;             // of sweep(): 30 m, 0.5 m apart
const HELD = { length: 5.9, width: 2.05 }; // the biggest car: one holding line a lane for all

const dist = (dx, dz) => Math.sqrt(dx * dx + dz * dz);
const body = (length = BUS.length, width = BUS.width) => ({ x: 0.5, y: 0.5, z: 0.5, fx: 0.5, fz: 0.5, length, width });

// roads, loop (traffic.json's bus), crossingOf (d -> the crossing at its end), controls (d -> what stops it there),
// overlap(a, b) -> do two bodies lie over each other
export function createBusCars({ roads, loop, crossingOf, controls, overlap }) {
  const { route } = loop, n = route.length, wrap = (i) => ((i % n) + n) % n;
  const api = createBus(route, loop.stops, roads);
  const part = {};
  const place = body(), probe = newBus();

  // the legs of the loop that go through each crossing
  const through = new Map();
  route.forEach((d, i) => {
    const home = crossingOf.get(d);
    if (!home) return;
    if (!through.has(home)) through.set(home, []);
    through.get(home).push(i);
  });
  const lines = new Map(); // a car's movement -> the furthest it may stand

  const bodies = new Map(); // movement -> the bodies of a bus going through its box

  function fill(out, list, j) {
    out.x = list[j]; out.y = list[j + 1]; out.z = list[j + 2]; out.fx = list[j + 3]; out.fz = list[j + 4];
    return out;
  }

  // metres from (x, z) to the outline at place j of a list
  function toPlace(list, j, x, z) {
    const dx = x - list[j], dz = z - list[j + 2];
    const a = Math.abs(dx * list[j + 3] + dz * list[j + 4]) - BUS.length / 2, b = Math.abs(dz * list[j + 3] - dx * list[j + 4]) - BUS.width / 2;
    return dist(Math.max(a, 0), Math.max(b, 0));
  }

  return {
    api,

    // makes `car` bus number k of `count`, spread round the loop
    make(car, k, count) {
      car.bus = newBus();
      car.shape = 5;
      car.length = BUS.length; car.width = BUS.width;
      car.ahead = new Float64Array(6 * PLACES); car.aheadN = 0;
      car.free = 0; car.toStop = Infinity; car.retry = k; car.jumping = false;
      let lap = 0;
      for (let i = 0; i < n; i++) lap += api.lengthOf(i);
      if (k) api.skip(car.bus, (lap * k) / count);
    },

    // writes into `leg` the loop from road j on to the next crossing; append(leg, part, d, d2, d3, k) is traffic.js's.
    // -> false: that road is not loaded
    build(leg, j, append) {
      leg.n = 0; leg.ids.length = 0; leg.partJ.length = 0; leg.partBase.length = 0;
      for (let parts = 0; parts < PARTS; parts++, j++) {
        const i = wrap(j);
        if (!api.path(i, part)) break;
        append(leg, part, route[i], api.next(i), route[wrap(i + 2)], api.lane(i));
        if (!parts) { leg.j0 = i; leg.start = route[i]; leg.startK = api.lane(i); }
        leg.ids.push(route[i]); leg.partJ.push(i); leg.partBase.push(leg.base);
        leg.jn = wrap(i + 1);
        if (leg.control >= 0 || leg.boxTo > LONG) break;
      }
      return leg.n > 0;
    },

    // the body with its front at u of the car's first leg, dragged from where its rear axle is now
    pose(car, u, out, at, front, rear) {
      probe.i = car.paths[0].j0; probe.s = u; probe.rx = car.bus.rx; probe.rz = car.bus.rz;
      api.trail(probe, car.paths[0]);
      at(car, u, front);
      at(car, u - BUS.axle, rear);
      out.x = probe.x; out.z = probe.z; out.y = (front.y + rear.y) / 2;
      out.yaw = probe.yaw; out.fx = Math.sin(probe.yaw); out.fz = -Math.cos(probe.yaw);
      out.pitch = Math.atan2(front.y - rear.y, BUS.axle);
      out.length = BUS.length; out.width = BUS.width; out.u = car.v;
      out.rx = probe.rx; out.rz = probe.rz;
      return out;
    },

    sweep(car) {
      probe.i = car.paths[0].j0; probe.s = car.s; probe.rx = car.bus.rx; probe.rz = car.bus.rz;
      car.aheadN = api.sweep(probe, car.paths[0], car.ahead);
    },

    // out: its body i + 1 places ahead, or as far ahead as is known
    body(car, i, out) {
      return fill(out, car.ahead, 6 * Math.min(i + 1, car.aheadN - 1));
    },

    // the bodies of a bus going through the box of `leg`: what crossed() asks whether two ways would touch
    through(leg) {
      let out = bodies.get(leg.key);
      if (out) return out;
      out = [];
      const bus = newBus();
      bus.i = leg.j0;
      for (bus.s = leg.hold + 1; bus.s < leg.boxTo + BUS.length; bus.s += 0.5) {
        api.trail(bus, leg);
        out.push({ x: bus.x, y: bus.y, z: bus.z, fx: Math.sin(bus.yaw), fz: -Math.cos(bus.yaw), length: BUS.length, width: BUS.width });
      }
      bodies.set(leg.key, out);
      return out;
    },

    // -> the metres to its next stop, or Infinity: what it must stop in. Counts the stand.
    stand(car, dt) {
      let base = 0, best = Infinity, stop = -1;
      for (let i = 0; i < car.m; i++) {
        const leg = car.paths[i];
        for (let k = 0; k < leg.partJ.length; k++) {
          const j = leg.partJ[k], s = api.stopAt(j);
          if (s === null || car.bus.served === j) continue;
          const to = base + leg.partBase[k] + s - car.s;
          if (to > -1 && to < best) { best = to; stop = j; }
        }
        base += leg.boxTo;
      }
      car.toStop = best;
      return stop < 0 ? Infinity : api.stand(car.bus, dt, best, car.v, stop);
    },

    // -> the metres the bus can go before its outline comes to a thing or another car, or Infinity
    gap(car, cars, obstacles) {
      const list = car.ahead, count = car.aheadN;
      let best = Infinity;
      for (let k = 0; k < obstacles?.length; k += 6) {
        // a person is kept as far off as the crowd keeps a car
        const r = obstacles[k + 3], g = api.blocks(list, count, obstacles[k], obstacles[k + 1], obstacles[k + 2], r < 0.5 ? Math.max(r, PEOPLE.carGap - BUS.clear) : r);
        if (g >= 0 && g < best) best = g;
      }
      for (let c = 0; c < cars.length; c++) {
        const o = cars[c];
        if (!o.on || o === car || dist(o.x - car.x, o.z - car.z) > LOOK) continue;
        for (let j = 0; j < 6 * count && list[j + 5] < best; j += 6) {
          if (Math.abs(list[j + 1] - o.y) <= HEIGHT && overlap(fill(place, list, j), o)) { best = list[j + 5]; break; }
        }
      }
      return best;
    },

    // -> the metres a car can go along `line` before it is in the way the bus is about to sweep, coming at it, or
    // Infinity. Once in it, the car goes on out and the bus waits.
    inWay(car, bus, line) {
      if (!bus.aheadN || dist(car.x - bus.x, car.z - bus.z) > LOOK) return Infinity;
      const list = bus.ahead;
      let end = 0;
      while (end < 6 * bus.aheadN && list[end + 5] <= bus.free) end += 6;
      for (let j = 0; j < end; j += 6) if (Math.abs(list[j + 1] - car.y) <= HEIGHT && overlap(fill(place, list, j), car)) return Infinity;
      for (let i = 0; i < line.n; i++) {
        for (let j = 0; j < end; j += 6) {
          if (line.hx[i] * list[j + 3] + line.hz[i] * list[j + 4] > AGAINST || Math.abs(list[j + 1] - line.y[i]) > HEIGHT) continue;
          if (toPlace(list, j, line.x[i], line.z[i]) < NEAR) return line.u[i] - car.s;
        }
      }
      return Infinity;
    },

    // sets the holding line of a car's path `p` (lanes.js's, along d) back out of the way of the bus at that crossing
    setBack(d, p) {
      const legs = through.get(crossingOf.get(d));
      if (!legs || !controls.has(d)) return;
      let s = lines.get(p.move);
      if (s === undefined) {
        const line = p.stopAt >= 0 ? p.stopAt : p.hold, k = Number(p.move.split(':')[1].split('>')[0]);
        s = line;
        for (const i of legs) {
          if (route[i] === d && api.lane(i) === k) continue; // behind it, in its own lane
          const v = api.holdLine(i, p, line, HELD.length, HELD.width);
          if (v === null) return; // ask again when its roads are there
          s = Math.min(s, v);
        }
        s = Math.max(s, 0);
        lines.set(p.move, s);
      }
      if (s < p.hold) p.hold = s;
      if (p.stopAt > s) p.stopAt = s;
    },

    // where it is, for going on unseen: the road of the loop and s on it
    leave(car) {
      const leg = car.paths[0];
      let k = leg.partJ.length - 1;
      while (k > 0 && leg.partBase[k] > car.s) k--;
      const i = leg.partJ[k];
      car.bus.i = i;
      car.bus.s = Math.min(Math.max(car.s - leg.partBase[k], 0), api.lengthOf(i) - 0.01);
      car.bus.rx = car.bus.rz = NaN;
      car.aheadN = 0;
    },

    // -> the metres of road behind (i, s) with no crossing on it, at least up to `most`
    clear(i, s, most) {
      for (let j = wrap(i - 1), k = 0; s < most && k < n && !controls.has(route[j]); j = wrap(j - 1), k++) s += api.lengthOf(j);
      return s;
    },
  };
}
