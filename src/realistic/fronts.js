// fronts.js (Realistic): the street fronts downtown. One hand-written entry (fronts-data.js) says what a front is; this
// builds it into the tile's own mesh: the generated wall is kept above the shop storey and restyled, brought to the real
// flat top, and cut away below, where the ground floor is drawn here from the pavement up. Nothing here is solid, and no
// colour is chosen here: entries name keys of styles/realistic.js. Pure, no DOM.
//
// Along a front, s runs from its left end to its right end as seen from the street, o out from the wall, y is world height.
import { panel, rgb, UPPER } from '../world/batch.js';
import { segmentSpans } from '../shared/tiledata.js';
import { PARAPET_H } from '../world/roofs.js';
import { LEVEL, OUT, SIDE } from './batch.js';
import { LAYER } from './rules.js';
import { frame } from './parts.js';
import style from '../styles/realistic.js';
import theatre, { DOORWAY } from './fronts-theatre.js';

const NEAR_EDGE = 0.6;                  // m an outline edge may lie off the wall an entry names
const PLANE = 0.1;                      // m between two edges that are still one plane
const MARGIN = 0.25;                    // m of wall the shader leaves at each side of a shop window
const RECESS = 0.9, RECESS_SMOOTH = 0.4, RECESS_W = 1.3, DOOR_W = 1, DOOR_H = 2.5, LEAF_H = 2.3;
const SPLIT = 6, FALL = 0.2;            // m: a shop window longer than this, or over ground falling more, is split
const SNAP = 0.3;                       // m: a unit that would end this close to a piece's end ends there
const LOW = 2.52;                       // m over the pavement: nothing lower reaches more than 0.25 m out
const AWNING_OUT = 1.2;
// window types of the shader (material.js) by name, with the sill and height they give a window, as shares of `floor`
const TYPES = { sash: [1, 0.28, 0.52], dark: [3, 0.24, 0.56], hall: [2, 0.22, 0.62], tall: [5, 0, 0], blank: [0, 0, 0] };
// how far each cornice stands out and how high it is
const CORNICE = { band: [0.15, 0.25], deep: [0.45, 0.5], bracket: [0.45, 0.5] };
const BLOCK_GAP = 0.8, MOST_BLOCKS = 16;

const colour = (key) => {
  if (!style.fronts[key]) throw new Error(`fronts: no colour ${key}`);
  return rgb(style.fronts[key]);
};
const paint = (key, layer = LAYER.plaster) => ({ col: colour(key), layer: key === 'shingle' ? LAYER.shingle : layer });

export function frontsById(list) {
  const map = new Map();
  for (const e of list) {
    if (!map.has(e.id)) map.set(e.id, []);
    map.get(e.id).push(e);
  }
  return map;
}

// The outline edges a front's walls lie on, one piece for each plane, left to right: { pieces: [{ lx, lz, rx, rz, nx, nz,
// len, s0 }], len }, with s0 where the piece starts along the whole front. Null when a wall is not found.
export function frontLine(entry, rec) {
  const ring = rec.rings[0], n = ring.length, pieces = [];
  for (const [lx, lz, rx, rz] of entry.walls) {
    const L = Math.hypot(rx - lx, rz - lz), tx = (rx - lx) / L, tz = (rz - lz) / L, nx = -tz, nz = tx;
    const along = (x, z) => (x - lx) * tx + (z - lz) * tz, out = (x, z) => (x - lx) * nx + (z - lz) * nz;
    const edges = [];
    for (let i = 0; i < n; i += 2) {
      const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const ex = (bz - az) / len, ez = (ax - bx) / len; // the way wall() faces
      if (ex * nx + ez * nz < 0.99 || Math.abs(out(ax, az)) > NEAR_EDGE || Math.abs(out(bx, bz)) > NEAR_EDGE) continue;
      const lo = Math.min(along(ax, az), along(bx, bz)), hi = Math.max(along(ax, az), along(bx, bz));
      if (Math.min(hi, L) - Math.max(lo, 0) <= (hi - lo) / 2) continue; // an edge that runs on past the wall's end
      edges.push({ ax, az, bx, bz, nx: ex, nz: ez, len });
    }
    if (!edges.length) return null;
    edges.sort((a, b) => b.len - a.len);
    const planes = [];
    for (const e of edges) {
      let p = planes.find((q) => e.nx * q.nx + e.nz * q.nz >= 0.999 && [[e.ax, e.az], [e.bx, e.bz]].every(([x, z]) => Math.abs(x * q.nx + z * q.nz - q.c) <= PLANE));
      if (!p) planes.push((p = { nx: e.nx, nz: e.nz, c: e.ax * e.nx + e.az * e.nz, ends: [] }));
      p.ends.push([e.ax, e.az], [e.bx, e.bz]);
    }
    const found = planes.map(({ nx: px, nz: pz, ends }) => {
      // from its first corner to its last, not along the longest edge's line: at a corner that lies a few centimetres
      // off that line, what is drawn flat would not meet the side wall, and the sky would show between them
      const s = ends.map(([x, z]) => x * pz - z * px);
      const [ax, az] = ends[s.indexOf(Math.min(...s))], [bx, bz] = ends[s.indexOf(Math.max(...s))], len = Math.hypot(bx - ax, bz - az);
      return { lx: ax, lz: az, rx: bx, rz: bz, nx: (az - bz) / len, nz: (bx - ax) / len, len };
    });
    found.sort((a, b) => along(a.lx, a.lz) - along(b.lx, b.lz));
    pieces.push(...found);
  }
  let len = 0;
  for (const p of pieces) { p.s0 = len; len += p.len; }
  return { pieces, len };
}

// The record a building is drawn from. A front that asks for a flat block gets one, the top of its parapets at the
// front's own, so that nothing of a scanned roof is left to stand past it or to dip under it.
export function frontRecord(rec, entries) {
  const e = entries.find((x) => x.flat);
  return e ? { ...rec, roof: null, top: rec.base + e.top - PARAPET_H } : rec;
}

// The building's dress with the front's materials, and no door or porch by rule.
export function frontDress(dress, entries) {
  const [e] = entries;
  const wall = e.wall ? { wall: colour(e.wall[1]), wallLayer: LAYER[e.wall[0]] } : {};
  const trim = e.trim ? { trim: colour(e.trim), trimLayer: paint(e.trim).layer } : {};
  const windows = e.windows ? { windowType: TYPES[e.windows][0] } : {};
  // under a plain roof the scan's eaves and chimney would be flattened with it, and stick out at the corners as tabs
  const bare = entries.some((x) => x.roof) ? { eave: 0, chimney: false } : {};
  return { ...dress, ...wall, ...trim, ...windows, ...bare, door: null, porch: false };
}

// -- one piece of a front --------------------------------------------------------------------

// The frame of parts.js, turned round so that s runs left to right from the piece's left end.
function face(B, piece, paving) {
  const { nx, nz, len } = piece;
  const S = frame(B, { x: (piece.lx + piece.rx) / 2, z: (piece.lz + piece.rz) / 2, nx, nz }, paving);
  const h = len / 2;
  const at = (s, y, o) => S.at(h - s, y, o);
  return {
    piece, len, at,
    paving: (s, o = 0.6) => S.ground(h - s, o),
    // an upright rectangle at o, seen from outside
    quad: (s0, s1, y0, y1, o, what) => S.pane(h - s1, h - s0, y0, y1, o, what),
    box: (s0, s1, y0, y1, o0, o1, what, skip) => S.box(h - s1, h - s0, y0, y1, o0, o1, what, skip),
    // any flat face: four corners of [s, y, o], seen from the side that `toward` [ds, dy, do] points to
    face: ([p0, p1, p2, p3], [ds, dy, dout], what) => S.face(at(...p0), at(...p1), at(...p2), at(...p3), [-ds, dy, dout], what),
    // a face that leans a little off the wall, lit as the wall is
    flat: (points, what) => B.quad3(...points.map((p) => at(...p)), [nx, 0, nz], what.col, what.layer),
    // a box along a line that may slope, from (s0, y0) to (s1, y1): h high, from o0 to o1 out
    slope(s0, y0, s1, y1, high, o0, o1, what, skip) {
      const a = at(s0, y0, o0), b = at(s1, y1, o0);
      B.box(a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], [0, high, 0], [nx * (o1 - o0), 0, nz * (o1 - o0)], what.col, what.layer, skip);
    },
  };
}

