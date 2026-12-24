// gaps.mjs: paves what two paved surfaces leave between them when they nearly touch, and the small pockets they close in.
// Bake only.
//
// It works on what the records will draw, not on the net: a thinned line lies up to 0.15 m off its net line, and a
// strip of ground that narrow already shows. The paved surfaces are laid on a fine grid; a cell that no disc of
// GAP / 2 can reach without touching paving is a gap. Its outline is then pulled onto the edges beside it.
import { FLAG, SURFACE, decodeRoads, edgeRuns, netToRoads, offsetPoint, roadPaths, roadTiles, sample, sectionsOf } from '../../../src/shared/road.js';
import { pointInRing } from '../../../src/shared/poly.js';
import { TILE_SIZE } from '../../../src/shared/tilegrid.js';
import { tidyPolys } from './junctions.mjs';

const CELL = 0.15;         // m
const REACH = 4;           // cells: a gap narrower than twice this is paved, 1.2 m
const REACH2 = 20;          // cells squared: a little over REACH, or a slanted gap near the limit is paved only at its sides
const POCKET = 12;         // m2: ground closed in by paving all round, smaller than this, is paved
const STEP_MOST = 35;      // cm between the two sides of a gap: a little ramp there; more is a step, and stays
const POCKET_STEP = 45;    // cm across a pocket
const SMALLEST = 0.08;     // m2: less than this is the corner where two edges meet
const SNAP = 0.24;         // m from an outline corner to the edge it is pulled onto
const LAP = 0.07;          // m onto that paving, so that rounding to the record's grid leaves no hairline
const UNDER = 0.01;        // m under it, so that the two never flicker
const SIMPLE = 0.07, SIMPLE_Y = 0.025;
const HAIR = 0.32;         // m: a line of ground up to this wide is looked for along the edges themselves
const HAIR_LEAST = 0.012;  // m: even a crack of two centimetres shows as a line, the ground lying so far under
const HAIR_STEP = 0.5;
// Paving a little lower just beyond an edge leaves a slit under that edge, seen from a low eye: the lower paving is
// carried on under the edge, at its own height, so that nothing stands on either.
const RAMP_LEAST = 0.012, RAMP_MOST = 0.3; // m, the step
const TONGUE = 0.15, REACHES = 0.05; // m under the higher edge, and out over the lower paving
const SIGHT = 3; // and at least this many times the step under the edge: as far as a low eye sees in under it
const OVER = 0.015; // m: a fill vertex is no higher over the paving under it
const CHAIN = 0.3, RUN_MOST = 24; // m: between segments that carry on as one edge; the longest strip
const LAP_END = 0.35;      // m a strip may run past its own ends, so that the next one meets it
const LAP_JOINT = 0.16;    // m it runs past them in any case
const THIN = 0.2;          // m: the mean width under which a gap is a hairline
const PART = 80;           // cells: no polygon is longer or wider than this, 12 m

const NONE = -32768;

// Whether the ground paint lays asphalt at a point: it follows the roads' centre lines, past where the mesh ends.
function painted(strokes) {
  const SIDE = 16, cells = new Map();
  for (const s of strokes) {
    for (let i = Math.floor((Math.min(s.ax, s.bx) - s.half) / SIDE); i <= Math.floor((Math.max(s.ax, s.bx) + s.half) / SIDE); i++) {
      for (let j = Math.floor((Math.min(s.az, s.bz) - s.half) / SIDE); j <= Math.floor((Math.max(s.az, s.bz) + s.half) / SIDE); j++) {
        const k = i + ',' + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(s);
      }
    }
  }
  return (x, z) => (cells.get(Math.floor(x / SIDE) + ',' + Math.floor(z / SIDE)) ?? []).some(({ ax, az, bx, bz, half }) => {
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < half;
  });
}

// -- what is paved --------------------------------------------------------------------------

