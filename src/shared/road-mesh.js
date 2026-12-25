// road-mesh.js: the triangles of a tile's decoded roads. Every shape comes from the readers of road.js, so what is drawn
// is what is walked on, to 2 cm in height and 4 cm sideways: a cross-section that adds less than that is left out. No
// paint is geometry: each vertex says where on the road it is, and the shader paints lines, bars, arrows, kerb stones
// and the concrete lip behind a walk from that. Where a street changes width or lanes, the numbers the paint is laid
// out from are bent (an edge's `ease`), so that the lines run on and shift instead of jumping. Pure: no DOM, no three.js.
//
// Per vertex: paint = (metres right of the centre line, s, nominal half width, role); info = (flags, lanes forward * 8 +
// lanes back, s of a mark, kind + 8 * arg + 32768 * (side + 1) of that mark, or 0). The flags carry NO_EDGE where a
// road joins. A carriageway's role has up to 0.4 more where it nears a junction that cuts it: the wear fades there.
// The nominal half width is 0 on a junction and below 0 on a walk: there is no paint there, and concrete on a walk has
// its own colour. -2 is a walk, or its grass strip, along a road: the first number is then the metres from the road's
// edge, and the first KERB.top of them are the kerb stone. On a skirt the first number is 0 at the edge and 1 at the
// foot; behind a walk the third is -10 less the skirt's width, and its first LIP metres are concrete.
//
// The ground mesh's triangles come in two parts. The first `far` indices are what is seen from a distance:
// carriageways, junctions, walks and their paving, and skirts that drop more than DROP_FAR. The rest are kerb faces,
// low skirts and grass strips, which a tile away are under a pixel.
import { TILE_SIZE } from './tilegrid.js';
import { CLASSES, FLAG, KERB, MARK, WALK_FLAG, sample, offsetPoint, sectionsOf, edgeRuns, valueAt, walkDrop, walkBreaks, walkSection,
  polySkirts, deckSides, covering, walling, SURFACE, BESIDE, skirtWidth } from './road.js';

export const ROLE = { ASPHALT: 0, CONCRETE: 1, BRICK: 2, KERB: 3, VERGE: 4, STRIP: 5, DECK: 6, PIER: 7, GRAVEL: 8 };
// bits beside the edge's flags, for the paint only: no edge line, and no grit, on the left or right side
export const NO_EDGE = [2048, 4096];
const CALM = { reach: 8, share: 0.4 }; // metres from a cut end over which the wear fades, and what that adds to the role
const PIECE = 24;                      // sections between two places where a long road can stop for the frame

const LINES = FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES;
const STEP = 12;        // metres, the longest section
const PAD = 0.4;        // metres of ribbon beyond a mark, so that the shader can soften its edge
const HALF = { [MARK.LADDER]: 1.5, [MARK.LINES]: 1.5, [MARK.BRICK]: 1.5, [MARK.STOP]: 0.2, [MARK.GIVE]: 0.3, [MARK.ARROW]: 1.5 };
// which mark wins where two lie on each other: a crosswalk, then a bar, then an arrow
const rank = (kind) => (kind <= MARK.BRICK ? 0 : kind <= MARK.GIVE ? 1 : 2);
export const LIP = 0.05;    // the concrete edge behind a walk
const DROP_FAR = 0.5;   // a skirt that drops further than this is seen from a tile away
const STRIP_MIN = 0.15; // a grass strip narrower than this is drawn as the walk
const TOL = { y: 0.02, side: 0.04, footY: 0.03, footSide: 0.1 }; // how far a left-out section may have been from the mesh
const NUDGE = 0.005;    // metres of s: which side of a section a skirt's value is read from
const THICK = 1.0;      // of a deck
const RAIL_H = 0.9, RAIL_W = 0.25; // a parapet: it stands outside the paving
const PIER = 0.45;      // half its side
const NONE = [0, 0, 0, 0];
const MAIN = CLASSES.indexOf('tertiary'); // this class and those before it are seen on distant land too (far-roads.js)
const TONGUE = { most: 60, step: 8, whole: 2.5, under: 0.03, margin: 4 }; // metres, see tongues