// How high the drawn wall of this building stands along a piece: top(s), and the places where it may bend. Read from the
// wall triangles of the building, which are the last in the batch.
function profile(B, from, piece) {
  const { I } = B, tris = [], breaks = [0, piece.len];
  for (let k = I.length - 3; k >= 0 && I[k] >= from; k -= 3) {
    const t = [];
    for (let j = 0; j < 3; j++) { const p = B.onPiece(I[k + j], piece); if (p) t.push(p); }
    if (t.length === 3) { tris.push(t); for (const [s] of t) if (s > 0.01 && s < piece.len - 0.01) breaks.push(s); }
  }
  breaks.sort((a, b) => a - b);
  const top = (s) => {
    let high = -Infinity;
    for (const t of tris) {
      for (let j = 0; j < 3; j++) {
        const [a, ya] = t[j], [b, yb] = t[(j + 1) % 3];
        if (s < Math.min(a, b) - 1e-4 || s > Math.max(a, b) + 1e-4) continue;
        high = Math.max(high, Math.abs(b - a) < 1e-6 ? Math.max(ya, yb) : ya + ((yb - ya) * Math.max(0, Math.min(1, (s - a) / (b - a)))));
      }
    }
    return high;
  };
  const spans = [];
  for (let i = 1; i < breaks.length; i++) {
    const a = breaks[i - 1], b = breaks[i];
    if (b - a < 0.05) continue;
    const ya = top(a + 0.002), yb = top(b - 0.002);
    if (ya > -Infinity && yb > -Infinity) spans.push([a, b, ya, yb]);
  }
  return { top, spans, low: Math.min(Infinity, ...spans.flatMap(([, , a, b]) => [a, b])) };
}

// -- the ground floor ------------------------------------------------------------------------

// Panes of small glass over a shop window: the bars of the shader's transom are too coarse for these.
function transomGrid(F, s0, s1, y0, y1) {
  const bar = paint('frame'), n = Math.max(1, Math.round((s1 - s0) / 0.42));
  F.quad(s0, s1, y0 - 0.025, y0 + 0.025, 0.012, bar);
  F.quad(s0, s1, y1 - 0.04, y1, 0.012, bar);
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0 - 0.03) * k) / n;
    F.quad(s, s + 0.03, y0, y1, 0.014, bar);
  }
}

// A glazed run: the shader's shop window on a panel of its own, split where it is long or the pavement falls, so that
// each part stands on its own paving and looks into its own room.
function glazed(B, F, { dress, c, wall, unit, detail }, s0, s1) {
  const L = s1 - s0;
  const heights = [0, 0.25, 0.5, 0.75, 1].map((k) => F.paving(s0 + L * k));
  const n = Math.max(1, Math.ceil(L / SPLIT - 0.01), Math.ceil((Math.max(...heights) - Math.min(...heights)) / FALL - 0.01));
  const w = L / n;
  for (let k = 0; k < n; k++) { // k counts from the right, the way u runs
    const b = s1 - k * w, a = b - w, v0 = F.paving((a + b) / 2), high = c.cut - v0;
    const p = F.at(b, 0, 0), q = F.at(a, 0, 0);
    B.dress = { ...dress, windowType: 4 };
    B.layer = wall.layer;
    panel(B, p[0], p[2], q[0], q[2], c.foot, c.foot, c.cut, c.cut, wall.col, UPPER, [high, 0, w, n * w], k * w, (k + 1) * w, v0, c.cut + 0.6, c.cut + 0.6);
    B.layer = null;
    B.dress = dress;
    if (unit.bulkhead) F.box(a, b, v0 - 0.35, v0 + 0.55, 0, 0.06, paint(unit.bulkhead), 'back bottom');
    const head = Math.min(2.7, high - 0.4);
    if (detail && unit.transom === 'grid' && head > 1.6) transomGrid(F, a + MARGIN, b - MARGIN, v0 + head - 0.5, v0 + head);
  }
}

// A door's two leaves or one, with glass, standing at o.
function leaves(F, dress, s0, s1, floor, high, o) {
  const n = s1 - s0 > 1.1 ? 2 : 1, w = (s1 - s0) / n, wood = paint('darkWood'), glass = dress.glass;
  for (let k = 0; k < n; k++) {
    const a = s0 + k * w + 0.03, b = a + w - 0.06;
    F.quad(a, b, floor, floor + high, o, wood);
    F.quad(a + 0.1, b - 0.1, floor + 0.35, floor + high - 0.12, o + 0.008, glass);
  }
}

// The door bay of a recess: two cheeks, a ceiling, a floor with its step face, a back wall and the door. Nothing behind
// it is drawn, so every side is closed.
function recess(F, { dress, c, wall, detail }, s0, s1) {
  const deep = detail ? RECESS : RECESS_SMOOTH;
  const floor = Math.max(...[s0, (s0 + s1) / 2, s1].flatMap((s) => [F.paving(s, 0.05), F.paving(s, 0.6)])) + 0.01;
  const head = Math.min(floor + DOOR_H, c.cut - 0.1), frameCol = paint('frame'), stone = paint('greyStone', LAYER.concrete);
  F.quad(s0, s1, head, c.cut, 0, wall);
  F.face([[s0, c.foot, 0], [s0, c.foot, -deep], [s0, head, -deep], [s0, head, 0]], [1, 0, 0], wall);
  F.face([[s1, c.foot, 0], [s1, c.foot, -deep], [s1, head, -deep], [s1, head, 0]], [-1, 0, 0], wall);
  F.face([[s0, head, 0], [s1, head, 0], [s1, head, -deep], [s0, head, -deep]], [0, -1, 0], wall);
  F.face([[s0, floor, 0], [s1, floor, 0], [s1, floor, -deep], [s0, floor, -deep]], [0, 1, 0], stone);
  F.quad(s0, s1, c.foot, floor, 0, stone);
  F.quad(s0, s1, c.foot, head, -deep, frameCol);
  leaves(F, dress, s0 + 0.07, s1 - 0.07, floor, Math.min(LEAF_H, head - floor - 0.08), -deep + 0.015);
}

// A door flush in the wall, in a casing of the trim or the unit's own colour. A tall one has a light over its leaves,
// and a unit may set a pale stone over it.
function door(F, { dress, c, wall, unit }, s0, s1) {
  const floor = Math.max(F.paving(s0, 0.05), F.paving(s1, 0.05)) + 0.01, high = Math.min(unit.high ?? 2.2, c.cut - floor - 0.25);
  const trim = unit.casing ? paint(unit.casing) : { col: dress.trim, layer: dress.trimLayer }, leaf = high > 2.6 ? high - 0.55 : high;
  F.quad(s0, s1, c.foot, c.cut, 0, wall);
  F.box(s0, s0 + 0.09, floor, floor + high, 0, 0.05, trim, 'back bottom top');
  F.box(s1 - 0.09, s1, floor, floor + high, 0, 0.05, trim, 'back bottom top');
  F.box(s0, s1, floor + high, floor + high + 0.12, 0, 0.05, trim, 'back');
  leaves(F, dress, s0 + 0.09, s1 - 0.09, floor, leaf, 0.015);
  if (leaf < high) {
    F.quad(s0 + 0.09, s1 - 0.09, floor + leaf, floor + high, 0.015, dress.glass);
    F.box(s0, s1, floor + leaf, floor + leaf + 0.08, 0, 0.05, trim, 'back');
  }
  if (unit.plaque) {
    c.tablet = [floor + high + 0.45, floor + high + 0.95]; // for the name that hangs over it
    F.box(s0, s1, ...c.tablet, 0, 0.05, paint(unit.plaque), 'back');
  }
}

// A round head over an opening from s0 to s1 that ends at y: the half disc in `fill` and a ring round it.
function arch(F, s0, s1, y, o, fill, ring, detail) {
  const mid = (s0 + s1) / 2, r = (s1 - s0) / 2, n = detail ? 10 : 8; // fewer and a round head reads as a pointed one
  const p = (k, radius, out) => { const a = (Math.PI * k) / n; return [mid - radius * Math.cos(a), y + radius * Math.sin(a), out]; };
  for (let k = 0; k < n; k++) {
    F.face([[mid, y, o], p(k, r, o), p(k + 1, r, o), [mid, y, o]], [0, 0, 1], fill);
    F.face([p(k, r, o + 0.02), p(k, r + 0.14, o + 0.02), p(k + 1, r + 0.14, o + 0.02), p(k + 1, r, o + 0.02)], [0, 0, 1], ring);
  }
}

// Glazing bars over an opening from s0 to s1 and from the sill to the spring line at `head`; where the head is round they
// go on up into it, the uprights to the curve and one bar across at the spring line and each pane's height above.
function glazing(F, s0, s1, sill, head, o, bar, round) {
  const w = s1 - s0, r = w / 2, mid = s0 + r, upright = Math.max(2, Math.round(w / 0.45)), across = Math.max(1, Math.round((head - sill) / 0.55));
  const step = (head - sill) / across;
  for (let i = 0; i <= upright; i++) {
    const a = s0 + ((w - 0.04) * i) / upright, over = round ? Math.sqrt(Math.max(0, r * r - (a + 0.02 - mid) ** 2)) : 0;
    F.quad(a, a + 0.04, sill, head + over, o, bar);
  }
  for (let y = sill + step; y < head + (round ? r - 0.15 : -0.1); y += step) {
    const half = y > head + 0.01 ? Math.sqrt(r * r - (y - head) ** 2) : r;
    F.quad(mid - half, mid + half, y - 0.02, y + 0.02, o + 0.002, bar);
  }
  if (round) F.quad(s0, s1, head - 0.02, head + 0.02, o + 0.002, bar);
}

