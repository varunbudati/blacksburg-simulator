// far-roads.js: the main roads on distant land. Each is a flat ribbon, motorway to tertiary, taken from the overview,
// cut along the edges of the triangles the land is drawn with and laid a little above them, so that it lies on the land
// whichever of its nodes are drawn. far.js puts a tile's ribbons into its block's mesh, so they hide with the tile and
// cost no draw call. Where near tiles stand, their own roads are drawn instead. A bridge is not laid on the land: its
// ribbon is at the deck's height, which the road graph has at its two ends, with a side under each edge and a floor.
//
// A tile's ribbons stop at the tile's edges. A near road ends square to itself where its line leaves its tile, so at a
// slant it reaches into the next tile on one side of its line and falls short of the edge on the other. The short side is
// the near road's to fill (road-mesh.js). The part it reaches over, and a little past its end, belongs to that tile's
// ribbons here, which are left out while the other tile is near, so that nothing lies over the near road.
import * as THREE from 'three';
import { CLASSES, FLAG } from '../shared/road.js';
import { TILE_SIZE, tileOrigin, tileKey, tileOf } from '../shared/tilegrid.js';
import { palette } from './look.js';

export const RIBBON = {
  lift: 0.6, // metres above the land drawn
  depth: 1,      // metres, of a far bridge's side
  grade: 0.08,   // a road that leaves a bridge comes down to the land no steeper than this
  reach: 60,     // metres, the most that a near road is taken to reach into the next tile
  // metres: the overview's lines are thinned and rounded, so a near road lies about this far from its ribbon. That much
  // more of the ribbon is left out beside a near road's end, and, the more the road slants, past it: a road that crosses
  // the edge square is cut where its ribbon is.
  slack: 2.5,
  // metres of half width, by class: the usual carriageway of each, used where the road graph does not say
  half: [5.7, 4.5, 3.8, 3.7, 3.8],
};
const MAIN = CLASSES.indexOf('tertiary'); // this class and those before it
const FAR_STEP = 16;
const MITRE = 0.5;   // a bend turning further than this cosine of half of it is left square
const END = 0.5;     // of the half width: a ribbon reaches this far past its ends, to close the notch where two meet
const MATCH = 1.5;   // metres between an overview road's end and its graph node, which are rounded differently

// What the road graph says of the edges: (cls, pts) -> { half, bridge, ya, yb } of the edge with this class and these two
// ends, ya at the first of `pts`. `decks` lists the ends of the bridges, [x, z, height].
function graphEdges(graph) {
  const byStart = new Map(), decks = [];
  const { n, e } = graph;
  for (let i = 0; i < e.length; i += 9) {
    if (e[i + 3] > MAIN) continue;
    const a = e[i] * 4, b = e[i + 1] * 4;
    const edge = {
      cls: e[i + 3], ax: n[a] / 10, az: n[a + 1] / 10, bx: n[b] / 10, bz: n[b + 1] / 10, ya: n[a + 2] / 100, yb: n[b + 2] / 100,
      half: e[i + 8] / 10, bridge: (e[i + 4] & FLAG.BRIDGE) !== 0,
    };
    if (edge.bridge) decks.push([edge.ax, edge.az, edge.ya], [edge.bx, edge.bz, edge.yb]);
    const key = `${Math.round(edge.ax)}_${Math.round(edge.az)}`;
    if (!byStart.has(key)) byStart.set(key, []);
    byStart.get(key).push(edge);
  }
  const find = (cls, pts) => {
    const last = pts.length - 2, x = pts[0], z = pts[1];
    let best = null, off = MATCH;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const edge of byStart.get(`${x + dx}_${z + dz}`) ?? []) {
          if (edge.cls !== cls) continue;
          const d = Math.max(Math.hypot(edge.ax - x, edge.az - z), Math.hypot(edge.bx - pts[last], edge.bz - pts[last + 1]));
          if (d < off) { off = d; best = edge; }
        }
      }
    }
    return best;
  };
  return { find, decks };
}

