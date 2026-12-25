// junction.js: who may drive into a crossing. Two movements that conflict are never granted at once. Pure: no DOM, no
// three.js.
//
// Axes as in lanes.js: +x east, +z south, so of two cars heading (tx, tz) the one to the right is along (-tz, tx).
// A car's crossing and control come from its path: d is the first number of path.move, its arm is edge d >> 1 at end
// (d & 1 ? 0 : 1) in traffic.j[].a. control: 0 goes first, 1 stop, 2 give way, 3 all-way stop, 4 signal, 5 equal.
// What is read of a car: { id, path, s (of its front on path, m), v (m/s), exitFree (boolean: the exit lane has the
// car's length + 2 m clear beyond the box) }. It is in the crossing once s > path.hold (boxFrom where a path has none):
// up to there lanes.js keeps it clear of every other way through. t: simulated time, seconds.
//
// A car may also ask for the crossing of the path after the one it is on, so that it can ask early enough where little
// lane lies before the box: { next (that path, an object of its own), nextExitFree (as exitFree, for it) } and
// request(car, t, car.next). Its s on that path is s - path.boxTo, below 0 until it gets there.
//
// The car object is kept and read at every tick until it is released, and its paths may be filled anew: what of a path
// is needed is copied when the car asks. The exit flags have to count the cars that are still in the box and bound for
// the same exit lane, since two of one movement may be granted together. A car is seen to have gone on to its next path
// by its s falling, which also tells a road that leads back to itself from the lap before.

const NEAR = 2.5;          // metres: paths this close in the box conflict
const STILL = 0.1;         // m/s: slower than this is standing
const HELD = 3;            // s: a car that stands this long before the box gives its grant back, and is not given one again for as long
const LONG = 20;           // s: a car that has waited this long takes the best rank
const GENTLE = 6;          // v * v / GENTLE: the metres a car needs to stop
const SHARP = (40 * Math.PI) / 180;
const WENT = 1;            // m: a car whose s has fallen by this is on its next path
// where a ticket's path is: the car has left it, is on it, or is on the one before it
const BEHIND = -1, ON = 0, AHEAD = 1;
const holdOf = (path) => path.hold ?? path.boxFrom;
const exitFree = ({ car, at }) => (at === AHEAD ? car.nextExitFree !== false : car.exitFree);

// the name a movement's geometry is kept under: the town bus drives its movements wider than a car does, and says so
const nameOf = (path) => path.key ?? path.move;

// -- the geometry of a movement -------------------------------------------------------------

// The part of a path inside its box, and where that leads, into out. Arrays are kept and grown.
function boxOf(path, out) {
  const { n, x, z, s, boxFrom, boxTo, move } = path;
  if (!out.x || out.x.length < n) { out.x = new Float64Array(n + 8); out.z = new Float64Array(n + 8); }
  let m = 0;
  for (let i = 1; i < n; i++) {
    const a = Math.max(s[i - 1], boxFrom), b = Math.min(s[i], boxTo), L = s[i] - s[i - 1];
    if (b <= a || L <= 0) continue;
    if (!m) { out.x[0] = x[i - 1] + ((x[i] - x[i - 1]) * (a - s[i - 1])) / L; out.z[0] = z[i - 1] + ((z[i] - z[i - 1]) * (a - s[i - 1])) / L; m = 1; }
    out.x[m] = x[i - 1] + ((x[i] - x[i - 1]) * (b - s[i - 1])) / L;
    out.z[m] = z[i - 1] + ((z[i] - z[i - 1]) * (b - s[i - 1])) / L;
    m++;
  }
  out.n = m;
  out.move = move;
  // "d>d2:k>k2"
  const to = move.indexOf('>'), lanes = move.indexOf(':'), k2 = move.indexOf('>', lanes);
  out.d = parseInt(move, 10);
  out.d2 = parseInt(move.slice(to + 1), 10);
  out.k = parseInt(move.slice(lanes + 1), 10);
  out.k2 = parseInt(move.slice(k2 + 1), 10);
  return out;
}

// metres squared from (px, pz) to the piece a to b
function toPiece(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L ? Math.min(Math.max(((px - ax) * dx + (pz - az) * dz) / L, 0), 1) : 0;
  return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
}

const side = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);