// The triangles [x, y, z] * 3 and outline segments of every paved surface on the ground, as the records draw them.
function drawn(net, joins) {
  const tris = [], segments = [], strokes = [];
  const segment = (a, b, inside, c) => {
    const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz);
    if (L < 1e-3) return;
    let nx = -dz / L, nz = dx / L;
    if (nx * (inside[0] - a[0]) + nz * (inside[1] - a[2]) < 0) { nx = -nx; nz = -nz; }
    segments.push({ a, b, nx, nz, c }); // n: onto the paving
  };
  for (const [key, record] of roadTiles(netToRoads(net, joins, []))) {
    const [tx, tz] = key.split('_').map(Number);
    const { edges, polys } = decodeRoads(record, tx, tz);
    for (const { k, w, pts } of roadPaths(record, { cut: true })) {
      if (k !== 'road') continue;
      const x = (i) => tx * TILE_SIZE + pts[i] / 10, z = (i) => tz * TILE_SIZE + pts[i + 1] / 10;
      for (let i = 0; i + 3 < pts.length; i += 2) strokes.push({ ax: x(i), az: z(i), bx: x(i + 2), bz: z(i + 2), half: w / 2 });
    }
    for (const e of edges) {
      if (e.flags & FLAG.BRIDGE) continue;
      const c = e.flags & FLAG.GRAVEL ? SURFACE.GRAVEL : e.flags & FLAG.CONCRETE ? SURFACE.CONCRETE : e.flags & FLAG.BRICK ? SURFACE.BRICK : SURFACE.ASPHALT;
      for (const [f, t] of edgeRuns(e)) {
        const from = Math.max(f, e.o[0]), to = Math.min(t, e.o[1]);
        if (to - from < 0.01) continue;
        const S = sectionsOf(e.line, from, to);
        const ends = S.map((s) => {
          const q = sample(e.line, s), l = offsetPoint(q, -q.hl), r = offsetPoint(q, q.hr);
          return [[l[0], q.y, l[1]], [r[0], q.y, r[1]], [q.x, q.z]];
        });
        for (let k = 0; k + 1 < S.length; k++) {
          const [l0, r0, m0] = ends[k], [l1, r1, m1] = ends[k + 1], mid = [(m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2];
          tris.push([l0, r0, r1], [l0, r1, l1]);
          segment(l0, l1, mid, c);
          segment(r0, r1, mid, c);
        }
        for (const [end, next] of [[0, 1], [S.length - 1, S.length - 2]]) segment(ends[end][0], ends[end][1], ends[next][2], c);
      }
    }
    for (const p of polys) {
      if (p.deck) continue;
      const v = (i) => [p.p[2 * i], p.y[i], p.p[2 * i + 1]], n = p.y.length;
      for (let i = 0; i + 2 < p.t.length; i += 3) tris.push([v(p.t[i]), v(p.t[i + 1]), v(p.t[i + 2])]);
      for (let i = 0; i < n; i++) {
        const a = v(i), b = v((i + 1) % n), L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
        let nx = -(b[2] - a[2]) / L, nz = (b[0] - a[0]) / L;
        if (!pointInRing(p.p, mid[0] + nx * 0.02, mid[1] + nz * 0.02)) { nx = -nx; nz = -nz; }
        segment(a, b, [mid[0] + nx, mid[1] + nz], p.c);
      }
    }
  }
  return { tris, segments, strokes };
}

// -- the grid -------------------------------------------------------------------------------

const cellKey = (i, j) => i * 1000003 + j;
const cellOf = (k) => { const i = Math.round(k / 1000003); return [i, k - i * 1000003]; };

const CHUNK = 1536;        // cells: the grid is laid a square at a time, to hold little of the town at once
const EDGE = 48;           // cells round a square that are laid with it, further than any gap or pocket reaches
const W = CHUNK + 2 * EDGE;

const DISC = [];
for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) if (i * i + j * j <= REACH2) DISC.push([i, j]);
const RING = DISC.map(([i, j]) => j * W + i);
const SIDES = [1, -1, W, -W];

// The squares of the grid that hold paving, with their triangles.
function squares(tris) {
  const out = new Map(), span = CHUNK * CELL, over = EDGE * CELL;
  for (const t of tris) {
    const [a, b, c] = t;
    for (let i = Math.floor((Math.min(a[0], b[0], c[0]) - over) / span); i <= Math.floor((Math.max(a[0], b[0], c[0]) + over) / span); i++) {
      for (let j = Math.floor((Math.min(a[2], b[2], c[2]) - over) / span); j <= Math.floor((Math.max(a[2], b[2], c[2]) + over) / span); j++) {
        const k = cellKey(i, j);
        out.get(k)?.push(t) ?? out.set(k, [t]);
      }
    }
  }
  return out;
}