// How high a road is held above the land at s metres along it: a bridge at its deck, a road that leaves a bridge coming
// down from the deck's end at RIBBON.grade. null for a road that lies on the land throughout.
function profileOf(pts, edge, decks) {
  let length = 0;
  for (let i = 2; i < pts.length; i += 2) length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  if (edge?.bridge) return { bridge: true, at: s => edge.ya + (edge.yb - edge.ya) * s / length };
  const ends = [];
  for (const [s, i] of [[0, 0], [length, pts.length - 2]]) {
    const deck = decks.find(d => Math.hypot(d[0] - pts[i], d[1] - pts[i + 1]) < MATCH);
    if (deck) ends.push([s, deck[2]]);
  }
  return ends.length ? { bridge: false, at: s => Math.max(...ends.map(([from, y]) => y - RIBBON.grade * Math.abs(s - from))) } : null;
}

// The quads of one road, [x, z] four times over: left and right at one end of a segment, right and left at the other.
function quadsOf(pts, half, add) {
  const p = [];
  for (let i = 0; i < pts.length; i += 2) if (!p.length || pts[i] !== p[p.length - 1][0] || pts[i + 1] !== p[p.length - 1][1]) p.push([pts[i], pts[i + 1]]);
  if (p.length < 2) return;
  const dir = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1], len = Math.hypot(dx, dz);
    dir.push([dx / len, dz / len, len]);
  }
  // the offset to the left at point i of the segment k, mitred with its neighbour there
  const offset = (i, k) => {
    const [dx, dz] = dir[k], nx = dz * half, nz = -dx * half;
    const other = dir[i === k ? k - 1 : k + 1];
    if (!other) return [nx, nz];
    const cos = dx * other[0] + dz * other[1], c = Math.sqrt(Math.max(0, (1 + cos) / 2));
    if (c < MITRE) return [nx, nz];
    return [(nx + other[1] * half) / (1 + cos), (nz - other[0] * half) / (1 + cos)];
  };
  let s = 0;
  for (let k = 0; k < dir.length; k++) {
    const [dx, dz, len] = dir[k];
    let a = offset(k, k), b = offset(k + 1, k);
    // a segment shorter than its mitres would fold over: it keeps square ends
    const fold = ((s) => len + (b[0] - a[0]) * s * dx + (b[1] - a[1]) * s * dz <= 0);
    if (fold(1) || fold(-1)) a = b = [dz * half, -dx * half];
    const from = k === 0 ? -END * half : 0, to = k === dir.length - 1 ? END * half : 0;
    const x0 = p[k][0] + dx * from, z0 = p[k][1] + dz * from, x1 = p[k + 1][0] + dx * to, z1 = p[k + 1][1] + dz * to;
    add([x0 + a[0], z0 + a[1], x0 - a[0], z0 - a[1], x1 - b[0], z1 - b[1], x1 + b[0], z1 + b[1]], { x: p[k][0], z: p[k][1], dx, dz, s });
    s += len;
  }
}

// Where the line of a road crosses a tile edge, the near road of each of the two tiles reaches into the other by the half
// width times the slant. add(tile key, cut) is told of both: (x, z) the crossing, (ux, uz) the road's direction there,
// pointing into the tile named, `other` the tile whose road reaches in.
function cutsOf(pts, half, add) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az, len = Math.hypot(dx, dz);
    for (const [from, d, across] of [[ax, dx, dz], [az, dz, dx]]) {
      if (!d) continue;
      const lo = Math.min(from, from + d), hi = Math.max(from, from + d);
      for (let e = Math.ceil(lo / TILE_SIZE) * TILE_SIZE; e <= hi; e += TILE_SIZE) {
        const t = (e - from) / d;
        if (t < 0 || t >= 1) continue;
        const slant = Math.abs(across / d), reach = Math.min(RIBBON.reach, half * slant);
        if (reach < 0.05) continue;
        const past = RIBBON.slack * Math.min(slant, 3) + 0.2;
        const x = ax + dx * t, z = az + dz * t, ux = dx / len, uz = dz / len;
        const before = tileKey(...tileOf(x - ux * 0.01, z - uz * 0.01)), after = tileKey(...tileOf(x + ux * 0.01, z + uz * 0.01));
        const cut = { x, z, reach: reach + past, past, half: half + RIBBON.slack };
        add(after, { ...cut, ux, uz, other: before });
        add(before, { ...cut, ux: -ux, uz: -uz, other: after });
      }
    }
  }
}

