import { pointInRings, ringArea } from '../../src/shared/poly.js';

const key = (x, z) => `${x},${z}`;
const reverseFlat = (f) => {
  const out = [];
  for (let i = f.length - 2; i >= 0; i -= 2) out.push(f[i], f[i + 1]);
  return out;
};

// Joins open ways that share end points into closed rings. A way is { role, pts } with pts flat [x, z, ...].
// Returns open rings (the closing point is not repeated), and how many ways could not be closed.
export function stitchRings(memberWays) {
  const outers = [];
  const inners = [];
  let dropped = 0;
  for (const role of ['outer', 'inner']) {
    const ways = memberWays.filter((w) => (w.role === 'inner') === (role === 'inner') && w.pts.length >= 4).map((w) => w.pts);
    const used = new Array(ways.length).fill(false);
    const target = role === 'outer' ? outers : inners;
    for (let s = 0; s < ways.length; s++) {
      if (used[s]) continue;
      used[s] = true;
      let chain = ways[s].slice();
      let count = 1;
      const same = (a, b) => a[a.length - 2] === b[0] && a[a.length - 1] === b[1];
      for (;;) {
        if (chain.length >= 8 && chain[0] === chain[chain.length - 2] && chain[1] === chain[chain.length - 1]) break;
        let found = -1, flip = false;
        for (let k = 0; k < ways.length && found < 0; k++) {
          if (used[k]) continue;
          if (same(chain, ways[k])) found = k;
          else if (chain[chain.length - 2] === ways[k][ways[k].length - 2] && chain[chain.length - 1] === ways[k][ways[k].length - 1]) { found = k; flip = true; }
        }
        if (found < 0) break;
        used[found] = true;
        count++;
        const next = flip ? reverseFlat(ways[found]) : ways[found];
        chain = chain.concat(next.slice(2));
      }
      if (chain.length >= 8 && chain[0] === chain[chain.length - 2] && chain[1] === chain[chain.length - 1]) {
        target.push(chain.slice(0, chain.length - 2));
      } else dropped += count;
    }
  }
  return { outers, inners, dropped };
}

// One group per outer ring: [outer, ...holes]. Each inner goes to the smallest outer that contains it.
export function assignHoles(outers, inners) {
  const groups = outers.map((o) => [o]);
  const areas = outers.map((o) => Math.abs(ringArea(o)));
  for (const inner of inners) {
    let best = -1;
    for (let i = 0; i < outers.length; i++) {
      if (pointInRings([outers[i]], inner[0], inner[1]) && (best < 0 || areas[i] < areas[best])) best = i;
    }
    if (best >= 0) groups[best].push(inner);
  }
  return groups;
}
