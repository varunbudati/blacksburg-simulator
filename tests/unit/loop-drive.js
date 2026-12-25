// loop-drive.js: Drillfield Drive's one-way loop round the lawn on the shipped map, and a driver at the keys who goes
// round it: full left, full right or nothing, a reaction time late. Not a test file.
//
//   loopLine(store) -> [[x, z], ...] every metre along the loop, in the way it is driven
//   atKeys(car, line, { side, mph }) -> keys(dt): the input of one frame for stepCar
import { sample } from '../../src/shared/road.js';
import { CARS } from '../../src/shared/drive.js';

// The loop's pieces, as the map numbers its edges: [tile, edge id, way along it].
const LOOP = [
  ['-1_-1', 6061, 1], ['-1_0', 6061, 1], ['-1_0', 6160, 1], ['-1_0', 5165, 1], ['-1_0', 3771, 1], ['0_0', 3771, 1],
  ['0_-1', 3771, 1], ['0_-1', 6050, 1], ['0_-1', 5167, 1], ['0_-1', 6049, 1], ['0_-1', 5168, 1], ['0_-1', 5125, -1],
  ['0_-1', 3723, -1], ['0_-1', 5183, -1], ['0_-1', 5381, 1], ['0_-1', 6051, 1], ['0_-1', 3773, 1], ['0_-1', 5169, 1],
  ['0_-1', 3725, 1], ['0_-1', 6061, 1],
];

export function loopLine(store) {
  const line = [];
  for (const [tile, id, way] of LOOP) {
    const edge = store.tile(tile).roads.edges.find((e) => e.id === id);
    const [from, to] = edge.o, length = to - from;
    for (let s = 0; s < length; s++) {
      const q = sample(edge.line, way > 0 ? from + s : to - s);
      line.push([q.x, q.z]);
    }
  }
  return line;
}

const MPH = 2.23694, HALF = 2.4; // m: half the width of the loop's carriageway
const REACTION = 0.25;           // s

// side: 1 hugs the right edge, -1 the left, 0 the middle. The car's flank is aimed along the edge itself.
export function atKeys(car, line, { side = 0, mph = 25, from = 0 } = {}) {
  const off = side * (HALF - CARS[car.kind].width / 2);
  const n = line.length, at = (i) => line[((i % n) + n) % n];
  const tangent = (i) => { const a = at(i - 1), b = at(i + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const heading = (i) => { const [tx, tz] = tangent(i); return Math.atan2(tx, -tz); };
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  let i = from, clock = 0, steer = 0;
  const waiting = []; // what he has seen and not yet acted on: [when, steer]
  const keys = (dt) => {
    clock += dt;
    for (let k = 0; k < 8; k++) if (Math.hypot(at(i + 1)[0] - car.x, at(i + 1)[1] - car.z) < Math.hypot(at(i)[0] - car.x, at(i)[1] - car.z)) i++;
    const v = Math.abs(car.u), ahead = i + Math.round(Math.max(6, v * 0.9)), [tx, tz] = tangent(ahead), p = at(ahead);
    const err = wrap(Math.atan2(p[0] - tz * off - car.x, car.z - p[1] - tx * off) - car.yaw);
    waiting.push([clock + REACTION, err > 0.05 ? 1 : err < -0.05 ? -1 : 0]);
    while (waiting.length && waiting[0][0] <= clock) steer = waiting.shift()[1];
    // he slows for a bend he sees coming
    let want = mph / MPH;
    for (let d = 4; d <= 4 + v * v / 8; d += 4) {
      const bend = Math.abs(wrap(heading(i + d + 4) - heading(i + d - 4))) / 8;
      if (bend > 1e-3) want = Math.min(want, Math.sqrt(3.5 / bend + 2 * 4 * Math.max(d - 6, 0)));
    }
    return { throttle: car.u < want ? 1 : car.u > want + 1.5 ? -0.5 : 0, steer };
  };
  keys.at = () => i;
  return keys;
}