// The main roads of the overview, sorted into the tiles of `range` that they reach: Map of tile key -> [quad]. A list
// has in `cuts` the places where the near road of another tile reaches into this one.
export function ribbonIndex(overview, graph, range) {
  const { find, decks } = graph ? graphEdges(graph) : { find: () => undefined, decks: [] };
  const tiles = new Map();
  const listOf = (key) => {
    if (!tiles.has(key)) tiles.set(key, Object.assign([], { cuts: [] }));
    return tiles.get(key);
  };
  const add = (quad) => {
    const xs = [quad[0], quad[2], quad[4], quad[6]], zs = [quad[1], quad[3], quad[5], quad[7]];
    const tx0 = Math.max(range.tx0, Math.floor(Math.min(...xs) / TILE_SIZE)), tx1 = Math.min(range.tx1, Math.floor(Math.max(...xs) / TILE_SIZE));
    const tz0 = Math.max(range.tz0, Math.floor(Math.min(...zs) / TILE_SIZE)), tz1 = Math.min(range.tz1, Math.floor(Math.max(...zs) / TILE_SIZE));
    for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) listOf(tileKey(tx, tz)).push(quad);
  };
  for (const road of overview.p) {
    if (road.k !== 'road' || !(road.c <= MAIN)) continue;
    const edge = find(road.c, road.pts), half = edge?.half ?? RIBBON.half[road.c], profile = profileOf(road.pts, edge, decks);
    quadsOf(road.pts, half, (quad, along) => {
      if (profile) {
        const { x, z, dx, dz, s } = along;
        quad.deck = { bridge: profile.bridge, at: (px, pz) => profile.at(s + (px - x) * dx + (pz - z) * dz) };
      }
      add(quad);
    });
    cutsOf(road.pts, half, (key, cut) => listOf(key).cuts.push(cut));
  }
  return tiles;
}

// What of the polygon `poly` ([x, z, ...]) lies on the inner side of the line from a to b (`side` says which that is).
function clip(poly, ax, az, bx, bz, side) {
  const out = [];
  const at = (x, z) => side * ((bx - ax) * (z - az) - (bz - az) * (x - ax));
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const d = at(poly[i], poly[i + 1]), e = at(poly[j], poly[j + 1]);
    if ((d >= 0) !== (e >= 0)) {
      const t = e / (e - d);
      out.push(poly[j] + t * (poly[i] - poly[j]), poly[j + 1] + t * (poly[i + 1] - poly[j + 1]));
    }
    if (d >= 0) out.push(poly[i], poly[i + 1]);
  }
  return out;
}

// What of `poly` lies at least `min` metres along (nx, nz) from (px, pz).
function keep(poly, px, pz, nx, nz, min) {
  return clip(poly, px + nx * min, pz + nz * min, px + nx * min + nz, pz + nz * min - nx, 1);
}

// The polygon in pieces, [polygon, keys]: what lies where the near road of another tile reaches goes with that tile's key.
function parts(poly, cuts) {
  let out = [[poly, []]];
  for (const { x, z, ux, uz, reach, past, half, other } of cuts) {
    const next = [];
    for (const [piece, keys] of out) {
      let rest = piece;
      // from just past the crossing back as far as the near road reaches, and about as wide as it
      for (const [nx, nz, min] of [[-ux, -uz, -past], [ux, uz, -reach], [uz, -ux, -half], [-uz, ux, -half]]) {
        const beyond = keep(rest, x, z, -nx, -nz, -min);
        if (beyond.length >= 6) next.push([beyond, keys]);
        rest = keep(rest, x, z, nx, nz, min);
        if (rest.length < 6) break;
      }
      if (rest.length >= 6) next.push([rest, keys.includes(other) ? keys : [...keys, other]]);
    }
    out = next;
  }
  return out;
}