// The gap cells, as Map(cellKey -> height in cm). On the grid a paved cell holds the height of its surface.
function gapsOf(tris) {
  const paved = new Int16Array(W * W).fill(NONE), lo = new Int16Array(W * W), hi = new Int16Array(W * W);
  const reached = new Uint8Array(W * W), seen = new Uint8Array(W * W);
  const most = Math.floor(POCKET / (CELL * CELL));
  const gaps = new Map();
  for (const [key, list] of squares(tris)) {
    const [ci, cj] = cellOf(key), i0 = ci * CHUNK - EDGE, j0 = cj * CHUNK - EDGE;
    const laid = [], near = [];
    for (const [a, b, c] of list) {
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-9) continue;
      const left = Math.max(1, Math.floor(Math.min(a[0], b[0], c[0]) / CELL) - i0), right = Math.min(W - 2, Math.floor(Math.max(a[0], b[0], c[0]) / CELL) - i0);
      const top = Math.max(1, Math.floor(Math.min(a[2], b[2], c[2]) / CELL) - j0), bottom = Math.min(W - 2, Math.floor(Math.max(a[2], b[2], c[2]) / CELL) - j0);
      for (let j = top; j <= bottom; j++) {
        const z = (j0 + j + 0.5) * CELL;
        for (let i = left; i <= right; i++) {
          const x = (i0 + i + 0.5) * CELL;
          const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d;
          if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
          const q = j * W + i;
          if (paved[q] === NONE) laid.push(q);
          paved[q] = Math.round((a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])) * 100);
        }
      }
    }
    // every unpaved cell within REACH of paving, with the lowest and highest paving it is near
    const inside = (q) => { const i = q % W, j = (q / W) | 0; return i >= REACH && i < W - REACH && j >= REACH && j < W - REACH; };
    for (const q of laid) {
      if (!inside(q) || (paved[q + 1] !== NONE && paved[q - 1] !== NONE && paved[q + W] !== NONE && paved[q - W] !== NONE)) continue;
      const y = paved[q];
      for (let r = 0; r < RING.length; r++) {
        const m = q + RING[r];
        if (paved[m] !== NONE) continue;
        if (!reached[m]) { reached[m] = 1; lo[m] = y; hi[m] = y; near.push(m); } else if (y < lo[m]) lo[m] = y; else if (y > hi[m]) hi[m] = y;
      }
    }
    const note = (q, y) => {
      const i = q % W, j = (q / W) | 0;
      if (i < EDGE || i >= W - EDGE || j < EDGE || j >= W - EDGE) return; // another square's cell
      const k = cellKey(i0 + i, j0 + j);
      if (!gaps.has(k)) gaps.set(k, y);
    };
    for (const q of near) {
      if (hi[q] - lo[q] > STEP_MOST || !inside(q)) continue;
      let r = 0;
      while (r < RING.length && (reached[q + RING[r]] || paved[q + RING[r]] !== NONE)) r++;
      if (r === RING.length) note(q, Math.round((lo[q] + hi[q]) / 2));
    }
    // pockets: unpaved ground that ends in paving on every side before it is POCKET large
    const walked = [];
    for (const start of near) {
      if (seen[start]) continue;
      const pocket = [start];
      seen[start] = 1;
      let low = Infinity, high = -Infinity, open = false;
      for (let n = 0; n < pocket.length && !open; n++) {
        for (const d of SIDES) {
          const m = pocket[n] + d, i = m % W, j = (m / W) | 0;
          const y = paved[m];
          if (y !== NONE) { low = Math.min(low, y); high = Math.max(high, y); continue; }
          if (seen[m] === 2 || i < 1 || i > W - 2 || j < 1 || j > W - 2 || pocket.length >= most) { open = true; break; }
          if (!seen[m]) { seen[m] = 1; pocket.push(m); }
        }
      }
      // 2: of a pocket already judged open
      for (const m of pocket) { seen[m] = 2; walked.push(m); }
      if (!open && high - low <= POCKET_STEP) for (const m of pocket) note(m, Math.round((low + high) / 2));
    }
    for (const q of laid) paved[q] = NONE;
    for (const q of near) reached[q] = 0;
    for (const q of walked) seen[q] = 0;
  }
  return gaps;
}

// -- hairlines ------------------------------------------------------------------------------

// The height of the paving at a point, about height y, or null.
function paving(tris, reach = STEP_MOST / 100) {
  const SIZE = 4, grid = new Map();
  const add = (t) => {
    const [a, b, c] = t;
    for (let i = Math.floor(Math.min(a[0], b[0], c[0]) / SIZE); i <= Math.floor(Math.max(a[0], b[0], c[0]) / SIZE); i++) {
      for (let j = Math.floor(Math.min(a[2], b[2], c[2]) / SIZE); j <= Math.floor(Math.max(a[2], b[2], c[2]) / SIZE); j++) {
        const k = cellKey(i, j);
        grid.get(k)?.push(t) ?? grid.set(k, [t]);
      }
    }
  };
  for (const t of tris) add(t);
  const at = (x, z, y) => {
    for (const [a, b, c] of grid.get(cellKey(Math.floor(x / SIZE), Math.floor(z / SIZE))) ?? []) {
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (Math.abs(h - y) <= reach) return h;
    }
    return null;
  };
  // the highest paving at a point that is no more than a step above or below y, or null
  const top = (x, z, y) => {
    let best = null;
    for (const [a, b, c] of grid.get(cellKey(Math.floor(x / SIZE), Math.floor(z / SIZE))) ?? []) {
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (Math.abs(h - y) <= STEP_MOST / 100 && (best === null || h > best)) best = h;
    }
    return best;
  };
  return { at, add, top };
}

