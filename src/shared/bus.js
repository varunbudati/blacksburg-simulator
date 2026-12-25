// bus.js: the town bus on its loop: the way its front takes, the rear axle dragged behind it, the outline it will sweep,
// its stops, and how it goes on where the roads are not loaded. Pure: no DOM, no three.js.
//
// A leg is the path of one road of the loop, as lanes.js makes it: s = 0 at the cut where its lane begins, len (= boxTo)
// where the next leg's begins. bus = { i, s, rx, rz, wait, served, x, y, z, yaw }: the leg, the front's s on its path
// (or on any path the caller has joined up), the rear axle (NaN: not placed yet), and the pose trail() works out.
//
// A lane's path turns too tightly for 12 m: the rear axle cuts far inside. So the front swings wide, by the metres right
// of the lane that tools/bus-swing.mjs fitted for every leg against the drawn carriageway (bus-swing.js).
import { SWING } from './bus-swing.js';

export const BUS = {
  length: 12.2, width: 2.55, height: 3.2,
  axle: 9.1,        // m from the front bumper back to the rear axle
  amax: 1.0, b: 1.5,
  dwell: 15,        // s at a stop
  speed: 8,         // m/s where nobody can see it
  circles: 7, r: 1.37, inset: 0.88, // solid as these: a 0.35 m walker gets under 0.15 m into a side
  ahead: 30,        // m of outline looked at
  clear: 0.1,       // m: what comes nearer the body than this is in its way
};

const PLACE = 0.5;  // m between the places of a path, and of the outline ahead
const HEIGHT = 2.5; // m: further apart in height than this, two things do not meet
const AT = 0.5;     // m short of a stop the bus is at it
const LEAD = 40;    // m of the way behind that a bus placed afresh is dragged along
const BACK = 25;    // m a car's holding line is set back, at most

// do two rectangles in plan meet: middle, unit heading, half length and half width of each
function meets(ax, az, ahx, ahz, al, aw, bx, bz, bhx, bhz, bl, bw) {
  const dx = bx - ax, dz = bz - az, c = Math.abs(ahx * bhx + ahz * bhz), s = Math.abs(ahx * bhz - ahz * bhx);
  return Math.abs(dx * ahx + dz * ahz) < al + bl * c + bw * s && Math.abs(dz * ahx - dx * ahz) < aw + bl * s + bw * c
    && Math.abs(dx * bhx + dz * bhz) < bl + al * c + aw * s && Math.abs(dz * bhx - dx * bhz) < bw + al * s + aw * c;
}

export function newBus() {
  return { i: 0, s: 0, rx: NaN, rz: NaN, wait: 0, served: -1, x: 0, y: 0, z: 0, yaw: 0 };
}

// -> [x, y, z] of a path at s into out; straight on before its start, and at its end past it
function at(path, s, out) {
  const { n, x, y, z } = path, S = path.s;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
  const t = Math.min((s - S[lo]) / (S[hi] - S[lo] || 1), 1);
  out[0] = x[lo] + (x[hi] - x[lo]) * t; out[1] = y[lo] + (y[hi] - y[lo]) * Math.max(t, 0); out[2] = z[lo] + (z[hi] - z[lo]) * t;
  return out;
}

