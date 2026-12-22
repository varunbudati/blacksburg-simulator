// gait.js: where the figure's feet and arms are, as a pure function of the walk bookkeeping. No DOM, no three.js, and
// nothing here ever touches the player's position or velocity: it only reads the animation fields of the player state.
//
// Three poses:
//  - limbPose(out, phase, stride): the walk or run cycle (one cycle = two steps of `stride` metres). Each foot is on the
//    ground for a share of the cycle called the duty: 0.5 at a walk, 0.4 at a run, centred on mid-stance, so the stance
//    sweeps 2 * duty * stride and the foot holds still against the ground while the body moves over it. In between, the
//    foot is lifted and swung forward; at a run both feet are off the ground for a moment (a flight phase).
//    At mid-stance (phase 0.25 or 0.75) both feet are level with the hip whatever the stride is. That is the one moment
//    when the stride can change without either foot jumping or slipping, so move.js changes it only there.
//  - settlePose(out, settle, t): after a stop the feet that are not under the hip are lifted and set down, never dragged
//    along the ground, and the arms come to rest.
//  - the first quarter cycle after setting off (`from`, made by beginWalk): the leading foot becomes the planted one just
//    where it is, and the other foot and the arms ease from where they are into the cycle.
// poseFromState(out, state) picks the right one. beginSettle and beginWalk start from the pose on screen, whichever of the
// three it is, so the figure never jumps from one to another.
//
// out gets: legL, legR, armL, armR (radians, forward positive); bob (the figure's change in height); footFL/footFR (how
// far each foot is ahead of the hip, m); footYL/footYR (each foot's height above the ground); liftL/liftR (the extra height
// the shader gives a leg); plantedL/plantedR (true while that foot is the one holding still); arcL/arcR and cap (how far
// each foot is picked up and how far the hip may drop, kept for the next pose to start from).

export const LEG = 0.85;          // hip height: the legs hang this long
export const GAIT = { STRIDE_WALK: 1.05, STRIDE_RUN: 1.45 }; // step length at WALK and at RUN (see strideAt in move.js)
export const REST_PHASE = 0.25;   // mid-stance: both feet under the hip
export const SETTLE_MOVE = 0.15;  // seconds a foot takes to be lifted and set down
const EASE = 0.25;                // cycles after setting off until the figure is wholly in the walk cycle
const ARM_RATIO = 0.75;           // the arm swings this fraction of the leg's angle
const CLEARANCE = 0.1;            // how high a swinging foot lifts
const SETTLE_CLEARANCE = 0.06;    // how high a foot lifts in a settling step
const BOB_WALK = 0.1;             // the hip never drops more than this at a walk; a little more at a run (see capFor)
const HOME = 0.01;                // a foot within this of the hip, on the ground, does not need to move

const smooth = s => s * s * (3 - 2 * s);
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, w) => a + (b - a) * w;

// Share of the cycle each foot is down: 0.5 up to a walking step, falling to 0.4 at a running step.
export function dutyOf(stride) {
  return 0.5 - 0.1 * clamp01((stride - GAIT.STRIDE_WALK) / (GAIT.STRIDE_RUN - GAIT.STRIDE_WALK));
}
const capFor = duty => BOB_WALK + 0.5 * (0.5 - duty);

// Where a foot is at cycle position u: sets fF (ahead of the hip), fContact and fArc (how far the swing picks it up). The
// arc does not depend on the stride, so a change of stride at mid-stance does not move the foot in the air either.
let fF = 0, fContact = false, fArc = 0;
function footAt(u, stride, duty) {
  let c = u - (0.25 - duty / 2);
  c -= Math.floor(c);
  const a = duty * stride;
  if (c < duty) { fF = a * (1 - 2 * c / duty); fContact = true; fArc = 0; return; }
  const s = (c - duty) / (1 - duty);
  fF = -a + 2 * a * smooth(s);
  fContact = false;
  fArc = CLEARANCE * Math.sin(Math.PI * s);
}

const angleOf = f => Math.asin(Math.max(-0.9, Math.min(0.9, f / LEG)));

// Fill out from the two feet's offsets and how far each is picked up. The hip drops as the legs spread, as far as cap; a
// leg too long for the height of the hip is drawn up, so no foot is ever under the ground.
function solve(out, fL, fR, arcL, arcR, cap) {
  const tL = angleOf(fL), tR = angleOf(fR), cL = Math.cos(tL), cR = Math.cos(tR);
  out.legL = tL; out.legR = tR;
  out.bob = Math.max(LEG * (Math.min(cL, cR) - 1), -cap);
  const yL = LEG * (1 - cL) + out.bob, yR = LEG * (1 - cR) + out.bob;
  out.liftL = arcL + Math.max(0, -yL); out.liftR = arcR + Math.max(0, -yR);
  out.footFL = LEG * Math.sin(tL); out.footFR = LEG * Math.sin(tR);
  out.footYL = yL + out.liftL; out.footYR = yR + out.liftR;
  out.arcL = arcL; out.arcR = arcR; out.cap = cap;
}