// The segments as the edges they make: each chain runs with its paving on the same hand, so that a look along it does not
// stop where one stretch of an edge hands over to the next.
function chains(segments) {
  const SIZE = 1, grid = new Map();
  const list = segments.map((s) => {
    const forward = (s.b[0] - s.a[0]) * s.nz - (s.b[2] - s.a[2]) * s.nx > 0;
    const a = forward ? s.a : s.b, b = forward ? s.b : s.a, L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return { a, b, nx: s.nx, nz: s.nz, c: s.c, L, tx: (b[0] - a[0]) / L, tz: (b[2] - a[2]) / L, next: null, led: false, used: false };
  });
  for (const s of list) {
    const k = cellKey(Math.floor(s.a[0] / SIZE), Math.floor(s.a[2] / SIZE));
    grid.get(k)?.push(s) ?? grid.set(k, [s]);
  }
  for (const s of list) {
    const i = Math.floor(s.b[0] / SIZE), j = Math.floor(s.b[2] / SIZE);
    let least = CHAIN;
    for (let u = i - 1; u <= i + 1; u++) {
      for (let v = j - 1; v <= j + 1; v++) {
        for (const o of grid.get(cellKey(u, v)) ?? []) {
          const d = Math.hypot(o.a[0] - s.b[0], o.a[2] - s.b[2]);
          if (o === s || o.led || o.c !== s.c || d >= least || Math.abs(o.a[1] - s.b[1]) > 0.05 || o.tx * s.tx + o.tz * s.tz < 0.9) continue;
          least = d;
          s.next = o;
        }
      }
    }
    if (s.next) s.next.led = true;
  }
  const out = [];
  for (const seed of [...list.filter((s) => !s.led), ...list]) {
    const chain = [];
    for (let s = seed; s && !s.used; s = s.next) { s.used = true; chain.push(s); }
    if (chain.length) out.push(chain);
  }
  return out;
}

// The points to look from along a chain: every HAIR_STEP, a little in from the ends of each segment.
function* looks(chain) {
  for (const s of chain) {
    const n = Math.max(1, Math.ceil(s.L / HAIR_STEP));
    for (let k = 0; k <= n; k++) {
      const t = Math.min(Math.max((k * s.L) / n, 0.03), Math.max(s.L - 0.03, s.L / 2));
      yield { x: s.a[0] + s.tx * t, y: s.a[1] + (s.b[1] - s.a[1]) * (t / s.L), z: s.a[2] + s.tz * t, s };
    }
  }
}

// Calls `close` with each run of looks that `hit` accepts, none longer than RUN_MOST.
function runs(chain, hit, close) {
  let run = [], length = 0;
  const end = () => {
    // one look alone is the notch where two edges meet
    if (run.length > 1) close(run);
    run = [];
    length = 0;
  };
  for (const look of looks(chain)) {
    const found = hit(look);
    if (!found) { end(); continue; }
    const last = run[run.length - 1];
    if (last) length += Math.hypot(found.x - last.x, found.z - last.z);
    run.push(found);
    if (length > RUN_MOST) { end(); run.push(found); }
  }
  end();
}

// A line of ground narrower than the grid's cells can see: walked along every edge, with a look straight out from it.
// -> strips as rings of { x, y, z, open }, each lapping both edges and no higher than either.
function hairlines(tris, segments, covered, plain) {
  const paved = paving(tris);
  // what the gaps' polygons already cover counts as paved
  for (const p of covered) {
    for (let i = 0; i + 2 < p.t.length; i += 3) paved.add([0, 1, 2].map((n) => [p.p[2 * p.t[i + n]], p.y[p.t[i + n]], p.p[2 * p.t[i + n] + 1]]));
  }
  const strips = [];
  for (const chain of chains(segments)) {
    runs(chain, ({ x, y, z, s }) => {
      let far = 0, hy = y;
      if (paved.at(x - s.nx * 0.006, z - s.nz * 0.006, y) === null && !plain.some((ring) => pointInRing(ring, x, z))) {
        for (let d = HAIR_LEAST; d <= HAIR && !far; d += d < 0.05 ? 0.006 : 0.025) { const h = paved.at(x - s.nx * d, z - s.nz * d, y); if (h !== null) { far = d; hy = h; } }
      }
      return far ? { x, y: Math.min(y, hy), z, far, s } : null;
    }, (run) => {
      // past its ends a strip runs on as far as there is paving on one side or the other to meet, so that no nick is
      // left where one edge hands over to the next
      const on = (q, e) => [e, e / 2].find((d) => paved.at(q.x + q.s.tx * d + q.s.nx * 0.03, q.z + q.s.tz * d + q.s.nz * 0.03, q.y) !== null
        && paved.at(q.x + q.s.tx * d - q.s.nx * (q.far + 0.03), q.z + q.s.tz * d - q.s.nz * (q.far + 0.03), q.y) !== null);
      const back = Math.abs(on(run[0], -LAP_END) ?? -LAP_JOINT), ahead = on(run[run.length - 1], LAP_END) ?? LAP_JOINT;
      const along = (i) => (i === 0 ? -back : i === run.length - 1 ? ahead : 0);
      const corner = (q, i, across) => ({ x: q.x + q.s.tx * along(i) - q.s.nx * across, y: q.y - UNDER, z: q.z + q.s.tz * along(i) - q.s.nz * across, open: false });
      const near = run.map((q, i) => corner(q, i, -LAP)), far = run.map((q, i) => corner(q, i, q.far + LAP));
      strips.push({ c: run[0].s.c, ring: [...near, ...far.reverse()] });
      for (let i = 0; i + 1 < run.length; i++) {
        const p = run[i], q = run[i + 1];
        const P = [p.x, p.y, p.z], Q = [q.x, q.y, q.z], R = [q.x - q.s.nx * q.far, q.y, q.z - q.s.nz * q.far], S = [p.x - p.s.nx * p.far, p.y, p.z - p.s.nz * p.far];
        paved.add([P, Q, R]);
        paved.add([P, R, S]);
      }
    });
  }
  return strips;
}