function arches(F, { dress, c, detail, unit }, s0, s1) {
  const n = unit.count ?? Math.max(1, Math.round((s1 - s0) / 2)), bay = (s1 - s0) / n, w = Math.min(unit.wide ?? 1.3, bay - 0.4);
  if (!n || w < 0.5) return;
  const trim = { col: dress.trim, layer: dress.trimLayer };
  for (let k = 0; k < n; k++) {
    const a = s0 + bay * k + (bay - w) / 2, floor = F.paving(a + w / 2), sill = floor + (unit.sill ?? 0.55);
    const head = Math.min(floor + (unit.head ?? 2.3), c.cut - (unit.flat ? (unit.band ? 0.6 : 0.2) : w / 2 + 0.2));
    F.quad(a, a + w, sill, head, 0.015, dress.glass);
    F.box(a - 0.08, a + w + 0.08, sill - 0.1, sill, 0, 0.08, trim, 'back');
    if (unit.flat) F.box(a - 0.08, a + w + 0.08, head, head + 0.12, 0, 0.08, trim, 'back');
    else arch(F, a, a + w, head, 0.015, dress.glass, trim, detail);
    if (!unit.bars || !detail) continue;
    glazing(F, a, a + w, sill, head, 0.022, trim, !unit.flat);
  }
}

// -- awnings ---------------------------------------------------------------------------------

// A flat or dome awning from s0 to s1: its profile is a list of [o, y] from the wall outward and down. ext0 and ext1 push
// the outer edge past the ends, where an awning turns a corner.
function canopy(F, s0, s1, line, valance, col, stripe, ext0 = 0, ext1 = 0) {
  const out = line.at(-1)[0] || 1;
  const left = (o) => s0 - (ext0 * o) / out, right = (o) => s1 + (ext1 * o) / out;
  const n = stripe ? Math.max(1, Math.round((s1 - s0) / 0.35)) : 1;
  const cloth = [{ col: col.col, layer: col.layer }, stripe ?? col];
  for (let i = 0; i < n; i++) {
    const at = (o, k) => left(o) + ((right(o) - left(o)) * k) / n, what = cloth[i % 2];
    for (let j = 1; j < line.length; j++) {
      const [o0, y0] = line[j - 1], [o1, y1] = line[j];
      F.face([[at(o0, i), y0, o0], [at(o0, i + 1), y0, o0], [at(o1, i + 1), y1, o1], [at(o1, i), y1, o1]], [0, o1 - o0, y0 - y1], what);
    }
    const [o, y] = line.at(-1);
    if (valance) F.face([[at(o, i), y - valance, o], [at(o, i + 1), y - valance, o], [at(o, i + 1), y, o], [at(o, i), y, o]], [0, 0, 1], what);
  }
  const low = line.at(-1)[1] - valance, [o, y] = line.at(-1);
  // the underside, the back of the valance and the two ends, each seen from both sides where it can be
  F.face([[s0, low, 0], [s1, low, 0], [right(o), low, o], [left(o), low, o]], [0, -1, 0], col);
  if (valance) F.face([[left(o), low, o - 0.01], [right(o), low, o - 0.01], [right(o), y, o - 0.01], [left(o), y, o - 0.01]], [0, 0, -1], col);
  for (const [end, way] of [[left, -1], [right, 1]]) {
    for (let j = 1; j < line.length; j++) {
      const [o0, y0] = line[j - 1], [o1, y1] = line[j];
      // the first three corners give the face its way, so they may not be the two of a dome's tip, which meet
      const quad = [[end(o0), y0, o0], [end(o0), low, o0], [end(o1), low, o1], [end(o1), y1, o1]];
      F.face(quad, [way, 0, 0], col);
      F.face(quad, [-way, 0, 0], col);
    }
  }
}

// How far out an awning may reach: the pavement has to go on under it, not drop off a kerb.
function reachOut(F, s0, s1) {
  let out = AWNING_OUT;
  while (out > 0.5 && [s0, (s0 + s1) / 2, s1].some((s) => F.paving(s, out + 0.1) < F.paving(s, 0.4) - 0.09)) out -= 0.2;
  return out;
}

// The pavement along the side wall under a turned awning, under its outer edge and by the wall.
function sideHeights({ F }, side, reach, paving) {
  const { piece } = F, way = side < 0 ? -1 : 1;
  const [cx, cz] = side < 0 ? [piece.lx, piece.lz] : [piece.rx, piece.rz];
  const sx = way * (piece.rx - piece.lx) / piece.len, sz = way * (piece.rz - piece.lz) / piece.len;
  return [-AWNING_OUT, 0, reach / 2, reach].flatMap((d) => [0.6, AWNING_OUT].map((o) => paving(cx - piece.nx * d + sx * o, cz - piece.nz * d + sz * o)));
}

// One run over the unit's parts (one for each piece of wall it lies on), all at one height and reaching out alike, short
// of the unit's own ends only.
function awning(B, ctx, unit, parts, ends) {
  const { c, detail } = ctx, { kind } = unit.awning;
  // a wrap turns a corner only where its unit stands at that end of the front; elsewhere it is a flat awning
  const side = unit.awning.side ?? (ends.first ? -1 : 1);
  const turning = kind === 'wrap' && (side < 0 ? ends.first : ends.last) ? (side < 0 ? parts[0] : parts.at(-1)) : null;
  // a turned awning stands over the side street's pavement too, which may be higher than the front's
  const along = turning ? sideHeights(turning, side, Math.min(2.5, unit.awning.reach ?? 2.5), ctx.paving) : [];
  const floor = Math.max(...along, ...parts.flatMap(({ F, a, b }) => [F.paving(a), F.paving((a + b) / 2), F.paving(b)]));
  const out = Math.min(...parts.map(({ F, a, b }) => reachOut(F, a, b)));
  const run = { floor, out, side };
  parts.forEach((part, k) => {
    const inset = kind === 'dome' ? 0.1 : kind === 'pent' ? 0 : 0.08;
    awningPart(B, ctx, unit, part, { ...run, turns: part === turning, in0: k ? 0 : inset, in1: k < parts.length - 1 ? 0 : inset });
  });
}

function awningPart(B, ctx, unit, { F, a: s0, b: s1 }, { floor, out, side, turns, in0, in1 }) {
  const { c, dress, detail, paving } = ctx, { kind } = unit.awning;
  const col = paint(unit.awning.colour, kind === 'pent' ? LAYER.metal : LAYER.plaster);
  const stripe = detail && unit.awning.stripe ? paint(unit.awning.stripe) : null;
  if (kind === 'pent') { // a sloped roof over the shop storey
    canopy(F, s0, s1, [[0.02, c.cut + 0.4], [0.7, c.cut - 0.15]], 0.12, col, null);
    return;
  }
  const low = floor + LOW;
  if (kind === 'dome') {
    const high = Math.min(0.85, c.cut - low - 0.05), n = detail ? 4 : 2;
    if (high < 0.3) return;
    const line = Array.from({ length: n + 1 }, (_, k) => { const a = (Math.PI * k) / (2 * n); return [0.02 + out * Math.sin(a), low + high * Math.cos(a)]; });
    canopy(F, s0 + in0, s1 - in1, line, 0, col, stripe);
    return;
  }
  const front = low + 0.25, top = Math.max(front + 0.2, Math.min(floor + 3.3, c.cut - (unit.band ? 0.47 : 0.05)));
  const line = [[0.02, top], [out, front]];
  if (!turns) { canopy(F, s0 + in0, s1 - in1, line, 0.25, col, stripe); return; }
  // round the corner at the unit's end of the front and a little way along the side wall
  const { piece } = F;
  canopy(F, side < 0 ? s0 : s0 + in0, side < 0 ? s1 - in1 : s1, line, 0.25, col, stripe, side < 0 ? out : 0, side > 0 ? out : 0);
  const [cx, cz] = side < 0 ? [piece.lx, piece.lz] : [piece.rx, piece.rz];
  const sx = side < 0 ? -(piece.rx - piece.lx) / piece.len : (piece.rx - piece.lx) / piece.len, sz = side < 0 ? -(piece.rz - piece.lz) / piece.len : (piece.rz - piece.lz) / piece.len;
  const reach = Math.min(2.5, unit.awning.reach ?? 2.5), bx = cx - piece.nx * reach, bz = cz - piece.nz * reach;
  // seen from the side street, its left end is the corner on the right side of the front and the far end on the left
  const turned = side < 0 ? { lx: bx, lz: bz, rx: cx, rz: cz } : { lx: cx, lz: cz, rx: bx, rz: bz };
  const G = face(B, { ...turned, nx: sx, nz: sz, len: reach }, paving);
  canopy(G, 0, reach, line, 0.25, col, stripe, side > 0 ? out : 0, side < 0 ? out : 0);
}

function mansard(F, c, s0, s1, floor) {
  const low = floor + LOW + 0.12, top = c.cut + 0.35;
  canopy(F, s0, s1, [[0.04, top], [0.55, low]], 0.12, paint('shingle'), null);
}