// Vertices and triangles being collected, in typed arrays from the start: turning a big tile's plain arrays into them at
// the end would take longer than one slice of a frame.
function builder(count) {
  let position = new Float32Array(3 * 256), paint = new Float32Array(4 * 256), info = new Float32Array(4 * 256);
  const parts = [{ index: new Uint32Array(1024), used: 0 }, { index: new Uint32Array(256), used: 0 }]; // far, then near
  let n = 0;
  const grown = (a) => { const b = new a.constructor(2 * a.length); b.set(a); return b; };
  const vert = (p, a, f) => {
    if (4 * n === paint.length) { position = grown(position); paint = grown(paint); info = grown(info); }
    position.set(p, 3 * n); paint.set(a, 4 * n); info.set(f, 4 * n);
    return n++;
  };
  // the front of a triangle looks along n, whatever order it comes in; one with no area is left out. `near` puts it in
  // the part that is drawn only close by
  const tri = (i, j, k, normal, near = false) => {
    if (count) count.triangles++;
    const a = 3 * i, b = 3 * j, c = 3 * k;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (x * x + y * y + z * z < 1e-12) return;
    const back = x * normal[0] + y * normal[1] + z * normal[2] < 0;
    const part = parts[near ? 1 : 0];
    if (part.used + 3 > part.index.length) part.index = grown(part.index);
    part.index[part.used++] = i; part.index[part.used++] = back ? k : j; part.index[part.used++] = back ? j : k;
  };
  return {
    vert, tri,
    // corners as a skirt quad has them: two on one side's run, then back along the other; a list of four paints
    quad(p, a, f, n, near) {
      const [i, j, k, l] = p.map((q, v) => vert(q, a[v], f));
      tri(i, j, k, n, near); tri(i, k, l, n, near);
    },
    // A band of quads, one a section, between two runs of points. A section that carries on from the last one, with the
    // same info, shares its two vertices.
    band(near = false) {
      let last = null;
      const same = (v, p, a) => p.every((c, k) => position[3 * v + k] === Math.fround(c))
        && paint[4 * v] === Math.fround(a[0]) && paint[4 * v + 1] === Math.fround(a[1]) && paint[4 * v + 3] === a[3];
      return (l0, r0, l1, r1, al0, ar0, al1, ar1, f, n) => {
        const on = last && last.f.every((v, k) => v === f[k]) && same(last.l, l0, al0) && same(last.r, r0, ar0);
        const i = on ? last.l : vert(l0, al0, f), j = on ? last.r : vert(r0, ar0, f);
        const k = vert(r1, ar1, f), l = vert(l1, al1, f);
        tri(i, j, k, n, near); tri(i, k, l, n, near);
        last = { l, r: k, f };
      };
    },
    get empty() { return parts[0].used + parts[1].used === 0; },
    done() {
      const [far, near] = parts, index = new Uint32Array(far.used + near.used);
      index.set(far.index.subarray(0, far.used));
      index.set(near.index.subarray(0, near.used), far.used);
      return { position: position.slice(0, 3 * n), paint: paint.slice(0, 4 * n), info: info.slice(0, 4 * n), index, far: far.used };
    },
  };
}

const UP = [0, 1, 0], DOWN = [0, -1, 0];
const at = (q, off, y) => { const [x, z] = offsetPoint(q, off); return [x, y, z]; };
const right = (q, k = 1) => [-q.tz * k, 0, q.tx * k]; // level, to the right of the direction of s
const along = (q, k) => [q.tx * k, 0, q.tz * k];

// The sections with more put between any that are over STEP apart.
function dense(S) {
  const out = [S[0]];
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1], b = S[i], n = Math.ceil((b - a) / STEP - 1e-6);
    for (let k = 1; k < n; k++) out.push(a + ((b - a) * k) / n);
    out.push(b);
  }
  return out;
}

// Leaves out every section the mesh does without. `points(s, toward)` gives what a section is made of, [x, y, z,
// tolerance of y, tolerance sideways] each, read just on the `toward` side of s where a skirt begins or ends there;
// `kind(s)` is what lies between two sections, and where it changes the section stays.
function thinSections(S, points, kind, must = []) {
  const C = [S[0]];
  for (let i = 1; i < S.length; i++) if (S[i] - C[C.length - 1] > 0.01) C.push(S[i]);
  if (C[C.length - 1] !== S[S.length - 1]) C[C.length - 1] = S[S.length - 1];
  if (C.length < 3) return C;
  const kinds = [];
  for (let i = 0; i + 1 < C.length; i++) kinds.push(kind((C[i] + C[i + 1]) / 2));
  const stays = new Uint8Array(C.length);
  stays[0] = stays[C.length - 1] = 1;
  for (let i = 1; i + 1 < C.length; i++) if (kinds[i] !== kinds[i - 1] || must.some((s) => Math.abs(s - C[i]) <= 0.01)) stays[i] = 1;
  const stack = [];
  for (let a = 0, i = 1; i < C.length; i++) if (stays[i]) { stack.push([a, i]); a = i; }
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const from = points(C[a], 1), to = points(C[b], -1);
    let far = -1, most = 1;
    for (let i = a + 1; i < b; i++) {
      const t = (C[i] - C[a]) / (C[b] - C[a]);
      const at = points(C[i], 1);
      for (let k = 0; k < at.length; k++) {
        const [x, y, z, ty, side] = at[k], p = from[k], q = to[k];
        const off = Math.max(Math.abs(y - p[1] - (q[1] - p[1]) * t) / ty, Math.hypot(x - p[0] - (q[0] - p[0]) * t, z - p[2] - (q[2] - p[2]) * t) / side);
        if (off > most) { most = off; far = i; }
      }
    }
    if (far >= 0) { stays[far] = 1; stack.push([a, far], [far, b]); }
  }
  return C.filter((_, i) => stays[i]);
}

const point = (q, off, y) => { const [x, z] = offsetPoint(q, off); return [x, y, z, TOL.y, TOL.side]; };
const foot = (q, off, y) => { const [x, z] = offsetPoint(q, off); return [x, y, z, TOL.footY, TOL.footSide]; };

