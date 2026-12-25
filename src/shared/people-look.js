// people-look.js: what the crowd, the figure and the shader agree on about a walker. Pure: no DOM, no three.js.
//
// The figure is 1 high, its feet at y 0, and it faces -z, as the avatar does: its left is -x. A walker's yaw is the view's
// (move.js): 0 faces -z (north) and grows clockwise seen from above, so forward is (sin yaw, -cos yaw).
//
// Angles are radians about the x axis, all in one sense: a positive angle swings what hangs below its joint forward (-z),
// as the avatar's shader does it: y' = y cos a - z sin a, z' = z cos a + y sin a, about the joint.

export const STATE = { walk: 0, wait: 1, stand: 2, cross: 3, back: 4 }; // crowd.state

// A walker's six bytes, crowd.look[6 * i + k]:
//   [0] skin 0..7   [1] hair colour 0..5   [2] head (HEAD)   [3] top colour 0..7   [4] trousers 0..2 (jeans, dark, joggers)
//   [5] bits: BITS.backpack, BITS.boots, and look[5] >> 2 is the top's cut (CUT)
export const LOOK = { skin: 8, hair: 6, head: 7, top: 8, trousers: 3, cut: 3 }; // how many of each
export const HEAD = { short: 0, bob: 1, long: 2, tied: 3, cap: 4, beanie: 5, hood: 6 };
export const CUT = { hoodie: 0, jacket: 1, sweater: 2 };
export const BITS = { backpack: 1, boots: 2 };

// The figure's vertex attributes (all floats). aPart: what moves the vertex.
export const PART = {
  body: 0, head: 1, thighL: 2, shinL: 3, footL: 4, thighR: 5, shinR: 6, footR: 7, upperArmL: 8, foreArmL: 9, upperArmR: 10, foreArmR: 11,
};
// aRole: which of the walker's colours it takes.
export const ROLE = { skin: 0, hair: 1, top: 2, trousers: 3, shoes: 4, bag: 5, eyes: 6 };
// aOpt: when it is worn. 0 always; OPT.head + n for head style n (1..7); OPT.backpack; OPT.boot; OPT.cut + c (10..12).
export const OPT = { always: 0, head: 1, backpack: 8, boot: 9, cut: 10 };

// Whether a vertex with aOpt `opt` is drawn on the walker whose six bytes start at look[at]. The shader does the same.
export function worn(opt, look, at = 0) {
  if (opt === OPT.always) return true;
  if (opt === OPT.backpack) return (look[at + 5] & BITS.backpack) !== 0;
  if (opt === OPT.boot) return (look[at + 5] & BITS.boots) !== 0;
  if (opt >= OPT.cut) return opt - OPT.cut === look[at + 5] >> 2;
  return opt - OPT.head === look[at + 2];
}

// The figure's joints at rest, standing straight with its arms hanging, in shares of its height. x is out from the middle
// (negate for the left side); width scales x only. All joints lie at z 0; heelZ and toeZ are the sole's ends at y 0.
export const BODY = {
  hipX: 0.055, hipY: 0.515,          // thigh 0.245 down to
  kneeY: 0.270,                      // shank 0.246 down to
  ankleY: 0.024,
  heelZ: 0.035, toeZ: -0.115,
  shoulderX: 0.115, shoulderY: 0.815, elbowY: 0.630,
  elbow: 0.25,                       // the forearm is held this far forward of the upper arm (radians)
};