// Where a unit's one door stands: { part, a, w }, in the part its place falls in, or else the widest, never across two
// pieces of wall. Null for no door, or none wide enough.
function doorPlace(unit, parts, s0, s1) {
  const w = unit.wide && unit.shop === 'wall' ? unit.wide : unit.shop === 'recess' ? RECESS_W : DOOR_W;
  if (unit.door == null) return null;
  // a door at one end keeps a little wall beside it
  const room = (L) => Math.min(MARGIN, (L - w) / 2);
  const s = unit.door < 0 ? s0 + room(s1 - s0) + w / 2 : unit.door > 0 ? s1 - room(s1 - s0) - w / 2 : (s0 + s1) / 2;
  const fits = parts.filter(({ a, b }) => b - a >= w);
  const part = fits.find(({ F, a, b }) => s >= F.piece.s0 + a && s <= F.piece.s0 + b) ?? fits.sort((p, q) => q.b - q.a - (p.b - p.a))[0];
  if (!part) return null;
  const r = room(part.b - part.a);
  return { part, w, a: Math.max(part.a + r, Math.min(part.b - r - w, s - part.F.piece.s0 - w / 2)) };
}

// Where the doors of a front stand on the ground: [[x0, z0, x1, z1]], left to right as seen from the street. The theatre's
// is its deep doorway.
export function doorways(entry, rec) {
  const line = frontLine(entry, rec);
  if (!line) return [];
  const faces = line.pieces.map((piece) => ({ piece, len: piece.len }));
  const point = (p, s) => [p.lx + ((p.rx - p.lx) * s) / p.len, p.lz + ((p.rz - p.lz) * s) / p.len];
  const across = (p, a, w) => [...point(p, a), ...point(p, a + w)];
  if (entry.extras.includes('theatre')) {
    const a = (line.len - DOORWAY) / 2, p = line.pieces.find((q) => a + DOORWAY / 2 <= q.s0 + q.len) ?? line.pieces.at(-1);
    return [across(p, a - p.s0, DOORWAY)];
  }
  return layUnits(entry.units, faces, line.len).flatMap(({ unit, from, to }) => {
    const parts = faces.map((F) => ({ F, a: Math.max(0, from - F.piece.s0), b: Math.min(F.len, to - F.piece.s0) })).filter(({ a, b }) => b - a > 1e-6);
    const way = parts.length ? doorPlace(unit, parts, from, to) : null;
    return way ? [across(way.part.F.piece, way.a, way.w)] : [];
  });
}

// A stone base from a to b, 0.9 m high: its top runs with the pavement, in short lengths, not in level steps.
function stoneBase(F, foot, a, b, what) {
  const n = Math.max(1, Math.ceil((b - a) / 2)), O = 0.05;
  const at = (k) => { const s = a + ((b - a) * k) / n; return [s, F.paving(s) + 0.9]; };
  for (let k = 0; k < n; k++) {
    const [s0, y0] = at(k), [s1, y1] = at(k + 1);
    F.face([[s0, foot, O], [s1, foot, O], [s1, y1, O], [s0, y0, O]], [0, 0, 1], what);
    F.face([[s0, y0, 0], [s1, y1, 0], [s1, y1, O], [s0, y0, O]], [0, 1, 0], what);
  }
  for (const [[s, y], way] of [[at(0), -1], [at(n), 1]]) F.face([[s, foot, 0], [s, foot, O], [s, y, O], [s, y, 0]], [way, 0, 0], what);
}

// One unit of the ground floor, from s0 to s1 along the front. A unit over several pieces of wall is still one: one door,
// one awning run, one band and one porch step; only what is flat on the wall is cut at the piece ends. ends says whether
// it is the first or last of the front, joins whether its band runs on into the unit on either side.
function unitFront(B, faces, ctx, unit, s0, s1, ends, joins) {
  const { dress, c, detail } = ctx;
  const parts = faces.map((F) => ({ F, a: Math.max(0, s0 - F.piece.s0), b: Math.min(F.len, s1 - F.piece.s0) })).filter(({ a, b }) => b - a > 1e-6);
  if (!parts.length) return;
  const wall = unit.wall ? { col: colour(unit.wall[1]), layer: LAYER[unit.wall[0]] } : ctx.wall;
  const all = { ...ctx, wall, unit };
  const glass = unit.shop === 'panes' || unit.shop === 'recess' || unit.shop === 'mansard';
  const way = doorPlace(unit, parts, s0, s1);
  const floor = Math.max(...parts.flatMap(({ F, a, b }) => [F.paving(a), F.paving(b)]));
  for (const [k, part] of parts.entries()) {
    const { F } = part, runs = [[part.a, part.b]], first = k === 0, last = k === parts.length - 1;
    if (way?.part === part) {
      const { a, w } = way;
      (unit.shop === 'recess' ? recess : door)(F, all, a, a + w);
      if (unit.shop === 'arches') {
        const under = Math.max(F.paving(a), F.paving(a + w)), trim = { col: dress.trim, layer: dress.trimLayer };
        const wide = unit.wide ?? w - 0.18, mid = a + w / 2, head = Math.min(under + (unit.head ?? 2.3), c.cut - wide / 2 - 0.15);
        if (head > under + 2.45) F.quad(mid - wide / 2, mid + wide / 2, under + 2.36, head, 0.055, dress.glass);
        arch(F, mid - wide / 2, mid + wide / 2, head, 0.055, dress.glass, trim, detail);
        if (unit.bars && detail) glazing(F, mid - wide / 2, mid + wide / 2, head > under + 2.45 ? under + 2.36 : head, head, 0.062, trim, true);
      }
      runs.splice(0, 1, [part.a, a], [a + w, part.b]);
    }
    for (const [a, b] of runs) {
      if (b - a < 1e-6) continue;
      if (glass && b - a >= 0.75) { glazed(B, F, all, a, b); continue; }
      F.quad(a, b, c.foot, c.cut, 0, wall);
      // a stone base, on a wall that is not a glass one
      if (unit.bulkhead && !glass) stoneBase(F, c.foot, a, b, paint(unit.bulkhead));
      if (unit.shop === 'arches') arches(F, all, a, b);
      if (unit.shop === 'boarded' && b - a > 0.8) {
        const under = F.paving((a + b) / 2);
        F.quad(a + 0.25, b - 0.25, under + 0.5, Math.min(under + 2.7, c.cut - 0.2), 0.02, paint('tan'));
      }
    }
    if (unit.shop === 'porch' && way?.part === part) {
      const under = F.paving((part.a + part.b) / 2);
      F.box(part.a + (first ? 0.1 : 0), part.b - (last ? 0.1 : 0), under - 0.3, under + 0.16, 0, 0.24, dress.step, 'back bottom');
    }
    if (unit.shop === 'mansard') mansard(F, c, part.a, part.b, floor);
    if (unit.band) {
      const a = part.a + (first && !joins.left ? 0.06 : 0), b = part.b - (last && !joins.right ? 0.06 : 0);
      F.box(a, b, c.cut - 0.45, c.cut, 0, 0.1, paint(unit.band), 'back');
    }
  }
  if (unit.awning) awning(B, all, unit, parts, ends);
}

// The units in place along the front: each from and to, an end that falls close to a piece's end moved onto it, so that
// no slot and no sliver of a unit is left there.
function layUnits(units, faces, len) {
  const marks = faces.flatMap((F) => [F.piece.s0, F.piece.s0 + F.len]);
  const snap = (s) => marks.find((m) => Math.abs(s - m) < SNAP) ?? s;
  const total = units.reduce((sum, u) => sum + u.w, 0);
  let s = 0, from = 0;
  return units.map((unit, k) => {
    s += (unit.w / total) * len;
    const to = k === units.length - 1 ? len : snap(s), laid = { unit, from, to };
    from = to;
    return laid;
  }).filter(({ from: a, to: b }) => b - a > 1e-6);
}

// The passages that reach the front, as stretches { from, to, top } along it: nothing of the ground floor is drawn in
// one, up to its ceiling. Cut where addBuilding cuts the walls.
function openings(rec, pieces) {
  return rec.gaps.flatMap((g) => pieces.flatMap(({ lx, lz, rx, rz, s0 }) => segmentSpans(lx, lz, rx, rz, [g]).filter((s) => s.raised).map((s) => (
    { from: s0 + Math.hypot(s.x0 - lx, s.z0 - lz), to: s0 + Math.hypot(s.x1 - lx, s.z1 - lz), top: g.ceil ?? rec.base + g.c }))));
}

// What of a to b no opening takes, left to right.
function between(a, b, open) {
  let runs = [[a, b]];
  for (const { from, to } of open) runs = runs.flatMap(([u, v]) => [[u, Math.min(v, from)], [Math.max(u, to), v]].filter(([p, q]) => q - p > 0.01));
  return runs;
}

// The wall over an opening, from its ceiling to where the generated wall starts again, with the unit's board on it.
function lintel(faces, ctx, unit, a, b, open) {
  const { c } = ctx, wall = unit.wall ? { col: colour(unit.wall[1]), layer: LAYER[unit.wall[0]] } : ctx.wall;
  for (const { from, to, top } of open) {
    if (top >= c.cut) continue;
    for (const F of faces) {
      const u = Math.max(a, from, F.piece.s0) - F.piece.s0, v = Math.min(b, to, F.piece.s0 + F.len) - F.piece.s0;
      if (v - u < 0.01) continue;
      F.quad(u, v, top, c.cut, 0, wall);
      if (unit.band) F.box(u, v, Math.max(top, c.cut - 0.45), c.cut, 0, 0.1, paint(unit.band), 'back');
    }
  }
}

// -- above the shop storey -------------------------------------------------------------------

