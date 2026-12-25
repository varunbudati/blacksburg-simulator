// tree-shapes.js (Realistic): the geometry of one tree, 1 m tall, for each of five shapes at three levels of detail.
// A tree is a trunk and limbs of thin tubes, and cards: squares that carry a picture of a spray of leaves, or of a bough
// of needles (leaves.webp). The cards hang in clumps round the ends of the limbs, so that there is sky between them.
// The three levels of a shape share the clumps, or the boughs, so that the outline stays as the player comes nearer.
// Pure, and the same every time: all the unevenness comes from seeds.
import { LEAF } from './layout.js';

// What a tree is made of at each level: [smooth, detailed].
const CARDS = [[132, 264], [40, 80], [15, 26]];
const CARD_SIZE = [[0.133, 0.095], [0.236, 0.169], [0.403, 0.288]];   // the side of a leaf card, of the tree's height
const TRUNK_SIDES = [[6, 8], [5, 5], [4, 4]];

// Broadleaf: round, a narrow oval, and a wide one high on its trunk. `base` is where the crown begins, `rx` how far out
// it reaches. Conifers: a full one like a spruce, and a high, open one like a white pine.
const BROAD = [
  { base: 0.18, rx: 0.31, lumps: 10, cell: LEAF.round, seed: 11 },
  { base: 0.15, rx: 0.25, lumps: 10, fat: 1.14, cell: LEAF.pointed, seed: 23 },
  { base: 0.22, rx: 0.31, lumps: 11, cell: LEAF.pointed, seed: 37 },
];
const PINE = [
  { base: 0.14, rx: 0.30, tiers: 12, per: 6, taper: 0.85, rise: -0.34, seed: 71 },
  { base: 0.30, rx: 0.30, tiers: 9, per: 5, taper: 0.55, rise: -0.1, seed: 83 },
];
// A picture reaches this far from the middle of its card to each side, as a share of the half width: the outline of a
// crown is measured there, not at the card's empty corners.
export const SEEN = 0.85;

function rolls(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

class Mesh {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.tint = []; this.ao = []; this.index = []; }
  vertex(p, n, u, v, tint, ao) {
    this.pos.push(...p); this.nor.push(...n); this.uv.push(u, v); this.tint.push(tint); this.ao.push(ao);
    return this.tint.length - 1;
  }

  // A card with its middle at c and half axes a (the picture's u) and b (its v, downwards). shade(p) gives a corner's
  // normal and darkness: they come from where the corner is in the crown, not from how the card is tipped, which is what
  // lets a crown of flat cards read as one round mass.
  card(c, a, b, cell, shade) {
    const u = (cell % 2) / 2, v = Math.floor(cell / 2) / 2, i = [];
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = add(add(c, a, s), b, t), [n, ao] = shade(p);
      i.push(this.vertex(p, n, u + (s + 1) / 4, v + (t + 1) / 4, 1, ao));
    }
    this.index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  // A tapering tube along a path. The bark cell cannot repeat, so it runs forth and back: round the tube once each way,
  // and up one piece and down the next.
  tube(path, radii, sides, ao) {
    const base = this.tint.length, u0 = (LEAF.bark % 2) / 2, v0 = Math.floor(LEAF.bark / 2) / 2;
    path.forEach((p, k) => {
      const d = unit(add(path[Math.min(k + 1, path.length - 1)], path[Math.max(k - 1, 0)], -1));
      const side = unit(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), other = cross(d, side);
      for (let s = 0; s <= sides; s++) {
        const turn = s / sides * Math.PI * 2;
        const n = add([side[0] * Math.cos(turn), side[1] * Math.cos(turn), side[2] * Math.cos(turn)], other, Math.sin(turn));
        // forth on one face and back on the next, or a face would show one column of the picture drawn out sideways
        this.vertex(add(p, n, radii[k]), n, u0 + 0.05 + (s % 2) * 0.17, v0 + 0.05 + (k % 2) * 0.4, 0, ao(p[1]));
      }
    });
    for (let k = 0; k + 1 < path.length; k++) {
      for (let s = 0; s < sides; s++) {
        const a = base + k * (sides + 1) + s, b = a + sides + 1;
        this.index.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }

  // The finished arrays, stretched so that what is seen of the cards reaches exactly 1 m up and `rx` out.
  arrays(rx) {
    let top = 0, out = 0;
    for (let i = 0; i < this.tint.length;) {
      if (!this.tint[i]) { i++; continue; }
      const at = k => [this.pos[3 * (i + k)], this.pos[3 * (i + k) + 1], this.pos[3 * (i + k) + 2]];
      const c = mix(at(0), at(2), 0.5);
      for (let k = 0; k < 4; k++) {
        const p = mix(c, mix(at(k), at((k + 1) % 4), 0.5), SEEN);
        top = Math.max(top, p[1]);
        out = Math.max(out, Math.hypot(p[0], p[2]));
      }
      i += 4;
    }
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] *= rx / out; this.pos[i + 1] /= top; this.pos[i + 2] *= rx / out;
    }
    return {
      position: new Float32Array(this.pos), normal: new Float32Array(this.nor), uv: new Float32Array(this.uv),
      tint: new Float32Array(this.tint), ao: new Float32Array(this.ao), index: Uint16Array.from(this.index),
    };
  }
}