// Where lower paving ends at a higher edge, it is carried on under it.
function tongues(tris, segments) {
  const paved = paving(tris), exact = paving(tris, 0.005), out = [];
  for (const chain of chains(segments)) {
    runs(chain, ({ x, y, z, s }) => {
      const near = paved.at(x - s.nx * 0.006, z - s.nz * 0.006, y);
      if (near === null || y - near <= RAMP_LEAST || y - near >= RAMP_MOST) return null;
      // the lower paving may run under the edge already
      return exact.at(x + s.nx * 0.05, z + s.nz * 0.05, near) === null ? { x, y: near, z, s, in: Math.max(TONGUE, SIGHT * (y - near)) } : null;
    }, (run) => {
      const row = (across) => run.map((q) => ({ x: q.x - q.s.nx * (across ?? -q.in), y: q.y - UNDER, z: q.z - q.s.nz * (across ?? -q.in), open: false }));
      out.push({ c: run[0].s.c, ring: [...row(null), ...row(REACHES).reverse()] });
    });
  }
  return out;
}

// Lowers the corners of a polygon until none of it stands over the paving under it.
function laidUnder(poly, under) {
  for (let pass = 0; pass < 3; pass++) {
    const down = new Array(poly.y.length).fill(0);
    let any = false;
    for (let i = 0; i < poly.t.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => poly.t[i + n]);
      for (let u = 0; u <= 4; u++) {
        for (let v = 0; u + v <= 4; v++) {
          const w = [1 - (u + v) / 4, u / 4, v / 4];
          const x = poly.p[2 * a] * w[0] + poly.p[2 * b] * w[1] + poly.p[2 * c] * w[2];
          const z = poly.p[2 * a + 1] * w[0] + poly.p[2 * b + 1] * w[1] + poly.p[2 * c + 1] * w[2];
          const y = poly.y[a] * w[0] + poly.y[b] * w[1] + poly.y[c] * w[2];
          const h = under.top(x, z, y);
          if (h === null || y - h <= OVER) continue;
          any = true;
          [a, b, c].forEach((q, k) => { if (w[k] > 0) down[q] = Math.max(down[q], y - h - OVER / 2); });
        }
      }
    }
    if (!any) return;
    poly.y = poly.y.map((y, q) => y - down[q]);
  }
}

// Whether a polygon anywhere hangs over paving further down than a step one does not notice, with nothing at its own
// height there: a lip in the road, where two roads already lie at different heights.
const LIP = 0.03, UNDERNEATH = 1.2; // m
const SAMPLES = [];
for (let u = 0; u <= 6; u++) for (let v = 0; u + v <= 6; v++) SAMPLES.push([0.02 + (u / 6) * 0.95, 0.02 + (v / 6) * 0.95]);
export const standsOver = (poly, tris) => standsOverOf(tris)(poly);
function standsOverOf(tris) {
  const near = paving(tris, LIP), any = paving(tris, UNDERNEATH);
  return (poly) => {
    for (let i = 0; i + 2 < poly.t.length; i += 3) {
      const v = [0, 1, 2].map((n) => [poly.p[2 * poly.t[i + n]], poly.y[poly.t[i + n]], poly.p[2 * poly.t[i + n] + 1]]);
      // the middle, and a little in from each corner
      for (const w of SAMPLES) {
        const [x, y, z] = [0, 1, 2].map((k) => v[0][k] + (v[1][k] - v[0][k]) * w[0] + (v[2][k] - v[0][k]) * w[1]);
        if (near.at(x, z, y) !== null) continue;
        const h = any.at(x, z, y);
        if (h !== null && h < y) return true;
      }
    }
    return false;
  };
}

