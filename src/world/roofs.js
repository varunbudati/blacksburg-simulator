// roofs.js: draws a building whose roof shape is known (rec.roof, see src/shared/roofs.js): the roof faces, the walls
// along the outline up to the roof line, the walls between parts of different height, and parapets round the flat parts.
import { ringArea } from '../shared/poly.js';
import { segmentSpans, ceilingAt } from '../shared/tiledata.js';
import { FACADE, PLAIN, UPPER, NO_STYLE, panel, bays, wall } from './batch.js';

export const PARAPET_H = 0.7, PARAPET_W = 0.3;
export const PARAPET_AREA = 80; // m2: bigger footprints get a parapet
const PARAPET_ROOF = 12;   // m2: a flat part smaller than this (a stair head, plant) gets none: it would be a box in a box
const PARAPET_DROP = 0.25; // m: a neighbour has to be at least this much lower, or the parapet would be a line across a roof
const SHARE = 0.3;         // m: neighbouring stretches of wall whose lower ends differ by no more share one facade
const PITCH_WALL = 1;      // m: along a sloping neighbour a parapet needs a real wall under it
const PITCH_SHARE = 0.2;   // of a flat part's edge: more than this running into sloping faces makes it part of a pitched roof
const CLIPPED = 2.5;       // m: a level stretch this short between the rakes of a gable is the gable's clipped top
const PART_WALL_H = 3.2, PART_WALL_L = 6; // m: a wall between two parts that is this high and long has windows
const LOW_EAVE = 3.2;      // m above the base: a facade that ends lower than this may have no room for a window...
const TALL_END = 4.5;      // m above the base: ...and a sloping wall that climbs past this is too much to leave bare

// -- triangles of one face ------------------------------------------------------------------

// Cuts a simple polygon into triangles that use every corner, also one in the middle of a straight side: such a corner
// may be higher or lower than the line between its neighbours, and a triangulation that dropped it would leave a slit.
// xz is in whole numbers. Gives [[i, j, k], ...].
export function triangulate(xz) {
  const n = xz.length / 2, way = Math.sign(ringArea(xz)), next = [], prev = [], out = [];
  for (let i = 0; i < n; i++) { next.push((i + 1) % n); prev.push((i + n - 1) % n); }
  const turn = (a, b, p) => way * ((xz[2 * b] - xz[2 * a]) * (xz[2 * p + 1] - xz[2 * a + 1]) - (xz[2 * b + 1] - xz[2 * a + 1]) * (xz[2 * p] - xz[2 * a]));
  const isEar = (a, b, c) => {
    if (turn(a, b, c) <= 0) return false;
    for (let p = next[c]; p !== a; p = next[p]) {
      if (turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0) return false;
    }
    return true;
  };
  let left = n, b = 0, missed = 0;
  while (left > 3 && missed < left) {
    const a = prev[b], c = next[b];
    if (isEar(a, b, c)) {
      out.push([a, b, c]);
      next[a] = c; prev[c] = a; left--; missed = 0; b = c;
    } else { b = c; missed++; }
  }
  out.push([prev[b], b, next[b]]);
  return out;
}

const dm = (v) => Math.round(v * 10);
// A number for each point of one roof, and for each directed edge between two of them. A directed edge belongs to one face.
function numbering() {
  const points = new Map();
  const point = (x, z) => {
    const at = dm(x) * 1048576 + dm(z);
    let i = points.get(at);
    if (i === undefined) points.set(at, (i = points.size));
    return i;
  };
  return { point, edge: (x0, z0, x1, z1) => point(x0, z0) * 1048576 + point(x1, z1) };
}

// -- parapets -------------------------------------------------------------------------------