// The windows of a group: where each one's middle is along the front, and its sill and head, row by row.
function windows(g, len, datum, top) {
  const [type, sill, tall] = TYPES[g.type];
  const count = g.count ?? Math.max(1, Math.floor((len - 1) / g.bay));
  const start = (g.at ?? 0.5) * len - (count * g.bay) / 2;
  const rows = [];
  for (let r = 0; type && r < (g.rows ?? (type === 5 ? 1 : 20)); r++) {
    const base = datum + r * g.floor;
    const low = base + (type === 5 ? 1.1 : sill * g.floor), high = Math.min(low + (type === 5 ? 3.6 : tall * g.floor), top - 0.6);
    // the shader's own rule (material.js): a window with too little room under the top is not drawn
    if (high - low < (type === 5 ? 1 : 0.6 * tall * g.floor)) break;
    rows.push([low, high]);
  }
  return { type, count, start, mids: Array.from({ length: count }, (_, k) => start + (k + 0.5) * g.bay), rows };
}

// A group of windows on a panel of its own, 2 cm proud of the wall, which is left blank round it.
function group(B, F, ctx, g, w, s0, s1, datum, top) {
  const { dress, c } = ctx, bay = g.bay;
  const wall = g.wall ? { col: colour(g.wall[1]), layer: LAYER[g.wall[0]] } : ctx.wall;
  const y0 = Math.max(datum, c.cut), y1 = Math.min(top, datum + (g.rows ?? (w.rows.length || 1)) * g.floor);
  if (y1 - y0 < 0.3) return;
  const O = 0.022, p = F.at(s1, 0, O), q = F.at(s0, 0, O);
  B.dress = { ...dress, windowType: w.type };
  B.layer = wall.layer;
  panel(B, p[0], p[2], q[0], q[2], y0, y0, y1, y1, wall.col, UPPER, [g.floor, g.wide, bay, w.count * bay], 0, s1 - s0, datum, top, top);
  B.layer = null;
  B.dress = dress;
  // its edges slope back to the wall and are lit as it is: a square edge shows as a dark line
  const E = 0.14;
  F.flat([[s0 - E, y0 - E, 0], [s0, y0, O], [s0, y1, O], [s0 - E, y1 + E, 0]], wall);
  F.flat([[s1 + E, y0 - E, 0], [s1, y0, O], [s1, y1, O], [s1 + E, y1 + E, 0]], wall);
  F.flat([[s0 - E, y0 - E, 0], [s1 + E, y0 - E, 0], [s1, y0, O], [s0, y0, O]], wall);
  F.flat([[s0 - E, y1 + E, 0], [s1 + E, y1 + E, 0], [s1, y1, O], [s0, y1, O]], wall);
}

// What stands on a window: a round head, a small awning.
function dressings(F, ctx, g, w, mid) {
  const { dress, detail } = ctx, a = mid - g.wide / 2, b = mid + g.wide / 2, o = 0.034; // well off the panel, which is 0.022 out
  for (const [low, high] of w.rows) {
    if (g.arch) {
      const trim = { col: dress.trim, layer: dress.trimLayer };
      arch(F, a, b, high, o, dress.glass, trim, detail);
      if (detail) {
        F.quad(mid - 0.02, mid + 0.02, high, high + g.wide / 2, o + 0.008, trim);
        F.quad(a, b, high - 0.02, high + 0.02, o + 0.01, trim);
      }
    }
    if (g.awning) {
      const col = paint(g.awning.colour), y = high + (g.arch ? g.wide / 2 : 0.15);
      const n = g.awning.kind === 'dome' ? (detail ? 4 : 2) : 1;
      const line = Array.from({ length: n + 1 }, (_, k) => {
        const t = (Math.PI * k) / (2 * n);
        return g.awning.kind === 'dome' ? [0.05 + 0.45 * Math.sin(t), y - 0.55 + 0.6 * Math.cos(t)] : [0.05 + 0.5 * k, y + 0.05 - 0.4 * k];
      });
      canopy(F, a - 0.08, b + 0.08, line, g.awning.kind === 'dome' ? 0 : 0.1, col, null);
    }
  }
}

// The porch of a deck: posts under it against the wall, within a quarter of a metre, and above head height posts at its
// outer edge under a sloped roof whose eave is at `eave`.
function deckPorch(F, s0, s1, y, out, eave, what, roof) {
  for (const s of [s0 + 0.02, s1 - 0.16]) { // none in the middle, where the doors are
    F.box(s, s + 0.14, F.paving(s) - 0.1, y - 0.14, 0.06, 0.24, what, 'top bottom');
    F.box(s, s + 0.14, y, eave, out - 0.16, out - 0.02, what, 'top bottom');
  }
  F.box(s0, s1, eave - 0.14, eave, out - 0.16, out - 0.02, what);
  canopy(F, s0, s1, [[0.02, eave + 0.45], [out + 0.1, eave]], 0.1, roof, null);
}

// A slab with a rail and its bars round three sides, above head height: an iron balcony, or a wooden deck. The bars are
// square, so that they are there from both sides.
function balcony(F, s0, s1, y, detail, out = 0.7, iron = paint('frame')) {
  F.box(s0, s1, y - 0.14, y, 0, out, iron, 'back');
  F.box(s0, s1, y + 0.92, y + 0.98, out - 0.05, out, iron);
  for (const s of [s0, s1 - 0.05]) F.box(s, s + 0.05, y + 0.92, y + 0.98, 0, out - 0.05, iron, 'front back');
  const bar = (s, o) => F.box(s, s + 0.03, y, y + 0.93, o, o + 0.03, iron, 'top bottom');
  const n = detail ? Math.round((s1 - s0) / 0.16) : 3;
  for (let k = 0; k <= n; k++) bar(s0 + ((s1 - s0 - 0.03) * k) / n, out - 0.04);
  const deep = detail ? 4 : 2;
  for (let k = 1; k < deep; k++) for (const s of [s0 + 0.01, s1 - 0.04]) bar(s, ((out - 0.04) * k) / deep);
}

// What reaches behind the wall's face stands a centimetre past a front's ends: flush, it would flicker against the side wall.
const pastEnds = (F, a, b) => [a < 0.01 ? a - 0.01 : a, b > F.len - 0.01 ? b + 0.01 : b];

// The parapet where the drawn wall is lower than the real flat top T: a face a little proud of the wall, one behind it and
// its two ends. The coping closes it from above. It reaches down over the shade the shader lays under a wall's top, which
// is as far as no window reaches (0.6 m).
function screen(F, ctx, spans, T) {
  const { wall } = ctx, O = 0.012, BACK = -0.15, OVER = 0.45, E = 0.1;
  for (const [from, to, ya, yb] of spans) {
    if (Math.min(ya, yb) > T - 0.02) continue;
    const [a, b] = pastEnds(F, from, to);
    const l = Math.min(ya, T) - OVER, r = Math.min(yb, T) - OVER;
    F.face([[a, l, O], [b, r, O], [b, T, O], [a, T, O]], [0, 0, 1], wall);
    F.face([[a, l, BACK], [b, r, BACK], [b, T, BACK], [a, T, BACK]], [0, 0, -1], wall);
    F.flat([[a, l - E, 0], [b, r - E, 0], [b, r, O], [a, l, O]], wall);
    F.face([[a, l, BACK], [a, l, O], [a, T, O], [a, T, BACK]], [-1, 0, 0], wall);
    F.face([[b, r, BACK], [b, r, O], [b, T, O], [b, T, BACK]], [1, 0, 0], wall);
  }
}

// The stretches of side wall that lowerTop brought down with the front and that stood higher than its top: { piece, a, b }
// along a piece of their own, for a coping. fronts are the walls that get a coping of their own.
function sides(B, from, rec, pieces, fronts, T) {
  const ring = rec.rings[0], n = ring.length, found = [];
  for (let i = 0; i < n; i += 2) {
    const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    // seen from outside its wall, the edge's second corner is the left one
    const piece = { lx: bx, lz: bz, rx: ax, rz: az, nx: (bz - az) / len, nz: (ax - bx) / len, len };
    const off = (p, x, z) => (x - p.lx) * p.nx + (z - p.lz) * p.nz, along = (p, x, z) => (x - p.lx) * p.nz - (z - p.lz) * p.nx;
    if (fronts.some((p) => piece.nx * p.nx + piece.nz * p.nz > 0.99 && Math.abs(off(p, ax, az)) < PLANE + 0.05 && Math.abs(off(p, bx, bz)) < PLANE + 0.05
      && Math.min(p.len, along(p, ax, az)) - Math.max(0, along(p, bx, bz)) > 0.05)) continue;
    // the part of the edge behind each front, as shares of its length
    const runs = [];
    for (const p of pieces) {
      let lo = 0, hi = 1;
      for (const [f, min, max] of [[off, -LEVEL, OUT], [along, -SIDE, p.len + SIDE]]) {
        const u = f(p, bx, bz), v = f(p, ax, az);
        if (Math.abs(v - u) < 1e-6) { if (u < min || u > max) hi = -1; continue; }
        const t = [(min - u) / (v - u), (max - u) / (v - u)].sort((x, y) => x - y);
        lo = Math.max(lo, t[0]); hi = Math.min(hi, t[1]);
      }
      if ((hi - lo) * len > 0.05) runs.push([lo * len, hi * len]);
    }
    runs.sort((x, y) => x[0] - y[0]);
    const joined = [];
    for (const r of runs) {
      if (joined.length && r[0] <= joined.at(-1)[1]) joined.at(-1)[1] = Math.max(joined.at(-1)[1], r[1]);
      else joined.push(r);
    }
    if (!joined.length) continue;
    const { top } = profile(B, from, piece);
    for (const [a, b] of joined) {
      if (![0.02, 0.5, 0.98].some((k) => top(a + (b - a) * k) > T + 0.02)) continue;
      // past a corner, to meet the coping round it
      found.push({ piece, a: a < 0.01 ? -0.07 : a, b: b > len - 0.01 ? len + 0.07 : b });
    }
  }
  return found;
}