// -- broadleaf --------------------------------------------------------------------------------------------------------

// The clumps of a crown: uneven balls of leaves that stand out from the trunk at different heights, one at the top.
function clumps({ base, rx, lumps, fat = 1, seed }) {
  const r = rolls(seed), cy = (base + 1) / 2, ry = (1 - base) / 2;
  const list = [];
  for (let k = 0; k < lumps - 1; k++) {
    const a = k * 2.399 + r() * 0.8, t = -0.78 + 1.45 * (k + 0.5) / (lumps - 1) + (r() - 0.5) * 0.25;
    const far = Math.sqrt(Math.max(0, 1 - 0.75 * t * t)) * (0.54 + r() * 0.22);
    list.push({ c: [Math.cos(a) * rx * far, cy + ry * t * 0.8, Math.sin(a) * rx * far], r: rx * (0.34 + r() * 0.2) * fat });
  }
  list.push({ c: [(r() - 0.5) * 0.05, cy + ry * 0.66, (r() - 0.5) * 0.05], r: rx * 0.44 * fat });
  return { list, cy, ry };
}

// `total` shared out by the size of each clump, at least one each.
function shares(list, total) {
  const sum = list.reduce((s, l) => s + l.r * l.r, 0), spare = total - list.length;
  let at = 0, given = 0;
  return list.map(l => {
    at += l.r * l.r / sum * spare;
    const n = Math.round(at) - given;
    given += n;
    return n + 1;
  });
}