function meet(A, B) {
  if (A.d2 === B.d2 && A.k2 === B.k2) return true;
  for (let i = 1; i < A.n; i++) {
    const ax = A.x[i - 1], az = A.z[i - 1], bx = A.x[i], bz = A.z[i];
    for (let j = 1; j < B.n; j++) {
      const cx = B.x[j - 1], cz = B.z[j - 1], dx = B.x[j], dz = B.z[j];
      if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) return true;
      if (Math.min(toPiece(ax, az, cx, cz, dx, dz), toPiece(bx, bz, cx, cz, dx, dz), toPiece(cx, cz, ax, az, bx, bz), toPiece(dx, dz, ax, az, bx, bz)) <= NEAR * NEAR) return true;
    }
  }
  return false;
}

// -> boolean: their paths between boxFrom and boxTo come within 2.5 m of each other in plan, or end in the same lane.
// A movement never conflicts with itself (same path.move, or path.key where a path has one).
export function conflicts(pathA, pathB) {
  return nameOf(pathA) !== nameOf(pathB) && meet(boxOf(pathA, {}), boxOf(pathB, {}));
}

// -- grants -----------------------------------------------------------------------------------

// traffic: traffic.json.
export function createJunctions(traffic) {
  const arms = new Map(); // edge * 2 + end -> { crossing, control }
  for (const j of traffic.j) {
    const crossing = { tickets: [] };
    for (const [edge, end, control] of j.a) arms.set(edge * 2 + end, { crossing, control });
  }
  const busy = new Set();       // crossings with a ticket
  const cars = new Map();       // car id -> its tickets, oldest first: one a crossing
  const spare = [];
  const waited = new Map();     // car id -> what it had waited for an arm when its light took the asking back
  const moves = new Map();      // a movement's name -> a small number
  const met = new Map();        // two of those -> do they conflict
  const queue = [], waiting = []; // scratch for tick
  let now = 0;

  const armOf = (move) => { const d = parseInt(move, 10); return arms.get((d >> 1) * 2 + (d & 1 ? 0 : 1)); };

  function clash(a, b) {
    if (a.num === b.num) return false;
    const key = a.num < b.num ? a.num * 1048576 + b.num : b.num * 1048576 + a.num;
    let v = met.get(key);
    if (v === undefined) met.set(key, (v = meet(a, b)));
    return v;
  }

  // the movement and what follows from it
  function read(ticket, path) {
    boxOf(path, ticket);
    let num = moves.get(nameOf(path));
    if (num === undefined) moves.set(nameOf(path), (num = moves.size));
    ticket.num = num;
    const { n, x, z } = ticket;
    const inX = n > 1 ? x[1] - x[0] : 1, inZ = n > 1 ? z[1] - z[0] : 0, outX = n > 1 ? x[n - 1] - x[n - 2] : 1, outZ = n > 1 ? z[n - 1] - z[n - 2] : 0;
    const L = Math.hypot(inX, inZ) || 1;
    ticket.tx = inX / L; ticket.tz = inZ / L;
    ticket.left = Math.atan2(inX * outZ - inZ * outX, inX * outX + inZ * outZ) < -SHARP;
    ticket.prefix = path.move.slice(0, path.move.indexOf('>') + 1);
  }

  function drop(list, i) {
    const [ticket] = list.splice(i, 1);
    const all = ticket.crossing.tickets;
    all.splice(all.indexOf(ticket), 1);
    if (!all.length) busy.delete(ticket.crossing);
    if (!list.length) cars.delete(ticket.car.id);
    ticket.car = null;
    spare.push(ticket);
  }

  // The car's tickets, or undefined. Where it has gone on a path since they were last read, so have they.
  function ticketsOf(car) {
    const list = cars.get(car.id);
    if (!list) return list;
    if (car.s < list.s - WENT) for (const ticket of list) if (ticket.at !== BEHIND) ticket.at -= 1;
    list.s = car.s;
    return list;
  }

  // Looks after one ticket: what its car has done since the last tick. -> false: it is of no more use.
  function follow(ticket, t) {
    const car = ticket.car;
    ticketsOf(car);
    let path = ticket.at === AHEAD ? car.next : car.path;
    if (ticket.at === ON && !path.move.startsWith(ticket.prefix)) ticket.at = BEHIND; // on a path from another road
    if (ticket.at === BEHIND) {
      // it has been through, with a grant or (never having had one) past asking
      if (!ticket.granted) return false;
      ticket.entered = true;
    } else {
      const here = path?.move === ticket.move;
      if (!ticket.entered) {
        if (!here) return false; // another way picked before the box: it asks for that one
        const s = ticket.at === AHEAD ? car.s - car.path.boxTo : car.s;
        ticket.dist = path.boxFrom - s;
        ticket.room = holdOf(path) - s;
        if (ticket.room < 0) ticket.entered = ticket.granted;
      }
    }
    if (!ticket.granted) return true;
    if (car.v >= STILL) ticket.still = -1;
    else if (ticket.still < 0) ticket.still = t;
    if (ticket.entered) return true;
    if (ticket.still >= 0 && t - ticket.still >= HELD) {
      ticket.granted = false;
      ticket.stood = t; // its place stays, but it has 20 s to wait again before it may hold others off
      // a bus is held short of a crossing until it has the next one too: both go back together, or they take turns for ever
      if (car.bus) for (const o of cars.get(car.id)) if (!o.entered) { o.granted = false; o.stood = t; }
    } else if (!exitFree(ticket) && (car.v * car.v) / GENTLE <= ticket.room) {
      ticket.granted = false;
    }
    return true;
  }

  // the first of its lane among those without a grant
  function first(ticket, all) {
    for (const o of all) {
      if (o !== ticket && !o.granted && !o.entered && o.d === ticket.d && o.k === ticket.k && o.dist < ticket.dist) return false;
    }
    return true;
  }

  function rank(ticket) {
    if (now - Math.max(ticket.since, ticket.stood) >= LONG) return 0;
    // at the lights only the green ask: straight and right turns go first, and a left turn yields
    if (ticket.control === 0 || ticket.control === 4) return ticket.left ? 2 : 1;
    return ticket.control === 2 ? 3 : 4;
  }

  const before = (a, b) => a.rank - b.rank || a.since - b.since || a.car.id - b.car.id;
  const onTheRight = (a, b) => -a.tz * b.tx + a.tx * b.tz < -0.5; // b comes from a's right: it heads to a's left

  // Puts queue into the order of asking: by rank and time, and among equals the one with nobody on its right (of those
  // it conflicts with). Where everybody has somebody there, the lowest id.
  function order() {
    for (let i = 1; i < queue.length; i++) {
      const v = queue[i];
      let k = i - 1;
      for (; k >= 0 && before(queue[k], v) > 0; k--) queue[k + 1] = queue[k];
      queue[k + 1] = v;
    }
    for (let i = 0; i + 1 < queue.length; i++) {
      const lead = queue[i];
      let pick = i;
      for (let k = i; k < queue.length && queue[k].rank === lead.rank && queue[k].since === lead.since; k++) {
        let free = true;
        for (let m = i; m < queue.length && queue[m].rank === lead.rank && queue[m].since === lead.since; m++) {
          if (m !== k && onTheRight(queue[k], queue[m]) && clash(queue[k], queue[m])) { free = false; break; }
        }
        if (free) { pick = k; break; }
      }
      const v = queue[pick];
      for (let k = pick; k > i; k--) queue[k] = queue[k - 1];
      queue[i] = v;
    }
  }

  // A car let in that still stands short of the box, and stands for this bus: it cannot pass the bus, nor the bus wait for
  // it, so its grant does not hold the bus. The car follows, by the rules of following.
  const waitsFor = (o, bus) => !!bus.bus && o.at === ON && o.car.v < STILL && o.car.leader === bus && o.car.s < o.car.path.boxFrom;

  function give(at) {
    const all = at.tickets;
    queue.length = 0; waiting.length = 0;
    for (const ticket of all) {
      if (ticket.granted || ticket.entered || now < ticket.stood + HELD || !exitFree(ticket) || !first(ticket, all)) continue;
      ticket.rank = rank(ticket);
      queue.push(ticket);
    }
    order();
    for (const ticket of queue) {
      let free = true, stuck = false;
      for (const o of all) {
        if (!o.granted || o.car === ticket.car || !clash(ticket, o) || waitsFor(o, ticket.car)) continue;
        free = false;
        if (o.still >= 0 && now - o.still >= HELD) stuck = true;
      }
      if (free) {
        // nobody is let in across one that has waited long
        for (const o of waiting) if (clash(ticket, o)) { free = false; break; }
        if (free) { ticket.granted = true; ticket.still = ticket.car.v < STILL ? now : -1; }
      }
      // it holds the others off, unless what it waits for is standing: then they would wait for that too, for nothing
      if (!ticket.granted && ticket.rank === 0 && !stuck) waiting.push(ticket);
    }
  }

  const tidy = (crossing) => {
    for (let i = crossing.tickets.length - 1; i >= 0; i--) {
      const ticket = crossing.tickets[i];
      if (!follow(ticket, now)) drop(cars.get(ticket.car.id), cars.get(ticket.car.id).indexOf(ticket));
    }
    give(crossing);
  };

  return {
    // The car asks to cross at the end of its path, or (path = car.next) of the one after. Asking again keeps its place in
    // the queue. Ask ahead only when the crossing before is granted or there is none.
    request(car, t, path = car.path) {
      const move = path.move, at = path === car.path ? ON : AHEAD;
      let list = ticketsOf(car);
      if (list) for (const ticket of list) if (ticket.at === at && ticket.move === move) return;
      const arm = armOf(move);
      if (!arm) return;
      const prefix = move.slice(0, move.indexOf('>') + 1), kept = waited.get(car.id);
      let since = kept?.prefix === prefix ? t - kept.s : t;
      if (kept?.prefix === prefix) waited.delete(car.id);
      // the same road another way: the old asking goes, its time is kept
      for (let i = list ? list.length - 1 : -1; i >= 0; i--) {
        const old = list[i];
        if (old.entered || old.at !== at || !move.startsWith(old.prefix)) continue;
        since = old.since;
        drop(list, i);
      }
      const ticket = spare.pop() ?? {};
      read(ticket, path);
      const s = at === AHEAD ? car.s - car.path.boxTo : car.s;
      Object.assign(ticket, {
        car, at, crossing: arm.crossing, control: arm.control, since, granted: false, entered: false, still: -1, stood: -Infinity, rank: 0,
        dist: path.boxFrom - s, room: holdOf(path) - s,
      });
      list = cars.get(car.id);
      if (!list) { cars.set(car.id, (list = [])); list.s = car.s; }
      list.push(ticket);
      arm.crossing.tickets.push(ticket);
      busy.add(arm.crossing);
    },
    // -> boolean: the car may drive into the crossing at the end of path (car.path or car.next). True where there is none
    // to ask for.
    granted(car, path = car.path) {
      const list = ticketsOf(car), at = path === car.path ? ON : AHEAD;
      if (list) for (const ticket of list) if (ticket.at === at && ticket.move === path.move) return ticket.granted;
      return !armOf(path.move);
    },
    // gives up what the car asked for the crossing at the end of path, while it is not in it: its light has gone. What it
    // has waited is kept for the next asking, or a left turner behind a steady stream would start over at every green.
    cancel(car, path = car.path) {
      const list = ticketsOf(car), at = path === car.path ? ON : AHEAD;
      for (let i = list ? list.length - 1 : -1; i >= 0; i--) {
        const ticket = list[i];
        if (ticket.at !== at || ticket.entered) continue;
        if (!ticket.granted) waited.set(car.id, { prefix: ticket.prefix, s: now - ticket.since });
        drop(list, i);
      }
    },
    // gives up all the car's grants and requests: it is gone
    release(car) {
      const list = cars.get(car.id);
      while (list?.length) drop(list, list.length - 1);
      waited.delete(car.id);
    },
    // the car's tail is on its current path: gives up the grants of the boxes behind it, and keeps what it has asked ahead
    passed(car) {
      const list = ticketsOf(car);
      for (let i = list ? list.length - 1 : -1; i >= 0; i--) {
        const ticket = list[i];
        if (ticket.at === BEHIND || (ticket.at === ON && !car.path.move.startsWith(ticket.prefix))) drop(list, i);
      }
    },
    // gives the grants that can be given now, by rank, then who asked first, then the one on the right, then lower id
    tick(t) {
      now = t;
      busy.forEach(tidy);
    },
  };
}