// The cornice along the top. spans are stretches [s0, s1, y0, y1] of the line it follows.
function cornice(F, ctx, kind, spans) {
  const { dress, detail } = ctx, trim = { col: dress.trim, layer: dress.trimLayer };
  const [out, high] = CORNICE[kind];
  for (const [a, b, ya, yb] of spans) {
    F.slope(a, ya - high, b, yb - high, high, 0, out, trim, 'back');
    // a thinner step under a deep one, so that it does not read as a plank
    if (high > 0.3) F.slope(a, ya - high - 0.14, b, yb - high - 0.14, 0.14, 0, out * 0.45, trim, 'back top');
  }
  if (kind !== 'bracket' || !detail) return;
  const [a, b, ya, yb] = [spans[0][0], spans.at(-1)[1], spans[0][2], spans.at(-1)[3]];
  const n = Math.min(MOST_BLOCKS, Math.floor((b - a) / BLOCK_GAP));
  for (let k = 0; k < n; k++) {
    const s = a + ((b - a) * (k + 0.5)) / n, span = spans.find(([p, q]) => s >= p && s <= q);
    const y = (span ? span[2] + ((span[3] - span[2]) * (s - span[0])) / (span[1] - span[0]) : Math.min(ya, yb)) - high - 0.14;
    F.box(s - 0.06, s + 0.06, y - 0.25, y, 0, out * 0.66, trim, 'back top');
  }
}

// A gable over the middle of the front, above the line y.
function gable(F, ctx, s, wide, rise, y) {
  const { dress, wall } = ctx, trim = { col: dress.trim, layer: dress.trimLayer }, a = s - wide / 2, b = s + wide / 2;
  F.face([[a, y - 0.04, 0.03], [b, y - 0.04, 0.03], [s, y + rise, 0.03], [s, y + rise, 0.03]], [0, 0, 1], wall);
  F.face([[a, y - 0.04, -0.15], [b, y - 0.04, -0.15], [s, y + rise, -0.15], [s, y + rise, -0.15]], [0, 0, -1], wall);
  F.slope(a, y - 0.04, s, y + rise, 0.16, -0.17, 0.12, trim);
  F.slope(s, y + rise, b, y - 0.04, 0.16, -0.17, 0.12, trim);
}

// A glazed door or window in a casing of the trim, flat on a wall.
function casement(F, { dress }, s0, s1, y0, y1, o = 0) {
  const trim = { col: dress.trim, layer: dress.trimLayer };
  F.quad(s0, s1, y0, y1, o + 0.03, dress.glass);
  F.box(s0 - 0.09, s0, y0, y1, o + 0.012, o + 0.07, trim, 'back');
  F.box(s1, s1 + 0.09, y0, y1, o + 0.012, o + 0.07, trim, 'back');
  F.box(s0 - 0.09, s1 + 0.09, y1, y1 + 0.1, o + 0.012, o + 0.08, trim, 'back');
}

// The storey that keeps its height behind a lowered front: its face, 3 m back, is carried up to the parapets of its side
// walls, so that their cut ends do not stand up as tabs, with a coping along it and a row of windows.
function setBack(faces, B, ctx, { count, wide }, wall) {
  const y = Math.max(...B.parapetEdges.map((e) => e.y)), deck = y - PARAPET_H, o = -LEVEL, high = 0.18; // parts.js' coping
  const trim = { col: ctx.dress.trim, layer: ctx.dress.trimLayer };
  const head = deck - 0.4, sill = Math.max(ctx.c.T + 0.35, head - 1.6);
  for (const F of faces) {
    // from the front's own top: a scanned roof may be lower behind one end, and the sky would show under the parapet
    F.box(0.005, F.len - 0.005, ctx.c.T - 0.05, y, o - 0.29, o + 0.01, wall, 'bottom top');
    F.box(-0.12, F.len + 0.12, y, y + high, o - 0.3, o + 0.12, trim);
    if (head - sill < 0.6) continue;
    for (let k = 0; k < count; k++) {
      const s = (F.len * (k + 0.5)) / count;
      casement(F, ctx, s - wide / 2, s + wide / 2, sill, head, o + 0.012);
      F.box(s - wide / 2 - 0.12, s + wide / 2 + 0.12, sill - 0.1, sill, o + 0.012, o + 0.1, trim, 'back');
    }
  }
}

// The walls under a pediment: the rearmost of them, on whose plane its triangle stands, and the bays forward of it.
function forward(pieces, p, len) {
  const [a, b] = p.span.map((share) => share * len);
  const spanned = pieces.filter((q) => Math.min(b, q.s0 + q.len) - Math.max(a, q.s0) >= 0.05);
  const out = (q, of) => (q.lx - of.lx) * of.nx + (q.lz - of.lz) * of.nz;
  const back = spanned.reduce((best, q) => (out(q, best) < 0 ? q : best));
  return { spanned, back, out: (q) => out(q, back), bays: spanned.filter((q) => out(q, back) > 0.3) };
}

// A temple front's pediment over `span`: one triangle from the eave line `from` to `peak`, over whatever jagged roof
// line is drawn behind it, an entablature under it, raking boards and pilasters. The triangle is flat on the rearmost
// wall; the entablature follows each wall, and a bay that stands forward has a ledge on top that runs back to it.
function pediment(faces, ctx, p, len) {
  const { mid } = ctx.c, what = paint(p.colour), rake = paint(p.rake, LAYER.metal);
  const [a, b] = p.span.map((share) => share * len), y = mid + p.from, top = mid + p.peak, m = (a + b) / 2;
  const line = (s) => top - ((top - y) * Math.abs(s - m)) / (m - a);
  const { spanned, back, out, bays } = forward(faces.map((F) => F.piece), p, len);
  const R = faces.find((F) => F.piece === back);
  // the roof behind a forward bay is lowered 3 m back from it, so the gable is that deep and no slot is seen behind it
  // over a plain roof it reaches back to the block behind it, which stands clear of it on a wall that is not square
  const deep = ctx.entry.roof ? 0.4 : bays.length ? LEVEL - Math.min(...bays.map(out)) + 0.1 : 0.1;
  const cuts = [a, m, b];
  for (let k = 1; k < cuts.length; k++) {
    const u = cuts[k - 1] - back.s0, v = cuts[k] - back.s0, yu = line(cuts[k - 1]), yv = line(cuts[k]);
    // the first three corners give a face its way, so they start away from the end where the triangle runs out
    const ring = [[u, y], [v, y], [v, yv], [u, yu]], turned = yv - y < 0.01 ? [ring[3], ring[0], ring[1], ring[2]] : ring;
    for (const [o, way] of [[0.12, 1], [-deep, -1]]) R.face(turned.map(([s, h]) => [s, h, o]), [0, 0, way], what);
    R.slope(u, yu - 0.1, v, yv - 0.1, 0.25, -deep - 0.02, 0.22, rake);
  }
  for (const piece of spanned) {
    const F = faces.find((f) => f.piece === piece), lo = Math.max(a, piece.s0) - piece.s0, hi = Math.min(b, piece.s0 + F.len) - piece.s0;
    F.box(lo, hi, y - 1, y, 0, 0.18, what, 'back');
    F.box(lo, hi, y, y + 0.1, bays.includes(piece) ? -out(piece) : 0.12, 0.3, rake, 'back');
  }
  if (p.vents) {
    for (const s of [m - 0.45, m + 0.25]) R.quad(s - back.s0, s - back.s0 + 0.2, top - 1.9, top - 1.35, 0.14, paint('frame'));
  }
  for (const share of p.pilasters) {
    const s = share * len, F = faces.find((f) => s <= f.piece.s0 + f.len) ?? faces.at(-1), local = s - F.piece.s0;
    F.box(local - 0.22, local + 0.22, F.paving(local) - 0.2, y - 1, 0, 0.18, what, 'back bottom top');
  }
}

