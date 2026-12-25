// crossings.js: whether the walkers at a signalled crosswalk may set off, worked out from the time alone, as the lamps
// are. Pure: no DOM, no three.js, and nothing is allocated when asked.
import { CROSSWALK, walkAt, walkGroup } from './signals.js';

export const STAGGER = 7; // s: crossing j is this much times j further in its cycle, for cars, lamps and walkers
const NEAR = 0.2;         // m: a crosswalk this near one of c is that one

// createCrossings(traffic, plans, nodeAt) -> crossings. traffic: traffic.json; plans[j]: signalPlan of traffic.j[j], the
// same the lamps and the cars are shown; nodeAt(node) -> [x, z] of a road graph node.
//
// crossings.signal(midX, midZ, dirX, dirZ, t) -> 'walk' | 'wait' | 'shut' | null: the middle of a crosswalk of the walk
// graph and its way from end to end, at simulated time t. null: no lights there. 'shut': no light is ever right for it.
// A crossing's c lists the crosswalks the bake found would be walked across a road on green: [middle x, z (dm), the group
// to walk with instead, or -1 for none].
export function createCrossings(traffic, plans, nodeAt) {
  const lit = [];
  traffic.j.forEach((j, i) => {
    if (j.g && plans[i]) lit.push({ j, i, plan: plans[i], at: Float64Array.from(j.n.flatMap((n) => nodeAt(n))) });
  });
  return {
    signal(midX, midZ, dirX, dirZ, t) {
      let best = CROSSWALK * CROSSWALK, found = null;
      for (let k = 0; k < lit.length; k++) {
        const at = lit[k].at;
        for (let i = 0; i < at.length; i += 2) {
          const d = (at[i] - midX) * (at[i] - midX) + (at[i + 1] - midZ) * (at[i + 1] - midZ);
          if (d <= best) { best = d; found = lit[k]; }
        }
      }
      if (!found) return null;
      let group = -2;
      const own = found.j.c;
      for (let k = 0; own && k < own.length; k++) if (Math.abs(own[k][0] / 10 - midX) < NEAR && Math.abs(own[k][1] / 10 - midZ) < NEAR) group = own[k][2];
      if (group === -1) return 'shut';
      return walkAt(found.plan, t + STAGGER * found.i, group < 0 ? walkGroup(found.j, dirX, dirZ) : group) === 'walk' ? 'walk' : 'wait';
    },
  };
}
