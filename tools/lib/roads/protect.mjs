// protect.mjs: the ground the bake never moves and adds no tree on. Apart from the road build, so that the data check
// can use it without three.js. Bake and check only.
import memorial, { toLocal, toWorld as memorialAt } from '../../../src/landmarks/war-memorial.js';

export const PROTECT = { burruss: 10, memorial: 4 }; // metres round each that the ground never moves

// The ground that never moves: round Burruss Hall's outline, and under the War Memorial's layout.
export function protectOf(burruss = []) {
  const rings = memorial.collision({ heightAt: () => 0 }).map((r) => r.ring ?? r);
  const local = rings.flatMap((ring) => { const out = []; for (let i = 0; i < ring.length; i += 2) out.push(toLocal(ring[i], ring[i + 1])); return out; });
  const span = (k) => [Math.min(...local.map((p) => p[k])), Math.max(...local.map((p) => p[k]))];
  const [a0, a1] = span(0), [b0, b1] = span(1);
  return [
    ...burruss.map((ring) => ({ ring, pad: PROTECT.burruss })),
    { ring: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].flatMap(([a, b]) => memorialAt(a, b)), pad: PROTECT.memorial },
  ];
}