// Flat faces of one height that touch are one region, so that a roof cut into pieces gets one parapet round it.
// Gives [{ y, loops: [[{ x0, z0, x1, z1, face, parapet }]] }], each loop with the region on its right.
function flatRegions(roof, key) {
  const edges = new Map(); // key.edge -> { x0, z0, x1, z1, face, y0, y1 }
  roof.faces.forEach(({ xz, y }, face) => {
    for (let i = 0; i < y.length; i++) {
      const j = (i + 1) % y.length, x0 = xz[2 * i], z0 = xz[2 * i + 1], x1 = xz[2 * j], z1 = xz[2 * j + 1];
      edges.set(key.edge(x0, z0, x1, z1), { x0, z0, x1, z1, face, y0: y[i], y1: y[j] });
    }
  });
  const across = (e) => edges.get(key.edge(e.x1, e.z1, e.x0, e.z0));
  const root = roof.faces.map((_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const sameFlat = (a, b) => roof.faces[a].flat && roof.faces[b].flat && Math.abs(roof.faces[a].y[0] - roof.faces[b].y[0]) < 0.001;
  for (const e of edges.values()) {
    const o = across(e);
    if (o && sameFlat(e.face, o.face)) root[find(e.face)] = find(o.face);
  }
  const regions = new Map(); // root face -> its boundary edges
  const edge = new Map(), joined = new Map(); // root face -> length of its boundary, and of that where a slope meets it
  for (const e of edges.values()) {
    if (!roof.faces[e.face].flat) continue;
    const o = across(e), r = find(e.face);
    if (o && find(o.face) === r) continue;
    const y = roof.faces[e.face].y[0];
    // A parapet stands on the outline, and above a neighbour that is lower all along and clearly lower somewhere. Against
    // a sloping one it needs a wall under it, or it would sit on the slope like a fence.
    const sloped = o && !roof.faces[o.face].flat, drop = o ? [y - o.y1, y - o.y0] : null;
    const parapet = !o || (Math.min(...drop) > (sloped ? PITCH_WALL : -0.001) && Math.max(...drop) >= PARAPET_DROP);
    const length = Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
    edge.set(r, (edge.get(r) ?? 0) + length);
    if (sloped && Math.min(...drop.map(Math.abs)) < SHARE) joined.set(r, (joined.get(r) ?? 0) + length);
    if (!regions.has(r)) regions.set(r, []);
    regions.get(r).push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, face: e.face, parapet });
  }
  return [...regions].filter(([r]) => (joined.get(r) ?? 0) <= PITCH_SHARE * edge.get(r))
    .map(([r, list]) => ({ y: roof.faces[r].y[0], loops: chain(list, key) }));
}

// Joins directed edges into closed loops. Where two loops touch in a point, it takes the sharpest turn to the right,
// which keeps to the same part of the region.
function chain(list, key) {
  const from = new Map();
  for (const e of list) {
    const k = key.point(e.x0, e.z0);
    if (!from.has(k)) from.set(k, []);
    from.get(k).push(e);
  }
  const used = new Set(), loops = [];
  for (const first of list) {
    if (used.has(first)) continue;
    const loop = [];
    for (let e = first; e && !used.has(e);) {
      used.add(e);
      loop.push(e);
      const dx = e.x1 - e.x0, dz = e.z1 - e.z0;
      let best = null, bestTurn = -Infinity;
      for (const o of from.get(key.point(e.x1, e.z1)) ?? []) {
        if (used.has(o)) continue;
        const ox = o.x1 - o.x0, oz = o.z1 - o.z0, t = Math.atan2(dx * oz - dz * ox, dx * ox + dz * oz);
        if (t > bestTurn) { best = o; bestTurn = t; }
      }
      e = best;
    }
    loops.push(loop);
  }
  return loops;
}

const cross = (ax, az, bx, bz) => ax * bz - az * bx;

