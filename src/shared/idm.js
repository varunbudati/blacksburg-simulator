// idm.js: the one car-following rule. Pure: no DOM, no three.js.
// Metres, seconds. T: time headway; s0: gap at rest; amax, b: comfortable speeding up and braking, m/s2;
// floor: the hardest braking the rule asks for.
export const IDM = { T: 1.4, s0: 2, amax: 1.5, b: 2.0, floor: -8 };

// -> acceleration along the path in m/s2, negative is braking, never below p.floor.
// v: own speed, m/s; v0: wanted speed, m/s, over 0; gap: front to the thing ahead, m (Infinity on a free road);
// vLead: its speed along the same path, m/s (0 for a line or anything standing); p: numbers shaped like IDM.
export function accel(v, v0, gap, vLead, p) {
  // nothing left, or past it: the rule's own term would grow weak again further past
  if (gap <= 0) return p.floor;
  const want = p.s0 + Math.max(0, v * p.T + (v * (v - vLead)) / (2 * Math.sqrt(p.amax * p.b)));
  const near = gap === Infinity ? 0 : want / gap;
  return Math.max(p.floor, p.amax * (1 - (v / v0) ** 4 - near * near));
}