// A porch along the whole front: a shallow roof on posts that stand against the wall, at the given shares of the length
// so that they miss the windows, with a rail between them except at the door in the middle. Posts and rail keep within a
// quarter of a metre of the wall, as nothing here is solid.
function porch(faces, ctx, { out, colour: key, rail, posts }, len) {
  const roof = paint(key), white = { col: ctx.dress.trim, layer: ctx.dress.trimLayer }, iron = paint(rail);
  const floor = Math.max(...faces.flatMap((F) => [F.paving(0), F.paving(F.len)])), eave = floor + LOW + 0.18;
  const places = posts.map((share) => share * len), apart = ctx.detail ? 0.24 : 0.4;
  for (const F of faces) {
    const { s0 } = F.piece;
    canopy(F, 0.02, F.len - 0.02, [[0.02, eave + 0.55], [out, eave]], 0, roof, null);
    F.box(0.02, F.len - 0.02, eave - 0.16, eave, out - 0.08, out, white);
    F.box(0.02, F.len - 0.02, eave - 0.3, eave - 0.1, 0, 0.24, white, 'back');
    for (const [k, at] of places.entries()) {
      const s = Math.max(0, Math.min(F.len - 0.18, at - s0 - 0.09));
      if (at >= s0 && at <= s0 + F.len) F.box(s, s + 0.18, F.paving(s) - 0.1, eave - 0.1, 0.06, 0.24, white, 'top bottom');
      const next = places[k + 1];
      if (next == null || (at < len / 2 && next > len / 2)) continue;
      const a = Math.max(0.02, at - s0), b = Math.min(F.len - 0.02, next - s0);
      if (b - a < 0.3) continue;
      F.box(a, b, floor + 0.85, floor + 0.93, 0.16, 0.22, iron);
      for (let x = a + apart; x < b - 0.05; x += apart) F.box(x, x + 0.035, F.paving(x) + 0.1, floor + 0.86, 0.17, 0.205, iron, 'top bottom');
    }
  }
}

// An outside stair drawn flat on a wall, no farther out than a front may reach: treads and a rail climbing from the
// pavement at the first share of `at` to `rise` over it at the second.
function stair(faces, ctx, { at: [from, to], rise, colour: key }, len) {
  const what = paint(key), s = from * len, F = faces.find((f) => s <= f.piece.s0 + f.len) ?? faces.at(-1);
  const a = s - F.piece.s0, b = Math.min(F.len, to * len - F.piece.s0), floor = F.paving(a);
  const n = ctx.detail ? Math.round(rise / 0.22) : Math.round(rise / 0.44), run = (b - a) / n, up = rise / n;
  for (let k = 0; k < n; k++) F.box(a + run * k, a + run * (k + 1), floor + up * (k + 1) - 0.07, floor + up * (k + 1), 0, 0.24, what, 'back');
  F.slope(a, floor - 0.1, b, floor + rise - 0.1, 0.24, 0.18, 0.23, what);
  F.slope(a, floor + 0.95, b, floor + rise + 0.95, 0.09, 0.18, 0.24, what);
  for (let k = 0; k <= 4; k++) {
    const x = a + ((b - a - 0.07) * k) / 4, y = floor + (rise * (x - a)) / (b - a);
    F.box(x, x + 0.07, y - 0.05, y + 0.95, 0.17, 0.23, what, 'top bottom');
  }
}

// A plain roof where the scan's shapes would make the house odd: the whole building comes down to `top`, stretches
// of it lower still, and clean blocks under gables stand on it. s and o are measured in the first piece's frame.
function plainRoof(B, from, F, roof, mid, wall) {
  const p = F.piece, tx = (p.rx - p.lx) / p.len, tz = (p.rz - p.lz) / p.len, deep = { level: 100, out: 50 };
  B.lowerTop(from, p, mid + roof.top, wall, { ...deep, side: 100 });
  for (const { s: [a, b], top } of roof.low ?? []) {
    B.lowerTop(from, { lx: p.lx + tx * a, lz: p.lz + tz * a, nx: p.nx, nz: p.nz, len: b - a }, mid + top, wall, { ...deep, side: 0 });
  }
}

// The blocks of a plain roof: drawn after every lowering and restyling, so that neither touches them.
function plainBlocks(F, roof, mid, wall, ctx) {
  const { dress } = ctx, trim = { col: dress.trim, layer: dress.trimLayer };
  const what = { col: colour(roof.colour), layer: LAYER[roof.layer] };
  for (const g of roof.gables) {
    const [a, b] = g.s, [front, back] = g.o, top = mid + g.peak, eave = mid + g.eave, foot = mid + g.from;
    // the storey under it, from the lid up; a hair behind the walls that are there
    F.quad(a, b, foot, eave, front - 0.02, wall);
    F.face([[a, foot, back], [b, foot, back], [b, eave, back], [a, eave, back]], [0, 0, -1], wall);
    for (const [s, way] of [[a, -1], [b, 1]]) F.face([[s, foot, front - 0.02], [s, foot, back], [s, eave, back], [s, eave, front - 0.02]], [way, 0, 0], wall);
    for (const s of g.windows ?? []) {
      casement(F, ctx, s - 0.45, s + 0.45, eave - 1.6, eave - 0.3, front - 0.02);
      F.quad(s - 0.45, s + 0.45, eave - 0.98, eave - 0.92, front + 0.02, trim);
    }
    if (g.ridge === 'across') { // the ridge runs back from the street, so a gable faces it
      const m = (a + b) / 2;
      F.face([[a, eave, front], [m, top, front], [m, top, back], [a, eave, back]], [eave - top, m - a, 0], what);
      F.face([[b, eave, front], [b, eave, back], [m, top, back], [m, top, front]], [top - eave, b - m, 0], what);
      // over the storey's own face: further out, a ledge would be left open from below, and the sky would show
      for (const [o, way] of [[front - 0.02, 1], [back, -1]]) F.face([[a, eave, o], [b, eave, o], [m, top, o], [m, top, o]], [0, 0, way], wall);
      F.slope(a, eave - 0.1, m, top - 0.1, 0.16, front - 0.04, front + 0.12, trim);
      F.slope(m, top - 0.1, b, eave - 0.1, 0.16, front - 0.04, front + 0.12, trim);
    } else {
      const m = (front + back) / 2;
      F.face([[a, eave, front], [b, eave, front], [b, top, m], [a, top, m]], [0, front - m, top - eave], what);
      F.face([[b, eave, back], [a, eave, back], [a, top, m], [b, top, m]], [0, m - back, eave - top], what);
      for (const [s, way] of [[a, -1], [b, 1]]) F.face([[s, eave, front], [s, eave, back], [s, top, m], [s, top, m]], [way, 0, 0], wall);
      F.box(a, b, eave - 0.14, eave, front - 0.02, front + 0.14, trim, 'back');
    }
  }
}

// -- the whole front -------------------------------------------------------------------------