function broadleaf(shape, level, detail) {
  const kind = BROAD[shape], { base, rx } = kind, { list, cy, ry } = clumps(kind);
  const m = new Mesh(), r = rolls(kind.seed * 31 + level * 7 + detail);
  const size = CARD_SIZE[level][detail], counts = shares(list, CARDS[level][detail]);
  list.forEach((lump, li) => {
    const n = counts[li], spin = r() * 6.283;
    for (let k = 0; k < n; k++) {
      // spread evenly over the clump's ball, so that no side of it is bare
      const dy = 1 - 2 * (k + 0.5) / n, flat = Math.sqrt(1 - dy * dy), a = spin + k * 2.399;
      const d = [Math.cos(a) * flat, dy, Math.sin(a) * flat];
      // every fifth card is deep inside and dark: it hides the limbs and the sky straight through
      const core = k % 5 === 4;
      const s = size * (core ? 1.1 : 0.8 + r() * 0.4);
      // a few cards stray well out of their clump, or each would be a ball with a clean edge
      const stray = k % 7 === 3 ? 1.22 : 0.65 + 0.45 * r();
      const reach = core ? lump.r * 0.2 : Math.max(0, lump.r - 0.34 * s) * stray;
      const c = add(core ? mix(lump.c, [0, lump.c[1], 0], 0.35) : lump.c, [d[0] * 1.08, d[1] * 0.74, d[2] * 1.08], reach);
      const face = unit(add(unit(add(d, unit([c[0], (c[1] - cy) * rx / ry, c[2]]), 0.5)), [r() - 0.5, r() - 0.3, r() - 0.5], 1.5));
      const flatSide = unit(cross(Math.abs(face[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], face)), upSide = cross(face, flatSide);
      const turn = r() * 6.283, h = s / 2;
      const ax = add([flatSide[0] * Math.cos(turn) * h, flatSide[1] * Math.cos(turn) * h, flatSide[2] * Math.cos(turn) * h], upSide, Math.sin(turn) * h);
      const bx = add([upSide[0] * Math.cos(turn) * h, upSide[1] * Math.cos(turn) * h, upSide[2] * Math.cos(turn) * h], flatSide, -Math.sin(turn) * h);
      const tone = (core ? 0.55 : 1) * (0.86 + r() * 0.3);
      m.card(c, ax, bx, kind.cell, p => {
        const e = [p[0] / rx, (p[1] - cy) / ry, p[2] / rx], depth = Math.hypot(...e), out = unit(e);
        const own = unit(add(p, lump.c, -1));
        const normal = unit([out[0] * 0.6 + own[0] * 0.6, out[1] * 0.6 + own[1] * 0.6 + 0.25, out[2] * 0.6 + own[2] * 0.6]);
        // dark deep in the crown and under each clump, light on the outside and on top
        return [normal, clamp(0.02 + 0.72 * Math.min(depth, 1.1) + 0.18 * out[1] + 0.22 * own[1], 0.14, 1) * tone];
      });
    }
  });

  // -- wood: the trunk forks where the crown begins; a leader goes on up and a limb goes into each clump
  const bend = rolls(kind.seed + 5);
  const lean = () => (bend() - 0.5) * 0.035;
  const forkY = base * 0.98, topY = cy + ry * 0.3, fat = 0.015;
  const trunk = [[0, -0.02, 0], [lean() * 0.3, 0.035, lean() * 0.3], [lean(), forkY, lean()], [lean(), (forkY + topY) / 2, lean()], [lean(), topY, lean()]];
  const radii = [fat * 1.55, fat, fat * 0.78, fat * 0.45, fat * 0.14];
  const shade = y => y < base ? clamp(0.7 + y * 4, 0.7, 1) : 0.65;
  const on = y => {
    for (let i = 1; i < trunk.length; i++) if (y <= trunk[i][1]) return mix(trunk[i - 1], trunk[i], (y - trunk[i - 1][1]) / (trunk[i][1] - trunk[i - 1][1]));
    return trunk[trunk.length - 1];
  };
  const keep = level === 0 ? (detail ? [0, 1, 2, 3, 4] : [0, 1, 2, 4]) : level === 1 ? [0, 2, 4] : [0, 3];
  m.tube(keep.map(i => trunk[i]), keep.map(i => radii[i]), TRUNK_SIDES[level][detail], shade);
  if (level === 2) return m.arrays(rx);
  // the clumps below the top one, those furthest out first: the ones a limb shows in
  const limbed = list.slice(0, -1).sort((a, b) => Math.hypot(b.c[0], b.c[2]) - Math.hypot(a.c[0], a.c[2])).slice(0, level === 0 ? 10 : 6);
  for (const lump of limbed) {
    const from = on(clamp(lump.c[1] - 0.1 - bend() * 0.12, forkY * 0.86, topY - 0.03));
    const end = mix(lump.c, [0, lump.c[1], 0], 0.16);
    // out first, then up
    const mid = [from[0] + (end[0] - from[0]) * 0.54 + lean(), from[1] + (end[1] - from[1]) * 0.46 + lean(), from[2] + (end[2] - from[2]) * 0.54 + lean()];
    if (level === 0) {
      m.tube([from, mid, end], [fat * 0.46, fat * 0.3, fat * 0.08], detail ? 4 : 3, shade);
      for (let t = 0; detail && t < 2; t++) {
        const tip = add(lump.c, unit([bend() - 0.5, bend() - 0.2, bend() - 0.5]), lump.r * 0.55);
        m.tube([mid, tip], [fat * 0.2, fat * 0.05], 3, shade);
      }
    } else {
      m.tube([from, end], [fat * 0.44, fat * 0.12], 3, shade);
    }
  }
  return m.arrays(rx);
}

// -- conifers ---------------------------------------------------------------------------------------------------------

// Every bough of the tree: where it leaves the trunk, which way it points and how long it is.
function boughs({ base, rx, tiers, per, taper, rise, seed }) {
  const r = rolls(seed), list = [];
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = base + (0.9 - base) * f + (r() - 0.5) * 0.03;
    const reach = rx * Math.pow(1 - f, taper) * 0.93 + 0.055;
    for (let k = 0; k < per; k++) {
      const a = (k + r() * 0.7) / per * 6.283 + t * 2.4, len = reach * (0.72 + r() * 0.42);
      const dir = unit([Math.cos(a), rise + f * 0.45 + (r() - 0.5) * 0.2, Math.sin(a)]);
      list.push({ root: [0, y + (r() - 0.5) * 0.045 + 0.02, 0], dir, len, f, roll: r(), tone: 0.86 + r() * 0.28 });
    }
  }
  return list;
}