// The records keep a polygon in decimetres and centimetres, and may cut its triangles another way (to 5 cm): each fill is
// looked at once more as it will be drawn, and laid lower where it still stands over the paving.
function laidAsDrawn(polys, under) {
  const key = (p) => `${Math.round(p.p[0] * 10)},${Math.round(p.p[1] * 10)},${p.p.length}`;
  const mine = new Map(polys.map((p) => [key(p), p]));
  for (const [tile, record] of roadTiles(netToRoads({ edges: [] }, { list: [{ polys }] }, []))) {
    const [tx, tz] = tile.split('_').map(Number);
    for (const d of decodeRoads(record, tx, tz).polys) {
      let most = 0;
      for (let i = 0; i < d.t.length; i += 3) {
        for (const [u, v] of SAMPLES) {
          const [x, y, z] = [0, 1, 2].map((k) => {
            const at = (n) => (k === 1 ? d.y[d.t[i + n]] : d.p[2 * d.t[i + n] + (k === 2 ? 1 : 0)]);
            return at(0) * (1 - u - v) + at(1) * u + at(2) * v;
          });
          const h = under.top(x, z, y);
          if (h !== null) most = Math.max(most, y - h);
        }
      }
      const poly = mine.get(key(d));
      if (poly && most > OVER) poly.y = poly.y.map((y) => y - (most - OVER / 2));
    }
  }
}

// -- outlines -------------------------------------------------------------------------------

// The closed outlines of a set of cells, as lists of corners [i, j], the cells on the left of the walk in (i, j).
function outlines(cells) {
  const from = new Map();
  const side = (a, b) => { const k = cellKey(a[0], a[1]); from.get(k)?.push(b) ?? from.set(k, [b]); };
  for (const k of cells) {
    const [i, j] = cellOf(k);
    if (!cells.has(cellKey(i, j - 1))) side([i, j], [i + 1, j]);
    if (!cells.has(cellKey(i + 1, j))) side([i + 1, j], [i + 1, j + 1]);
    if (!cells.has(cellKey(i, j + 1))) side([i + 1, j + 1], [i, j + 1]);
    if (!cells.has(cellKey(i - 1, j))) side([i, j + 1], [i, j]);
  }
  const loops = [];
  for (const [start, list] of from) {
    while (list.length) {
      let at = cellOf(start), next = list.pop();
      const loop = [at];
      while (cellKey(next[0], next[1]) !== start) {
        const ways = from.get(cellKey(next[0], next[1]));
        const dx = next[0] - at[0], dz = next[1] - at[1];
        // where two cells touch at a corner, turn towards the own one
        const turn = (w) => dx * (w[1] - next[1]) - dz * (w[0] - next[0]);
        let best = 0;
        for (let n = 1; n < ways.length; n++) if (turn(ways[n]) > turn(ways[best])) best = n;
        const [to] = ways.splice(best, 1);
        loop.push(next);
        at = next;
        next = to;
      }
      loops.push(loop);
    }
  }
  return loops;
}

const area = (loop) => loop.reduce((s, [x, z], i) => { const [u, v] = loop[(i + 1) % loop.length]; return s + x * v - u * z; }, 0) / 2;

// The cells that touch one another by their sides, a set for each group.
function groups(cells) {
  const left = new Set(cells), out = [];
  for (const seed of cells) {
    if (!left.delete(seed)) continue;
    const group = new Set([seed]);
    for (const k of group) {
      const [i, j] = cellOf(k);
      for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const m = cellKey(u, v);
        if (left.delete(m)) group.add(m);
      }
    }
    out.push(group);
  }
  return out;
}

// The cells cut into connected parts, each with one outline and no more.
function parts(cells, out = []) {
  const left = new Set(cells);
  for (const seed of cells) {
    if (!left.delete(seed)) continue;
    const [si, sj] = cellOf(seed), pi = Math.floor(si / PART), pj = Math.floor(sj / PART);
    const part = new Set([seed]);
    for (const k of part) {
      const [i, j] = cellOf(k);
      for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const m = cellKey(u, v);
        if (Math.floor(u / PART) === pi && Math.floor(v / PART) === pj && left.delete(m)) part.add(m);
      }
    }
    const loops = outlines(part), holes = loops.filter((l) => area(l) < 0);
    if (!holes.length) { out.push({ cells: part, loop: loops[0] }); continue; }
    // a ring round something: cut it through the middle of what it rings
    const xs = holes[0].map((p) => p[0]), cut = Math.floor((Math.min(...xs) + Math.max(...xs)) / 2);
    const halves = [new Set(), new Set()];
    for (const k of part) halves[cellOf(k)[0] < cut ? 0 : 1].add(k);
    if (halves.some((h) => !h.size)) { out.push({ cells: part, loop: loops.find((l) => area(l) > 0) }); continue; }
    for (const h of halves) parts(h, out);
  }
  return out;
}