// The inner side of the parapet round one loop: each edge with a parapet moves PARAPET_W into the region, the others
// stay. Gives per corner [end of the edge before, start of the edge after] (the same point where the two lines meet),
// or null when the loop is too thin for it.
function insideLine(loop) {
  const n = loop.length;
  const lines = loop.map((e) => {
    const dx = e.x1 - e.x0, dz = e.z1 - e.z0, L = Math.hypot(dx, dz), d = e.parapet ? PARAPET_W : 0;
    // the region is on the right of the edge: on a north-up map that is (-dz, dx)
    return { x: e.x0 - (dz / L) * d, z: e.z0 + (dx / L) * d, dx: dx / L, dz: dz / L, d };
  });
  const live = lines.map(() => true);
  const step = (i, way) => { let j = (i + way + n) % n; while (!live[j]) j = (j + way + n) % n; return j; };
  // Where the lines of edges a and b meet; for two that run nearly the same way, the corner moved along each normal.
  const meet = (a, b, corner) => {
    const p = lines[a], q = lines[b], den = cross(p.dx, p.dz, q.dx, q.dz);
    if (Math.abs(den) < 0.25) {
      const move = (l) => [loop[corner].x0 - l.dz * l.d, loop[corner].z0 + l.dx * l.d];
      return [move(p), move(q)];
    }
    const t = cross(q.x - p.x, q.z - p.z, q.dx, q.dz) / den, at = [p.x + p.dx * t, p.z + p.dz * t];
    return [at, at];
  };
  // An edge shorter than the parapet is wide runs backwards once moved: leave its line out and let its neighbours meet.
  for (let round = 0; round < n; round++) {
    const corners = new Array(n);
    let count = 0;
    for (let i = 0; i < n; i++) if (live[i]) count++;
    if (count < 3) return null;
    for (let i = 0; i < n; i++) if (live[i]) corners[i] = meet(step(i, -1), i, i);
    let worst = -1, by = -0.001;
    for (let i = 0; i < n; i++) {
      if (!live[i]) continue;
      const a = corners[i][1], b = corners[step(i, 1)][0];
      const along = (b[0] - a[0]) * lines[i].dx + (b[1] - a[1]) * lines[i].dz;
      if (along < by) { by = along; worst = i; }
    }
    if (worst < 0) {
      // the corners of edges that were left out share the point where their neighbours meet
      for (let i = 0; i < n; i++) {
        if (live[i]) continue;
        const j = step(i, 1);
        corners[i] = [corners[j][0], corners[j][0]];
      }
      for (let i = 0; i < n; i++) if (live[i] && !live[(i + n - 1) % n]) corners[i] = [corners[i][0], corners[i][1]];
      return corners;
    }
    live[worst] = false;
  }
  return null;
}

// True when two of the segments that do not share an end cross.
function crossing(segments) {
  const side = (s, x, z) => cross(s[2] - s[0], s[3] - s[1], x - s[0], z - s[1]);
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j];
      if (side(a, b[0], b[1]) * side(a, b[2], b[3]) < -1e-9 && side(b, a[0], a[1]) * side(b, a[2], a[3]) < -1e-9) return true;
    }
  }
  return false;
}

// The parapets of a roof: `edges`, the face edges (key.edge) along which the wall goes PARAPET_H higher, and `regions`
// with what has to be drawn on the roof side.
function parapetsOf(roof) {
  const key = numbering(), edges = new Set(), regions = [];
  const has = (e) => edges.size > 0 && edges.has(key.edge(e.x0, e.z0, e.x1, e.z1));
  if (!roof.faces.some((f) => f.flat)) return { has, regions };
  for (const { y, loops } of flatRegions(roof, key)) {
    // the holes of a region have a negative area, so the sum is what is left of it
    const area = loops.reduce((sum, loop) => sum + ringArea(loop.flatMap((e) => [e.x0, e.z0])), 0);
    if (area < PARAPET_ROOF) continue;
    const insides = loops.map(insideLine);
    if (insides.some((c) => !c)) continue;
    const segments = [];
    insides.forEach((corners, k) => corners.forEach((c, i) => {
      const next = corners[(i + 1) % corners.length];
      if (loops[k][i].parapet) segments.push([c[1][0], c[1][1], next[0][0], next[0][1]]);
    }));
    if (crossing(segments)) continue;
    for (const loop of loops) for (const e of loop) if (e.parapet) edges.add(key.edge(e.x0, e.z0, e.x1, e.z1));
    regions.push({ y, loops, insides });
  }
  return { has, regions };
}