// route: traffic.json's bus.route; stops: its bus.stops, [route index, dm of the edge's s from a]; roads: lanes.js's.
// swing: a leg each of { d, k, len, from, w }: the road and lane, the leg's length, the metres along the travel where it
// begins, and the metres right of the lane at even places from 0 to len. null: lane paths as they are (hand roads).
export function createBus(route, stops, roads, swing = SWING) {
  const n = route.length, wrap = (i) => ((i % n) + n) % n;
  const legs = swing ?? route.map((d) => ({ d, k: 0, len: 0, from: 0, w: [0, 0] }));
  const stop = new Array(n).fill(null); // leg -> s of its stop
  for (const [index, dm] of stops) {
    let i = index;
    // u along the travel; a backward edge's s runs the other way
    let s = dm / 10;
    if (route[i] & 1) s = (legs[i].edge ?? 0) - s;
    s -= legs[i].from;
    if (s < 0 && legs[wrap(i - 1)].len) { i = wrap(i - 1); s += legs[i].len; }
    stop[i] = Math.max(s, 0);
  }
  const offset = (i, s) => {
    const { len, w } = legs[i];
    if (!len) return 0;
    const q = Math.min(Math.max(s / len, 0), 1) * (w.length - 1), j = Math.min(Math.floor(q), w.length - 2);
    return w[j] + (w[j + 1] - w[j]) * (q - j);
  };

  const raw = {}, a = [0, 0, 0], b = [0, 0, 0], f = [0, 0, 0];
  const put = (out, i, s, boxTo, j) => {
    at(raw, s, f); at(raw, s - 1, a); at(raw, s + 1, b);
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.sqrt(dx * dx + dz * dz) || 1;
    const w = s <= boxTo ? offset(i, s) : offset(wrap(i + 1), s - boxTo);
    out.x[j] = f[0] - (dz / l) * w; out.y[j] = f[1]; out.z[j] = f[2] + (dx / l) * w; out.s[j] = s;
  };

  const lengthOf = (i) => legs[i].len;

  // -> pose of the body with its front at [x, y, z] and its rear axle dragged from (rx, rz): { rx, rz, hx, hz }
  const drag = { rx: 0, rz: 0, hx: 0, hz: -1 };
  const pull = (rx, rz) => {
    const dx = f[0] - rx, dz = f[2] - rz, l = Math.sqrt(dx * dx + dz * dz) || 1;
    drag.hx = dx / l; drag.hz = dz / l;
    drag.rx = f[0] - drag.hx * BUS.axle; drag.rz = f[2] - drag.hz * BUS.axle;
  };
  // As roads.path for leg i, with the front's swing: the same s, boxFrom, boxTo, hold, stopAt and move, places at most
  // 0.5 m apart, and a key of its own for whoever keeps things by movement. null while a road of it is not loaded.
  const pathOf = (i, out) => {
    i = wrap(i);
    if (!roads.path(route[i], route[wrap(i + 1)], route[wrap(i + 2)], legs[i].k, raw)) return null;
    const last = raw.s[raw.n - 1], most = raw.n + Math.ceil(last / PLACE) + 1;
    if (!out.s || out.s.length < most) {
      const room = Math.max(512, 2 ** Math.ceil(Math.log2(most)));
      for (const key of ['x', 'y', 'z', 's']) out[key] = new Float32Array(room);
    }
    let m = 0;
    for (let k = 0; k + 1 < raw.n; k++) {
      const s0 = raw.s[k], s1 = raw.s[k + 1], parts = Math.max(Math.ceil((s1 - s0) / PLACE), 1);
      for (let p = 0; p < parts; p++) put(out, i, s0 + ((s1 - s0) * p) / parts, raw.boxTo, m++);
    }
    put(out, i, last, raw.boxTo, m++);
    out.n = m;
    out.boxFrom = raw.boxFrom; out.boxTo = raw.boxTo; out.hold = raw.hold; out.stopAt = raw.stopAt; out.move = raw.move;
    if (out.of !== raw.move) { out.of = raw.move; out.key = `${raw.move} bus`; }
    return out;
  };

  // The rear axle of a bus that has not been placed, or has been moved: as if it had driven here, along the legs behind.
  // -> false: one of those is not loaded, and it lies straight back from there
  const behind = {};
  const settle = (bus, path) => {
    let whole = true, rx = NaN, rz = NaN, last = -1;
    for (let d = LEAD; d >= 0; d -= PLACE) {
      let way = path, s = bus.s - d, j = bus.i;
      while (s < 0 && roads && whole && lengthOf(wrap(j - 1))) { j = wrap(j - 1); s += lengthOf(j); }
      if (j !== bus.i) {
        if (j !== last) last = pathOf(j, behind) ? j : -1;
        if (last === j) way = behind; else { whole = false; s = bus.s - d; }
      }
      if (Number.isNaN(rx)) {
        at(way, s - BUS.axle, a); at(way, s, b);
        let dx = b[0] - a[0], dz = b[2] - a[2];
        if (dx * dx + dz * dz < 1e-6) { at(way, s + 1, b); dx = b[0] - a[0]; dz = b[2] - a[2]; }
        const l = Math.sqrt(dx * dx + dz * dz) || 1;
        rx = b[0] - (dx / l) * BUS.axle; rz = b[2] - (dz / l) * BUS.axle;
      } else {
        at(way, s, f);
        pull(rx, rz);
        rx = drag.rx; rz = drag.rz;
      }
    }
    bus.rx = rx; bus.rz = rz;
    return whole;
  };

  // Drags the rear axle after the front at bus.s of path, and sets x, y, z (the middle) and yaw. To be called every
  // step: it follows moves of under a metre. -> false: just placed and the way behind is not all loaded; do not show it
  const trail = (bus, path) => {
    const whole = !Number.isNaN(bus.rx) || settle(bus, path);
    at(path, bus.s, f);
    pull(bus.rx, bus.rz);
    bus.x = f[0] - (drag.hx * BUS.length) / 2; bus.y = f[1]; bus.z = f[2] - (drag.hz * BUS.length) / 2;
    bus.yaw = Math.atan2(drag.hx, -drag.hz);
    bus.rx = whole ? drag.rx : NaN; bus.rz = whole ? drag.rz : NaN;
    return whole;
  };

  // leg -> [x, y, z, hx, hz, ...] of the body all along that leg and the legs before and after it, as far as a car on an
  // arm of the leg's crossing can be in its way; null while not all loaded
  const through = new Map();
  const bodiesOf = (i) => {
    let list = through.get(i);
    if (list) return list;
    const path = {}, bus = newBus(), body = [];
    for (let j = i - 1; j <= i + 1; j++) {
      bus.i = wrap(j);
      if (!pathOf(bus.i, path)) return null;
      for (; bus.s < path.boxTo; bus.s += PLACE) {
        if (!trail(bus, path)) return null;
        body.push(bus.x, bus.y, bus.z, Math.sin(bus.yaw), -Math.cos(bus.yaw));
      }
      bus.s -= path.boxTo;
    }
    list = body;
    through.set(i, list);
    return list;
  };

  return {
    legs: n,
    lengthOf,
    // -> d of the road after leg i
    next: (i) => route[wrap(i + 1)],
    // -> the lane of leg i
    lane: (i) => legs[wrap(i)].k,
    // -> s on leg i of the stop there, or null
    stopAt: (i) => stop[wrap(i)],

    path: pathOf,
    trail,

    // -> the furthest s of a car's path, up to `line`, at which a car of that length and width standing there is out of
    // the way of the bus going through the crossing of leg i. null while the bus's roads there are not loaded.
    holdLine(i, car, line, length, width) {
      const list = bodiesOf(wrap(i));
      if (!list) return null;
      // (twice the clearance: between two of these places the body goes a little further)
      const hl = BUS.length / 2 + 2 * BUS.clear, hw = BUS.width / 2 + 2 * BUS.clear, far = (BUS.length + length) / 2 + width;
      let s = line;
      for (; s > line - BACK; s -= PLACE / 2) {
        at(car, s, a); at(car, s - length, b);
        const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2, l = Math.hypot(a[0] - b[0], a[2] - b[2]) || 1;
        const hx = (a[0] - b[0]) / l, hz = (a[2] - b[2]) / l;
        let free = true;
        for (let j = 0; free && j < list.length; j += 5) {
          if (Math.abs(list[j + 1] - a[1]) > HEIGHT || Math.abs(list[j] - x) > far || Math.abs(list[j + 2] - z) > far) continue;
          free = !meets(list[j], list[j + 2], list[j + 3], list[j + 4], hl, hw, x, z, hx, hz, length / 2, width / 2);
        }
        if (free) break;
      }
      return s;
    },

    // -> the metres the front goes for a metre of s at s: more than 1 where it swings. A step of v * dt is that / pace.
    pace(path, s) {
      at(path, s, a); at(path, s + PLACE, b);
      return Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]) / PLACE, 1);
    },

    // Puts the bus `metres` further round the loop at once (the second bus, or out of a jam). trail() places it anew.
    skip(bus, metres) {
      bus.s += metres;
      while (bus.s >= lengthOf(bus.i)) { bus.s -= lengthOf(bus.i); bus.i = wrap(bus.i + 1); }
      bus.wait = 0; bus.served = -1;
      bus.rx = bus.rz = NaN;
    },

    // Unloaded: along the loop at BUS.speed, standing at the stops.
    advance(bus, dt) {
      bus.rx = bus.rz = NaN;
      while (dt > 1e-9) {
        const here = stop[bus.i];
        if (bus.wait > 0) {
          const t = Math.min(dt, BUS.dwell - bus.wait);
          bus.wait += t; dt -= t;
          if (bus.wait >= BUS.dwell - 1e-9) { bus.wait = 0; bus.served = bus.i; }
          continue;
        }
        const toStop = here !== null && bus.served !== bus.i && here >= bus.s - AT;
        const end = toStop ? Math.max(here, bus.s) : lengthOf(bus.i), t = Math.min(dt, (end - bus.s) / BUS.speed);
        bus.s += t * BUS.speed; dt -= t;
        if (bus.s < end - 1e-9) break;
        if (toStop) { bus.wait = 1e-9; continue; }
        bus.s -= lengthOf(bus.i); bus.i = wrap(bus.i + 1);
        if (bus.served !== bus.i) bus.served = -1;
      }
    },

    // Loaded: the stop of `leg` (the next leg's can be within reach from this one), `toStop` metres ahead, with the bus
    // going v. -> the gap it must stop in, or Infinity
    stand(bus, dt, toStop, v, leg = bus.i) {
      if (bus.served === leg) return Infinity;
      if (toStop < AT && v < 0.1) {
        bus.wait += dt;
        if (bus.wait >= BUS.dwell - 1e-9) { bus.wait = 0; bus.served = leg; return Infinity; }
      }
      return Math.max(toStop, 0);
    },

    // The bodies the bus will have, every 0.5 m for BUS.ahead: into out (a Float64Array, six a place: x, y, z, the unit
    // heading hx, hz, metres ahead), the first as it is now. -> how many
    sweep(bus, path, out) {
      const placed = !Number.isNaN(bus.rx), whole = placed || settle(bus, path);
      const end = path.s[path.n - 1];
      let rx = bus.rx, rz = bus.rz, m = 0;
      if (!whole) bus.rx = bus.rz = NaN;
      for (let d = 0; d <= BUS.ahead && bus.s + d <= end && 6 * m + 6 <= out.length; d += PLACE, m++) {
        at(path, bus.s + d, f);
        pull(rx, rz);
        rx = drag.rx; rz = drag.rz;
        const j = 6 * m;
        out[j] = f[0] - (drag.hx * BUS.length) / 2; out[j + 1] = f[1]; out[j + 2] = f[2] - (drag.hz * BUS.length) / 2;
        out[j + 3] = drag.hx; out[j + 4] = drag.hz; out[j + 5] = d;
      }
      return m;
    },

    // -> the metres the bus can go before its body comes to the circle, from sweep()'s places, or -1. What is against it
    // already counts only where driving on brings them closer, or it would stand for whoever stands beside it.
    blocks(list, count, x, y, z, r) {
      let now = Infinity;
      for (let j = 0; j < 6 * count; j += 6) {
        if (Math.abs(list[j + 1] - y) > HEIGHT) continue;
        const dx = x - list[j], dz = z - list[j + 2];
        const u = Math.abs(dx * list[j + 3] + dz * list[j + 4]) - BUS.length / 2;
        const v = Math.abs(dz * list[j + 3] - dx * list[j + 4]) - BUS.width / 2;
        // metres from the body to the middle of the circle, under 0 inside it
        const d = u > 0 || v > 0 ? Math.hypot(Math.max(u, 0), Math.max(v, 0)) : Math.max(u, v);
        if (d >= r + BUS.clear) continue;
        if (!j) now = d;
        else if (d < now - 1e-3) return list[j + 5];
      }
      return -1;
    },

    // writes [x, z, r] of the circles the bus is solid as, from out[from] -> the next free place
    circles(bus, out, from = 0) {
      const hx = Math.sin(bus.yaw), hz = -Math.cos(bus.yaw), span = BUS.length - 2 * BUS.inset;
      for (let k = 0; k < BUS.circles; k++) {
        const u = BUS.length / 2 - BUS.inset - (span * k) / (BUS.circles - 1);
        out[from++] = bus.x + hx * u; out[from++] = bus.z + hz * u; out[from++] = BUS.r;
      }
      return from;
    },
  };
}
