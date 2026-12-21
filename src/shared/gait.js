// gait.js: where the figure's feet and arms are, as a pure function of the walk bookkeeping. No DOM, no three.js, and
// nothing here ever touches the player's position or velocity: it only reads `phase`, `step` and `settle`.
//
// Two poses:
//  - limbPose(out, phase, stride): the walk or run cycle (one cycle = two steps of `stride` metres). Each foot is on the
//    ground for a share of the cycle called the duty: 0.5 at a walk, 0.4 at a run, centred on mid-stance, so the stance
//    sweeps 2 * duty * stride and the foot holds still against the ground while the body moves over it. In between, the
//    foot is lifted and swung forward; at a run both feet are off the ground for a moment (a flight phase).
//  - settlePose(out, settle, t): after a stop the feet that are not under the hip are lifted and set down, one after the
//    other, never dragged along the ground, and the arms come to rest.
// poseFromState(out, state) picks the right one.
//
// out gets: legL, legR, armL, armR (radians, forward positive); bob (the figure's change in height); footFL/footFR (how
// far each foot is ahead of the hip, m); footYL/footYR (each foot's height above the ground); liftL/liftR (the extra height
// the shader gives a leg); plantedL/plantedR (true while that foot is on the ground and holding still).

export const LEG = 0.85;          // hip height: the legs hang this long
export const GAIT = { STRIDE_WALK: 1.05, STRIDE_RUN: 1.45 }; // step length at WALK and at RUN (see strideAt in move.js)
export const REST_PHASE = 0.25;   // mid-stance: both feet under the hip
export const SETTLE_MOVE = 0.18;  // seconds a foot takes to be lifted and set down
const ARM_RATIO = 0.75;           // the arm swings this fraction of the leg's angle
const CLEARANCE = 0.1;            // how high a swinging foot lifts
const BOB_WALK = 0.1;             // the hip never drops more than this at a walk; a little more at a run (see capFor)
const HOME = 0.01;                // a foot within this of the hip, on the ground, does not need to move

const smooth = s => s * s * (3 - 2 * s);
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);

// Share of the cycle each foot is down: 0.5 up to a walking step, falling to 0.4 at a running step.
export function dutyOf(stride) {
  return 0.5 - 0.1 * clamp01((stride - GAIT.STRIDE_WALK) / (GAIT.STRIDE_RUN - GAIT.STRIDE_WALK));
}
const capFor = duty => BOB_WALK + 0.5 * (0.5 - duty);

// Where a foot is at cycle position u: sets fF (ahead of the hip), fContact and fArc (the lift the swing adds).
let fF = 0, fContact = false, fArc = 0;
function footAt(u, stride, duty) {
  let c = u - (0.25 - duty / 2);
  c -= Math.floor(c);
  const a = duty * stride;
  if (c < duty) { fF = a * (1 - 2 * c / duty); fContact = true; fArc = 0; return; }
  const s = (c - duty) / (1 - duty);
  fF = -a + 2 * a * smooth(s);
  fContact = false;
  fArc = CLEARANCE * Math.min(stride / GAIT.STRIDE_WALK, 1) * Math.sin(Math.PI * s);
}

const angleOf = f => Math.asin(Math.max(-0.9, Math.min(0.9, f / LEG)));

// Fill out from the two feet's offsets, whether each is on the ground, and the lift each swing adds.
function solve(out, fL, fR, contactL, contactR, arcL, arcR, cap) {
  const tL = angleOf(fL), tR = angleOf(fR), cL = Math.cos(tL), cR = Math.cos(tR);
  let cs = 2;
  if (contactL) cs = Math.min(cs, cL);
  if (contactR) cs = Math.min(cs, cR);
  if (cs === 2) cs = Math.min(cL, cR);
  out.legL = tL; out.legR = tR;
  out.bob = Math.max(LEG * (cs - 1), -cap); // the hip drops as a planted leg leans, so its foot stays near the ground
  out.liftL = arcL + (contactL ? 0 : Math.max(0, LEG * (cL - cs)));
  out.liftR = arcR + (contactR ? 0 : Math.max(0, LEG * (cR - cs)));
  out.plantedL = contactL; out.plantedR = contactR;
  out.footFL = LEG * Math.sin(tL); out.footFR = LEG * Math.sin(tR);
  out.footYL = LEG + out.bob - LEG * cL + out.liftL;
  out.footYR = LEG + out.bob - LEG * cR + out.liftR;
}