// The tops of the parapets and their faces toward the roof. (Their faces to the outside are the walls below, carried up.)
function drawParapets(B, regions, lift, base, trim) {
  const up = [0, 1, 0];
  for (const { y, loops, insides } of regions) {
    const T = y + lift, high = T + PARAPET_H;
    const face = (p, q) => wall(B, p[0], p[1], q[0], q[1], T, high, base, high, trim, PLAIN, NO_STYLE);
    loops.forEach((loop, k) => loop.forEach((e, i) => {
      const corners = insides[k], c = corners[i], next = corners[(i + 1) % loop.length], before = loop[(i + loop.length - 1) % loop.length];
      // an end of a parapet, where the next stretch has none
      if (before.parapet && !e.parapet) face([e.x0, e.z0], c[0]);
      if (!before.parapet && e.parapet) face(c[1], [e.x0, e.z0]);
      // two stretches that run nearly the same way do not meet in one point: close the step between them
      if (before.parapet && e.parapet && c[0] !== c[1]) { face(c[0], c[1]); B.tri(B.vert(e.x0, high, e.z0, up, trim), B.vert(c[0][0], high, c[0][1], up, trim), B.vert(c[1][0], high, c[1][1], up, trim)); }
      if (!e.parapet) return;
      const a = B.vert(e.x0, high, e.z0, up, trim), b = B.vert(e.x1, high, e.z1, up, trim), d = B.vert(c[1][0], high, c[1][1], up, trim);
      const far = B.vert(next[0][0], high, next[0][1], up, trim);
      B.quad(a, b, far, d);
      face(next[0], c[1]); // drawn backwards, so that it looks onto the roof
      B.parapetEdges?.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, y: high });
    }));
  }
}

// -- walls along the outline ----------------------------------------------------------------

// The edges of an outline loop. One that climbs from very low to high up is cut where it passes LOW_EAVE, so that its
// low end cannot take the windows off the high part and off the walls that share its facade.
function loopEdges(loop, base) {
  const n = loop.side.length, out = [], cut = base + LOW_EAVE;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, [y0, y1] = loop.y[i];
    const e = { x0: loop.xz[2 * i], z0: loop.xz[2 * i + 1], x1: loop.xz[2 * j], z1: loop.xz[2 * j + 1], y0, y1, face: loop.face[i], side: loop.side[i] };
    if (Math.min(y0, y1) < cut - SHARE && Math.max(y0, y1) > base + TALL_END) {
      const t = (cut - y0) / (y1 - y0), x = e.x0 + (e.x1 - e.x0) * t, z = e.z0 + (e.z1 - e.z0) * t;
      out.push({ ...e, x1: x, z1: z, y1: cut }, { ...e, x0: x, z0: z, y0: cut });
    } else out.push(e);
  }
  return out;
}

// The stretches of each loop that share one facade: neighbours on the same side of the outline that stand on one eave.
// A level edge belongs to it when its height is within SHARE of the eave. A sloping one (the edge of a gable) belongs to
// whatever it rises from without a step, so that a gable over several roof faces has one facade under it.
function facadeGroups(roof, base) {
  const groups = [];
  for (const loop of roof.loops) {
    let g = null;
    for (const e of loopEdges(loop, base)) {
      const { y0, y1 } = e, low = Math.min(y0, y1), sloped = Math.abs(y1 - y0) > SHARE;
      e.sloped = sloped;
      const length = Math.hypot(e.x1 - e.x0, e.z1 - e.z0), bare = low < base + LOW_EAVE - SHARE;
      let join = false;
      // a wall with room for windows never shares a facade with one that may have none
      if (g && g.side === e.side && g.bare === bare) {
        const continuous = Math.abs(g.edges.at(-1).y1 - y0) <= SHARE;
        if (sloped) join = continuous && (low >= g.eave - SHARE || g.edges.every((o) => o.sloped));
        else join = continuous && Math.abs(low - g.eave) <= SHARE;
        // the short flat top of a gable is part of the gable: its own cornice would be a stub in the air
        if (!join && !sloped && continuous && low > g.eave && length < CLIPPED && g.edges.at(-1).sloped) { e.sloped = true; join = true; }
      }
      if (!join) {
        g = { side: e.side, bare, eave: low, length: 0, edges: [] };
        groups.push(g);
      }
      g.eave = Math.min(g.eave, low);
      g.length += length;
      g.edges.push(e);
    }
  }
  return groups;
}