// Which segments pass near a point.
function segmentGrid(segments) {
  const SIZE = 2, grid = new Map();
  for (const s of segments) {
    for (let i = Math.floor((Math.min(s.a[0], s.b[0]) - SNAP) / SIZE); i <= Math.floor((Math.max(s.a[0], s.b[0]) + SNAP) / SIZE); i++) {
      for (let j = Math.floor((Math.min(s.a[2], s.b[2]) - SNAP) / SIZE); j <= Math.floor((Math.max(s.a[2], s.b[2]) + SNAP) / SIZE); j++) {
        const k = cellKey(i, j);
        grid.get(k)?.push(s) ?? grid.set(k, [s]);
      }
    }
  }
  // the nearest point of an edge within SNAP, at about height y
  return (x, z, y) => {
    let best = null, least = SNAP;
    for (const s of grid.get(cellKey(Math.floor(x / SIZE), Math.floor(z / SIZE))) ?? []) {
      const dx = s.b[0] - s.a[0], dz = s.b[2] - s.a[2];
      const t = Math.min(Math.max(((x - s.a[0]) * dx + (z - s.a[2]) * dz) / (dx * dx + dz * dz), 0), 1);
      const px = s.a[0] + dx * t, pz = s.a[2] + dz * t, py = s.a[1] + (s.b[1] - s.a[1]) * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < least && Math.abs(py - y) < 0.3) { least = d; best = { x: px, y: py, z: pz, s }; }
    }
    return best;
  };
}

// Douglas-Peucker round a closed outline of points { x, y, z }.
function simpler(ring) {
  const keep = new Set();
  const run = (i, j) => {
    const a = ring[i % ring.length], b = ring[j % ring.length], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
    let worst = 1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const p = ring[k % ring.length];
      const t = L2 > 0 ? Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, 0), 1) : 0;
      const off = Math.max(Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t) / SIMPLE, Math.abs(p.y - a.y - (b.y - a.y) * t) / SIMPLE_Y);
      if (off > worst) { worst = off; at = k; }
    }
    if (at < 0) return;
    keep.add(at % ring.length);
    run(i, at);
    run(at, j);
  };
  let far = 0, most = -1;
  ring.forEach((p, i) => { const d = Math.hypot(p.x - ring[0].x, p.z - ring[0].z); if (d > most) { most = d; far = i; } });
  keep.add(0);
  keep.add(far);
  run(0, far);
  run(far, ring.length);
  return ring.filter((_, i) => keep.has(i));
}

// -- the whole net --------------------------------------------------------------------------