// Where a deck's edge is looked at for whether something carries on from it, which gives the edge its face or not.
const looks = (a, b) => Array.from({ length: Math.max(0, Math.ceil((b - a) / 2) - 1) }, (_, i) => a + (i + 1) * 2);
const inRuns = (runs, s) => runs.some(([a, b]) => s > a - 1e-6 && s < b + 1e-6);

// the stretch of [a, b] that this tile draws
const owned = (o, a, b) => [Math.max(a, o[0]), Math.min(b, o[1])];

// A wall across the end of a deck: from `from` to `to` metres beside the line, between two heights.
function endFace(B, q, from, to, y0, y1, s, k) {
  const paint = (u) => [u, s, 0, ROLE.DECK];
  B.quad([at(q, from, y0), at(q, to, y0), at(q, to, y1), at(q, from, y1)], [paint(from), paint(to), paint(to), paint(from)], NONE, along(q, k));
}

// The parapet of a deck outside `edge` metres of the line on side `side`, with the deck's face below it, over one section.
function parapet(bands, q0, q1, edge0, edge1, side, top0, top1, low0, low1, s0, s1) {
  const p = (s) => [0, s, 0, ROLE.DECK];
  const i0 = side * edge0, i1 = side * edge1, o0 = i0 + side * RAIL_W, o1 = i1 + side * RAIL_W;
  const face = (band, off0, off1, a0, a1, b0, b1, n) => band(at(q0, off0, a0), at(q0, off0, b0), at(q1, off1, a1), at(q1, off1, b1), p(s0), p(s0), p(s1), p(s1), NONE, n);
  face(bands.inner, i0, i1, top0, top1, top0 + RAIL_H, top1 + RAIL_H, right(q0, -side));
  face(bands.outer, o0, o1, low0, low1, top0 + RAIL_H, top1 + RAIL_H, right(q0, side));
  bands.cap(at(q0, i0, top0 + RAIL_H), at(q0, o0, top0 + RAIL_H), at(q1, i1, top1 + RAIL_H), at(q1, o1, top1 + RAIL_H), p(s0), p(s0), p(s1), p(s1), NONE, UP);
}
const rails = (B) => ({ inner: B.band(), outer: B.band(), cap: B.band(), face: B.band() });

// The face of a deck under an edge that has no parapet, over one section.
function fascia(bands, q0, q1, edge0, edge1, side, s0, s1) {
  const p = (s) => [0, s, 0, ROLE.DECK], u0 = side * edge0, u1 = side * edge1;
  bands.face(at(q0, u0, q0.y - THICK), at(q0, u0, q0.y), at(q1, u1, q1.y - THICK), at(q1, u1, q1.y), p(s0), p(s0), p(s1), p(s1), NONE, right(q0, side));
}

// How the paint of an edge is laid out at s: from `half` metres each side of the line, with the divider `middle` metres
// right of it. u turns metres right of the line into the paint's first number, in which the divider is where the lanes
// of that half width have it.
function layout(e) {
  const [f, b] = e.lanes, share = b / Math.max(f + b, 1), split = f > 0 && b > 0;
  const q = {};
  return (s) => {
    // never wider than the paving is there, or a line would fall off it
    const half = e.ease ? Math.min(valueAt(e.ease, s, 1), (sample(e.line, s, q).hl + q.hr) / 2) : e.nom;
    const usual = -half + 2 * half * share;
    const middle = e.ease && split ? valueAt(e.ease, s, 2) : usual;
    const u = (off) => (middle === usual ? off : off < middle
      ? -half + ((off + half) * (usual + half)) / Math.max(middle + half, 0.1)
      : usual + ((off - middle) * (half - usual)) / Math.max(half - middle, 0.1));
    return { half, middle, u };
  };
}

