// war-memorial-frame.js: what the memorial's model and its carvings share.

export const COURT = 9.4; // the Memorial Court, in world metres: three steps above the ground at the road end
export const UP = [0, 1, 0];
// A point [a, b] of the plan at height h, as a mesh in the frame of shared.js wants it: u is a and d is -b.
export const at = ([a, b], h) => [a, h, -b];
// A direction [a, b] in the plan, and up, the same way.
export const way = (a, b, up = 0) => { const l = Math.hypot(a, b, up) || 1; return [a / l, up / l, -b / l]; };
