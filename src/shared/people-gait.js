// people-gait.js: a walker's walk as two tables over one cycle (two steps), worked out once and read by the shader. Pure:
// no DOM, no three.js. Sizes are shares of the height (people-look.js's BODY, PEOPLE in crowd.js); angles are radians in
// people-look.js's one sense (positive: forward).
//
// Row i is at phase i / 32; between rows, and from row 31 on to row 0, the reader goes in a straight line. Phase 0 is the
// heel strike of the leg being read: the left side reads at phase, the right at phase + 0.5. The reader multiplies the
// hip, knee and shoulder angles by `amp`, the sole's pitch by amp * amp, and stands the hip between BODY.hipY (amp 0)
// and the table's (amp 1) by amp * amp too: with the pitch or the hip taken in a straight line, a toe would dip some
// 5 cm into the ground as the legs ease together.
//
// The stance is worked from the ground up: the heel lands toes up, the foot rolls flat, then turns about the toe, and
// whatever touches the ground stays there while the body goes over it. Hip and knee are what puts the ankle in that
// place. The swing is drawn by hand, from the angles the stance ends with to those it begins with.
import { BODY } from './people-look.js';
import { PEOPLE } from './crowd.js';

const ROWS = 32;
const THIGH = BODY.hipY - BODY.kneeY, SHANK = BODY.kneeY - BODY.ankleY;
const LANDS = 0.155; // how far ahead of the hip the heel's place under the ankle is when the heel strikes
const PLANTED = Math.ceil(PEOPLE.duty * ROWS); // the last row worked from the ground: the one at or just past the stance

// The sole's pitch through the stance, and the upper arm's swing: [phase, angle].
const PITCH = [[0, 0.30], [0.09, 0], [0.24, 0], [0.40, -0.20], [0.48, -0.50], [PLANTED / ROWS, -0.95]];
// The hip's height: lowest as the weight passes from one leg to the other, highest as one passes under it.
const LOW = 0.500, HIGH = 0.512, LOWEST = 0.03;

const hipHeight = (p) => HIGH - (HIGH - LOW) * (1 + Math.cos(4 * Math.PI * (p - LOWEST))) / 2;
const armAt = (p) => 0.03 - 0.30 * Math.cos(2 * Math.PI * (p - 0.02));

// A smooth curve through [at, value] keys that never overshoots them.
function through(keys, at) {
  let i = 0;
  while (i < keys.length - 2 && at > keys[i + 1][0]) i++;
  const [x0, y0] = keys[i], [x1, y1] = keys[i + 1], h = x1 - x0, s = (y1 - y0) / h;
  const slope = (j) => {
    if (j === 0 || j === keys.length - 1) return s;
    const a = (keys[j][1] - keys[j - 1][1]) / (keys[j][0] - keys[j - 1][0]);
    const b = (keys[j + 1][1] - keys[j][1]) / (keys[j + 1][0] - keys[j][0]);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  const t = Math.min(1, Math.max(0, (at - x0) / h)), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * slope(i + 1);
}

// Hip and knee at phase p of the stance: two bones from the hip to where the sole, pitched so, puts the ankle.
function planted(p) {
  const pitch = through(PITCH, p), c = Math.cos(pitch), s = Math.sin(pitch), up = BODY.ankleY;
  const heel = LANDS - 2 * PEOPLE.stepLen * p; // where the heel's end is under, less the heel itself
  const end = pitch > 0 ? -BODY.heelZ : -BODY.toeZ; // the end that is down
  const ahead = heel + end - (end * c + up * s), height = -end * s + up * c; // the ankle
  const down = hipHeight(p) - height, far = Math.min(Math.hypot(ahead, down), THIGH + SHANK);
  const knee = Math.acos(Math.min(1, (far * far - THIGH * THIGH - SHANK * SHANK) / (2 * THIGH * SHANK)));
  const hip = Math.atan2(ahead, down) + Math.atan2(SHANK * Math.sin(knee), THIGH + SHANK * Math.cos(knee));
  return { hip, knee, pitch };
}

let walk = null, foot = null;
function build() {
  walk = new Float32Array(ROWS * 4); foot = new Float32Array(ROWS);
  const off = planted(PLANTED / ROWS), strike = planted(0), t0 = PLANTED / ROWS;
  const hips = [[t0, off.hip], [0.64, off.hip + 0.12], [0.72, 0.20], [0.84, 0.46], [0.93, strike.hip + 0.04], [1, strike.hip]];
  const knees = [[t0, off.knee], [0.64, 0.98], [0.71, 1.08], [0.80, 0.78], [0.92, 0.12], [1, strike.knee]];
  const pitches = [[t0, off.pitch], [0.66, -0.55], [0.78, -0.05], [0.90, 0.20], [1, strike.pitch]];
  for (let i = 0; i < ROWS; i++) {
    const p = i / ROWS;
    const at = i <= PLANTED ? planted(p) : { hip: through(hips, p), knee: through(knees, p), pitch: through(pitches, p) };
    walk.set([at.hip, Math.max(0, at.knee), armAt(p), hipHeight(p)], 4 * i);
    foot[i] = at.pitch;
  }
}

// walkTable() -> Float32Array(32 * 4), a row: hip, knee, shoulder, hip height.
//   hip       the thigh from upright
//   knee      how far the knee is bent, never negative: the shank is at hip - knee
//   shoulder  the upper arm of the same side (so back while that leg is forward); the forearm is BODY.elbow further forward
//   height    of the hip joints above the ground, at most BODY.hipY; one value for both legs
export function walkTable() {
  if (!walk) build();
  return walk;
}

// footTable() -> Float32Array(32): the sole from flat, about the ankle: positive the toes are up, negative the heel is up.
// The hip and knee above put the ankle where this needs it (a raised heel turns about the toe).
export function footTable() {
  if (!foot) build();
  return foot;
}