function* edgeParts(ground, deck, e, covered, walled, heightAt) {
  // whether the edge of the deck at this side of a section is open to the air
  const bare = (q, side) => !covered(...offsetPoint(q, side * ((side < 0 ? q.hl : q.hr) + BESIDE.out)), q.y);
  const outside = (side) => (s, out) => {
    const q = sample(e.line, s);
    return [...offsetPoint(q, side * ((side < 0 ? q.hl : q.hr) + out)), q.y];
  };
  const flags = e.flags, lanes = e.lanes[0] * 8 + e.lanes[1], lay = layout(e), role = surfaceRole(flags);
  const bridge = (flags & FLAG.BRIDGE) !== 0;
  const windows = e.marks.map(([s, kind, side, arg]) => ({ s, kind, side, w: kind + 8 * arg + 32768 * (side + 1), from: s - HALF[kind] - PAD, to: s + HALF[kind] + PAD }));
  // the ends that a junction cuts
  const cut = [e.ends[0] > e.line.s[0] + 0.01 ? e.ends[0] : -Infinity, e.ends[1] < e.line.s[e.line.n - 1] - 0.01 ? e.ends[1] : Infinity];
  const calm = (s) => (CALM.share * Math.max(0, 1 - Math.min(s - cut[0], cut[1] - s) / CALM.reach));
  const breaks = [...windows.flatMap((m) => [m.from, m.to]), ...e.gaps.flatMap(([a, b]) => [a, b]),
    ...(e.ease ?? []).map((v) => v[0]), ...[cut[0] + CALM.reach, cut[1] - CALM.reach].filter(Number.isFinite)];
  const bands = { whole: ground.band(), left: ground.band(), right: ground.band() };
  const sides = bridge && { '-1': rails(deck), 1: rails(deck), under: deck.band() };
  const skirt = e.skirt?.length ? e.skirt : null;
  const turns = skirt ? skirt.map((b) => b[0]) : [];
  // the two sides of a skirt: -1 left, its width in place 1; 1 right, in place 3
  const SIDES = [[-1, 1], [1, 3]];
  const points = (s, toward) => {
    const q = sample(e.line, s), out = [point(q, -q.hl, q.y), point(q, q.hr, q.y)];
    if (e.ease) out.push(point(q, lay(s).middle, q.y));
    if (skirt) for (const [side, wi] of SIDES) {
      const at = s + toward * NUDGE, h = side < 0 ? q.hl : q.hr, w = valueAt(skirt, at, wi);
      out.push(foot(q, side * (h + w), w > 0 ? valueAt(skirt, at, wi + 1) : q.y));
    }
    return out;
  };
  const kind = (s) => {
    const q = bridge && sample(e.line, s);
    return (skirt ? (valueAt(skirt, s, 1) > 0 ? 1 : 0) + (valueAt(skirt, s, 3) > 0 ? 2 : 0) : 0) + (q ? (bare(q, -1) ? 4 : 0) + (bare(q, 1) ? 8 : 0) : 0);
  };

  for (const [from, to] of edgeRuns(e)) {
    const [a, b] = owned(e.o, from, to);
    if (b - a <= 1e-3) continue;
    // the stretches with a parapet, a side each
    const parapets = bridge && { '-1': walled.runs(a, b, outside(-1)), 1: walled.runs(a, b, outside(1)) };
    const must = bridge ? [...breaks, ...parapets['-1'].flat(), ...parapets[1].flat()] : breaks;
    if (bridge) yield;
    const S = dense(thinSections(sectionsOf(e.line, a, b, [...must, ...turns, ...(bridge ? looks(a, b) : [])]), points, kind, must));
    yield;
    for (let k = 0; k + 1 < S.length; k++) {
      if (k && k % PIECE === 0) yield;
      const s0 = S[k], s1 = S[k + 1], mid = (s0 + s1) / 2, q0 = sample(e.line, s0), q1 = sample(e.line, s1);
      const at0 = lay(s0), at1 = lay(s1), divider = lay(mid).middle;
      if (skirt) for (const [side, wi] of SIDES) {
        if (valueAt(skirt, mid, wi) <= 0) continue;
        const n0 = s0 + NUDGE, n1 = s1 - NUDGE, h0 = side < 0 ? q0.hl : q0.hr, h1 = side < 0 ? q1.hl : q1.hr;
        const w0 = valueAt(skirt, n0, wi), w1 = valueAt(skirt, n1, wi), y0 = valueAt(skirt, n0, wi + 1), y1 = valueAt(skirt, n1, wi + 1);
        // further down than a skirt slants it is a retaining wall
        const role = Math.max(q0.y - y0, q1.y - y1) > skirtWidth(Infinity) ? ROLE.DECK : ROLE.VERGE;
        const paint = (f, s) => [f, s, 0, role];
        ground.quad([at(q0, side * h0, q0.y), at(q1, side * h1, q1.y), at(q1, side * (h1 + w1), y1), at(q0, side * (h0 + w0), y0)],
          [paint(0, s0), paint(0, s1), paint(1, s1), paint(1, s0)], skirtInfo(flags & FLAG.GRAVEL), UP, Math.max(q0.y - y0, q1.y - y1) <= DROP_FAR);
      }
      let shown = flags;
      for (const [g0, g1, side] of e.gaps) if (mid > g0 && mid < g1) shown = side ? shown | NO_EDGE[side < 0 ? 0 : 1] : shown & ~LINES;
      const here = windows.filter((m) => mid > m.from && mid < m.to).sort((m, n) => rank(m.kind) - rank(n.kind) || Math.abs(mid - m.s) - Math.abs(mid - n.s));
      const infoFor = (side) => {
        const m = here.find((v) => !v.side || !side || v.side === side);
        return m ? [shown, lanes, m.s, m.w] : [shown, lanes, 0, 0];
      };
      const r0 = role + calm(s0), r1 = role + calm(s1);
      const strip = (band, u0, u1, v0, v1, f) => band(at(q0, u0, q0.y), at(q0, v0, q0.y), at(q1, u1, q1.y), at(q1, v1, q1.y),
        [at0.u(u0), s0, at0.half, r0], [at0.u(v0), s0, at0.half, r0], [at1.u(u1), s1, at1.half, r1], [at1.u(v1), s1, at1.half, r1], f, UP);
      const fl = infoFor(-1), fr = infoFor(1);
      // marks for the two directions at one place, or a divider that has shifted: each half on its own
      if (e.ease || fl.some((v, i) => v !== fr[i])) {
        strip(bands.left, -q0.hl, -q1.hl, at0.middle, at1.middle, fl);
        strip(bands.right, at0.middle, at1.middle, q0.hr, q1.hr, fr);
      } else strip(bands.whole, -q0.hl, -q1.hl, q0.hr, q1.hr, fl);

      if (!bridge) continue;
      const qm = sample(e.line, mid);
      const open = { '-1': inRuns(parapets['-1'], mid), 1: inRuns(parapets[1], mid) };
      for (const side of [-1, 1]) {
        const h0 = side < 0 ? q0.hl : q0.hr, h1 = side < 0 ? q1.hl : q1.hr;
        if (open[side]) parapet(sides[side], q0, q1, h0, h1, side, q0.y, q1.y, q0.y - THICK, q1.y - THICK, s0, s1);
        else if (bare(qm, side)) fascia(sides[side], q0, q1, h0, h1, side, s0, s1);
      }
      const wl = open['-1'] ? RAIL_W : 0, wr = open[1] ? RAIL_W : 0, p = (s) => [0, s, 0, ROLE.DECK];
      sides.under(at(q0, -q0.hl - wl, q0.y - THICK), at(q0, q0.hr + wr, q0.y - THICK), at(q1, -q1.hl - wl, q1.y - THICK), at(q1, q1.hr + wr, q1.y - THICK),
        p(s0), p(s0), p(s1), p(s1), NONE, DOWN);
    }
    if (bridge) {
      // the two ends of the whole deck, not the cuts between tiles
      for (const [s, end, k] of [[a, e.ends[0], -1], [b, e.ends[1], 1]]) {
        if (Math.abs(s - end) > 0.02) continue;
        const q = sample(e.line, s);
        const open = [inRuns(parapets['-1'], s - k * 0.05), inRuns(parapets[1], s - k * 0.05)];
        endFace(deck, q, -q.hl - (open[0] ? RAIL_W : 0), q.hr + (open[1] ? RAIL_W : 0), q.y - THICK, q.y, s, k);
      }
      // a parapet that stops or starts is closed, though not at a cut between tiles
      for (const side of [-1, 1]) {
        for (const run of parapets[side]) {
          for (const [s, cutAt, end, k] of [[run[0], a, e.ends[0], -1], [run[1], b, e.ends[1], 1]]) {
            if (Math.abs(s - cutAt) < 0.02 && Math.abs(s - end) > 0.02) continue;
            const q = sample(e.line, s), h = side < 0 ? q.hl : q.hr;
            endFace(deck, q, side * h, side * (h + RAIL_W), q.y, q.y + RAIL_H, s, k);
          }
        }
      }
    }
  }

  if (e.cls <= MAIN) tongues(ground, e);

  if (!bridge) return;
  for (const s of e.piers) {
    if (s < e.o[0] - 1e-3 || s > e.o[1] + 1e-3) continue;
    const q = sample(e.line, s), top = q.y - THICK, foot = heightAt(q.x, q.z);
    if (top - foot < 0.1) continue;
    const corner = (u, v, y) => [q.x + q.tx * u - q.tz * v, y, q.z + q.tz * u + q.tx * v];
    const ring = [[-PIER, -PIER], [PIER, -PIER], [PIER, PIER], [-PIER, PIER]];
    ring.forEach(([u, v], i) => {
      const [u1, v1] = ring[(i + 1) % 4], mu = (u + u1) / 2, mv = (v + v1) / 2;
      const paint = (x) => [x, s, 0, ROLE.PIER];
      deck.quad([corner(u, v, foot - 0.3), corner(u1, v1, foot - 0.3), corner(u1, v1, top), corner(u, v, top)],
        [paint(0), paint(2 * PIER), paint(2 * PIER), paint(0)], NONE, [q.tx * mu - q.tz * mv, 0, q.tz * mu + q.tx * mv]);
    });
  }
}

