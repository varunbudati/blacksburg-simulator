// rim.mjs: the outer edge of the detailed map, after the roads have shaped the ground. Bake only.

const STEP = 4;       // metres between the lattice's nodes
const TILE = 256, FAR = 16; // and of a tile, and between the nodes plain land is drawn from
const BANK = 1 / 1.5; // the rise from a lowered edge for each metre in
const SIDE = TILE / STEP, EVERY = FAR / STEP;
const REACH = 32;     // metres in from the edge that such a bank goes at most

// Plain land is drawn from its 16 m nodes alone, and the bake has brought the raw ground onto the lines between them
// where it meets a tile with files (easeEdges in terrain.mjs). A road that crosses there has cut or raised it again: a slit
// to see through. Brings such an edge onto its lines once more. It only lowers: ground must not come up through a
// road. `lattice` is shapeGround's; `keys` are the tiles with files.
export function meetPlain(lattice, keys) {
  const { minX, minZ, nx, nz } = lattice;
  const sides = []; // the edges beside plain land: [first node, step along it]
  for (const key of keys) {
    const [tx, tz] = key.split('_').map(Number);
    const at = ((tz * TILE - minZ) / STEP) * nx + (tx * TILE - minX) / STEP;
    for (const [dx, dz, first, along] of [[0, -1, at, 1], [1, 0, at + SIDE, nx], [0, 1, at + SIDE * nx, 1], [-1, 0, at, nx]]) {
      if (!keys.has(`${tx + dx}_${tz + dz}`)) sides.push([first, along]);
    }
  }
  const pieces = sides.flatMap(([first, along]) => Array.from({ length: SIDE / EVERY }, (_, n) => [first + n * EVERY * along, along]));
  const before = new Map(); // node -> its height, for each that is lowered
  const lower = (k, to) => {
    if (to >= lattice[k]) return;
    if (!before.has(k)) before.set(k, lattice[k]);
    lattice[k] = to;
  };
  const line = (a, along, n) => lattice[a] + ((lattice[a + EVERY * along] - lattice[a]) * n) / EVERY;

  // Both ends of a piece come down until its line lies under every node between them. Lines only sink from then on.
  for (const [a, along] of pieces) {
    let over = 0;
    for (let n = 1; n < EVERY; n++) over = Math.max(over, line(a, along, n) - lattice[a + n * along]);
    if (over < 1) continue; // the rounding to whole centimetres
    for (const k of [a, a + EVERY * along]) lower(k, lattice[k] - Math.ceil(over));
  }
  for (const [a, along] of pieces) for (let n = 1; n < EVERY; n++) if (Math.abs(line(a, along, n) - lattice[a + n * along]) >= 1) lower(a + n * along, Math.floor(line(a, along, n)));

  // behind it no wall of earth; the edges themselves keep to their lines
  const edge = new Set(sides.flatMap(([first, along]) => Array.from({ length: SIDE + 1 }, (_, n) => first + n * along)));
  const r = REACH / STEP;
  for (const k of [...before.keys()]) {
    const i0 = k % nx, j0 = Math.floor(k / nx);
    for (let j = Math.max(0, j0 - r); j <= Math.min(nz - 1, j0 + r); j++) {
      for (let i = Math.max(0, i0 - r); i <= Math.min(nx - 1, i0 + r); i++) {
        const d = Math.hypot(i - i0, j - j0) * STEP;
        if (d < REACH && !edge.has(j * nx + i)) lower(j * nx + i, Math.ceil(lattice[k] + d * BANK * 100));
      }
    }
  }
  lattice.held = edge; // on their lines now: a skirt made later may not take them off again
  return { lowered: before.size, most: Math.max(0, ...[...before].map(([k, h]) => h - lattice[k])) / 100 };
}