function conifer(shape, level, detail) {
  const kind = PINE[shape - 3], all = boughs(kind), m = new Mesh();
  // The near level draws every bough with several cards; the others draw fewer boughs, each card broader for those left
  // out. Far off, and already at the middle level with Smooth's few cards, a card along its bough would be a thin blade
  // from most sides: there the cards hang from the boughs and face outwards.
  const hang = level === 2 || (level === 1 && !detail);
  const each = hang ? 1 : [4, 2][level], crown = level === 2 ? 2 : 3;
  const used = Math.min(all.length, Math.floor((CARDS[level][detail] - crown) / each));
  const broad = clamp(Math.sqrt(all.length / used) * (level === 2 ? 1.4 : level === 1 ? 1.15 : 1), 1, 2.5);
  const shade = tone => p => {
    const out = Math.hypot(p[0], p[2]), up = (p[1] - kind.base) / (1 - kind.base);
    const room = kind.rx * Math.pow(clamp(1 - up, 0, 1), kind.taper) + 0.05;
    const normal = unit([p[0] / (out + 0.02), 0.75, p[2] / (out + 0.02)]);
    return [normal, clamp(0.18 + 0.75 * out / room + 0.15 * up, 0.16, 1) * tone];
  };
  for (let j = 0; j < used; j++) {
    const b = all[Math.floor((j + 0.5) * all.length / used)];
    const flat = unit(cross([0, 1, 0], b.dir)), up = cross(b.dir, flat);
    // cards along the bough, rolled about it: a flat one would vanish when seen from the side
    const along = (from, to, wide, roll, tone) => {
      const len = b.len * (to - from);
      const half = [flat[0] * Math.cos(roll) + up[0] * Math.sin(roll), flat[1] * Math.cos(roll) + up[1] * Math.sin(roll), flat[2] * Math.cos(roll) + up[2] * Math.sin(roll)];
      const c = add(b.root, b.dir, b.len * (from + to) / 2);
      const w = b.len * wide * broad / 2;
      m.card(c, [b.dir[0] * len / 2, b.dir[1] * len / 2, b.dir[2] * len / 2], [half[0] * w, half[1] * w, half[2] * w], LEAF.conifer, shade(b.tone * tone));
    };
    if (hang) {
      // one card a bough, turned a little to either side in turn
      const turn = (j % 2 ? 0.55 : -0.55) + (b.roll - 0.5) * 0.5, out = Math.atan2(b.dir[2], b.dir[0]) + turn;
      const face = unit([Math.cos(out), 0.55, Math.sin(out)]);
      const downward = unit(add([0, -1, 0], face, face[1])), across = cross(face, downward);
      // the short boughs near the top still need a card big enough to close up with the next
      const h = Math.max(b.len * 0.5 * clamp(broad, 1, 1.6), level === 2 ? 0.095 : 0.06), w = h * (level === 2 && !detail ? 1.05 : 0.85);
      m.card(add(b.root, b.dir, b.len * 0.55), [downward[0] * h, downward[1] * h, downward[2] * h],
        [across[0] * w, across[1] * w, across[2] * w], LEAF.conifer, shade(b.tone * 0.96));
      continue;
    }
    const tip = level === 0 ? 1.04 : 1.1;
    along(-0.02, tip, 0.78, (b.roll - 0.5) * 0.7, 1);
    along(0.08, tip * 0.96, 0.62, 0.9 + b.roll * 0.5, 0.88);
    if (level === 0) {
      along(0.02, tip * 0.82, 0.6, -0.9 - b.roll * 0.5, 0.8);
      along(0.5, 1.1, 0.46, (b.roll - 0.5) * 2, 1.12);
    }
  }
  // the leading shoot: upright cards that cross at the top
  for (let k = 0; k < crown; k++) {
    const a = k / crown * Math.PI + 0.3, w = 0.075 * (level === 2 ? 1.4 : 1);
    m.card([0, 0.91, 0], [0, 0.11, 0], [Math.cos(a) * w, 0, Math.sin(a) * w], LEAF.conifer, shade(1));
  }

  const dim = y => y < kind.base ? 1 : 0.5;
  const trunk = [[0, -0.02, 0], [0, 0.04, 0], [0, 0.5, 0], [0, 0.96, 0]], kept = [[0, 1, 2, 3], [0, 2, 3], [0, 3]][level];
  m.tube(kept.map(i => trunk[i]), kept.map(i => [0.02, 0.015, 0.008, 0.0015][i]), TRUNK_SIDES[level][detail], dim);
  if (level === 0) {
    for (let i = 0; i < all.length; i += detail ? 3 : 6) {
      const b = all[i];
      m.tube([b.root, add(b.root, b.dir, b.len * 0.5)], [0.0055, 0.0015], 3, dim);
    }
  }
  return m.arrays(kind.rx);
}

// shape 0..2 broadleaf, 3 and 4 conifer; level 0 near .. 2 far; detail 0 for the Smooth profile, with half the cards,
// each larger. tint is 1 on leaves and 0 on bark, ao how much of the light reaches a point of the crown.
export function treeShape(shape, level, detail = 1) {
  return shape < 3 ? broadleaf(shape, level, detail) : conifer(shape, level, detail);
}