const surfaceRole = (flags) => (flags & FLAG.GRAVEL ? ROLE.GRAVEL : flags & FLAG.BRICK ? ROLE.BRICK : flags & FLAG.CONCRETE ? ROLE.CONCRETE : ROLE.ASPHALT);
const roleOf = (c) => (c === SURFACE.GRAVEL ? ROLE.GRAVEL : c);
// a skirt beside gravel says so, for the loose stones it starts with
const skirtInfo = (gravel) => (gravel ? [FLAG.GRAVEL, 0, 0, 0] : NONE);

// What a main road draws beyond its own stretches, so that no grass shows between it and the ribbons of a far tile
// (far-roads.js), which stop at that tile's edge or short of this road's end: whatever else of its line lies over its own
// tile, or within TONGUE.margin of it. That is the wedge a road leaves where it ends square to itself and crosses the edge
// at a slant, the inside of a junction that is the next tile's and reaches back over the edge, and a short stretch that
// is the next tile's to draw. All of it lies a little under the road that covers it when the other tile is near.
//
// Past a tile cut it also goes on at its whole width, TONGUE.whole metres the more the more it slants, since the far
// ribbon may begin that much short of the cut or beyond it.
function tongues(ground, e) {
  const line = e.line, first = line.s[0], last = line.s[line.n - 1];
  const runs = edgeRuns(e).map(([from, to]) => [...owned(e.o, from, to), from, to]).filter(([p, q]) => q - p > 1e-3);
  // the tile the record is of: that of the stretch it owns, else of the middle of the line
  const mid = sample(line, runs.length ? (runs[0][0] + runs[0][1]) / 2 : (first + last) / 2);
  // the sides of the tile, moved out by TONGUE.margin: the far tile's ribbon is not quite where this road is
  const sides = [mid.x, mid.z].flatMap((v, i) => {
    const lo = TILE_SIZE * Math.floor(v / TILE_SIZE);
    return [[i, 1, lo - TONGUE.margin], [i, -1, -lo - TILE_SIZE - TONGUE.margin]];
  });
  // past each tile cut: [from, to] of the stretch at the whole width
  const whole = [];
  for (const [p, q, from, to] of runs) {
    for (const [cut, way, more] of [[q, 1, to - q], [p, -1, p - from]]) {
      const c = sample(line, cut);
      const off = [c.x, c.z].map((v) => Math.abs(v - TILE_SIZE * Math.round(v / TILE_SIZE)));
      if (more <= 0.01 || Math.min(...off) > 0.5) continue; // no tile edge here
      const slant = off[0] < off[1] ? Math.abs(c.tz / c.tx) : Math.abs(c.tx / c.tz);
      const end = cut + way * Math.min(more, TONGUE.whole * Math.min(slant, 3) + 0.5);
      whole.push([Math.min(cut, end), Math.max(cut, end)]);
    }
  }
  const breaks = [e.ends[0], e.ends[1], ...whole.flat()];
  for (let s = first + TONGUE.step; s < last; s += TONGUE.step) breaks.push(s);
  const S = sectionsOf(line, first, last, [...breaks, ...runs.flatMap(([p, q]) => [p, q])]);
  const lanes = e.lanes[0] * 8 + e.lanes[1], role = surfaceRole(e.flags);
  for (let k = 0; k + 1 < S.length; k++) {
    const m = (S[k] + S[k + 1]) / 2;
    if (runs.some(([p, q]) => m > p && m < q)) continue; // the road itself is there
    const q0 = sample(line, S[k]), q1 = sample(line, S[k + 1]);
    // inside a junction: without paint, and lower, under the junction's own surface
    const junction = m < e.ends[0] || m > e.ends[1], under = junction ? 2 * TONGUE.under : TONGUE.under;
    // [x, z, y, offset, s] round the section
    const corner = (q, off, s) => { const [x, z] = offsetPoint(q, off); return [x, z, q.y - under, off, s]; };
    let poly = [corner(q0, -q0.hl, S[k]), corner(q0, q0.hr, S[k]), corner(q1, q1.hr, S[k + 1]), corner(q1, -q1.hl, S[k + 1])];
    for (const [i, sign, min] of whole.some(([p, q]) => m > p && m < q) ? [] : sides) {
      const out = [];
      poly.forEach((p, n) => {
        const r = poly[(n + poly.length - 1) % poly.length], d = sign * p[i] - min, was = sign * r[i] - min;
        if ((d >= 0) !== (was >= 0)) out.push(r.map((v, j) => v + (p[j] - v) * (was / (was - d))));
        if (d >= 0) out.push(p);
      });
      poly = out;
    }
    const info = [junction ? e.flags & ~LINES : e.flags, lanes, 0, 0];
    const ids = poly.map(([x, z, y, off, s]) => ground.vert([x, y, z], [off, s, e.nom, role], info));
    for (let n = 1; n + 1 < ids.length; n++) ground.tri(ids[0], ids[n], ids[n + 1], UP);
  }
}