// The cycle pose. stride 0 (standing) gives the standing pose. No allocation.
export function limbPose(out, phase, stride) {
  stride = Math.max(stride, 0);
  const duty = dutyOf(stride);
  const uL = phase - Math.floor(phase), uR = (phase + 0.5) - Math.floor(phase + 0.5);
  footAt(uL, stride, duty); const fL = fF, cL = fContact, aL = fArc;
  footAt(uR, stride, duty); const fR = fF, cR = fContact, aR = fArc;
  solve(out, fL, fR, cL, cR, aL, aR, capFor(duty));
  const reach = angleOf(duty * stride);
  out.armL = -ARM_RATIO * reach * Math.cos(2 * Math.PI * (uL - (0.25 - duty / 2)));
  out.armR = -out.armL;
  return out;
}

const scratch = {};

// Start settling from the pose at (phase, stride): a plain object holding where everything is, to be played back by
// settlePose. Called once per stop.
export function beginSettle(phase, stride) {
  limbPose(scratch, phase, stride);
  const duty = dutyOf(stride);
  const uL = phase - Math.floor(phase), uR = (phase + 0.5) - Math.floor(phase + 0.5);
  footAt(uL, stride, duty); const airL = !fContact, arcL = fArc;
  footAt(uR, stride, duty); const airR = !fContact, arcR = fArc;
  const offL = scratch.footFL, offR = scratch.footFR;
  const movesL = airL || Math.abs(offL) > HOME, movesR = airR || Math.abs(offR) > HOME;
  // the foot in the air comes down first; otherwise the one further from the hip moves first
  const first = airL !== airR ? (airL ? 0 : 1) : (Math.abs(offL) >= Math.abs(offR) ? 0 : 1);
  const moves = [movesL, movesR], start = [0, 0];
  start[first] = 0; start[1 - first] = moves[first] ? SETTLE_MOVE : 0;
  const end = [start[0] + (movesL ? SETTLE_MOVE : 0), start[1] + (movesR ? SETTLE_MOVE : 0)];
  return {
    off: [movesL ? offL : 0, movesR ? offR : 0], arc: [arcL, arcR], air: [airL, airR], moves, start,
    arm: [scratch.armL, scratch.armR], total: Math.max(end[0], end[1]),
  };
}

// The settling pose t seconds in. Feet that move are lifted and set down in turn; the others stay put.
export function settlePose(out, S, t) {
  const f = [0, 0], contact = [true, true], arc = [0, 0];
  for (let i = 0; i < 2; i++) {
    if (!S.moves[i]) { f[i] = S.off[i]; continue; }
    const p = clamp01((t - S.start[i]) / SETTLE_MOVE);
    f[i] = S.off[i] * (1 - smooth(p));
    arc[i] = S.arc[i] * (1 - p) + (S.air[i] ? 0 : CLEARANCE * Math.sin(Math.PI * p));
    contact[i] = p >= 1 || (p <= 0 && !S.air[i]);
  }
  solve(out, f[0], f[1], contact[0], contact[1], arc[0], arc[1], BOB_WALK);
  const rest = 1 - clamp01(t / Math.max(S.total, 1e-6));
  out.armL = S.arm[0] * rest; out.armR = S.arm[1] * rest;
  return out;
}

// The pose for a player state { phase, step, settle, settleT }.
export function poseFromState(out, state) {
  if (state.settle) return settlePose(out, state.settle, state.settleT || 0);
  return limbPose(out, state.phase, state.step || 0);
}