// Builds one entry's front on the building that is in B from vertex `from` on. paving(x, z) is the walked surface. line
// is what frontLine gave. Gives the number of triangles added.
// others are the walls of the building's other fronts with a flat top: they cope those themselves.
// spaces, where given, gets a row a unit of what tools/signs.mjs needs to hang a name: { unit, from, to (along the
// front), band: [bottom, top] of its board or null, floor (the paving at its middle), sill (the lowest window over it),
// face(s) the piece at s, tablet: [bottom, top] of the stone over its door or null }; a hand-built part gives its own
// board instead: { unit, from, to, board: [bottom, top, out] }.
export function addFront(B, from, rec, entry, dress, { paving, detail, line = frontLine(entry, rec), others = [], spaces }) {
  if (!line) return 0;
  const before = B.I.length, { pieces, len } = line;
  const faces = pieces.map((p) => face(B, p, paving));
  const pieceAt = (s) => faces.find((F) => s <= F.piece.s0 + F.len + 1e-6) ?? faces.at(-1);
  const along = (s) => { const F = pieceAt(s); return F.paving(s - F.piece.s0); };
  const mid = along(len / 2);
  let highest = mid;
  for (let s = 0; s <= len; s += Math.min(1, len / 4)) highest = Math.max(highest, along(s));
  const T = entry.top == null ? null : mid + entry.top;

  // the flat roof behind the front, as drawn: the coping must stand clear of it, not level with it
  const roof = T === null ? 0 : Math.max(...pieces.flatMap((p) => profile(B, from, p).spans.flatMap(([, , a, b]) => [a, b])));
  const lid = T === null ? 0 : Math.abs(T + 0.08 - roof) < 0.05 ? roof + 0.05 : T + 0.08;
  const whole = entry.wall ? { col: colour(entry.wall[1]), layer: LAYER[entry.wall[0]] } : { col: dress.wall, layer: dress.wallLayer };
  if (entry.roof) plainRoof(B, from, faces[0], entry.roof, mid, whole);
  // a front may be of another material than the rest of its building
  const wall = entry.face ? { col: colour(entry.face[1]), layer: LAYER[entry.face[0]] } : whole;
  const beside = T === null ? [] : sides(B, from, rec, pieces, [...pieces, ...others], T);
  if (T !== null) for (const p of pieces) B.lowerTop(from, p, T, whole);
  // a bay that stands forward under a pediment ends at its entablature, so that the triangle behind it is whole
  if (entry.pediment) for (const p of forward(pieces, entry.pediment, len).bays) B.lowerTop(from, p, mid + entry.pediment.from, whole);
  const drawn = pieces.map((p) => profile(B, from, p));
  const lowest = Math.min(...drawn.map((d) => d.low));
  const cut = Math.max(Math.min(mid + entry.ground, lowest), highest + 2.6);
  const c = { cut, mid, T, foot: Math.min(rec.foot, mid - 1) };
  const ctx = { dress, entry, c, wall, detail, paving };

  // the wall above the shop storey: cut off below, and given its windows
  const hand = entry.extras.includes('theatre'); // the theatre's windows are its own
  const groups = (hand ? [] : entry.upper ?? []).filter((g) => TYPES[g.type][0]);
  const alone = groups.length === 1 && groups[0].rows == null;
  // over a stepped front, one group drawn in the walls has its bays on each wall by itself: none straddles a step
  const apart = alone && pieces.length > 1 && groups[0].count == null;
  const own = apart ? pieces.map((p) => {
    const [g] = groups, count = Math.max(Math.floor((p.len - 0.6) / g.bay), p.len >= g.wide + 0.6 ? 1 : 0);
    return windows({ ...g, at: 0.5, count }, p.len, mid + g.from, T ?? lowest);
  }) : null;
  for (const [i, p] of pieces.entries()) {
    B.cutBelow(from, p, cut);
    const F = faces[i];
    if (alone && !(apart && !own[i].count)) {
      const [g] = groups, w = apart ? own[i] : windows(g, len, mid + g.from, T ?? lowest);
      // u runs from right to left, from the right end of the run of bays
      const uStart = apart ? p.len - (w.start + w.count * g.bay) : len - (w.start + w.count * g.bay) - (len - p.s0 - p.len);
      B.restyle(from, p, { windowType: w.type, style: [g.floor, g.wide, g.bay, w.count * g.bay], datum: mid + g.from, uStart, ...wall });
    } else {
      B.restyle(from, p, { windowType: 0, style: [3.6, 0, 1, 0], datum: cut - 0.6, uStart: 0, ...wall });
    }
    if (T !== null) screen(F, ctx, drawn[i].spans, T);
  }

  // what a hand-built part takes over; it comes after the wall is cut and restyled, so that neither touches its panels
  const S = { ...faces[0], faces, len, ...c, top: T ?? lowest };
  const taken = (hand && theatre(S, B, dress, entry, { detail })) || {};

  // the windows' own panels and what stands on them
  const mids = [], sills = [];
  for (const g of groups) {
    const datum = mid + g.from;
    const sample = windows(g, len, datum, T ?? lowest);
    const F = pieceAt((g.at ?? 0.5) * len), { s0 } = F.piece;
    const a = Math.max(0.14, sample.start - s0), b = Math.min(F.len - 0.14, sample.start + sample.count * g.bay - s0);
    const top = T ?? Math.min(...[0, 0.25, 0.5, 0.75, 1].map((k) => drawn[faces.indexOf(F)].top(a + 0.01 + (b - a - 0.02) * k)));
    const w = windows(g, len, datum, top);
    if (!alone) group(B, F, ctx, g, w, a, b, datum, top);
    for (const [k, o] of (apart ? own : [w]).entries()) {
      const start = (apart ? pieces[k].s0 : 0) + o.start;
      if (o.rows.length) sills.push([start, start + o.count * g.bay, o.rows[0][0]]);
    }
    for (const s of apart ? own.flatMap((o, i) => o.mids.map((m) => pieces[i].s0 + m)) : w.mids) {
      mids.push(s);
      const G = pieceAt(s);
      dressings(G, ctx, g, w, s - G.piece.s0);
    }
  }

  // piers between the windows
  mids.sort((a, b) => a - b);
  for (const n of entry.piers ?? []) {
    if (n < 1 || n >= mids.length) continue;
    const s = (mids[n - 1] + mids[n]) / 2, F = pieceAt(s), local = s - F.piece.s0;
    F.box(local - 0.125, local + 0.125, cut, (T ?? lowest) - 0.12, 0, 0.1, entry.pierTrim ? { col: dress.trim, layer: dress.trimLayer } : wall, 'back bottom');
  }
  if (entry.extras.includes('balcony')) {
    const g = groups.find((x) => x.arch) ?? groups[0];
    if (g) {
      const w = windows(g, len, mid + g.from, T ?? lowest), F = pieceAt(w.mids[0]);
      const s = w.mids[0] - F.piece.s0, half = g.wide / 2 + 0.55;
      if (w.rows.length) balcony(F, s - half, s + half, w.rows[0][0], detail);
    }
  }

  // the ground floor, unit by unit
  if (!taken.ground) {
    const laid = layUnits(entry.units, faces, len), open = openings(rec, pieces);
    for (const [k, { unit, from: a, to: b }] of laid.entries()) {
      // neighbours with the same band make one board
      const joins = { left: laid[k - 1]?.unit.band === unit.band, right: laid[k + 1]?.unit.band === unit.band };
      // beside a passage a unit is drawn in what is left of it, with its door in the widest part
      const runs = between(a, b, open), widest = runs.reduce((best, r) => (!best || r[1] - r[0] > best[1] - best[0] ? r : best), null);
      c.tablet = null;
      for (const run of runs) {
        const [u, v] = run, ends = { first: k === 0 && u === a, last: k === laid.length - 1 && v === b };
        const beside = { left: u === a ? joins.left : true, right: v === b ? joins.right : true };
        unitFront(B, faces, ctx, run === widest ? unit : { ...unit, door: null }, u, v, ends, beside);
      }
      lintel(faces, ctx, unit, a, b, open);
      spaces?.push({
        unit: k, from: a, to: b, band: unit.band ? [cut - 0.45, cut] : null, floor: along((a + b) / 2), face: pieceAt,
        sill: Math.min(T ?? Infinity, ...sills.filter(([u, v]) => u < b && v > a).map(([, , y]) => y)),
        tablet: c.tablet,
      });
    }
  } else if (taken.board) {
    spaces?.push({ unit: 0, ...taken.board, face: pieceAt });
  }

  // the top: a cornice, and along a flat top its coping
  const trim = { col: dress.trim, layer: dress.trimLayer };
  for (const [i, F] of faces.entries()) {
    const at = entry.corniceAt == null ? T : mid + entry.corniceAt;
    const spans = T === null ? drawn[i].spans : [[0, F.len, at, at]];
    if (CORNICE[entry.cornice] && spans.length) cornice(F, ctx, entry.cornice, spans);
    // a wood-shingle slope from the flat top down, over the upper storey
    if (entry.cornice === 'mansard' && T !== null) canopy(F, 0, F.len, [[0.04, T], [0.45, T - 1.5]], 0.12, paint('shingle'), null);
    if (entry.cornice === 'pent') canopy(F, 0, F.len, [[0.02, cut + 0.5], [0.65, cut - 0.05]], 0.1, { ...trim, layer: LAYER.metal }, null);
    if (T !== null) F.box(...pastEnds(F, 0, F.len), T - 0.04, lid, -0.32, 0.07, trim);
  }
  // the side walls that came down keep a coping
  for (const { piece, a, b } of beside) face(B, piece, paving).box(a, b, T - 0.04, lid, -0.32, 0.125, trim);
  if (entry.roof) plainBlocks(faces[0], entry.roof, mid, whole, ctx);
  if (entry.back && T !== null && B.parapetEdges.length) setBack(faces, B, ctx, entry.back, whole);
  if (entry.pediment) pediment(faces, ctx, entry.pediment, len);
  if (entry.stair) stair(faces, ctx, entry.stair, len);
  if (entry.porch) porch(faces, ctx, entry.porch, len);
  if (entry.deck) {
    const { at: [from, to], y, out, colour: key, roof } = entry.deck, F = pieceAt(((from + to) / 2) * len);
    const a = Math.max(0, from * len - F.piece.s0), b = Math.min(F.len, to * len - F.piece.s0);
    balcony(F, a, b, mid + y, detail, out, paint(key));
    if (roof) deckPorch(F, a, b, mid + y, out, mid + roof.y, paint(key), paint(roof.colour, LAYER.shingle));
  }
  if (entry.extras.includes('gable')) {
    const g = entry.gable ?? {}, s = (g.at ?? 0.5) * len, F = pieceAt(s);
    const wide = Math.min(F.len, (g.wide ?? 0.5) * len), own = drawn[faces.indexOf(F)], c = s - F.piece.s0;
    let y = T ?? own.top(c);
    // on an eave of its own the gable stands on a false front, raised over a wall drawn too low for it
    if (g.eave != null) {
      y = mid + g.eave;
      const a = Math.max(0, c - wide / 2), b = Math.min(F.len, c + wide / 2);
      screen(F, ctx, [[a, b, own.top(a + 0.01), own.top(b - 0.01)]], y);
      if (g.door) casement(F, ctx, c - g.door.wide / 2, c + g.door.wide / 2, mid + g.door.from, mid + g.door.to);
    }
    gable(F, ctx, c, wide, g.rise ?? Math.min(2, wide / 4), y);
  }
  if (entry.extras.includes('fins')) {
    for (const [i, F] of faces.entries()) {
      const n = Math.max(1, Math.round(F.len / 1.2));
      for (let k = 0; k <= n; k++) {
        const s = ((F.len - 0.14) * k) / n;
        F.box(s, s + 0.14, cut, T ?? drawn[i].low, 0, 0.25, trim, 'back');
      }
    }
  }
  return (B.I.length - before) / 3;
}