// The ribbons of one tile laid on its land as drawn with every `step`-th node of the 16 m grid: the triangles of
// terrain.js, a cell's (a, c, b) and (c, d, b). `colour` is a THREE.Color. null when no road crosses the tile.
// userData.runs of the geometry lists its index in stretches, [from, to, keys]: a stretch is left out while a tile of its
// keys is near.
export function drapeRibbons(store, tx, tz, quads, step, colour) {
  const cell = FAR_STEP * step, cells = TILE_SIZE / cell;
  const [ox, oz] = tileOrigin(tx, tz);
  const nodes = new Map(); // j * 100 + i -> [height, normal x, y, z], as terrain.js has them
  const node = (i, j) => {
    let v = nodes.get(j * 100 + i);
    if (!v) {
      const x = ox + i * cell, z = oz + j * cell, h = store.farHeightAt;
      const nx = h(x - FAR_STEP, z) - h(x + FAR_STEP, z), nz = h(x, z - FAR_STEP) - h(x, z + FAR_STEP), len = Math.hypot(nx, 2 * FAR_STEP, nz);
      nodes.set(j * 100 + i, v = [h(x, z), nx / len, 2 * FAR_STEP / len, nz / len]);
    }
    return v;
  };
  const position = [], normal = [];
  const stretches = new Map([['', { keys: [], index: [] }]]); // by the keys, those of none first
  const into = (keys) => {
    const id = keys.join();
    if (!stretches.has(id)) stretches.set(id, { keys, index: [] });
    return stretches.get(id).index;
  };

  // a convex polygon [x, z, ...], vertex(x, z) giving each its [y, normal x, y, z]
  const fill = (poly, keys, vertex, under = false) => {
    const first = position.length / 3, index = into(keys);
    for (let k = 0; k < poly.length; k += 2) {
      const [y, nx, ny, nz] = vertex(poly[k], poly[k + 1]);
      position.push(poly[k], y, poly[k + 1]);
      normal.push(nx, ny, nz);
    }
    for (let k = 1; k + 1 < poly.length / 2; k++) {
      // a fan, its front up whichever way the polygon runs; one with no area is left out
      const p = 0, q = 2 * k, r = 2 * k + 2;
      const up = (poly[q + 1] - poly[p + 1]) * (poly[r] - poly[p]) - (poly[q] - poly[p]) * (poly[r + 1] - poly[p + 1]);
      if (Math.abs(up) < 0.02) continue;
      index.push(first, first + (up > 0 !== under ? k : k + 1), first + (up > 0 !== under ? k + 1 : k));
    }
  };

  // one triangle of the land, its corners given as cells from the tile's corner
  const lay = (quad, turn, cuts, i0, j0, i1, j1, i2, j2) => {
    const x0 = ox + i0 * cell, z0 = oz + j0 * cell, x1 = ox + i1 * cell, z1 = oz + j1 * cell, x2 = ox + i2 * cell, z2 = oz + j2 * cell;
    let poly = [x0, z0, x1, z1, x2, z2];
    for (let k = 0; k < 8 && poly.length; k += 2) poly = clip(poly, quad[k], quad[k + 1], quad[(k + 2) % 8], quad[(k + 3) % 8], turn);
    if (poly.length < 6) return;
    const a = node(i0, j0), b = node(i1, j1), c = node(i2, j2);
    const d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
    const onLand = (x, z) => {
      const u = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / d, v = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / d, w = 1 - u - v;
      const y = u * a[0] + v * b[0] + w * c[0] + RIBBON.lift;
      return [quad.deck ? Math.max(y, quad.deck.at(x, z)) : y, u * a[1] + v * b[1] + w * c[1], u * a[2] + v * b[2] + w * c[2], u * a[3] + v * b[3] + w * c[3]];
    };
    for (const [piece, keys] of parts(poly, cuts)) fill(piece, keys, onLand);
  };

  // A side under the edge from (ax, az) to (bx, bz), facing (nx, nz): of a bridge RIBBON.depth deep, else down to the land.
  const side = (deck, ax, az, bx, bz, nx, nz, cuts) => {
    // the stretch of it over the tile, cut where a near road's reach begins and ends
    let t0 = 0, t1 = 1;
    for (const [p, d, lo] of [[ax, bx - ax, ox], [az, bz - az, oz]]) {
      if (!d) { if (p < lo || p > lo + TILE_SIZE) return; continue; }
      const u = (lo - p) / d, v = (lo + TILE_SIZE - p) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 - t0 <= 1e-6) return;
    const at = [t0, t1];
    for (const { x, z, ux, uz, reach, past } of cuts) {
      const from = (ax - x) * ux + (az - z) * uz, run = (bx - ax) * ux + (bz - az) * uz;
      for (const end of [past, -reach]) { const t = (end - from) / run; if (t > t0 && t < t1) at.push(t); }
    }
    for (let t = t0 + 16 / (Math.hypot(bx - ax, bz - az) || 1); t < t1; t += 16 / Math.hypot(bx - ax, bz - az)) at.push(t);
    at.sort((a, b) => a - b);
    for (let k = 0; k + 1 < at.length; k++) {
      const point = t => {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, land = store.farHeightAt(x, z);
        const top = Math.max(deck.at(x, z), land + RIBBON.lift);
        return [x, z, top, deck.bridge ? top - RIBBON.depth : land, top - land > RIBBON.lift + 0.1];
      };
      const p = point(at[k]), q = point(at[k + 1]);
      if (at[k + 1] - at[k] < 1e-6 || (!deck.bridge && !p[4] && !q[4])) continue;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      const keys = cuts.filter(({ x, z, ux, uz, reach, past, half }) => {
        const u = (mx - x) * ux + (mz - z) * uz;
        return u < past && u > -reach && Math.abs((mx - x) * uz - (mz - z) * ux) < half + 0.1;
      }).map(c => c.other);
      const first = position.length / 3, index = into([...new Set(keys)]);
      for (const [x, y, z] of [[p[0], p[2], p[1]], [q[0], q[2], q[1]], [q[0], q[3], q[1]], [p[0], p[3], p[1]]]) {
        position.push(x, y, z);
        normal.push(nx, 0, nz);
      }
      // wound to face (nx, nz)
      const out = (q[0] - p[0]) * nz - (q[1] - p[1]) * nx > 0;
      for (const [i, j, l] of [[0, 1, 2], [0, 2, 3]]) index.push(first + i, first + (out ? j : l), first + (out ? l : j));
    }
  };

  for (const quad of quads) {
    let area = 0;
    for (let k = 0; k < 8; k += 2) area += quad[k] * quad[(k + 3) % 8] - quad[(k + 2) % 8] * quad[k + 1];
    const turn = area > 0 ? 1 : -1;
    const cuts = quads.cuts ?? [];
    if (quad.deck) {
      const mx = (quad[0] + quad[2] + quad[4] + quad[6]) / 4, mz = (quad[1] + quad[3] + quad[5] + quad[7]) / 4;
      for (const [i, j] of [[0, 6], [2, 4]]) {
        const ex = quad[j] - quad[i], ez = quad[j + 1] - quad[i + 1], len = Math.hypot(ex, ez) || 1;
        const s = (quad[i] - mx) * ez - (quad[i + 1] - mz) * ex > 0 ? 1 : -1;
        side(quad.deck, quad[i], quad[i + 1], quad[j], quad[j + 1], s * ez / len, -s * ex / len, cuts);
      }
    }
    if (quad.deck?.bridge) {
      let poly = Array.from(quad);
      for (const [px, pz, nx, nz] of [[ox, oz, 1, 0], [ox, oz, 0, 1], [ox + TILE_SIZE, oz, -1, 0], [ox, oz + TILE_SIZE, 0, -1]]) poly = keep(poly, px, pz, nx, nz, 0);
      if (poly.length < 6) continue;
      for (const [piece, keys] of parts(poly, cuts)) {
        fill(piece, keys, (x, z) => [quad.deck.at(x, z), 0, 1, 0]);
        fill(piece, keys, (x, z) => [quad.deck.at(x, z) - RIBBON.depth, 1, 0, 0], true); // seen from below, lit as a side is
      }
      continue;
    }
    const lo = (v, o) => Math.max(0, Math.floor((v - o) / cell)), hi = (v, o) => Math.min(cells - 1, Math.floor((v - o) / cell));
    const i0 = lo(Math.min(quad[0], quad[2], quad[4], quad[6]), ox), i1 = hi(Math.max(quad[0], quad[2], quad[4], quad[6]), ox);
    const j0 = lo(Math.min(quad[1], quad[3], quad[5], quad[7]), oz), j1 = hi(Math.max(quad[1], quad[3], quad[5], quad[7]), oz);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        lay(quad, turn, cuts, i, j, i, j + 1, i + 1, j);
        lay(quad, turn, cuts, i, j + 1, i + 1, j + 1, i + 1, j);
      }
    }
  }
  const index = [], runs = [];
  for (const s of stretches.values()) {
    if (!s.index.length) continue;
    runs.push([index.length, index.length + s.index.length, s.keys]);
    for (const i of s.index) index.push(i);
  }
  if (!index.length) return null;
  const colours = new Float32Array(position.length);
  for (let k = 0; k < colours.length; k += 3) { colours[k] = colour.r; colours[k + 1] = colour.g; colours[k + 2] = colour.b; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(position), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(normal), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
  geo.userData.runs = runs;
  return geo;
}

// The colour of a road far off: what a look says for its far land, else the palette's road.
export const ribbonColour = (farColours) => new THREE.Color(farColours?.road ?? palette.road);