function* walkParts(ground, deck, w, covered, walled) {
  const line = w.line, first = line.s[0], last = line.s[line.n - 1];
  const [a, b] = owned(w.o, first, last);
  if (b - a <= 1e-3) return;
  const onDeck = (w.flags & WALK_FLAG.DECK) !== 0;
  const skirt = w.skirt?.length ? w.skirt : null;
  const road = w.road;
  // whether a deck's walk is open to the air behind
  const bare = (c) => !covered(...offsetPoint(c, c.back - road * BESIDE.out), c.y);
  const parapets = onDeck && walled.runs(a, b, (s, out) => {
    const q = walkSection(w, s);
    return [...offsetPoint(q, q.back - road * out), q.y];
  });
  // what lies between two sections: 1 a grass strip of its own, 0 the walk from the road's edge, or from its own where
  // no road is beside it (2); 4 more with a skirt behind; 8 more where a deck's walk has a parapet
  const shape = (s) => {
    const c = walkSection(w, s);
    return (c.strip >= STRIP_MIN && !c.paved ? 1 : c.strip > 0 ? 0 : 2) + (skirt && valueAt(skirt, s) > 0 ? 4 : 0) + (onDeck && bare(c) ? 8 : 0);
  };
  const points = (s, toward) => {
    const c = walkSection(w, s), out = [point(c, c.roadEdge, c.y), point(c, c.inner, c.y), point(c, c.back, c.y)];
    if (skirt) {
      const at = s + toward * NUDGE, wide = valueAt(skirt, at);
      out.push(foot(c, c.back - road * wide, wide > 0 ? valueAt(skirt, at, 2) : c.y));
    }
    return out;
  };
  const must = onDeck ? parapets.flat() : [];
  const S = dense(thinSections(sectionsOf(line, a, b, [...walkBreaks(w), ...must, ...(skirt ? skirt.map((e) => e[0]) : []), ...(onDeck ? looks(a, b) : [])]), points, shape, must));
  yield;
  const bands = { face: ground.band(true), strip: ground.band(true), walk: ground.band() };
  const side = onDeck && { rail: rails(deck), under: deck.band() };

  for (let k = 0; k + 1 < S.length; k++) {
    if (k && k % PIECE === 0) yield;
    const s0 = S[k], s1 = S[k + 1], A = walkSection(w, s0), B = walkSection(w, s1);
    const is = shape((s0 + s1) / 2), strip = (is & 3) === 1, kerb = (is & 3) !== 2;
    // from the offset u to v at each section; along a road the first number counts from the road's edge
    const lay = (band, u0, u1, v0, v1, role, along) => {
      const paint = (c, u, s) => [along ? road * (c.roadEdge - u) : u, s, along ? -2 : -1, role];
      band(at(A, u0, A.y), at(A, v0, A.y), at(B, u1, B.y), at(B, v1, B.y), paint(A, u0, s0), paint(A, v0, s0), paint(B, u1, s1), paint(B, v1, s1), NONE, UP);
    };
    if (strip) lay(bands.strip, A.roadEdge, B.roadEdge, A.inner, B.inner, ROLE.STRIP, true);
    lay(bands.walk, strip ? A.inner : A.roadEdge, strip ? B.inner : B.roadEdge, A.back, B.back, w.c, kerb && !strip);
    if (kerb) {
      const p = (s) => [0, s, -1, ROLE.KERB];
      bands.face(at(A, A.roadEdge, A.y - KERB.high), at(A, A.roadEdge, A.y), at(B, B.roadEdge, B.y - KERB.high), at(B, B.roadEdge, B.y),
        p(s0), p(s0), p(s1), p(s1), NONE, right(A, road));
    }
    if (is & 4) {
      const n0 = s0 + NUDGE, n1 = s1 - NUDGE, w0 = valueAt(skirt, n0), w1 = valueAt(skirt, n1);
      const y0 = valueAt(skirt, n0, 2), y1 = valueAt(skirt, n1, 2);
      const role = Math.max(A.y - y0, B.y - y1) > skirtWidth(Infinity) ? ROLE.DECK : ROLE.VERGE;
      const paint = (f, s, wide) => [f, s, -10 - wide, role];
      ground.quad([at(A, A.back, A.y), at(B, B.back, B.y), at(B, B.back - road * w1, y1), at(A, A.back - road * w0, y0)],
        [paint(0, s0, w0), paint(0, s1, w1), paint(1, s1, w1), paint(1, s0, w0)], NONE, UP, Math.max(A.y - y0, B.y - y1) <= DROP_FAR);
    }

    if (!onDeck) continue;
    const low0 = A.y + walkDrop(w, s0) - KERB.high - THICK, low1 = B.y + walkDrop(w, s1) - KERB.high - THICK;
    const mid = walkSection(w, (s0 + s1) / 2);
    if (inRuns(parapets, (s0 + s1) / 2)) parapet(side.rail, A, B, Math.abs(A.back), Math.abs(B.back), -road, A.y, B.y, low0, low1, s0, s1);
    else if (bare(mid)) fascia(side.rail, A, B, Math.abs(A.back), Math.abs(B.back), -road, s0, s1);
    const p = (s) => [0, s, 0, ROLE.DECK];
    side.under(at(A, A.roadEdge, low0), at(A, A.back - road * RAIL_W, low0), at(B, B.roadEdge, low1), at(B, B.back - road * RAIL_W, low1),
      p(s0), p(s0), p(s1), p(s1), NONE, DOWN);
  }

  if (onDeck) {
    for (const [s, end, k] of [[a, first, -1], [b, last, 1]]) {
      if (Math.abs(s - end) > 0.02) continue;
      const q = walkSection(w, s), low = q.y + walkDrop(w, s) - KERB.high - THICK, outside = q.back - road * RAIL_W;
      endFace(deck, q, q.roadEdge, outside, low, q.y, s, k);
    }
    for (const run of parapets) {
      for (const [s, cutAt, end, k] of [[run[0], a, first, -1], [run[1], b, last, 1]]) {
        if (Math.abs(s - cutAt) < 0.02 && Math.abs(s - end) > 0.02) continue;
        const q = walkSection(w, s);
        endFace(deck, q, q.back, q.back - road * RAIL_W, q.y, q.y + RAIL_H, s, k);
      }
    }
  }
}