// The cycle pose. stride 0 is the standing pose. No allocation. `from`, when given, is what beginWalk returned.
export function limbPose(out, phase, stride, from = null) {
  stride = Math.max(stride, 0);
  const duty = dutyOf(stride);
  const uL = phase - Math.floor(phase), uR = (phase + 0.5) - Math.floor(phase + 0.5);
  footAt(uL, stride, duty); let fL = fF, aL = stride > 0 ? fArc : 0; out.plantedL = fContact || stride === 0;
  footAt(uR, stride, duty); let fR = fF, aR = stride > 0 ? fArc : 0; out.plantedR = fContact || stride === 0;
  let arm = ARM_RATIO * angleOf(duty * stride) * Math.sin(2 * Math.PI * (uL - 0.25)), cap = capFor(duty);
  out.armL = arm; out.armR = -arm;
  if (from) {
    // most of the way is made early, while the body is still slow; the foot is picked up at once, so it does not brush
    // the ground
    const p = clamp01((phase - from.phase) / EASE), w = p * (2 - p), up = Math.sqrt(p);
    if (from.leadL) { fR = mix(from.f, fR, w); aR = mix(from.arc, aR, up); aL += from.leadArc * (1 - w); }
    else { fL = mix(from.f, fL, w); aL = mix(from.arc, aL, up); aR += from.leadArc * (1 - w); }
    out.armL = mix(from.armL, out.armL, w); out.armR = mix(from.armR, out.armR, w);
    cap = mix(from.cap, cap, w);
  }
  solve(out, fL, fR, aL, aR, cap);
  return out;
}

const scratch = {};

// Set off from the pose of `state` (standing, or part way through a settle) with a first step of `stride` metres. The foot
// further forward is the planted one: the phase returned is the one that has it exactly where it is. The stride grows if
// that foot is further out than such a step reaches. Returns { phase, step, from }; called once per start.
export function beginWalk(state, stride) {
  const p = poseFromState(scratch, state), leadL = p.footFL >= p.footFR, f = leadL ? p.footFL : p.footFR;
  while (dutyOf(stride) * stride < f && stride < GAIT.STRIDE_RUN) stride = Math.min(stride + 0.02, GAIT.STRIDE_RUN);
  const phase = (leadL ? 0.25 : 0.75) - f / (2 * stride);
  return {
    phase, step: stride,
    from: {
      phase, leadL, f: leadL ? p.footFR : p.footFL, arc: leadL ? p.arcR : p.arcL, leadArc: leadL ? p.arcL : p.arcR,
      armL: p.armL, armR: p.armR, cap: p.cap,
    },
  };
}

// True once the walk has left the pose it set off from behind.
export const walkEased = (from, phase) => phase - from.phase >= EASE;

// Start settling from the pose of `state`: a plain object holding where everything is, to be played back by settlePose.
// Called once per stop.
export function beginSettle(state) {
  const p = poseFromState(scratch, state), airL = !p.plantedL, airR = !p.plantedR;
  const movesL = airL || Math.abs(p.footFL) > HOME, movesR = airR || Math.abs(p.footFR) > HOME;
  // the foot in the air comes down first, otherwise the one further from the hip; two feet in the air come down together
  const firstL = airL !== airR ? airL : Math.abs(p.footFL) >= Math.abs(p.footFR), both = airL && airR;
  const startL = firstL || both || !movesR ? 0 : SETTLE_MOVE, startR = !firstL || both || !movesL ? 0 : SETTLE_MOVE;
  return {
    fL: movesL ? p.footFL : 0, fR: movesR ? p.footFR : 0, arcL: p.arcL, arcR: p.arcR, movesL, movesR, startL, startR,
    armL: p.armL, armR: p.armR, cap: p.cap,
    total: Math.max(movesL ? startL + SETTLE_MOVE : 0, movesR ? startR + SETTLE_MOVE : 0),
  };
}

// One foot of a settle, p of the way through its move: sets fF, fArc and fContact.
function settleFoot(f, arc, moves, start, t) {
  const p = moves ? clamp01((t - start) / SETTLE_MOVE) : 0;
  fF = f * (1 - smooth(p));
  fArc = arc * (1 - p) + SETTLE_CLEARANCE * Math.sin(Math.PI * p);
  fContact = !moves || p >= 1 || (p <= 0 && arc === 0);
}

// The settling pose t seconds in. Feet that move are lifted and set down in turn; the others stay put. No allocation.
export function settlePose(out, S, t) {
  settleFoot(S.fL, S.arcL, S.movesL, S.startL, t); const fL = fF, aL = fArc; out.plantedL = fContact;
  settleFoot(S.fR, S.arcR, S.movesR, S.startR, t); const fR = fF, aR = fArc; out.plantedR = fContact;
  solve(out, fL, fR, aL, aR, S.cap);
  const rest = 1 - (S.total > 0 ? clamp01(t / S.total) : 1);
  out.armL = S.armL * rest; out.armR = S.armR * rest;
  return out;
}

// The pose for a player state { phase, step, settle, settleT, from }.
export function poseFromState(out, state) {
  if (state.settle) return settlePose(out, state.settle, state.settleT || 0);
  return limbPose(out, state.phase, state.step || 0, state.from);
}
