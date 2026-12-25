// still-walkers.js: a crowd of people who stand where they are put, asked as the real one is (crowd.js). Not a test file.
import { createCrowd } from '../../src/shared/crowd.js';

// at: [[x, z, y], ...]; y is 0 where it is left out
export function stillWalkers(at, y = 0) {
  const crowd = createCrowd({ nodes: [], edges: [], at: () => [], near: (x, z, r, out) => out }, { cap: Math.max(at.length, 1), seed: 1, fill: false });
  at.forEach(([x, z, h = y], i) => { crowd.x[i] = x; crowd.y[i] = h; crowd.z[i] = z; });
  crowd.count = at.length;
  return crowd;
}