// The height of the main facade: the wall top that holds the greatest length of the outline.
function mainEave(groups) {
  let best = 0, most = -1;
  for (const g of groups) {
    const length = groups.reduce((sum, o) => (Math.abs(o.eave - g.eave) <= SHARE ? sum + o.length : sum), 0);
    if (length > most) { most = length; best = g.eave; }
  }
  return best;
}

// Stretches of one run of windows. A level one is facade up to its roof line, with the cornice along it. A sloping one is
// facade up to `eave` and plain wall above, without a cornice: that runs along eaves only. A negative top says so.
function drawRun(B, run, eave, col, kind, style, v0) {
  const L = run.reduce((sum, p) => sum + Math.hypot(p.x1 - p.x0, p.z1 - p.z0), 0);
  const { style: st, u } = bays(style, L);
  let s = u;
  for (const p of run) {
    const next = s + Math.hypot(p.x1 - p.x0, p.z1 - p.z0);
    if (!p.sloped) {
      panel(B, p.x0, p.z0, p.x1, p.z1, p.a0, p.a1, p.b0, p.b1, col, kind, st, s, next, v0, p.b0, p.b1);
    } else {
      const m0 = Math.min(p.b0, Math.max(p.a0, eave + p.lift)), m1 = Math.min(p.b1, Math.max(p.a1, eave + p.lift));
      const t = v0 - (eave + p.lift - v0); // comes out as minus the height of the eave above v0
      panel(B, p.x0, p.z0, p.x1, p.z1, p.a0, p.a1, m0, m1, col, kind, st, s, next, v0, t, t);
      panel(B, p.x0, p.z0, p.x1, p.z1, m0, m1, p.b0, p.b1, col, PLAIN, st, s, next, v0, p.b0, p.b1);
    }
    s = next;
  }
}

// The floor height under a low eave: lowered, down to 2.4 m, where the building's own would leave the wall without a row
// of windows. The shader draws a row when 60% of the window fits under the cornice: 0.6 m and 0.612 floors in all.
function fitted(style, height) {
  const room = (height - 0.6) / 0.613;
  return style[1] > 0 && room >= 2.4 && room < style[0] ? [room, ...style.slice(1)] : style;
}

function drawOutline(B, rec, groups, gaps, lift, parapets, col, style) {
  const { base, foot } = rec;
  for (const g of groups) {
    let run = [], raised = false;
    const floors = fitted(style, g.eave - base);
    const flush = () => { if (run.length) drawRun(B, run, g.eave, col, FACADE, floors, base); run = []; };
    for (const e of g.edges) {
      const extra = lift + (parapets.has(e) ? PARAPET_H : 0);
      const dx = e.x1 - e.x0, dz = e.z1 - e.z0, len2 = dx * dx + dz * dz;
      const top = (x, z) => e.y0 + ((e.y1 - e.y0) * ((x - e.x0) * dx + (z - e.z0) * dz)) / len2 + extra;
      for (const s of segmentSpans(e.x0, e.z0, e.x1, e.z1, gaps)) {
        if (s.raised !== raised) { flush(); raised = s.raised; }
        const a = raised ? (ceilingAt(gaps, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2) ?? foot) : foot;
        const b0 = top(s.x0, s.z0), b1 = top(s.x1, s.z1);
        run.push({ ...s, a0: Math.min(a, b0), a1: Math.min(a, b1), b0, b1, lift, sloped: e.sloped });
      }
    }
    flush();
  }
}

// -- walls between parts --------------------------------------------------------------------