// Adds a polygon over every gap to the junction nearest it. plain: rings that stay as they are. After the profiles, as
// the heights are those of the edges beside. -> the number of polygons added
export function fillGaps(net, joins, { plain = [] } = {}) {
  if (!joins.list.length) return 0;
  const { tris, segments, strokes } = drawn(net, joins);
  const onPaint = painted(strokes);
  const gaps = gapsOf(tris);
  for (const k of gaps.keys()) {
    const [i, j] = cellOf(k);
    if (plain.some((ring) => pointInRing(ring, (i + 0.5) * CELL, (j + 0.5) * CELL))) gaps.delete(k);
  }
  const edgeAt = segmentGrid(segments);
  const polys = [];
  // a gap has paving facing it from two ways: what lies along one edge only is the grid's own stair
  const real = groups(new Set(gaps.keys())).filter((group) => {
    if (group.size * CELL * CELL < SMALLEST) return false;
    // a mere line of cells breaks up wherever it steps aslant: such a one is for the look along the edges
    const loops = outlines(group), round = loops.reduce((sum, l) => sum + l.length, 0) * CELL;
    if ((2 * group.size * CELL * CELL) / round < THIN) return false;
    let first = null;
    for (const loop of loops) {
      for (const [i, j] of loop) {
        const k = [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]].map(([u, v]) => cellKey(u, v)).find((m) => group.has(m));
        const hit = edgeAt(i * CELL, j * CELL, gaps.get(k) / 100);
        if (!hit) continue;
        first ??= hit.s;
        if (hit.s.nx * first.nx + hit.s.nz * first.nz < 0.5) return true;
      }
    }
    return false;
  });
  for (const { cells, loop } of real.flatMap((group) => parts(group))) {
    let mean = 0;
    for (const k of cells) mean += gaps.get(k) / 100 / cells.size;
    const surfaces = Object.values(SURFACE).map(() => 0);
    const ring = loop.map(([i, j]) => {
      const x = i * CELL, z = j * CELL;
      // the height of the cells round this corner
      const round = [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]].map(([u, v]) => cellKey(u, v)).filter((k) => cells.has(k));
      const y = round.length ? round.reduce((s, k) => s + gaps.get(k), 0) / round.length / 100 : mean;
      const hit = edgeAt(x, z, y);
      if (!hit) return { x, y, z, open: true };
      surfaces[hit.s.c]++;
      return { x: hit.x + hit.s.nx * LAP, y: hit.y - UNDER, z: hit.z + hit.s.nz * LAP, open: false };
    });
    const out = simpler(ring);
    if (out.length < 3) continue;
    // A side is free where it lies on open ground: it has a corner there, no edge at its middle, and no asphalt painted
    // beyond it, over which a verge would stand as a tuft of grass in the road.
    const flat = out.flatMap((q) => [q.x, q.z]);
    const free = out.flatMap((p, i) => {
      const q = out[(i + 1) % out.length], mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
      if (!(p.open || q.open) || edgeAt(mx, mz, (p.y + q.y) / 2)) return [];
      const L = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      let nx = -(q.z - p.z) / L, nz = (q.x - p.x) / L;
      if (pointInRing(flat, mx + nx * 0.02, mz + nz * 0.02)) { nx = -nx; nz = -nz; }
      return onPaint(mx + nx * 0.3, mz + nz * 0.3) ? [] : [i];
    });
    polys.push({
      id: 0, c: surfaces.indexOf(Math.max(...surfaces)), p: out.flatMap((q) => [q.x, q.z]), y: out.map((q) => q.y), t: [], free, skirt: [], fill: 'gap',
    });
  }
  tidyPolys([{ polys }]);
  for (const { c, ring } of hairlines(tris, segments, polys, plain)) {
    const out = simpler(ring);
    if (out.length < 3) continue;
    const strip = { id: 0, c, p: out.flatMap((q) => [q.x, q.z]), y: out.map((q) => q.y), t: [], free: [], skirt: [], fill: 'hair' };
    tidyPolys([{ polys: [strip] }]);
    polys.push(strip);
  }
  const slopes = [];
  for (const { c, ring } of tongues(tris, segments)) {
    if (plain.some((r) => pointInRing(r, ring[0].x, ring[0].z))) continue;
    const out = simpler(ring);
    if (out.length < 3) continue;
    const ramp = { id: 0, c, p: out.flatMap((q) => [q.x, q.z]), y: out.map((q) => q.y), t: [], free: [], skirt: [], fill: 'ramp' };
    tidyPolys([{ polys: [ramp] }]);
    slopes.push(ramp);
  }
  // a corner that laps onto paving lies no higher than that paving, or it would make a lip on it
  const under = paving(tris);
  for (const poly of [...polys, ...slopes]) {
    poly.y = poly.y.map((y, v) => {
      const h = under.top(poly.p[2 * v], poly.p[2 * v + 1], y);
      return h === null ? y : Math.min(y, h - UNDER);
    });
    laidUnder(poly, under);
  }
  laidAsDrawn([...polys, ...slopes], under);
  const over = standsOverOf(tris);
  // each to the junction nearest it
  const places = joins.list.map((j) => ({ j, nodes: j.nodes.map((id) => net.nodes.get(id)) }));
  const SIZE = 100, grid = new Map();
  for (const v of places) for (const n of v.nodes) { const k = cellKey(Math.floor(n.x / SIZE), Math.floor(n.z / SIZE)); grid.get(k)?.push([n, v.j]) ?? grid.set(k, [[n, v.j]]); }
  let id = 1 + joins.list.reduce((m, j) => j.polys.reduce((a, p) => Math.max(a, p.id), m), -1);
  let added = 0;
  for (const poly of [...polys, ...slopes]) {
    let size = 0;
    for (let i = 0; i < poly.t.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => poly.t[i + n]);
      size += Math.abs((poly.p[2 * b] - poly.p[2 * a]) * (poly.p[2 * c + 1] - poly.p[2 * a + 1]) - (poly.p[2 * c] - poly.p[2 * a]) * (poly.p[2 * b + 1] - poly.p[2 * a + 1])) / 2;
    }
    if (size < 0.02 || over(poly)) continue;
    const [x, z] = [poly.p[0], poly.p[1]], ci = Math.floor(x / SIZE), cj = Math.floor(z / SIZE);
    let best = joins.list[0], least = Infinity;
    for (let i = ci - 2; i <= ci + 2; i++) {
      for (let j = cj - 2; j <= cj + 2; j++) {
        for (const [n, v] of grid.get(cellKey(i, j)) ?? []) { const d = Math.hypot(n.x - x, n.z - z); if (d < least) { least = d; best = v; } }
      }
    }
    poly.id = id++;
    best.polys.push(poly);
    added++;
  }
  return added;
}