// The sides, parapets and underside of a junction on a bridge: along every free edge that nothing carries on from.
function deckParts(deck, poly, covered, walled) {
  const paint = [0, 0, 0, ROLE.DECK], four = [paint, paint, paint, paint];
  const ids = poly.y.map((y, v) => deck.vert([poly.p[2 * v], y - THICK, poly.p[2 * v + 1]], paint, NONE));
  for (let i = 0; i + 2 < poly.t.length; i += 3) deck.tri(ids[poly.t[i]], ids[poly.t[i + 1]], ids[poly.t[i + 2]], DOWN);
  const sides = deckSides(poly, RAIL_W), parapets = walled.poly(poly), n = poly.y.length;
  const byVertex = new Map(parapets.map((w) => [w.v, w.runs]));
  const up = (p, h) => [p[0], p[1] + h, p[2]];
  sides.forEach(({ v, p: [a, b, bOut, aOut] }, i) => {
    const mix = (p, q, t) => p.map((c, k) => c + (q[k] - c) * t);
    const out = [(aOut[0] + bOut[0] - a[0] - b[0]) / 2, 0, (aOut[2] + bOut[2] - a[2] - b[2]) / 2], into = out.map((c) => -c);
    let from = 0;
    for (const [t0, t1] of [...parapets[i].runs, [1, 1]]) {
      // between two parapets the deck keeps its face, unless something carries on from it
      if (t0 - from > 1e-3) {
        const c = mix(a, b, from), d = mix(a, b, t0), m = mix(aOut, bOut, (from + t0) / 2);
        if (!covered(m[0], m[2], (c[1] + d[1]) / 2)) deck.quad([up(c, -THICK), up(d, -THICK), d, c], four, NONE, out);
      }
      from = Math.max(from, t1);
      if (t1 - t0 <= 1e-3) continue;
      const c = mix(a, b, t0), d = mix(a, b, t1), cOut = mix(aOut, bOut, t0), dOut = mix(aOut, bOut, t1);
      deck.quad([c, d, up(d, RAIL_H), up(c, RAIL_H)], four, NONE, into);
      deck.quad([up(cOut, -THICK), up(dOut, -THICK), up(dOut, RAIL_H), up(cOut, RAIL_H)], four, NONE, out);
      deck.quad([up(c, RAIL_H), up(d, RAIL_H), up(dOut, RAIL_H), up(cOut, RAIL_H)], four, NONE, UP);
      deck.quad([up(c, -THICK), up(d, -THICK), up(dOut, -THICK), up(cOut, -THICK)], four, NONE, DOWN);
      // a parapet that stops is closed
      const before = t0 <= 1e-3 && byVertex.get((v + n - 1) % n)?.some(([, e]) => e >= 1 - 1e-3);
      const after = t1 >= 1 - 1e-3 && byVertex.get((v + 1) % n)?.some(([s]) => s <= 1e-3);
      for (const [closed, p, q, other] of [[before, c, cOut, d], [after, d, dOut, c]]) {
        if (!closed) deck.quad([up(p, -THICK), up(q, -THICK), up(q, RAIL_H), up(p, RAIL_H)], four, NONE, [p[0] - other[0], 0, p[2] - other[2]]);
      }
    }
  });
}