// Stretches that carry on straight from one another, among those tall enough for windows.
function partRuns(steps) {
  const at = numbering().point;
  const tall = steps.filter((s) => Math.min(...s.hi) - Math.max(...s.lo) >= PART_WALL_H);
  const from = new Map(tall.map((s) => [at(s.x0, s.z0), s]));
  const straight = (a, b) => {
    const ax = a.x1 - a.x0, az = a.z1 - a.z0, bx = b.x1 - b.x0, bz = b.z1 - b.z0;
    // a step at the top needs its own bays as much as one at the foot does, or it would cut a window in half
    return ax * bx + az * bz > 0.995 * Math.hypot(ax, az) * Math.hypot(bx, bz) && Math.abs(Math.max(...a.lo) - Math.max(...b.lo)) <= SHARE
      && Math.abs(a.hi[1] - b.hi[0]) <= SHARE;
  };
  const next = new Map(), led = new Set();
  for (const s of tall) {
    const n = from.get(at(s.x1, s.z1));
    if (n && !led.has(n) && straight(s, n)) { next.set(s, n); led.add(n); }
  }
  return tall.filter((s) => !led.has(s)).map((first) => {
    const run = [first];
    while (next.has(run.at(-1))) run.push(next.get(run.at(-1)));
    return run;
  }).filter((run) => run.reduce((sum, s) => sum + Math.hypot(s.x1 - s.x0, s.z1 - s.z0), 0) >= PART_WALL_L);
}

function drawParts(B, rec, lift, parapets, col, style) {
  const { base, roof } = rec;
  const extra = (s) => lift + (parapets.has(s) ? PARAPET_H : 0);
  const piece = (s) => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, a0: s.lo[0] + lift, a1: s.lo[1] + lift, b0: s.hi[0] + extra(s), b1: s.hi[1] + extra(s), lift, sloped: Math.abs(s.hi[1] - s.hi[0]) > SHARE });
  const windowed = new Set();
  // what stands on a parking deck (canopies, stair heads) is not floors with windows
  for (const run of rec.kind === 'parking' ? [] : partRuns(roof.steps)) {
    for (const s of run) windowed.add(s);
    // floors are counted from the highest point of the lower roof, so that it cuts no window
    const floor = Math.max(...run.map((s) => Math.max(...s.lo))) + lift;
    const eave = Math.min(...run.map((s) => Math.min(...s.hi) + extra(s) - lift));
    drawRun(B, run.map(piece), eave, col, UPPER, style, floor);
  }
  for (const s of roof.steps) {
    if (windowed.has(s)) continue;
    const p = piece(s);
    panel(B, p.x0, p.z0, p.x1, p.z1, p.a0, p.a1, p.b0, p.b1, col, PLAIN, NO_STYLE, 0, 0, base, p.b0, p.b1);
  }
}

// -- the building ---------------------------------------------------------------------------

// What has to be known of a roof before the facade's rhythm can be chosen: the stretches of wall that share a facade, and
// the height of the main one.
export function facadesOf(roof, base) {
  const groups = facadeGroups(roof, base);
  return { groups, height: mainEave(groups) };
}

// Roof faces, outline walls, walls between parts and parapets of one building. facades is facadesOf(rec.roof), lift
// raises the whole roof a little, gaps carry their ceilings, colours is { wall, roof, trim } and style the facade's
// [floor height, window width, bay width, 0].
export function addRoofed(B, rec, facades, gaps, lift, colours, style) {
  const { roof, base } = rec;
  const parapets = Math.abs(ringArea(rec.rings[0])) > PARAPET_AREA ? parapetsOf(roof) : { has: () => false, regions: [] };
  for (const { xz, y, normal } of roof.faces) {
    const at = y.map((h, i) => B.vert(xz[2 * i], h + lift, xz[2 * i + 1], normal, colours.roof));
    // Wound by the corners' order seen from above, not by the face's normal: a sliver of a face that is not quite flat
    // can lie so far off that normal that it would be turned over, and leave a pinhole.
    for (const [a, b, c] of triangulate(xz.map(dm))) B.roofTri(at[a], at[b], at[c]);
  }
  drawOutline(B, rec, facades.groups, gaps, lift, parapets, colours.wall, style);
  drawParts(B, rec, lift, parapets, colours.wall, style);
  drawParapets(B, parapets.regions, lift, base, colours.trim);
}
