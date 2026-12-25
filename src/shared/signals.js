// signals.js: the lights of a signal crossing, worked out from the time alone, so nothing is kept between steps. Pure:
// no DOM, no three.js.
//
// A crossing is an entry of traffic.json's j with g (each arm's group), l (whether each group has a left lane), x (the
// way of group 0's road, degrees from +x) and w (the longest crosswalk walked with each group, dm).
// approaches: one an arm, in the order of its a: { axis, rank, left, width, speed }. rank: the larger, the bigger the
// road (the graph's class numbers run the other way); width: of the road, m; speed: m/s. axis and left are not read
// here: g and l say the same, settled by the bake.
//
// The cycle is group 0's turn and then group 1's: a green arrow for the lefts where the group has a left lane, then
// green, each with its yellow and all red after it. A group with no arm keeps its turn, for the walkers who cross the
// other road. The caller shifts t, so that crossings do not change together.

const MAIN = 25, SIDE = 18, EVEN = 22; // s of green: the bigger road, the other, and both of equal ones
const ARROW = 10, ALL_RED = 2;
const WALK = 7, PACE = 1.07;           // s of walk at least, and the m/s a walker is given to get over
const ROAD = 7;                        // m: the least a walker is taken to have to cross

export const CROSSWALK = 25;           // m: a crosswalk whose middle is this near a node of a crossing is one of its own

const turnsLeft = (word) => word === 'left' || word === 'sharp_left';

// Whether an arm with the turn lanes `turns` (graph.u's text, or undefined) is shown an arrow, and so may go left on
// one: its leftmost lane may turn left, or does not say.
export function arrowFor(turns) {
  const first = turns?.split('|')[0];
  return !first || first === 'none' || first.split(';').some(turnsLeft);
}

// The group a crosswalk is walked with: the one whose road runs nearer its way (dx, dz).
export function walkGroup(crossing, dx, dz) {
  const x = (crossing.x * Math.PI) / 180;
  return Math.abs(dx * Math.cos(x) + dz * Math.sin(x)) >= Math.SQRT1_2 * Math.sqrt(dx * dx + dz * dz) ? 0 : 1;
}

// -> { cycle, from (when group 1's turn starts), turns: [turn, turn] }; a turn's times are s into the cycle, and it has
// no arrow where arrow === green.
export function signalPlan(crossing, approaches) {
  const rank = [-Infinity, -Infinity], width = [0, 0], speed = [0, 0];
  for (let i = 0; i < approaches.length; i++) {
    const g = crossing.g[i], a = approaches[i];
    rank[g] = Math.max(rank[g], a.rank);
    width[g] = Math.max(width[g], a.width);
    speed[g] = Math.max(speed[g], a.speed);
  }
  let t = 0;
  const turns = [0, 1].map((g) => {
    const yellow = Math.min(Math.max(1 + speed[g] / 6.1, 3), 5);
    // walkers who go with this green cross the other group's road: two carriageways and a median are longer than one
    const clear = Math.max(ROAD, width[1 - g], (crossing.w?.[g] ?? 0) / 10) / PACE;
    const base = rank[0] === rank[1] ? EVEN : rank[g] > rank[1 - g] ? MAIN : SIDE;
    const arrow = t, green = crossing.l[g] ? arrow + ARROW + yellow + ALL_RED : arrow;
    const amber = green + Math.max(base, WALK + clear);
    t = amber + yellow + ALL_RED;
    return { arrow, green, amber, red: amber + yellow, flash: amber - clear, yellow };
  });
  return { cycle: t, from: turns[1].arrow, turns };
}

// shift: the plan of a crossing that goes by another's clock
const into = (plan, t) => (((t + (plan.shift ?? 0)) % plan.cycle) + plan.cycle) % plan.cycle;

// move: 'left' | 'through' | 'right' -> 'green' | 'yellow' | 'red' | 'arrow'
export function lightAt(plan, t, group, move) {
  const turn = plan.turns[group], u = into(plan, t);
  if (u >= turn.green) return u < turn.amber ? 'green' : u < turn.red ? 'yellow' : 'red';
  if (u < turn.arrow || move !== 'left') return 'red';
  return u < turn.arrow + ARROW ? 'arrow' : u < turn.arrow + ARROW + turn.yellow ? 'yellow' : 'red';
}

// For walkers going the way of the group's green: 'walk', then 'flash' (no new starts) for as long as it takes to get
// over before the green ends, else 'wait'.
export function walkAt(plan, t, group) {
  const turn = plan.turns[group], u = into(plan, t);
  return u < turn.green || u >= turn.amber ? 'wait' : u < turn.flash ? 'walk' : 'flash';
}