function polyParts(ground, deck, poly, covered, walled) {
  // a landing has the colour of a walk: below 0, as a walk's concrete has it
  const paint = [0, 0, poly.walk ? -1 : 0, roleOf(poly.c)];
  const ids = poly.y.map((y, v) => ground.vert([poly.p[2 * v], y, poly.p[2 * v + 1]], paint, NONE));
  for (let i = 0; i + 2 < poly.t.length; i += 3) ground.tri(ids[poly.t[i]], ids[poly.t[i + 1]], ids[poly.t[i + 2]], UP);
  if (poly.deck) { deckParts(deck, poly, covered, walled); return; }
  const inner = [0, 0, 0, ROLE.VERGE], outer = [1, 0, 0, ROLE.VERGE], wall = [0, 0, 0, ROLE.DECK];
  for (const sk of polySkirts(poly)) {
    const [a, b, o1, o0] = sk.p, tall = Math.max(a[1] - o0[1], b[1] - o1[1]) > skirtWidth(Infinity);
    ground.quad(sk.p, tall ? [wall, wall, wall, wall] : [inner, inner, outer, outer], skirtInfo(poly.c === SURFACE.GRAVEL), UP, Math.max(a[1] - o0[1], b[1] - o1[1]) <= DROP_FAR);
  }
}

// The arrays of a tile's two meshes: the ground (all that is walked on, with kerbs and skirts) and the deck (sides,
// undersides, parapets and piers, which cast shadows), null without a bridge. heightAt is the ground the piers stand on.
// It yields after each edge, walk and polygon and inside long ones, so that a tile can be built over several frames.
// A count ({ triangles: 0 }) is added to as the triangles are made, so that a test can see how much each slice does.
export function* roadArrays(decoded, heightAt, count) {
  const ground = builder(count), deck = builder(count);
  const covered = yield* covering(decoded);
  yield;
  const walled = yield* walling(decoded);
  for (const e of decoded.edges) { yield* edgeParts(ground, deck, e, covered, walled, heightAt); yield; }
  for (const w of decoded.walks) { yield* walkParts(ground, deck, w, covered, walled); yield; }
  for (const p of decoded.polys) { polyParts(ground, deck, p, covered, walled); yield; }
  const out = ground.done();
  yield;
  return { ground: out, deck: deck.empty ? null : deck.done() };
}
